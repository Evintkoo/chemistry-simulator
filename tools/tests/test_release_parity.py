"""Parity limits and refusals on literal records, then one real record of the host build."""
from __future__ import annotations

import sys

import subprocess

import json
import math
import os

import pytest

import build
import release_parity as parity


def record(arch="arm64", digest="a") -> dict:
    return {"arch": arch, "git": "c1", "blood_version": "0.0.27",
            "binary_sha256": {"bmat": f"sha256:{digest}", "bqchem": f"sha256:{digest}q"},
            "cases": {"lj-pair-r1.2-truncate": {"energy": [-0.5], "virial": [2.0]},
                      "lj-nve100": {"positions": [1.0, 2.0, 6.0]},
                      "lj-mc1000": {"energy": [-1500.0], "accepted": [412]},
                      "scf-h2": {"e_total": [-1.1]}, "field-h2": {"density": [0.0, 0.4]}}}


def pair():
    return record(), record("amd64", "b")


@pytest.mark.parametrize("case, quantity, limit", [
    ("lj-pair-r0.95-force_shift", "energy", (1e-10, 1e-10)), ("lj-fcc256", "virial", (1e-10, 1e-10)),
    ("lj-nve100", "positions", (1e-8, 1e-8)), ("lj-mc1000", "energy", (1e-8, 1e-8)),
    ("lj-mc1000", "accepted", (0.0, 0.0)), ("scf-h2o", "e_total", (1e-8, 0.0)), ("field-h2", "density", (0.0, 1e-6)),
])
def test_limit_table(case, quantity, limit):
    assert parity.limit_for(case, quantity) == limit


def test_equal_records_of_two_architectures_pass():
    rows = parity.compare(*pair())
    assert len(rows) == 7 and all(r["ok"] for r in rows)


@pytest.mark.parametrize("case, quantity", [
    ("lj-pair-r1.2-truncate", "energy"), ("lj-pair-r1.2-truncate", "virial"), ("lj-nve100", "positions"),
    ("lj-mc1000", "energy"), ("scf-h2", "e_total"), ("field-h2", "density"),
])
def test_value_past_limit_fails(case, quantity):
    a, b = pair()
    atol, rtol = parity.limit_for(case, quantity)
    values = b["cases"][case][quantity]
    values[-1] += 10 * max(atol, rtol * max(map(abs, values)))
    assert [(r["case"], r["quantity"]) for r in parity.compare(a, b) if not r["ok"]] == [(case, quantity)]


def test_mc_acceptance_off_by_one_fails():
    a, b = pair()
    b["cases"]["lj-mc1000"]["accepted"] = [413]
    assert [r["quantity"] for r in parity.compare(a, b) if not r["ok"]] == ["accepted"]


def test_missing_case_fails():
    a, b = pair()
    del b["cases"]["scf-h2"]
    assert [r["case"] for r in parity.compare(a, b) if not r["ok"]] == ["scf-h2"]


def assert_refused(a, b, word):
    with pytest.raises(parity.Refused, match=word):
        parity.compare(a, b)


def test_same_arch_refused():
    assert_refused(record(), record("arm64", "b"), "same_arch")


def test_same_digest_refused():
    assert_refused(record(), record("amd64", "a"), "same_digest")


def test_git_differs_refused():
    a, b = pair()
    b["git"] = "c2"
    assert_refused(a, b, "git_differs")


def test_compare_command_exits_1_on_the_same_record(tmp_path):
    path = tmp_path / "record.json"
    path.write_text(json.dumps(record()))
    assert parity.main(["compare", str(path), str(path), "--out", str(tmp_path / "rows.json")]) == 1
    assert not (tmp_path / "rows.json").exists()


def test_every_case_has_a_limit():
    cases = parity.load_cases()
    assert len(cases) == 16
    assert list(cases)[-1] == "field-h2"
    for name in cases:
        parity.limit_for(name, "energy")


@pytest.mark.heavy
def test_record_on_the_host_build(tmp_path):
    bin_dir = parity.Path(os.environ.get("BSTUDIO_BIN_DIR") or parity.REPO / "dist" / "bin" / build.host_target())
    document = parity.record(bin_dir, tmp_path)
    cases = document["cases"]
    assert len(cases) == 16
    # u(r) = 4 (r^-12 - r^-6) and r du/dr, truncated, at r = 1.2.
    pair_ = cases["lj-pair-r1.2-truncate"]
    r6 = 1.2 ** -6
    assert math.isclose(pair_["energy"][0], 4 * (r6 * r6 - r6), rel_tol=1e-9)
    assert math.isclose(pair_["virial"][0], 24 * (2 * r6 * r6 - r6), rel_tol=1e-9)
    assert 0 < cases["lj-mc1000"]["accepted"][0] < 1000
    assert len(cases["lj-nve100"]["positions"]) == 768
    assert len(cases["field-h2"]["density"]) == 64 ** 3
    assert cases["scf-he"]["e_total"][0] < cases["scf-h2"]["e_total"][0] < 0


def test_a_case_without_a_limit_and_a_record_without_cases_are_refused(tmp_path):
    with pytest.raises(KeyError):
        parity.limit_for("unknown", "energy")
    with pytest.raises(parity.Refused, match="no cases"):
        parity.load_cases(tmp_path)
    a, b = pair()
    a["cases"] = {}
    assert_refused(a, b, "no case")
    with pytest.raises(parity.Refused, match="exited 3"):
        parity.run_engine([sys.executable, "-c", "raise SystemExit(3)"])


@pytest.mark.parametrize("worse, code", [(0.0, 0), (1.0, 1)])
def test_compare_command_writes_rows_and_says_what_differs(tmp_path, capsys, worse, code):
    a, b = pair()
    b["cases"]["scf-h2"]["e_total"][0] += worse
    for name, value in (("a", a), ("b", b)):
        (tmp_path / f"{name}.json").write_text(json.dumps(value))
    args = ["compare", str(tmp_path / "a.json"), str(tmp_path / "b.json"), "--out", str(tmp_path / "out" / "r.json")]
    assert parity.main(args) == code
    assert len(json.loads((tmp_path / "out" / "r.json").read_text())) == 7
    assert ("scf-h2 e_total" in capsys.readouterr().err) == bool(code)


@pytest.mark.heavy
def test_record_command_on_the_host_build(tmp_path):
    bin_dir = parity.REPO / "dist" / "bin" / build.host_target()
    assert parity.main(["record", "--bin-dir", str(bin_dir), "--out", str(tmp_path)]) == 0
    assert len(json.loads((tmp_path / "record.json").read_text())["cases"]) == 16


def test_the_script_answers_help():
    done = subprocess.run([sys.executable, str(parity.REPO / "tools" / "release_parity.py"), "--help"],
                          capture_output=True, text=True, check=False)
    assert done.returncode == 0 and "compare" in done.stdout
