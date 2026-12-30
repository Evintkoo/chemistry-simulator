"""Run the LAMMPS reference harness in its container and keep its coverage report.

Developer-only (D5). Writes `coverage.json` into --out, by default
`$BSTUDIO_COVERAGE_DIR/lammps-harness`.
"""
from __future__ import annotations

import argparse
import os
import subprocess
import sys
from collections.abc import Mapping
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
CONTEXT = REPO / "reference" / "lammps"
IMAGE = "bstudio-lammps-ref"
TEST = "reference/lammps/test_harness.py"


def default_out(env: Mapping[str, str]) -> Path:
    base = env.get("BSTUDIO_COVERAGE_DIR")
    return (Path(base) if base else REPO / ".dev" / "coverage") / "lammps-harness"


def build_argv() -> list[str]:
    return ["docker", "build", "--tag", IMAGE, str(CONTEXT)]


def run_argv(command: list[str], mounts: list[str]) -> list[str]:
    """`docker run` with the repository read-only at /repo, without a network."""
    flags = [flag for mount in [f"{REPO}:/repo:ro", *mounts] for flag in ("--volume", mount)]
    return ["docker", "run", "--rm", "--network", "none", *flags, IMAGE, *command]


def test_argv(out: Path) -> list[str]:
    rc = "--rcfile=/repo/pyproject.toml"
    script = (f"coverage run {rc} -m pytest -p no:cacheprovider {TEST}; status=$?; "
              f"coverage combine {rc} && "
              f"coverage json {rc} --include='/repo/reference/lammps/*' -o /cov/coverage.json && "
              "exit $status")
    command = ["env", "COVERAGE_FILE=/tmp/.coverage", "sh", "-c", script]
    return run_argv(command, [f"{out.resolve()}:/cov"])


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=default_out(os.environ))
    args = parser.parse_args(argv)
    args.out.mkdir(parents=True, exist_ok=True)
    for command in (build_argv(), test_argv(args.out)):
        code = subprocess.run(command, check=False).returncode
        if code != 0:
            return code
    return 0


if __name__ == "__main__":
    sys.exit(main())
