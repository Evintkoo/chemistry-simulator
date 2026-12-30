"""`mat_common`, plus the config builders and the binary lookup the other `bmat` tests share."""

from __future__ import annotations

import hashlib
import platform
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "tools" / "experiments" / "mat"))

import mat_common  # noqa: E402


def host_target() -> str:
    machine = platform.machine().lower()
    if sys.platform == "darwin":
        return "macos-arm64"
    return "linux-arm64" if machine in ("aarch64", "arm64") else "linux-amd64"


def bmat_path() -> Path:
    path = REPO / "dist" / "bin" / host_target() / "bmat"
    if not path.is_file():
        pytest.fail(f"missing {path.relative_to(REPO)}: build it with tools/build.py bmat")
    return path


def fcc_structure(replicas: int, density: float, mass: float = 1.0) -> dict:
    edge = (4.0 / density) ** (1.0 / 3.0)
    basis = [(0.0, 0.0, 0.0), (0.0, 0.5, 0.5), (0.5, 0.0, 0.5), (0.5, 0.5, 0.0)]
    positions = [
        [(ix + bx) * edge, (iy + by) * edge, (iz + bz) * edge]
        for ix in range(replicas)
        for iy in range(replicas)
        for iz in range(replicas)
        for bx, by, bz in basis
    ]
    n = len(positions)
    return {
        "schema": "structure.materials/1",
        "cell": [replicas * edge] * 3,
        "species": ["A"],
        "mass": mass,
        "atoms": {
            "ids": list(range(1, n + 1)),
            "species_index": [0] * n,
            "positions": positions,
            "images": [[0, 0, 0] for _ in range(n)],
        },
        "provenance": {"kind": "lattice", "params": {}, "parent_sha256": None},
    }


def base_config(action: str, replicas: int = 3, density: float = 0.8) -> dict:
    return {
        "schema_version": "1.0",
        "edition": "materials",
        "action": action,
        "units": "lj_reduced",
        "seed": 123456,
        "structure": fcc_structure(replicas, density),
        "model": {"kind": "lj_12_6", "sigma": 1.0, "epsilon": 1.0, "cutoff": 2.0, "cutoff_mode": "force_shift"},
        "neighbors": {"kind": "verlet", "skin": 0.3},
        "initial_temperature": 1.2,
        "remove_com": True,
        "sampling": {"warmup_steps": 0, "thermo_stride": 10, "trajectory_stride": 50},
        "execution": {"backend": "scalar", "threads": 1, "memory_budget_mib": 2048},
    }


def md_config(steps: int = 100, dt: float = 0.002) -> dict:
    return base_config("md") | {"sampler": {"kind": "nve", "dt": dt, "steps": steps}}


def mc_config(moves: int = 2000) -> dict:
    config = base_config("mc") | {
        "neighbors": {"kind": "direct"},
        "sampler": {"kind": "mc_nvt", "temperature": 1.2, "moves": moves, "initial_step": 0.1, "tune_moves": True},
    }
    config["sampling"] = {"warmup_steps": moves // 2, "thermo_stride": 100, "trajectory_stride": 500}
    return config


def relax_config(max_steps: int, force_tol: float = 1e-6) -> dict:
    config = base_config("relax") | {
        "sampler": {"kind": "relax", "force_tol": force_tol, "energy_tol": 1e-10, "max_steps": max_steps}
    }
    # Displace one atom so that there is something to relax.
    config["structure"]["atoms"]["positions"][0] = [0.2, 0.1, 0.05]
    return config


def test_canonical_bytes_are_stable():
    first = mat_common.canonical_bytes({"b": 1.0, "a": [2, 0.5]})
    assert first == mat_common.canonical_bytes({"a": [2, 0.5], "b": 1.0})
    assert first == b'{"a":[2,0.5],"b":1}'


def test_arch_of():
    assert mat_common.arch_of("macos-arm64") == "arm64"
    assert mat_common.arch_of("linux-arm64") == "arm64"
    assert mat_common.arch_of("linux-amd64") == "amd64"


@pytest.mark.heavy
def test_bsar_round_trip_against_real_run(tmp_path):
    config = md_config(steps=100)
    manifest = mat_common.run_bmat(bmat_path(), config, tmp_path / "run", heavy=False)
    positions = manifest.arrays["positions"]
    assert positions.shape == (2, 108, 3)
    assert positions.units == "sigma"
    assert len(positions.values) == 2 * 108 * 3
    assert len(positions.rows()) == 2
    assert manifest.arrays["steps"].values == [50, 100]
    edge = config["structure"]["cell"][0]
    assert all(0.0 <= x < edge for x in positions.values)
    by_name = {a["name"]: a for a in manifest.data["artifacts"]}
    raw = (tmp_path / "run" / by_name["positions"]["path"]).read_bytes()
    assert by_name["positions"]["sha256"] == hashlib.sha256(raw).hexdigest()
    assert manifest.scalar("cell_x") == edge


@pytest.mark.heavy
def test_evidence_row_digest_is_the_binary_hash():
    binary = bmat_path()
    row = mat_common.evidence_row("M-G07", "pass", ["t"], 1.0, 2.0, binary)
    assert row["workerDigests"] == {"bmat": "sha256:" + hashlib.sha256(binary.read_bytes()).hexdigest()}
    assert row["arch"] == mat_common.arch_of(host_target())
    assert row["commit"] == mat_common.bmat_version(binary)["git"]
    assert (row["gate"], row["status"], row["tests"], row["observed"], row["target"]) == ("M-G07", "pass", ["t"], 1.0, 2.0)
