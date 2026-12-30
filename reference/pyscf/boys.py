"""Boys function reference values F_m(x), computed with mpmath at 50 digits."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import mpmath

REPO = Path(__file__).resolve().parents[2]
OUT = REPO / "fixtures" / "reference" / "quantum" / "boys.json"
ORDERS = range(9)
ARGUMENTS = [0.0, 1e-14, 1e-8, 1e-3, 0.1, 1.0, 5.0, 15.0, 30.0, 34.999, 35.0, 35.001,
             40.0, 80.0, 200.0]


def boys(m: int, x: float) -> float:
    with mpmath.workdps(50):
        return float(mpmath.hyp1f1(m + 0.5, m + 1.5, -mpmath.mpf(x)) / (2 * m + 1))


def document() -> dict:
    grid = [[m, x] for m in ORDERS for x in ARGUMENTS]
    digest = hashlib.sha256(json.dumps(grid, separators=(",", ":")).encode()).hexdigest()
    return {
        "mpmath_version": mpmath.__version__,
        "input_sha256": digest,
        "cases": [{"m": m, "x": x, "value": boys(m, x)} for m, x in grid],
    }


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=OUT)
    out = parser.parse_args(argv).out
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(document(), indent=1) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
