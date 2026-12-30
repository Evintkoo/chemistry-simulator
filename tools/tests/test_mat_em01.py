import json
import sys
from pathlib import Path

import pytest

EXPERIMENTS = Path(__file__).resolve().parents[1] / "experiments" / "mat"
sys.path.insert(0, str(EXPERIMENTS))

import mat_em01  # noqa: E402
from test_mat_common import bmat_path  # noqa: E402

T975_DF4 = 2.7764451051977987


def test_mg10_decision():
    assert not mat_em01.mg10_verdict([0.1] * 5, 0.05, T975_DF4)
    assert mat_em01.mg10_verdict([0.0] * 5, 0.05, T975_DF4)
    # The mean is inside the margin, the interval is not.
    assert not mat_em01.mg10_verdict([-0.1, 0.1, -0.1, 0.1, 0.08], 0.05, T975_DF4)


def test_stationary_action():
    assert mat_em01.stationary_action(2.1, 1, 2, False) == "double"
    assert mat_em01.stationary_action(1.9, 1, 2, False) == "ok"
    assert mat_em01.stationary_action(2.1, 1, 2, True) == "unequilibrated"


def test_two_phase_points():
    assert mat_em01.two_phase(0.7, 0.3) and mat_em01.two_phase(0.7, 0.6)
    assert not mat_em01.two_phase(0.7, 0.8) and not mat_em01.two_phase(1.0, 0.3)


def test_halves_of_a_step():
    diff, stderr = mat_em01.halves([1.0] * 20 + [3.0] * 20)
    assert (diff, stderr) == (2.0, 0.0)
    mean, error = mat_em01.block_mean([float(i) for i in range(10)])
    # Ten blocks of one: sample variance 55/6 over 10.
    assert mean == 4.5 and error == pytest.approx((55 / 6 / 10) ** 0.5, rel=1e-14)


def test_preregistered_state_points_exist_in_the_nist_table():
    plan = json.loads((EXPERIMENTS / "mg10.plan.json").read_text())
    assert plan["states"] == [[1.0, 0.8], [1.5, 0.6]]
    assert (plan["margin_pressure"], plan["margin_energy"], len(plan["seeds"])) == (0.05, 0.02, 5)
    assert mat_em01.nist_point(1.0, 0.8)["pressure"] == "2.206E+00"
    assert mat_em01.nist_point(1.5, 0.6)["energy"] == "-2.877E+00"
    with pytest.raises(ValueError):
        mat_em01.nist_point(2.0, 0.8)


def test_t975_is_read_from_the_shared_table():
    assert mat_em01.t975(4) == pytest.approx(T975_DF4, rel=1e-12)


@pytest.mark.heavy
def test_tiny_plan_doubles_once_and_flags(tmp_path):
    plan = tmp_path / "plan.json"
    plan.write_text(json.dumps({
        "study": "em01", "temperatures": [1.0], "densities": [0.6], "replicas": [3], "seeds": [1],
        "cutoff": 2.0, "initial_step": 0.1, "warmup_sweeps": 10, "sweeps": 40, "thermo_sweeps": 1,
        "frame_sweeps": 5, "stationarity_k": 0,
        "md": {"dt": 0.002, "skin": 0.3, "warmup_steps": 20, "steps": 200, "thermo_stride": 10,
               "trajectory_stride": 10},
    }))
    assert mat_em01.main(["--bin", str(bmat_path()), "--out", str(tmp_path), "--plan", str(plan)]) == 0
    [row] = json.loads((tmp_path / "E-M01" / "rows.json").read_text())
    assert (row["gate"], row["status"], row["observed"]) == ("E-M01", "not_run", 1)
    [run] = json.loads((tmp_path / "E-M01" / "report.json").read_text())["runs"]
    assert run["doubled"] and run["state"] == "unequilibrated"
