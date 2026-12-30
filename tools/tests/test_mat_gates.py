import hashlib
import json
import os
import subprocess

import pytest

import mat_gates
from test_mat_common import bmat_path

C6_KEYS = {"gate", "status", "tests", "observed", "target", "commit", "workerDigests", "arch"}
IDENTITY = {"commit": "abc", "workerDigests": {"bmat": "sha256:" + "0" * 64}, "arch": "arm64"}


def report(*names, stop="Complete"):
    return {"choices": [{"name": f"mat.x.{n}", "observation": {"stop": stop}} for n in names]}


def test_a_missing_or_failed_test_fails_the_gate():
    assert mat_gates.test_gate(IDENTITY, "G", ["a", "b"], report("a", "b"))["status"] == "pass"
    assert mat_gates.test_gate(IDENTITY, "G", ["a", "missing"], report("a"))["status"] == "fail"
    assert mat_gates.test_gate(IDENTITY, "G", ["a"], report("a", stop="Failed"))["status"] == "fail"
    # A longer name that only ends the same way is another test.
    assert not mat_gates.test_passes("a", report("xa"))


def test_verify_cases_decide_the_reference_gate():
    good = {"case": "nist/c1", "status": "pass"}
    row = mat_gates.test_gate(IDENTITY, "M-G05", ["a"], report("a"), [good, {"case": "c2", "status": "not_run"}])
    assert (row["status"], row["observed"], row["target"]) == ("fail", 1, 0)
    assert mat_gates.test_gate(IDENTITY, "M-G05", ["a"], report("a"), [good])["status"] == "pass"
    assert mat_gates.test_gate(IDENTITY, "M-G05", ["a"], report("a"), [])["status"] == "fail"


def test_missing_rows_fail(tmp_path):
    [row] = mat_gates.experiment_rows(IDENTITY, "E-M02", tmp_path / "E-M02" / "rows.json")
    assert row["status"] == "fail" and set(row) == C6_KEYS


@pytest.mark.parametrize("key, value", [("commit", "def"), ("arch", "amd64"),
                                        ("workerDigests", {"bmat": "sha256:" + "1" * 64})])
def test_a_row_of_another_build_fails(tmp_path, key, value):
    row = mat_gates.gate_row(IDENTITY, "E-M02", "pass", ["t"])
    path = tmp_path / "rows.json"
    path.write_text(json.dumps([row, {**row, key: value}]))
    assert [r["status"] for r in mat_gates.experiment_rows(IDENTITY, "E-M02", path)] == ["pass", "fail"]


def test_every_gate_has_a_row(tmp_path):
    rows = mat_gates.gates(IDENTITY, report(), [], tmp_path)
    assert {r["gate"] for r in rows} == {f"M-G{i:02d}" for i in range(1, 13)} | {f"E-M0{i}" for i in range(1, 5)}
    [g12] = [r for r in rows if r["gate"] == "M-G12"]
    assert (g12["status"], g12["reason"]) == ("not_applicable", "D16")


def test_a_report_of_another_commit_is_refused(tmp_path):
    path = tmp_path / "r.json"
    path.write_text(json.dumps(report("a")))
    with pytest.raises(mat_gates.Refused):
        mat_gates.saved_report(path, "abc")
    (tmp_path / "r.json.commit").write_text("def\n")
    with pytest.raises(mat_gates.Refused):
        mat_gates.saved_report(path, "abc")
    (tmp_path / "r.json.commit").write_text("abc\n")
    assert mat_gates.saved_report(path, "abc") == report("a")


@pytest.mark.heavy
def test_rows_carry_the_digest_of_the_binary(tmp_path):
    bin = bmat_path()
    saved = tmp_path / "r.json"
    saved.write_text(json.dumps(report()))
    (tmp_path / "r.json.commit").write_text(mat_gates.mat_common.bmat_version(bin)["git"])
    out = tmp_path / "out"
    assert mat_gates.main(["--bin", str(bin), "--out", str(out), "--test-report", str(saved)]) == 1
    digest = "sha256:" + hashlib.sha256(bin.read_bytes()).hexdigest()
    rows = json.loads((out / "gates.json").read_text())
    assert rows and all(C6_KEYS <= set(r) and r["workerDigests"] == {"bmat": digest} for r in rows)


def program(folder, name: str, body: str) -> None:
    folder.mkdir(exist_ok=True)
    (folder / name).write_text(f"#!/bin/sh\n{body}\n")
    (folder / name).chmod(0o755)


def test_a_verify_that_breaks_down_is_refused(tmp_path):
    program(tmp_path, "bmat", "echo broken >&2; exit 3")
    with pytest.raises(mat_gates.Refused, match="exited 3: broken"):
        mat_gates.verify_cases(tmp_path / "bmat", "sha256:0")
    # 1 is a case that failed: the rows still count.
    program(tmp_path, "bmat", "echo '{\"case\":\"c\",\"status\":\"fail\"}'; exit 1")
    assert mat_gates.verify_cases(tmp_path / "bmat", "sha256:0") == [{"case": "c", "status": "fail"}]


def test_the_test_report_is_saved_with_its_commit(tmp_path, monkeypatch):
    # run_tests goes through heavy.py: its own lock here, so it never waits for the machine's.
    monkeypatch.setenv("BSTUDIO_HEAVY_LOCK", str(tmp_path / "heavy.lock"))
    bin_dir = tmp_path / "bin"
    program(bin_dir, "blood", "echo '{\"choices\":[]}'")
    monkeypatch.setenv("PATH", f"{bin_dir}{os.pathsep}{os.environ['PATH']}")
    assert mat_gates.run_tests(tmp_path) == {"choices": []}
    head = subprocess.run(["git", "-C", str(mat_gates.REPO), "rev-parse", "HEAD"], capture_output=True,
                          text=True, check=True).stdout
    assert (tmp_path / "test-report.json.commit").read_text() == head
    program(bin_dir, "blood", "echo not-a-report; echo no compiler >&2")
    with pytest.raises(mat_gates.Refused, match="no compiler"):
        mat_gates.run_tests(tmp_path)


@pytest.mark.heavy
def test_a_report_of_another_build_stops_the_gates(tmp_path, capsys):
    stale = tmp_path / "r.json"
    stale.write_text(json.dumps(report()))
    args = ["--bin", str(bmat_path()), "--out", str(tmp_path / "out"), "--test-report", str(stale)]
    assert mat_gates.main(args) == 2
    assert "is not from commit" in capsys.readouterr().err
