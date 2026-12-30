"""Process behaviour of the built `bqchem` command line."""

from __future__ import annotations

import json
import subprocess

import pytest

from test_mat_common import REPO
from test_qc_basis import bqchem_path

pytestmark = pytest.mark.heavy

FIXTURES = REPO / "fixtures" / "analytic" / "quantum"


def bqchem(*args: str) -> subprocess.CompletedProcess:
    return subprocess.run([str(bqchem_path()), *args], capture_output=True, text=True, check=False)


def manifest(out) -> dict:
    return json.loads((out / "manifest.json").read_text())


def scalar(out, name: str) -> float:
    return manifest(out)["summary"][name]["value"]


def test_h2_and_h2o_energies_are_accepted(tmp_path):
    for name in ("h2-sto3g", "h2o-sto3g"):
        out = tmp_path / name
        done = bqchem("energy", "--config", str(FIXTURES / f"{name}.json"), "--out", str(out))
        assert done.returncode == 0, done.stderr
        assert manifest(out)["validity"] == "accepted"
        assert abs(scalar(out, "e_total") - scalar(out, "e_electronic") - scalar(out, "e_nuclear")) <= 1e-10
    # Szabo and Ostlund, H2 at 1.4 bohr in STO-3G: -1.1167 hartree.
    assert abs(scalar(tmp_path / "h2-sto3g", "e_total") + 1.1167) <= 1e-4


def test_field_from_scf_run(tmp_path):
    scf = tmp_path / "scf"
    assert bqchem("energy", "--config", str(FIXTURES / "h2-sto3g.json"), "--out", str(scf)).returncode == 0
    out = tmp_path / "field"
    done = bqchem("field", "--config", str(FIXTURES / "h2-field.json"), "--scf", str(scf), "--out", str(out))
    assert done.returncode == 0, done.stderr
    assert manifest(out)["inputs"][0]["name"] == "scf"
    assert scalar(out, "min") >= 0.0


def test_two_runs_give_identical_arrays(tmp_path):
    for name in ("a", "b"):
        config = str(FIXTURES / "h2o-sto3g.json")
        assert bqchem("energy", "--config", config, "--out", str(tmp_path / name)).returncode == 0
    for path in sorted((tmp_path / "a").glob("*.bsar")):
        assert path.read_bytes() == (tmp_path / "b" / path.name).read_bytes(), path.name


def test_bad_arguments_exit_2():
    assert bqchem().returncode == 2
    assert bqchem("scan").returncode == 2
    assert bqchem("energy", "--config", "x.json").returncode == 2
