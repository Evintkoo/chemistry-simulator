"""Process behaviour of the built `bmat` command line."""

from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path

import pytest

from test_mat_common import base_config, bmat_path, host_target, mc_config, md_config, mat_common, relax_config

pytestmark = pytest.mark.heavy


def bmat(*args: str) -> subprocess.CompletedProcess:
    return subprocess.run([str(bmat_path()), *args], capture_output=True, text=True, check=False)


def run_config(tmp_path: Path, config: dict, name: str, *extra: str) -> subprocess.CompletedProcess:
    path = tmp_path / f"{name}.json"
    path.write_bytes(mat_common.canonical_bytes(config))
    return bmat("run", "--config", str(path), "--out", str(tmp_path / name), *extra)


def events(text: str) -> list[dict]:
    return [json.loads(line) for line in text.splitlines() if line.startswith("{")]


def count(records: list[dict], name: str) -> int:
    return sum(1 for r in records if r["event"] == name)


def diagnostics(out: Path) -> list[dict]:
    return events((out / "diagnostics.jsonl").read_text())


def test_log_events(tmp_path):
    md = run_config(tmp_path, md_config(steps=200), "md")
    assert md.returncode == 0, md.stdout
    logs = events(md.stderr)
    assert [count(logs, n) for n in ("mat.run_start", "mat.run_end", "mat.error", "mat.phase")] == [1, 1, 0, 0]
    assert count(diagnostics(tmp_path / "md"), "mat.rebuilds") == 1

    debug = run_config(tmp_path, md_config(steps=20), "debug", "--log-level", "debug")
    assert count(events(debug.stderr), "mat.phase") >= 1

    mc = run_config(tmp_path, mc_config(), "mc")
    assert mc.returncode == 0, mc.stdout
    assert count(diagnostics(tmp_path / "mc"), "mat.mc_tuned") == 1

    relax = run_config(tmp_path, relax_config(max_steps=25, force_tol=1e-14), "relax")
    assert relax.returncode == 0, relax.stdout
    steps = [r["step"] for r in diagnostics(tmp_path / "relax") if r["event"] == "mat.relax_iter"]
    assert steps == [10, 20]

    bad = md_config(steps=20)
    bad["execution"]["threads"] = 4
    failed = run_config(tmp_path, bad, "failed")
    assert failed.returncode == 1
    assert json.loads(failed.stdout)["code"] == "unsupported_model"
    assert count(events(failed.stderr), "mat.error") == 1

    drift = run_config(tmp_path, md_config(steps=300, dt=0.02), "drift")
    assert drift.returncode == 0, drift.stdout
    assert count(events(drift.stderr), "mat.nve_drift") == 1

    everything = md.stderr + debug.stderr + mc.stderr + relax.stderr + failed.stderr + drift.stderr
    assert str(tmp_path) not in everything
    assert "positions" not in everything


def peak_rss_bytes(argv: list[str]) -> tuple[int, int]:
    child = subprocess.Popen(argv, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    _, status, usage = os.wait4(child.pid, 0)
    child.returncode = os.waitstatus_to_exitcode(status)
    scale = 1 if host_target().startswith("macos") else 1024
    return child.returncode, usage.ru_maxrss * scale


def test_memory_cap(tmp_path):
    config = md_config(steps=10**12)
    config["execution"]["memory_budget_mib"] = 1
    path = tmp_path / "huge.json"
    path.write_bytes(mat_common.canonical_bytes(config))
    code, peak = peak_rss_bytes([str(bmat_path()), "run", "--config", str(path), "--out", str(tmp_path / "out")])
    assert code == 1
    assert peak < 256 * 1024 * 1024


def test_readonly_out_dir(tmp_path):
    out = tmp_path / "out"
    out.mkdir()
    out.chmod(0o500)
    try:
        done = run_config(tmp_path, base_config("md") | {"sampler": {"kind": "nve", "dt": 0.002, "steps": 10}}, "out")
        assert done.returncode == 1
        assert json.loads(done.stdout)["code"] == "io_error"
    finally:
        out.chmod(0o700)


def test_version():
    done = bmat("version")
    assert done.returncode == 0
    version = json.loads(done.stdout)
    assert sorted(version) == ["git", "target", "version"]
    assert version["target"] == host_target()
    assert version["version"] == "0.1.0"


def test_coincident_atoms_are_refused_without_all_pairs_memory(tmp_path):
    config = md_config(steps=10)
    n = 12_000
    config["execution"]["memory_budget_mib"] = 64
    config["structure"]["atoms"] = {
        "ids": list(range(1, n + 1)),
        "species_index": [0] * n,
        "positions": [[0, 0, 0]] * n,
        "images": [[0, 0, 0]] * n,
    }
    path = tmp_path / "coincident.json"
    path.write_bytes(mat_common.canonical_bytes(config))
    code, peak = peak_rss_bytes([str(bmat_path()), "validate", "--config", str(path)])
    assert code == 1
    assert peak < 256 * 1024 * 1024


def test_resume_takes_only_a_checkpoint_file(tmp_path):
    config = md_config(steps=40)
    first = run_config(tmp_path, config, "first", "--stop-after", "20")
    assert first.returncode == 0
    path = str(tmp_path / "first.json")
    wrong = str(tmp_path / "first" / "nosuchfile.xyz")
    done = bmat("resume", "--checkpoint", wrong, "--config", path, "--out", str(tmp_path / "second"))
    assert done.returncode == 1
    assert json.loads(done.stdout)["code"] == "incompatible_checkpoint"
