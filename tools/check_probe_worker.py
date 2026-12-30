"""Judge the probe worker's Lennard-Jones numbers against the formula, without Blood or TypeScript.

    python3 tools/check_probe_worker.py [--binary PATH]

Runs the real worker, reads `forces.bsar` with `struct` alone and compares forces and energy with
the formula evaluated here (FR-1.8). Exit 0 when all match, 1 when not, 2 without a binary.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

import check_probes

REPO = Path(__file__).resolve().parents[1]
RTOL = 1e-12
ATOL_ZERO = 1e-15
RUN_TIMEOUT_S = 60
CASES = {
    "on_axis": [[0.0, 0.0, 0.0], [1.5, 0.0, 0.0]],
    "off_axis": [[0.0, 0.0, 0.0], [0.9, -0.8, 0.6]],
}


def config(positions: list, **changes) -> dict:
    base = {
        "schema_version": "1.0", "edition": "probe", "action": "lj_pair", "units": "lj_reduced",
        "seed": 1,
        "model": {"sigma": 1.0, "epsilon": 1.0, "cutoff": 2.5, "cutoff_mode": "force_shift"},
        "positions": positions, "hold_ms": 0, "finish": "succeeded", "extra_artifact_bytes": 0,
    }
    return {**base, **changes}


def analytic(cfg: dict) -> tuple[float, list[float]]:
    """Energy and the six force components (atom 0, then atom 1)."""
    m = cfg["model"]
    sigma, eps, rc, mode = m["sigma"], m["epsilon"], m["cutoff"], m["cutoff_mode"]
    d = [a - b for a, b in zip(*cfg["positions"])]
    r = math.sqrt(sum(x * x for x in d))
    if r >= rc:
        return 0.0, [0.0] * 6

    def u(x: float) -> float:
        return 4 * eps * ((sigma / x) ** 12 - (sigma / x) ** 6)

    def du(x: float) -> float:
        return -24 * eps * (2 * (sigma / x) ** 12 - (sigma / x) ** 6) / x

    energy, slope = u(r), du(r)
    if mode in ("energy_shift", "force_shift"):
        energy -= u(rc)
    if mode == "force_shift":
        energy -= (r - rc) * du(rc)
        slope -= du(rc)
    on_0 = [-slope * x / r for x in d]
    return energy, on_0 + [-f for f in on_0]


def read_bsar_f64(path: Path) -> tuple[dict, list[float]]:
    data = path.read_bytes()
    magic, version, reserved, header_len = struct.unpack_from("<4sHHI", data)
    start = 12 + header_len
    if (magic, version, reserved) != (b"BSAR", 1, 0) or start % 64 != 0:
        raise ValueError(f"{path.name}: bad prefix")
    header = json.loads(data[12:start])
    count = math.prod(header["shape"])
    if header["dtype"] != "f64" or len(data) != start + 8 * count:
        raise ValueError(f"{path.name}: header does not describe the payload")
    return header, list(struct.unpack_from(f"<{count}d", data, start))


def request(config_bytes: bytes, inputs: tuple = (), budget_mib: int = 64) -> bytes:
    line = {"protocol": "1.0", "type": "request", "request_id": "r2", "action": "run",
            "job_id": "j", "attempt_id": "a", "config_ref": "config.json",
            "config_sha256": hashlib.sha256(config_bytes).hexdigest(), "inputs": list(inputs),
            "memory_budget_mib": budget_mib}
    return (json.dumps(line) + "\n").encode()


def prepare(root: Path, cfg: dict) -> tuple[Path, Path, bytes]:
    """`in/config.json` and an empty `out` under root; returns both and the request line."""
    in_dir, out_dir = root / "in", root / "out"
    in_dir.mkdir(parents=True)
    out_dir.mkdir()
    data = json.dumps(cfg).encode()
    (in_dir / "config.json").write_bytes(data)
    return in_dir, out_dir, request(data)


def worker_argv(binary: Path, in_dir: Path, out_dir: Path) -> list[str]:
    return [str(binary), "worker", "--in", str(in_dir), "--out", str(out_dir)]


def run_worker(binary: Path, root: Path, cfg: dict) -> tuple[subprocess.CompletedProcess, Path]:
    in_dir, out_dir, line = prepare(root, cfg)
    done = subprocess.run(worker_argv(binary, in_dir, out_dir), input=line, capture_output=True,
                          timeout=RUN_TIMEOUT_S, check=False)
    return done, out_dir


def close(got: float, want: float) -> bool:
    return abs(got - want) <= (ATOL_ZERO if want == 0.0 else RTOL * abs(want))


def judge(cfg: dict, forces: list[float], energy: float) -> list[str]:
    """The components that miss the formula; empty when all match."""
    want_energy, want_forces = analytic(cfg)
    if len(forces) != 6:
        return [f"{len(forces)} force components"]
    wrong = [f"force[{i}] {got!r} != {want!r}"
             for i, (got, want) in enumerate(zip(forces, want_forces)) if not close(got, want)]
    if not close(energy, want_energy):
        wrong.append(f"energy {energy!r} != {want_energy!r}")
    return wrong


def check_case(binary: Path, root: Path, cfg: dict) -> list[str]:
    done, out_dir = run_worker(binary, root, cfg)
    if done.returncode != 0:
        return [f"worker exit {done.returncode}"]
    try:
        _, forces = read_bsar_f64(out_dir / "forces.bsar")
        manifest = json.loads((out_dir / "manifest.json").read_text(encoding="utf-8"))
        energy = manifest["summary"]["energy_total"]["value"]
    except (OSError, ValueError, KeyError, struct.error) as error:
        return [repr(error)]
    return judge(cfg, forces, energy)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--binary", type=Path)
    args = parser.parse_args(argv)
    binary = args.binary or REPO / "dist" / "bin" / check_probes.host_target() / "blood-probe"
    if not binary.is_file():
        print(f"check_probe_worker: {binary} does not exist; build it first", file=sys.stderr)
        return 2
    failed = False
    with tempfile.TemporaryDirectory(prefix="bstudio-worker-") as work:
        for name, positions in CASES.items():
            wrong = check_case(binary.resolve(), Path(work) / name, config(positions))
            print(f"probe worker: {name} {'FAIL ' + '; '.join(wrong) if wrong else 'PASS'}")
            failed = failed or bool(wrong)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
