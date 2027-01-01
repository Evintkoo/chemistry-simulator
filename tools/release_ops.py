#!/usr/bin/env python3
"""The backup, restore and start tests inside the ops image: build both images by name, then run.

`docker compose run --build release-ops` hands only that target to bake on some Compose versions,
and then its `service:ops-image` context names a target that does not exist.
"""

import argparse
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
COMPOSE = "tests/release/coverage.compose.yaml"


def commands(file: str, project: str) -> list[list[str]]:
    compose = ["docker", "compose", "-p", project, "-f", file]
    return [compose + ["build", "ops-image", "release-ops"],
            compose + ["run", "--rm", "release-ops"]]


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--file", default=COMPOSE)
    parser.add_argument("--project", default="bstudio-09ops")
    args = parser.parse_args(argv)
    for command in commands(args.file, args.project):
        code = subprocess.run(command, cwd=REPO).returncode
        if code:
            return code
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
