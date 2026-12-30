"""`bqchem basis` reproduces the platform's basis catalog, and the fixture geometries are PySCF's."""

from __future__ import annotations

import json
import subprocess
import sys

import pytest
import rfc8785

from test_mat_common import REPO, host_target

sys.path.insert(0, str(REPO / "reference" / "pyscf"))

import cases  # noqa: E402

CATALOG = REPO / "packages" / "domain-core" / "data" / "basis-catalog.json"


def bqchem_path():
    path = REPO / "dist" / "bin" / host_target() / "bqchem"
    if not path.is_file():
        pytest.fail(f"missing {path.relative_to(REPO)}: build it with tools/build.py bqchem")
    return path


def printed_entry(name: str) -> dict:
    done = subprocess.run(
        [str(bqchem_path()), "basis", "--name", name, "--elements", "1,2,3,4,5,6,7,8,9,10"],
        capture_output=True, check=True,
    )
    return json.loads(done.stdout)


def catalog_bytes(entries: list[dict]) -> bytes:
    return rfc8785.dumps({"schema": "basis-catalog/1", "bse_version": "0.12", "entries": entries})


@pytest.mark.heavy
def test_basis_output_equals_catalog():
    assert catalog_bytes([printed_entry("6-31g"), printed_entry("sto-3g")]) == CATALOG.read_bytes()


@pytest.mark.heavy
def test_changed_exponent_differs():
    entries = [printed_entry("6-31g"), printed_entry("sto-3g")]
    entries[0]["shells"][0]["exponents"][0] *= 1.000001
    assert catalog_bytes(entries) != CATALOG.read_bytes()


def test_analytic_geometries_match_pyscf_cases():
    by_name = {case["name"]: case for case in cases.CASES}
    for fixture, case in [("h2-sto3g", "h2-sto3g"), ("h2o-sto3g", "h2o-sto3g"), ("h2-field", "h2-sto3g")]:
        config = json.loads((REPO / "fixtures" / "analytic" / "quantum" / f"{fixture}.json").read_bytes())
        atoms = [{"z": a["z"], "xyz_bohr": a["xyz_bohr"]} for a in config["structure"]["atoms"]]
        assert atoms == by_name[case]["atoms"], fixture
        assert config["basis"]["name"] == by_name[case]["basis"]
    field = json.loads((REPO / "fixtures" / "analytic" / "quantum" / "h2-field.json").read_bytes())
    assert field["grid"] == cases.FIELDS["field-h2"]["grid"]
