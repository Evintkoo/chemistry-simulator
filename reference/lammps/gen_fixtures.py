"""Write the LAMMPS reference fixtures. Runs inside the harness container (developers only).

`energy_total` is the potential energy of the given positions; `final_energy_total` of a short
run is kinetic plus potential. Numbers are written so that they read back to the same double.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import sys
from importlib.metadata import version
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parents[2]
FIXTURES = REPO / "fixtures" / "reference" / "materials"
WHEEL = "lammps==2025.7.22.4.0"
MODES = ("truncate", "energy_shift", "force_shift")
STYLES = {
    "truncate": ("lj/cut", "shift no tail no"),
    "energy_shift": ("lj/cut", "shift yes tail no"),
    # E = phi(r) - phi(rc) - (r - rc) phi'(rc); the style takes no shift or tail option.
    "force_shift": ("lj/smooth/linear", None),
}
NEEDED = {"force_shift": "EXTRA-PAIR"}
SEED = 20261230
SKIN = 0.3
NVE_DT = 0.002
NVE_STEPS = 100


def require_package(installed: list[str], package: str = "EXTRA-PAIR") -> None:
    if package not in installed:
        raise RuntimeError(f"this LAMMPS build lacks the {package} package")


def _wrap(positions: np.ndarray, cell: np.ndarray) -> np.ndarray:
    return positions - cell * np.floor(positions / cell)


def jittered_fcc(replicas: int, density: float, seed: int = SEED) -> tuple[list[float], list[list[float]]]:
    edge = (4.0 / density) ** (1.0 / 3.0)
    basis = ((0.0, 0.0, 0.0), (0.0, 0.5, 0.5), (0.5, 0.0, 0.5), (0.5, 0.5, 0.0))
    lattice = np.array([[(i + b[0]) * edge, (j + b[1]) * edge, (k + b[2]) * edge]
                        for i in range(replicas) for j in range(replicas) for k in range(replicas)
                        for b in basis])
    cell = np.full(3, replicas * edge)
    jitter = np.random.default_rng(seed).uniform(-0.05, 0.05, lattice.shape) * edge
    return cell.tolist(), _wrap(lattice + jitter, cell).tolist()


def velocities(n: int, temperature: float, seed: int = SEED) -> list[list[float]]:
    """Zero total momentum, kinetic temperature exactly `temperature` with 3n - 3 degrees."""
    v = np.random.default_rng(seed + 1).standard_normal((n, 3))
    v -= v.mean(axis=0)
    v *= math.sqrt(temperature * (3 * n - 3) / float((v * v).sum()))
    return v.tolist()


def cases(nist: Path = FIXTURES / "nist") -> list[dict]:
    out = []

    def add(name, cell, positions, mode, cutoff, **run):
        out.append({"name": f"{name}_{mode}_rc{cutoff}", "cell": cell, "positions": positions,
                    "cutoff_mode": mode, "cutoff": cutoff, "sigma": 1.0, "epsilon": 1.0, **run})

    for index in range(1, 5):
        config = json.loads((nist / "configs" / f"config{index}.json").read_text(encoding="ascii"))
        for cutoff in (3.0, 2.5):
            for mode in MODES:
                add(f"nist{index}", config["cell"], config["positions"], mode, cutoff)
    cell, positions = jittered_fcc(4, 0.8)
    for mode in MODES:
        add("fcc256", cell, positions, mode, 2.5)
    for r in (0.95, 1.2, 2.4):
        for mode in MODES:
            add(f"pair{r}", [10.0, 10.0, 10.0], [[1.0, 1.0, 1.0], [1.0 + r, 1.0, 1.0]], mode, 2.5)
    add("nve256", cell, positions, "force_shift", 2.5,
        velocities=velocities(len(positions), 1.2), dt=NVE_DT, steps=NVE_STEPS)
    return out


def commands(case: dict) -> list[str]:
    """The LAMMPS input before the atoms are created."""
    lx, ly, lz = case["cell"]
    return [
        "units lj",
        "atom_style atomic",
        "atom_modify map array",
        "boundary p p p",
        f"region box block 0 {lx:.17g} 0 {ly:.17g} 0 {lz:.17g}",
        "create_box 1 box",
    ]


def settings(case: dict) -> list[str]:
    """The LAMMPS input after the atoms are created."""
    style, modify = STYLES[case["cutoff_mode"]]
    lines = [
        "mass 1 1.0",
        f"pair_style {style} {case['cutoff']:.17g}",
        f"pair_coeff 1 1 {case['epsilon']:.17g} {case['sigma']:.17g}",
        *([f"pair_modify {modify}"] if modify else []),
        f"neighbor {SKIN} bin",
        "neigh_modify delay 0 every 1 check yes",
        "compute w all pressure NULL virial",
        "compute pe all pe",
        "compute ke all ke",
        "thermo_style custom step c_pe c_ke c_w",
        "thermo_modify norm no",
    ]
    if "steps" in case:
        lines += [f"timestep {case['dt']:.17g}", "fix move all nve"]
    return lines


def input_sha256(case: dict) -> str:
    payload = {"commands": commands(case) + settings(case), "positions": case["positions"],
               "velocities": case.get("velocities"), "steps": case.get("steps", 0)}
    return hashlib.sha256(json.dumps(payload, separators=(",", ":")).encode("ascii")).hexdigest()


def _by_id(lmp, name: str) -> list[list[float]]:
    ids = lmp.numpy.extract_atom("id")[: lmp.get_natoms()]
    values = lmp.numpy.extract_atom(name)[: lmp.get_natoms()]
    return values[np.argsort(ids)].tolist()


def run_case(case: dict, image_digest: str) -> dict:
    from lammps import LMP_STYLE_GLOBAL, LMP_TYPE_SCALAR, lammps

    lmp = lammps(cmdargs=["-log", "none", "-screen", "none", "-nocite"])
    try:
        if case["cutoff_mode"] in NEEDED:
            require_package(lmp.installed_packages, NEEDED[case["cutoff_mode"]])
        lmp.commands_list(commands(case))
        n = len(case["positions"])
        flat = [x for row in case["positions"] for x in row]
        flat_v = [x for row in case["velocities"] for x in row] if "velocities" in case else None
        lmp.create_atoms(n, list(range(1, n + 1)), [1] * n, flat, v=flat_v)
        lmp.commands_list(settings(case))

        def scalar(compute: str) -> float:
            return float(lmp.extract_compute(compute, LMP_STYLE_GLOBAL, LMP_TYPE_SCALAR))

        lmp.command("run 0")
        volume = math.prod(case["cell"])
        fixture = {
            "schema": "reference/1",
            "engine": {"name": "lammps", "version": str(lmp.version()), "wheel": WHEEL,
                       "image_digest": image_digest},
            "input_sha256": input_sha256(case),
            "convention": {k: case[k] for k in ("cutoff_mode", "cutoff", "sigma", "epsilon")},
            "cell": case["cell"],
            "positions": case["positions"],
            "energy_total": scalar("pe"),
            "forces": _by_id(lmp, "f"),
            "virial": 3.0 * volume * scalar("w"),
        }
        if "steps" in case:
            lmp.command(f"run {case['steps']}")
            fixture |= {"velocities": case["velocities"], "dt": case["dt"], "steps": case["steps"],
                        "final_positions": _by_id(lmp, "x"),
                        "final_energy_total": scalar("pe") + scalar("ke")}
        return fixture
    finally:
        lmp.close()


def generate(out: Path, image_digest: str, nist: Path = FIXTURES / "nist") -> list[str]:
    out.mkdir(parents=True, exist_ok=True)
    names = []
    for case in cases(nist):
        fixture = run_case(case, image_digest)
        (out / f"{case['name']}.json").write_text(json.dumps(fixture, separators=(",", ":")) + "\n",
                                                  encoding="ascii")
        names.append(case["name"])
    return names


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=FIXTURES / "lammps")
    args = parser.parse_args(argv)
    print(f"LAMMPS python package {version('lammps')}", file=sys.stderr)
    names = generate(args.out, os.environ["REFERENCE_IMAGE_DIGEST"])
    print(f"{len(names)} fixtures written to {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
