"""The pure parts of the gate tool, on temporary inputs."""

from __future__ import annotations

import hashlib
import json
import subprocess
from pathlib import Path

import pytest

import qc_experiments as qc
import qc_gates

REPO = Path(__file__).resolve().parents[2]


def run_info(out: Path) -> dict:
    return {"commit": "c" * 40, "digest": "sha256:" + "0" * 64, "arch": "arm64", "run_id": "r1",
            "out": out}


def choice(name: str, stop: str = "Complete", refusal: str = "") -> dict:
    return {"name": name, "refusal": refusal, "observation": {"stop": stop}}


def report(*choices: dict, **extra) -> dict:
    return {"choices": list(choices), "refusals": [], "exclusions": [], **extra}


def test_missing_test_is_fail():
    results = qc_gates.test_results(report(choice("qc.boys.boys_at_zero")))
    assert qc_gates.judge_tests(["boys_at_zero"], results)[0] == "pass"
    status, observed = qc_gates.judge_tests(["boys_at_zero", "boys_derivative"], results)
    assert status == "fail" and observed == "boys_derivative: missing"
    assert qc_gates.judge_tests([], results)[0] == "fail"


def test_skipped_test_is_fail():
    results = qc_gates.test_results(
        report(exclusions=[{"name": "qc.eri.ssss_analytic", "why": "later"}]))
    assert qc_gates.judge_tests(["ssss_analytic"], results) == ("fail", "ssss_analytic: skipped")


def test_failed_and_refused_tests_are_fail():
    results = qc_gates.test_results(report(
        choice("qc.a.one", stop="Failed"),
        {"name": "qc.a.two", "refusal": "no build", "observation": None},
        refusals=[{"name": "qc.a.three", "why": "type error"}]))
    assert results == {"one": "fail", "two": "fail", "three": "fail"}


def test_row_has_every_key(tmp_path):
    (tmp_path / "raw.csv").write_bytes(b"a\n")
    row = qc_gates.make_row("Q-G03", "pass", ["boys_at_zero"], "1 of 1", "T_BOYS",
                            run_info(tmp_path), [tmp_path / "raw.csv", tmp_path / "absent"])
    assert sorted(row) == ["arch", "artifacts", "commit", "gate", "observed", "run_id", "status",
                           "target", "tests", "workerDigests"]
    assert row["workerDigests"] == {"bqchem": "sha256:" + "0" * 64}
    assert row["artifacts"] == [{"path": "raw.csv", "sha256": hashlib.sha256(b"a\n").hexdigest()}]


def test_worker_digest_is_binary_sha256(tmp_path):
    binary = tmp_path / "bqchem"
    binary.write_bytes(b"engine")
    assert qc_gates.worker_digest(binary) == "sha256:" + hashlib.sha256(b"engine").hexdigest()


def test_missing_bin_is_error(tmp_path, capsys):
    with pytest.raises(qc_gates.GateError, match="no binary"):
        qc_gates.worker_digest(tmp_path / "bqchem")
    assert qc_gates.main(["--bin", str(tmp_path / "bqchem"), "--out", str(tmp_path / "out")]) == 1
    assert "no binary" in capsys.readouterr().err


def test_deferred_gates_are_not_applicable(tmp_path):
    rows = qc_gates.deferred_rows(run_info(tmp_path))
    assert [(r["gate"], r["status"], r["reason"]) for r in rows] == [
        (g, "not_applicable", "D15") for g in ("Q-G11", "Q-G12", "Q-G13")]


def test_changed_reference_is_fail_not_not_run(tmp_path):
    document = qc.e_q02_cases()[:2]
    references = tmp_path / "references"
    references.mkdir()
    (references / "e-q02-cases.json").write_bytes(qc.cases_bytes(document[:1]))
    (references / "e-q02.json").write_text(json.dumps({"input_sha256": "0", "points": []}),
                                           encoding="utf-8")
    # The pilot refuses the reference before it would start the binary.
    row = qc_gates.pilot_row("E-Q02", tmp_path / "never-started", run_info(tmp_path),
                             references=references, document=document)
    assert row["status"] == "fail" and "differs from the cases" in row["observed"]


def test_dirty_tree_refused(tmp_path):
    def git(*args: str) -> None:
        subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", *args],
                       cwd=tmp_path, check=True)

    (tmp_path / "a.txt").write_text("1", encoding="utf-8")
    git("init", "-q")
    git("add", "a.txt")
    git("commit", "-qm", "a")
    assert len(qc_gates.clean_commit(tmp_path)) == 40
    (tmp_path / "a.txt").write_text("2", encoding="utf-8")
    with pytest.raises(qc_gates.GateError, match="not clean"):
        qc_gates.clean_commit(tmp_path)


def test_report_missing_named_test_is_fail():
    every = [t for tests in qc_gates.TEST_GATES.values() for t in tests]
    full = qc_gates.test_results(report(*[choice(f"qc.x.{t}") for t in every]))
    assert all(qc_gates.judge_tests(t, full)[0] == "pass" for t in qc_gates.TEST_GATES.values())
    short = {k: v for k, v in full.items() if k != "energies_match_pyscf"}
    assert qc_gates.judge_tests(qc_gates.TEST_GATES["Q-G07"], short)[0] == "fail"


def test_every_named_test_exists():
    sources = "".join(p.read_text(encoding="utf-8")
                      for g in qc_gates.TEST_GLOBS for p in REPO.glob(g))
    for tests in qc_gates.TEST_GATES.values():
        for name in tests:
            assert f'test "{name}"' in sources, name


def test_every_gate_of_the_plan_has_a_row():
    gates = [*qc_gates.TEST_GATES, *qc_gates.PILOTS, *qc_gates.DEFERRED]
    assert sorted(gates) == sorted(
        [f"Q-G{i:02d}" for i in range(1, 15)] + ["Q-A17", "Q-A19", "E-Q01", "E-Q02", "E-Q04",
                                                 "E-Q05"])
