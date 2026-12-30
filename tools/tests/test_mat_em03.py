import json
import sys
from pathlib import Path

import pytest

EXPERIMENTS = Path(__file__).resolve().parents[1] / "experiments" / "mat"
sys.path.insert(0, str(EXPERIMENTS))

import mat_em03  # noqa: E402
from test_mat_common import bmat_path  # noqa: E402


def test_golden_section_finds_the_minimum_of_a_parabola():
    assert mat_em03.golden_section(lambda x: (x - 1.07) ** 2 + 3.0, 0.8, 1.2, 1e-6) == pytest.approx(1.07, abs=1e-6)


def test_strain_scales_cell_and_positions_in_x_only():
    structure = {"cell": [2.0, 3.0, 4.0], "mass": 1.0, "atoms": {"ids": [1], "positions": [[1.0, 1.0, 1.0]]}}
    out = mat_em03.strained(structure, 1.5)
    assert out["cell"] == [3.0, 3.0, 4.0]
    assert out["atoms"]["positions"] == [[1.5, 1.0, 1.0]]
    assert structure["cell"] == [2.0, 3.0, 4.0]


def test_curvature_of_a_quadratic_energy():
    # E = E0 + V c eps^2 / 2 gives c.
    assert mat_em03.curvature(10.5, 10.5, 10.0, 4.0, 0.5) == 1.0


def test_displacement_field_uses_the_minimum_image():
    pristine = {"cell": [10.0, 10.0, 10.0],
                "atoms": {"ids": [1, 2], "positions": [[0.0, 0.0, 0.0], [9.0, 0.0, 0.0]]}}
    vacancy = {"atoms": {"ids": [2], "positions": [[9.5, 0.0, 0.0]]}}
    assert mat_em03.displacement_field(pristine, vacancy, 1) == [[1.0, 0.5]]


def test_verdicts():
    size = {"converged": True, "formation_energy": 2.0, "curvature": 100.0}
    ok = mat_em03.verdicts([size, {**size, "formation_energy": 2.01, "curvature": 104.0}])
    assert [v[1] for v in ok] == [True, True, True]
    bad = mat_em03.verdicts([{**size, "converged": False},
                             {**size, "formation_energy": 2.03, "curvature": 110.0}])
    assert [v[1] for v in bad] == [False, False, False]
    negative = mat_em03.verdicts([{**size, "curvature": -100.0}, {**size, "curvature": -100.0}])
    assert negative[2][1] is False


@pytest.mark.heavy
def test_tiny_plan_writes_rows(tmp_path):
    plan = tmp_path / "plan.json"
    plan.write_text(json.dumps({
        "study": "em03", "seed": 1, "cutoff": 2.0, "skin": 0.2, "density_bracket": [0.9, 1.1],
        "density_tol": 0.02, "density_replicas": 3, "replicas": [3, 4], "force_tol": 1e-6,
        "energy_tol": 1e-10, "max_steps": 10000, "strain": 0.005,
    }))
    code = mat_em03.main(["--bin", str(bmat_path()), "--out", str(tmp_path), "--plan", str(plan)])
    rows = json.loads((tmp_path / "E-M03" / "rows.json").read_text())
    assert code == 0 and [r["status"] for r in rows] == ["not_run"] * 3
    assert rows[0]["observed"] == 0
