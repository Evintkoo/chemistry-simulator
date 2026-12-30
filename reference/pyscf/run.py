"""PySCF reference numbers for the quantum engine, in the engine's AO order.

`run.py` writes one file per case and the two field files; `run.py --cases F --out G` writes one
energy curve for a case list (E-Q02).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import random
from pathlib import Path

import numpy as np
import pyscf
from pyscf import dft, gto, scf
from pyscf.data import elements

from cases import CASES, FIELDS, REPO

BSE_DIR = REPO / "packages" / "domain-core" / "data" / "bse"
OUT = REPO / "fixtures" / "reference" / "quantum" / "pyscf"
FULL_ERI_LIMIT = 13
SAMPLES = 500


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def pinned_shells(basis: str) -> tuple[dict[int, list[tuple[int, list[float], list[float]]]], str]:
    """Per element (l, exponents, coefficients), SP shells split, stably sorted by l."""
    data = (BSE_DIR / f"{basis}.json").read_bytes()
    out = {}
    for z, element in json.loads(data)["elements"].items():
        shells = []
        for shell in element["electron_shells"]:
            momenta, rows = shell["angular_momentum"], shell["coefficients"]
            if len(momenta) > 1 and len(momenta) != len(rows):
                raise ValueError(f"{basis} z={z}: {len(rows)} coefficient rows for l={momenta}")
            exponents = [float(e) for e in shell["exponents"]]
            for k, row in enumerate(rows):
                l = momenta[k] if len(momenta) > 1 else momenta[0]
                shells.append((l, exponents, [float(c) for c in row]))
        out[int(z)] = sorted(shells, key=lambda s: s[0])
    return out, sha256(data)


def build_molecule(atoms: list[dict], charge: int, shells: dict) -> gto.Mole:
    basis = {
        elements.ELEMENTS[z]: [[l, *([e, c] for e, c in zip(exps, coefs))]
                               for l, exps, coefs in shells[z]]
        for z in sorted({a["z"] for a in atoms})
    }
    return gto.M(atom=[[elements.ELEMENTS[a["z"]], a["xyz_bohr"]] for a in atoms], basis=basis,
                 unit="Bohr", cart=True, symmetry=False, charge=charge, spin=0, verbose=0)


def ao_map(mol: gto.Mole, atoms: list[dict], shells: dict) -> list[int]:
    """ao_map[i] is the PySCF index of engine AO i, matched by (atom, l, exponents, component)."""
    found = {}
    offsets = mol.ao_loc_nr(cart=True)
    for ib in range(mol.nbas):
        l = int(mol.bas_angular(ib))
        key = (int(mol.bas_atom(ib)), l, tuple(sorted(float(e) for e in mol.bas_exp(ib))))
        components = 1 if l == 0 else 3
        for c in range(int(mol.bas_nctr(ib))):
            for k in range(components):
                if (*key, k) in found:
                    raise ValueError(f"ambiguous PySCF shell {key}")
                found[(*key, k)] = int(offsets[ib]) + c * components + k
    order = []
    for atom, entry in enumerate(atoms):
        for l, exponents, _ in shells[entry["z"]]:
            key = (atom, l, tuple(sorted(exponents)))
            order.extend(found[(*key, k)] for k in range(1 if l == 0 else 3))
    return order


def solve(mol: gto.Mole):
    mf = scf.RHF(mol)
    mf.conv_tol = 1e-12
    mf.conv_tol_grad = 1e-9
    mf.init_guess = "hcore"
    mf.max_cycle = 200
    mf.direct_scf_tol = 0
    mf.kernel()
    return mf


def eri_indices(n: int) -> list[int]:
    """Empty when the whole tensor is stored, else the flat indices that are."""
    if n <= FULL_ERI_LIMIT:
        return []
    return random.Random(n).sample(range(n**4), SAMPLES)


def flat(a: np.ndarray) -> list[float]:
    return [float(v) for v in np.asarray(a).ravel()]


def case_document(case: dict) -> dict:
    shells, basis_sha256 = pinned_shells(case["basis"])
    atoms, charge = case["atoms"], case["charge"]
    mol = build_molecule(atoms, charge, shells)
    order = ao_map(mol, atoms, shells)
    square = np.ix_(order, order)
    mf = solve(mol)
    n = len(order)
    eri = mol.intor("int2e_cart")[np.ix_(order, order, order, order)].ravel()
    indices = eri_indices(n)
    inputs = {"name": case["name"], "basis": case["basis"], "charge": charge, "atoms": atoms}
    labels = mol.ao_labels()
    return {
        "name": case["name"],
        "pyscf_version": pyscf.__version__,
        "basis": case["basis"],
        "basis_sha256": basis_sha256,
        "input_sha256": sha256(json.dumps(inputs, sort_keys=True).encode()),
        "converged": bool(mf.converged),
        "atoms": atoms,
        "charge": charge,
        "ao_labels": [labels[i].strip() for i in order],
        "ao_map": order,
        "s": flat(mol.intor("int1e_ovlp_cart")[square]),
        "t": flat(mol.intor("int1e_kin_cart")[square]),
        "v": flat(mol.intor("int1e_nuc_cart")[square]),
        "eri": flat(eri[indices] if indices else eri),
        "eri_indices": indices,
        "e_nuc": float(mol.energy_nuc()),
        "e_elec": float(mf.e_tot - mol.energy_nuc()),
        "e_total": float(mf.e_tot),
        "dm": flat(mf.make_rdm1()[square]),
        "mo_energy": flat(mf.mo_energy),
    }


def field_document(spec: dict) -> dict:
    case = next(c for c in CASES if c["name"] == spec["case"])
    shells, _ = pinned_shells(case["basis"])
    mol = build_molecule(case["atoms"], case["charge"], shells)
    mf = solve(mol)
    if not mf.converged:
        raise ValueError(f"{spec['case']} did not converge")
    grid = spec["grid"]
    origin, axes = np.array(grid["origin"]), np.array(grid["axes"])
    # Row-major [nx, ny, nz]: point = origin + i a0 + j a1 + k a2.
    points = origin + np.indices(grid["shape"]).reshape(3, -1).T @ axes
    ao = dft.numint.eval_ao(mol, points)
    rho = np.einsum("gi,ij,gj->g", ao, mf.make_rdm1(), ao)
    return {"case": spec["case"], "grid": grid, "rho": flat(rho),
            "orbitals": [flat(row) for row in (ao @ mf.mo_coeff).T]}


def curve_document(data: bytes) -> dict:
    points = []
    for case in json.loads(data):
        shells, basis_sha256 = pinned_shells(case["basis"])
        if case["basis_sha256"] != basis_sha256:
            raise ValueError(f"{case['name']}: basis_sha256 is not the pinned {case['basis']}")
        mf = solve(build_molecule(case["atoms"], case["charge"], shells))
        points.append({"name": case["name"], "basis": case["basis"],
                       "converged": bool(mf.converged), "e_total": float(mf.e_tot)})
    return {"pyscf_version": pyscf.__version__, "input_sha256": sha256(data), "points": points}


def write(path: Path, document: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(document, separators=(",", ":"), allow_nan=False)
    path.write_text(text + "\n", encoding="utf-8", newline="\n")


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cases", type=Path, help="case list for one energy curve")
    parser.add_argument("--out", type=Path, help="curve file with --cases, else the output folder")
    args = parser.parse_args(argv)
    if args.cases is not None:
        if args.out is None:
            parser.error("--cases needs --out")
        write(args.out, curve_document(args.cases.read_bytes()))
        return
    out = args.out or OUT
    for case in CASES:
        write(out / f"{case['name']}.json", case_document(case))
    for name, spec in FIELDS.items():
        write(out / f"{name}.json", field_document(spec))


if __name__ == "__main__":
    main()
