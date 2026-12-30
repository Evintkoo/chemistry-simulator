"""bsim_read.py as a real `python -I` process on files written here with struct."""
from __future__ import annotations

import base64
import hashlib
import json
import struct
import subprocess
import sys
from pathlib import Path

import pytest

READER = Path(__file__).resolve().parent / "bsim_read.py"
VALUES = struct.pack("<6d", 0.0, 1.5, -2.0, 3.25, 4.0, 5.0)


def bsar(payload: bytes = VALUES, shape=(2, 3), magic=b"BSAR", version=1, pad=True, stated=None) -> bytes:
    header = json.dumps({"name": "positions", "dtype": "f64", "shape": list(shape), "units": "sigma",
                         "payload_bytes": len(payload) if stated is None else stated}).encode()
    if pad:
        header += b" " * (-(12 + len(header)) % 64)
    elif (12 + len(header)) % 64 == 0:
        header += b" "
    return magic + struct.pack("<HHI", version, 0, len(header)) + header + payload


def run(*args: object) -> subprocess.CompletedProcess:
    return subprocess.run([sys.executable, "-I", str(READER), *map(str, args)], capture_output=True, encoding="utf-8")


def test_array_accepts_a_written_file(tmp_path):
    (tmp_path / "a.bsar").write_bytes(bsar())
    done = run("array", tmp_path / "a.bsar")
    assert done.returncode == 0, done.stderr
    out = json.loads(done.stdout)
    assert out["header"]["shape"] == [2, 3]
    assert base64.b64decode(out["payload"]) == VALUES


@pytest.mark.parametrize(("data", "message"), [
    (bsar(magic=b"BSAX"), "bad magic"),
    (bsar(version=2), "bad version"),
    (bsar(pad=False), "bad padding"),
    (bsar(payload=VALUES[:-8], stated=48), "payload is 40 bytes"),
    (bsar(shape=(3, 3)), "shape needs 72"),
])
def test_array_rejects(tmp_path, data, message):
    (tmp_path / "a.bsar").write_bytes(data)
    done = run("array", tmp_path / "a.bsar")
    assert done.returncode == 1
    assert message in done.stderr


def stored(directory: Path, entries: list[tuple[str, bytes]]) -> None:
    artifacts = []
    for name, data in entries:
        (directory / name).write_bytes(data)
        artifacts.append({"path": name, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()})
    (directory / "manifest.json").write_text(json.dumps({"artifacts": artifacts}), encoding="utf-8")


def test_manifest_accepts_listed_files(tmp_path):
    stored(tmp_path, [("a.bsar", b"abc"), ("b.jsonl", b"{}\n")])
    done = run("manifest", tmp_path)
    assert done.returncode == 0, done.stderr
    assert done.stdout == "2 files match\n"


@pytest.mark.parametrize(("name", "change", "message"), [
    ("manifest_rejects_flipped_byte", lambda f: f.write_bytes(b"abd"), "sha256 differs"),
    ("wrong_size", lambda f: f.write_bytes(b"abcd"), "4 bytes, manifest says 3"),
    ("missing_file", lambda f: f.unlink(), "missing"),
])
def test_manifest_rejects(tmp_path, name, change, message):
    stored(tmp_path, [("a.bsar", b"abc")])
    change(tmp_path / "a.bsar")
    done = run("manifest", tmp_path)
    assert done.returncode == 1, name
    assert "a.bsar" in done.stderr and message in done.stderr


def test_manifest_rejects_empty_artifacts(tmp_path):
    stored(tmp_path, [])
    done = run("manifest", tmp_path)
    assert done.returncode == 1
    assert "manifest.json: lists no artifacts" in done.stderr


def test_unknown_command_exits_2(tmp_path):
    assert run("list", tmp_path).returncode == 2
