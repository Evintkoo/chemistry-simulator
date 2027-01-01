import json
import os
import signal
import subprocess
import sys
import time
from pathlib import Path

import pytest

import mutate

REPO = Path(__file__).resolve().parents[2]

SNIPPETS = {
    "python": ('import os\n'
               'def f(a, b):\n'
               '    total = a + b\n'
               '    if a < b and True:\n'
               '        return total * 2\n'
               '    print("a < 1", file=sys.stderr)  # a < 1\n'),
    "ts": ('import { x } from "./x.ts";\n'
           'export function f(a: number, b: number) {\n'
           '  if (a <= g(b)) return a === b && true;\n'
           '  total += 1.5;\n'
           '  console.log(a + 1);\n'
           '}\n'),
    "blood": ('namespace demo\n'
              'pub fn f(a: i64, b: i64) -> i64 {\n'
              '    if a >= b {\n'
              '        return a == 3i64\n'
              '    }\n'
              '    g(a > b) // a > 0\n'
              '}\n'),
}
EXPECTED = {
    "python": [(3, 5, "total = a + b", "pass", "statement removed"), (3, 15, "+", "-", "+ to -"),
               (4, 8, "a < b and True", "not (a < b and True)", "if c to if !c"),
               (4, 10, "<", "<=", "< to <="), (4, 14, "and", "or", "and to or"),
               (4, 18, "True", "False", "true to false"),
               (5, 16, "total * 2", "None", "return zero"), (5, 22, "*", "/", "* to /"),
               (5, 24, "2", "3", "n to n+1")],
    "ts": [(3, 7, "a <= g(b)", "!(a <= g(b))", "if c to if !c"), (3, 9, "<=", "<", "<= to <"),
           (3, 25, "a === b && true", "null as any", "return zero"), (3, 27, "===", "!==", "=== to !=="),
           (3, 33, "&&", "||", "&& to ||"), (3, 36, "true", "false", "true to false"),
           (4, 3, "total += 1.5;", "", "statement removed"), (4, 12, "1.5", "1.515", "float times 1.01")],
    "blood": [(3, 8, "a >= b", "!(a >= b)", "if c to if !c"), (3, 10, ">=", ">", ">= to >"),
              (4, 16, "a == 3i64", "0", "return zero"), (4, 18, "==", "!=", "== to !="),
              (4, 21, "3", "4", "n to n+1"), (6, 5, "g(a > b)", "", "statement removed"),
              (6, 9, ">", ">=", "> to >=")],
}


@pytest.mark.parametrize("language", list(SNIPPETS))
def test_candidates_per_operator(language):
    found = [(c.line, c.column, c.old, c.new, c.operator)
             for c in mutate.candidates(SNIPPETS[language], language)]
    assert found == EXPECTED[language]


def test_string_and_comment_untouched():
    for language, source in (("python", 's = "a < b + 1"  # x == 2\n'),
                             ("ts", "const s = 'a && true'; // n + 1\n"),
                             ("blood", 'let s = "if a > 1 {" // true\n')):
        # The whole line may be removed; nothing inside a string or comment is edited.
        found = mutate.candidates(source, language)
        assert [c for c in found if c.operator != "statement removed"] == []


def test_apply_changes_one_place():
    change = mutate.Change(2, 6, "<", "<=", "< to <=")
    assert mutate.apply("a < b\nif a < b:\n    a\n", change) == "a < b\nif a <= b:\n    a\n"


def test_same_seed_same_sample():
    sources = {"tools/a.py": "x = 1\n" * 20, "tools/b.py": "y = 2\n" * 20}
    first = mutate.select(sources, [], 5, 7)
    assert len(first) == 5
    assert first == mutate.select(sources, [], 5, 7)
    assert first != mutate.select(sources, [], 5, 8)
    assert len(mutate.select(sources, ["tools/a.py"], 5, 7)) == 40 + 5


def test_equivalent_needs_reason(tmp_path):
    folder = tmp_path / "specs" / "coverage"
    folder.mkdir(parents=True)
    (folder / "10.yaml").write_text(
        "equivalent:\n  - {path: tools/a.py, line: 1, old: '<', new: '<=', refuted_by: x}\n")
    with pytest.raises(mutate.Stop, match="without reason"):
        mutate.load_equivalents(tmp_path)


def result(line: int, outcome: str, critical: bool = True) -> dict:
    return {"path": "a.py", "line": line, "column": 1, "old": "<", "new": "<=", "operator": "< to <=",
            "result": outcome, "critical": critical}


def test_verdict_targets_and_equivalents():
    row = {"path": "a.py", "line": 1, "old": "<", "new": "<="}
    results = [result(1, "survived")]
    assert mutate.verdict(results, [row], {"a.py"}) == []
    assert results[0]["result"] == "equivalent"
    assert mutate.verdict([result(1, "killed")], [row], {"a.py"}) == [
        "a.py:1 equivalent entry matches no survivor"]
    others = [result(n, "killed", False) for n in range(9)] + [result(9, "survived", False)]
    assert mutate.verdict(others, [], set()) == []
    assert mutate.verdict(others[1:], [], set()) == [
        "only 8 of 9 changes outside critical files were killed"]


MODULE = "def clamp(x):\n    if x > 10:\n        return 10\n    return x\n\n\ndef double(x):\n    return x * 2\n"
TESTS = ("from calc import clamp, double\n\n\ndef test_clamp():\n"
         "    assert (clamp(11), clamp(10), clamp(3)) == (10, 10, 3)\n\n\n"
         "def test_double_is_weak():\n    assert double(0) == 0\n")


def git(root: Path, *args: str) -> str:
    return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", *args], cwd=root,
                          check=True, capture_output=True, encoding="utf-8").stdout


def repo(root: Path, module: str = MODULE, tests: str = TESTS) -> Path:
    (root / "tools" / "tests").mkdir(parents=True)
    (root / "tools" / "calc.py").write_text(module)
    (root / "tools" / "tests" / "test_calc.py").write_text(tests)
    (root / "tools" / "tests" / "conftest.py").write_text(
        "import sys, pathlib\nsys.path.insert(0, str(pathlib.Path(__file__).parents[1]))\n")
    git(root, "init", "-q")
    git(root, "add", "-A")
    git(root, "commit", "-qm", "x")
    return root


def run(root: Path, tmp_path: Path, *args: str) -> tuple[int, dict]:
    out = tmp_path / "out.json"
    code = mutate.main(["--critical", "tools/calc.py", "--out", str(out), *args], root)
    return code, json.loads(out.read_text()) if out.is_file() else {}


def assert_clean(root: Path) -> None:
    assert git(root, "status", "--porcelain") == ""
    assert len(git(root, "worktree", "list").splitlines()) == 1


def outcomes(report: dict, outcome: str) -> list[tuple[int, str]]:
    return [(r["line"], r["operator"]) for r in report["results"] if r["result"] == outcome]


def test_survivor_is_reported(tmp_path, capsys):
    root = repo(tmp_path / "r")
    code, report = run(root, tmp_path)
    assert code == 1
    assert report["commit"] == git(root, "rev-parse", "HEAD").strip()
    # `> to >=` returns the same value at 10, and the test of `double` only tries 0.
    assert outcomes(report, "survived") == [(2, "> to >="), (8, "* to /"), (8, "n to n+1")]
    assert outcomes(report, "killed") == [
        (2, "if c to if !c"), (2, "n to n+1"), (3, "n to n+1"), (3, "return zero"), (4, "return zero"),
        (8, "return zero")]
    assert "tools/calc.py:8:14 survived: * to /" in capsys.readouterr().out
    assert_clean(root)


def test_broken_build_is_invalid_not_killed(tmp_path):
    root = repo(tmp_path / "r")
    check = f"{sys.executable} -c \"import sys; sys.exit('>=' in open('tools/calc.py').read())\""
    code, report = run(root, tmp_path, "--check", check)
    assert outcomes(report, "invalid") == [(2, "> to >=")]
    assert_clean(root)


def test_failing_baseline_stops(tmp_path, capsys):
    root = repo(tmp_path / "r", tests=TESTS.replace("double(0) == 0", "double(1) == 3"))
    assert run(root, tmp_path) == (1, {})
    assert "tests fail without a change" in capsys.readouterr().err
    assert_clean(root)


def test_always_passing_tests_exit_1(tmp_path):
    root = repo(tmp_path / "r")
    code, report = run(root, tmp_path, "--test", "true")
    assert code == 1
    assert {r["result"] for r in report["results"]} == {"survived"}
    assert_clean(root)


def test_working_tree_is_never_changed(tmp_path):
    root = repo(tmp_path / "r")
    (root / "tools" / "calc.py").write_text(MODULE + "# uncommitted\n")
    (root / "slow.py").write_text(
        "import pathlib, time\nif pathlib.Path('tools/calc.py').read_text().count('>='):\n"
        f"    pathlib.Path({str(tmp_path / 'started')!r}).touch()\n    time.sleep(60)\n")
    git(root, "add", "slow.py")
    git(root, "commit", "-qm", "slow")
    before = git(root, "status", "--porcelain")
    child = subprocess.Popen(
        [sys.executable, "-c",
         "import sys, mutate, pathlib; sys.exit(mutate.main(sys.argv[2:], pathlib.Path(sys.argv[1])))",
         str(root), "--critical", "tools/calc.py", "--out", str(tmp_path / "o.json"),
         "--test", f"{sys.executable} slow.py"],
        env=dict(os.environ, PYTHONPATH=str(REPO / "tools")), stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL)
    deadline = time.monotonic() + 60
    while not (tmp_path / "started").exists():
        assert child.poll() is None and time.monotonic() < deadline
        time.sleep(0.05)
    child.send_signal(signal.SIGINT)
    assert child.wait(timeout=60) != 0
    assert git(root, "status", "--porcelain") == before
    assert (root / "tools" / "calc.py").read_text() == MODULE + "# uncommitted\n"
    assert len(git(root, "worktree", "list").splitlines()) == 1


@pytest.mark.parametrize("args", [[], ["--paths", "x", "--sample", "3"]])
def test_bad_arguments_exit_2(args, tmp_path):
    with pytest.raises(SystemExit) as error:
        mutate.main([*args, "--out", str(tmp_path / "o.json")], tmp_path)
    assert error.value.code == 2


def test_a_suite_slower_than_the_limit_gets_three_times_its_own_run(tmp_path):
    mutator = mutate.Mutator(tmp_path, None, None)
    quick = [sys.executable, "-c", "pass"]
    mutator.baseline(mutate.Commands([quick], [], []))
    assert mutator.took[tuple(quick)] > 0
    assert mutator.limit(quick) == mutate.T_MUT_ONE
    mutator.took[("slow",)] = 100.0
    assert mutator.limit(["slow"]) == 300.0


def test_only_backend_files_need_the_backend(tmp_path):
    assert not mutate.needs_backend(REPO, ["packages/domain-core/src/base/bsar.ts"])
    assert mutate.needs_backend(REPO, ["apps/scheduler/src/lock.ts"])
    assert not mutate.needs_backend(tmp_path, ["apps/scheduler/src/lock.ts"])
