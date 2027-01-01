"""Tests of the reference harness. They run inside the harness container."""
from __future__ import annotations

import hashlib
import json

import pytest

import boys
import cases
import run

CATALOG = cases.REPO / "packages" / "domain-core" / "data" / "basis-catalog.json"
NAMES = ["h2-sto3g", "h2-631g", "he-sto3g", "he-631g", "h2o-sto3g", "h2o-631g", "hf-sto3g",
         "hf-631g", "lih-sto3g", "beh2-sto3g", "bh3-sto3g", "nh3-sto3g", "ch4-sto3g", "ne-sto3g"]


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def committed(name):
    return load(run.OUT / f"{name}.json")


@pytest.fixture(scope="module")
def regenerated(tmp_path_factory):
    out = tmp_path_factory.mktemp("pyscf")
    run.main(["--out", str(out)])
    return out


def test_digests_match_catalog():
    entries = load(CATALOG)["entries"]
    assert sorted(e["name"].lower() for e in entries) == ["6-31g", "sto-3g"]
    for entry in entries:
        source = run.BSE_DIR / f"{entry['name'].lower()}.json"
        assert hashlib.sha256(source.read_bytes()).hexdigest() == entry["sha256"]


def test_basis_has_z_1_to_10():
    for name in ("sto-3g", "6-31g"):
        shells, _ = run.pinned_shells(name)
        assert sorted(shells) == list(range(1, 11))


def test_boys_case_grid(tmp_path):
    fixture = load(boys.OUT)
    xs = [0, 1e-14, 1e-8, 1e-3, 0.1, 1, 5, 15, 30, 34.999, 35, 35.001, 40, 80, 200]
    assert [(c["m"], c["x"]) for c in fixture["cases"]] == [(m, x) for m in range(9) for x in xs]
    assert len(fixture["cases"]) == 135
    boys.main(["--out", str(tmp_path / "boys.json")])
    assert load(tmp_path / "boys.json") == fixture


def test_boys_at_zero_is_the_closed_form():
    assert [boys.boys(m, 0.0) for m in range(9)] == [1.0 / (2 * m + 1) for m in range(9)]


def test_all_cases_converged():
    files = sorted(p.stem for p in run.OUT.glob("*.json") if not p.stem.startswith("field-"))
    assert files == sorted(NAMES)
    assert [c["name"] for c in cases.CASES] == NAMES
    for name in NAMES:
        assert committed(name)["converged"] is True
    assert sorted({a["z"] for c in cases.CASES for a in c["atoms"]}) == list(range(1, 11))


def test_water_is_out_of_every_axis_plane():
    water = next(c for c in cases.CASES if c["name"] == "h2o-sto3g")
    # The nearest component is the first hydrogen's y, 0.0012 bohr: far above any numerical
    # tolerance of the suites, so no p function of it vanishes by symmetry.
    for atom in water["atoms"][1:]:
        assert all(abs(v) > 1e-3 for v in atom["xyz_bohr"])
    # The second hydrogen is far from all three planes, so every p direction counts fully.
    assert all(abs(v) > 0.05 for v in water["atoms"][2]["xyz_bohr"])


def test_reference_inputs_are_bohr():
    shells, _ = run.pinned_shells("sto-3g")
    for case in cases.CASES:
        mol = run.build_molecule(case["atoms"], case["charge"], run.pinned_shells(case["basis"])[0])
        assert mol.unit.lower().startswith("b")
        for i, atom in enumerate(case["atoms"]):
            assert mol.atom_coord(i).tolist() == atom["xyz_bohr"]
    h2 = run.build_molecule(cases.CASES[0]["atoms"], 0, shells)
    assert h2.energy_nuc() == pytest.approx(1.0 / 1.4, abs=1e-15)


def test_ao_map_is_permutation():
    for name in NAMES:
        order = committed(name)["ao_map"]
        assert sorted(order) == list(range(len(order)))
    assert len(committed("h2o-631g")["ao_map"]) == 13


def test_eri_is_full_or_sampled():
    for name in NAMES:
        case = committed(name)
        n = len(case["ao_map"])
        if n <= 13:
            assert case["eri_indices"] == [] and len(case["eri"]) == n**4
        else:
            assert len(case["eri_indices"]) == len(case["eri"]) == 500
    assert run.eri_indices(13) == []
    assert len(set(run.eri_indices(14))) == 500 and max(run.eri_indices(14)) < 14**4


def test_outputs_reproducible(regenerated):
    for name in NAMES:
        again = load(regenerated / f"{name}.json")
        assert again["e_total"] == pytest.approx(committed(name)["e_total"], abs=1e-10)
        assert again["input_sha256"] == committed(name)["input_sha256"]
    for name, spec in cases.FIELDS.items():
        field = load(regenerated / f"{name}.json")
        nx, ny, nz = spec["grid"]["shape"]
        assert len(field["rho"]) == nx * ny * nz
        assert len(field["orbitals"]) == len(committed(spec["case"])["ao_map"])
        assert field["rho"] == pytest.approx(committed(name)["rho"], abs=1e-8)


def test_cases_output_records_input_hash(tmp_path):
    _, digest = run.pinned_shells("sto-3g")
    points = [{"name": f"h2-{r}", "basis": "sto-3g", "basis_sha256": digest, "charge": 0,
               "atoms": [{"z": 1, "xyz_bohr": [0.0, 0.0, 0.0]},
                         {"z": 1, "xyz_bohr": [0.0, 0.0, r]}]} for r in (1.4, 1.6)]
    source, out = tmp_path / "cases.json", tmp_path / "curve.json"
    seen = []
    for length in (1.6, 1.7):
        points[1]["atoms"][1]["xyz_bohr"][2] = length
        source.write_text(json.dumps(points), encoding="utf-8")
        run.main(["--cases", str(source), "--out", str(out)])
        curve = load(out)
        assert curve["input_sha256"] == hashlib.sha256(source.read_bytes()).hexdigest()
        assert [p["name"] for p in curve["points"]] == ["h2-1.4", "h2-1.6"]
        assert all(p["converged"] for p in curve["points"])
        seen.append(curve["input_sha256"])
    assert seen[0] != seen[1]


def test_wrong_basis_digest_is_refused(tmp_path):
    source = tmp_path / "cases.json"
    source.write_text(json.dumps([{"name": "h2", "basis": "sto-3g", "basis_sha256": "0" * 64,
                                   "charge": 0, "atoms": []}]), encoding="utf-8")
    with pytest.raises(ValueError, match="basis_sha256"):
        run.main(["--cases", str(source), "--out", str(tmp_path / "curve.json")])
    with pytest.raises(SystemExit):
        run.main(["--cases", str(source)])
