"""Shared by the materials experiment scripts and their tests: run `bmat`, read its arrays, write evidence rows."""

from __future__ import annotations

import hashlib
import json
import struct
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

import rfc8785

REPO = Path(__file__).resolve().parents[3]
HEAVY = REPO / "tools" / "heavy.py"
# dtype name -> struct code
DTYPES = {"f64": "d", "f32": "f", "u32": "I", "i32": "i"}
ARCH = {"macos-arm64": "arm64", "linux-arm64": "arm64", "linux-amd64": "amd64"}


@dataclass(frozen=True)
class Array:
    name: str
    dtype: str
    shape: tuple[int, ...]
    units: str
    values: list

    def rows(self) -> list[list]:
        """The values split along the first axis."""
        if not self.shape or self.shape[0] == 0:
            return []
        size = len(self.values) // self.shape[0]
        return [self.values[i * size : (i + 1) * size] for i in range(self.shape[0])]


@dataclass(frozen=True)
class Manifest:
    data: dict
    arrays: dict[str, Array]

    def scalar(self, name: str) -> float:
        return self.data["summary"][name]["value"]


def canonical_bytes(config: dict) -> bytes:
    """RFC 8785 bytes: the exact bytes whose SHA-256 names the run."""
    return rfc8785.dumps(config)


def read_bsar(path: Path) -> Array:
    raw = path.read_bytes()
    magic, version, reserved, header_len = struct.unpack_from("<4sHHI", raw)
    if magic != b"BSAR" or version != 1 or reserved != 0:
        raise ValueError(f"not a version 1 .bsar file: {path.name}")
    start = 12 + header_len
    header = json.loads(raw[12:start])
    code = DTYPES[header["dtype"]]
    payload = raw[start:]
    count = 1
    for dim in header["shape"]:
        count *= dim
    if len(payload) != header["payload_bytes"] or len(payload) != count * struct.calcsize(code):
        raise ValueError(f"payload length does not match the header: {path.name}")
    values = list(struct.unpack(f"<{count}{code}", payload))
    return Array(header["name"], header["dtype"], tuple(header["shape"]), header["units"], values)


def read_run(out: Path) -> Manifest:
    data = json.loads((out / "manifest.json").read_bytes())
    arrays = {a["name"]: read_bsar(out / a["path"]) for a in data["artifacts"] if a["path"].endswith(".bsar")}
    return Manifest(data, arrays)


def run_bmat(bin: Path, config: dict, out: Path, heavy: bool) -> Manifest:
    """Run one config into `out`; with `heavy`, under the machine-wide lock."""
    config_path = out.parent / f"{out.name}.config.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    config_path.write_bytes(canonical_bytes(config))
    argv = [str(bin), "run", "--config", str(config_path), "--out", str(out)]
    if heavy:
        argv = [sys.executable, str(HEAVY), "--", *argv]
    done = subprocess.run(argv, capture_output=True, text=True, check=False)
    if done.returncode != 0:
        raise RuntimeError(f"bmat run exited {done.returncode}: {done.stdout.strip()} {done.stderr.strip()}")
    return read_run(out)


def bmat_version(bin: Path) -> dict:
    done = subprocess.run([str(bin), "version"], capture_output=True, text=True, check=True)
    return json.loads(done.stdout)


def arch_of(target: str) -> str:
    return ARCH[target]


def worker_digest(bin: Path) -> str:
    return "sha256:" + hashlib.sha256(bin.read_bytes()).hexdigest()


def evidence_row(gate: str, status: str, tests: list[str], observed, target, bin: Path) -> dict:
    version = bmat_version(bin)
    return {
        "gate": gate,
        "status": status,
        "tests": tests,
        "observed": observed,
        "target": target,
        "commit": version["git"],
        "workerDigests": {"bmat": worker_digest(bin)},
        "arch": arch_of(version["target"]),
    }
