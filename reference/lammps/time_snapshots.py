"""LAMMPS timing of one snapshot: the in-container half of `mat_em04.py --lammps-timing`.

Snapshot JSON: {"cell", "positions", "cutoff", "cutoff_mode", "sigma", "epsilon"}. The atoms do
not move, and `run N pre no post no` recomputes the forces N times.
"""
from __future__ import annotations

import argparse
import json
import sys
import tempfile
from pathlib import Path

import gen_fixtures


def parse_timing(log: str) -> dict:
    """"Loop time of T on ..." and the Pair row of the timing breakdown, of the last run."""
    loop = pair = None
    for line in log.splitlines():
        if line.startswith("Loop time of "):
            loop = float(line.split()[3])
        elif line.startswith("Pair ") and "|" in line:
            # "Pair    | min  | avg  | max  |%varavg| %total"; one process, so avg is the time.
            pair = float(line.split("|")[2])
    if loop is None or pair is None:
        raise ValueError("no timing breakdown in the LAMMPS log")
    return {"loop_s": loop, "pair_s": pair}


def time_snapshot(snapshot: dict, steps: int) -> dict:
    from lammps import lammps

    case = dict(snapshot)
    n = len(case["positions"])
    with tempfile.TemporaryDirectory() as tmp:
        log = Path(tmp) / "log.lammps"
        lmp = lammps(cmdargs=["-log", str(log), "-screen", "none", "-nocite"])
        try:
            if case["cutoff_mode"] in gen_fixtures.NEEDED:
                gen_fixtures.require_package(lmp.installed_packages)
            lmp.commands_list(gen_fixtures.commands(case))
            flat = [x for row in case["positions"] for x in row]
            lmp.create_atoms(n, list(range(1, n + 1)), [1] * n, flat)
            lmp.commands_list(gen_fixtures.settings(case))
            lmp.command("run 0")
            lmp.command(f"run {steps} post yes")
        finally:
            lmp.close()
        timing = parse_timing(log.read_text(encoding="utf-8"))
    return {"atoms": n, "steps": steps, **timing}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshots", nargs="+", type=Path)
    parser.add_argument("--steps", type=int, default=100)
    args = parser.parse_args(argv)
    results = [time_snapshot(json.loads(p.read_text(encoding="utf-8")), args.steps) for p in args.snapshots]
    print(json.dumps(results))
    return 0


if __name__ == "__main__":
    sys.exit(main())
