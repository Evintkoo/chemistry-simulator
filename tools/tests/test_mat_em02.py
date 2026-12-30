import json
import sys
from pathlib import Path

import pytest

EXPERIMENTS = Path(__file__).resolve().parents[1] / "experiments" / "mat"
sys.path.insert(0, str(EXPERIMENTS))

import mat_em02  # noqa: E402
from test_mat_common import bmat_path  # noqa: E402

TINY = {
    "study": "em02", "seed": 1, "density": 0.8, "temperature": 1.2, "time": 0.4, "thermo_time": 0.02,
    "frame_time": 0.2, "dt": [0.002, 0.004], "replicas": [3], "cutoff": [2.0, 2.2], "skin": [0.2, 0.3],
    "base": {"dt": 0.002, "replicas": 3, "cutoff": 2.0, "skin": 0.3},
}


def committed_plan():
    return json.loads((EXPERIMENTS / "em02.plan.json").read_text())


def test_dt_halving_verdict():
    assert not mat_em02.dt_verdict(2.9, 1.0)
    assert mat_em02.dt_verdict(4.0, 1.0)


def test_skin_verdict():
    assert mat_em02.skin_verdict(mat_em02.relative_difference([100.0 + 0.5e-8], [100.0]))
    assert not mat_em02.skin_verdict(mat_em02.relative_difference([100.0 + 2e-8], [100.0]))
    assert mat_em02.relative_difference([1.0], [1.0, 1.0]) == float("inf")


def test_grid_is_the_crossing_plus_one_factor_sweeps():
    names = [mat_em02.case_name(c) for c in mat_em02.grid(committed_plan())]
    assert len(names) == len(set(names)) == 3 * 3 + 1 + 2
    assert "md_n2048_dt0.004_rc2.5_skin0.3" in names
    assert "md_n256_dt0.002_rc3.0_skin0.3" in names
    assert "md_n256_dt0.002_rc2.5_skin0.4" in names


def test_slope_and_rms():
    assert mat_em02.slope([0.0, 1.0, 2.0], [1.0, 3.0, 5.0]) == 2.0
    assert mat_em02.rms_fluctuation([1.0, 3.0]) == 1.0


def test_pair_forces_at_the_minimum_and_beyond_the_cutoff():
    cell = [10.0, 10.0, 10.0]
    rc = 2.5
    near, other = mat_em02.pair_forces([[0.0, 0.0, 0.0], [2.0 ** (1 / 6), 0.0, 0.0]], cell, rc)
    # At the minimum only the force shift u'(rc) is left, and it repels.
    assert near[0] == pytest.approx(-24.0 * (rc**-7 - 2.0 * rc**-13), rel=1e-12)
    assert other[0] == -near[0]
    assert mat_em02.pair_forces([[0.0, 0.0, 0.0], [2.6, 0.0, 0.0]], cell, rc)[0] == [0.0, 0.0, 0.0]


def test_another_plan_is_not_the_committed_one(tmp_path):
    path = tmp_path / "plan.json"
    path.write_text(json.dumps(TINY))
    assert mat_em02.load_plan(path, EXPERIMENTS / "em02.plan.json") == (TINY, False)
    assert mat_em02.load_plan(None, EXPERIMENTS / "em02.plan.json") == (committed_plan(), True)


@pytest.mark.heavy
def test_tiny_plan_writes_rows(tmp_path):
    plan = tmp_path / "plan.json"
    plan.write_text(json.dumps(TINY))
    assert mat_em02.main(["--bin", str(bmat_path()), "--out", str(tmp_path), "--plan", str(plan)]) == 0
    rows = json.loads((tmp_path / "E-M02" / "rows.json").read_text())
    assert [r["gate"] for r in rows] == ["E-M02", "E-M02"]
    assert {r["status"] for r in rows} == {"not_run"}
