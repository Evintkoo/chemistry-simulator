"""E-M01: LJ fluid study, and M-G10 against the NIST equation of state."""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import mat_common
import mat_em02 as driver

EOS = mat_common.REPO / "fixtures" / "reference" / "materials" / "nist" / "eos_lfs_2p5.json"
STUDENT_T = mat_common.REPO / "fixtures" / "analytic" / "student_t.json"
BLOCKS = 10


def t975(df: int) -> float:
    return json.loads(STUDENT_T.read_bytes())["t975"][df - 1]


def mg10_interval(d: list[float], t: float) -> tuple[float, float]:
    """mean(d) -+ t * sd(d) / sqrt(n)."""
    mean = math.fsum(d) / len(d)
    half = t * math.sqrt(math.fsum((x - mean) ** 2 for x in d) / (len(d) - 1) / len(d))
    return mean - half, mean + half


def mg10_verdict(d: list[float], margin: float, t: float) -> bool:
    low, high = mg10_interval(d, t)
    return -margin <= low and high <= margin


def stationary_action(diff: float, stderr: float, k: float, doubled: bool) -> str:
    """What to do when the two production halves of the potential differ by `diff`."""
    if diff <= k * stderr:
        return "ok"
    return "unequilibrated" if doubled else "double"


def two_phase(temperature: float, density: float) -> bool:
    """NIST marks these state points unstable: left out of the pressure-density curve."""
    return temperature == 0.7 and density in (0.3, 0.6)


def block_mean(values: list[float]) -> tuple[float, float]:
    """Mean and standard error from BLOCKS equal blocks; a remainder is dropped."""
    size = len(values) // BLOCKS
    means = [math.fsum(values[i * size:(i + 1) * size]) / size for i in range(BLOCKS)]
    mean = math.fsum(means) / BLOCKS
    return mean, math.sqrt(math.fsum((m - mean) ** 2 for m in means) / (BLOCKS - 1) / BLOCKS)


def halves(potential: list[float]) -> tuple[float, float]:
    """Difference of the two half means and its combined standard error."""
    middle = len(potential) // 2
    (a, ea), (b, eb) = block_mean(potential[:middle]), block_mean(potential[middle:])
    return abs(a - b), math.hypot(ea, eb)


def run_mc(bin: Path, plan: dict, temperature: float, density: float, replicas: int, seed: int,
           directory: Path) -> tuple[Path, mat_common.Manifest, str, dict]:
    """One MC run under the stationarity rule; returns directory, manifest, state and structure."""
    name = f"mc_t{temperature}_rho{density}_n{4 * replicas ** 3}_s{seed}"
    structure = driver.build_structure(bin, replicas, density, directory / f"{name}.structure.json")
    n = len(structure["atoms"]["ids"])
    production, doubled = plan["sweeps"], False
    while True:
        out = directory / (f"{name}_double" if doubled else name)
        moves = (plan["warmup_sweeps"] + production) * n
        run = mat_common.run_bmat(bin, driver.config(
            "mc", structure, seed, plan["cutoff"], None, temperature,
            {"kind": "mc_nvt", "temperature": temperature, "moves": moves,
             "initial_step": plan["initial_step"], "tune_moves": True},
            warmup=plan["warmup_sweeps"] * n, thermo_stride=plan["thermo_sweeps"] * n,
            trajectory_stride=plan["frame_sweeps"] * n), out, heavy=True)
        if "stationarity_k" not in plan:
            return out, run, "ok", structure
        action = stationary_action(*halves(driver.column(run, "potential")), plan["stationarity_k"], doubled)
        if action != "double":
            return out, run, action, structure
        production, doubled = 2 * production, True


def mc_record(run: mat_common.Manifest, temperature: float, density: float, seed: int) -> dict:
    n = run.arrays["positions"].shape[1]
    return {
        "temperature": temperature, "density": density, "atoms": n, "seed": seed,
        "pressure": run.scalar("pressure_mean"),
        "energy_per_atom": run.scalar("potential_mean") / n,
        "acceptance": run.scalar("mc_acceptance"),
        **driver.statistics(run, ("pressure_stderr", "potential_stderr", "potential_tau_int",
                                  "pressure_tau_int")),
    }


def nist_point(temperature: float, density: float) -> dict:
    for entry in json.loads(EOS.read_bytes())["rows"]:
        if float(entry["temperature"]) == temperature and float(entry["density"]) == density:
            return entry
    raise ValueError(f"no NIST row at T {temperature}, rho {density}")


def run_mg10(bin: Path, plan: dict, committed: bool, directory: Path) -> tuple[list[dict], dict]:
    t = t975(len(plan["seeds"]) - 1)
    rows, report = [], []
    for temperature, density in plan["states"]:
        records = []
        for seed in plan["seeds"]:
            _, run, _, _ = run_mc(bin, plan, temperature, density, plan["replicas"], seed, directory)
            records.append(mc_record(run, temperature, density, seed))
        nist = nist_point(temperature, density)
        for quantity, key, margin in (("pressure", "pressure", plan["margin_pressure"]),
                                      ("energy_per_atom", "energy", plan["margin_energy"])):
            d = [r[quantity] - float(nist[key]) for r in records]
            low, high = mg10_interval(d, t)
            case = f"nist_eos/T{temperature}/rho{density}/{quantity}"
            rows.append(driver.row("M-G10", mg10_verdict(d, margin, t), committed, [case],
                                   max(abs(low), abs(high)), margin, bin))
            report.append({"case": case, "d": d, "interval": [low, high], "nist": nist[key]})
        report.append({"seeds": records})
    return rows, {"mg10": report}


def run_nve(bin: Path, plan: dict, mc: mat_common.Manifest, structure: dict, temperature: float,
            seed: int, out: Path) -> dict:
    """NVE from the last MC positions: D from MSD and the temperature that was realised."""
    n = mc.arrays["positions"].shape[1]
    flat = mc.arrays["positions"].rows()[-1]
    atoms = {**structure["atoms"], "positions": [flat[3 * i:3 * i + 3] for i in range(n)],
             "images": [[0, 0, 0] for _ in range(n)]}
    md = plan["md"]
    run_dir = out.parent / f"{out.name}_nve"
    run = mat_common.run_bmat(bin, driver.config(
        "md", {**structure, "atoms": atoms}, seed, plan["cutoff"], md["skin"], temperature,
        {"kind": "nve", "dt": md["dt"], "steps": md["warmup_steps"] + md["steps"]},
        warmup=md["warmup_steps"], thermo_stride=md["thermo_stride"],
        trajectory_stride=md["trajectory_stride"]), run_dir, heavy=True)
    msd = driver.analyze(bin, run_dir, "msd")
    return {
        "temperature_realised": run.scalar("temperature_mean"),
        "msd": msd.arrays["msd"].rows(),
        "limitations": msd.data["limitations"],
        **driver.statistics(msd, ("diffusion", "diffusion_stderr", "diffusion_ci_low", "diffusion_ci_high")),
    }


def run_fluid(bin: Path, plan: dict, committed: bool, directory: Path) -> tuple[list[dict], dict]:
    rows, report = [], []
    for temperature in plan["temperatures"]:
        for density in plan["densities"]:
            for replicas in plan["replicas"]:
                records = []
                for seed in plan["seeds"]:
                    out, run, state, structure = run_mc(bin, plan, temperature, density, replicas, seed,
                                                        directory)
                    records.append({
                        **mc_record(run, temperature, density, seed),
                        "state": state,
                        "doubled": out.name.endswith("_double"),
                        "two_phase": two_phase(temperature, density),
                        "rdf": driver.analyze(bin, out, "rdf").arrays["rdf"].rows(),
                        "nve": run_nve(bin, plan, run, structure, temperature, seed, out),
                    })
                flagged = sum(r["state"] == "unequilibrated" for r in records)
                case = f"fluid/T{temperature}/rho{density}/n{4 * replicas ** 3}"
                # Every run finished; unequilibrated seeds are reported, not hidden.
                rows.append(driver.row("E-M01", True, committed, [case], flagged, None, bin))
                report.extend(records)
    return rows, {"runs": report}


def main(argv: list[str] | None = None) -> int:
    args = driver.parser(__doc__).parse_args(argv)
    directory = args.out / "E-M01"
    # Without --plan: the preregistered M-G10 first, and a failure stops before E-M01 (H10).
    defaults = [driver.PLAN_DIR / "mg10.plan.json", driver.PLAN_DIR / "em01.plan.json"]
    rows, report = [], {}
    for committed_path in defaults if args.plan is None else [None]:
        if committed_path is None:
            study = json.loads(args.plan.read_bytes())["study"]
            committed_path = driver.PLAN_DIR / f"{study}.plan.json"
        plan, committed = driver.load_plan(args.plan or committed_path, committed_path)
        study_run = run_mg10 if plan["study"] == "mg10" else run_fluid
        new_rows, new_report = study_run(args.bin, plan, committed, directory / "runs" / plan["study"])
        rows += new_rows
        report |= new_report
        if driver.finish(directory, rows, report) != 0:
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
