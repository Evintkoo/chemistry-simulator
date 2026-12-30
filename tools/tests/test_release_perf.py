"""The statistics of the performance harness, against hand-computed lists."""
from __future__ import annotations

import csv
import json

import pytest

import release_perf as perf

SAMPLES = [15, 20, 35, 40, 50]


@pytest.mark.parametrize("p, expected", [(0.3, 20), (0.4, 20), (0.5, 35), (0.95, 50), (1.0, 50), (0.05, 15)])
def test_percentile_is_nearest_rank(p, expected):
    assert perf.percentile([40, 15, 50, 35, 20], p) == expected
    assert sorted(SAMPLES)[0] == 15


def test_fails_over_threshold():
    one_slow = [1.0] * 19 + [9.0]
    two_slow = [1.0] * 18 + [9.0, 9.0]
    assert perf.evaluate(one_slow, 3.0, "p95", 20).ok
    row = perf.evaluate(two_slow, 3.0, "p95", 20)
    assert (row.ok, row.observed, row.n) == (False, 9.0, 20)
    assert not perf.evaluate(one_slow, 3.0, "max", 20).ok


def test_too_few_samples_is_fail():
    row = perf.evaluate([1.0] * 9, 3.0, "max", 10)
    assert (row.ok, row.observed, row.reason) == (False, None, "9 samples, 10 needed")


def test_min_laptop_doubles_wall_limits_only():
    small, reference = {"cores": 4, "ram_gib": 8.0}, {"cores": 10, "ram_gib": 24.0}
    assert perf.wall_limit(perf.T_MD_WALL_S, small) == 240.0
    assert perf.wall_limit(perf.T_MD_WALL_S, reference) == 120.0
    assert not perf.is_min_laptop({"cores": 4, "ram_gib": 16.0})
    # Start, API, cancel and memory limits are constants no machine changes.
    assert (perf.T_START_S, perf.T_API_MS, perf.T_CANCEL_STOP_S, perf.T_MD_RSS_MIB) == (60.0, 300.0, 5.0, 4096.0)


def test_loaded_samples_are_repeated_and_counted():
    loads = iter([0.5, 3.0, 0.5, 0.5])
    values = iter(range(10))
    samples, repeated = perf.take(lambda: {"v": next(values)}, lambda: next(loads), 3, warmup=1)
    assert ([s["v"] for s in samples], repeated) == ([1, 3, 4], 1)
    with pytest.raises(RuntimeError):
        perf.take(lambda: {}, lambda: 9.0, 2)


def test_memory_sizes():
    assert perf.idle_mib("512MiB / 2GiB\n1GiB / 2GiB\n2048KiB / 1GiB\n") == 512 + 1024 + 2
    with pytest.raises(ValueError):
        perf.mib("7 parsecs")


def test_request_durations_take_only_the_route():
    line = lambda route, ms, method="GET": "app-1  | " + json.dumps(
        {"event": "http_request", "route": route, "method": method, "duration_ms": ms})
    text = "\n".join([line("/api/v1/jobs", 4), line("/api/v1/jobs", 6, "POST"), line("/api/v1/projects", 9), "noise"])
    assert perf.request_durations(text, "/api/v1/jobs") == [4.0]


def test_fcc_has_four_atoms_per_cube_inside_the_cell():
    structure = perf.fcc(4, 0.8442)
    positions = structure["atoms"]["positions"]
    assert len(positions) == 256
    assert 256 / structure["cell"][0] ** 3 == pytest.approx(0.8442, rel=1e-12)
    assert all(0 <= x < structure["cell"][0] for p in positions for x in p)


def test_a_user_project_is_refused():
    with pytest.raises(ValueError):
        perf.Stack(perf.BASE_URL, "bstudio")
    assert perf.main(["start", "--out", "unused", "--project", "bstudio"]) == 1


def test_report_has_raw_rows_and_machine(tmp_path):
    row = perf.evaluate([1.0], 2.0, "max", 1, "x")
    perf.write_report(tmp_path, "idle", {"cores": 2}, [{"case": "idle", "mib": 1.0}], [row])
    with (tmp_path / "idle.csv").open() as handle:
        assert list(csv.DictReader(handle)) == [{"case": "idle", "mib": "1.0"}]
    summary = json.loads((tmp_path / "idle-summary.json").read_text())
    assert summary["machine"] == {"cores": 2} and summary["rows"][0]["ok"] is True
