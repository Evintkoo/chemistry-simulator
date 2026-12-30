"""Turn the tests of a package into ordinary functions of a program that can be built."""
from __future__ import annotations

import json
import re
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from srcmask import mask  # noqa: E402

LEFT_OUT = {"timing", "science"}
MAX_ROUNDS = 10
SEEDS = range(8)
_CALLS_MAIN = re.compile(r"(?<![\w.])main\s*\(")
_ATTRIBUTE = re.compile(r"@(\w+)(?:\(([^()]*)\))?\s*")
_TEST = re.compile(r'(?m)^[ \t]*((?:@\w+(?:\([^()\n]*\))?\s*)*)(test\s*"[^"\n]*"\s*(\([^)]*\))?\s*\{)')


@dataclass
class Converted:
    fn: str
    name: str
    tags: list[str]
    seeded: bool
    namespace: str = ""
    inline: str = ""  # the body of a test that calls `main`: only a program root may do that
    timeout_s: int = 0  # what its own `@timeout` allows; 0 when it declares none

    @property
    def qualified(self) -> str:
        return f"{self.namespace}.{self.fn}" if self.namespace else self.fn


class ConvertError(Exception):
    pass


def _closing_brace(masked: str, opening: int) -> int:
    depth = 0
    for i in range(opening, len(masked)):
        if masked[i] == "{":
            depth += 1
        elif masked[i] == "}":
            depth -= 1
            if depth == 0:
                return i
    raise ConvertError("a test block is not closed")


def _runs_here(attributes: list[tuple[str, str]]) -> bool:
    system = {"darwin": "macos", "win32": "windows"}.get(sys.platform, "linux")
    for name, args in attributes:
        if name == "skip":
            return False
        if name == "target" and f'"{system}"' not in args:
            return False
    return True


def _without_host(source: str) -> str:
    """Only a test or `main` may grant `std.sys.Host`; the converted function is neither.

    Its block then asks for the services it uses, which `solve` writes into `needs`.
    """
    masked = mask(source, "blood")
    for found in reversed(list(re.finditer(r"provide\s*\{([^{}]*)\}[ \t]*", masked))):
        services = [x.strip() for x in found.group(1).split(",") if x.strip()]
        if "std.sys.Host" not in services:
            continue
        others = [x for x in services if x != "std.sys.Host"]
        kept = f"provide {{ {', '.join(others)} }} " if others else ""
        kept += "\n" * source.count("\n", found.start(), found.end())
        source = source[:found.start()] + kept + source[found.end():]
    return source


def convert(source: str, start: int = 0) -> tuple[str, list[Converted]]:
    """Each test block becomes `pub fn cov_test_N`; the line count does not change."""
    source = _without_host(source)
    masked = mask(source, "blood")
    found = re.search(r"(?m)^namespace\s+([\w.#]+)", masked)
    namespace = found.group(1) if found else ""
    tests: list[Converted] = []
    pieces: list[str] = []
    done = 0
    for match in _TEST.finditer(masked):
        if masked.count("{", 0, match.start()) != masked.count("}", 0, match.start()):
            continue
        head = source[match.start():match.end()]
        attribute_text = source[match.start(1):match.end(1)]
        attributes = [(m.group(1), m.group(2) or "") for m in _ATTRIBUTE.finditer(attribute_text)]
        name = re.search(r'test\s*"([^"\n]*)"', source[match.start(2):match.end(2)]).group(1)
        params = match.group(3) or ""
        if "Tape" in params:
            raise ConvertError(f'test "{name}" takes a std.Tape; write it with verify.property')
        tags = [tag for kind, args in attributes if kind == "tag"
                for tag in re.findall(r'"([^"]*)"', args)]
        # A `///` above attributes would be left hanging in front of blank lines, which Blood refuses.
        pieces.append(re.sub(r"(?m)^([ \t]*)///(?=[^\n]*\n(?:[ \t]*///[^\n]*\n)*\Z)", r"\1//",
                             source[done:match.start()]))
        if LEFT_OUT & set(tags) or not _runs_here(attributes):
            done = _closing_brace(masked, match.end() - 1) + 1
            pieces.append("\n" * source.count("\n", match.start(), done))
            continue
        test = Converted(f"cov_test_{start + len(tests)}", name, tags, bool(params), namespace)
        for kind, args in attributes:
            if kind == "timeout" and (found_ms := re.search(r"ms:\s*(\d+)", args)):
                test.timeout_s = int(found_ms.group(1)) // 1000
        tests.append(test)
        closing = _closing_brace(masked, match.end() - 1)
        if _CALLS_MAIN.search(masked, match.end(), closing):
            body = source[match.end():closing]
            for call in reversed(list(_CALLS_MAIN.finditer(masked, match.end(), closing))):
                body = (body[:call.start() - match.end()] + f"{namespace}.main("
                        + body[call.end() - match.end():])
            test.inline = body.strip("\n")
            done = closing + 1
            pieces.append("\n" * source.count("\n", match.start(), done))
            continue
        signature = f"pub fn {test.fn}{'(seed: u64)' if test.seeded else '()'} {{"
        pieces.append("\n" * head.count("\n") + signature)
        done = match.end()
    pieces.append(source[done:])
    return "".join(pieces), tests


def _clause(word: str, names: set[str]) -> str:
    return f" {word} {{ {', '.join(sorted(names))} }}" if names else ""


Effects = dict[str, tuple[set[str], set[str]]]


def add_effects(source: str, tests: list[Converted], effects: Effects) -> str:
    """Writes the `needs` and `fails` clauses found so far into the converted signatures."""
    for test in tests:
        needs, fails = effects.get(test.qualified, (set(), set()))
        clauses = _clause("needs", needs) + _clause("fails", fails)
        pattern = rf"(pub fn {test.fn}\((?:seed: u64)?\))(?: (?:needs|fails) \{{[^}}]*\}})* \{{"
        source = re.sub(pattern, lambda m: m.group(1) + clauses + " {", source, count=1)
    return source


def main_source(tests: list[Converted], effects: Effects) -> str:
    """The program that runs the test whose number it gets; the second argument is the seed."""
    needs, fails = effects.get("bcov_main.main", (set(), set()))
    lines = [
        "namespace bcov_main",
        "",
        "pub layer FailFast: std.test.Asserts { fn check(site: u64, ok: bool) { assert ok } }",
        "",
        f"pub fn main(){_clause('needs', needs)}{_clause('fails', fails)} {{",
        "    let a = std.os.args()",
        "    provide { bcov_main.FailFast } {",
    ]
    for number, test in enumerate(tests):
        argument = ""
        if test.seeded:
            argument = " ".join(f'if a[1] == "{s}" {{ {s}u64 }} else' for s in SEEDS[:-1])
            argument = f"{argument} {{ {SEEDS[-1]}u64 }}"
        if test.inline:
            seed = f"\n            let seed = {argument}" if test.seeded else ""
            lines.append(f'        if a[0] == "{number}" {{{seed}\n{test.inline}\n        }}')
            continue
        question = "?" if effects.get(test.qualified, (set(), set()))[1] else ""
        lines.append(f'        if a[0] == "{number}" {{ {test.qualified}({argument}){question} }}')
    return "\n".join(lines + ["    }", "}", ""])


_WHERE = re.compile(r"\(([\w.#]*?\.?(?:cov_test_\d+|main))\) at ")
_NEEDS = re.compile(r"write `needs \{ ([^}]*) \}`")
_FAILS = re.compile(r"add `([\w.#]+)` to this function's `fails")


def read_diagnostic(text: str) -> tuple[str, set[str], set[str]] | None:
    """(function, needs to add, fails to add) named by one compiler message, or None."""
    where = _WHERE.search(text)
    needs = _NEEDS.search(text)
    fails = _FAILS.search(text)
    if not where or not (needs or fails):
        return None
    return (where.group(1),
            {n.strip() for n in needs.group(1).split(",")} if needs else set(),
            {fails.group(1)} if fails else set())


def blood(args: list[str], cwd: Path, env: dict[str, str]) -> subprocess.CompletedProcess:
    return subprocess.run(["blood", *args], cwd=cwd, env=env, capture_output=True,
                          encoding="utf-8", errors="replace")


@dataclass
class Tree:
    """A copy of the sources with converted tests, waiting for its `needs` and `fails`."""
    root: Path
    package: Path
    files: dict[Path, tuple[str, list[Converted]]]
    db: Path
    env: dict[str, str]

    @property
    def tests(self) -> list[Converted]:
        return [t for _, tests in self.files.values() for t in tests]

    def write(self, effects: Effects) -> None:
        for path, (source, tests) in self.files.items():
            path.write_text(add_effects(source, tests, effects), encoding="utf-8")
        (self.package / "src" / "bcov_main.blood").write_text(
            main_source(self.tests, effects), encoding="utf-8")


def solve(tree: Tree) -> int:
    """Adds the `needs` and `fails` the compiler asks for; returns the number of rounds."""
    effects: Effects = {}
    for rounds in range(MAX_ROUNDS + 1):
        tree.write(effects)
        result = blood(["--db", str(tree.db), "--json", "--all-errors", "check"],
                       tree.package, tree.env)
        messages = diagnostics(result.stdout)
        if result.returncode == 0:
            return rounds
        added = False
        for message in messages:
            found = read_diagnostic(message)
            if found is None:
                continue
            function, needs, fails = found
            have = effects.setdefault(function, (set(), set()))
            added = added or not (needs <= have[0] and fails <= have[1])
            have[0].update(needs)
            have[1].update(fails)
        if not added:
            break
    first = messages[0] if messages else (result.stdout + result.stderr)[:2000]
    raise ConvertError(f"blood check still fails after {rounds} rounds: {first}")


def diagnostics(stdout: str) -> list[str]:
    try:
        report = json.loads(stdout)
    except ValueError:
        return []
    return [d if isinstance(d, str) else json.dumps(d) for d in report.get("diagnostics", [])]
