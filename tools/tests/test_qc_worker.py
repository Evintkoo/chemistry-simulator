"""`bqchem worker` as a real process: cancellation, metrics rate and a closed stdout."""

from __future__ import annotations

import hashlib
import json
import struct
import subprocess
import threading
import time

import pytest

from test_mat_common import REPO
from test_qc_basis import bqchem_path, printed_entry

pytestmark = pytest.mark.heavy


def h32_config() -> dict:
    """A chain of 32 hydrogens in 6-31G with direct integrals: 64 AOs, long enough to cancel."""
    config = json.loads((REPO / "fixtures" / "analytic" / "quantum" / "h2-sto3g.json").read_bytes())
    basis = printed_entry("6-31g")
    basis["shells"] = [s for s in basis["shells"] if s["z"] == 1]
    config["basis"] = basis
    config["structure"]["atoms"] = [{"id": i + 1, "z": 1, "xyz_bohr": [0.0, 0.0, 1.4 * i]} for i in range(32)]
    config["integrals"] = {"provider": "direct", "screening_threshold": 1e-10}
    return config


def staged(tmp_path, config: dict, name: str = "case"):
    in_dir, out_dir = tmp_path / name / "in", tmp_path / name / "out"
    in_dir.mkdir(parents=True)
    out_dir.mkdir()
    data = json.dumps(config, separators=(",", ":")).encode()
    (in_dir / "config.json").write_bytes(data)
    request = {
        "protocol": "1.0", "type": "request", "request_id": "r", "action": "run", "job_id": "j",
        "attempt_id": "a", "config_ref": "config.json", "config_sha256": hashlib.sha256(data).hexdigest(),
        "inputs": [], "memory_budget_mib": 2048,
    }
    return in_dir, out_dir, (json.dumps(request) + "\n").encode()


def spawn(in_dir, out_dir, request: bytes, log=None) -> subprocess.Popen:
    process = subprocess.Popen(
        [str(bqchem_path()), "worker", "--in", str(in_dir), "--out", str(out_dir)],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL if log is None else log.open("wb"),
    )
    process.stdin.write(request)
    process.stdin.close()
    return process


def timed_lines(process: subprocess.Popen) -> list[tuple[float, dict]]:
    return [(time.monotonic(), json.loads(line)) for line in process.stdout]


def trace_rows(path) -> list[list[float]]:
    data = path.read_bytes()
    start = 12 + struct.unpack_from("<I", data, 8)[0]
    values = struct.unpack(f"<{(len(data) - start) // 8}d", data[start:])
    return [list(values[i:i + 6]) for i in range(0, len(values), 6)]


def test_worker_cancels(tmp_path):
    in_dir, out_dir, request = staged(tmp_path, h32_config())
    log = tmp_path / "stderr.log"
    process = spawn(in_dir, out_dir, request, log)
    watchdog = threading.Timer(60, process.kill)
    watchdog.start()
    try:
        assert json.loads(process.stdout.readline())["kind"] == "phase"
        (in_dir / "cancel").write_bytes(b"")
        cancelled_at = time.monotonic()
        lines = timed_lines(process)
        process.wait(timeout=10)
    finally:
        watchdog.cancel()
    acknowledged = [at for at, line in lines if line.get("phase") == "cancelling"]
    assert acknowledged and acknowledged[0] - cancelled_at <= 1.0
    at, last = lines[-1]
    assert last["type"] == "terminal" and last["outcome"] == "cancelled"
    assert at - cancelled_at <= 5.0
    manifest = json.loads((out_dir / "manifest.json").read_text())
    assert manifest["validity"] == "partial" and "e_total" not in manifest["summary"]
    assert process.returncode == 0
    ends = [r for r in map(json.loads, log.read_text().splitlines()) if r["event"] == "qc.run_end"]
    assert [r["outcome"] for r in ends] == ["cancelled"]
    assert ends[0]["wall_ms"] > 0


def test_scf_metrics_shape_and_rate(tmp_path):
    in_dir, out_dir, request = staged(tmp_path, h32_config())
    process = spawn(in_dir, out_dir, request)
    watchdog = threading.Timer(600, process.kill)
    watchdog.start()
    try:
        lines = timed_lines(process)
        process.wait(timeout=10)
    finally:
        watchdog.cancel()
    metrics = [(at, line) for at, line in lines if line.get("kind") == "metrics"]
    assert metrics
    for (first, _), (later, _) in zip(metrics, metrics[5:]):
        assert later - first >= 0.9
    head = metrics[0][1]
    assert head["step"] == 1 and head["total"] is None
    assert list(head["values"]) == ["e_total", "delta_p", "residual", "diis_size"]
    for _, line in metrics[1:]:
        assert "delta_e" in line["values"]
    rows = trace_rows(out_dir / "scf_trace.bsar")
    columns = ["iter", "e_total", "delta_e", "delta_p", "residual", "diis_size"]
    for _, line in metrics:
        row = rows[line["step"] - 1]
        for name, value in line["values"].items():
            assert value == row[columns.index(name)], name


def test_closed_stdout_is_not_success(tmp_path):
    config = json.loads((REPO / "fixtures" / "analytic" / "quantum" / "h2-sto3g.json").read_bytes())
    in_dir, out_dir, request = staged(tmp_path, config)
    process = subprocess.Popen(
        [str(bqchem_path()), "worker", "--in", str(in_dir), "--out", str(out_dir)],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
    )
    process.stdout.close()
    process.stdin.write(request)
    process.stdin.close()
    assert process.wait(timeout=60) != 0
    assert not (out_dir / "manifest.json").exists()


def test_bad_arguments_exit_2():
    done = subprocess.run([str(bqchem_path()), "worker", "--in", "/nonexistent"], capture_output=True, check=False)
    assert done.returncode == 2
