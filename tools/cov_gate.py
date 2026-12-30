"""Run every language's coverage and fail on any line, branch or function no test reaches.

    python3 tools/cov_gate.py [--plan NN] [--evidence DIR] [--from-raw DIR] [--verbose]

Exit 0 at 100%, 1 on a gap or missing data, 2 on bad arguments.
"""
from __future__ import annotations

import argparse
import ast
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path

import check_ownership
from bcov.srcmask import LANGUAGES, mask

REPO = Path(__file__).resolve().parents[1]
FOLDERS = ("apps", "packages", "tools", "reference", "images", "tests")
EXTRA_SOURCES = ("tools/bcov/clang",)
APPS = {"bmat": "apps/bmat-cli", "bqchem": "apps/bqchem-cli", "blood-probe": "apps/blood-probe"}
BLOOD_PACKAGE = re.compile(r"(?:(?:apps|packages)/[^/]+/)?")
WEB = re.compile(r"(?:packages/(?:design-tokens|ui|ui-science|web-client)|apps/web|tests/web)/")
# These Deno tests need Linux and Postgres (run.py) or have a `coverage` step of their own.
NOT_PLAIN_DENO = ("apps/api/", "apps/scheduler/", "packages/server-kit/", "images/",
                  "apps/blood-probe/host/", "tests/")
REPORTS = ("lcov.info", "coverage.json", "bcov.json")
COUNTED_UNDER_TESTS = re.compile(
    r"tests/(?:backend/run\.py|integration/.*\.py|integration/helpers/.*|e2e/.*\.py)")
NEVER_COUNTED = ("tests/quality/canary/", "tests/quality/blood-forms/")
_TEST = re.compile(r"(?:\.(?:test|spec)\.tsx?|_test\.tsx?|(?:^|/)test_[^/]*\.py|_tests\.blood)$")
# `testdata/` holds what tests read or type-check, so it is part of the tests.
_NOT_SOURCE = re.compile(r"(?:\.stories\.tsx?|\.config\.ts|\.d\.ts)$|(?:^|/)testdata/")
_MARKER = re.compile(r"(?://|/\*|#)\s*((?:v8|istanbul|c8) ignore|deno-coverage-ignore|"
                     r"pragma:\s*no\s*(?:cover|branch))")
KINDS = ("generated", "other_platform", "isolated", "unreachable")
# These two claim something a command can prove, so the row carries that command.
CHECKED_KINDS = ("generated", "isolated")
# Deno says nothing about these in a child it kills; a step must end its children with SIGTERM.
STEP_TIMEOUT_S = 1200


class GateError(Exception):
    pass


@dataclass
class Cov:
    """What one or more runs saw of one file. A key is hit when any run reached it."""

    lines: dict[int, bool] = field(default_factory=dict)
    branches: dict[tuple, bool] = field(default_factory=dict)  # key starts with the line
    functions: dict[tuple, bool] = field(default_factory=dict)  # key is (line, name)
    compiler_blocks: int = 0

    def add(self, other: "Cov") -> None:
        for mine, theirs in ((self.lines, other.lines), (self.branches, other.branches),
                             (self.functions, other.functions)):
            for key, hit in theirs.items():
                mine[key] = mine.get(key, False) or hit
        self.compiler_blocks = max(self.compiler_blocks, other.compiler_blocks)


@dataclass(frozen=True)
class Gap:
    path: str
    line: int
    what: str

    def __str__(self) -> str:
        return f"{self.path}:{self.line} {self.what}" if self.line else f"{self.path} {self.what}"


@dataclass
class Run:
    name: str
    commands: list[list[str]]
    heavy: bool = True
    env: dict[str, str] = field(default_factory=dict)
    timeout_s: int = STEP_TIMEOUT_S


def relative(path: str, root: Path) -> str:
    """A repository path, also for data made in a container."""
    path = path.removeprefix("file://")
    for prefix in (f"{root}/", f"{root.resolve()}/", "/app/", "/repo/"):
        if path.startswith(prefix):
            return path[len(prefix):]
    return path.removeprefix("./")


def parse_lcov(text: str, root: Path = REPO) -> dict[str, Cov]:
    files: dict[str, Cov] = {}
    current: Cov | None = None
    names: dict[str, int] = {}
    for line in text.splitlines():
        tag, _, value = line.partition(":")
        if tag == "SF":
            current = files.setdefault(relative(value, root), Cov())
            names = {}
        elif current is None:
            continue
        elif tag == "DA":
            number, hits = value.split(",")[:2]
            current.lines[int(number)] = current.lines.get(int(number), False) or int(hits) > 0
        elif tag == "BRDA":
            number, block, branch, taken = value.split(",")
            key = (int(number), block, branch)
            current.branches[key] = current.branches.get(key, False) or taken not in ("-", "0")
        elif tag == "FN":
            parts = value.split(",")
            names[parts[-1]] = int(parts[0])
            current.functions.setdefault((int(parts[0]), parts[-1]), False)
        elif tag == "FNDA":
            hits, name = value.split(",", 1)
            if name in names and int(hits) > 0:
                current.functions[(names[name], name)] = True
        elif tag == "end_of_record":
            current = None
    return files


def parse_coveragepy(obj: dict, root: Path = REPO) -> dict[str, Cov]:
    files = {}
    for path, data in obj["files"].items():
        cov = Cov()
        cov.lines = {n: True for n in data["executed_lines"]}
        cov.lines.update({n: False for n in data["missing_lines"]})
        for key, hit in (("executed_branches", True), ("missing_branches", False)):
            for start, end in data.get(key, []):
                cov.branches[(start, str(end))] = hit
        for name, function in data.get("functions", {}).items():
            body = function["executed_lines"] + function["missing_lines"]
            if name and body:
                line = function.get("start_line") or min(body)
                cov.functions[(line, name)] = bool(function["executed_lines"])
        files[relative(path, root)] = cov
    return files


def parse_bcov(obj: dict, root: Path = REPO) -> dict[str, Cov]:
    if obj.get("schema") != "bcov/1":
        raise GateError(f"not a bcov/1 report: {obj.get('schema')!r}")
    files = {}
    for data in obj["files"]:
        cov = Cov(compiler_blocks=data["compiler_blocks"])
        cov.lines = {int(n): hit for n, hit in data["lines"].items()}
        seen: dict[tuple, int] = {}
        for branch in data["branches"]:
            position = (branch["line"], branch["column"])
            seen[position] = seen.get(position, 0) + 1
            cov.branches[(*position, seen[position])] = branch["taken"]
        cov.functions = {(f["line"], f["name"]): f["called"] for f in data["functions"]}
        files[relative(data["path"], root)] = cov
    return files


def join(reports: list[dict[str, Cov]]) -> dict[str, Cov]:
    joined: dict[str, Cov] = {}
    for report in reports:
        for path, cov in report.items():
            joined.setdefault(path, Cov()).add(cov)
    return joined


def has_statements(source: str, language: str) -> bool:
    """False for a file that only declares types or says nothing."""
    if language == "python":
        body = ast.parse(source).body
        return any(not (isinstance(n, ast.Expr) and isinstance(n.value, ast.Constant)) for n in body)
    masked = mask(source, language)
    if language == "blood":
        return bool(re.search(r"\b(?:fn|test)\b", masked))
    masked = re.sub(r"(?m)^\s*(?:import\s+type\b|export\s+type\s*\{)[^;]*;", "", masked)
    masked = re.sub(r"(?m)^\s*export\s*\{\s*\}\s*;?", "", masked)
    head = re.compile(r"(?m)^\s*(?:export\s+)?(?:declare\s+)?(?:interface\s+\w+[^{]*\{|type\s+\w+[^=]*=)")
    while found := head.search(masked):
        end = found.end()
        depth = 1 if found.group().rstrip().endswith("{") else 0
        interface = depth == 1
        while end < len(masked):
            c = masked[end]
            depth += 1 if c in "{([" else -1 if c in "})]" else 0
            end += 1
            if (interface and depth == 0) or (not interface and c == ";" and depth == 0):
                break
        masked = masked[:found.start()] + masked[end:]
    return bool(masked.strip(" \t\r\n;"))


def is_source(path: str, folders: tuple[str, ...] = FOLDERS) -> bool:
    if path in EXTRA_SOURCES:
        return True
    if path.split("/")[0] not in folders or Path(path).suffix not in LANGUAGES:
        return False
    if path.endswith(".js") or _TEST.search(path) or _NOT_SOURCE.search(path):
        return False
    if path.startswith(NEVER_COUNTED) or path.endswith("/build_info.blood"):
        return False
    return not path.startswith("tests/") or bool(COUNTED_UNDER_TESTS.fullmatch(path))


def counts_for(path: str, root: Path) -> set[str]:
    """The plans that measure a file: a scaffold placeholder belongs to whoever filled it."""
    owners = check_ownership.owner(path, root)
    return owners - {"01"} or owners


def tracked_files(root: Path) -> list[str]:
    listed = subprocess.run(["git", "ls-files", "-co", "--exclude-standard", "-z"], cwd=root,
                            capture_output=True, encoding="utf-8")
    if listed.returncode == 0 and listed.stdout:
        names = listed.stdout.split("\0")
    else:
        names = [p.relative_to(root).as_posix() for p in root.rglob("*")
                 if not {".dev", "node_modules", "__pycache__"} & set(p.relative_to(root).parts)]
    return sorted(n for n in names if n and (root / n).is_file())


def python_command() -> list[str]:
    """An interpreter that has the pinned packages; `ci.py` may run us with the system's one."""
    if importlib.util.find_spec("pytest_cov") and importlib.util.find_spec("yaml"):
        return [sys.executable]
    return ["uv", "run", "--frozen", "--project", str(REPO), "python"]


def load_yaml(path: Path) -> dict:
    code = "import json,sys,yaml; print(json.dumps(yaml.safe_load(open(sys.argv[1], encoding='utf-8'))))"
    done = subprocess.run([*python_command(), "-c", code, str(path)], capture_output=True,
                          encoding="utf-8")
    if done.returncode != 0:
        raise GateError(f"{path}: {done.stderr.strip()}")
    return json.loads(done.stdout) or {}


def load_exclusions(root: Path, plan: str | None) -> list[dict]:
    rows = []
    for path in sorted((root / "specs" / "coverage").glob(f"{plan or '*'}.yaml")):
        for row in load_yaml(path).get("exclusions", []) or []:
            missing = [k for k in ("path", "lines", "kind", "reason") if not row.get(k)]
            if missing:
                raise GateError(f"{path.name}: exclusion without {', '.join(missing)}")
            if row["kind"] not in KINDS:
                raise GateError(f"{path.name}: unknown exclusion kind {row['kind']!r}")
            if row["kind"] in CHECKED_KINDS and not row.get("check"):
                raise GateError(f"{path.name}: an exclusion of kind {row['kind']} needs `check`, "
                                "the command that proves it")
            rows.append(row)
    return rows


def excluded_lines(value) -> set[int]:
    """`12`, `"12-20"` or a list of either."""
    result: set[int] = set()
    for item in value if isinstance(value, list) else [value]:
        first, _, last = str(item).partition("-")
        result.update(range(int(first), int(last or first) + 1))
    return result


def gaps(joined: dict[str, Cov], sources: dict[str, str], exclusions: list[dict]) -> list[Gap]:
    """`sources` is path -> text of every file that must be measured."""
    if not sources:
        return [Gap(".", 0, "no source files")]
    found: list[Gap] = []
    used: set[int] = set()

    def excluded(path: str, line: int) -> bool:
        rows = [i for i, row in enumerate(exclusions)
                if row["path"] == path and line in excluded_lines(row["lines"])]
        used.update(rows)
        return bool(rows)

    for path, text in sorted(sources.items()):
        language = LANGUAGES.get(Path(path).suffix, "python")
        for match in _MARKER.finditer(text):
            found.append(Gap(path, text.count("\n", 0, match.start()) + 1,
                             f"exclusion marker `{match.group(1)}`"))
        cov = joined.get(path)
        if cov is None:
            if has_statements(text, language) and not excluded(path, 1):
                found.append(Gap(path, 1, "no test loads it (0%)"))
            continue
        for (line, name), hit in sorted(cov.functions.items()):
            if not hit and not excluded(path, line):
                found.append(Gap(path, line, f"function not called: {name}"))
        for line, hit in sorted(cov.lines.items()):
            if not hit and not excluded(path, line):
                found.append(Gap(path, line, "line not run"))
        for key, hit in sorted(cov.branches.items()):
            if not hit and not excluded(path, key[0]):
                found.append(Gap(path, key[0], "branch not taken"))
    found += [Gap(row["path"], min(excluded_lines(row["lines"])), "unused exclusion")
              for i, row in enumerate(exclusions) if i not in used and row["path"] in sources]
    # A row for a file that is not there at all is unused too.
    found += [Gap(row["path"], 0, "unused exclusion") for i, row in enumerate(exclusions)
              if i not in used and row["path"] not in sources]
    return sorted(set(found), key=lambda g: (g.path, g.line, g.what))


def vitest_run(name: str, root: Path, out: Path, tests: list[str], sources: list[str],
               config: str | None) -> Run:
    local = root / "node_modules" / ".bin" / "vitest"
    argv = [str(local)] if local.exists() else ["pnpm", "exec", "vitest"]
    argv += ["run", *(["-c", config] if config else []),
             "--coverage.enabled=true", "--coverage.provider=v8", "--coverage.reporter=lcov",
             f"--coverage.reportsDirectory={out / name}",
             *(f"--coverage.include={p}" for p in sources), *tests]
    return Run(name, [argv])


def deno_run(out: Path, tests: list[str]) -> Run:
    raw = out / "deno" / "raw"
    return Run("deno", [["deno", "test", f"--coverage={raw}", "-A", *tests],
                        ["deno", "coverage", str(raw), "--lcov", f"--output={out / 'deno' / 'lcov.info'}"]],
               env={"DENO_COVERAGE_DIR": str(raw)})


def unique_modules(tests: list[str]) -> list[list[str]]:
    """Splits `tests` so that no group holds two files of one name: pytest imports a test file
    by its name alone and refuses the second."""
    groups: list[dict[str, str]] = []
    for test in tests:
        name = test.rsplit("/", 1)[-1]
        free = next((group for group in groups if name not in group), None)
        if free is None:
            free = {}
            groups.append(free)
        free[name] = test
    return [list(group.values()) for group in groups]


def pytest_run(out: Path, tests: list[str]) -> Run:
    argv = [*python_command(), "-m", "pytest", "-p", "no:cacheprovider", "--cov", "--cov-branch",
            "--cov-fail-under=0", f"--cov-report=json:{out / 'python' / 'coverage.json'}",
            "-m", "not timing and not science"]
    # One pytest process per group; each later one adds to the data of the ones before.
    commands = [[*argv, *(["--cov-append"] if i else []), *group]
                for i, group in enumerate(unique_modules(tests))]
    return Run("python", commands, env={"COVERAGE_FILE": str(out / "python" / ".coverage")})


def bcov_run(root: Path, out: Path, packages: list[str], binary_tests: list[str]) -> Run:
    argv = [*python_command(), str(REPO / "tools" / "bcov" / "report.py"),
            "--packages", *(str(root / p) for p in packages), "--out", str(out / "bcov" / "bcov.json")]
    if binary_tests:
        command = [*python_command(), "-m", "pytest", "-p", "no:cacheprovider",
                   "-m", "heavy and not timing and not science", *binary_tests]
        argv += ["--run", " ".join(f"'{a}'" if " " in a else a for a in command)]
    # One command that builds and runs every package in turn.
    return Run("bcov", [argv], timeout_s=STEP_TIMEOUT_S * len(packages))


def coverage_steps(root: Path, files: list[str], plan: str | None) -> list[tuple[str, list[str], set[str]]]:
    """(name, argv, owners) of every `ci.steps.json` entry with stage `coverage`."""
    steps = []
    for path in files:
        if path.rsplit("/", 1)[-1] != "ci.steps.json":
            continue
        owners = check_ownership.owner(path, root) if plan else set()
        for entry in json.loads((root / path).read_text(encoding="utf-8")):
            if entry["stage"] == "coverage" and (plan is None or plan in owners):
                steps.append((entry["name"], entry["argv"], owners))
    return steps


def planned_runs(root: Path, out: Path, files: list[str], sources: list[str],
                 plan: str | None) -> list[Run]:
    """The runs that together measure `sources`, using the tests the plan owns."""
    tests = [f for f in files if _TEST.search(f) and not f.startswith(NEVER_COUNTED)
             and (plan is None or plan in counts_for(f, root))]
    typescript = [s for s in sources if s.endswith((".ts", ".tsx"))]
    runs = []
    vitest = [f for f in tests if re.search(r"\.test\.tsx?$", f)]
    web = [f for f in vitest if WEB.match(f)]
    plain = [f for f in vitest if not WEB.match(f)]
    if plain:
        runs.append(vitest_run("vitest", root, out, plain,
                               [s for s in typescript if not WEB.match(s)], None))
    if web:
        config = "tests/web/vitest.config.ts"
        runs.append(vitest_run("vitest-web", root, out, web,
                               [s for s in typescript if WEB.match(s)],
                               config if (root / config).is_file() else None))
    deno = [f for f in tests if re.search(r"_test\.tsx?$", f) and not f.startswith(NOT_PLAIN_DENO)]
    if deno:
        runs.append(deno_run(out, deno))
    # A folder of tests/ or reference/ with a `coverage` step of its own (it needs a stack) is run by that step only.
    own_step = {name.rsplit("/", 1)[0] + "/" for name in files
                if name.startswith(("tests/", "reference/")) and name.endswith("/ci.steps.json")
                and any(e["stage"] == "coverage" for e in json.loads((root / name).read_text("utf-8")))}
    python = [f for f in tests if f.endswith(".py") and not f.startswith("tests/release/unit/")
              and not f.startswith(tuple(own_step))]
    if python and any(s.endswith(".py") or s in EXTRA_SOURCES for s in sources):
        runs.append(pytest_run(out, python))
    packages = sorted({BLOOD_PACKAGE.match(s).group().rstrip("/") or "." for s in sources
                       if s.endswith(".blood") and "/src/" in f"/{s}"})
    if packages:
        binaries = []
        if any(p.startswith("apps/") for p in packages):
            for name in python:
                text = (root / name).read_text(encoding="utf-8")
                if name.startswith("tools/tests/") and "mark.heavy" in text and re.search(r"dist|b(mat|qchem)_path\(", text):
                    binaries.append(name)
        runs.append(bcov_run(root, out, packages, binaries))
    return runs


def step_runs(root: Path, out: Path, files: list[str], plan: str | None) -> list[Run]:
    runs = [Run(name, [argv], env={"BSTUDIO_COVERAGE_DIR": str(out)})
            for name, argv, _ in coverage_steps(root, files, plan)]
    backend = "tests/backend/run.py"
    covered = any(backend in " ".join(c) for r in runs for c in r.commands)
    if backend in files and plan in (None, "04") and not covered:
        runs.append(Run("backend", [[sys.executable, backend, "test", "--coverage", str(out / "backend")]]))
    return runs


def execute(run: Run, root: Path, out: Path, verbose: bool) -> str | None:
    """Runs one measurement; returns why it failed, or None."""
    (out / run.name).mkdir(parents=True, exist_ok=True)
    heavy = root / "tools" / "heavy.py"
    env = dict(os.environ, **run.env)
    for command in run.commands:
        if run.heavy and heavy.is_file():
            command = [sys.executable, str(heavy), "--timeout-s", str(run.timeout_s), "--", *command]
        if verbose:
            print(f"{run.name}: {' '.join(command)}  (raw data in {out / run.name})", flush=True)
        done = subprocess.run(command, cwd=root, env=env)
        if done.returncode != 0:
            return f"{run.name}: command failed with exit {done.returncode}"
    return None


def read_reports(folder: Path, name: str, root: Path) -> list[dict[str, Cov]]:
    """The raw reports of one run; a run that wrote none is an error, never 100%."""
    reports = []
    for file in REPORTS:
        path = folder / name / file
        if not path.is_file() or path.stat().st_size == 0:
            continue
        try:
            if file == "lcov.info":
                report = parse_lcov(path.read_text(encoding="utf-8"), root)
            else:
                parse = parse_bcov if file == "bcov.json" else parse_coveragepy
                report = parse(json.loads(path.read_text(encoding="utf-8")), root)
        except (ValueError, KeyError) as error:
            raise GateError(f"{name}: {file} cannot be read: {error!r}") from None
        if not report:
            raise GateError(f"{name}: no data, {file} is empty")
        reports.append(report)
    if not reports:
        raise GateError(f"{name}: no data, none of {', '.join(REPORTS)} was written")
    return reports


def inventory_gaps(folder: Path) -> list[Gap]:
    """Every named constraint and trigger of schema `app` must be violated by a test."""
    path = folder / "backend" / "constraints.json"
    if not path.is_file():
        return [Gap("constraints.json", 0, "no data: the constraint inventory was not written")]
    rows = json.loads(path.read_text(encoding="utf-8"))
    if not rows:
        return [Gap("constraints.json", 0, "no data: the constraint inventory is empty")]
    return [Gap(f"app.{row['table']}", 0, f"constraint {row['name']} is never violated by a test")
            for row in rows if not row["violated_by"]]


def totals(joined: dict[str, Cov], sources: dict[str, str]) -> dict:
    result = {}
    for kind in ("lines", "branches", "functions"):
        values = [hit for path in sources if path in joined
                  for hit in getattr(joined[path], kind).values()]
        result[kind] = {"total": len(values), "hit": sum(values)}
    return result


def git_output(root: Path, *args: str) -> str:
    done = subprocess.run(["git", *args], cwd=root, capture_output=True, encoding="utf-8")
    return done.stdout.strip() if done.returncode == 0 else ""


def main(argv: list[str] | None = None, root: Path = REPO,
         folders: tuple[str, ...] = FOLDERS) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--plan", choices=check_ownership.PLANS)
    parser.add_argument("--evidence", type=Path)
    parser.add_argument("--from-raw", type=Path)
    parser.add_argument("--verbose", action="store_true")
    args = parser.parse_args(argv)
    root = root.resolve()
    work = root / ".dev" / "coverage" / (args.plan or "all")
    raw = args.from_raw.resolve() if args.from_raw else work / "raw"

    files = tracked_files(root)
    names = [f for f in files if is_source(f, folders)
             and (args.plan is None or args.plan in counts_for(f, root))]
    sources = {f: (root / f).read_text(encoding="utf-8") for f in names}
    problems: list[str] = []
    reports: list[dict[str, Cov]] = []
    found: list[Gap] = []
    try:
        exclusions = load_exclusions(root, args.plan)
        runs = (planned_runs(root, raw, files, names, args.plan)
                + step_runs(root, raw, files, args.plan)) if names else []
        if not args.from_raw:
            shutil.rmtree(raw, ignore_errors=True)
            raw.mkdir(parents=True)
            engines = [name for name, folder in APPS.items() if (root / folder).is_dir()]
            if engines and (root / "tools" / "build.py").is_file() and runs:
                failed = execute(Run("build", [[sys.executable, "tools/build.py", *engines]]),
                                 root, raw, args.verbose)
                problems += [failed] if failed else []
            for run in runs:
                failed = execute(run, root, raw, args.verbose)
                problems += [failed] if failed else []
            checked: dict[tuple, int] = {}
            for row in exclusions:
                if row["kind"] not in CHECKED_KINDS:
                    continue
                command = tuple(row["check"])
                if command not in checked:
                    checked[command] = subprocess.run(command, cwd=root).returncode
                if checked[command] != 0:
                    what = ("differs from its generator" if row["kind"] == "generated"
                            else "its check failed")
                    problems.append(f"{row['path']}: {what}")
        for run in runs:
            try:
                reports += read_reports(raw, run.name, root)
            except GateError as error:
                problems.append(str(error))
        joined = join(reports)
        found = gaps(joined, sources, exclusions)
        if any(run.name == "backend" for run in runs):
            found += inventory_gaps(raw)
    except GateError as error:
        problems.append(str(error))
        joined, exclusions = join(reports), []

    for line in problems + [str(g) for g in found]:
        print(line)
    summary = {
        "commit": git_output(root, "rev-parse", "HEAD"),
        "dirty": bool(git_output(root, "status", "--porcelain")),
        "files": len(sources),
        **totals(joined, sources),
        "exclusions": len(exclusions),
        "compiler_blocks": {p: c.compiler_blocks for p, c in sorted(joined.items()) if c.compiler_blocks},
        "gaps": problems + [str(g) for g in found],
    }
    work.mkdir(parents=True, exist_ok=True)
    (work / "summary.json").write_text(json.dumps(summary, indent=1) + "\n", encoding="utf-8")
    if args.evidence:
        (args.evidence / "coverage").mkdir(parents=True, exist_ok=True)
        shutil.copy(work / "summary.json", args.evidence / "coverage" / "summary.json")
    for language, suffixes in (("TypeScript", (".ts", ".tsx")), ("Python", (".py", "clang")),
                               ("Blood", (".blood",))):
        mine = {p: t for p, t in sources.items() if p.endswith(suffixes)}
        if mine:
            count = totals(joined, mine)
            print(f"{language}: " + ", ".join(f"{k} {v['hit']}/{v['total']}" for k, v in count.items()))
    print(f"exclusions: {len(exclusions)}")
    return 1 if problems or found else 0


if __name__ == "__main__":
    sys.exit(main())
