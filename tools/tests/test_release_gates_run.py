"""The step list and the runner of the gates stage, and the emulation refusal."""
from __future__ import annotations

import json
import subprocess
import sys

import pytest

import release_gates_run as runner

EMULATED = [
    "processor\t: 0\nvendor_id\t: AuthenticAMD\nmodel name\t: QEMU Virtual CPU version 2.5+\n",
    "processor\t: 0\nvendor_id\t: VirtualApple\nmodel name\t: VirtualApple @ 2.50GHz\n",
    "processor\t: 0\nCPU implementer\t: 0x61\nCPU architecture: 8\n",
]
REAL = [
    "processor\t: 0\nvendor_id\t: GenuineIntel\nmodel name\t: Intel(R) Core(TM) i5-8250U\nflags\t: hypervisor avx2\n",
    "processor\t: 0\nvendor_id\t: AuthenticAMD\nmodel name\t: AMD Ryzen 5 5600U\n",
]


def test_emulated_cpuinfo_refuses():
    assert [runner.is_emulated(t) for t in EMULATED] == [True, True, True]
    assert [runner.is_emulated(t) for t in REAL] == [False, False]


def test_steps_are_the_gate_tools_on_the_image_binaries(tmp_path):
    found = runner.steps(runner.REPO, tmp_path / "bin", tmp_path / "out")
    assert [s.name for s in found] == ["blood-test", "blood-test-commit", "mat-em01", "mat-em02", "mat-em03",
                                       "mat-em04", "mat-gates", "qc-gates", "parity"]
    for step in found[2:8]:
        assert str(tmp_path / "bin") in " ".join(step.argv)
    assert not any("--lammps-timing" in s.argv for s in found)


def test_every_step_runs_and_failures_are_named(tmp_path):
    found = [runner.Step("bad", (sys.executable, "-c", "raise SystemExit(3)")),
             runner.Step("out", (sys.executable, "-c", "print('x')"), tmp_path / "deep" / "out.txt")]
    assert runner.run_steps(found, tmp_path) == ["bad"]
    assert (tmp_path / "deep" / "out.txt").read_text() == "x\n"


def test_timed_cases():
    cases = runner.timed_cases()
    assert [name for name, _, _ in cases] == ["m001", "h2", "h2o", "scan-1.0", "scan-1.2", "scan-1.4",
                                              "scan-1.6", "scan-1.8", "field"]
    assert cases[0][2]["sampler"]["steps"] == 10000
    assert cases[-1][2]["grid"]["shape"] == [64, 64, 64]


def test_emulated_amd64_run_reports_nothing(tmp_path):
    (tmp_path / "cpuinfo").write_text(EMULATED[0])
    out = tmp_path / "out"
    assert runner.main(["--cpuinfo", str(tmp_path / "cpuinfo"), "--out", str(out), "--machine", "x86_64"]) == 1
    assert not out.exists()


def test_a_real_processor_runs_every_step_and_names_what_failed(tmp_path, capsys):
    (tmp_path / "cpuinfo").write_text(REAL[0])
    (tmp_path / "bin").mkdir()
    for name in ("bmat", "bqchem"):
        (tmp_path / "bin" / name).write_text("#!/bin/sh\nexit 0\n")
        (tmp_path / "bin" / name).chmod(0o755)
    out = tmp_path / "out"
    # A repository without the gate tools: every step that needs one fails and is named, and the timings still run.
    assert runner.main(["--cpuinfo", str(tmp_path / "cpuinfo"), "--out", str(out), "--machine", "x86_64",
                        "--bin-dir", str(tmp_path / "bin")], repo=tmp_path) == 1
    err = capsys.readouterr().err
    assert "release_gates_run: mat-gates failed" in err
    assert json.loads((out / "digests.json").read_text())["bmat"].startswith("sha256:")
    assert [r["exit"] for r in json.loads((out / "timing.json").read_text())] == [0] * 9


def test_a_run_that_fails_is_named_and_arm_is_not_judged_for_emulation(tmp_path):
    cases = [("h2", "bqchem", {"action": "scf"})]
    (tmp_path / "bqchem").write_text("#!/bin/sh\nexit 3\n")
    (tmp_path / "bqchem").chmod(0o755)
    rows, failed = runner.time_runs(tmp_path, tmp_path / "out", cases)
    assert (rows[0]["exit"], failed) == (3, ["timed h2"])
    assert runner.arch_name("aarch64") == "arm64"


def test_the_script_answers_help():
    done = subprocess.run([sys.executable, str(runner.REPO / "tools" / "release_gates_run.py"), "--help"],
                          capture_output=True, text=True, check=False)
    assert done.returncode == 0 and "--cpuinfo" in done.stdout


def test_a_step_whose_tool_is_not_installed_fails_and_the_next_still_runs(tmp_path, capsys):
    found = [runner.Step("gone", ("/nonexistent/tool",)),
             runner.Step("next", (sys.executable, "-c", "print('x')"), tmp_path / "x.txt")]
    assert runner.run_steps(found, tmp_path) == ["gone"]
    assert (tmp_path / "x.txt").read_text() == "x\n"
    assert "gates: gone:" in capsys.readouterr().err
