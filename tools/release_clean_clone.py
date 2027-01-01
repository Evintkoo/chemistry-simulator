"""Clean-clone proof: in an empty `docker:dind` limited to 4 GB and 4 CPUs, run exactly the
documented commands, start both starters and record what happened (plan 09 Task 9, H1, NFR-902).
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import tempfile
import threading
import time
from dataclasses import dataclass
from pathlib import Path

import release_sbom

REPO = Path(__file__).resolve().parents[1]
DIND_NAME = "bstudio-09ship-dind"
MEMORY = "4g"
CPUS = "4"
# The user's steps, as argv and working directory; `bundle` stands for the URL.
USER_STEPS: tuple[tuple[tuple[str, ...], str], ...] = (
    (("git", "clone", "bundle", "bstudio"), "/root"),
    (("docker", "compose", "up", "-d", "--wait"), "/root/bstudio"),
)
FORBIDDEN_TOOLS = ("python3", "node", "deno", "pnpm", "blood")
WORKERS = ("/opt/workers/bmat", "/opt/workers/bqchem")
READY = ("wget", "-q", "-O", "-", "--header", "Host: localhost:8080", "http://127.0.0.1:8080/health/ready")
PNPM = "pnpm@12.11.2"


class CloneError(Exception):
    """A step of the harness failed; nothing was proved."""


@dataclass(frozen=True)
class Options:
    ref: str
    arch: str
    dind: str
    name: str = DIND_NAME
    repo: Path = REPO
    # Starters run in this image on dind's host network; None leaves them out.
    node: str | None = None


def dind_argv(options: Options) -> list[str]:
    return ["docker", "run", "-d", "--name", options.name, "--privileged", "--memory", MEMORY,
            "--memory-swap", MEMORY, "--cpus", CPUS, "-e", "DOCKER_TLS_CERTDIR=", options.dind]


def inside(options: Options, argv: tuple[str, ...], workdir: str = "/root") -> list[str]:
    env = [] if options.arch == "arm64" else ["-e", f"DOCKER_DEFAULT_PLATFORM=linux/{options.arch}"]
    return ["docker", "exec", *env, "-w", workdir, options.name, *argv]


def starter_argv(options: Options) -> list[str]:
    """seedExamples in a pinned Node container: a test instrument, not a user step."""
    script = (f"npx -y {PNPM} install --frozen-lockfile >&2 && "
              "node --experimental-transform-types tests/release/seed_starters.ts")
    return ["docker", "run", "--rm", "--network", "host", "-v", "/root/bstudio:/repo", "-w", "/repo",
            "-e", "BSTUDIO_BASE_URL=http://localhost:8080", "-e", "BSTUDIO_COMPOSE_PROJECT=bstudio",
            str(options.node), "sh", "-c", script]


def verdict(observed: dict) -> list[str]:
    """Every reason the run does not prove H1; `reproducible` is never one."""
    problems = []
    if observed.get("ready") is not True:
        problems.append("ready is not 200")
    if observed.get("oom_kills") != 0:
        problems.append(f"OOM kills: {observed.get('oom_kills')}")
    starters = observed.get("starters") or {}
    if not starters:
        problems.append("no starter ran")
    problems += [f"starter {name} ended {state}" for name, state in sorted(starters.items()) if state != "succeeded"]
    problems += [f"forbidden tool present: {tool}" for tool in observed.get("forbidden_tools") or []]
    return problems


def run(argv: list[str], check: bool = True) -> subprocess.CompletedProcess:
    done = subprocess.run(argv, capture_output=True, text=True, check=False)
    if check and done.returncode != 0:
        raise CloneError(f"{' '.join(argv[:6])} exited {done.returncode}: {done.stderr.strip()[-3000:]}")
    return done


def make_bundle(repo: Path, ref: str, dest: Path) -> str:
    """A bundle of `ref` as HEAD, made from a throwaway clone; returns the commit."""
    clone = dest / "clone"
    run(["git", "clone", "-q", "--no-hardlinks", str(repo), str(clone)])
    run(["git", "-C", str(clone), "checkout", "-q", "--detach", ref])
    run(["git", "-C", str(clone), "bundle", "create", str(dest / "bundle"), "HEAD"])
    return run(["git", "-C", str(clone), "rev-parse", "HEAD"]).stdout.strip()


def wait_for_daemon(options: Options, timeout_s: float = 120) -> None:
    deadline = time.monotonic() + timeout_s
    while run(inside(options, ("docker", "info")), check=False).returncode != 0:
        if time.monotonic() > deadline:
            raise CloneError("the Docker daemon inside dind did not start")
        time.sleep(1)


class PeakDisk:
    """The most space used below dind's /var/lib/docker while the block runs."""

    def __init__(self, options: Options) -> None:
        self.options = options
        self.peak_kib = 0
        self.stop = threading.Event()
        self.thread = threading.Thread(target=self._watch, daemon=True)

    def _sample(self) -> None:
        done = run(inside(self.options, ("df", "-Pk", "/var/lib/docker")), check=False)
        if done.returncode == 0:
            self.peak_kib = max(self.peak_kib, int(done.stdout.splitlines()[-1].split()[2]))

    def _watch(self) -> None:
        while not self.stop.wait(5):
            self._sample()

    def __enter__(self) -> "PeakDisk":
        self.thread.start()
        return self

    def __exit__(self, *_: object) -> None:
        self.stop.set()
        self.thread.join()
        self._sample()


def oom_kills(options: Options) -> int:
    """`oom_kill` of the dind cgroup, which holds everything that ran inside."""
    text = run(inside(options, ("cat", "/sys/fs/cgroup/memory.events"))).stdout
    return next(int(line.split()[1]) for line in text.splitlines() if line.startswith("oom_kill "))


def worker_digests(options: Options) -> dict[str, str]:
    done = run(inside(options, ("docker", "compose", "exec", "-T", "engine", "sha256sum", *WORKERS),
                      "/root/bstudio"), check=False)
    pairs = [line.split() for line in done.stdout.splitlines()]
    return {Path(path).name: f"sha256:{digest}" for digest, path in pairs}


def image_sizes(options: Options) -> dict[str, str]:
    text = run(inside(options, ("docker", "images", "--format", "{{.Repository}}:{{.Tag}} {{.Size}}"))).stdout
    return dict(line.split(" ", 1) for line in text.splitlines() if line)


def starter_states(options: Options) -> dict[str, str]:
    """The script prints one JSON object of starter name to state on its last line."""
    done = run(inside(options, tuple(starter_argv(options))), check=False)
    return parse_states(done.returncode, done.stdout)


def parse_states(code: int, stdout: str) -> dict:
    lines = stdout.strip().splitlines()
    try:
        return json.loads(lines[-1]) if code == 0 else {"seed": f"exit {code}"}
    except (IndexError, json.JSONDecodeError):
        return {"seed": "no report"}


def observe(options: Options, twice: bool) -> dict:
    with tempfile.TemporaryDirectory(prefix="bstudio-clone-") as folder:
        commit = make_bundle(options.repo, options.ref, Path(folder))
        run(["docker", "rm", "-f", "-v", options.name], check=False)
        run(dind_argv(options))
        try:
            wait_for_daemon(options)
            run(["docker", "cp", str(Path(folder) / "bundle"), f"{options.name}:/root/bundle"])
            present = [t for t in FORBIDDEN_TOOLS
                       if run(inside(options, ("which", t)), check=False).returncode == 0]
            observed: dict = {"commit": commit, "arch": options.arch, "memory": MEMORY, "cpus": CPUS,
                              "forbidden_tools": present}
            started = time.monotonic()
            with PeakDisk(options) as disk:
                for argv, workdir in USER_STEPS:
                    run(inside(options, argv, workdir))
            observed["build_and_start_s"] = round(time.monotonic() - started, 1)
            observed["peak_disk_kib"] = disk.peak_kib
            observed["ready"] = run(inside(options, READY), check=False).returncode == 0
            observed["image_sizes"] = image_sizes(options)
            observed["worker_sha256"] = worker_digests(options)
            if options.node:
                observed["starters"] = starter_states(options)
            observed["oom_kills"] = oom_kills(options)
            if twice:
                run(inside(options, ("docker", "compose", "build", "--no-cache"), "/root/bstudio"))
                run(inside(options, ("docker", "compose", "up", "-d", "--wait"), "/root/bstudio"))
                observed["worker_sha256_rebuilt"] = worker_digests(options)
                observed["reproducible"] = reproducible(observed["worker_sha256"], observed["worker_sha256_rebuilt"])
            return observed
        finally:
            run(["docker", "rm", "-f", "-v", options.name], check=False)


def reproducible(first: dict[str, str], second: dict[str, str]) -> bool:
    return bool(first) and first == second


def main(argv: list[str] | None = None, *, repo: Path = REPO, starters: bool = True) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ref", required=True)
    parser.add_argument("--arch", choices=("arm64", "amd64"), required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--twice", action="store_true")
    args = parser.parse_args(argv)
    try:
        options = Options(args.ref, args.arch, release_sbom.tool_image(REPO, "dind"),
                          repo=repo, node=release_sbom.tool_image(REPO, "node") if starters else None)
        observed = observe(options, args.twice)
    except (CloneError, release_sbom.ScanError, OSError) as error:
        print(f"release_clean_clone: {error}", file=sys.stderr)
        return 1
    observed["problems"] = verdict(observed)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(observed, indent=2) + "\n", encoding="utf-8")
    for problem in observed["problems"]:
        print(f"release_clean_clone: {problem}", file=sys.stderr)
    return 1 if observed["problems"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
