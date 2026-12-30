"""Import boundaries between the JS packages, as .dependency-cruiser.cjs states them."""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if len(argv) > 1:
        print("usage: check_boundaries.py [ROOT]", file=sys.stderr)
        return 2
    root = Path(argv[0]) if argv else ROOT
    command = ["pnpm", "exec", "depcruise", "--config", ".dependency-cruiser.cjs",
               "packages", "apps"]
    return subprocess.run(command, cwd=root).returncode


if __name__ == "__main__":
    raise SystemExit(main())
