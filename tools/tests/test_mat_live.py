"""`bmat worker --live` (docs/specs/2026-12-30-live-simulation.md, L1 and L2)."""

from __future__ import annotations

import json
import math
import os
import struct
import subprocess
import threading
import time
from pathlib import Path

import pytest

from test_mat_common import base_config, bmat_path, mat_common, md_config, mc_config, relax_config
from test_mat_worker import run_request, stage, stdin_of

pytestmark = pytest.mark.heavy


def decode_frame(raw: bytes) -> tuple[dict, dict[str, list[float]]]:
    """One BSLV frame: its header and its f32 arrays by name, flat."""
    magic, version, length = struct.unpack_from("<4sII", raw)
    assert (magic, version) == (b"BSLV", 1)
    assert (12 + length) % 8 == 0
    header = json.loads(raw[12 : 12 + length])
    at, arrays = 12 + length, {}
    for array in header["arrays"]:
        count = math.prod(array["shape"])
        arrays[array["name"]] = list(struct.unpack_from(f"<{count}f", raw, at))
        at += 4 * count
    assert at == len(raw) <= 2 * 1024 * 1024
    return header, arrays


def f32(x: float) -> float:
    return struct.unpack("<f", struct.pack("<f", x))[0]


def set_control(in_dir: Path, paused: bool, rate: float) -> None:
    tmp = in_dir / "live.tmp"
    tmp.write_text(json.dumps({"v": 1, "paused": paused, "steps_per_second": rate}))
    os.replace(tmp, in_dir / "live.json")


class Worker:
    """A running `bmat worker`; frames are collected as they appear."""

    def __init__(self, root: Path, config: dict, live: bool, control: tuple[bool, float] | None = None):
        self.in_dir, self.out_dir, digest = stage(root, config)
        self.live_dir = root / "live"
        self.live_dir.mkdir()
        if control is not None:
            set_control(self.in_dir, *control)
        argv = [str(bmat_path()), "worker", "--in", str(self.in_dir), "--out", str(self.out_dir)]
        if live:
            argv += ["--live", str(self.live_dir)]
        self.frames: dict[int, bytes] = {}
        self.lines: list[dict] = []
        self.process = subprocess.Popen(argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        self.process.stdin.write(stdin_of([run_request(digest)]))
        self.process.stdin.close()
        self.reader = threading.Thread(target=self._read, daemon=True)
        self.reader.start()

    def _read(self) -> None:
        for line in self.process.stdout:
            self.lines.append(json.loads(line))

    def latest(self) -> tuple[dict, dict] | None:
        try:
            raw = (self.live_dir / "frame.bin").read_bytes()
        except OSError:
            return None
        header, arrays = decode_frame(raw)
        self.frames[header["seq"]] = raw
        return header, arrays

    def wait_for_frame(self, predicate=lambda header: True, timeout: float = 20.0) -> tuple[dict, dict]:
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            got = self.latest()
            if got and predicate(got[0]):
                return got
            time.sleep(0.005)
        raise AssertionError("no such frame")

    def finish(self, timeout: float = 120.0) -> str:
        end = time.monotonic() + timeout
        while self.process.poll() is None:
            assert time.monotonic() < end, "the worker did not finish"
            self.latest()
            time.sleep(0.01)
        self.latest()
        self.reader.join()
        assert self.process.returncode == 0
        return self.lines[-1]["outcome"]


def scientific(out_dir: Path) -> dict[str, bytes]:
    """Every file of a run. None of them holds a clock time, so all are compared whole."""
    return {path.name: path.read_bytes() for path in sorted(out_dir.iterdir())}


def cube256(action: str) -> dict:
    config = base_config(action, replicas=4)
    config["model"]["cutoff"] = 2.5
    return config


def md256(steps: int) -> dict:
    return cube256("md") | {"sampler": {"kind": "nve", "dt": 0.002, "steps": steps}}


def mc256(sweeps: int) -> dict:
    moves = sweeps * 256
    config = cube256("mc") | {
        "neighbors": {"kind": "direct"},
        "sampler": {"kind": "mc_nvt", "temperature": 1.2, "moves": moves, "initial_step": 0.1, "tune_moves": True},
    }
    config["sampling"] = {"warmup_steps": moves // 2, "thermo_stride": 256, "trajectory_stride": 1024}
    return config


def relax256(max_steps: int) -> dict:
    config = cube256("relax") | {
        "sampler": {"kind": "relax", "force_tol": 1e-8, "energy_tol": 1e-12, "max_steps": max_steps}
    }
    for i, position in enumerate(config["structure"]["atoms"]["positions"]):
        position[0] += 0.12 * math.sin(i)
        position[1] += 0.12 * math.cos(3 * i)
    return config


# action -> config, steps in the live sense (MD step, sweep, minimiser step), rate for the paced run
CASES = {
    "md": (lambda: md256(120), 120, 200.0),
    "mc": (lambda: mc256(30), 30, 60.0),
    "relax": (lambda: relax256(40), 40, 80.0),
}


@pytest.mark.parametrize("action", sorted(CASES))
def test_watching_never_changes_the_result(tmp_path, action):
    make, steps, rate = CASES[action]
    config = make()

    plain = Worker(tmp_path / "plain", config, live=False)
    outcome = plain.finish()
    expected = scientific(plain.out_dir)
    assert "manifest.json" in expected
    assert not list(plain.live_dir.iterdir())

    full = Worker(tmp_path / "full", config, live=True, control=(False, 0))
    paused = Worker(tmp_path / "paused", config, live=True, control=(True, 0))
    assert full.finish() == outcome
    # Timed from its own start: beside a slower `full` run it could otherwise have ended already.
    started = time.monotonic()
    paced = Worker(tmp_path / "paced", config, live=True, control=(False, rate))
    assert paced.finish() == outcome
    assert time.monotonic() - started >= 0.8 * (steps - 1) / rate - 0.3
    paused.wait_for_frame()
    time.sleep(0.4)
    held = paused.latest()[0]
    time.sleep(0.3)
    assert paused.latest()[0]["seq"] == held["seq"], "a paused run writes no new state"
    assert held["step"] <= 1
    assert paused.process.poll() is None
    set_control(paused.in_dir, False, 0)
    assert paused.finish() == outcome

    for worker in (full, paced, paused):
        assert scientific(worker.out_dir) == expected
    assert len(paced.frames) >= 5
    for raw in paced.frames.values():
        header, arrays = decode_frame(raw)
        assert (header["kind"], header["action"], header["total"]) == ("atoms", action, steps)
        assert len(header["cell"]) == 3
        assert len(arrays["positions"]) == 3 * 256 and len(arrays["scalar"]) == 256
        assert all(0.0 <= x <= f32(header["cell"][0]) for x in arrays["positions"])
    assert paced.latest()[0]["step"] <= steps


def test_md_frames_hold_the_engine_state(tmp_path):
    worker = Worker(tmp_path, md256(100), live=True, control=(False, 100.0))
    first = worker.wait_for_frame()[0]
    worker.finish()
    header, arrays = worker.latest()
    run = mat_common.read_run(worker.out_dir)
    velocities = run.arrays["velocities_final"].values
    speeds = [f32(math.sqrt(sum(x * x for x in velocities[k : k + 3]))) for k in range(0, len(velocities), 3)]
    assert header["scalar_name"] == "speed"
    assert arrays["scalar"] == pytest.approx(speeds, rel=1e-6)
    # The stored speeds of the last frame are the live ones: same state, same definition.
    stored = run.arrays["speeds"]
    assert (stored.dtype, stored.units, stored.shape) == ("f32", "sigma/tau", (len(run.arrays["steps"].values), 256))
    assert stored.rows()[-1] == arrays["scalar"]
    assert header["step"] == 100 and header["time"] == pytest.approx(0.2)
    assert arrays["positions"] == pytest.approx([f32(x) for x in run.arrays["positions"].values[-768:]])
    assert sorted(header["values"]) == ["kinetic", "potential", "pressure", "temperature", "total"]
    last_row = run.arrays["thermo"].rows()[-1]
    assert header["values"]["total"] == pytest.approx(last_row[4])
    assert min(worker.frames) == first["seq"] == 1


def test_mc_and_relax_frames_hold_the_engine_state(tmp_path):
    mc = Worker(tmp_path / "mc", mc256(20), live=True)
    mc.finish()
    header, arrays = mc.latest()
    assert header["scalar_name"] == "energy" and "time" not in header
    assert sum(arrays["scalar"]) == pytest.approx(header["values"]["potential"], rel=1e-5)
    assert sorted(header["values"]) == ["acceptance", "potential", "pressure", "temperature"]

    relax = Worker(tmp_path / "relax", relax256(30), live=True)
    relax.finish()
    header, arrays = relax.latest()
    run = mat_common.read_run(relax.out_dir)
    assert header["scalar_name"] == "force"
    assert arrays["positions"] == pytest.approx([f32(x) for x in run.arrays["positions"].values])
    assert max(arrays["scalar"]) == pytest.approx(header["values"]["max_force"], rel=1e-6)


@pytest.mark.parametrize("action", sorted(CASES))
def test_cancel_while_paused_stops_within_300_ms(tmp_path, action):
    make, _, _ = CASES[action]
    worker = Worker(tmp_path, make(), live=True, control=(True, 0))
    worker.wait_for_frame()
    time.sleep(0.5)
    assert worker.process.poll() is None
    started = time.monotonic()
    (worker.in_dir / "cancel").touch()
    worker.process.wait(timeout=10)
    assert time.monotonic() - started < 0.3
    assert worker.finish() == "cancelled"


def test_read_only_live_folder_does_not_fail_the_run(tmp_path):
    in_dir, out_dir, digest = stage(tmp_path, md256(50))
    live_dir = tmp_path / "live"
    live_dir.mkdir()
    live_dir.chmod(0o500)
    try:
        done = subprocess.run(
            [str(bmat_path()), "worker", "--in", str(in_dir), "--out", str(out_dir), "--live", str(live_dir)],
            input=stdin_of([run_request(digest)]),
            capture_output=True,
            text=True,
            check=False,
        )
        assert done.returncode == 0
        assert json.loads(done.stdout.splitlines()[-1])["outcome"] == "succeeded"
        assert not list(live_dir.iterdir())
    finally:
        live_dir.chmod(0o700)


def seconds(root: Path, config: dict, live: bool) -> float:
    in_dir, out_dir, digest = stage(root, config)
    live_dir = root / "live"
    live_dir.mkdir()
    argv = [str(bmat_path()), "worker", "--in", str(in_dir), "--out", str(out_dir)]
    argv += ["--live", str(live_dir)] if live else []
    started = time.perf_counter()
    subprocess.run(argv, input=stdin_of([run_request(digest)]), capture_output=True, text=True, check=True)
    return time.perf_counter() - started


@pytest.mark.timing
@pytest.mark.parametrize("action", ["md", "mc"])
def test_full_speed_overhead_is_below_five_percent(tmp_path, action):
    """Best run of each kind, the two kinds taking turns so that a busy spell slows both.

    The best time only falls as repeats are added, so sampling stops at the first ratio under the
    limit; a real overhead stays above it however long it runs.
    """
    config = md256(4000) if action == "md" else mc256(600)
    best = {False: math.inf, True: math.inf}
    for i in range(20):
        # Alternate which kind goes first.
        for live in ((False, True) if i % 2 == 0 else (True, False)):
            best[live] = min(best[live], seconds(tmp_path / f"{i}-{int(live)}", config, live))
        if i >= 4 and best[True] / best[False] < 1.05:
            break
    ratio = best[True] / best[False]
    print(f"{action}: plain {best[False]:.3f} s, live {best[True]:.3f} s, ratio {ratio:.3f} after {i + 1} pairs")
    assert ratio < 1.05
