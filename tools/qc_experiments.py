"""The quantum pilots E-Q01, E-Q02 (RHF), E-Q04, E-Q05 and the screening check.

    qc_experiments.py e-q02-cases --out FILE
    qc_experiments.py {e-q01,e-q02,e-q04,e-q05,screen-check} --bin PATH --out DIR

No pilot starts a container: every external number is a committed file under
fixtures/reference/quantum.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import resource
import subprocess
import sys
import time
from pathlib import Path

import rfc8785
import yaml

REPO = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(REPO / "reference" / "pyscf"), str(REPO / "tools" / "experiments" / "mat")]

import cases  # noqa: E402  (geometries of the PySCF cases; standard library only)
from mat_common import read_run  # noqa: E402  (manifest and .bsar reader)

REFERENCE = REPO / "fixtures" / "reference" / "quantum"
BSE_DIR = REPO / "packages" / "domain-core" / "data" / "bse"
BUDGETS = REPO / "tools" / "experiments" / "qc" / "budgets.yaml"

T_PYSCF = 1e-7
T_ERI = 1e-9
T_E_NUC = 1e-10
T_FIELD_MATRIX = 1e-6
T_SAME_SOLUTION = 1e-7
MEMORY_MIB = 2048
SCREENING = 1e-10
BLOCKED_SIZES = (100, 128)


class ReferenceError_(Exception):
    """A committed reference is missing, incomplete or was made from other inputs."""


def rss_bytes(value: int, platform: str) -> int:
    """`ru_maxrss` is bytes on macOS and KiB on Linux."""
    return value if platform == "darwin" else value * 1024


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def atom(z: int, xyz: list[float]) -> dict:
    return {"z": z, "xyz_bohr": xyz}


def geometry(name: str) -> list[dict]:
    return next(c for c in cases.CASES if c["name"] == name)["atoms"]


def case(name: str, basis: str, atoms: list[dict]) -> dict:
    return {"name": name, "basis": basis, "charge": 0, "atoms": atoms}


def hydrogen_line(molecules: int) -> list[dict]:
    """H2 molecules (1.4 bohr) on one line with 4 bohr between neighbouring molecules."""
    return [atom(1, [0.0, 0.0, k * 5.4 + z]) for k in range(molecules) for z in (0.0, 1.4)]


def water_dimer() -> list[dict]:
    water = geometry("h2o-sto3g")
    far = [atom(a["z"], [a["xyz_bohr"][0] + 12.0, *a["xyz_bohr"][1:]]) for a in water]
    return water + far


# ---------------------------------------------------------------- running the engine

def config_document(c: dict, basis: dict, **change) -> dict:
    """A C1 quantum config; `change` overrides provider, screening, damping, diis,
    max_iterations or overlap_threshold."""
    return {
        "schema_version": "1.0", "edition": "quantum", "action": "scf", "units": "atomic",
        "seed": 1,
        "structure": {
            "schema": "structure.quantum/1",
            "atoms": [{"id": i + 1, **a} for i, a in enumerate(c["atoms"])],
            "charge": c["charge"], "multiplicity": 1,
        },
        "basis": basis,
        "method": "rhf",
        "scf": {"guess": "core", "energy_tol_hartree": 1e-10, "density_rms_tol": 1e-8,
                "residual_tol": 1e-8, "max_iterations": change.get("max_iterations", 100),
                "damping": change.get("damping", 0.0), "diis": change.get("diis", True)},
        "integrals": {"provider": change.get("provider", "dense"),
                      "screening_threshold": change.get("screening", 0.0)},
        "algebra": {"backend": "pure",
                    "overlap_eigenvalue_threshold": change.get("overlap_threshold", 1e-8)},
        "execution": {"backend": "scalar", "threads": 1, "memory_budget_mib": MEMORY_MIB},
    }


def basis_of(binary: Path, name: str, atoms: list[dict]) -> dict:
    elements = ",".join(str(z) for z in sorted({a["z"] for a in atoms}))
    done = subprocess.run([str(binary), "basis", "--name", name, "--elements", elements],
                          capture_output=True, text=True, check=True)
    return json.loads(done.stdout)


def write_config(out: Path, name: str, document: dict) -> tuple[Path, str]:
    data = rfc8785.dumps(document)
    path = out / "configs" / f"{name}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return path, sha256(data)


def measure(argv: list[str]) -> dict:
    """Run `argv` as the only child of a helper process, so its peak RSS is its own."""
    done = subprocess.run([sys.executable, str(Path(__file__).resolve()), "measure", "--", *argv],
                          capture_output=True, text=True, check=True)
    return json.loads(done.stdout)


def measure_child(argv: list[str]) -> dict:
    started = time.monotonic()
    done = subprocess.run(argv, capture_output=True, text=True, check=False)
    wall_ms = (time.monotonic() - started) * 1000.0
    peak = resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss
    return {"returncode": done.returncode, "stdout": done.stdout, "stderr": done.stderr,
            "wall_ms": wall_ms, "rss_bytes": rss_bytes(peak, sys.platform)}


def energy(binary: Path, out: Path, name: str, c: dict, **change) -> dict:
    """One `bqchem energy` run. An engine failure is a row with outcome `failed`."""
    config, digest = write_config(out, name, config_document(
        c, basis_of(binary, c["basis"], c["atoms"]), **change))
    target = out / "runs" / name
    started = time.monotonic()
    done = subprocess.run([str(binary), "energy", "--config", str(config), "--out", str(target)],
                          capture_output=True, text=True, check=False)
    row = {"name": name, "config_sha256": digest, "wall_ms": (time.monotonic() - started) * 1000.0,
           "outcome": "failed", "e_total": None, "iterations": None}
    if done.returncode != 0:
        row["stderr"] = done.stderr.strip()
        return row
    run = read_run(target)
    row["outcome"] = run.data["outcome"]
    row["iterations"] = int(run.scalar("iterations"))
    if row["outcome"] == "succeeded":
        row["e_total"] = run.scalar("e_total")
    row["run"] = run
    return row


def diagnostic(run_dir: Path, event: str) -> dict:
    lines = (run_dir / "diagnostics.jsonl").read_text(encoding="utf-8").splitlines()
    return next(r for r in map(json.loads, lines) if r["event"] == event)


def write_outputs(out: Path, rows: list[dict], summary: dict) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    plain = [{k: v for k, v in r.items() if k not in ("run", "stderr")} for r in rows]
    fields = list(dict.fromkeys(k for r in plain for k in r))
    with (out / "raw.csv").open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields, lineterminator="\n")
        writer.writeheader()
        writer.writerows(plain)
    (out / "summary.json").write_text(json.dumps(summary, indent=1) + "\n", encoding="utf-8")
    return summary


# ---------------------------------------------------------------- E-Q01

def largest(got: list[float], want: list[float], scaled: bool) -> float:
    if len(got) != len(want):
        raise ReferenceError_(f"the reference has {len(want)} values, the run {len(got)}")
    return max(abs(g - w) / (max(1.0, abs(w)) if scaled else 1.0) for g, w in zip(got, want))


def e_q01_verdict(rows: list[dict]) -> tuple[str, list[dict]]:
    failed = [r for r in rows
              if r["residual"] is None or not r["residual"] <= r["threshold"]]
    return ("fail" if failed or not rows else "pass"), failed


def reference_case(folder: Path, name: str) -> dict:
    path = folder / "pyscf" / f"{name}.json"
    if not path.is_file():
        raise ReferenceError_(f"missing reference {path.name}")
    return json.loads(path.read_bytes())


def e_q01(binary: Path, out: Path, names: list[str] | None = None,
          references: Path = REFERENCE) -> dict:
    rows = []
    for name in names or [c["name"] for c in cases.CASES]:
        ref = reference_case(references, name)
        c = case(name, ref["basis"], ref["atoms"])
        got = energy(binary, out, name, c)

        def row(quantity: str, residual: float | None, threshold: float) -> None:
            rows.append({"case": name, "quantity": quantity, "residual": residual,
                         "threshold": threshold, "config_sha256": got["config_sha256"]})

        if got["outcome"] != "succeeded":
            row("converged", None, 0.0)
            continue
        run = got["run"]
        row("overlap", largest(run.arrays["overlap"].values, ref["s"], True), T_ERI)
        row("density", largest(run.arrays["density"].values, ref["dm"], False), T_FIELD_MATRIX)
        occupied = int(run.scalar("n_occupied"))
        row("orbital_energies", largest(run.arrays["orbital_energies"].values[:occupied],
                                        ref["mo_energy"][:occupied], False), T_FIELD_MATRIX)
        row("e_nuc", abs(run.scalar("e_nuclear") - ref["e_nuc"]), T_E_NUC)
        row("e_total", abs(got["e_total"] - ref["e_total"]), T_PYSCF)
    status, failed = e_q01_verdict(rows)
    return write_outputs(out, rows, {"pilot": "E-Q01", "status": status, "rows": len(rows),
                                     "failed": failed})


# ---------------------------------------------------------------- E-Q02

def e_q02_distances() -> list[float]:
    """Angstrom: 0.5 to 3.0 step 0.1, plus 0.70 to 0.80 step 0.01."""
    return [r / 100 for r in sorted(set(range(50, 301, 10)) | set(range(70, 81)))]


def e_q02_cases() -> list[dict]:
    out = []
    for basis in ("sto-3g", "6-31g"):
        digest = sha256((BSE_DIR / f"{basis}.json").read_bytes())
        for r in e_q02_distances():
            out.append({"name": f"h2-{basis}-{r:.2f}", "basis": basis, "basis_sha256": digest,
                        "charge": 0, "angstrom": r,
                        "atoms": [atom(1, [0.0, 0.0, 0.0]), atom(1, [0.0, 0.0, cases.bohr(r)])]})
    return out


def cases_bytes(document: list[dict]) -> bytes:
    return (json.dumps(document, indent=1, sort_keys=True) + "\n").encode("utf-8")


def read_curve(built: bytes, cases_path: Path, curve_path: Path) -> dict[str, float]:
    """The reference energies, only if both committed files belong to the cases in `built`."""
    for path in (cases_path, curve_path):
        if not path.is_file():
            raise ReferenceError_(f"missing reference {path.name}")
    committed = cases_path.read_bytes()
    if committed != built or sha256(committed) != sha256(built):
        raise ReferenceError_(f"{cases_path.name} differs from the cases of this tool")
    curve = json.loads(curve_path.read_bytes())
    if curve["input_sha256"] != sha256(built):
        raise ReferenceError_(f"{curve_path.name} was made from another cases file")
    points = {p["name"]: p["e_total"] for p in curve["points"] if p["converged"]}
    missing = [c["name"] for c in json.loads(built) if c["name"] not in points]
    if missing:
        raise ReferenceError_(f"{curve_path.name} has no converged point for {', '.join(missing)}")
    return points


def grid_minimum(distances: list[float], energies: list[float]) -> dict:
    """The lowest grid point; its uncertainty is half the wider step beside it."""
    i = min(range(len(energies)), key=energies.__getitem__)
    steps = [distances[j + 1] - distances[j] for j in (i - 1, i) if 0 <= j < len(distances) - 1]
    return {"r_angstrom": distances[i], "uncertainty_angstrom": max(steps) / 2,
            "e_total": energies[i]}


def e_q02(binary: Path, out: Path, references: Path = REFERENCE,
          document: list[dict] | None = None) -> dict:
    document = e_q02_cases() if document is None else document
    reference = read_curve(cases_bytes(document), references / "e-q02-cases.json",
                           references / "e-q02.json")
    rows = []
    for c in document:
        got = energy(binary, out, c["name"], c)
        delta = None if got["e_total"] is None else abs(got["e_total"] - reference[c["name"]])
        rows.append({"name": c["name"], "basis": c["basis"], "angstrom": c["angstrom"],
                     "e_total": got["e_total"], "reference": reference[c["name"]], "delta": delta,
                     "outcome": got["outcome"], "config_sha256": got["config_sha256"]})
    failed = [r for r in rows if r["delta"] is None or r["delta"] > T_PYSCF]
    minima = {}
    for basis in dict.fromkeys(r["basis"] for r in rows):
        curve = sorted((r["angstrom"], r["e_total"]) for r in rows
                       if r["basis"] == basis and r["e_total"] is not None)
        if curve:
            minima[basis] = grid_minimum([p[0] for p in curve], [p[1] for p in curve])
    return write_outputs(out, rows, {
        "pilot": "E-Q02", "status": "fail" if failed or not rows else "pass",
        "points": len(rows), "failed": failed, "minima": minima,
        "note": "restricted Hartree-Fock only: no correlation claim"})


# ---------------------------------------------------------------- E-Q04

def e_q04_molecules() -> list[dict]:
    def h2(r: float) -> list[dict]:
        return [atom(1, [0.0, 0.0, 0.0]), atom(1, [0.0, 0.0, cases.bohr(r)])]

    return [case("h2-0.74", "sto-3g", h2(0.74)), case("h2-3.00", "sto-3g", h2(3.0)),
            case("h2o", "sto-3g", geometry("h2o-sto3g")),
            case("hf", "sto-3g", geometry("hf-sto3g")),
            case("nh3", "sto-3g", geometry("nh3-sto3g")),
            case("h8", "sto-3g", [atom(1, [0.0, 0.0, 1.4 * i]) for i in range(8)])]


def e_q04_matrix(molecules: list[dict]) -> list[dict]:
    """The full factorial; the guess is always the core guess."""
    return [{"molecule": m, "damping": damping, "diis": diis, "overlap_threshold": threshold,
             "name": f"{m['name']}-d{damping}-diis{int(diis)}-s{threshold:g}"}
            for m in molecules for damping in (0.0, 0.3) for diis in (False, True)
            for threshold in (1e-10, 1e-8)]


def e_q04_verdict(rows: list[dict], expected: list[str]) -> dict:
    present = [r["name"] for r in rows]
    dropped = sorted(set(expected) - set(present))
    distinct = {}
    for molecule in dict.fromkeys(r["molecule"] for r in rows):
        energies = sorted(r["e_total"] for r in rows
                          if r["molecule"] == molecule and r["e_total"] is not None)
        solutions = energies[:1]
        for value in energies[1:]:
            if value - solutions[-1] > T_SAME_SOLUTION:
                solutions.append(value)
        if len(solutions) > 1:
            distinct[molecule] = solutions
    spread = {}
    for molecule in dict.fromkeys(r["molecule"] for r in rows):
        energies = [r["e_total"] for r in rows
                    if r["molecule"] == molecule and r["e_total"] is not None]
        spread[molecule] = max(energies) - min(energies) if energies else None
    return {"status": "fail" if dropped or not rows else "pass", "dropped": dropped,
            "distinct_solutions": distinct, "energy_spread": spread}


def e_q04(binary: Path, out: Path, molecules: list[dict] | None = None) -> dict:
    matrix = e_q04_matrix(molecules or e_q04_molecules())
    rows = []
    for item in matrix:
        got = energy(binary, out, item["name"], item["molecule"], damping=item["damping"],
                     diis=item["diis"], overlap_threshold=item["overlap_threshold"])
        rows.append({"name": item["name"], "molecule": item["molecule"]["name"],
                     "damping": item["damping"], "diis": item["diis"],
                     "overlap_threshold": item["overlap_threshold"], "outcome": got["outcome"],
                     "iterations": got["iterations"], "wall_ms": got["wall_ms"],
                     "e_total": got["e_total"], "config_sha256": got["config_sha256"]})
    verdict = e_q04_verdict(rows, [m["name"] for m in matrix])
    return write_outputs(out, rows, {"pilot": "E-Q04", "runs": len(rows), **verdict})


# ---------------------------------------------------------------- E-Q05

E_Q05_CASES = [case("h8-sto3g", "sto-3g", hydrogen_line(4)),
               case("h8-631g", "6-31g", hydrogen_line(4)),
               case("h16-631g", "6-31g", hydrogen_line(8)),
               case("h32-631g", "6-31g", hydrogen_line(16))]
E_Q05_VARIANTS = [("dense", 0.0), ("packed", 0.0), ("direct", 0.0), ("direct", SCREENING)]


def variant_name(provider: str, screening: float) -> str:
    return f"{provider}-screened" if screening else provider


def t_screen_from(deltas: list[float]) -> float:
    return max(10.0 * max(deltas), 1e-10)


def e_q05(binary: Path, out: Path, sizes: list[dict] | None = None, repeats: int = 10) -> dict:
    rows = []
    for c in sizes or E_Q05_CASES:
        basis = basis_of(binary, c["basis"], c["atoms"])
        configs = {}
        for provider, screening in E_Q05_VARIANTS:
            name = variant_name(provider, screening)
            configs[name] = write_config(out, f"{c['name']}-{name}", config_document(
                c, basis, provider=provider, screening=screening))
        for repeat in range(repeats):
            order = list(configs) if repeat % 2 == 0 else list(reversed(configs))
            for name in order:
                path, digest = configs[name]
                got = measure([str(binary), "benchmark", "--config", str(path), "--repeats", "1"])
                if got["returncode"] != 0:
                    raise RuntimeError(f"benchmark {c['name']} {name}: {got['stderr'].strip()}")
                line = json.loads(got["stdout"].splitlines()[-1])
                estimate = subprocess.run([str(binary), "estimate", "--config", str(path)],
                                          capture_output=True, text=True, check=True)
                provider = line["provider"]
                rows.append({"case": c["name"], "variant": name, "repeat": repeat,
                             "status": "run", **line, "rss_bytes": got["rss_bytes"],
                             "estimate_bytes": json.loads(estimate.stdout)["bytes"][provider],
                             "config_sha256": digest})
    deltas, screened = {}, []
    for c in dict.fromkeys(r["case"] for r in rows):
        energies = {r["variant"]: r["e_total"] for r in rows if r["case"] == c}
        deltas[c] = {v: abs(e - energies["dense"]) for v, e in energies.items()}
        screened.append(abs(energies["direct-screened"] - energies["direct"]))
    blocked = [{"n_ao": n, "status": "BLOCKED", "reason": "64 AO cap"} for n in BLOCKED_SIZES]
    return write_outputs(out, rows + blocked, {
        "pilot": "E-Q05", "status": "pass" if rows else "fail", "cases": list(deltas),
        "abs_delta_e": deltas, "t_screen_from_this_run": t_screen_from(screened),
        "blocked": blocked})


# ---------------------------------------------------------------- screening check

SCREEN_CASES = [case("h2o-631g", "6-31g", geometry("h2o-sto3g")),
                case("nh3-sto3g", "sto-3g", geometry("nh3-sto3g")),
                case("water-dimer-631g", "6-31g", water_dimer())]
DIMER = "water-dimer-631g"


def read_budget(path: Path) -> float:
    value = yaml.safe_load(path.read_text(encoding="utf-8")).get("T_SCREEN")
    if value is None:
        raise ReferenceError_("T_SCREEN is not frozen yet in budgets.yaml")
    return float(value)


def screen_verdict(rows: list[dict], t_screen: float) -> list[str]:
    """Why the check fails; empty when it passes."""
    reasons = [f"{r['name']}: |dE| {r['delta']!r} above T_SCREEN {t_screen!r}"
               for r in rows if not r["delta"] <= t_screen]
    if not any(r["name"] == DIMER and r["skipped"] > 0 for r in rows):
        reasons.append(f"{DIMER} skipped no quartet, so the check proves nothing")
    return reasons


def screen_check(binary: Path, out: Path, budgets: Path = BUDGETS) -> dict:
    t_screen = read_budget(budgets)
    rows = []
    for c in SCREEN_CASES:
        plain = energy(binary, out, f"{c['name']}-direct", c, provider="direct")
        screened = energy(binary, out, f"{c['name']}-screened", c, provider="direct",
                          screening=SCREENING)
        if plain["e_total"] is None or screened["e_total"] is None:
            raise RuntimeError(f"{c['name']} did not converge")
        integrals = diagnostic(out / "runs" / f"{c['name']}-screened", "qc.integrals_done")
        rows.append({"name": c["name"], "delta": abs(screened["e_total"] - plain["e_total"]),
                     "skipped": int(integrals["skipped_quartets"]),
                     "config_sha256": screened["config_sha256"]})
    reasons = screen_verdict(rows, t_screen)
    return write_outputs(out, rows, {"pilot": "screen-check", "T_SCREEN": t_screen,
                                     "status": "fail" if reasons else "pass", "reasons": reasons})


# ---------------------------------------------------------------- command line

PILOTS = {"e-q01": e_q01, "e-q02": e_q02, "e-q04": e_q04, "e-q05": e_q05,
          "screen-check": screen_check}


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if argv[:2] == ["measure", "--"]:
        print(json.dumps(measure_child(argv[2:])))
        return 0
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("e-q02-cases").add_argument("--out", type=Path, required=True)
    for name in PILOTS:
        sub = commands.add_parser(name)
        sub.add_argument("--bin", type=Path, required=True)
        sub.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(argv)
    if args.command == "e-q02-cases":
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_bytes(cases_bytes(e_q02_cases()))
        return 0
    if not args.bin.is_file():
        print(f"qc_experiments: no binary at {args.bin}", file=sys.stderr)
        return 1
    try:
        summary = PILOTS[args.command](args.bin.resolve(), args.out)
    except (ReferenceError_, RuntimeError, subprocess.CalledProcessError) as error:
        write_outputs(args.out, [], {"pilot": args.command, "status": "fail", "error": str(error)})
        print(f"qc_experiments: {error}", file=sys.stderr)
        return 1
    return 0 if summary["status"] == "pass" else 1


if __name__ == "__main__":
    sys.exit(main())
