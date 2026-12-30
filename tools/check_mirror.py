"""Every source file has its test file beside it (plan 01, "Mirror rule")."""
from __future__ import annotations

import os
import sys
from pathlib import Path

from cov_gate import has_statements

ROOT = Path(__file__).resolve().parents[1]
SOURCE_DIRS = ("packages", "apps", "tools")
SKIP_DIRS = {"node_modules", "dist", "__pycache__", "generated", "testdata", "target"}
UNDERSCORE_TESTS = ("apps/api/", "apps/scheduler/", "apps/blood-probe/", "packages/server-kit/")
EXEMPT_NAMES = {"index.ts", "brands.ts", "main.ts", "main.tsx", "doc.blood", "build_info.blood",
                "package.blood", "workspace.blood"}
EXEMPT_ENDINGS = (".stories.tsx", ".worker.ts", ".config.ts", ".d.ts")


def is_test(path: str) -> bool:
    name = path.rsplit("/", 1)[-1]
    if name.endswith(".py"):
        return name.startswith("test_") or name == "conftest.py" or "/tests/" in path
    return name.endswith(("_tests.blood", ".test.ts", ".test.tsx", "_test.ts", ".spec.ts"))


def expected_tests(path: str) -> list[str]:
    """Where the test of source `path` may be; empty when `path` needs none."""
    folder, _, name = path.rpartition("/")
    stem, _, suffix = name.rpartition(".")
    if is_test(path) or name in EXEMPT_NAMES or name.endswith(EXEMPT_ENDINGS):
        return []
    if suffix == "blood":
        return [f"{folder}/{stem}_tests.blood"]
    if suffix in ("ts", "tsx"):
        if path.startswith(UNDERSCORE_TESTS):
            return [f"{folder}/{stem}_test.ts"]
        if path.startswith(("packages/", "apps/web/")):
            # A .ts source that needs a browser has its test in a .test.tsx file.
            return [f"{folder}/{stem}.test.ts", f"{folder}/{stem}.test.tsx"][suffix == "tsx":]
        return []
    if suffix == "py" and path.startswith("tools/"):
        places = [f"tools/tests/test_{name}", f"tests/release/unit/test_{name}"]
        if folder != "tools":
            places.insert(0, f"{folder}/tests/test_{name}")
        return places
    return []


def sources(root: Path) -> list[str]:
    found = []
    for top in SOURCE_DIRS:
        for folder, folders, files in os.walk(root / top):
            # Hidden folders (.storybook, caches) hold configuration, not sources.
            folders[:] = [f for f in folders if f not in SKIP_DIRS and not f.startswith(".")]
            relative = Path(folder).relative_to(root).as_posix()
            found += [f"{relative}/{name}" for name in files]
    return sorted(found)


def only_types(path: Path) -> bool:
    """A TypeScript file that declares types has nothing a test could run."""
    if path.suffix not in (".ts", ".tsx"):
        return False
    text = path.read_text(encoding="utf-8")
    return bool(text.strip()) and not has_statements(text, "ts")


def missing_tests(root: Path) -> list[tuple[str, str]]:
    missing = []
    for source in sources(root):
        places = expected_tests(source)
        if places and not any((root / place).is_file() for place in places) and not only_types(root / source):
            missing.append((source, places[0]))
    return missing


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if len(argv) > 1:
        print("usage: check_mirror.py [ROOT]", file=sys.stderr)
        return 2
    root = Path(argv[0]) if argv else ROOT
    missing = missing_tests(root)
    for source, test in missing:
        print(f"check_mirror: {source} has no test ({test})")
    return 1 if missing else 0


if __name__ == "__main__":
    raise SystemExit(main())
