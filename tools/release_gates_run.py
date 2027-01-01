"""Entry point of the engine image's `gates` stage (plan 09 Task 13): every scientific gate on the
binaries of this image, with no network. Writes the results below --out.
"""
from __future__ import annotations

import argparse
import json
import platform
import re
import subprocess
import sys
import time
from dataclasses import dataclass
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "tools" / "experiments" / "mat"))

import mat_common  # noqa: E402

PARITY = REPO / "tests" / "release" / "parity"
SCAN_DISTANCES = (1.0, 1.2, 1.4, 1.6, 1.8)


@dataclass(frozen=True)
class Step:
    name: str
    argv: tuple[str, ...]
    stdout: Path | None = None


def is_emulated(cpuinfo: str) -> bool:
    """For an x86-64 run: no real Intel or AMD vendor means an emulator or a translator."""
    real = re.search(r"^vendor_id\s*:\s*(GenuineIntel|AuthenticAMD)\s*$", cpuinfo, re.MULTILINE)
    return real is None or "QEMU" in cpuinfo or "VirtualApple" in cpuinfo


def steps(repo: Path, bin_dir: Path, out: Path, python: str = sys.executable) -> list[Step]:
    bmat, bqchem = str(bin_dir / "bmat"), str(bin_dir / "bqchem")
    materials, quantum = out / "materials", out / "quantum"
    report = out / "test-report.json"
    experiments = repo / "tools" / "experiments" / "mat"
    found = [Step("blood-test", ("blood", "--json", "test", "--timeout", "1200"), report),
             Step("blood-test-commit", ("git", "-C", str(repo), "rev-parse", "HEAD"),
                  report.with_name(report.name + ".commit"))]
    found += [Step(f"mat-em0{n}", (python, str(experiments / f"mat_em0{n}.py"), "--bin", bmat,
                                   "--out", str(materials))) for n in range(1, 5)]
    found += [
        Step("mat-gates", (python, str(repo / "tools" / "mat_gates.py"), "--bin", bmat, "--out", str(materials),
                           "--test-report", str(report))),
        Step("qc-gates", (python, str(repo / "tools" / "qc_gates.py"), "--bin", bqchem, "--out", str(quantum),
                          "--test-report", str(report))),
        Step("parity", (python, str(repo / "tools" / "release_parity.py"), "record", "--bin-dir", str(bin_dir),
                        "--out", str(out / "parity"))),
    ]
    return found


def run_steps(found: list[Step], cwd: Path) -> list[str]:
    """Every step runs, so that one failure still leaves the other results; returns the failed names."""
    failed = []
    for step in found:
        print(f"gates: {step.name}", flush=True)
        try:
            if step.stdout is None:
                code = subprocess.run(step.argv, cwd=cwd, check=False).returncode
            else:
                step.stdout.parent.mkdir(parents=True, exist_ok=True)
                with step.stdout.open("wb") as handle:
                    code = subprocess.run(step.argv, cwd=cwd, stdout=handle, check=False).returncode
        except OSError as error:
            # A tool that is not there fails its step like any other; the rest still run.
            print(f"gates: {step.name}: {error}", file=sys.stderr)
            code = 127
        if code != 0:
            failed.append(step.name)
    return failed


def timed_cases(cases: Path = PARITY) -> list[tuple[str, str, dict]]:
    """(name, engine, config) of the M001, H2, H2O, scan and field runs; `field` reads the `h2` run."""
    def load(name: str) -> dict:
        return json.loads((cases / f"{name}.json").read_text(encoding="utf-8"))["config"]

    md = load("lj-nve100")
    md["sampler"]["steps"] = 10000
    md["sampling"] = {"warmup_steps": 2000, "thermo_stride": 10, "trajectory_stride": 100}
    found = [("m001", "bmat", md), ("h2", "bqchem", load("scf-h2")), ("h2o", "bqchem", load("scf-h2o"))]
    for distance in SCAN_DISTANCES:
        config = load("scf-h2")
        config["structure"]["atoms"][1]["xyz_bohr"] = [0.0, 0.0, distance]
        found.append((f"scan-{distance}", "bqchem", config))
    return found + [("field", "bqchem", load("field-h2"))]


def time_runs(bin_dir: Path, out: Path, cases: list[tuple[str, str, dict]]) -> tuple[list[dict], list[str]]:
    out.mkdir(parents=True, exist_ok=True)
    rows, failed = [], []
    for name, engine, config in cases:
        path = out / f"{name}.config.json"
        path.write_bytes(mat_common.canonical_bytes(config))
        verb = "run" if engine == "bmat" else "field" if config["action"] == "field" else "energy"
        argv = [str(bin_dir / engine), verb, "--config", str(path), "--out", str(out / name)]
        if verb == "field":
            argv += ["--scf", str(out / "h2")]
        started = time.monotonic()
        done = subprocess.run(argv, capture_output=True, check=False)
        rows.append({"case": name, "wall_s": time.monotonic() - started, "exit": done.returncode})
        if done.returncode != 0:
            failed.append(f"timed {name}")
    return rows, failed


def arch_name(machine: str) -> str:
    return "amd64" if machine in ("x86_64", "AMD64") else "arm64"


def main(argv: list[str] | None = None, *, repo: Path = REPO) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bin-dir", type=Path, default=Path("/opt/workers"))
    parser.add_argument("--out", type=Path, default=Path("/out"))
    parser.add_argument("--cpuinfo", type=Path, default=Path("/proc/cpuinfo"))
    parser.add_argument("--machine", default=platform.machine())
    args = parser.parse_args(argv)
    cpuinfo = args.cpuinfo.read_text(encoding="utf-8", errors="replace")
    if arch_name(args.machine) == "amd64" and is_emulated(cpuinfo):
        print("release_gates_run: this processor is emulated; an emulated run proves nothing about x86-64",
              file=sys.stderr)
        return 1
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    (out / "cpuinfo.txt").write_text(cpuinfo, encoding="utf-8")
    digests = {name: mat_common.worker_digest(args.bin_dir / name) for name in ("bmat", "bqchem")}
    (out / "digests.json").write_text(json.dumps(digests, indent=1) + "\n", encoding="utf-8")
    failed = run_steps(steps(repo, args.bin_dir, out), repo)
    timing, slow = time_runs(args.bin_dir, out / "timing", timed_cases())
    (out / "timing.json").write_text(json.dumps(timing, indent=1) + "\n", encoding="utf-8")
    for name in failed + slow:
        print(f"release_gates_run: {name} failed", file=sys.stderr)
    return 1 if failed + slow else 0


if __name__ == "__main__":
    raise SystemExit(main())
