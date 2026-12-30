import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

EXPERIMENTS = Path(__file__).resolve().parents[1] / "experiments" / "mat"
sys.path.insert(0, str(EXPERIMENTS))

import mat_em04  # noqa: E402
from test_mat_common import bmat_path  # noqa: E402

TINY = {"study": "em04", "seed": 1, "atoms": [108, 256, 2048], "density": 0.8, "cutoff": 2.5, "skin": 0.3,
        "repeats": 10, "direct_max": 4000, "fit_min_atoms": 2048, "slope": [0.9, 1.2],
        "neighbor_tol": 1e-10, "bootstrap_resamples": 200}


def test_slope_verdict():
    assert [mat_em04.slope_verdict(s) for s in (0.89, 0.9, 1.2, 1.21)] == [False, True, True, False]


def test_rss_bytes():
    assert mat_em04.rss_bytes(1000, "linux") == 1_024_000
    assert mat_em04.rss_bytes(1000, "darwin") == 1000


def test_half_box_exclusion():
    assert "half the box" in mat_em04.exclusion(108, 0.8, 2.5, 0.3)
    assert mat_em04.exclusion(256, 0.8, 2.5, 0.3) is None


def test_fcc_counts():
    assert [mat_em04.replicas_of(n) for n in (256, 864, 32000)] == [4, 6, 20]
    with pytest.raises(ValueError):
        mat_em04.replicas_of(1000)


def test_statistics():
    assert mat_em04.loglog_slope([2000, 4000, 8000], [2.0, 4.0, 8.0]) == pytest.approx(1.0, rel=1e-12)
    assert mat_em04.quartiles([1.0, 2.0, 3.0, 4.0, 5.0]) == {"median": 3.0, "iqr": 2.0}
    assert mat_em04.speedup_ci([8.0] * 10, [2.0] * 10, 200, 1) == (4.0, 4.0)


def record(atoms, force_ns, difference=0.0):
    return {"atoms": atoms, "force": {"verlet": {"median": force_ns}}, "energy_difference": difference}


def test_h11():
    linear = [record(256, 99.0), record(2048, 2048.0), record(4000, 4000.0)]
    assert mat_em04.h11(TINY, linear) == (True, pytest.approx(1.0, rel=1e-12))
    quadratic = [record(2048, 2048.0**2), record(4000, 4000.0**2)]
    assert mat_em04.h11(TINY, quadratic)[0] is False
    assert mat_em04.h11(TINY, [record(256, 1.0, 1e-9), *linear[1:]])[0] is False
    assert mat_em04.h11(TINY, linear[:2]) == (False, None)


def run_script(tmp_path, *extra, env=None):
    plan = tmp_path / "tiny.json"
    plan.write_text(json.dumps(TINY))
    argv = [sys.executable, str(EXPERIMENTS / "mat_em04.py"), "--bin", str(bmat_path()), "--out",
            str(tmp_path), "--plan", str(plan), *extra]
    return subprocess.run(argv, env=env, capture_output=True, text=True, check=False)


@pytest.mark.heavy
def test_gate_needs_no_container(tmp_path):
    empty = tmp_path / "empty"
    empty.mkdir()
    done = run_script(tmp_path, env={**os.environ, "PATH": str(empty)})
    assert done.returncode == 0, done.stderr
    [row] = json.loads((tmp_path / "E-M04" / "rows.json").read_text())
    assert row["status"] == "not_run"
    report = json.loads((tmp_path / "E-M04" / "report.json").read_text())
    assert [e["atoms"] for e in report["excluded"]] == [108]
    assert not (tmp_path / "E-M04" / "lammps_timing.json").exists()


@pytest.mark.heavy
def test_lammps_timing(tmp_path):
    done = run_script(tmp_path, "--lammps-timing")
    assert done.returncode == 0, done.stderr
    timings = json.loads((tmp_path / "E-M04" / "lammps_timing.json").read_text())
    assert [t["atoms"] for t in timings] == [256, 2048]
    assert all(t["pair_s"] > 0 and t["process_wall_s"] > 0 for t in timings)
    assert len(json.loads((tmp_path / "E-M04" / "rows.json").read_text())) == 1
