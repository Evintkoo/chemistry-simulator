"""Performance harness of the shipped stack (plan 09 Task 11, NFR-901).

`start|idle|compute|api|cancel --out DIR` measures, writes raw CSV and `<command>-summary.json`, and
exits 1 when a budget is missed. It only ever touches the project `bstudio-09ship*`.
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import os
import platform
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid
from collections.abc import Callable
from dataclasses import asdict, dataclass
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
PROJECT = "bstudio-09ship"
# The clone the release specs build from; its images have the tests' own names.
SHIP_COMPOSE = REPO / ".dev" / "ship" / "compose.yaml"
BASE_URL = "http://localhost:8089"
TERMINAL = ("succeeded", "failed", "cancelled", "interrupted", "nonconverged")
# Program "Thresholds".
T_START_S = 60.0
T_IDLE_MIB = 1024.0
T_API_MS = 300.0
T_CANCEL_ACK_S = 1.0
T_CANCEL_STOP_S = 5.0
T_MD_WALL_S = 120.0
T_MD_RSS_MIB = 4096.0
T_QC_WALL_S = 10.0
T_QC_RSS_MIB = 1024.0
T_SCAN_WALL_S = 60.0
T_FIELD_WALL_S = 10.0
T_FIELD_EXTRA_MIB = 512.0
MAX_LOAD = 2.0


@dataclass(frozen=True)
class Row:
    name: str
    stat: str
    observed: float | None
    limit: float
    n: int
    ok: bool
    reason: str = ""


def percentile(samples: list[float], p: float) -> float:
    """Nearest rank: sorted[ceil(p * n) - 1]."""
    ordered = sorted(samples)
    # The small term keeps 0.95 * 20 from rounding up to rank 20.
    return ordered[max(math.ceil(p * len(ordered) - 1e-9), 1) - 1]


def evaluate(samples: list[float], limit: float, stat: str, min_n: int, name: str = "") -> Row:
    n = len(samples)
    if n < min_n:
        return Row(name, stat, None, limit, n, False, f"{n} samples, {min_n} needed")
    observed = max(samples) if stat == "max" else percentile(samples, {"p50": 0.5, "p95": 0.95}[stat])
    return Row(name, stat, observed, limit, n, observed <= limit)


def is_min_laptop(machine: dict) -> bool:
    return machine["cores"] <= 4 and machine["ram_gib"] <= 8.5


def wall_limit(limit: float, machine: dict) -> float:
    """Wall-time limits double on the minimum laptop; nothing else does."""
    return 2 * limit if is_min_laptop(machine) else limit


def take(measure: Callable[[], dict], load: Callable[[], float], n: int, warmup: int = 1) -> tuple[list[dict], int]:
    """`n` samples after `warmup`; one begun with load above 2 is repeated and counted."""
    samples: list[dict] = []
    repeated = 0
    for _ in range(warmup):
        measure()
    while len(samples) < n:
        busy = load() > MAX_LOAD
        sample = measure()
        if not busy:
            samples.append(sample)
            continue
        repeated += 1
        if repeated > 2 * n:
            raise RuntimeError("the machine stays loaded: more than two repeats per sample")
    return samples, repeated


def mib(text: str) -> float:
    """`12.5MiB` of `docker stats`."""
    for suffix, factor in (("GiB", 1024.0), ("MiB", 1.0), ("KiB", 1 / 1024), ("kB", 1000 / 1048576), ("B", 1 / 1048576)):
        if text.endswith(suffix):
            return float(text[: -len(suffix)]) * factor
    raise ValueError(f"unknown size {text!r}")


def idle_mib(stats: str) -> float:
    """Sum of the used side of `{{.MemUsage}}` lines."""
    return sum(mib(line.split("/")[0].strip()) for line in stats.splitlines() if line.strip())


# --- the stack ---

class Stack:
    def __init__(self, base_url: str, project: str) -> None:
        if not project.startswith(PROJECT):
            raise ValueError(f"refusing to touch the compose project {project!r}")
        self.base_url = base_url
        self.project = project

    def compose(self, *args: str, stdin: str | None = None) -> str:
        if not SHIP_COMPOSE.is_file():
            raise RuntimeError("no shipped stack: run `python3 tools/release_rows.py run shipped` first")
        argv = ["docker", "compose", "-p", self.project, "-f", str(SHIP_COMPOSE), *args]
        env = {**os.environ, "BSTUDIO_PORT": self.base_url.rsplit(":", 1)[1]}
        done = subprocess.run(argv, input=stdin, capture_output=True, text=True, env=env, check=False)
        if done.returncode != 0:
            raise RuntimeError(f"docker compose {args[0]} exited {done.returncode}: {done.stderr.strip()[-2000:]}")
        return done.stdout

    def request(self, method: str, path: str, body: object = None) -> dict:
        headers = {"Origin": self.base_url, "Idempotency-Key": str(uuid.uuid4())}
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        request = urllib.request.Request(f"{self.base_url}/api/v1{path}", data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                return json.loads(response.read() or b"null")
        except urllib.error.HTTPError as error:
            raise RuntimeError(f"{method} {path}: {error.code} {error.read()[:500]!r}") from None

    def project_of(self, edition: str) -> str:
        return self.request("POST", "/projects", {"name": f"perf {edition}", "edition": edition})["id"]

    def structure(self, project: str, structure: dict) -> str:
        return self.request("POST", f"/projects/{project}/structures",
                            {"parentId": None, "source": "inline", "structure": structure})["id"]

    def recipe(self, project: str, recipe: dict) -> str:
        return self.request("POST", f"/projects/{project}/recipes", recipe)["id"]

    def submit(self, project: str, recipe_id: str) -> str:
        return self.request("POST", f"/projects/{project}/jobs", {"recipeId": recipe_id})["attempt"]["id"]

    def attempt(self, attempt_id: str) -> dict:
        return self.request("GET", f"/attempts/{attempt_id}")

    def settle(self, attempt_id: str, timeout_s: float = 900) -> dict:
        deadline = time.monotonic() + timeout_s
        while True:
            found = self.attempt(attempt_id)
            if found["state"] in TERMINAL:
                return found
            if time.monotonic() > deadline:
                raise RuntimeError(f"attempt {attempt_id} still {found['state']} after {timeout_s:g} s")
            time.sleep(0.2)

    def memory_peak_mib(self) -> float:
        return int(self.compose("exec", "-T", "engine", "cat", "/sys/fs/cgroup/memory.peak")) / 1048576

    def fresh_engine(self) -> float:
        """A new engine cgroup, so `memory.peak` belongs to what follows; returns its idle peak."""
        self.compose("up", "-d", "--wait", "--force-recreate", "engine")
        return self.memory_peak_mib()


def wall_s(attempt: dict) -> float:
    from datetime import datetime

    start, end = (datetime.fromisoformat(attempt[k].replace("Z", "+00:00")) for k in ("startedAt", "finishedAt"))
    return (end - start).total_seconds()


# --- workloads ---

def fcc(replicas: int, density: float) -> dict:
    """An FCC lattice as a canonical materials structure."""
    a = (4 / density) ** (1 / 3)
    basis = ((0, 0, 0), (0, 0.5, 0.5), (0.5, 0, 0.5), (0.5, 0.5, 0))
    positions = [[(i + b[0]) * a, (j + b[1]) * a, (k + b[2]) * a]
                 for i in range(replicas) for j in range(replicas) for k in range(replicas) for b in basis]
    return {"schema": "structure.materials/1", "cell": [replicas * a] * 3, "species": ["A"], "mass": 1.0,
            "atoms": {"ids": list(range(1, len(positions) + 1)), "species_index": [0] * len(positions),
                      "positions": positions, "images": [[0, 0, 0]] * len(positions)},
            "provenance": {"kind": "lattice", "params": {}, "parent_sha256": None}}


def molecule(name: str) -> dict:
    """The structure of an analytic fixture (`h2-sto3g`, `h2o-sto3g`)."""
    path = REPO / "fixtures" / "analytic" / "quantum" / f"{name}.json"
    return json.loads(path.read_text(encoding="utf-8"))["structure"]


def md_recipe(structure_id: str, steps: int) -> dict:
    return {"structureId": structure_id, "action": "md", "seed": 123456, "inputs": [], "parameters": {
        "model": {"kind": "lj_12_6", "sigma": 1.0, "epsilon": 1.0, "cutoff": 2.5, "cutoff_mode": "force_shift"},
        "neighbors": {"kind": "verlet", "skin": 0.3}, "initial_temperature": 1.2, "remove_com": True,
        "sampler": {"kind": "nve", "dt": 0.002, "steps": steps},
        "sampling": {"warmup_steps": min(2000, steps), "thermo_stride": 10, "trajectory_stride": 100},
        "execution": {"backend": "scalar", "threads": 1, "memory_budget_mib": 2048}}}


def scf_recipe(structure_id: str) -> dict:
    return {"structureId": structure_id, "action": "scf", "seed": 1, "inputs": [], "parameters": {
        "basis": {"name": "sto-3g"}, "method": "rhf",
        "scf": {"guess": "core", "energy_tol_hartree": 1e-10, "density_rms_tol": 1e-08, "residual_tol": 1e-08,
                "max_iterations": 100, "damping": 0.0, "diis": True},
        "integrals": {"provider": "dense", "screening_threshold": 0.0},
        "algebra": {"backend": "pure", "overlap_eigenvalue_threshold": 1e-08},
        "execution": {"backend": "scalar", "threads": 1, "memory_budget_mib": 1024}}}


def field_recipe(structure_id: str, scf_attempt: str) -> dict:
    step = 8 / 63
    base = scf_recipe(structure_id)
    base["action"] = "field"
    base["inputs"] = [{"name": "scf", "attemptId": scf_attempt}]
    base["parameters"] |= {"quantity": "density", "orbital_index": 0, "grid": {
        "origin": [-4, -4, -4], "axes": [[step, 0, 0], [0, step, 0], [0, 0, step]], "shape": [64, 64, 64]}}
    return base


# --- the five measurements; each returns (samples, rows) ---

def measure_start(stack: Stack, machine: dict) -> tuple[list[dict], list[Row]]:
    def one() -> dict:
        stack.compose("down")
        started = time.monotonic()
        stack.compose("up", "-d", "--wait")
        return {"case": "start", "seconds": time.monotonic() - started}

    samples = [one() for _ in range(10)]
    return samples, [evaluate([s["seconds"] for s in samples], T_START_S, "max", 10, "T_START")]


def measure_idle(stack: Stack, machine: dict) -> tuple[list[dict], list[Row]]:
    time.sleep(60)
    ids = stack.compose("ps", "-q").split()
    done = subprocess.run(["docker", "stats", "--no-stream", "--format", "{{.MemUsage}}", *ids],
                          capture_output=True, text=True, check=True)
    used = idle_mib(done.stdout)
    return [{"case": "idle", "mib": used, "containers": len(ids)}], [evaluate([used], T_IDLE_MIB, "max", 1, "T_IDLE")]


def measure_compute(stack: Stack, machine: dict) -> tuple[list[dict], list[Row]]:
    materials, quantum = stack.project_of("materials"), stack.project_of("quantum")
    lattice = stack.structure(materials, fcc(4, 0.8442))
    md = stack.recipe(materials, md_recipe(lattice, 10000))
    h2 = stack.structure(quantum, molecule("h2-sto3g"))
    h2o = stack.structure(quantum, molecule("h2o-sto3g"))
    h2_scf = stack.recipe(quantum, scf_recipe(h2))
    h2o_scf = stack.recipe(quantum, scf_recipe(h2o))
    converged = stack.settle(stack.submit(quantum, h2_scf))["id"]
    field = stack.recipe(quantum, field_recipe(h2, converged))

    def run(project: str, recipe: str) -> float:
        done = stack.settle(stack.submit(project, recipe))
        if done["state"] != "succeeded":
            raise RuntimeError(f"run {done['id']} ended {done['state']} {done['errorCode']}")
        return wall_s(done)

    def scan() -> float:
        study = stack.request("POST", "/studies", {"projectId": quantum, "recipeId": h2_scf, "kind": "bond_scan",
                                                   "distancesBohr": [1.0, 1.2, 1.4, 1.6, 1.8]})
        done = [stack.settle(point["attempt"]["id"]) for point in study["points"]]
        if any(a["state"] != "succeeded" for a in done):
            raise RuntimeError("a scan point did not succeed")
        return sum(wall_s(a) for a in done)

    cases = (("md-256", lambda: run(materials, md), T_MD_WALL_S, T_MD_RSS_MIB),
             ("h2", lambda: run(quantum, h2_scf), T_QC_WALL_S, T_QC_RSS_MIB),
             ("h2o", lambda: run(quantum, h2o_scf), T_QC_WALL_S, T_QC_RSS_MIB),
             ("scan-5", scan, T_SCAN_WALL_S, T_QC_RSS_MIB),
             ("field-64", lambda: run(quantum, field), T_FIELD_WALL_S, None))
    samples: list[dict] = []
    rows: list[Row] = []
    for name, job, wall, rss in cases:
        idle = stack.fresh_engine()
        taken, repeated = take(lambda: {"case": name, "seconds": job(), "peak_mib": stack.memory_peak_mib()},
                               lambda: os.getloadavg()[0], 10)
        samples += [{**s, "repeated": repeated} for s in taken]
        rows.append(evaluate([s["seconds"] for s in taken], wall_limit(wall, machine), "max", 10, f"{name} wall s"))
        limit = idle + T_FIELD_EXTRA_MIB if rss is None else rss
        rows.append(evaluate([s["peak_mib"] for s in taken], limit, "max", 10, f"{name} peak MiB"))
    return samples, rows


SEED_SQL = """
with source as (select project_id, recipe_id from app.jobs order by created_at limit 1),
jobs as (
  insert into app.jobs (project_id, recipe_id, idempotency_key, request_sha256)
  select project_id, recipe_id, 'perf-seed-' || gen_random_uuid(), repeat('0', 64)
    from source, generate_series(1, 1000) returning id)
insert into app.attempts (job_id, attempt_no, state, seq, started_at, finished_at, validity, wall_ms)
select id, 1, 'succeeded', 1, clock_timestamp(), clock_timestamp(), 'accepted', 1 from jobs;
"""


def request_durations(log_text: str, route: str) -> list[float]:
    """`duration_ms` of the app's `http_request` lines of one route."""
    found = []
    for line in log_text.splitlines():
        try:
            record = json.loads(line[line.index("{"):])
        except ValueError:
            continue
        if record.get("event") == "http_request" and record.get("route") == route and record.get("method") == "GET":
            found.append(float(record["duration_ms"]))
    return found


def measure_api(stack: Stack, machine: dict) -> tuple[list[dict], list[Row]]:
    project = stack.project_of("materials")
    structure = stack.structure(project, fcc(4, 0.8442))
    short = stack.recipe(project, md_recipe(structure, 100))
    first = stack.settle(stack.submit(project, short))["id"]
    stack.compose("exec", "-T", "postgres", "psql", "-v", "ON_ERROR_STOP=1", "-U", "bstudio", "-d", "bstudio",
                  stdin=SEED_SQL)
    live = stack.submit(project, stack.recipe(project, md_recipe(structure, 2_000_000)))
    routes = {"/api/v1/capabilities": "/capabilities", "/api/v1/projects": "/projects",
              "/api/v1/projects/:pid": f"/projects/{project}", "/api/v1/jobs": "/jobs",
              "/api/v1/attempts/:aid": f"/attempts/{first}", "/api/v1/structures/:rid": f"/structures/{structure}",
              "/api/v1/preferences": "/preferences"}
    samples: list[dict] = []
    rows: list[Row] = []
    try:
        for route, path in routes.items():
            since = str(int(time.time()))
            for _ in range(200):
                stack.request("GET", path)
            if stack.attempt(live)["state"] != "running":
                raise RuntimeError("the live run ended before the requests did")
            durations = request_durations(stack.compose("logs", "--no-color", "--since", since, "app"), route)
            samples += [{"case": route, "duration_ms": d} for d in durations]
            rows.append(evaluate(durations, T_API_MS, "p95", 200, f"T_API {route}"))
    finally:
        stack.request("POST", f"/attempts/{live}/cancel")
        stack.settle(live)
    return samples, rows


def measure_cancel(stack: Stack, machine: dict) -> tuple[list[dict], list[Row]]:
    project = stack.project_of("materials")
    structure = stack.structure(project, fcc(4, 0.8442))
    recipe = stack.recipe(project, md_recipe(structure, 2_000_000))
    samples = []
    for _ in range(20):
        attempt = stack.submit(project, recipe)
        while stack.attempt(attempt)["state"] != "running":
            time.sleep(0.1)
        time.sleep(1)
        started = time.monotonic()
        stack.request("POST", f"/attempts/{attempt}/cancel")
        ack = time.monotonic() - started
        done = stack.settle(attempt, timeout_s=60)
        if done["state"] != "cancelled":
            raise RuntimeError(f"cancel ended {done['state']}")
        samples.append({"case": "cancel", "ack_s": ack, "stop_s": time.monotonic() - started})
    return samples, [evaluate([s["ack_s"] for s in samples], T_CANCEL_ACK_S, "max", 20, "T_CANCEL ack"),
                     evaluate([s["stop_s"] for s in samples], T_CANCEL_STOP_S, "max", 20, "T_CANCEL stop")]


MEASUREMENTS = {"start": measure_start, "idle": measure_idle, "compute": measure_compute,
                "api": measure_api, "cancel": measure_cancel}


def cpu_name() -> str:
    if sys.platform == "darwin":
        return subprocess.run(["sysctl", "-n", "machdep.cpu.brand_string"], capture_output=True, text=True,
                              check=True).stdout.strip()
    for line in Path("/proc/cpuinfo").read_text(encoding="utf-8").splitlines():
        if line.startswith("model name"):
            return line.split(":", 1)[1].strip()
    return platform.machine()


def machine_facts() -> dict:
    docker = subprocess.run(["docker", "info", "--format", "{{.MemTotal}}"], capture_output=True, text=True,
                            check=True).stdout.strip()
    return {"cpu": cpu_name(), "cores": os.cpu_count(), "arch": platform.machine(),
            "ram_gib": os.sysconf("SC_PHYS_PAGES") * os.sysconf("SC_PAGE_SIZE") / 1024 ** 3,
            "docker_memory_bytes": int(docker), "load_1m": os.getloadavg()[0]}


def write_report(out: Path, command: str, machine: dict, samples: list[dict], rows: list[Row]) -> None:
    out.mkdir(parents=True, exist_ok=True)
    fields = list(dict.fromkeys(key for sample in samples for key in sample))
    with (out / f"{command}.csv").open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields, lineterminator="\n")
        writer.writeheader()
        writer.writerows(samples)
    summary = {"machine": machine, "rows": [asdict(r) for r in rows]}
    (out / f"{command}-summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=MEASUREMENTS)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--base-url", default=BASE_URL)
    parser.add_argument("--project", default=PROJECT)
    args = parser.parse_args(argv)
    try:
        stack = Stack(args.base_url, args.project)
        machine = machine_facts()
        samples, rows = MEASUREMENTS[args.command](stack, machine)
    except (ValueError, RuntimeError, OSError, subprocess.CalledProcessError) as error:
        print(f"release_perf: {error}", file=sys.stderr)
        return 1
    write_report(args.out, args.command, machine, samples, rows)
    for r in rows:
        print(f"{'ok ' if r.ok else 'MISS'} {r.name}: {r.stat} {r.observed} limit {r.limit} n {r.n} {r.reason}")
    return 0 if all(r.ok for r in rows) else 1


if __name__ == "__main__":
    raise SystemExit(main())
