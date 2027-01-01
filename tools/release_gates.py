"""Scientific gates on the shipped binaries (plan 09 Task 13): builds the `gates` stage of the
engine image from a full clone, runs it with no network and judges every row.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
MATERIALS = tuple(f"M-G{n:02d}" for n in range(1, 12)) + tuple(f"E-M{n:02d}" for n in range(1, 5))
QUANTUM = tuple(f"Q-G{n:02d}" for n in range(1, 11)) + ("Q-G14", "E-Q01", "E-Q02", "E-Q04", "E-Q05",
                                                        "Q-A17", "Q-A19")
REQUIRED = MATERIALS + QUANTUM
# Deferred by the program, with the decision that deferred each.
NOT_APPLICABLE = {"M-G12": "D16", "Q-G11": "D15", "Q-G12": "D15", "Q-G13": "D15"}


def judge(rows: list[dict], candidate: str, digests: dict[str, str], arch: str) -> list[str]:
    """Every reason these rows do not pass the gates of `candidate` on `arch`."""
    problems = []
    seen = {row.get("gate") for row in rows}
    problems += [f"{gate}: not_run, there is no row" for gate in REQUIRED if gate not in seen]
    for row in rows:
        gate, status = row.get("gate"), row.get("status")
        if status == "not_applicable":
            if gate not in NOT_APPLICABLE or row.get("reason") != NOT_APPLICABLE[gate]:
                problems.append(f"{gate}: not_applicable is not allowed")
        elif status != "pass":
            problems.append(f"{gate}: {status}")
        commit = str(row.get("commit"))
        if commit.endswith("-dirty"):
            problems.append(f"{gate}: a dirty commit {commit}")
        elif commit != candidate:
            problems.append(f"{gate}: commit {commit} is not {candidate}")
        if row.get("arch") != arch:
            problems.append(f"{gate}: arch {row.get('arch')} is not {arch}")
        used = row.get("workerDigests") or {}
        if not used or any(digests.get(name) != digest for name, digest in used.items()):
            problems.append(f"{gate}: the digest differs from the engine image's binary")
    return problems


def commands(arch: str, clone: Path, out: Path) -> list[list[str]]:
    """Clone, build the stage, run it without a network and copy the results out."""
    platform, image = f"linux/{arch}", f"bstudio-gates:{arch}"
    container = f"bstudio-09ship-gates-{arch}"
    return [
        [sys.executable, str(REPO / "tools" / "release_clone.py"), "--dest", str(clone)],
        ["docker", "build", "--platform", platform, "-f", str(clone / "images" / "engine.Dockerfile"),
         "--target", "gates", "-t", image, str(clone)],
        ["docker", "run", "--platform", platform, "--network", "none", "--name", container, image],
        ["docker", "cp", f"{container}:/out/.", str(out)],
        ["docker", "build", "--platform", platform, "-f", str(clone / "images" / "engine.Dockerfile"),
         "--target", "runtime", "-t", f"bstudio-engine-gated:{arch}", str(clone)],
        ["docker", "run", "--rm", "--platform", platform, "--entrypoint", "sha256sum",
         f"bstudio-engine-gated:{arch}", "/opt/workers/bmat", "/opt/workers/bqchem"],
    ]


def under_lock(argv: list[str]) -> list[str]:
    return [sys.executable, str(REPO / "tools" / "heavy.py"), "--timeout-s", "14400", "--", *argv]


def run(argv: list[str]) -> subprocess.CompletedProcess:
    return subprocess.run(argv, capture_output=True, text=True, check=False)


def parse_sha256sum(text: str) -> dict[str, str]:
    pairs = [line.split() for line in text.splitlines() if line.strip()]
    return {Path(path).name: f"sha256:{digest}" for digest, path in pairs}


def gate_rows(out: Path) -> list[dict]:
    rows = []
    for path in sorted(out.rglob("gates.json")):
        rows += json.loads(path.read_text(encoding="utf-8"))
    return rows


def execute(arch: str, out: Path, steps=commands, lock=under_lock) -> dict[str, str]:
    """Runs the stage; returns the digests of the binaries in the engine image."""
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="bstudio-gates-") as folder:
        clone, build, gates, copy, engine, checksum = steps(arch, Path(folder) / "clone", out)
        container = f"bstudio-09ship-gates-{arch}"
        run(["docker", "rm", "-f", container])
        for argv in (clone, lock(build)):
            done = run(argv)
            if done.returncode != 0:
                raise RuntimeError(f"{argv[-3:]} exited {done.returncode}: {done.stderr.strip()[-3000:]}")
        try:
            # A failing gate makes the container exit 1; its rows are still copied and judged.
            ran = run(lock(gates))
            (out / "gates.log").write_text(ran.stdout + ran.stderr, encoding="utf-8")
            copied = run(copy)
            if copied.returncode != 0:
                raise RuntimeError(f"no results to copy: {copied.stderr.strip()}")
        finally:
            run(["docker", "rm", "-f", container])
        if run(lock(engine)).returncode != 0:
            raise RuntimeError("the engine image did not build")
        digests = run(checksum)
        if digests.returncode != 0:
            raise RuntimeError(f"cannot read the engine binaries: {digests.stderr.strip()}")
    return parse_sha256sum(digests.stdout)


def main(argv: list[str] | None = None, *, stage=execute) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--arch", choices=("arm64", "amd64"), required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--candidate", help="the release commit; default HEAD")
    args = parser.parse_args(argv)
    candidate = args.candidate or run(["git", "-C", str(REPO), "rev-parse", "HEAD"]).stdout.strip()
    try:
        digests = stage(args.arch, args.out.resolve())
        rows = gate_rows(args.out)
    except (RuntimeError, OSError, ValueError) as error:
        print(f"release_gates: {error}", file=sys.stderr)
        return 1
    (args.out / "digests.json").write_text(json.dumps(digests, indent=1) + "\n", encoding="utf-8")
    problems = judge(rows, candidate, digests, args.arch)
    for problem in problems:
        print(f"release_gates: {problem}", file=sys.stderr)
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
