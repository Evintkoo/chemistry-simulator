"""Runs the PySCF harness tests in their container. It fails, and never skips, without Docker."""
from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
IMAGE = "bstudio-pyscf-ref"
PLATFORM = "linux/amd64"

pytestmark = pytest.mark.heavy


def docker(*args: str) -> None:
    subprocess.run(["docker", *args], check=True, timeout=1800)


def test_container_tests_pass():
    docker("build", "--platform", PLATFORM, "-t", IMAGE, str(REPO / "reference" / "pyscf"))
    run = ["run", "--rm", "--platform", PLATFORM, "--network", "none", "-v", f"{REPO}:/repo:ro",
           "-e", "COVERAGE_FILE=/tmp/.coverage"]
    script = ("coverage run --branch --source=reference/pyscf -m pytest -p no:cacheprovider "
              "reference/pyscf/test_harness.py")
    target = os.environ.get("BSTUDIO_COVERAGE_DIR")
    report = None
    if target:
        folder = Path(target).resolve() / "pyscf"
        folder.mkdir(parents=True, exist_ok=True)
        report = folder / "coverage.json"
        report.unlink(missing_ok=True)
        run += ["-v", f"{folder}:/cov"]
        script += " && coverage json -o /cov/coverage.json"
    docker(*run, IMAGE, "sh", "-c", script)
    if report is not None:
        files = json.loads(report.read_text(encoding="utf-8"))["files"]
        assert {"reference/pyscf/boys.py", "reference/pyscf/cases.py",
                "reference/pyscf/run.py"} <= set(files)
