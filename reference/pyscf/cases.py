"""The 14 PySCF reference cases and the two field grids. Geometries are inputs, not results.

Everything handed to PySCF is in bohr; textbook bond lengths are converted here.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
BOHR_IN_ANGSTROM = json.loads(
    (REPO / "packages" / "contracts" / "constants.json").read_text(encoding="utf-8")
)["bohr_in_angstrom"]


def bohr(angstrom: float) -> float:
    return angstrom / BOHR_IN_ANGSTROM


def rotate(point: list[float], angles: tuple[float, float, float]) -> list[float]:
    """Rotations about x, then y, then z, by `angles` in radians."""
    x, y, z = point
    a, b, c = angles
    y, z = y * math.cos(a) - z * math.sin(a), y * math.sin(a) + z * math.cos(a)
    x, z = x * math.cos(b) + z * math.sin(b), -x * math.sin(b) + z * math.cos(b)
    x, y = x * math.cos(c) - y * math.sin(c), x * math.sin(c) + y * math.cos(c)
    return [x, y, z]


def _atom(z: int, xyz: list[float]) -> dict:
    return {"z": z, "xyz_bohr": xyz}


def _water() -> list[dict]:
    r, half = bohr(0.9572), math.radians(104.52) / 2.0
    flat = [[0.0, 0.0, 0.0],
            [r * math.sin(half), 0.0, r * math.cos(half)],
            [-r * math.sin(half), 0.0, r * math.cos(half)]]
    tilted = [rotate(p, (0.5, 0.7, 0.3)) for p in flat]
    return [_atom(z, p) for z, p in zip((8, 1, 1), tilted)]


def _trigonal(center: int, length: float, polar_deg: float) -> list[dict]:
    """A center atom and three hydrogens at azimuth 0, 120, 240 degrees."""
    r, polar = bohr(length), math.radians(polar_deg)
    atoms = [_atom(center, [0.0, 0.0, 0.0])]
    for k in range(3):
        phi = 2.0 * math.pi * k / 3.0
        atoms.append(_atom(1, [r * math.sin(polar) * math.cos(phi),
                               r * math.sin(polar) * math.sin(phi),
                               r * math.cos(polar)]))
    return atoms


def _ammonia() -> list[dict]:
    # HNH = 106.7 degrees fixes the angle of each N-H bond to the threefold axis.
    polar = math.asin(math.sin(math.radians(106.7) / 2.0) / math.sin(math.radians(60.0)))
    return _trigonal(7, 1.012, math.degrees(polar))


def _methane() -> list[dict]:
    d = bohr(1.087) / math.sqrt(3.0)
    corners = [(1, 1, 1), (1, -1, -1), (-1, 1, -1), (-1, -1, 1)]
    return [_atom(6, [0.0, 0.0, 0.0])] + [_atom(1, [d * c for c in corner]) for corner in corners]


def _diatomic(za: int, zb: int, length_bohr: float) -> list[dict]:
    return [_atom(za, [0.0, 0.0, 0.0]), _atom(zb, [0.0, 0.0, length_bohr])]


def _cases() -> list[dict]:
    beh2 = bohr(1.3264)
    geometries = {
        "h2": _diatomic(1, 1, 1.4),
        "he": [_atom(2, [0.0, 0.0, 0.0])],
        "h2o": _water(),
        "hf": _diatomic(9, 1, bohr(0.9168)),
        "lih": _diatomic(3, 1, bohr(1.5949)),
        "beh2": [_atom(4, [0.0, 0.0, 0.0]), _atom(1, [0.0, 0.0, beh2]),
                 _atom(1, [0.0, 0.0, -beh2])],
        "bh3": _trigonal(5, 1.19, 90.0),
        "nh3": _ammonia(),
        "ch4": _methane(),
        "ne": [_atom(10, [0.0, 0.0, 0.0])],
    }
    names = ["h2-sto3g", "h2-631g", "he-sto3g", "he-631g", "h2o-sto3g", "h2o-631g", "hf-sto3g",
             "hf-631g", "lih-sto3g", "beh2-sto3g", "bh3-sto3g", "nh3-sto3g", "ch4-sto3g",
             "ne-sto3g"]
    out = []
    for name in names:
        molecule, basis = name.split("-")
        out.append({"name": name, "basis": {"sto3g": "sto-3g", "631g": "6-31g"}[basis],
                    "charge": 0, "atoms": geometries[molecule]})
    return out


CASES = _cases()

# `case` names the reference run whose density and orbitals are evaluated on the grid.
FIELDS = {
    "field-h2": {"case": "h2-sto3g",
                 "grid": {"origin": [-3.0, -3.0, -3.0],
                          "axes": [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]],
                          "shape": [7, 7, 8]}},
    "field-h2o": {"case": "h2o-sto3g",
                  "grid": {"origin": [-3.0, -3.0, -3.0],
                           "axes": [[1.0, 0.0, 0.0], [0.3, 1.1, 0.0], [0.2, 0.1, 0.9]],
                           "shape": [7, 6, 8]}},
}
