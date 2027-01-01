"""ci.py on temporary trees whose tools are small real scripts that record what ran."""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

import ci

REPO = Path(__file__).resolve().parents[2]
REAL_CI = str(REPO / "tools" / "ci.py")
REAL_HEAVY = str(REPO / "tools" / "heavy.py")
WORKFLOW = REPO / ".github" / "workflows" / "ci.yml"
# The real heavy.py, told that no load is too high, so a busy machine cannot stall a test.
HEAVY = ("import os, sys\n"
         f"os.execv(sys.executable, [sys.executable, {REAL_HEAVY!r}, '--max-load', '1e9',\n"
         "                          '--poll-s', '0.05', *sys.argv[1:]])\n")


def put(root: Path, path: str, text: str = "") -> None:
    (root / path).parent.mkdir(parents=True, exist_ok=True)
    (root / path).write_text(text, encoding="utf-8")


def logger(root: Path, label: str, code: int = 0) -> str:
    """A script that records its label and arguments, then exits with `code`."""
    return ("import sys\n"
            f"open({str(root / 'log')!r}, 'a').write("
            f"' '.join([{label!r}, *sys.argv[1:]]) + '\\n')\n"
            f"raise SystemExit({code})\n")


def tool(root: Path, path: str, code: int = 0) -> None:
    put(root, path, logger(root, Path(path).name, code))


def log(root: Path) -> list[str]:
    path = root / "log"
    return path.read_text(encoding="utf-8").splitlines() if path.exists() else []


def custom(root: Path, directory: str, *steps: tuple) -> None:
    """ci.steps.json whose steps are (stage, name, exit code, heavy)."""
    entries = []
    for stage, name, code, heavy in steps:
        script = f"{directory}/{name}.py"
        put(root, script, logger(root, name, code))
        entries.append({"stage": stage, "name": name, "argv": [sys.executable, script],
                        "heavy": heavy, "stack": False})
    put(root, f"{directory}/ci.steps.json", json.dumps(entries))


@pytest.fixture
def root(tmp_path, monkeypatch):
    tree = tmp_path / "tree"
    put(tree, "tools/heavy.py", HEAVY)
    monkeypatch.delenv("BSTUDIO_HEAVY", raising=False)
    monkeypatch.setenv("BSTUDIO_HEAVY_LOCK", str(tmp_path / "heavy.lock"))
    return tree


def run(root: Path, *args: str) -> int:
    return ci.main([*args, "--root", str(root)])


def listing(root: Path, capsys, *args: str) -> str:
    assert run(root, *args, "--list") == 0
    return capsys.readouterr().out


def line(out: str, step: str) -> str:
    """What `--list` says for one step, given as `<stage> <name>`."""
    found = [l for l in out.splitlines() if l.startswith(f"ci: {step}: ") or l == f"ci: {step}"]
    assert len(found) == 1, out
    return found[0].split(": ", 2)[2]


def names(out: str) -> list[str]:
    """The listed steps that would run."""
    return [l.split(": ")[1] for l in out.splitlines() if not l.endswith(": absent")]


def git(root: Path, *args: str) -> None:
    identity = ["-c", "user.name=test", "-c", "user.email=test@localhost",
                "-c", "commit.gpgsign=false"]
    subprocess.run(["git", *identity, *args], cwd=root, check=True, capture_output=True)


def test_stage_order_and_first_failure_stops(root, capfd):
    custom(root, "tests/integration", ("lint", "second", 4, False), ("guard", "first", 0, False),
           ("unit", "third", 0, False))
    assert run(root, "all") == 4
    assert log(root) == ["first", "second"]
    out = capfd.readouterr().out
    assert re.search(r"^ci: guard first PASS \d+\.\d$", out, re.MULTILINE)
    assert re.search(r"^ci: lint second FAIL \d+\.\d$", out, re.MULTILINE)
    failed = json.dumps([sys.executable, "tests/integration/second.py"])
    assert f"ci: failed command: {failed}" in out


def test_ci_steps_json_discovered(root):
    custom(root, "tests/integration/engines", ("e2e", "deep", 0, False))
    assert run(root, "e2e") == 0
    assert log(root) == ["deep"]


@pytest.mark.parametrize("head", ["main", "detached"])
def test_no_plan_runs_every_step(root, head):
    for plan in ("02", "05", "09"):
        owned = {"02": "tools/experiments/mat", "05": "tests/web/x", "09": "images"}[plan]
        custom(root, owned, ("unit", f"of-{plan}", 0, False))
    git(root, "init", "-q", "-b", "main")
    git(root, "commit", "-q", "--allow-empty", "-m", "start")
    if head == "detached":
        git(root, "switch", "-q", "--detach")
    assert run(root, "unit") == 0
    assert sorted(log(root)) == ["of-02", "of-05", "of-09"]


def test_branch_sets_plan(root, capsys):
    custom(root, "images", ("unit", "of-09", 0, False))
    custom(root, "tools/experiments/mat", ("unit", "of-02", 0, False))
    git(root, "init", "-q", "-b", "plan/02")
    git(root, "commit", "-q", "--allow-empty", "-m", "start")
    assert ci.branch_plan(root) == "02"
    assert names(listing(root, capsys, "unit")) == ["unit of-02"]
    assert names(listing(root, capsys, "unit", "--plan", "09")) == ["unit of-09"]


def test_plan_filter_skips_foreign_steps(root, capsys):
    tool(root, "tools/trace.py")
    custom(root, "images", ("unit", "of-09", 0, False))
    custom(root, "apps/blood-probe", ("unit", "of-01", 0, False))
    put(root, "apps/api/src/a.test.ts")
    put(root, "tools/tests/test_mat_x.py")
    out = listing(root, capsys, "all", "--plan", "02")
    assert "of-09" not in out
    assert "of-01" in out
    assert "test_mat_x.py" in line(out, "unit pytest")
    assert "guard trace.py" in out  # guard steps always run
    assert "integration backend" not in out


def test_the_backend_has_longer_than_an_ordinary_step(root, capsys):
    tool(root, "tests/backend/run.py")
    assert f"--timeout-s {ci.BACKEND_TIMEOUT_S} " in line(listing(root, capsys, "integration"), "integration backend")


@pytest.mark.parametrize("plan, edition, other", [("07", "materials", "quantum"),
                                                  ("08", "quantum", "materials")])
def test_edition_vitest_selected_for_07_and_08(root, capsys, plan, edition, other):
    put(root, "tests/web/vitest.config.ts")
    put(root, "apps/web/src/editions/materials/m.test.tsx")
    put(root, "apps/web/src/editions/quantum/q.test.tsx")
    put(root, "packages/ui/src/u.test.tsx")
    command = line(listing(root, capsys, "unit", "--plan", plan), "unit vitest-web")
    assert f"editions/{edition}/" in command
    assert f"editions/{other}/" not in command
    assert "packages/ui" not in command


def test_bundle_check_selected_for_07(root, capsys):
    put(root, "tests/web/check_bundle.py")
    put(root, "tests/web/playwright.config.ts")
    out = listing(root, capsys, "e2e", "--plan", "07")
    assert names(out) == ["e2e web-build", "e2e check-bundle"]
    assert "pnpm --filter web build" in line(out, "e2e web-build")
    assert line(out, "e2e check-bundle").endswith(
        "tests/web/check_bundle.py --dist apps/web/dist --limit 358400")
    assert listing(root, capsys, "e2e", "--plan", "02") == ""


def test_unit_builds_binaries_first(root, capsys):
    tool(root, "tools/build.py")
    for app in ("blood-probe", "bmat-cli", "bqchem-cli"):
        (root / "apps" / app).mkdir(parents=True)
    custom(root, "images", ("unit", "after", 0, False))
    assert run(root, "unit") == 0
    assert log(root) == ["build.py blood-probe bmat bqchem", "after"]


def test_only_web_playwright_config_is_globbed(root, capsys):
    put(root, "tests/web/playwright.config.ts")
    put(root, "tests/e2e/materials/playwright.config.ts")
    out = listing(root, capsys, "e2e")
    assert "tests/web/playwright.config.ts" in line(out, "e2e playwright-web")
    assert "tests/e2e" not in out


def marked_test(root: Path, *marks: str) -> str:
    """A pytest file with one test per mark ('' = unmarked), each recording how it ran."""
    text = "import os, pathlib, pytest\n"
    for mark in marks:
        decorator = f"@pytest.mark.{mark}\n" if mark else ""
        text += (f"{decorator}def test_{mark or 'light'}():\n"
                 "    lock = pathlib.Path(os.environ['BSTUDIO_HEAVY_LOCK'])\n"
                 "    held = lock.is_file() and 'pid' in lock.read_text()\n"
                 f"    with open({str(root / 'log')!r}, 'a') as out:\n"
                 f"        out.write(f\"{mark or 'light'} "
                 "{os.environ.get('BSTUDIO_HEAVY')} {held}\\n\")\n")
    return text


def test_heavy_marked_pytest_runs_under_lock(root):
    put(root, "tools/tests/test_a.py", marked_test(root, "", "heavy"))
    assert run(root, "unit") == 0
    assert log(root) == ["light None False", "heavy 1 True"]


def test_no_heavy_tests_is_pass(root, capfd):
    put(root, "tools/tests/test_a.py", marked_test(root, ""))
    assert run(root, "unit") == 0
    assert re.search(r"^ci: unit pytest-heavy PASS", capfd.readouterr().out, re.MULTILINE)
    assert log(root) == ["light None False"]


def test_timing_and_science_tests_run_in_unit(root):
    put(root, "tools/tests/test_a.py", marked_test(root, "timing", "science"))
    assert run(root, "unit") == 0
    assert [entry.split()[0] for entry in log(root)] == ["timing", "science"]


def test_absent_step_listed_not_run(root, capsys):
    out = listing(root, capsys, "guard")
    assert line(out, "guard check_mirror.py") == "absent"
    assert "check_tests.py" not in out
    assert run(root, "guard") == 0
    assert log(root) == []


def test_coverage_step_appears_with_tool(root, capsys):
    assert line(listing(root, capsys, "coverage"), "coverage cov_gate.py") == "absent"
    tool(root, "tools/cov_gate.py")
    full = line(listing(root, capsys, "coverage"), "coverage cov_gate.py")
    assert "--timeout-s 7200 --" in full and full.endswith("tools/cov_gate.py")
    planned = line(listing(root, capsys, "coverage", "--plan", "04"), "coverage cov_gate.py")
    assert "--timeout-s 1200 --" in planned and planned.endswith("cov_gate.py --plan 04")


def test_check_tests_runs_when_present(root):
    tool(root, "tools/check_tests.py")
    assert run(root, "guard", "--plan", "03") == 0
    assert log(root) == ["check_tests.py --plan 03"]


def test_globbed_tests_skip_ci_steps_directories(root, capsys):
    custom(root, "images", ("unit", "own", 0, False))
    put(root, "images/healthcheck_test.ts")
    put(root, "images/deeper/more_test.ts")
    put(root, "tools/bcov/ci.steps.json", "[]")
    put(root, "tools/bcov/tests/test_below.py")
    put(root, "tools/tests/ci.steps.json", "[]")
    put(root, "tools/tests/test_beside.py")
    put(root, "tools/experiments/tests/test_kept.py")
    put(root, "packages/ui/src/kept_test.ts")
    out = listing(root, capsys, "unit")
    for skipped in ("healthcheck_test", "more_test", "test_below", "test_beside"):
        assert skipped not in out
    assert line(out, "unit pytest").endswith("tools/experiments/tests/test_kept.py")
    assert line(out, "unit deno-test") == "deno test -A packages/ui/src/kept_test.ts"


def test_unknown_stage_fails(root, capsys):
    with pytest.raises(SystemExit) as stop:
        run(root, "nope")
    assert stop.value.code == 2
    custom(root, "images", ("later", "x", 0, False))
    assert run(root, "guard") == 2
    assert "unknown stage 'later'" in capsys.readouterr().err
    assert log(root) == []


def test_coverage_stage_steps_are_left_to_the_tool(root):
    custom(root, "images", ("coverage", "raw", 0, False))
    assert run(root, "coverage") == 0
    assert log(root) == []


def test_cleanup_runs_after_failure(root):
    tool(root, "tools/devstack.py")
    tool(root, "tests/backend/run.py", code=3)
    assert run(root, "integration") == 3
    assert log(root) == ["devstack.py --plan 04 reset", "devstack.py --plan 04 up",
                         "run.py build", "devstack.py --plan 04 reset"]


def test_integration_builds_the_workers_for_the_host_before_the_tests(root):
    tool(root, "tools/devstack.py")
    tool(root, "tests/backend/run.py")
    assert run(root, "integration") == 0
    assert log(root) == ["devstack.py --plan 04 reset", "devstack.py --plan 04 up",
                         "run.py build", "run.py test", "devstack.py --plan 04 reset"]


def test_web_steps_appear_when_files_exist(root, capsys):
    out = listing(root, capsys, "all")
    assert line(out, "e2e playwright-web") == "absent"
    assert line(out, "e2e check-bundle") == "absent"
    assert line(out, "unit vitest-web") == "absent"
    put(root, "tests/web/playwright.config.ts")
    put(root, "tests/web/check_bundle.py")
    put(root, "tests/web/vitest.config.ts")
    put(root, "tests/web/a.test.ts")
    out = listing(root, capsys, "all")
    assert "playwright test -c tests/web/playwright.config.ts" in line(out, "e2e playwright-web")
    assert "check_bundle.py" in line(out, "e2e check-bundle")
    assert "vitest run -c tests/web/vitest.config.ts tests/web/a.test.ts" in line(
        out, "unit vitest-web")


def test_nested_under_heavy_does_not_deadlock(root):
    custom(root, "images", ("unit", "inner", 0, True))
    done = subprocess.run(
        [sys.executable, str(root / "tools/heavy.py"), "--",
         sys.executable, REAL_CI, "unit", "--root", str(root)],
        env=dict(os.environ), timeout=30, capture_output=True, encoding="utf-8")
    assert done.returncode == 0, done.stdout + done.stderr
    assert log(root) == ["inner"]


def jobs() -> dict:
    return yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))["jobs"]


def test_every_stage_in_workflow():
    assert tuple(jobs()) == ci.STAGES


def test_actions_pinned_by_sha():
    pins = json.loads((REPO / "architecture/versions.json").read_text(encoding="utf-8"))["actions"]
    used = [step["uses"] for job in jobs().values() for step in job["steps"] if "uses" in step]
    assert used
    for action in used:
        name, _, sha = action.partition("@")
        assert re.fullmatch(r"[0-9a-f]{40}", sha), action
        assert pins[name] == sha


def test_workflow_only_calls_ci():
    installs = {"pnpm install --frozen-lockfile", "uv sync --locked",
                "pnpm exec playwright install --with-deps chromium firefox webkit"}
    pins = json.loads((REPO / "architecture/versions.json").read_text(encoding="utf-8"))
    archive = pins["blood"]["archives"]["linux-x86_64"]
    for job in jobs().values():
        for step in job["steps"]:
            command = step.get("run")
            if command is None or command in installs:
                continue
            if command == 'python3 tools/ci.py "$GITHUB_JOB"':
                continue
            assert archive["url"] in command and archive["sha256"] in command, command
            assert command.index("sha256sum -c") < command.index("tar -x")


def test_a_command_that_cannot_start_fails_with_127(root, capfd):
    put(root, "packages/x/ci.steps.json", json.dumps(
        [{"stage": "guard", "name": "absent", "argv": ["no-such-program-bstudio"], "heavy": False,
          "stack": False}]))
    assert run(root, "guard") == 127
    assert "no-such-program-bstudio" in capfd.readouterr().err


def test_unit_and_coverage_have_the_engines_built_before_vitest():
    """`packages/domain-core/src/recipe/engines.test.ts` starts the built engines. The coverage
    stage is cov_gate.py alone, which builds them itself (test_cov_gate.py proves the order)."""
    planner = ci.Planner(REPO, None)
    unit = [step for step in planner.unit() if step.argv]
    names = [step.name for step in unit]
    assert names.index("build") < names.index("vitest")
    assert {"bmat", "bqchem"} <= set(unit[names.index("build")].argv)
    assert [step.name for step in planner.coverage()] == ["cov_gate.py"]
    assert {"unit", "coverage"} <= set(jobs())


def test_the_slow_blood_test_gets_its_limit_only_where_it_runs():
    unit = next(s for s in ci.Planner(REPO, None).steps("unit") if s.name == "blood-test")
    assert [a for a in unit.argv if a.startswith("--timeout")] == list(ci.BLOOD_TEST_LIMITS.values())
    assert all((REPO / f).is_file() for f in ci.BLOOD_TEST_LIMITS)
    other = next(s for s in ci.Planner(REPO, "03").steps("unit") if s.name == "blood-test")
    assert not any(a.startswith("--timeout") for a in other.argv)
