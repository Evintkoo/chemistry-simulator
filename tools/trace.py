"""Requirement trace: merge specs/requirements/*.yaml and check each claim against the tests."""
from __future__ import annotations

import argparse
import os
import re
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
PROGRAM_IDS = (
    [f"{edition}-S{n:02d}" for edition in "MQ" for n in range(1, 25)]
    + [f"{edition}-D{n:02d}" for edition in "MQ" for n in range(1, 9)]
    + [f"FR-{n}" for n in range(1, 6)] + ["NFR-1", "NFR-2"]
)
LOCAL_ID = re.compile(r"(M|Q)?N?FR-[0-9]+(\.[0-9]+)?")
STATUSES = ("planned", "proven", "not_applicable")
TEST_SOURCE = re.compile(r"_tests\.blood$|\.test\.tsx?$|_test\.ts$|\.spec\.ts$|^test_.*\.py$")
SKIP_DIRS = {"node_modules", "dist", "__pycache__", "target"}


def test_text(root: Path) -> str:
    """Every test source of the tree, joined."""
    texts = []
    for folder, folders, files in os.walk(root):
        folders[:] = [f for f in folders if f not in SKIP_DIRS and not f.startswith(".")]
        texts += [(Path(folder) / name).read_text(encoding="utf-8", errors="replace")
                  for name in files if TEST_SOURCE.search(name)]
    return "\n".join(texts)


def named_in(name: str, text: str) -> bool:
    """`name` as a whole identifier: `foo` is not found in `foo_bar`."""
    return re.search(rf"(?<![\w-]){re.escape(name)}(?![\w-])", text) is not None


def check(root: Path, release: bool) -> list[str]:
    errors: list[str] = []
    statuses: dict[str, set[str]] = {}
    text = test_text(root)
    for path in sorted((root / "specs" / "requirements").glob("*.yaml")):
        document = yaml.safe_load(path.read_text(encoding="utf-8"))
        entries = document.get("requirements") if isinstance(document, dict) else None
        if not isinstance(entries, list):
            errors.append(f"{path.name}: no `requirements` list")
            continue
        seen: set[str] = set()
        for entry in entries:
            if not isinstance(entry, dict) or not isinstance(entry.get("id"), str):
                errors.append(f"{path.name}: entry without an id: {entry!r}")
                continue
            ident, status = entry["id"], entry.get("status")
            tests = entry.get("tests") or []
            where = f"{path.name}: {ident}"
            if ident not in PROGRAM_IDS and not LOCAL_ID.fullmatch(ident):
                errors.append(f"{where}: unknown id")
            if ident in seen:
                errors.append(f"{where}: listed twice")
            seen.add(ident)
            if status not in STATUSES:
                errors.append(f"{where}: unknown status {status!r}")
                continue
            statuses.setdefault(ident, set()).add(status)
            if status == "not_applicable":
                if entry.get("reason") != "LOCAL":
                    errors.append(f"{where}: not_applicable needs reason LOCAL")
            elif not tests:
                errors.append(f"{where}: {status} without tests")
            elif status == "proven":
                errors += [f"{where}: no test source names {name!r}"
                           for name in tests if not named_in(name, text)]
    if release:
        for ident in PROGRAM_IDS:
            settled = statuses.get(ident, set()) & {"proven", "not_applicable"}
            if not settled:
                errors.append(f"{ident}: neither proven nor not_applicable")
            elif len(settled) == 2:
                errors.append(f"{ident}: both proven and not_applicable")
    return errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="trace.py", description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT)
    parser.add_argument("--release", action="store_true")
    args = parser.parse_args(argv)
    errors = check(args.root, args.release)
    for error in errors:
        print(f"trace: {error}", file=sys.stderr)
    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
