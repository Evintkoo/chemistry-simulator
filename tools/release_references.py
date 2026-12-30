"""Run the reference suites on the binaries just built; write their rows, or fail the build."""
from __future__ import annotations

import argparse
import hashlib
import json
import subprocess
import sys
import tempfile
from pathlib import Path

T_PYSCF = 1e-7  # Eh, total energy (Q-G07)
TIMEOUT_S = 600


class Refused(Exception):
    pass


def digest_of(path: Path) -> str:
    return "sha256:" + hashlib.sha256(path.read_bytes()).hexdigest()


def citation(citations: dict, key: str) -> str:
    found = citations.get(key)
    if not found:
        raise Refused(f"no citation for {key!r} in release/citations.json")
    return found


def run(argv: list[str]) -> subprocess.CompletedProcess:
    return subprocess.run(argv, capture_output=True, encoding="utf-8", timeout=TIMEOUT_S)


def materials_rows(bmat: Path, fixtures: Path, citations: dict) -> list[dict]:
    digest = digest_of(bmat)
    done = run([str(bmat), "verify", "--suite", "lj-nist", "--fixtures", str(fixtures), "--json",
                "--worker-digest", digest])
    lines = [json.loads(line) for line in done.stdout.splitlines() if line.startswith("{")]
    cases = [row for row in lines if row.get("status") != "not_applicable"]
    bad = [f"{r.get('case')} {r.get('status')}" for r in cases if r.get("status") != "pass"]
    if bad or done.returncode != 0:
        raise Refused(f"bmat verify exited {done.returncode}; not passing: {bad[:20]}")
    rows = []
    for r in cases:
        if r["tolerance"] is None:
            raise Refused(f"{r['case']} has no tolerance")
        rows.append({"gate": r["gate"], "datasetVersion": f"{r['reference_version']}/{r['case']}",
                     "measured": r["measured"], "tolerance": r["tolerance"], "status": "pass",
                     "inputSha256": r["input_sha256"], "engineDigest": digest,
                     "citation": citation(citations, r["reference_version"])})
    return rows


def identity(basis: str, charge: int, atoms: list[dict]) -> tuple:
    return basis, charge, tuple((a["z"], tuple(a["xyz_bohr"])) for a in atoms)


def pyscf_cases(folder: Path) -> dict[tuple, dict]:
    found = {}
    for path in sorted(folder.glob("*.json")):
        if path.name.startswith("field-"):
            continue
        case = json.loads(path.read_bytes())
        found[identity(case["basis"], case["charge"], case["atoms"])] = case
    return found


def quantum_rows(bqchem: Path, root: Path, citations: dict) -> list[dict]:
    digest = digest_of(bqchem)
    references = pyscf_cases(root / "fixtures" / "reference" / "quantum" / "pyscf")
    rows = []
    for config in sorted((root / "fixtures" / "analytic" / "quantum").glob("*sto3g.json")):
        data = config.read_bytes()
        run_config = json.loads(data)
        structure = run_config["structure"]
        case = references.get(identity(run_config["basis"]["name"], structure["charge"],
                                       structure["atoms"]))
        if case is None:
            raise Refused(f"no PySCF fixture has the atoms, charge and basis of {config.name}")
        if case["converged"] is not True:
            raise Refused(f"the PySCF fixture {case['name']} did not converge")
        with tempfile.TemporaryDirectory() as out:
            done = run([str(bqchem), "energy", "--config", str(config), "--out", out])
            if done.returncode != 0:
                raise Refused(f"bqchem energy exited {done.returncode} on {config.name}: "
                              f"{done.stdout[-500:]}")
            manifest = json.loads((Path(out) / "manifest.json").read_bytes())
        if manifest["outcome"] != "succeeded":
            raise Refused(f"{config.name} ended {manifest['outcome']}")
        measured = abs(manifest["summary"]["e_total"]["value"] - case["e_total"])
        if not measured <= T_PYSCF:
            raise Refused(f"{config.name}: energy differs from PySCF by {measured} Eh")
        version = f"pyscf-{case['pyscf_version']}"
        rows.append({"gate": "Q-G07", "datasetVersion": f"{version}/{case['name']}",
                     "measured": measured, "tolerance": T_PYSCF, "status": "pass",
                     "inputSha256": hashlib.sha256(data).hexdigest(), "engineDigest": digest,
                     "citation": citation(citations, version)})
    return rows


def reference_rows(bmat: Path, bqchem: Path, root: Path) -> list[dict]:
    citations = json.loads((root / "release" / "citations.json").read_bytes())
    materials = materials_rows(bmat, root / "fixtures" / "reference" / "materials", citations)
    quantum = quantum_rows(bqchem, root, citations)
    if not materials or not quantum:
        raise Refused(f"{len(materials)} materials rows and {len(quantum)} quantum rows")
    rows = materials + quantum
    seen = set()
    for r in rows:
        key = (r["gate"], r["datasetVersion"], r["inputSha256"], r["engineDigest"])
        if key in seen:
            raise Refused(f"duplicate row: {key}")
        seen.add(key)
    return rows


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="release_references.py", description=__doc__)
    for name in ("--bmat", "--bqchem", "--root", "--out"):
        parser.add_argument(name, required=True, type=Path)
    args = parser.parse_args(argv)
    try:
        rows = reference_rows(args.bmat.resolve(), args.bqchem.resolve(), args.root)
    except (Refused, OSError, ValueError, KeyError, subprocess.TimeoutExpired) as error:
        print(f"release_references: {type(error).__name__}: {error}", file=sys.stderr)
        return 1
    args.out.write_text(json.dumps(rows, indent=1) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
