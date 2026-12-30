"""`bqchem worker --live` as a real process: watching a run never changes it."""

from __future__ import annotations

import json
import os
import struct
import subprocess
import threading
import time

import pytest

from test_mat_common import REPO
from test_qc_basis import bqchem_path
from test_qc_worker import staged

pytestmark = pytest.mark.heavy


def water() -> dict:
    return json.loads((REPO / "fixtures" / "analytic" / "quantum" / "h2o-sto3g.json").read_bytes())


def control(in_dir, paused: bool, rate: float) -> None:
    tmp = in_dir / "live.json.tmp"
    tmp.write_text(json.dumps({"v": 1, "paused": paused, "steps_per_second": rate}))
    tmp.replace(in_dir / "live.json")


class Run:
    def __init__(self, tmp_path, name: str, live: bool = True, paused: bool = False, rate: float = 0):
        self.in_dir, self.out_dir, request = staged(tmp_path, water(), name)
        self.live = tmp_path / name / "live"
        self.live.mkdir()
        if live:
            control(self.in_dir, paused, rate)
        arguments = ["worker", "--in", str(self.in_dir), "--out", str(self.out_dir)]
        if live:
            arguments += ["--live", str(self.live)]
        self.process = subprocess.Popen(
            [str(bqchem_path()), *arguments], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        )
        self.process.stdin.write(request)
        self.process.stdin.close()
        self.watchdog = threading.Timer(60, self.process.kill)
        self.watchdog.start()

    def frame(self) -> dict | None:
        try:
            raw = (self.live / "frame.bin").read_bytes()
        except FileNotFoundError:
            return None
        length = struct.unpack_from("<I", raw, 8)[0]
        assert raw[:4] == b"BSLV" and struct.unpack_from("<I", raw, 4)[0] == 1 and (12 + length) % 8 == 0
        header = json.loads(raw[12:12 + length])
        nx, ny, nz = header["arrays"][0]["shape"]
        assert len(raw) == 12 + length + 4 * nx * ny * nz and max(nx, ny, nz) <= 40
        return header

    def wait_for_frame(self) -> dict:
        deadline = time.monotonic() + 20
        while time.monotonic() < deadline:
            if (header := self.frame()) is not None:
                return header
            time.sleep(0.01)
        raise AssertionError("no frame")

    def finish(self) -> dict:
        lines = [json.loads(line) for line in self.process.stdout]
        assert self.process.wait(timeout=10) == 0
        self.watchdog.cancel()
        return lines[-1]

    def science(self) -> dict:
        """Everything scientific the run stored; diagnostics carry wall-clock times."""
        manifest = json.loads((self.out_dir / "manifest.json").read_text())
        arrays = {p.name: p.read_bytes() for p in sorted(self.out_dir.glob("*.bsar"))}
        digests = [(a["name"], a["sha256"]) for a in manifest["artifacts"] if a["name"] != "diagnostics"]
        return {"arrays": arrays, "digests": digests, "summary": manifest["summary"], "outcome": manifest["outcome"]}


def test_watched_paced_and_paused_runs_store_the_same_science(tmp_path):
    plain = Run(tmp_path, "plain", live=False)
    assert plain.finish()["outcome"] == "succeeded"

    paced = Run(tmp_path, "paced", rate=20)
    started = time.monotonic()
    assert paced.finish()["outcome"] == "succeeded"
    iterations = int(plain.science()["summary"]["iterations"]["value"])
    assert time.monotonic() - started >= (iterations - 1) / 20

    paused = Run(tmp_path, "paused", paused=True)
    assert paused.wait_for_frame()["step"] == 0
    time.sleep(0.5)
    assert paused.process.poll() is None and paused.frame()["step"] == 0
    control(paused.in_dir, False, 0)
    assert paused.finish()["outcome"] == "succeeded"

    assert paced.science() == plain.science()
    assert paused.science() == plain.science()
    last = paced.frame()
    assert last["step"] == iterations
    assert last["values"]["e_total"] == plain.science()["summary"]["e_total"]["value"]
    assert [a["z"] for a in last["atoms"]] == [8, 1, 1]


def test_cancel_while_paused_ends_within_300_ms(tmp_path):
    run = Run(tmp_path, "cancel", paused=True)
    run.wait_for_frame()
    time.sleep(0.3)
    (run.in_dir / "cancel").write_bytes(b"")
    cancelled_at = time.monotonic()
    last = run.finish()
    assert last["type"] == "terminal" and last["outcome"] == "cancelled"
    assert time.monotonic() - cancelled_at <= 0.3


def test_a_read_only_live_folder_does_not_fail_the_run(tmp_path):
    in_dir, out_dir, request = staged(tmp_path, water())
    live = tmp_path / "locked"
    live.mkdir()
    os.chmod(live, 0o500)
    try:
        done = subprocess.run(
            [str(bqchem_path()), "worker", "--in", str(in_dir), "--out", str(out_dir), "--live", str(live)],
            input=request, capture_output=True, check=False, timeout=60,
        )
        assert done.returncode == 0
        assert json.loads(done.stdout.splitlines()[-1])["outcome"] == "succeeded"
        assert list(live.iterdir()) == []
    finally:
        os.chmod(live, 0o700)
