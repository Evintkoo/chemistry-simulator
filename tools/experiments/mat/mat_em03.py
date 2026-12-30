"""E-M03: vacancy formation energy and elastic curvature of the LJ fcc crystal."""
from __future__ import annotations

import hashlib
import json
import math
import shutil
import sys
from collections.abc import Callable
from pathlib import Path

import mat_common
import mat_em02 as driver

VACANCY_ID = 1
GOLDEN = (math.sqrt(5.0) - 1.0) / 2.0


def golden_section(f: Callable[[float], float], low: float, high: float, tol: float) -> float:
    """The minimiser of a unimodal function on [low, high], to within `tol`."""
    a, b = high - GOLDEN * (high - low), low + GOLDEN * (high - low)
    fa, fb = f(a), f(b)
    while high - low > tol:
        if fa < fb:
            high, b, fb = b, a, fa
            a = high - GOLDEN * (high - low)
            fa = f(a)
        else:
            low, a, fa = a, b, fb
            b = low + GOLDEN * (high - low)
            fb = f(b)
    return (low + high) / 2.0


def strained(structure: dict, factor: float) -> dict:
    """x of the cell and of every position scaled by `factor`."""
    cell = structure["cell"]
    atoms = structure["atoms"]
    return {
        **structure,
        "cell": [cell[0] * factor, cell[1], cell[2]],
        "atoms": {**atoms, "positions": [[p[0] * factor, p[1], p[2]] for p in atoms["positions"]]},
    }


def curvature(plus: float, minus: float, middle: float, volume: float, strain: float) -> float:
    return (plus + minus - 2.0 * middle) / (volume * strain**2)


def relaxed(run: mat_common.Manifest, structure: dict) -> dict:
    """`structure` with the positions and ids of a relaxation."""
    n = run.arrays["positions"].shape[0]
    atoms = {
        "ids": run.arrays["ids"].values,
        "species_index": [0] * n,
        "positions": run.arrays["positions"].rows(),
        "images": [[0, 0, 0] for _ in range(n)],
    }
    return {**structure, "atoms": atoms}


def displacement_field(pristine: dict, vacancy: dict, removed: int) -> list[list[float]]:
    """[distance from the vacancy, displacement] per remaining atom, minimum image, by distance."""
    cell = pristine["cell"]
    sites = dict(zip(pristine["atoms"]["ids"], pristine["atoms"]["positions"], strict=True))

    def distance(a, b) -> float:
        return math.hypot(*(x - y - length * round((x - y) / length) for x, y, length in zip(a, b, cell)))

    return sorted([distance(sites[i], sites[removed]), distance(position, sites[i])]
                  for i, position in zip(vacancy["atoms"]["ids"], vacancy["atoms"]["positions"], strict=True))


def relax(bin: Path, plan: dict, structure: dict, out: Path) -> mat_common.Manifest:
    sampler = {"kind": "relax", "force_tol": plan["force_tol"], "energy_tol": plan["energy_tol"],
               "max_steps": plan["max_steps"]}
    return mat_common.run_bmat(bin, driver.config(
        "relax", structure, plan["seed"], plan["cutoff"], plan["skin"], 1.0, sampler), out, heavy=True)


def formation(bin: Path, plan: dict, pristine: dict, runs: dict[str, Path], work: Path) -> mat_common.Manifest:
    """`vacancy_formation` through the worker: the CLI `analyze` covers only rdf and msd."""
    inputs, out = work / "in", work / "out"
    out.mkdir(parents=True)
    listed = []
    for name, run_dir in runs.items():
        shutil.copytree(run_dir, inputs / "inputs" / name)
        digest = hashlib.sha256((run_dir / "manifest.json").read_bytes()).hexdigest()
        listed.append({"name": name, "sha256": digest})
    config = driver.config("analyze", pristine, plan["seed"], plan["cutoff"], plan["skin"], 1.0)
    config |= {"definition": {"kind": "vacancy_formation"}, "inputs": listed}
    raw = mat_common.canonical_bytes(config)
    (inputs / "config.json").write_bytes(raw)
    request = {
        "protocol": "1.0", "type": "request", "request_id": "r1", "action": "run", "job_id": "em03",
        "attempt_id": "a1", "config_ref": "config.json", "config_sha256": hashlib.sha256(raw).hexdigest(),
        "inputs": [{**entry, "ref": f"inputs/{entry['name']}/manifest.json"} for entry in listed],
        "memory_budget_mib": 2048,
    }
    stdout = driver.heavy([str(bin), "worker", "--in", str(inputs), "--out", str(out)],
                          stdin=json.dumps(request) + "\n")
    terminal = json.loads(stdout.splitlines()[-1])
    if terminal["outcome"] != "succeeded":
        raise RuntimeError(f"vacancy_formation ended {terminal['outcome']}: {terminal['error']}")
    return mat_common.read_run(out)


def equilibrium_density(bin: Path, plan: dict, work: Path) -> float:
    """The density of minimum energy per atom of the relaxed perfect crystal."""
    tried = []

    def energy_per_atom(density: float) -> float:
        name = work / f"rho{len(tried)}"
        structure = driver.build_structure(bin, plan["density_replicas"], density,
                                           work / f"rho{len(tried)}.structure.json")
        tried.append(density)
        return relax(bin, plan, structure, name).scalar("energy_potential_final") / len(structure["atoms"]["ids"])

    return golden_section(energy_per_atom, *plan["density_bracket"], plan["density_tol"])


def study_size(bin: Path, plan: dict, density: float, replicas: int, work: Path) -> dict:
    pristine = driver.build_structure(bin, replicas, density, work / "pristine.structure.json")
    vacancy = driver.build_structure(bin, replicas, density, work / "vacancy.structure.json", VACANCY_ID)
    runs = {name: relax(bin, plan, s, work / name) for name, s in (("pristine", pristine), ("vacancy", vacancy))}
    analysis = formation(bin, plan, pristine, {n: work / n for n in runs}, work / "formation")
    final = relaxed(runs["vacancy"], vacancy)
    strain = plan["strain"]
    energies, outcomes = {}, [r.data["outcome"] for r in runs.values()]
    for name, factor in (("plus", 1.0 + strain), ("minus", 1.0 - strain)):
        run = relax(bin, plan, strained(final, factor), work / name)
        outcomes.append(run.data["outcome"])
        energies[name] = run.scalar("energy_potential_final")
    volume = math.prod(vacancy["cell"])
    return {
        "atoms": len(pristine["atoms"]["ids"]),
        "converged": all(o == "succeeded" for o in outcomes),
        "formation_energy": analysis.scalar("vacancy_formation_energy"),
        "virial_pristine": analysis.scalar("virial_pristine"),
        "volume": analysis.scalar("volume"),
        "curvature": curvature(energies["plus"], energies["minus"],
                               runs["vacancy"].scalar("energy_potential_final"), volume, strain),
        "displacement": displacement_field(pristine, final, VACANCY_ID),
    }


def verdicts(sizes: list[dict]) -> list[tuple[str, bool, float, float | None]]:
    """(case, pass, observed, target) over the sizes in ascending order."""
    second, largest = sizes[-2], sizes[-1]
    change = abs(largest["formation_energy"] - second["formation_energy"])
    spread = abs(largest["curvature"] - second["curvature"]) / abs(largest["curvature"])
    positive = largest["curvature"] > 0.0 and second["curvature"] > 0.0
    unconverged = sum(not s["converged"] for s in sizes)
    return [
        ("vacancy/converged", unconverged == 0, unconverged, 0),
        ("vacancy/formation_energy_change", change < 0.02, change, 0.02),
        ("vacancy/curvature_spread", positive and spread <= 0.05, spread, 0.05),
    ]


def main(argv: list[str] | None = None) -> int:
    args = driver.parser(__doc__).parse_args(argv)
    plan, committed = driver.load_plan(args.plan, driver.PLAN_DIR / "em03.plan.json")
    directory = args.out / "E-M03"
    density = equilibrium_density(args.bin, plan, directory / "runs" / "density")
    sizes = [study_size(args.bin, plan, density, k, directory / "runs" / f"r{k}") for k in plan["replicas"]]
    rows = [driver.row("E-M03", ok, committed, [case], observed, target, args.bin)
            for case, ok, observed, target in verdicts(sizes)]
    return driver.finish(directory, rows, {"note": "generic reduced LJ model, no real metal",
                                           "density": density, "sizes": sizes})


if __name__ == "__main__":
    sys.exit(main())
