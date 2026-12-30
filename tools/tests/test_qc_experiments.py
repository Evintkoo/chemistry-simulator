"""The pure parts of the quantum pilots, and each pilot on a small case list against the binary."""

from __future__ import annotations

import json
import platform
import sys
from pathlib import Path

import pytest

import qc_experiments as qc

REPO = Path(__file__).resolve().parents[2]


def binary() -> Path:
    if sys.platform == "darwin":
        target = "macos-arm64"
    else:
        target = "linux-arm64" if platform.machine() in ("aarch64", "arm64") else "linux-amd64"
    path = REPO / "dist" / "bin" / target / "bqchem"
    if not path.is_file():
        pytest.fail(f"missing {path.relative_to(REPO)}: build it with tools/build.py bqchem")
    return path


def two_point_references(folder: Path) -> list[dict]:
    """A cases file and a curve that agree with each other, for the hash and presence checks."""
    document = qc.e_q02_cases()[:2]
    built = qc.cases_bytes(document)
    (folder / "e-q02-cases.json").write_bytes(built)
    curve = {"pyscf_version": "2.15.1", "input_sha256": qc.sha256(built),
             "points": [{"name": c["name"], "basis": c["basis"], "converged": True,
                         "e_total": -1.0} for c in document]}
    (folder / "e-q02.json").write_text(json.dumps(curve), encoding="utf-8")
    return document


def read(folder: Path, document: list[dict]) -> dict:
    return qc.read_curve(qc.cases_bytes(document), folder / "e-q02-cases.json",
                         folder / "e-q02.json")


def test_angstrom_conversion():
    constants = json.loads((REPO / "packages" / "contracts" / "constants.json").read_bytes())
    first = qc.e_q02_cases()[0]
    assert first["angstrom"] == 0.5
    assert first["atoms"][1]["xyz_bohr"][2] == 0.5 / constants["bohr_in_angstrom"]
    assert first["atoms"][1]["xyz_bohr"][2] == pytest.approx(0.944863062, abs=1e-9)


def test_e_q02_has_all_points():
    document = qc.e_q02_cases()
    distances = qc.e_q02_distances()
    assert len(distances) == 35 and distances[:4] == [0.5, 0.6, 0.7, 0.71]
    assert distances[-2:] == [2.9, 3.0]
    assert len(document) == 70 and len({c["name"] for c in document}) == 70
    points = read(qc.REFERENCE, document)
    assert sorted(points) == sorted(c["name"] for c in document)


def test_e_q02_changed_input_hash_fails(tmp_path):
    document = two_point_references(tmp_path)
    assert len(read(tmp_path, document)) == 2
    changed = json.loads(qc.cases_bytes(document))
    changed[1]["atoms"][1]["xyz_bohr"][2] += 1e-6
    (tmp_path / "e-q02-cases.json").write_bytes(qc.cases_bytes(changed))
    with pytest.raises(qc.ReferenceError_, match="differs"):
        read(tmp_path, document)
    with pytest.raises(qc.ReferenceError_, match="another cases file"):
        read(tmp_path, changed)


def test_e_q02_missing_curve_fails(tmp_path):
    document = two_point_references(tmp_path)
    curve = json.loads((tmp_path / "e-q02.json").read_bytes())
    curve["points"].pop()
    (tmp_path / "e-q02.json").write_text(json.dumps(curve), encoding="utf-8")
    with pytest.raises(qc.ReferenceError_, match=document[1]["name"]):
        read(tmp_path, document)
    (tmp_path / "e-q02.json").unlink()
    with pytest.raises(qc.ReferenceError_, match="missing reference e-q02.json"):
        read(tmp_path, document)


def test_grid_minimum_uses_the_wider_step():
    got = qc.grid_minimum([0.6, 0.7, 0.71], [-1.0, -1.2, -1.1])
    assert got["r_angstrom"] == 0.7 and got["e_total"] == -1.2
    assert got["uncertainty_angstrom"] == pytest.approx(0.05)


def test_e_q04_is_full_factorial():
    matrix = qc.e_q04_matrix(qc.e_q04_molecules())
    assert len(matrix) == 48 and len({m["name"] for m in matrix}) == 48
    for molecule in qc.e_q04_molecules():
        rows = [m for m in matrix if m["molecule"]["name"] == molecule["name"]]
        assert {(m["damping"], m["diis"], m["overlap_threshold"]) for m in rows} == {
            (d, i, s) for d in (0.0, 0.3) for i in (False, True) for s in (1e-10, 1e-8)}


def q04_row(name: str, value: float | None) -> dict:
    return {"name": name, "molecule": "h2", "e_total": value}


def test_e_q04_verdict():
    apart = qc.e_q04_verdict([q04_row("a", -1.0), q04_row("b", -1.0 + 1e-6)], ["a", "b"])
    assert apart["status"] == "pass" and len(apart["distinct_solutions"]["h2"]) == 2
    near = qc.e_q04_verdict([q04_row("a", -1.0), q04_row("b", -1.0 + 1e-8)], ["a", "b"])
    assert near["status"] == "pass" and near["distinct_solutions"] == {}
    dropped = qc.e_q04_verdict([q04_row("a", -1.0)], ["a", "b"])
    assert dropped["status"] == "fail" and dropped["dropped"] == ["b"]
    unconverged = qc.e_q04_verdict([q04_row("a", None)], ["a"])
    assert unconverged["status"] == "pass" and unconverged["energy_spread"] == {"h2": None}


def test_e_q01_verdict():
    good = {"case": "h2", "quantity": "e_total", "residual": 1e-9, "threshold": 1e-7}
    bad = {"case": "he", "quantity": "e_total", "residual": 2e-7, "threshold": 1e-7}
    assert qc.e_q01_verdict([good]) == ("pass", [])
    assert qc.e_q01_verdict([good, bad]) == ("fail", [bad])
    missing = dict(good, residual=None)
    assert qc.e_q01_verdict([missing]) == ("fail", [missing])


def test_e_q05_records_every_size():
    atoms = {c["name"]: len(c["atoms"]) for c in qc.E_Q05_CASES}
    assert atoms == {"h8-sto3g": 8, "h8-631g": 8, "h16-631g": 16, "h32-631g": 32}
    line = qc.hydrogen_line(2)
    assert [a["xyz_bohr"][2] for a in line] == pytest.approx([0.0, 1.4, 5.4, 6.8])
    assert [qc.variant_name(*v) for v in qc.E_Q05_VARIANTS] == [
        "dense", "packed", "direct", "direct-screened"]
    assert qc.BLOCKED_SIZES == (100, 128)
    assert qc.t_screen_from([0.0, 3e-11]) == pytest.approx(3e-10)
    assert qc.t_screen_from([0.0]) == 1e-10


def test_screen_check_excludes_e_q05_cases():
    screened = {c["name"] for c in qc.SCREEN_CASES}
    assert screened == {"h2o-631g", "nh3-sto3g", "water-dimer-631g"}
    assert not screened & {c["name"] for c in qc.E_Q05_CASES}
    dimer = qc.water_dimer()
    assert len(dimer) == 6
    assert dimer[3]["xyz_bohr"][0] - dimer[0]["xyz_bohr"][0] == 12.0


def screen_rows(skipped: int) -> list[dict]:
    return [{"name": c["name"], "delta": 0.0, "skipped": skipped if c["name"] == qc.DIMER else 0}
            for c in qc.SCREEN_CASES]


def test_screen_check_fails_above_threshold(tmp_path):
    budgets = tmp_path / "budgets.yaml"
    budgets.write_text("T_SCREEN: -1\n", encoding="utf-8")
    assert qc.screen_verdict(screen_rows(5), 1e-10) == []
    reasons = qc.screen_verdict(screen_rows(5), qc.read_budget(budgets))
    assert len(reasons) == 3 and all("above T_SCREEN" in r for r in reasons)


def test_screen_check_fails_when_nothing_skipped():
    reasons = qc.screen_verdict(screen_rows(0), 1e-10)
    assert reasons == ["water-dimer-631g skipped no quartet, so the check proves nothing"]


def test_an_unfrozen_budget_is_refused(tmp_path):
    budgets = tmp_path / "budgets.yaml"
    budgets.write_text("T_SCREEN: null\n", encoding="utf-8")
    with pytest.raises(qc.ReferenceError_, match="not frozen"):
        qc.read_budget(budgets)


def test_rss_units():
    assert qc.rss_bytes(2, "linux") == 2048
    assert qc.rss_bytes(2, "darwin") == 2


def test_measure_reports_the_child():
    got = qc.measure([sys.executable, "-c", "print('inner')"])
    assert got["returncode"] == 0 and got["stdout"] == "inner\n"
    assert got["rss_bytes"] > 1_000_000


def test_missing_binary_is_an_error(tmp_path):
    assert qc.main(["e-q04", "--bin", str(tmp_path / "none"), "--out", str(tmp_path)]) == 1


@pytest.mark.heavy
def test_pilots_on_small_cases(tmp_path):
    exe = binary()
    h2 = qc.e_q04_molecules()[0]
    q04 = qc.e_q04(exe, tmp_path / "q04", [h2])
    assert q04["status"] == "pass" and q04["runs"] == 8 and q04["dropped"] == []
    assert q04["energy_spread"]["h2-0.74"] < 1e-7

    q01 = qc.e_q01(exe, tmp_path / "q01", ["h2-sto3g"])
    assert q01["status"] == "pass" and q01["rows"] == 5

    references = tmp_path / "references"
    references.mkdir()
    document = two_point_references(references)
    q02 = qc.e_q02(exe, tmp_path / "q02", references, document)
    # The curve above holds -1.0 for both points, so both must be reported as failures.
    assert q02["points"] == 2 and len(q02["failed"]) == 2 and q02["status"] == "fail"

    q05 = qc.e_q05(exe, tmp_path / "q05", [qc.E_Q05_CASES[0]], repeats=2)
    assert q05["status"] == "pass" and q05["cases"] == ["h8-sto3g"]
    assert max(q05["abs_delta_e"]["h8-sto3g"].values()) < 1e-8

    budgets = tmp_path / "budgets.yaml"
    budgets.write_text("T_SCREEN: 1.0e-6\n", encoding="utf-8")
    screen = qc.screen_check(exe, tmp_path / "screen", budgets)
    assert screen["status"] == "pass", screen["reasons"]
