"""Change the code in small ways, one at a time, and expect a test to fail.

    python3 tools/mutate.py [--critical GLOB...] [--paths GLOB...] [--sample N --seed S] --out FILE

The changes are made in a git worktree of the current commit, never in the working tree.
Files matched by `--critical` need every change killed or recorded as equivalent, files matched by
`--paths` need 90%. Exit 0 when both targets are met, 1 when not, 2 on bad arguments.
"""
from __future__ import annotations

import argparse
import fnmatch
import json
import os
import random
import re
import shlex
import signal
import subprocess
import sys
import time
from dataclasses import asdict, dataclass
from pathlib import Path

import cov_gate
from bcov.srcmask import LANGUAGES, mask

REPO = Path(__file__).resolve().parents[1]
T_MUT_ONE = 60.0
TARGET = 0.9
_SWAPS = {"<=": "<", "<": "<=", ">=": ">", ">": ">=", "==": "!=", "===": "!==", "+": "-", "*": "/",
          "&&": "||"}
_BINARY = re.compile(r"(?<= )(<=|>=|===|==|&&|\|\||<|>|\+|\*)(?= )")
_NUMBER = re.compile(r"(?<![\w$])(?<![\w$)\]]\.)(\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)"
                     r"(?=(?:[iu](?:8|16|32|64)|f32|f64|n)?(?![\w$]|\.\d))")
_RETURN = re.compile(r"\breturn[ \t]+(?P<value>[^\s;}][^;}\n]*?)(?=[ \t]*(?:;|\}|$))")
_IMPORT = re.compile(r"^\s*(?:import\b|from\s+\S+\s+import\b|export\s+\*|use\s|namespace\s)")
_LOG = re.compile(r"\b(?:console|log|logger|logging)\.\w+|\b(?:logLine|dbg)\s*\(|\bstd\.Log\b|file=sys\.stderr")
_STATEMENT = re.compile(r"^[A-Za-z_$][\w$.\[\]]*(?:\s*(?:[+\-*/]?=(?!=))|\s*\()")
_KEYWORD = re.compile(r"^(?:if|for|while|switch|match|return|def|class|fn|pub|let|const|var|assert|raise|"
                      r"throw|with|try|else|elif|catch|except|yield|await|new|function|test|type|super)\b")
_DENO = ("apps/api/", "apps/scheduler/", "packages/server-kit/", "apps/blood-probe/host/", "images/")


@dataclass(frozen=True)
class Change:
    line: int
    column: int
    old: str
    new: str
    operator: str


def _line_changes(code: str, raw: str, language: str):
    """(start, end, new text, operator) within one line; `code` is the line with strings blanked."""
    for match in _BINARY.finditer(code):
        old = match.group(1)
        if old == "||":
            continue
        new = _SWAPS[old]
        yield match.start(1), match.end(1), new, f"{old} to {new}"
    if language == "python":
        for match in re.finditer(r"\band\b", code):
            yield match.start(), match.end(), "or", "and to or"
    true = "True" if language == "python" else "true"
    for match in re.finditer(rf"(?<![\w.]){true}\b", code):
        yield match.start(), match.end(), "False" if language == "python" else "false", "true to false"
    for match in _NUMBER.finditer(code):
        text = match.group(1)
        if "." in text or "e" in text.lower():
            number = float(text.replace("_", ""))
            new = repr(round(number * 1.01, 12) if number else 0.01)
            yield match.start(1), match.end(1), new, "float times 1.01"
        else:
            yield match.start(1), match.end(1), str(int(text.replace("_", "")) + 1), "n to n+1"
    condition = {"python": r"\b(?:if|elif)[ \t]+(.+?):\s*$", "ts": r"\bif[ \t]*\((.*)\)",
                 "blood": r"\bif[ \t]+(?!.*\bis\b)(.+?)[ \t]*\{"}[language]
    match = re.search(condition, code)
    if match:
        start, end = match.span(1)
        if language == "ts":  # the condition ends at the bracket that closes `if (`
            depth, end = 1, start
            while end < len(code) and depth:
                depth += {"(": 1, ")": -1}.get(code[end], 0)
                end += 1
            end -= 1
        inner = raw[start:end]
        new = f"not ({inner})" if language == "python" else f"!({inner})"
        yield start, end, new, "if c to if !c"
    for match in _RETURN.finditer(code):
        start, end = match.span("value")
        value = raw[start:end]
        if language == "python":
            zero = "None"
        elif value.startswith(("\"", "'", "`")):
            zero = '""'
        elif value.startswith("["):
            zero = "[]"
        elif re.match(r"-?\d", value):
            zero = "0"
        else:
            zero = "null as any" if language == "ts" else "0"
        if value.strip() not in (zero, "None", "true", "True"):
            yield start, end, zero, "return zero"


def _statement(code: str, language: str):
    """The change that removes a line which is one whole assignment or call."""
    text = code.strip()
    if not _STATEMENT.match(text) or _KEYWORD.match(text):
        return None
    if sum(text.count(c) for c in "([{") != sum(text.count(c) for c in ")]}"):
        return None
    if text.endswith((",", "(", "[", "{", "=", "+", "-", "*", "/", "&&", "||", ".", "?", ":")):
        return None
    start = len(code) - len(code.lstrip())
    return start, len(code.rstrip()), "pass" if language == "python" else "", "statement removed"


def candidates(source: str, language: str) -> list[Change]:
    """Every change of the source; strings, comments, imports and log lines are left alone."""
    found: list[Change] = []
    masked = mask(source, language).split("\n")
    depth = 0
    for number, (raw, code) in enumerate(zip(source.split("\n"), masked), 1):
        inside = depth > 0  # a continuation line of an open bracket is not a statement of its own
        depth += sum(code.count(c) for c in "([") - sum(code.count(c) for c in ")]")
        if _IMPORT.match(code) or _LOG.search(code):
            continue
        changes = list(_line_changes(code, raw, language))
        whole = None if inside else _statement(code, language)
        if whole:
            changes.append(whole)
        for start, end, new, operator in sorted(changes):
            found.append(Change(number, start + 1, raw[start:end], new, operator))
    return found


def apply(source: str, change: Change) -> str:
    lines = source.split("\n")
    line = lines[change.line - 1]
    start = change.column - 1
    lines[change.line - 1] = line[:start] + change.new + line[start + len(change.old):]
    return "\n".join(lines)


@dataclass
class Commands:
    check: list[list[str]]
    near: list[list[str]]
    rest: list[list[str]]


def commands_for(tree: Path, path: str, blood: str = "blood") -> Commands:
    """The compile check, the nearest tests and the rest of the package's tests for one file."""
    file = Path(path)
    package = "/".join(file.parts[:2]) if file.parts[0] in ("apps", "packages") else str(file.parent)
    if file.suffix == ".py" or path == "tools/bcov/clang":
        run = ["uv", "run", "--frozen", "python"] if (tree / "uv.lock").exists() else [sys.executable]
        pytest = [*run, "-m", "pytest", "-x", "-q", "-p", "no:cacheprovider"]
        compile_it = [sys.executable, "-c",
                      "import sys; compile(open(sys.argv[1], 'rb').read(), sys.argv[1], 'exec')", path]
        mirrored = [p for p in (file.parent / "tests" / f"test_{file.stem}.py",
                                Path("tools/tests") / f"test_{file.stem}.py",
                                file.parent / f"test_{file.stem}.py") if (tree / p).is_file()]
        folder = mirrored[0].parent if mirrored else Path("tools/tests")
        near = [[*pytest, str(mirrored[0])]] if mirrored else []
        return Commands([compile_it], near, [[*pytest, str(folder)]] if (tree / folder).is_dir() else [])
    if file.suffix == ".blood":
        return Commands([[blood, "check"]], [[blood, "test", path]], [[blood, "test", package]])
    if path.startswith(_DENO):
        mirrored = f"{path.removesuffix('.ts')}_test.ts"
        runner = ([sys.executable, "tests/backend/run.py", "test"]
                  if path.startswith(_DENO[:3]) else ["deno", "test", "-A"])
        others = sorted(p.relative_to(tree).as_posix() for p in (tree / package).rglob("*_test.ts"))
        return Commands([["deno", "check", path]],
                        [[*runner, mirrored]] if (tree / mirrored).is_file() else [],
                        [[*runner, *others]] if others else [])
    web = ["-c", "tests/web/vitest.config.ts"] if cov_gate.WEB.match(path) else []
    vitest = ["pnpm", "exec", "vitest"]
    config = next((str(p / "tsconfig.json") for p in file.parents
                   if str(p) != "." and (tree / p / "tsconfig.json").is_file()), None)
    check = [["pnpm", "exec", "tsc", "--noEmit", *(["-p", config] if config else [])]]
    return Commands(check, [[*vitest, "related", path, "--run", "--passWithNoTests", *web]],
                    [[*vitest, "run", package, "--passWithNoTests", *web]])


class Stop(Exception):
    pass


def run_command(argv: list[str], cwd: Path, timeout: float) -> tuple[str, str]:
    """("pass" | "fail" | "none" | "timeout", output); "none" means there was no test to run."""
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1")
    child = subprocess.Popen(argv, cwd=cwd, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                             encoding="utf-8", errors="replace", start_new_session=True)
    try:
        output, _ = child.communicate(timeout=timeout)
    except BaseException as error:
        os.killpg(child.pid, signal.SIGKILL)
        child.communicate()
        if isinstance(error, subprocess.TimeoutExpired):
            return "timeout", ""
        raise
    if child.returncode == 0:
        return "pass", output
    if ("pytest" in argv and child.returncode == 5) or (
            argv[1:2] == ["test"] and child.returncode == 2 and "executed=0" in output):
        return "none", output
    return "fail", output


class Mutator:
    def __init__(self, tree: Path, check: str | None, test: str | None) -> None:
        self.tree = tree
        self.check = check
        self.test = test
        self.took: dict[tuple[str, ...], float] = {}  # seconds of each command on unchanged code

    def limit(self, argv: list[str]) -> float:
        """T_MUT_ONE, or three times what the command takes unchanged: a suite slower than the
        limit would otherwise record every change it misses as a timeout, which passes."""
        return max(T_MUT_ONE, 3 * self.took.get(tuple(argv), 0.0))

    def commands(self, path: str) -> Commands:
        found = commands_for(self.tree, path)
        if self.check:
            found.check = [shlex.split(self.check.replace("{file}", path))]
        if self.test:
            found.near, found.rest = [shlex.split(self.test.replace("{file}", path))], []
        return found

    def baseline(self, commands: Commands) -> None:
        for argv in commands.check + commands.near + commands.rest:
            if tuple(argv) in self.took:
                continue
            began = time.monotonic()
            state, output = run_command(argv, self.tree, max(T_MUT_ONE, 1200))
            if state in ("fail", "timeout"):
                raise Stop(f"tests fail without a change: {shlex.join(argv)}\n{output[-3000:]}")
            self.took[tuple(argv)] = time.monotonic() - began

    def judge(self, commands: Commands) -> tuple[str, str]:
        """(killed | survived | invalid | timeout, what failed)."""
        for argv in commands.check:
            state, _ = run_command(argv, self.tree, T_MUT_ONE * 5)
            if state != "pass":
                return "invalid", shlex.join(argv)
        for argv in commands.near + commands.rest:
            state, output = run_command(argv, self.tree, self.limit(argv))
            if state == "timeout":
                state, output = run_command(argv, self.tree, self.limit(argv))
                if state == "timeout":
                    return "timeout", shlex.join(argv)
            if state == "fail":
                named = re.findall(r"(?m)^FAILED (\S+)", output)
                return "killed", named[0] if named else shlex.join(argv)
        return "survived", ""

    def mutate(self, path: str, change: Change) -> tuple[str, str]:
        file = self.tree / path
        original = file.read_bytes()
        try:
            file.write_bytes(apply(original.decode(), change).encode())
            return self.judge(self.commands(path))
        finally:
            file.write_bytes(original)


def _git(root: Path, *args: str) -> str:
    return subprocess.run(["git", *args], cwd=root, check=True, capture_output=True,
                          encoding="utf-8").stdout.strip()


def needs_backend(tree: Path, files: list[str]) -> bool:
    return (tree / "tests" / "backend" / "run.py").is_file() and any(f.startswith(_DENO[:3]) for f in files)


def reset_stack() -> list[str]:
    """The test database of the backend: its password lives in the tree that made it."""
    return [sys.executable, "tools/devstack.py", "--plan", "04", "reset"]


def install(tree: Path, files: list[str]) -> None:
    """The locked dependencies of the languages that are about to be tested."""
    steps = []
    if any(f.endswith((".ts", ".tsx")) for f in files) and (tree / "pnpm-lock.yaml").is_file():
        steps.append(["pnpm", "install", "--frozen-lockfile", "--prefer-offline"])
    if any(f.endswith(".py") for f in files) and (tree / "uv.lock").is_file():
        steps.append(["uv", "sync", "--locked"])
    if any(f.endswith(".blood") for f in files) and (tree / "tools" / "build.py").is_file():
        steps.append([sys.executable, "tools/build.py", "--info-only"])
    if needs_backend(tree, files):
        # The scheduler tests start the probe worker, and a fresh worktree has no binary.
        steps += [reset_stack(), [sys.executable, "tests/backend/run.py", "build"]]
    for argv in steps:
        if subprocess.run(argv, cwd=tree).returncode != 0:
            raise Stop(f"cannot install the dependencies: {shlex.join(argv)}")


def matches(path: str, globs: list[str]) -> bool:
    return any(fnmatch.fnmatch(path, g) or path.startswith(g.rstrip("/") + "/") for g in globs)


def package_of(path: str) -> str:
    parts = path.split("/")
    return "/".join(parts[:2]) if parts[0] in ("apps", "packages") else parts[0]


def select(sources: dict[str, str], critical: list[str], sample: int | None,
           seed: int) -> list[tuple[str, Change]]:
    """All changes of critical files; a seeded sample of N per package of the others."""
    chosen: list[tuple[str, Change]] = []
    others: dict[str, list[tuple[str, Change]]] = {}
    for path, source in sorted(sources.items()):
        language = LANGUAGES.get(Path(path).suffix, "python")
        changes = [(path, c) for c in candidates(source, language)]
        if matches(path, critical):
            chosen += changes
        else:
            others.setdefault(package_of(path), []).extend(changes)
    for package, changes in sorted(others.items()):
        if sample is not None and len(changes) > sample:
            picked = set(random.Random(f"{seed}:{package}").sample(range(len(changes)), sample))
            changes = [c for i, c in enumerate(changes) if i in picked]
        chosen += changes
    return chosen


def load_equivalents(root: Path) -> list[dict]:
    rows = []
    for path in sorted((root / "specs" / "coverage").glob("*.yaml")):
        for row in cov_gate.load_yaml(path).get("equivalent", []) or []:
            missing = [k for k in ("path", "line", "old", "new", "reason", "refuted_by")
                       if row.get(k) is None or (k in ("reason", "refuted_by") and not row[k])]
            if missing:
                raise Stop(f"{path.name}: equivalent entry without {', '.join(missing)}")
            rows.append(row)
    return rows


def verdict(results: list[dict], equivalents: list[dict], mutated: set[str]) -> list[str]:
    """Why the targets are missed; marks the survivors that are recorded as equivalent."""
    failures = []
    for row in equivalents:
        if row["path"] not in mutated:
            continue
        same = [r for r in results if (r["path"], r["line"], r["old"], r["new"]) ==
                (row["path"], row["line"], str(row["old"]), str(row["new"]))]
        survivors = [r for r in same if r["result"] in ("survived", "equivalent")]
        for result in survivors:
            result["result"] = "equivalent"
        if not survivors:
            failures.append(f"{row['path']}:{row['line']} equivalent entry matches no survivor")
    failures += [f"{r['path']}:{r['line']}:{r['column']} survived: {r['operator']}"
                 for r in results if r["critical"] and r["result"] == "survived"]
    others = [r for r in results if not r["critical"]]
    killed = sum(r["result"] in ("killed", "timeout") for r in others)
    total = killed + sum(r["result"] == "survived" for r in others)
    if total and killed / total < TARGET:
        failures.append(f"only {killed} of {total} changes outside critical files were killed")
    return failures


def _interrupt(*_) -> None:
    raise KeyboardInterrupt


def main(argv: list[str] | None = None, root: Path = REPO) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--critical", nargs="+", default=[], metavar="GLOB")
    parser.add_argument("--paths", nargs="+", default=[], metavar="GLOB")
    parser.add_argument("--sample", type=int, metavar="N")
    parser.add_argument("--seed", type=int)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--check", help="replaces the compile check; {file} is the changed file")
    parser.add_argument("--test", help="replaces the tests; {file} is the changed file")
    args = parser.parse_args(argv)
    if not args.critical and not args.paths:
        parser.error("name files with --critical or --paths")
    if (args.sample is None) != (args.seed is None):
        parser.error("--sample and --seed go together")

    signal.signal(signal.SIGTERM, _interrupt)
    tree = root / ".claude" / "worktrees" / f"mutate-{os.getpid()}"
    backend = False
    try:
        _git(root, "worktree", "add", "--detach", str(tree), "HEAD")
        files = [f for f in cov_gate.tracked_files(tree)
                 if cov_gate.is_source(f) and matches(f, args.critical + args.paths)]
        sources = {f: (tree / f).read_text(encoding="utf-8") for f in files}
        chosen = select(sources, args.critical, args.sample, args.seed or 0)
        if not chosen:
            raise Stop("no file to change")
        equivalents = load_equivalents(root)
        backend = needs_backend(tree, [p for p, _ in chosen])
        install(tree, sorted({p for p, _ in chosen}))
        mutator = Mutator(tree, args.check, args.test)
        for path in sorted({p for p, _ in chosen}):
            mutator.baseline(mutator.commands(path))
        results = []
        for number, (path, change) in enumerate(chosen, 1):
            result, by = mutator.mutate(path, change)
            results.append({"path": path, **asdict(change), "result": result, "killed_by": by,
                            "critical": matches(path, args.critical)})
            print(f"{number}/{len(chosen)} {path}:{change.line}:{change.column} "
                  f"{change.operator}: {result}", flush=True)
        failures = verdict(results, equivalents, set(sources))
        report = {"commit": _git(tree, "rev-parse", "HEAD"), "seed": args.seed, "sample": args.sample,
                  "counts": {r: sum(x["result"] == r for x in results)
                             for r in ("killed", "survived", "invalid", "timeout", "equivalent")},
                  "failures": failures, "results": results}
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(report, indent=1) + "\n", encoding="utf-8")
    except (Stop, cov_gate.GateError) as error:
        print(f"mutate: {error}", file=sys.stderr)
        return 1
    finally:
        if backend and tree.exists():
            subprocess.run(reset_stack(), cwd=tree, check=False)
        if tree.exists():
            _git(root, "worktree", "remove", "--force", str(tree))
        _git(root, "worktree", "prune")
    for failure in failures:
        print(failure)
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
