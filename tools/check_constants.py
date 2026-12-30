"""Exit 1 unless constants.json, units.blood and the CODATA listing hold the same numbers."""
from __future__ import annotations

import argparse
import json
import re
from decimal import Decimal
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
JSON_PATH = "packages/contracts/constants.json"
BLOOD_PATH = "packages/blood-core/src/units.blood"
CODATA_PATH = "packages/contracts/fixtures/reference/codata-2018.txt"
# name in constants.json, constant in units.blood, CODATA row, power of ten from the listed unit
CONSTANTS = (
    ("bohr_in_angstrom", "BOHR_IN_ANGSTROM", "Bohr radius", 10),  # listed in metres
    ("hartree_in_joule", "HARTREE_J", "Hartree energy", 0),
)


def blood_value(source: str, name: str) -> float:
    found = re.findall(rf"^pub const {name}: f64 = (\S+)$", source, re.MULTILINE)
    if len(found) != 1:
        raise ValueError(f"{BLOOD_PATH}: expected one constant {name}, found {len(found)}")
    return float(found[0])


def codata_value(listing: str, quantity: str, power: int) -> float:
    """The value column of one row; its digits are grouped with single spaces."""
    rows = [re.split(r" {2,}", line) for line in listing.splitlines()]
    values = [row[1] for row in rows if row[0] == quantity and len(row) > 1]
    if len(values) != 1:
        raise ValueError(f"{CODATA_PATH}: expected one row {quantity!r}, found {len(values)}")
    return float(Decimal(values[0].replace(" ", "")).scaleb(power))


def differences(root: Path) -> list[str]:
    pinned = json.loads((root / JSON_PATH).read_text(encoding="utf-8"))
    source = (root / BLOOD_PATH).read_text(encoding="utf-8")
    listing = (root / CODATA_PATH).read_text(encoding="utf-8")
    problems = []
    for key, name, quantity, power in CONSTANTS:
        values = (float(pinned[key]), blood_value(source, name), codata_value(listing, quantity, power))
        if len(set(values)) != 1:
            problems.append(f"{key}: constants.json {values[0]!r}, units.blood {values[1]!r}, CODATA {values[2]!r}")
    return problems


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=REPO)
    args = parser.parse_args(argv)
    problems = differences(args.root)
    for problem in problems:
        print(f"check_constants: {problem}")
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
