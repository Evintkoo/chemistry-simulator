"""Run the Deno backend tests in the Linux test image, on the network of the plan's Postgres.

    python3 tests/backend/run.py build|test [--name NAME --pg-port P] [--coverage DIR] [files]
"""
from __future__ import annotations

import argparse
import json
import os
import platform
import subprocess
import sys
from collections.abc import Mapping
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

ROOT = Path(__file__).resolve().parents[2]
PLAN = "04"
TEST_DIRS = ("packages/server-kit", "apps/api", "apps/scheduler", "tests/backend")
# Its time limits mean nothing while every line is being counted.
LOAD_TEST = "tests/backend/api_load_test.ts"


def select_tests(root: Path, files: list[str], coverage: bool) -> list[str]:
    """The given files, or every *_test.ts of the backend, as repository-relative paths."""
    if not files:
        files = [path.relative_to(root).as_posix()
                 for folder in TEST_DIRS
                 for path in (root / folder).rglob("*_test.ts")
                 if "node_modules" not in path.parts]
    return sorted(f for f in files if not (coverage and f == LOAD_TEST))


def container_url(url: str) -> str:
    """The dev database as seen from the stack's network."""
    parts = urlsplit(url)
    login = parts.netloc.rpartition("@")[0]
    return urlunsplit(parts._replace(netloc=f"{login}@postgres:5432"))


def relative_lcov(text: str) -> str:
    """SF: paths relative to the repository."""
    return text.replace("SF:file:///repo/", "SF:").replace("SF:/repo/", "SF:")


def passed_through(environ: Mapping[str, str]) -> dict[str, str]:
    """What of the caller's environment the tests get: the seed that repeats a crash run."""
    return {key: environ[key] for key in ("CRASH_SEED",) if key in environ}


def image_name(project: str) -> str:
    return f"{project}-backend-test"


def docker_run(project: str, root: Path, env: dict[str, str], coverage: Path | None,
               inner: list[str]) -> list[str]:
    command = [
        "docker", "run", "--rm", "--init", "--user", "0:1000", "--read-only",
        "--network", f"{project}_default",
        "--tmpfs", "/tmp:exec,mode=1777",
        "--tmpfs", "/work:exec,mode=0755",
        "--tmpfs", "/data:mode=0770",
        "--tmpfs", "/small:size=1m,mode=0777",
        "-v", f"{root}:/repo:ro",
        "-w", "/repo",
    ]
    if coverage is not None:
        command += ["-v", f"{coverage.resolve()}:/coverage"]
    for key, value in env.items():
        command += ["-e", f"{key}={value}"]
    return [*command, image_name(project), *inner]


RAW_COVERAGE = "/tmp/coverage-raw"


def with_report(tests: list[str]) -> list[str]:
    """The tests and then their lcov report, in one container: `deno coverage` needs the transpiled
    sources that the tests left in DENO_DIR, which is gone with the container."""
    script = (f'"$@"; code=$?; DENO_COVERAGE_DIR= deno coverage {RAW_COVERAGE} --lcov '
              '--output=/coverage/lcov.info || { [ "$code" != 0 ] || code=1; }; exit "$code"')
    return ["sh", "-c", script, "sh", *tests]


def devstack(root: Path, stack: list[str], action: str) -> str:
    command = [sys.executable, str(root / "tools" / "devstack.py"), "--plan", PLAN, *stack, action]
    done = subprocess.run(command, cwd=root, check=True, stdout=subprocess.PIPE, encoding="utf-8")
    return done.stdout


def build_image(root: Path, project: str) -> None:
    versions = json.loads((root / "architecture" / "versions.json").read_text(encoding="utf-8"))
    folder = root / "tests" / "backend"
    subprocess.run(["docker", "build", "-t", image_name(project),
                    "-f", str(folder / "engine.Dockerfile"),
                    "--build-arg", f"DENO_IMAGE={versions['images']['deno']}", str(folder)],
                   check=True)


def linux_target(machine: str) -> str:
    return "linux-arm64" if machine in ("arm64", "aarch64") else "linux-amd64"


def run_tests(root: Path, project: str, stack: list[str], coverage: Path | None,
              files: list[str]) -> int:
    lines = devstack(root, stack, "env").splitlines()
    state = dict(line.split("=", 1) for line in lines if "=" in line)
    env = {"DATABASE_URL": container_url(state["DATABASE_URL"]), "DENO_DIR": "/tmp/deno",
           "LOG_LEVEL": "debug", **passed_through(os.environ)}
    inner = ["deno", "test", "--frozen", "-A"]
    if coverage is not None:
        coverage.mkdir(parents=True, exist_ok=True)
        # The processes the tests start inherit DENO_COVERAGE_DIR.
        # Raw data stays in the container: 100,000 small files through a bind mount take an hour to read back.
        env |= {"BSTUDIO_COVERAGE_DIR": "/coverage", "DENO_COVERAGE_DIR": RAW_COVERAGE}
        inner += [f"--coverage={RAW_COVERAGE}", "--coverage-raw-data-only"]
    selected = select_tests(root, files, coverage is not None)
    if not selected:
        print("run: no test files", file=sys.stderr)
        return 1
    command = [*inner, *selected]
    if coverage is None:
        return subprocess.run(docker_run(project, root, env, coverage, command)).returncode
    lcov = coverage / "lcov.info"
    lcov.unlink(missing_ok=True)
    code = subprocess.run(docker_run(project, root, env, coverage, with_report(command))).returncode
    if lcov.is_file():
        text = relative_lcov(lcov.read_text(encoding="utf-8"))
        lcov.unlink()  # written by the container's root; the folder is ours, the file may not be
        lcov.write_text(text, encoding="utf-8")
    return code


def main(argv: list[str] | None = None, *, root: Path = ROOT) -> int:
    parser = argparse.ArgumentParser(prog="run.py", description=__doc__)
    parser.add_argument("command", choices=("build", "test"))
    parser.add_argument("--name", help="replaces the compose project bstudio-04")
    parser.add_argument("--pg-port", type=int, help="replaces the Postgres port")
    parser.add_argument("--coverage", type=Path, metavar="DIR")
    parser.add_argument("files", nargs="*")
    args = parser.parse_args(argv)
    if (args.name is None) != (args.pg_port is None):
        parser.error("--name and --pg-port are given together")
    project = args.name or f"bstudio-{PLAN}"
    stack = [] if args.name is None else ["--name", args.name, "--pg-port", str(args.pg_port)]

    devstack(root, stack, "up")  # a no-op when it is up
    build_image(root, project)
    if args.command == "build":
        # The probe worker the scheduler tests start.
        return subprocess.run([sys.executable, str(root / "tools" / "build.py"),
                               "--target", linux_target(platform.machine()), "blood-probe"],
                              cwd=root).returncode
    try:
        return run_tests(root, project, stack, args.coverage, args.files)
    finally:
        # The build cache stays, so the next run rebuilds in seconds. Refused while another run uses it: fine.
        subprocess.run(["docker", "image", "rm", image_name(project)], capture_output=True)


if __name__ == "__main__":
    raise SystemExit(main())
