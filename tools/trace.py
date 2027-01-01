"""Requirement trace: merge specs/requirements/*.yaml and check each claim against the tests."""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

import yaml

from release_titles import names_a_test, titles_by_file

ROOT = Path(__file__).resolve().parents[1]
PROGRAM_IDS = (
    [f"{edition}-S{n:02d}" for edition in "MQ" for n in range(1, 25)]
    + [f"{edition}-D{n:02d}" for edition in "MQ" for n in range(1, 9)]
    + [f"FR-{n}" for n in range(1, 6)] + ["NFR-1", "NFR-2"]
)
# Also: a row of one plan (P05.FR-19), an acceptance gate (A07) and an edition gate (M-A17).
LOCAL_ID = re.compile(r"(M|Q)?N?FR-[0-9]+(\.[0-9]+)?|P[0-9]{2}\.[A-Z][A-Za-z0-9.-]*|A(0[1-9]|1[0-6]|2[1-6])|[MQ]-A(1[7-9]|20)")
STATUSES = ("planned", "has_test", "proven", "not_applicable", "waived", "superseded", "missing")
# What settles a row for a release; `planned` and `missing` do not. `has_test`: a real test covers the row;
# `proven`: a result of it on the final version is recorded too (release_check.py judges the suites' runs).
COVERED = ("proven", "has_test")
SETTLED = (*COVERED, "not_applicable", "waived", "superseded")
# The rows a plan document states: requirement bullets, and hypothesis and fault table rows.
PLAN_ROW = re.compile(r"^(?:- (?:\*\*)?((?:Q|M)?N?FR-[A-Z]?[0-9.]+)|\| *(H[0-9]+|F(?:-M)?[0-9]+) *\|)", re.M)
def plan_rows(root: Path) -> dict[str, list[str]]:
    """The requirement rows of each plan, as `P<plan>.<row>`."""
    found = {}
    for path in sorted((root / "docs" / "superpowers" / "plans").glob("*.md")):
        number = re.match(r"[0-9]{4}-[0-9]{2}-[0-9]{2}-([0-9]{2})-", path.name)
        if number:
            rows = [(a or b).rstrip(".") for a, b in PLAN_ROW.findall(path.read_text(encoding="utf-8"))]
            found[number[1]] = [f"P{number[1]}.{row}" for row in dict.fromkeys(rows)]
    return found


def filled(root: Path, path: str) -> bool:
    file = root / path
    return file.is_file() and file.stat().st_size > 0


def check(root: Path, release: bool) -> list[str]:
    errors: list[str] = []
    statuses: dict[str, set[str]] = {}
    titles = {title for found in titles_by_file(root).values() for title in found}
    joined = "\n".join(titles)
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
            evidence = entry.get("evidence") or []
            errors += [f"{where}: no evidence file {path_!r}" for path_ in evidence if not filled(root, path_)]
            if status == "not_applicable":
                if entry.get("reason") != "LOCAL":
                    errors.append(f"{where}: not_applicable needs reason LOCAL")
            elif status in ("waived", "superseded", "missing"):
                if not str(entry.get("reason") or "").strip():
                    errors.append(f"{where}: {status} needs a reason")
                named = str(entry.get("section") or "").split(" §")
                if status == "superseded" and not (len(named) == 2 and filled(root, named[0])):
                    errors.append(f"{where}: superseded needs `section: <spec file> §<number>`")
            elif status == "proven" and not evidence:
                errors.append(f"{where}: proven without a recorded result (evidence)")
            elif not tests and status != "proven":
                errors.append(f"{where}: {status} without tests")
            elif status in COVERED:
                errors += [f"{where}: no test is titled {name!r}"
                           for name in tests if not names_a_test(name, titles, joined)]
    if release:
        for ident in PROGRAM_IDS:
            found = statuses.get(ident, set())
            settled = ["covered"] if found & set(COVERED) else []
            settled += [s for s in SETTLED if s not in COVERED and s in found]
            if not settled:
                errors.append(f"{ident}: no real test and no reason")
            elif len(settled) > 1:
                errors.append(f"{ident}: both {' and '.join(settled)}")
        for ident, found in sorted(statuses.items()):
            if ident not in PROGRAM_IDS and found - set(SETTLED):
                errors.append(f"{ident}: not settled")
        errors += [f"{ident}: a plan row that no requirements file lists"
                   for rows in plan_rows(root).values() for ident in rows if ident not in statuses]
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
