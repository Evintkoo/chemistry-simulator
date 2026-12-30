import json
import subprocess
import sys
from pathlib import Path

import pytest

import mat_harness

REPO = Path(__file__).resolve().parents[2]


def test_default_out_follows_the_coverage_dir():
    assert mat_harness.default_out({"BSTUDIO_COVERAGE_DIR": "/x"}) == Path("/x/lammps-harness")
    assert mat_harness.default_out({}) == mat_harness.REPO / ".dev" / "coverage" / "lammps-harness"


def test_run_argv_mounts_the_repository_read_only():
    argv = mat_harness.run_argv(["true"], ["/a:/cov"])
    assert argv[:5] == ["docker", "run", "--rm", "--network", "none"]
    assert f"{mat_harness.REPO}:/repo:ro" in argv and "/a:/cov" in argv
    assert argv[-2:] == [mat_harness.IMAGE, "true"]


def test_ci_steps_run_the_harness():
    steps = json.loads((REPO / "reference" / "lammps" / "ci.steps.json").read_text())
    assert [(s["stage"], s["heavy"], s["argv"][:2]) for s in steps] == [
        ("coverage", True, ["python3", "tools/mat_harness.py"]),
        ("unit", True, ["python3", "tools/mat_harness.py"])]


@pytest.mark.heavy
def test_harness_reports_the_three_scripts(tmp_path):
    done = subprocess.run([sys.executable, str(REPO / "tools" / "mat_harness.py"), "--out", str(tmp_path)],
                          check=False)
    assert done.returncode == 0
    files = json.loads((tmp_path / "coverage.json").read_text())["files"]
    for name in ("gen_fixtures.py", "fetch_nist.py", "time_snapshots.py"):
        [report] = [v for k, v in files.items() if k.endswith(f"reference/lammps/{name}")]
        assert report["summary"]["num_branches"] > 0
