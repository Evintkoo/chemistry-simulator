import json
import subprocess
from pathlib import Path

import pytest

import check_tests

TS = 'import {{ expect, test, vi }} from "vitest";\n{}\n'
PY = "import pytest\n{}\n"

# (language, source, expected rule or None): each refused row is followed by its accepted twin.
ROWS = [
    ("ts", 'test.skip("a", () => { expect(1).toBe(1); });', "skipped or focused test"),
    ("ts", 'test("a", () => { expect(1).toBe(1); });', None),
    ("ts", 'describe.only("g", () => { test("a", () => { expect(1).toBe(1); }); });', "skipped or focused test"),
    ("ts", 'describe("g", () => { test("a", () => { expect(1).toBe(1); }); });', None),
    ("ts", 'it.todo("a");\ntest("b", () => { expect(1).toBe(1); });', "skipped or focused test"),
    ("ts", '// it.todo("a");\ntest("b", () => { expect(1).toBe(1); });', None),
    ("ts", 'test("a", () => { run(); });', "test without an assertion"),
    ("ts", 'test("a", () => { assertRuns(); });', None),
    ("ts", 'test("a", () => { log("expect(1)"); });', "test without an assertion"),
    ("ts", 'test.each([1])("a %i", (n) => { use(n); });', "test without an assertion"),
    ("ts", 'test.each([1])("a %i", (n) => { expect(n).toBe(1); });', None),
    ("ts", 'Deno.test("a", () => {});', "test without an assertion"),
    ("ts", 'Deno.test("a", () => { assertEquals(1, 1); });', None),
    ("ts", 'test("a", () => { expect(x).toMatchSnapshot(); });', "snapshot as the only check"),
    ("ts", 'test("a", () => { expect(x.n).toBe(1); expect(x).toMatchSnapshot(); });', None),
    ("ts", 'test("a", () => { const f = vi.fn(); expect(f).toBeDefined(); });', "mock"),
    ("ts", 'test("a", () => { const f = () => 1; expect(f).toBeDefined(); });', None),
    ("ts", 'test("a", async ({ page }) => { await page.route("**/api/v1/jobs", h); await expect(page).ok(); });',
     "page.route on the real API"),
    ("ts", 'test("a", async ({ page }) => { await page.route("**/bundle/app.js", h); await expect(page).ok(); });', None),
    ("ts", 'test("a", { only: true }, () => { expect(1).toBe(1); });', "skipped or focused test"),
    ("ts", 'test("a", () => { show({ only: "running" }); expect(1).toBe(1); });', None),
    ("ts", 'Deno.test({ name: "a", ignore: true, fn: () => { assertEquals(1, 1); } });', "skipped or focused test"),
    ("ts", 'const filter = { only: "running" };\ntest("a", () => { expect(filter).toBeDefined(); });', None),
    ("ts", 'async function check(n: number): Promise<void> { expect(n).toBe(1); }\ntest("a", async () => { await check(1); });', None),
    ("ts", 'const check = (n) => { expect(n).toBe(1); };\ntest("a", () => { check(1); });', None),
    ("ts", 'function act(n) { run(n); }\ntest("a", () => { act(1); });', "test without an assertion"),
    ("python", "@pytest.mark.skip\ndef test_a():\n    assert 1", "skipped or focused test"),
    ("python", "@pytest.mark.heavy\ndef test_a():\n    assert 1", None),
    ("python", "def test_a():\n    pytest.xfail('x')\n    assert 1", "skipped or focused test"),
    ("python", "def test_a():\n    'pytest.xfail'\n    assert 1", None),
    ("python", "def test_a():\n    run()", "test without an assertion"),
    ("python", "def test_a():\n    with pytest.raises(ValueError):\n        run()", None),
    ("python", "from unittest import mock\ndef test_a():\n    assert mock", "mock"),
    ("python", "from unittest import TestCase\ndef test_a():\n    assert TestCase", None),
    ("python", "def test_a(monkeypatch):\n    monkeypatch.setattr(heavy, 'x', 1)\n    assert 1", "mock"),
    ("python", "def test_a(monkeypatch):\n    monkeypatch.setattr(sys, 'argv', [])\n    assert 1", None),
    ("blood", '@skip("later")\ntest "a" { assert 1 == 1 }', "skipped or focused test"),
    ("blood", '@tag("slow")\ntest "a" { assert 1 == 1 }', None),
    ("blood", 'test "a" { run() }', "test without an assertion"),
    ("blood", 'test "a" { expect_close(run(), 1.0) }', None),
    ("blood", 'test "a" { provide { std.sys.MemFs } { assert run() } }', "mock"),
    ("blood", 'test "a" { provide { std.sys.Stdio.Null } { assert run() } }', None),
]
NAMES = {"ts": "a.test.ts", "python": "test_a.py", "blood": "a_tests.blood"}


@pytest.mark.parametrize("language,source,rule", ROWS)
def test_rule_table(language, source, rule):
    whole = {"ts": TS, "python": PY, "blood": "namespace a\n{}\n"}[language].format(source)
    found, count = check_tests.check_source(NAMES[language], whole, frozenset({"heavy"}))
    assert {r for _, r in found} == ({rule} if rule else set())
    assert count >= (0 if "todo" in source else 1)


def test_assertion_in_helper_counts():
    source = "def expect_close(a):\n    assert a\ndef test_a():\n    expect_close(1)\n"
    assert check_tests.check_source("test_a.py", source)[0] == []


def git(root: Path, *args: str) -> str:
    return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", *args], cwd=root,
                          check=True, capture_output=True, encoding="utf-8").stdout.strip()


def repo(tmp_path: Path, files_line: str = "Create `tools/x.py`, test.") -> Path:
    git(tmp_path, "init", "-q")
    plans = tmp_path / "docs" / "superpowers" / "plans"
    plans.mkdir(parents=True)
    (plans / "2026-12-30-02-x.md").write_text(
        f"## Tasks\n\n### Task 1: x\n\n**Files:** {files_line}\n\n- [x] done\n\n"
        "### Task 2: y\n\n- [ ] open\n")
    (tmp_path / "test_x.py").write_text("def test_x():\n    assert 1\n")
    git(tmp_path, "add", "-A")
    git(tmp_path, "commit", "-qm", "x")
    return tmp_path


def record(root: Path, mutants: int = 3, red: str = "1 failed", logs: bool = True, **changes) -> None:
    folder = root / "release" / "evidence" / "02" / "tasks" / "T1"
    folder.mkdir(parents=True, exist_ok=True)
    review = {"task": 1, "commit": git(root, "rev-parse", "HEAD"),
              "plan": {"verdict": "pass", "findings": []},
              "tests": {"verdict": "pass",
                        "mutants": [{"file": "tools/x.py", "line": i, "change": "c", "killed_by": "test_x"}
                                    for i in range(mutants)]},
              "rounds": 1, **changes}
    (folder / "review.json").write_text(json.dumps(review))
    if logs:
        (folder / "red.log").write_text(red)
        (folder / "green.log").write_text("1 passed")


def test_complete_record_passes(tmp_path):
    root = repo(tmp_path)
    record(root)
    assert check_tests.check(root) == []
    assert check_tests.main(["--plan", "02"], root) == 0


def test_missing_review_fails(tmp_path):
    root = repo(tmp_path)
    assert check_tests.check(root) == ["plan 02 task 1: no review.json"]
    assert check_tests.main([], root) == 1
    assert check_tests.check(root, "03") == []


def test_review_with_two_mutants_fails(tmp_path):
    root = repo(tmp_path)
    record(root, mutants=2)
    assert check_tests.check(root) == ["plan 02 task 1: 2 killed changes, 3 needed"]


def test_review_without_code_change_needs_none(tmp_path):
    root = repo(tmp_path, "Create `release/evidence/02/summary.md`.")
    record(root, mutants=0, logs=False, tests=None)
    assert check_tests.check(root) == []


def test_review_of_tests_only_needs_logs_but_no_mutants(tmp_path):
    root = repo(tmp_path, "Create `database/migrations/0101_x.sql`.")
    record(root, mutants=0)
    assert check_tests.check(root) == []
    (root / "release" / "evidence" / "02" / "tasks" / "T1" / "red.log").unlink()
    assert check_tests.check(root) == ["plan 02 task 1: no red.log"]


def test_red_log_that_passed_fails(tmp_path):
    root = repo(tmp_path)
    record(root, red="12 passed in 1.0s")
    assert check_tests.check(root) == ["plan 02 task 1: red.log shows no failed run"]


def test_commit_must_be_an_ancestor(tmp_path):
    root = repo(tmp_path)
    record(root, commit="0" * 40)
    assert check_tests.check(root) == [f"plan 02 task 1: commit {'0' * 40} is not an ancestor of HEAD"]


def test_no_tests_found_is_error(tmp_path):
    git(tmp_path, "init", "-q")
    assert check_tests.check(tmp_path) == ["no tests found"]


def test_bad_arguments_exit_2(tmp_path):
    with pytest.raises(SystemExit) as error:
        check_tests.main(["--plan", "99"], tmp_path)
    assert error.value.code == 2


@pytest.mark.parametrize("language,source,rules", [
    ("ts", 'test.each([1])("a", () => { run(); });', {"test without an assertion"}),
    ("ts", 'test("a", () => { run((1);', {"test without an assertion"}),
    ("ts", 'test("a", async ({ page }) => { await page.route(/\\/api\\/v1/, h); await expect(page).ok(); });',
     {"page.route on the real API"}),
])
def test_unusual_shapes_of_a_test_file(language, source, rules):
    assert {r for _, r in check_tests.check_source("a.test.ts", source)[0]} == rules


def test_a_task_of_tests_and_documents_only():
    assert check_tests.task_kind("**Files:** Create `tools/tests/test_x.py`.\n\n- [x] done") == "tests"
    assert check_tests.task_kind("no files paragraph") == "code"


@pytest.mark.parametrize("changes,wrong", [
    ({"plan": {"verdict": "fail"}}, "plan verdict is not pass"),
    ({"tests": {"verdict": "fail", "mutants": []}}, "test verdict is not pass"),
    ({"tests": None}, "review.json cannot be read"),
])
def test_a_review_that_does_not_pass(tmp_path, changes, wrong):
    root = repo(tmp_path)
    record(root, **changes)
    assert any(wrong in problem for problem in check_tests.check(root))


def test_a_test_file_that_cannot_be_read_and_a_tree_without_tests(tmp_path):
    root = repo(tmp_path)
    record(root)
    (root / "test_x.py").write_text("def (:\n")
    found = check_tests.check(root)
    assert any("test_x.py:1 cannot be read" in problem for problem in found)
    assert "no tests found" in found
