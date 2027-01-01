"""The built `bmat worker` as a real process speaking protocol 1.0."""

from __future__ import annotations

import hashlib
import json
import shutil
import subprocess
import time
from pathlib import Path

import pytest

from test_mat_common import base_config, bmat_path, md_config, mat_common, relax_config

pytestmark = pytest.mark.heavy

CAPABILITIES = {"protocol": "1.0", "type": "request", "request_id": "r1", "action": "capabilities"}
FEATURES = ["md", "mc", "relax", "analyze", "resume", "live"]


def stage(root: Path, config: dict) -> tuple[Path, Path, str]:
    in_dir, out_dir = root / "in", root / "out"
    in_dir.mkdir(parents=True)
    out_dir.mkdir()
    raw = mat_common.canonical_bytes(config)
    (in_dir / "config.json").write_bytes(raw)
    return in_dir, out_dir, hashlib.sha256(raw).hexdigest()


def stage_input(in_dir: Path, name: str, run_dir: Path) -> dict:
    target = in_dir / "inputs" / name
    shutil.copytree(run_dir, target)
    digest = hashlib.sha256((target / "manifest.json").read_bytes()).hexdigest()
    return {"name": name, "ref": f"inputs/{name}/manifest.json", "sha256": digest}


def run_request(digest: str, inputs=(), budget: int = 2048, ref: str = "config.json") -> dict:
    return {
        "protocol": "1.0",
        "type": "request",
        "request_id": "r2",
        "action": "run",
        "job_id": "j",
        "attempt_id": "a",
        "config_ref": ref,
        "config_sha256": digest,
        "inputs": list(inputs),
        "memory_budget_mib": budget,
    }


def stdin_of(lines) -> str:
    return "".join(json.dumps(line) + "\n" for line in lines)


def spawn_worker(in_dir: Path, out_dir: Path, lines) -> tuple[list[dict], int]:
    done = subprocess.run(
        [str(bmat_path()), "worker", "--in", str(in_dir), "--out", str(out_dir)],
        input=stdin_of(lines),
        capture_output=True,
        text=True,
        check=False,
    )
    assert "positions" not in done.stderr
    for line in done.stdout.splitlines():
        assert len(line.encode()) <= 262144
    return [json.loads(line) for line in done.stdout.splitlines()], done.returncode


def terminal(lines: list[dict]) -> dict:
    assert lines[-1]["type"] == "terminal"
    return lines[-1]


def code_of(lines: list[dict]) -> str:
    end = terminal(lines)
    assert end["outcome"] == "failed"
    return end["error"]["code"]


def test_capabilities_then_run(tmp_path):
    in_dir, out_dir, digest = stage(tmp_path, md_config())
    lines, code = spawn_worker(in_dir, out_dir, [CAPABILITIES, run_request(digest)])
    assert code == 0
    assert lines[0]["type"] == "capabilities"
    assert lines[0]["features"] == FEATURES
    events = lines[1:]
    seqs = [line["seq"] for line in events]
    assert seqs == sorted(set(seqs))
    end = terminal(events)
    assert end["outcome"] == "succeeded"
    assert end["manifest_sha256"] == hashlib.sha256((out_dir / "manifest.json").read_bytes()).hexdigest()


def test_digest_mismatch(tmp_path):
    in_dir, out_dir, _ = stage(tmp_path, md_config())
    lines, code = spawn_worker(in_dir, out_dir, [run_request("0" * 64)])
    assert code == 0
    assert code_of(lines) == "config_digest_mismatch"
    assert not (out_dir / "manifest.json").exists()


def long_config() -> dict:
    config = md_config(steps=200_000)
    config["sampling"] = {"warmup_steps": 0, "thermo_stride": 1000, "trajectory_stride": 10_000}
    return config


def test_worker_cancels(tmp_path):
    in_dir, out_dir, digest = stage(tmp_path, long_config())
    child = subprocess.Popen(
        [str(bmat_path()), "worker", "--in", str(in_dir), "--out", str(out_dir)],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    )
    try:
        child.stdin.write(stdin_of([run_request(digest)]))
        child.stdin.close()
        for line in child.stdout:
            if json.loads(line).get("kind") == "metrics":
                break
        started = time.monotonic()
        (in_dir / "cancel").touch()
        acknowledged = None
        rest = []
        for line in child.stdout:
            event = json.loads(line)
            rest.append(event)
            if event.get("phase") == "cancelling":
                acknowledged = time.monotonic() - started
        child.wait(timeout=5)
        assert time.monotonic() - started < 5
        assert acknowledged is not None and acknowledged < 1
        assert terminal(rest)["outcome"] == "cancelled"
    finally:
        child.kill()


def test_metrics_rate(tmp_path):
    config = md_config(steps=3000)
    in_dir, out_dir, digest = stage(tmp_path, config)
    started = time.monotonic()
    lines, _ = spawn_worker(in_dir, out_dir, [run_request(digest)])
    elapsed = time.monotonic() - started
    metrics = [line for line in lines if line.get("kind") == "metrics"]
    assert 1 <= len(metrics) <= int(elapsed * 5) + 1


def test_same_artifacts_as_cli(tmp_path):
    config = md_config()
    cli = mat_common.run_bmat(bmat_path(), config, tmp_path / "cli", heavy=False)
    in_dir, out_dir, digest = stage(tmp_path / "w", config)
    spawn_worker(in_dir, out_dir, [run_request(digest)])
    worker = mat_common.read_run(out_dir)
    assert len(worker.data["artifacts"]) == 8
    assert worker.data["artifacts"] == cli.data["artifacts"]
    for artifact in worker.data["artifacts"]:
        assert (out_dir / artifact["path"]).read_bytes() == (tmp_path / "cli" / artifact["path"]).read_bytes()
    assert worker.data["summary"] == cli.data["summary"]


def test_refusals(tmp_path):
    in_dir, out_dir, digest = stage(tmp_path / "ref", md_config())
    lines, _ = spawn_worker(in_dir, out_dir, [run_request(digest, ref="../config.json")])
    assert terminal(lines)["outcome"] == "failed"

    in_dir, out_dir, digest = stage(tmp_path / "twice", md_config())
    lines, _ = spawn_worker(in_dir, out_dir, [run_request(digest), run_request(digest)])
    ends = [line for line in lines if line["type"] == "terminal"]
    assert [end["outcome"] for end in ends] == ["succeeded", "failed"]
    assert ends[1]["error"]["code"] == "unsupported_model"

    in_dir, out_dir, digest = stage(tmp_path / "input", md_config())
    (in_dir / "inputs" / "previous").mkdir(parents=True)
    (in_dir / "inputs" / "previous" / "manifest.json").write_text("{}")
    wrong = {"name": "previous", "ref": "inputs/previous/manifest.json", "sha256": "0" * 64}
    lines, _ = spawn_worker(in_dir, out_dir, [run_request(digest, inputs=[wrong])])
    assert code_of(lines) == "input_integrity"

    in_dir, out_dir, digest = stage(tmp_path / "budget", md_config())
    lines, _ = spawn_worker(in_dir, out_dir, [run_request(digest, budget=1)])
    assert code_of(lines) == "budget_exceeded"
    # Refused on the estimate: the phase that allocates the atoms is never entered, and only the log is written.
    assert [l["phase"] for l in lines if "phase" in l] == ["validate"]
    assert [f.name for f in out_dir.iterdir()] == ["diagnostics.jsonl"]

    bad = subprocess.run([str(bmat_path()), "worker", "--in", str(in_dir)], input="", capture_output=True, text=True, check=False)
    assert bad.returncode == 2


def test_analyze_and_resume(tmp_path):
    in_dir, out_dir, digest = stage(tmp_path / "long", long_config())
    child = subprocess.Popen(
        [str(bmat_path()), "worker", "--in", str(in_dir), "--out", str(out_dir)],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    )
    try:
        child.stdin.write(stdin_of([run_request(digest)]))
        child.stdin.close()
        for line in child.stdout:
            if json.loads(line).get("kind") == "metrics":
                (in_dir / "cancel").touch()
                break
        child.stdout.read()
        child.wait(timeout=30)
    finally:
        child.kill()
    previous = out_dir

    in_dir, out_dir, digest = stage(tmp_path / "resume", long_config())
    named = stage_input(in_dir, "previous", previous)
    (in_dir / "cancel").touch()
    lines, _ = spawn_worker(in_dir, out_dir, [run_request(digest, inputs=[named])])
    # Cancelled again after at least one further step: the resume itself was accepted.
    assert terminal(lines)["outcome"] == "cancelled"
    assert (out_dir / "checkpoint.bin").exists()

    source = tmp_path / "source"
    config = md_config()
    mat_common.run_bmat(bmat_path(), config, source, heavy=False)
    analyze = base_config("analyze")
    analyze["definition"] = {"kind": "rdf", "bins": 50, "r_max": config["structure"]["cell"][0] / 2}
    manifest_digest = hashlib.sha256((source / "manifest.json").read_bytes()).hexdigest()
    analyze["inputs"] = [{"name": "run", "sha256": manifest_digest}]
    in_dir, out_dir, digest = stage(tmp_path / "analyze", analyze)
    named = stage_input(in_dir, "run", source)
    lines, _ = spawn_worker(in_dir, out_dir, [run_request(digest, inputs=[named])])
    assert terminal(lines)["outcome"] == "succeeded"
    assert mat_common.read_run(out_dir).arrays["rdf"].shape == (50, 2)


def test_nonconverged_relax(tmp_path):
    in_dir, out_dir, digest = stage(tmp_path, relax_config(max_steps=1))
    lines, code = spawn_worker(in_dir, out_dir, [run_request(digest)])
    assert code == 0
    assert terminal(lines)["outcome"] == "nonconverged"


def test_refused_request_is_logged(tmp_path):
    in_dir, out_dir, _ = stage(tmp_path, md_config())
    done = subprocess.run(
        [str(bmat_path()), "worker", "--in", str(in_dir), "--out", str(out_dir)],
        input=stdin_of([run_request("0" * 64)]),
        capture_output=True,
        text=True,
        check=False,
    )
    errors = [json.loads(line) for line in done.stderr.splitlines() if '"mat.error"' in line]
    assert [e["code"] for e in errors] == ["config_digest_mismatch"]


def test_a_closed_stdout_ends_the_worker_with_a_failure(tmp_path):
    in_dir, out_dir, digest = stage(tmp_path / "pipe", md_config())
    # SIGPIPE stays ignored, so the write reports the broken pipe to the engine.
    child = subprocess.Popen(
        [str(bmat_path()), "worker", "--in", str(in_dir), "--out", str(out_dir)],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        restore_signals=False,
        text=True,
    )
    child.stdout.close()
    child.stdin.write(stdin_of([run_request(digest)]))
    child.stdin.close()
    stderr = child.stderr.read()
    assert child.wait(timeout=120) == 1
    assert "bmat worker: protocol failure" in stderr
    assert not (out_dir / "manifest.json").exists()
