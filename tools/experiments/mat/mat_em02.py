"""E-M02: numerical convergence of NVE (time step, size, cutoff, skin).

Also holds what every `mat_em0N.py` driver shares: arguments, plan files, evidence rows,
config documents and the `bmat build` and `bmat analyze` calls.
"""
from __future__ import annotations

import argparse
import json
import math
import subprocess
import sys
from pathlib import Path

import mat_common

PLAN_DIR = Path(__file__).resolve().parent


# --- shared by the drivers ---

def parser(description: str) -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description=description)
    p.add_argument("--bin", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--plan", type=Path)
    return p


def load_plan(path: Path | None, committed: Path) -> tuple[dict, bool]:
    """The plan and whether it is byte for byte the committed one."""
    raw = (path or committed).read_bytes()
    return json.loads(raw), raw == committed.read_bytes()


def row(gate: str, ok: bool, committed: bool, tests: list[str], observed, target, bin: Path) -> dict:
    """An evidence row; a run of any other plan is `not_run`."""
    status = ("pass" if ok else "fail") if committed else "not_run"
    return mat_common.evidence_row(gate, status, tests, observed, target, bin)


def finish(directory: Path, rows: list[dict], report: dict) -> int:
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    (directory / "rows.json").write_text(json.dumps(rows, indent=2) + "\n", encoding="utf-8")
    return 1 if any(r["status"] == "fail" for r in rows) else 0


def heavy(argv: list[str], stdin: str | None = None) -> str:
    """Run one command under the machine-wide lock; returns its stdout."""
    done = subprocess.run([sys.executable, str(mat_common.HEAVY), "--", *argv], input=stdin,
                          capture_output=True, text=True, check=False)
    if done.returncode != 0:
        raise RuntimeError(f"{argv[1]} exited {done.returncode}: {done.stdout.strip()} {done.stderr.strip()}")
    return done.stdout


def build_structure(bin: Path, replicas: int, density: float, out: Path, remove_id: int | None = None) -> dict:
    out.parent.mkdir(parents=True, exist_ok=True)
    argv = [str(bin), "build", "--lattice", "fcc", "--replicas", f"{replicas},{replicas},{replicas}",
            "--density", repr(density), "--mass", "1", "--out", str(out)]
    if remove_id is not None:
        argv += ["--remove-id", str(remove_id)]
    heavy(argv)
    return json.loads(out.read_bytes())


def config(action: str, structure: dict, seed: int, cutoff: float, skin: float | None,
           temperature: float, sampler: dict | None = None, warmup: int = 0, thermo_stride: int = 1,
           trajectory_stride: int = 1) -> dict:
    """A C1 run config; `skin=None` means direct neighbors."""
    document = {
        "schema_version": "1.0",
        "edition": "materials",
        "action": action,
        "units": "lj_reduced",
        "seed": seed,
        "structure": structure,
        "model": {"kind": "lj_12_6", "sigma": 1.0, "epsilon": 1.0, "cutoff": cutoff,
                  "cutoff_mode": "force_shift"},
        "neighbors": {"kind": "direct"} if skin is None else {"kind": "verlet", "skin": skin},
        "initial_temperature": temperature,
        "remove_com": True,
        "sampling": {"warmup_steps": warmup, "thermo_stride": thermo_stride,
                     "trajectory_stride": trajectory_stride},
        "execution": {"backend": "scalar", "threads": 1, "memory_budget_mib": 2048},
    }
    if sampler is not None:
        document["sampler"] = sampler
    return document


def analyze(bin: Path, run_dir: Path, observable: str) -> mat_common.Manifest:
    """`bmat analyze` of a finished `run_bmat` directory."""
    out = run_dir.parent / f"{run_dir.name}.{observable}"
    heavy([str(bin), "analyze", "--run", str(run_dir), "--config",
           str(run_dir.parent / f"{run_dir.name}.config.json"), "--observables", observable,
           "--out", str(out)])
    return mat_common.read_run(out / observable)


def column(run: mat_common.Manifest, name: str) -> list[float]:
    index = run.data["summary"]["thermo_columns"].index(name)
    return [r[index] for r in run.arrays["thermo"].rows()]


def statistics(run: mat_common.Manifest, names: tuple[str, ...]) -> dict:
    """The named summary numbers that exist; a missing error bar is left out."""
    return {n: run.scalar(n) for n in names if n in run.data["summary"]}


# --- E-M02 ---

def grid(plan: dict) -> list[dict]:
    """The full dt x N crossing at the base cutoff and skin, then one-factor sweeps."""
    base = plan["base"]
    cases = [{**base, "dt": dt, "replicas": n} for dt in plan["dt"] for n in plan["replicas"]]
    for factor in ("cutoff", "skin"):
        cases += [{**base, factor: value} for value in plan[factor] if value != base[factor]]
    return cases


def case_name(case: dict) -> str:
    return f"md_n{4 * case['replicas'] ** 3}_dt{case['dt']}_rc{case['cutoff']}_skin{case['skin']}"


def rms_fluctuation(values: list[float]) -> float:
    mean = math.fsum(values) / len(values)
    return math.sqrt(math.fsum((v - mean) ** 2 for v in values) / len(values))


def slope(x: list[float], y: list[float]) -> float:
    mx, my = math.fsum(x) / len(x), math.fsum(y) / len(y)
    return (math.fsum((a - mx) * (b - my) for a, b in zip(x, y, strict=True))
            / math.fsum((a - mx) ** 2 for a in x))


def dt_verdict(rms_coarse: float, rms_fine: float) -> bool:
    """T_DT_RATIO: halving dt cuts the energy error at least threefold."""
    return rms_coarse >= 3.0 * rms_fine


def relative_difference(got: list[float], want: list[float]) -> float:
    if len(got) != len(want):
        return math.inf
    scale = max(abs(v) for v in want)
    return max(abs(a - b) for a, b in zip(got, want, strict=True)) / scale


def skin_verdict(difference: float) -> bool:
    """T_NEIGH: the list radius must not change results."""
    return difference <= 1e-10


def pair_forces(positions: list[list[float]], cell: list[float], rc: float) -> list[list[float]]:
    """Force-shifted LJ forces (sigma = epsilon = 1) on one snapshot, for the cutoff comparison."""
    shift = 24.0 * (2.0 * rc**-13 - rc**-7)  # -u'(rc)
    forces = [[0.0, 0.0, 0.0] for _ in positions]
    for i, a in enumerate(positions):
        for j in range(i + 1, len(positions)):
            d = [x - y - length * round((x - y) / length) for x, y, length in zip(a, positions[j], cell)]
            r = math.hypot(*d)
            if r >= rc:
                continue
            f_over_r = (24.0 * (2.0 * r**-13 - r**-7) - shift) / r
            for k in range(3):
                forces[i][k] += f_over_r * d[k]
                forces[j][k] -= f_over_r * d[k]
    return forces


def run_case(bin: Path, plan: dict, case: dict, directory: Path) -> tuple[dict, mat_common.Manifest]:
    name = case_name(case)
    structure = build_structure(bin, case["replicas"], plan["density"],
                                directory / f"structure{case['replicas']}.json")
    steps = round(plan["time"] / case["dt"])
    run = mat_common.run_bmat(bin, config(
        "md", structure, plan["seed"], case["cutoff"], case["skin"], plan["temperature"],
        {"kind": "nve", "dt": case["dt"], "steps": steps},
        thermo_stride=round(plan["thermo_time"] / case["dt"]),
        trajectory_stride=round(plan["frame_time"] / case["dt"])), directory / name, heavy=True)
    record = {
        "case": name,
        **case,
        "energy_envelope": run.scalar("nve_max_energy_dev_over_max_e0_k0"),
        "energy_rms": rms_fluctuation(column(run, "total")),
        "drift_slope": slope(column(run, "time"), column(run, "total")),
        **statistics(run, ("potential_mean", "potential_stderr", "temperature_mean",
                           "temperature_stderr", "pressure_mean", "pressure_stderr")),
    }
    return record, run


def cutoff_change(plan: dict, run: mat_common.Manifest) -> dict:
    """Forces of the two cutoffs on the last frame of the base run: a change of model, not an error."""
    n = run.arrays["positions"].shape[1]
    flat = run.arrays["positions"].rows()[-1]
    positions = [flat[3 * i: 3 * i + 3] for i in range(n)]
    cell = [run.scalar(k) for k in ("cell_x", "cell_y", "cell_z")]
    low, high = (pair_forces(positions, cell, rc) for rc in plan["cutoff"])
    flat_low = [c for f in low for c in f]
    return {"label": "model change", "cutoffs": plan["cutoff"],
            "max_force_difference_relative": relative_difference([c for f in high for c in f], flat_low)}


def main(argv: list[str] | None = None) -> int:
    args = parser(__doc__).parse_args(argv)
    plan, committed = load_plan(args.plan, PLAN_DIR / "em02.plan.json")
    directory = args.out / "E-M02"
    runs, records = {}, []
    for case in grid(plan):
        record, run = run_case(args.bin, plan, case, directory / "runs")
        records.append(record)
        runs[record["case"]] = run

    base = plan["base"]
    rows = []
    dts = sorted(plan["dt"], reverse=True)
    for replicas in plan["replicas"]:
        names = [case_name({**base, "dt": dt, "replicas": replicas}) for dt in dts]
        rms = [rms_fluctuation(column(runs[n], "total")) for n in names]
        pairs = list(zip(rms, rms[1:]))
        rows.append(row("E-M02", all(dt_verdict(a, b) for a, b in pairs), committed, names,
                        min(a / b for a, b in pairs), 3.0, args.bin))

    reference = runs[case_name(base)]
    names = [case_name({**base, "skin": skin}) for skin in plan["skin"]]
    difference = max(relative_difference(column(runs[n], c), column(reference, c))
                     for n in names for c in ("potential", "kinetic", "total"))
    rows.append(row("E-M02", skin_verdict(difference), committed, names, difference, 1e-10, args.bin))
    return finish(directory, rows, {"cases": records, "cutoff": cutoff_change(plan, reference)})


if __name__ == "__main__":
    sys.exit(main())
