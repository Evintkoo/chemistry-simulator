"""Do two architectures compute the same science? (plan 09 Task 12, H5)

`record` runs the cases of tests/release/parity with one build; `compare` judges two such records
of different architectures.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "tools" / "experiments" / "mat"))

import mat_common  # noqa: E402

CASES = REPO / "tests" / "release" / "parity"
T_PAR_STATIC = (1e-10, 1e-10)  # (absolute, relative): energy and virial of a fixed configuration
T_PAR_SHORT = (1e-8, 1e-8)  # positions and energy after a short trajectory
T_PAR_SCF = (1e-8, 0.0)  # hartree
T_FIELD = (0.0, 1e-6)  # scaled by the largest value


class Refused(Exception):
    """Records that cannot be compared, so nothing can be said."""


def limit_for(case: str, quantity: str) -> tuple[float, float]:
    """(absolute, relative) limit of one row; a value is within it when either bound holds."""
    if quantity == "accepted":
        return (0.0, 0.0)
    if case.startswith("field-"):
        return T_FIELD
    if case.startswith("scf-"):
        return T_PAR_SCF
    if case.startswith(("lj-nve", "lj-mc")):
        return T_PAR_SHORT
    if case.startswith(("lj-pair", "lj-fcc")):
        return T_PAR_STATIC
    raise KeyError(f"no limit for {case} {quantity}")


def quantities(case: str, run: mat_common.Manifest, config: dict) -> dict[str, list[float]]:
    if case.startswith("field-"):
        return {"density": run.arrays["field"].values}
    if case.startswith("scf-"):
        return {"e_total": [run.scalar("e_total")]}
    columns = run.data["summary"]["thermo_columns"]
    row = dict(zip(columns, run.arrays["thermo"].rows()[-1]))
    if case.startswith("lj-mc"):
        moves = config["sampler"]["moves"]
        return {"energy": [row["potential"]], "accepted": [round(run.scalar("mc_acceptance") * moves)]}
    if case.startswith("lj-nve"):
        cell = config["structure"]["cell"]
        positions = run.arrays["positions"].rows()[-1]
        images = run.arrays["images"].rows()[-1]
        return {"positions": [x + image * cell[i % 3] for i, (x, image) in enumerate(zip(positions, images))]}
    volume = config["structure"]["cell"][0] * config["structure"]["cell"][1] * config["structure"]["cell"][2]
    # p = (2K + W) / 3V
    return {"energy": [row["potential"]], "virial": [3 * volume * row["pressure"] - 2 * row["kinetic"]]}


def load_cases(folder: Path = CASES) -> dict[str, dict]:
    cases = {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in sorted(folder.glob("*.json"))}
    if not cases:
        raise Refused(f"no cases in {folder}")
    # A case that reads another run comes after it.
    return dict(sorted(cases.items(), key=lambda item: ("scf" in item[1], item[0])))


def run_engine(argv: list[str]) -> str:
    done = subprocess.run(argv, capture_output=True, text=True, check=False)
    if done.returncode != 0:
        raise Refused(f"{Path(argv[0]).name} {argv[1]} exited {done.returncode}: {done.stderr.strip()[-2000:]}")
    return done.stdout


def record(bin_dir: Path, out: Path, cases_dir: Path = CASES) -> dict:
    out.mkdir(parents=True, exist_ok=True)
    binaries = {name: bin_dir / name for name in ("bmat", "bqchem")}
    version = json.loads(run_engine([str(binaries["bmat"]), "version"]))
    document: dict = {"arch": mat_common.arch_of(version["target"]), "git": version["git"],
                      "blood_version": None,
                      "binary_sha256": {n: mat_common.worker_digest(p) for n, p in binaries.items()}, "cases": {}}
    for name, case in load_cases(cases_dir).items():
        config_path = out / f"{name}.config.json"
        config_path.write_bytes(mat_common.canonical_bytes(case["config"]))
        run_dir = out / name
        engine = str(binaries[case["engine"]])
        if case["engine"] == "bmat":
            argv = [engine, "run", "--config", str(config_path), "--out", str(run_dir)]
        elif "scf" in case:
            argv = [engine, "field", "--config", str(config_path), "--scf", str(out / case["scf"]),
                    "--out", str(run_dir)]
        else:
            argv = [engine, "energy", "--config", str(config_path), "--out", str(run_dir)]
        run_engine(argv)
        run = mat_common.read_run(run_dir)
        document["blood_version"] = run.data["engine"]["blood_version"]
        document["cases"][name] = quantities(name, run, case["config"])
    (out / "record.json").write_text(json.dumps(document) + "\n", encoding="utf-8")
    return document


def compare(a: dict, b: dict) -> list[dict]:
    if a["arch"] == b["arch"]:
        raise Refused(f"same_arch: both records are {a['arch']}")
    for name, digest in a["binary_sha256"].items():
        if b["binary_sha256"].get(name) == digest:
            raise Refused(f"same_digest: {name} is the same binary in both records")
    if a["git"] != b["git"]:
        raise Refused(f"git_differs: {a['git']} and {b['git']}")
    if not a["cases"]:
        raise Refused("the first record has no case")
    rows = []
    for case in sorted(a["cases"].keys() | b["cases"].keys()):
        left, right = a["cases"].get(case, {}), b["cases"].get(case, {})
        for quantity in sorted(left.keys() | right.keys()) or ["-"]:
            x, y = left.get(quantity), right.get(quantity)
            if not x or not y or len(x) != len(y):
                rows.append({"case": case, "quantity": quantity, "max_abs": None, "max_rel": None,
                             "limit": None, "ok": False})
                continue
            atol, rtol = limit_for(case, quantity)
            max_abs = max(abs(p - q) for p, q in zip(x, y))
            scale = max(map(abs, x))
            max_rel = max_abs / scale if scale else (0.0 if max_abs == 0 else None)
            ok = max_abs <= atol or (max_rel is not None and max_rel <= rtol)
            rows.append({"case": case, "quantity": quantity, "max_abs": max_abs, "max_rel": max_rel,
                         "limit": [atol, rtol], "ok": ok})
    return rows


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    one = commands.add_parser("record")
    one.add_argument("--bin-dir", type=Path, required=True)
    one.add_argument("--out", type=Path, required=True)
    two = commands.add_parser("compare")
    two.add_argument("a", type=Path, help="a record.json")
    two.add_argument("b", type=Path, help="a record.json")
    two.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(argv)
    try:
        if args.command == "record":
            record(args.bin_dir.resolve(), args.out)
            return 0
        rows = compare(json.loads(args.a.read_bytes()), json.loads(args.b.read_bytes()))
    except (Refused, OSError, KeyError, ValueError) as error:
        print(f"release_parity: {error}", file=sys.stderr)
        return 1
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(rows, indent=1) + "\n", encoding="utf-8")
    for row in rows:
        if not row["ok"]:
            print(f"release_parity: {row['case']} {row['quantity']}: {row['max_abs']} over {row['limit']}",
                  file=sys.stderr)
    return 0 if all(row["ok"] for row in rows) else 1


if __name__ == "__main__":
    raise SystemExit(main())
