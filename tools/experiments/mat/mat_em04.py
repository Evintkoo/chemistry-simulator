"""E-M04: force-time scaling of the neighbor list, direct against Verlet (H11).

The default run needs only `--bin`. `--lammps-timing` is a developer-host step in the
reference container and writes no evidence row. Run this script under
`tools/heavy.py --exclusive`.
"""
from __future__ import annotations

import json
import math
import os
import random
import statistics
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import mat_common
import mat_em02 as driver

sys.path.insert(0, str(mat_common.REPO / "tools"))

import mat_harness  # noqa: E402


def exclusion(atoms: int, density: float, cutoff: float, skin: float) -> str | None:
    """Why a size cannot run, or None."""
    half = (atoms / density) ** (1.0 / 3.0) / 2.0
    if cutoff + skin > half:
        return f"cutoff + skin {cutoff + skin} exceeds half the box {half:.3f}"
    return None


def replicas_of(atoms: int) -> int:
    k = round((atoms / 4) ** (1.0 / 3.0))
    if 4 * k**3 != atoms:
        raise ValueError(f"{atoms} is not an fcc atom count")
    return k


def rss_bytes(ru_maxrss: int, platform: str) -> int:
    """`ru_maxrss` is bytes on macOS and KiB on Linux."""
    return ru_maxrss if platform == "darwin" else ru_maxrss * 1024


def loglog_slope(atoms: list[int], seconds: list[float]) -> float:
    return driver.slope([math.log(n) for n in atoms], [math.log(t) for t in seconds])


def slope_verdict(value: float, low: float = 0.9, high: float = 1.2) -> bool:
    return low <= value <= high


def quartiles(values: list[float]) -> dict:
    q1, median, q3 = statistics.quantiles(values, n=4, method="inclusive")
    return {"median": median, "iqr": q3 - q1}


def speedup_ci(direct: list[float], verlet: list[float], resamples: int, seed: int) -> tuple[float, float]:
    """Percentile bootstrap of median(direct) / median(verlet)."""
    rng = random.Random(seed)
    ratios = sorted(statistics.median(rng.choices(direct, k=len(direct)))
                    / statistics.median(rng.choices(verlet, k=len(verlet))) for _ in range(resamples))
    return ratios[int(0.025 * resamples)], ratios[math.ceil(0.975 * resamples) - 1]


def measured(argv: list[str]) -> tuple[str, int]:
    """stdout and peak resident bytes of one process."""
    with tempfile.TemporaryFile("w+") as out, tempfile.TemporaryFile("w+") as err:
        process = subprocess.Popen(argv, stdout=out, stderr=err)
        _, status, usage = os.wait4(process.pid, 0)
        process.returncode = os.waitstatus_to_exitcode(status)
        out.seek(0)
        err.seek(0)
        if process.returncode != 0:
            raise RuntimeError(f"benchmark exited {process.returncode}: {out.read().strip()} {err.read().strip()}")
        return out.read(), rss_bytes(usage.ru_maxrss, sys.platform)


def benchmark(bin: Path, plan: dict, atoms: int) -> dict:
    """`bmat benchmark` prints one JSON object per line and mode."""
    stdout, peak = measured([str(bin), "benchmark", "--suite", "neighbor-scaling", "--atoms", str(atoms),
                             "--repeats", str(plan["repeats"])])
    modes = {r["mode"]: r for r in (json.loads(line) for line in stdout.splitlines() if line.strip())}
    needed = {"verlet", "direct"} if atoms <= plan["direct_max"] else {"verlet"}
    if not needed <= set(modes):
        raise RuntimeError(f"benchmark of {atoms} atoms lacks a mode: {sorted(modes)}")
    record = {"atoms": atoms, "peak_rss_bytes": peak, "modes": modes,
              "force": {m: quartiles(r["samples_ns"]["force"]) for m, r in modes.items()}}
    if "direct" in modes:
        direct, verlet = modes["direct"], modes["verlet"]
        record["energy_difference"] = abs(verlet["energy"] - direct["energy"]) / abs(direct["energy"])
        record["speedup"] = record["force"]["direct"]["median"] / record["force"]["verlet"]["median"]
        record["speedup_ci"] = speedup_ci(direct["samples_ns"]["force"], verlet["samples_ns"]["force"],
                                          plan["bootstrap_resamples"], plan["seed"])
    return record


def h11(plan: dict, records: list[dict]) -> tuple[bool, float | None]:
    """Pass when the Verlet force time scales as stated and both paths give the same energy."""
    fitted = [r for r in records if r["atoms"] >= plan["fit_min_atoms"]]
    agree = all(r["energy_difference"] <= plan["neighbor_tol"] for r in records if "energy_difference" in r)
    if len(fitted) < 2:
        return False, None
    value = loglog_slope([r["atoms"] for r in fitted], [r["force"]["verlet"]["median"] for r in fitted])
    return agree and slope_verdict(value, *plan["slope"]), value


def lammps_timing(bin: Path, plan: dict, sizes: list[int], directory: Path) -> None:
    snapshots = directory / "snapshots"
    subprocess.run(mat_harness.build_argv(), check=True, stdout=sys.stderr)
    results = []
    for atoms in sizes:
        structure = driver.build_structure(bin, replicas_of(atoms), plan["density"],
                                           snapshots / f"n{atoms}.structure.json")
        (snapshots / f"n{atoms}.json").write_text(json.dumps(
            {"cell": structure["cell"], "positions": structure["atoms"]["positions"],
             "cutoff": plan["cutoff"], "cutoff_mode": "force_shift", "sigma": 1.0, "epsilon": 1.0}))
        argv = mat_harness.run_argv(["python", "/repo/reference/lammps/time_snapshots.py", f"/snap/n{atoms}.json"],
                                    [f"{snapshots.resolve()}:/snap:ro"])
        started = time.monotonic()
        done = subprocess.run(argv, capture_output=True, text=True, check=True)
        [timers] = json.loads(done.stdout)
        results.append({**timers, "process_wall_s": time.monotonic() - started})
    (directory / "lammps_timing.json").write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    parser = driver.parser(__doc__)
    parser.add_argument("--lammps-timing", action="store_true")
    args = parser.parse_args(argv)
    plan, committed = driver.load_plan(args.plan, driver.PLAN_DIR / "em04.plan.json")
    directory = args.out / "E-M04"
    records, excluded = [], []
    for atoms in plan["atoms"]:
        reason = exclusion(atoms, plan["density"], plan["cutoff"], plan["skin"])
        if reason:
            excluded.append({"atoms": atoms, "reason": reason})
        else:
            records.append(benchmark(args.bin, plan, atoms))
    ok, value = h11(plan, records)
    rows = [driver.row("E-M04", ok, committed, [f"neighbor-scaling/n{r['atoms']}" for r in records],
                       value, plan["slope"], args.bin)]
    code = driver.finish(directory, rows, {"sizes": records, "excluded": excluded})
    if args.lammps_timing:
        lammps_timing(args.bin, plan, [r["atoms"] for r in records], directory)
    return code


if __name__ == "__main__":
    sys.exit(main())
