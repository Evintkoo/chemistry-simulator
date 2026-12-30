"""Run the `requires` trap tests of one Blood package in a copy of it on its own.

    python3 tools/check_traps.py PACKAGE [--root DIR]

`std.test.expect_trap` needs an `ffi` entry in the package, and every product package that
depends on such a package would then have to allow FFI. So the tests live in
`tools/testdata/traps/` and run in a scratch workspace in which nothing depends on the package
under test. Exit 0 when every trap test passes, 1 otherwise, 2 on bad arguments.
"""
from __future__ import annotations

import argparse
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
# Package under test -> the workspace members its copy needs, itself last.
MEMBERS = {"blood-core": ("blood-core",), "quantum-engine": ("blood-core", "quantum-engine")}
FFI = '    ffi: Ffi { symbols: ["fork", "waitpid", "pipe", "dup2", "alarm"] }\n'
PASSED = re.compile(r"^ok .*passed=([1-9]\d*) failed=0 skipped=0 refused=0", re.MULTILINE)


def scratch(root: Path, package: str, into: Path) -> str:
    """Writes the workspace; returns the trap test file, relative to it."""
    members = [f"packages/{name}" for name in MEMBERS[package]]
    for member in members:
        shutil.copytree(root / member, into / member)
    listed = ", ".join(f'"{member}"' for member in members)
    toolchain = re.search(r'toolchain: "([^"]+)"', (root / "workspace.blood").read_text())[1]
    (into / "workspace.blood").write_text(
        f'Workspace {{\n    members: [{listed}]\n    toolchain: "{toolchain}"\n}}\n')
    shutil.copy(root / "package.lock", into / "package.lock")
    manifest = into / "packages" / package / "package.blood"
    head, brace, tail = manifest.read_text().rpartition("}")
    manifest.write_text(head + FFI + brace + tail)
    tests = f"packages/{package}/src/traps_tests.blood"
    shutil.copy(root / "tools" / "testdata" / "traps" / f"{package}_tests.blood", into / tests)
    return tests


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="check_traps.py", description=__doc__)
    parser.add_argument("package", choices=sorted(MEMBERS))
    parser.add_argument("--root", type=Path, default=REPO)
    args = parser.parse_args(argv)
    with tempfile.TemporaryDirectory(prefix="traps-") as folder:
        tests = scratch(args.root, args.package, Path(folder))
        done = subprocess.run(["blood", "test", tests, "--db", str(Path(folder) / "db")],
                              cwd=folder, capture_output=True, text=True, check=False)
    sys.stdout.write(done.stdout)
    sys.stderr.write(done.stderr)
    if done.returncode == 0 and PASSED.search(done.stdout):
        return 0
    print(f"check_traps: the trap tests of {args.package} did not pass", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
