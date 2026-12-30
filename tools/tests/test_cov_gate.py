import json
import os
import shutil
import signal
import subprocess
import sys
from pathlib import Path

import pytest

import cov_gate

REPO = Path(__file__).resolve().parents[2]
CANARY = REPO / "tests" / "quality" / "canary"
EXPECTED = {
    "ts": ["src/calc.ts:3 line not run", "src/calc.ts:9 line not run",
           "src/calc.ts:2 branch not taken", "src/calc.ts:8 function not called: unused"],
    # Deno also counts the lines around an unrun block, and the braces of an uncalled function.
    "deno": [*(f"src/calc.ts:{n} line not run" for n in (2, 3, 4, 8, 9, 10)),
             "src/calc.ts:2 branch not taken", "src/calc.ts:8 function not called: unused"],
    "py": ["src/calc.py:3 line not run", "src/calc.py:8 line not run",
           "src/calc.py:2 branch not taken", "src/calc.py:7 function not called: unused"],
    "blood": ["src/calc.blood:5 line not run", "src/calc.blood:11 line not run",
              "src/calc.blood:5 branch not taken", "src/calc.blood:10 function not called: calc.unused"],
}


def copy_canary(name: str, target: Path) -> Path:
    shutil.copytree(CANARY / name, target)
    if (REPO / "node_modules").is_dir():
        (target / "node_modules").symlink_to(REPO / "node_modules")
    return target


def run_gate(root: Path, capsys, *args: str) -> tuple[int, list[str]]:
    code = cov_gate.main(list(args), root=root, folders=("src",))
    capsys.readouterr()
    plan = args[args.index("--plan") + 1] if "--plan" in args else "all"
    return code, json.loads((root / ".dev" / "coverage" / plan / "summary.json").read_text())["gaps"]


@pytest.mark.heavy
@pytest.mark.parametrize("name", list(EXPECTED))
def test_each_language_gap_is_reported(name, tmp_path, capfd, monkeypatch):
    monkeypatch.setenv("PATH", f"{Path.home()}/.blood/bin{os.pathsep}{os.environ['PATH']}")
    code, lines = run_gate(copy_canary(name, tmp_path / name), capfd)
    assert code == 1
    assert sorted(lines) == sorted(EXPECTED[name])


def project(root: Path, files: dict[str, str]) -> Path:
    for name, text in files.items():
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
    return root


FULL = "SF:src/a.ts\nFN:1,f\nFNDA:1,f\nDA:1,1\nDA:2,1\nBRDA:1,0,0,1\nend_of_record\n"


def raw_project(tmp_path: Path, lcov: str = FULL, **files: str) -> Path:
    """A project whose raw reports are given: the gate only reads and judges them."""
    return project(tmp_path / "p", {
        "src/a.ts": "export function f() {\n  return 1;\n}\n",
        "src/a.test.ts": "",
        "raw/vitest/lcov.info": lcov,
        **files})


def judge(root: Path, capsys, *args: str) -> tuple[int, list[str]]:
    return run_gate(root, capsys, "--from-raw", str(root / "raw"), *args)


def test_complete_data_passes(tmp_path, capsys):
    root = raw_project(tmp_path)
    assert judge(root, capsys) == (0, [])
    summary = json.loads((root / ".dev" / "coverage" / "all" / "summary.json").read_text())
    assert summary["lines"] == {"total": 2, "hit": 2}
    assert summary["gaps"] == []


def test_untested_file_is_zero_percent(tmp_path, capsys):
    root = raw_project(tmp_path, **{"src/b.ts": "export const b = 1;\n",
                                    "src/types.ts": "export type T = { a: number; b: string };\n"
                                                    "export interface U {\n  c: T;\n}\n"})
    assert judge(root, capsys) == (1, ["src/b.ts:1 no test loads it (0%)"])


@pytest.mark.parametrize("comment", ["/* v8 ignore next */", "// istanbul ignore next",
                                     "// deno-coverage-ignore", "/* c8 ignore start */"])
def test_marker_fails(comment, tmp_path, capsys):
    root = raw_project(tmp_path)
    (root / "src" / "a.ts").write_text(f"export function f() {{\n  {comment}\n  return 1;\n}}\n")
    code, lines = judge(root, capsys)
    assert code == 1
    assert len(lines) == 1 and lines[0].startswith("src/a.ts:2 exclusion marker")


def test_python_marker_fails():
    text = "x = 1  # pragma: " + "no cover\n"
    found = cov_gate.gaps({"a.py": cov_gate.Cov(lines={1: True})}, {"a.py": text}, [])
    assert [g.what for g in found] == ["exclusion marker `pragma: no cover`"]


@pytest.mark.parametrize("report,message", [
    ("", "vitest: no data, none of"),
    ("TN:\n", "vitest: no data, lcov.info is empty"),
])
def test_empty_report_is_error(report, message, tmp_path, capsys):
    code, lines = judge(raw_project(tmp_path, report), capsys)
    assert code == 1
    assert any(x.startswith(message) for x in lines)


def test_missing_report_is_error(tmp_path, capsys):
    root = raw_project(tmp_path)
    (root / "raw" / "vitest" / "lcov.info").unlink()
    code, lines = judge(root, capsys)
    assert code == 1
    assert any("vitest: no data" in x for x in lines)


ROW = "exclusions:\n  - {{path: src/a.ts, lines: {lines}, kind: {kind}, reason: r}}\n"


def test_unused_exclusion_fails(tmp_path, capsys):
    missed = FULL.replace("DA:2,1", "DA:2,0")
    root = raw_project(tmp_path, missed,
                       **{"specs/coverage/01.yaml": ROW.format(lines=2, kind="other_platform")})
    assert judge(root, capsys) == (0, [])
    (root / "raw" / "vitest" / "lcov.info").write_text(FULL)
    assert judge(root, capsys) == (1, ["src/a.ts:2 unused exclusion"])


def test_exclusion_kind_must_be_known(tmp_path, capsys):
    root = raw_project(tmp_path, **{"specs/coverage/01.yaml": ROW.format(lines=2, kind="hard")})
    assert cov_gate.main(["--from-raw", str(root / "raw")], root=root, folders=("src",)) == 1
    assert "unknown exclusion kind 'hard'" in capsys.readouterr().out


def test_generated_file_must_match_its_generator(tmp_path, capfd):
    rows = ("exclusions:\n  - {path: src/a.ts, lines: 2, kind: generated, reason: r,\n"
            f"     check: ['{sys.executable}', check.py]}}\n")
    root = raw_project(tmp_path, FULL.replace("DA:2,1", "DA:2,0"),
                       **{"specs/coverage/01.yaml": rows, "check.py": "raise SystemExit(1)\n"})
    # With --from-raw nothing is run, so the generator check is exercised by a real run of a step.
    (root / "src" / "a.test.ts").unlink()
    (root / "ci.steps.json").write_text(json.dumps([{
        "stage": "coverage", "name": "vitest", "heavy": False, "stack": False,
        "argv": [sys.executable, "-c",
                 "import os, shutil; d = os.environ['BSTUDIO_COVERAGE_DIR'] + '/vitest'; "
                 "os.makedirs(d, exist_ok=True); shutil.copy('raw/vitest/lcov.info', d)"]}]))
    assert cov_gate.main([], root=root, folders=("src",)) == 1
    assert "src/a.ts: differs from its generator" in capfd.readouterr().out
    (root / "check.py").write_text("raise SystemExit(0)\n")
    assert cov_gate.main([], root=root, folders=("src",)) == 0


def test_an_isolated_exclusion_needs_a_check_that_passes(tmp_path, capfd):
    missed = FULL.replace("DA:2,1", "DA:2,0")
    bare = ROW.format(lines=2, kind="isolated")
    root = raw_project(tmp_path, missed, **{"specs/coverage/01.yaml": bare, "check.py": "raise SystemExit(1)\n"})
    assert cov_gate.main(["--from-raw", str(root / "raw")], root=root, folders=("src",)) == 1
    assert "needs `check`" in capfd.readouterr().out
    rows = ("exclusions:\n  - {path: src/a.ts, lines: 2, kind: isolated, reason: r,\n"
            f"     check: ['{sys.executable}', check.py]}}\n")
    (root / "specs" / "coverage" / "01.yaml").write_text(rows)
    (root / "src" / "a.test.ts").unlink()
    (root / "ci.steps.json").write_text(json.dumps([{
        "stage": "coverage", "name": "vitest", "heavy": False, "stack": False,
        "argv": [sys.executable, "-c",
                 "import os, shutil; d = os.environ['BSTUDIO_COVERAGE_DIR'] + '/vitest'; "
                 "os.makedirs(d, exist_ok=True); shutil.copy('raw/vitest/lcov.info', d)"]}]))
    assert cov_gate.main([], root=root, folders=("src",)) == 1
    assert "src/a.ts: its check failed" in capfd.readouterr().out
    (root / "check.py").write_text("raise SystemExit(0)\n")
    assert cov_gate.main([], root=root, folders=("src",)) == 0


def test_an_unreachable_exclusion_carries_its_proof_as_the_reason(tmp_path, capsys):
    missed = FULL.replace("DA:2,1", "DA:2,0")
    root = raw_project(tmp_path, missed,
                       **{"specs/coverage/01.yaml": ROW.format(lines=2, kind="unreachable")})
    assert judge(root, capsys) == (0, [])


def test_container_and_host_paths_join(tmp_path):
    inside = cov_gate.parse_lcov("SF:/app/tools/backup.py\nDA:1,1\nDA:2,0\nend_of_record\n", tmp_path)
    outside = cov_gate.parse_lcov("SF:tools/backup.py\nDA:1,0\nDA:2,1\nend_of_record\n", tmp_path)
    joined = cov_gate.join([inside, outside])
    assert list(joined) == ["tools/backup.py"]
    assert joined["tools/backup.py"].lines == {1: True, 2: True}
    assert cov_gate.relative("file:///repo/a.ts", tmp_path) == "a.ts"
    assert cov_gate.relative(f"{tmp_path}/a.ts", tmp_path) == "a.ts"


def test_same_line_hit_in_one_of_two_reports_is_hit(tmp_path):
    first = cov_gate.parse_coveragepy({"files": {"a.py": {
        "executed_lines": [1], "missing_lines": [2], "executed_branches": [], "missing_branches": [[1, 2]]}}},
        tmp_path)
    second = cov_gate.parse_coveragepy({"files": {"a.py": {
        "executed_lines": [1, 2], "missing_lines": [], "executed_branches": [[1, 2]], "missing_branches": []}}},
        tmp_path)
    cov = cov_gate.join([first, second])["a.py"]
    assert cov.lines == {1: True, 2: True}
    assert cov.branches == {(1, "2"): True}


def test_bcov_branches_at_one_position_stay_apart(tmp_path):
    cov = cov_gate.parse_bcov({"schema": "bcov/1", "files": [{
        "path": "a.blood", "lines": {"3": True}, "functions": [], "compiler_blocks": 2,
        "branches": [{"line": 3, "column": 8, "taken": True}, {"line": 3, "column": 8, "taken": False}]}]},
        tmp_path)["a.blood"]
    assert sorted(cov.branches.values()) == [False, True]


def step(name: str, lcov: str | None) -> str:
    code = "pass" if lcov is None else (
        f"import os; d = os.environ['BSTUDIO_COVERAGE_DIR'] + '/{name}'; os.makedirs(d, exist_ok=True); "
        f"open(d + '/lcov.info', 'w').write({lcov!r})")
    return json.dumps([{"stage": "coverage", "name": name, "heavy": False, "stack": False,
                        "argv": [sys.executable, "-c", code]}])


def step_project(tmp_path: Path, lcov: str | None) -> Path:
    return project(tmp_path / "p", {"src/a.ts": "export function f() {\n  return 1;\n}\n",
                                    "ci.steps.json": step("extra", lcov)})


def test_plan_step_is_run_and_merged(tmp_path, capfd):
    assert cov_gate.main([], root=step_project(tmp_path, FULL), folders=("src",)) == 0


def test_plan_step_without_report_is_error(tmp_path, capfd):
    assert cov_gate.main([], root=step_project(tmp_path, None), folders=("src",)) == 1
    assert "extra: no data" in capfd.readouterr().out


def test_plan_filter_uses_ownership():
    assert cov_gate.counts_for("tools/check_tests.py", REPO) == {"10"}
    assert cov_gate.counts_for("tools/bcov/report.py", REPO) == {"10"}
    assert cov_gate.counts_for("tools/heavy.py", REPO) == {"01"}
    # A placeholder of the scaffold counts for the plan that filled it.
    assert cov_gate.counts_for("apps/bmat-cli/src/cli.blood", REPO) == {"02"}


def test_source_files():
    assert cov_gate.is_source("tools/bcov/clang")
    assert cov_gate.is_source("tests/backend/run.py")
    for path in ("tests/backend/helper.py", "tools/tests/test_x.py", "packages/a/src/a.test.ts",
                 "packages/a/src/a_tests.blood", "packages/a/vitest.config.ts", "apps/a/x.stories.tsx",
                 "tests/quality/canary/ts/src/calc.ts", "docs/x.py", "apps/a/src/build_info.blood",
                 "packages/a/src/testdata/types.ts"):
        assert not cov_gate.is_source(path), path


@pytest.mark.heavy
def test_spawned_deno_process_is_measured(tmp_path, capfd):
    child = ('import { f } from "./lib.ts";\nDeno.addSignalListener("SIGTERM", () => Deno.exit(0));\n'
             'console.log(f());\nsetInterval(() => {}, 1000);\n')
    test = """Deno.test("child", async () => {
  const run = new Deno.Command(Deno.execPath(), { args: ["run", "src/child.ts"], stdout: "piped" });
  const child = run.spawn();
  const reader = child.stdout.getReader();
  if ((await reader.read()).done) throw new Error("no output");
  await reader.cancel();
  child.kill("SIGTERM");
  await child.status;
});
"""
    root = project(tmp_path / "p", {"src/lib.ts": "export function f(): number {\n  return 1;\n}\n",
                                    "src/child.ts": child, "src/child_test.ts": test})
    assert run_gate(root, capfd) == (0, [])


def test_constraint_inventory_gap_fails(tmp_path, capsys):
    rows = [{"name": "jobs_pk", "table": "jobs", "violated_by": ["t"]},
            {"name": "jobs_state_check", "table": "jobs", "violated_by": []}]
    raw = project(tmp_path, {"backend/constraints.json": json.dumps(rows)})
    assert [str(g) for g in cov_gate.inventory_gaps(raw)] == [
        "app.jobs constraint jobs_state_check is never violated by a test"]
    assert "no data" in str(cov_gate.inventory_gaps(tmp_path / "none")[0])


def test_no_source_files_is_error(tmp_path, capsys):
    assert judge(project(tmp_path / "p", {"readme.txt": "x"}), capsys) == (1, [". no source files"])


def test_timing_and_science_tests_do_not_count(tmp_path, capfd):
    root = project(tmp_path / "p", {
        "src/a.py": "def quick():\n    return 1\n\n\ndef slow():\n    return 2\n",
        "src/test_a.py": "import pytest\nimport a\n\n\ndef test_quick():\n    assert a.quick() == 1\n\n\n"
                         "@pytest.mark.timing\ndef test_slow():\n    assert a.slow() == 2\n\n\n"
                         "@pytest.mark.science\ndef test_science():\n    assert a.slow() == 2\n"})
    code, lines = run_gate(root, capfd)
    assert code == 1
    assert sorted(lines) == ["src/a.py:5 function not called: slow", "src/a.py:6 line not run"]


def test_bad_arguments_exit_2():
    with pytest.raises(SystemExit) as error:
        cov_gate.main(["--plan", "77"])
    assert error.value.code == 2


def test_the_engines_are_built_before_any_test_runs(tmp_path, capfd):
    """`engines.test.ts` of domain-core starts the built engines."""
    root = step_project(tmp_path, FULL)
    lcov = repr(FULL)
    needs_engines = json.loads(step("extra", FULL))
    needs_engines[0]["argv"] = [sys.executable, "-c", (
        "import os; assert open('built').read() == 'bmat bqchem'; "
        "d = os.environ['BSTUDIO_COVERAGE_DIR'] + '/extra'; os.makedirs(d, exist_ok=True); "
        f"open(d + '/lcov.info', 'w').write({lcov})")]
    project(root, {
        "ci.steps.json": json.dumps(needs_engines),
        "apps/bmat-cli/keep": "", "apps/bqchem-cli/keep": "",
        "tools/build.py": "import sys; open('built', 'w').write(' '.join(sys.argv[1:]))\n"})
    assert cov_gate.main([], root=root, folders=("src",)) == 0, capfd.readouterr().out


def test_binary_tests_of_the_command_lines_go_to_bcov(tmp_path):
    files = ["tools/tests/test_cli.py", "tools/tests/test_probe.py", "tools/tests/test_pure.py"]
    project(tmp_path, {
        files[0]: "pytestmark = pytest.mark.heavy\nbmat_path()\n",
        files[1]: "@pytest.mark.heavy\nREPO / 'dist'\n",
        files[2]: "def test_x(): pass\n"})
    runs = cov_gate.planned_runs(tmp_path, tmp_path / "raw", files, ["apps/bmat-cli/src/a.blood"], None)
    [command] = [run.commands[0] for run in runs if run.name == "bcov"]
    assert command[-1].endswith("tools/tests/test_cli.py tools/tests/test_probe.py")



def test_two_test_files_of_one_name_are_both_run(tmp_path, capfd):
    body = "def f():\n    return 1\n"
    files = {
        "src/a.py": body, "src/b.py": body,
        "one/test_steps.py": "from a import f\n\n\ndef test_a():\n    assert f() == 1\n",
        "two/test_steps.py": "from b import f\n\n\ndef test_b():\n    assert f() == 1\n",
        "conftest.py": "import sys\nfrom pathlib import Path\n\nsys.path.insert(0, str(Path(__file__).parent / 'src'))\n",
        "pyproject.toml": "[tool.coverage.run]\nbranch = true\nsource = ['src']\n",
    }
    root = project(tmp_path / "p", files)
    run = cov_gate.pytest_run(root / "raw", ["one/test_steps.py", "two/test_steps.py"])
    assert len(run.commands) == 2
    (root / "raw" / "python").mkdir(parents=True)
    assert cov_gate.execute(run, root, root / "raw", False) is None
    [report] = cov_gate.read_reports(root / "raw", "python", root)
    assert all(report["src/a.py"].lines.values()) and all(report["src/b.py"].lines.values())
    assert cov_gate.unique_modules(["a/test_x.py", "a/test_y.py"]) == [["a/test_x.py", "a/test_y.py"]]


def test_the_blood_measurement_is_given_time_for_each_package(tmp_path):
    run = cov_gate.bcov_run(tmp_path, tmp_path / "raw", ["a", "b", "c"], [])
    assert run.timeout_s == 3 * cov_gate.STEP_TIMEOUT_S
    assert cov_gate.pytest_run(tmp_path, ["x/test_a.py"]).timeout_s == cov_gate.STEP_TIMEOUT_S
