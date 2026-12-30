"""Correctly rounded f64 reference values for the math probe, computed with mpmath.

    python3 tools/gen_f64_fixtures.py [--out PATH]
"""
from __future__ import annotations

import argparse
import json
import struct
import sys
from pathlib import Path

import mpmath

OUT = Path(__file__).resolve().parents[1] / "fixtures" / "analytic" / "f64_functions.json"
POINTS = (0.0, 2.0**-30, 1e-8, 0.25, 0.5, 1.0, 1.5, 2.0, 3.0, 5.9, 6.0, 10.0, 20.0, 700.0)


def bits(x: float) -> int:
    return struct.unpack("<Q", struct.pack("<d", x))[0]


def reference(fn: str, x: float) -> float:
    with mpmath.workdps(50):
        value = getattr(mpmath, {"ln": "log"}.get(fn, fn))(mpmath.mpf(x))
        # float(str) rounds to nearest; 40 digits are far more than a double holds.
        return float(mpmath.nstr(value, 40))


def build() -> dict:
    points = [
        {"fn": fn, "x_bits": bits(x), "y_bits": bits(reference(fn, x))}
        for fn in ("sqrt", "exp", "erf", "ln")
        for x in POINTS
        if fn != "ln" or x > 0
    ]
    return {"schema": "f64-functions/1", "points": points}


def render() -> str:
    data = build()
    rows = ",\n".join("    " + json.dumps(point) for point in data["points"])
    return f'{{\n  "schema": "{data["schema"]}",\n  "points": [\n{rows}\n  ]\n}}\n'


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=OUT)
    args = parser.parse_args(argv)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(render(), encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
