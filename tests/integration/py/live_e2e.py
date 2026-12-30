"""Live runs end to end against a running dev stack (docs/specs/2026-12-30-live-simulation.md), standard library only.

    python3 tests/integration/py/live_e2e.py [--plan 06] [--only stream,control,...]

Prints what it measured as JSON lines and exits 1 when a check fails. Never point it at the demo stack.
"""
from __future__ import annotations

import argparse
import http.client
import json
import random
import struct
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
TERMINAL = ("succeeded", "failed", "cancelled", "interrupted", "nonconverged")
FAILURES: list[str] = []


def report(name: str, **values: object) -> None:
    print(json.dumps({"measure": name, **values}), flush=True)


def check(ok: bool, what: str) -> None:
    if not ok:
        FAILURES.append(what)
        print(json.dumps({"FAILED": what}), flush=True)


class Api:
    def __init__(self, plan: str) -> None:
        self.plan = plan
        self.base = f"http://localhost:{8080 + int(plan)}"

    def request(self, method: str, path: str, body: object = None, key: str | None = None, timeout: float = 30):
        headers = {"Origin": self.base}
        if body is not None:
            headers["Content-Type"] = "application/json"
        if key is not None:
            headers["Idempotency-Key"] = key
        data = None if body is None else json.dumps(body).encode()
        request = urllib.request.Request(f"{self.base}/api/v1{path}", data=data, headers=headers, method=method)
        return urllib.request.urlopen(request, timeout=timeout)

    def call(self, method: str, path: str, body: object = None, key: str | None = None) -> object:
        with self.request(method, path, body, key) as reply:
            raw = reply.read()
        return json.loads(raw) if raw else None

    def attempt(self, attempt_id: str) -> dict:
        return self.call("GET", f"/attempts/{attempt_id}")

    def control(self, attempt_id: str, paused: bool, rate: float) -> None:
        self.call("PUT", f"/attempts/{attempt_id}/live-control", {"paused": paused, "stepsPerSecond": rate})

    def wait(self, attempt_id: str, states=TERMINAL, timeout: float = 180) -> dict:
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            try:
                snapshot = self.attempt(attempt_id)
                if snapshot["state"] in states:
                    return snapshot
            except (urllib.error.URLError, OSError):
                pass  # the app may be restarting
            time.sleep(0.05)
        raise RuntimeError(f"{attempt_id} did not reach {states}")

    def engine(self, *argv: str) -> str:
        done = subprocess.run(["docker", "compose", "-p", f"bstudio-{self.plan}", "exec", "-T", "engine", *argv],
                              cwd=ROOT, capture_output=True, text=True, timeout=60,
                              env=_compose_env(self.plan))
        return done.stdout

    def stack(self, *argv: str) -> None:
        subprocess.run([sys.executable, "tests/integration/stack.py", *argv, "--plan", self.plan],
                       cwd=ROOT, check=True, capture_output=True, timeout=300)


def _compose_env(plan: str) -> dict[str, str]:
    import os
    values = dict(os.environ)
    for line in (ROOT / ".dev" / f"plan-{plan}" / "env").read_text().splitlines():
        if "=" in line:
            key, value = line.split("=", 1)
            values[key] = value
    return values


class Watcher(threading.Thread):
    """Reads the live stream as the browser does: it reconnects until the end message or a refusal."""

    def __init__(self, api: Api, attempt_id: str) -> None:
        super().__init__(daemon=True)
        self.api, self.attempt_id = api, attempt_id
        self.frames: list[tuple[float, dict, int]] = []
        self.controls: list[tuple[float, dict]] = []
        self.heartbeats = 0
        self.lost = 0  # streams that stopped without the end message
        self.clean_losses = 0  # ... of those, closed as if complete
        self.ended: float | None = None
        self.status: int | None = None
        self._closed = threading.Event()
        self.opened = time.monotonic()
        self.start()

    def run(self) -> None:
        while not self._closed.is_set():
            try:
                with self.api.request("GET", f"/attempts/{self.attempt_id}/live", timeout=10) as reply:
                    self.status = reply.status
                    if self._read(reply):
                        break
                    if self._closed.is_set():
                        break
                    self.lost += 1
                    self.clean_losses += 1
            except urllib.error.HTTPError as error:
                self.status = error.code
                if error.code != 429 and error.code < 500:
                    break
            except (urllib.error.URLError, OSError, http.client.HTTPException):
                self.lost += 1
            time.sleep(0.2)
        self.ended = time.monotonic()

    def _read(self, reply) -> bool:
        """True at the end message."""
        while not self._closed.is_set():
            head = reply.read(4)
            if len(head) < 4:
                return False
            length = struct.unpack("<I", head)[0]
            if length == 0xFFFFFFFF:
                return True
            if length == 0:
                self.heartbeats += 1
                continue
            frame = reply.read(length)
            if len(frame) < length:
                return False
            if frame[:1] == b"{":
                self.controls.append((time.monotonic(), json.loads(frame)))
                continue
            header_length = struct.unpack_from("<I", frame, 8)[0]
            assert frame[:4] == b"BSLV" and struct.unpack_from("<I", frame, 4)[0] == 1
            header = json.loads(frame[12:12 + header_length])
            floats = sum(_size(a["shape"]) for a in header["arrays"])
            assert 12 + header_length + 4 * floats == length
            self.frames.append((time.monotonic(), header, length))
        return False

    def close(self) -> None:
        self._closed.set()
        self.join(timeout=5)

    def wait_frames(self, count: int, timeout: float = 30) -> bool:
        end = time.monotonic() + timeout
        while len(self.frames) < count and time.monotonic() < end and self.ended is None:
            time.sleep(0.01)
        return len(self.frames) >= count

    def steps(self) -> list[tuple[float, int]]:
        return [(at, header["step"]) for at, header, _ in self.frames]


def _size(shape: list[int]) -> int:
    n = 1
    for d in shape:
        n *= d
    return n


# --- recipes -----------------------------------------------------------------------------------------------------

EXECUTION = {"backend": "scalar", "threads": 1, "memory_budget_mib": 1024}


def fcc(cells: int, density: float, jitter: float = 0.0) -> dict:
    edge = (4 / density) ** (1 / 3)
    rng = random.Random(1)
    positions = []
    for x in range(cells):
        for y in range(cells):
            for z in range(cells):
                for bx, by, bz in ((0, 0, 0), (0.5, 0.5, 0), (0.5, 0, 0.5), (0, 0.5, 0.5)):
                    positions.append([((v + b) * edge + jitter * rng.uniform(-1, 1)) % (cells * edge)
                                      for v, b in ((x, bx), (y, by), (z, bz))])
    n = len(positions)
    return {"schema": "structure.materials/1", "cell": [cells * edge] * 3, "species": ["A"], "mass": 1,
            "atoms": {"ids": list(range(1, n + 1)), "species_index": [0] * n, "positions": positions,
                      "images": [[0, 0, 0]] * n},
            "provenance": {"kind": "lattice", "params": {}, "parent_sha256": None}}


def lj(sampler: dict, neighbors: dict, warmup: int, thermo: int, trajectory: int, temperature: float = 1.2,
       remove_com: bool = True) -> dict:
    return {"model": {"kind": "lj_12_6", "sigma": 1, "epsilon": 1, "cutoff": 2.5, "cutoff_mode": "force_shift"},
            "neighbors": neighbors, "initial_temperature": temperature, "remove_com": remove_com, "sampler": sampler,
            "sampling": {"warmup_steps": warmup, "thermo_stride": thermo, "trajectory_stride": trajectory},
            "execution": EXECUTION}


def md(steps: int) -> tuple[str, dict, str, dict]:
    stride = max(100, steps // 100)
    return ("materials", fcc(4, 0.8), "md",
            lj({"kind": "nve", "dt": 0.002, "steps": steps}, {"kind": "verlet", "skin": 0.3}, 0, max(10, steps // 1000),
               stride))


def mc(sweeps: int) -> tuple[str, dict, str, dict]:
    moves = sweeps * 256
    return ("materials", fcc(4, 0.6), "mc",
            lj({"kind": "mc_nvt", "temperature": 1.2, "moves": moves, "initial_step": 0.1, "tune_moves": True},
               {"kind": "direct"}, moves // 4, 256, max(2560, moves // 100), remove_com=False))


def relax() -> tuple[str, dict, str, dict]:
    return ("materials", fcc(4, 0.8442, jitter=0.15), "relax",
            lj({"kind": "relax", "force_tol": 1e-8, "energy_tol": 1e-14, "max_steps": 2000},
               {"kind": "verlet", "skin": 0.3}, 0, 10, 100))


def water(basis: str) -> tuple[str, dict, str, dict]:
    atoms = [(8, 0, 0, 0.2217), (1, 0, 1.4309, -0.8867), (1, 0, -1.4309, -0.8867)]
    structure = {"schema": "structure.quantum/1", "charge": 0, "multiplicity": 1,
                 "atoms": [{"id": i + 1, "z": z, "xyz_bohr": [x, y, w]} for i, (z, x, y, w) in enumerate(atoms)]}
    return ("quantum", structure, "scf",
            {"basis": {"name": basis}, "method": "rhf",
             "scf": {"guess": "core", "energy_tol_hartree": 1e-10, "density_rms_tol": 1e-8, "residual_tol": 1e-8,
                     "max_iterations": 100, "damping": 0, "diis": False},
             "integrals": {"provider": "dense", "screening_threshold": 0},
             "algebra": {"backend": "pure", "overlap_eigenvalue_threshold": 1e-8}, "execution": EXECUTION})


def recipe(api: Api, spec: tuple[str, dict, str, dict]) -> tuple[str, str]:
    edition, structure, action, parameters = spec
    project = api.call("POST", "/projects", {"name": f"live e2e {action}", "edition": edition})["id"]
    revision = api.call("POST", f"/projects/{project}/structures",
                        {"source": "inline", "structure": structure, "parentId": None})["id"]
    made = api.call("POST", f"/projects/{project}/recipes",
                    {"structureId": revision, "action": action, "seed": 1, "parameters": parameters, "inputs": []})
    return project, made["id"]


def submit(api: Api, made: tuple[str, str], live: bool) -> str:
    project, recipe_id = made
    body = {"recipeId": recipe_id, "live": True} if live else {"recipeId": recipe_id}
    return api.call("POST", f"/projects/{project}/jobs", body, key=str(uuid.uuid4()))["attempt"]["id"]


def hashes(api: Api, attempt_id: str) -> dict[str, str]:
    return {a["name"]: a["sha256"] for a in api.call("GET", f"/attempts/{attempt_id}/artifacts")["artifacts"]}


def timeless(api: Api, attempt_id: str, name: str) -> object:
    """A file that carries clock readings (the SCF diagnostics log), and the manifest that hashes it, without them."""
    listed = api.call("GET", f"/attempts/{attempt_id}/artifacts")["artifacts"]
    artifact = next(a for a in listed if a["name"] == name)
    with api.request("GET", f"/artifacts/{artifact['id']}/data") as reply:
        text = reply.read().decode()
    if name == "manifest.json":
        manifest = json.loads(text)
        for entry in manifest["artifacts"]:
            if entry["path"] == "diagnostics.jsonl":
                del entry["sha256"], entry["bytes"]
        return manifest
    return [{k: v for k, v in json.loads(line).items() if k not in ("ts", "wall_ms")} for line in text.splitlines()]


def cancel(api: Api, attempt_id: str) -> float:
    began = time.monotonic()
    api.call("POST", f"/attempts/{attempt_id}/cancel")
    api.wait(attempt_id)
    return time.monotonic() - began


def live_files(api: Api) -> list[str]:
    return api.engine("sh", "-c", "ls -A /data/live 2>/dev/null").split()


# --- checks ------------------------------------------------------------------------------------------------------

def stream(api: Api) -> None:
    """A live run of each kind: time to the first frame, frame rate, bytes, and it ends by itself."""
    for name, spec in (("md", md(6000)), ("mc", mc(300)), ("relax", relax()), ("scf", water("6-31g"))):
        made = recipe(api, spec)
        began = time.monotonic()
        attempt = submit(api, made, True)
        watcher = Watcher(api, attempt)
        final = api.wait(attempt)
        watcher.join(timeout=15)
        check(final["state"] == "succeeded", f"{name} ended {final['state']} {final['errorCode']}")
        check(watcher.ended is not None, f"{name}: the stream did not end with the run")
        check(len(watcher.frames) >= 2, f"{name}: {len(watcher.frames)} frames")
        if not watcher.frames:
            continue
        first, last = watcher.frames[0][0], watcher.frames[-1][0]
        sizes = [size for _, _, size in watcher.frames]
        report(f"stream {name}", first_frame_s=round(first - began, 2), frames=len(sizes),
               seconds=round(last - first, 2), fps=round((len(sizes) - 1) / max(last - first, 1e-9), 1),
               frame_bytes=sizes[-1], total_bytes=sum(sizes), first_step=watcher.frames[0][1]["step"],
               last_step=watcher.frames[-1][1]["step"], kind=watcher.frames[-1][1]["kind"])


def rate_after(watcher: Watcher, since: float, low: float, high: float, window: int = 3) -> float | None:
    """Seconds from `since` until the steps of `window` frames after it run at a rate between `low` and `high`."""
    steps = [(at, step) for at, step in watcher.steps() if at >= since]
    for i in range(len(steps) - window):
        dt = steps[i + window][0] - steps[i][0]
        if dt > 0 and low <= (steps[i + window][1] - steps[i][1]) / dt <= high:
            return steps[i][0] - since
    return None


def control(api: Api) -> None:
    """How fast pause, resume, full speed and a new speed take effect."""
    attempt = submit(api, recipe(api, md(1_000_000)), True)
    watcher = Watcher(api, attempt)
    check(watcher.wait_frames(5), "no frames to control")
    time.sleep(1)
    reactions: dict[str, list[float]] = {"pause": [], "resume": [], "speed_100": [], "full": []}
    for _ in range(5):
        began = time.monotonic()
        api.control(attempt, True, 600)
        time.sleep(1.2)
        moved = [at for i, (at, step) in enumerate(watcher.steps())
                 if at >= began and i > 0 and step != watcher.steps()[i - 1][1]]
        reactions["pause"].append((max(moved) - began) if moved else 0.0)
        began = time.monotonic()
        last = watcher.steps()[-1][1]
        api.control(attempt, False, 600)
        time.sleep(1)
        new = [at for at, step in watcher.steps() if at >= began and step > last]
        check(bool(new), "resume: the run did not go on")
        if new:
            reactions["resume"].append(new[0] - began)
    for _ in range(3):
        began = time.monotonic()
        api.control(attempt, False, 100)
        time.sleep(1.5)
        took = rate_after(watcher, began, 60, 150)
        check(took is not None, "speed 100 never showed")
        reactions["speed_100"].append(took if took is not None else 99)
        began = time.monotonic()
        api.control(attempt, False, 0)
        time.sleep(0.8)
        took = rate_after(watcher, began, 250, 1e9)
        check(took is not None, "full speed never showed (or the engine is slower than 250 steps/s)")
        reactions["full"].append(took if took is not None else 99)
        api.control(attempt, False, 600)
        time.sleep(0.5)
    for name, values in reactions.items():
        if values:
            report(f"reaction {name}", median_s=round(sorted(values)[len(values) // 2], 3), max_s=round(max(values), 3))
            check(sorted(values)[len(values) // 2] <= 0.3, f"reaction {name}: median above 0.3 s")

    # Nobody watching: full speed after 10 s.
    api.control(attempt, False, 50)
    time.sleep(1)
    watcher.close()
    closed = time.monotonic()
    samples = []
    while time.monotonic() - closed < 16:
        time.sleep(0.25)
        progress = api.attempt(attempt)["progress"]
        samples.append((time.monotonic() - closed, progress["step"] if progress else 0))

    def rate(a: float, b: float) -> float:
        inside = [s for s in samples if a <= s[0] <= b]
        return (inside[-1][1] - inside[0][1]) / (inside[-1][0] - inside[0][0])

    paced, free = rate(2, 8), rate(12, 16)
    sped = next((samples[i][0] for i in range(4, len(samples))
                 if (samples[i][1] - samples[i - 4][1]) / (samples[i][0] - samples[i - 4][0]) > 3 * max(paced, 1)), None)
    report("unwatched", paced_steps_per_s=round(paced), after_steps_per_s=round(free),
           full_speed_seen_after_s=None if sped is None else round(sped, 1))
    check(free > 3 * paced, "the run did not go to full speed after the last watcher left")
    report("cancel running", seconds=round(cancel(api, attempt), 2))


def pause_cancel(api: Api) -> None:
    attempt = submit(api, recipe(api, md(1_000_000)), True)
    watcher = Watcher(api, attempt)
    check(watcher.wait_frames(3), "no frames before the pause")
    api.control(attempt, True, 600)
    time.sleep(1.5)
    took = cancel(api, attempt)
    state = api.attempt(attempt)["state"]
    report("cancel while paused", seconds=round(took, 2), state=state)
    check(state == "cancelled" and took <= 5, f"cancel while paused: {state} after {took:.2f} s")
    watcher.join(timeout=10)
    check(watcher.ended is not None, "the stream did not end after the cancel")


def two_watchers(api: Api) -> None:
    attempt = submit(api, recipe(api, md(6000)), True)
    watchers = [Watcher(api, attempt), Watcher(api, attempt)]
    final = api.wait(attempt)
    for w in watchers:
        w.join(timeout=15)
    counts = [len(w.frames) for w in watchers]
    report("two watchers", frames=counts, state=final["state"],
           same_last_step=watchers[0].steps()[-1:] and watchers[0].steps()[-1][1] == watchers[1].steps()[-1][1])
    check(min(counts) > 30 and abs(counts[0] - counts[1]) <= max(counts) // 5, f"two watchers saw {counts} frames")


def identical(api: Api) -> None:
    """A watched, paced, paused run stores the same bytes as an ordinary run of the same recipe."""
    for name, spec, rate in (("md", md(3000), 600), ("mc", mc(120), 60), ("relax", relax(), 40),
                             ("scf", water("6-31g"), 3)):
        made = recipe(api, spec)
        ordinary = submit(api, made, False)
        api.wait(ordinary)
        watched = submit(api, made, True)
        watcher = Watcher(api, watched)
        watcher.wait_frames(2)
        for paused, speed in ((True, rate), (False, rate * 2), (False, 0), (False, rate)):
            try:
                api.control(watched, paused, speed)
            except urllib.error.HTTPError as error:
                check(error.code == 409, f"control: {error.code}")  # the run has ended
                break
            time.sleep(0.6)
        final = api.wait(watched)
        watcher.join(timeout=15)
        a, b = hashes(api, ordinary), hashes(api, watched)
        differ = sorted(k for k in set(a) | set(b) if a.get(k) != b.get(k))
        # Only clock readings may differ, and only the SCF log has them.
        clocked = [n for n in differ if name == "scf" and n in ("diagnostics.jsonl", "manifest.json")
                   and timeless(api, ordinary, n) == timeless(api, watched, n)]
        wrong = [n for n in differ if n not in clocked]
        report(f"identical {name}", artifacts=len(a), differ=wrong, differ_only_in_clock_readings=clocked,
               state=final["state"], frames=len(watcher.frames))
        check(bool(a) and not wrong, f"{name}: watched and ordinary artifacts differ: {wrong}")


def restarts(api: Api) -> None:
    """One watcher across an app restart, then across an engine restart."""
    attempt = submit(api, recipe(api, md(1_000_000)), True)
    watcher = Watcher(api, attempt)
    check(watcher.wait_frames(3), "no frames before the app restart")
    api.stack("stop", "app")
    before = len(watcher.frames)
    api.stack("start", "app")
    began = time.monotonic()
    state = api.wait(attempt, ("running",) + TERMINAL)["state"]
    check(watcher.wait_frames(before + 3), "the same watcher got no frames after the app restart")
    report("app restart", state=state, frames_again=len(watcher.frames) - before, streams_lost=watcher.lost,
           closed_as_if_complete=watcher.clean_losses, frames_back_after_s=round(time.monotonic() - began, 1))
    check(state == "running", f"the run did not survive the app restart: {state}")
    check(watcher.lost >= 1 and watcher.clean_losses == 0 and watcher.ended is None,
          "the app restart did not look like a lost connection")
    api.stack("kill", "engine")
    api.stack("start", "engine")
    final = api.wait(attempt, timeout=240)
    watcher.join(timeout=20)
    report("engine restart", state=final["state"], code=final["errorCode"], stream_ended=watcher.ended is not None)
    check((final["state"], final["errorCode"]) == ("interrupted", "scheduler_restart"), f"engine restart: {final['state']}")
    check(watcher.ended is not None, "the stream did not end after the engine restart")
    watcher.close()


def queued(api: Api) -> None:
    """A paused run holds the slot while it is watched; once nobody watches and a run waits, it goes on within 2 s."""
    first = submit(api, recipe(api, md(1_000_000)), True)
    watcher = Watcher(api, first)
    check(watcher.wait_frames(3), "no frames from the first run")
    api.control(first, True, 600)
    second = submit(api, recipe(api, md(1000)), True)
    time.sleep(5)
    waiting = api.attempt(second)
    held = api.call("GET", f"/attempts/{first}/live-control")
    report("watched and paused, a run waiting", second=waiting["state"], first=held,
           waiting_for=waiting.get("waitingFor"))
    check(waiting["state"] == "queued" and held["paused"], f"a watched pause was not kept: {held}")
    ahead = waiting.get("waitingFor") or {}
    check(ahead.get("attemptId") == first and ahead.get("state") == "running" and ahead.get("paused") is True,
          f"the queued run does not say what it waits for: {ahead}")
    watcher.close()
    left = time.monotonic()
    while time.monotonic() - left < 20 and api.call("GET", f"/attempts/{first}/live-control")["stepsPerSecond"] != 0:
        time.sleep(0.05)
    seconds = time.monotonic() - left
    report("unwatched, a run waiting", full_speed_after_s=round(seconds, 2))
    check(seconds <= 5, f"full speed only after {seconds:.1f} s")
    cancel(api, first)
    began = time.monotonic()
    state = api.wait(second)["state"]
    report("the waiting run", state=state, seconds_after_the_slot_was_free=round(time.monotonic() - began, 2))
    check(state == "succeeded", f"the waiting run: {state}")


def clean(api: Api) -> None:
    time.sleep(17)  # the scheduler sweeps live files every 10 s, 5 s after a run has ended
    left = live_files(api)
    report("files left in /data/live", files=left)
    check(not left, f"files left in /data/live: {left}")


CHECKS = {"stream": stream, "control": control, "pause_cancel": pause_cancel, "two_watchers": two_watchers,
          "identical": identical, "queued": queued, "restarts": restarts, "clean": clean}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plan", default="06", choices=("06", "07", "08", "09"))
    parser.add_argument("--only", default=",".join(CHECKS))
    args = parser.parse_args(argv)
    api = Api(args.plan)
    for name in args.only.split(","):
        try:
            CHECKS[name](api)
        except Exception as error:  # one broken check must not hide the others
            check(False, f"{name}: {type(error).__name__}: {error}")
    print(json.dumps({"failures": FAILURES}))
    return 1 if FAILURES else 0


if __name__ == "__main__":
    raise SystemExit(main())
