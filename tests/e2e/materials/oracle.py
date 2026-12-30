"""Independent Lennard-Jones oracle for the materials proofs: the written formulas, nothing of the product.

    oracle.py <function> <json>...     or the same list as a JSON array of strings on stdin
"""
from __future__ import annotations

import json
import math
import sys


def _image(d: float, edge: float) -> float:
    return d - edge * round(d / edge)


def _distance(a, b, cell) -> float:
    return math.sqrt(sum(_image(y - x, edge) ** 2 for x, y, edge in zip(a, b, cell)))


def _points(positions):
    """Triples from a flat list or a list of triples."""
    if positions and not isinstance(positions[0], list):
        return [positions[i : i + 3] for i in range(0, len(positions), 3)]
    return positions


def lj_total(positions, cell, rc: float, mode: str) -> float:
    """Total potential energy in reduced units (sigma = epsilon = 1), direct double loop (MAT 3.2)."""
    def u(r: float) -> float:
        return 4.0 * (r**-12 - r**-6)

    def du(r: float) -> float:
        return 4.0 * (-12.0 * r**-13 + 6.0 * r**-7)

    if mode not in ("truncate", "energy_shift", "force_shift"):
        raise ValueError(f"unknown cutoff mode {mode}")
    points = _points(positions)
    total = []
    for i, a in enumerate(points):
        for b in points[i + 1 :]:
            r = _distance(a, b, cell)
            if r > rc:
                continue
            energy = u(r)
            if mode != "truncate":
                energy -= u(rc)
            if mode == "force_shift":
                energy -= (r - rc) * du(rc)
            total.append(energy)
    return math.fsum(total)


def rdf(frames, cell, bins: int, r_max: float) -> list[float]:
    """g[k] = 2 h V / (F N (N-1) (4 pi/3) ((k+1)^3 - k^3) dr^3), h the unordered pair count of bin k."""
    dr = r_max / bins
    counts = [0] * bins
    atoms = 0
    for frame in frames:
        points = _points(frame)
        atoms = len(points)
        for i, a in enumerate(points):
            for b in points[i + 1 :]:
                k = int(_distance(a, b, cell) / dr)
                if k < bins:
                    counts[k] += 1
    volume = cell[0] * cell[1] * cell[2]
    shell = 4.0 * math.pi / 3.0 * dr**3
    return [
        2.0 * h * volume / (len(frames) * atoms * (atoms - 1) * shell * ((k + 1) ** 3 - k**3))
        for k, h in enumerate(counts)
    ]


def periodic_distance(a, b, cell) -> float:
    """The shortest distance over the 27 neighbouring images."""
    return min(
        math.sqrt(sum((b[n] - a[n] + shift[n] * cell[n]) ** 2 for n in range(3)))
        for shift in ((i, j, k) for i in (-1, 0, 1) for j in (-1, 0, 1) for k in (-1, 0, 1))
    )


FUNCTIONS = {"lj_total": lj_total, "rdf": rdf, "periodic_distance": periodic_distance}


def main(argv: list[str]) -> int:
    args = argv or json.load(sys.stdin)
    if not args or args[0] not in FUNCTIONS:
        print(__doc__, file=sys.stderr)
        return 2
    json.dump(FUNCTIONS[args[0]](*(json.loads(a) for a in args[1:])), sys.stdout)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
