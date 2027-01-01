import sys
import subprocess
"""release_references.py against the real host binaries and copies of the committed fixtures."""
import json
import shutil
from pathlib import Path

import pytest

import build
import release_references

ROOT = Path(__file__).resolve().parents[2]
TARGET = ROOT / "dist" / "bin" / build.host_target()
BMAT, BQCHEM = TARGET / "bmat", TARGET / "bqchem"
ROW_KEYS = {"gate", "datasetVersion", "measured", "tolerance", "status", "inputSha256",
            "engineDigest", "citation"}  # ReferenceRow in packages/contracts/src/api.ts

pytestmark = pytest.mark.heavy


@pytest.fixture
def tree(tmp_path):
    root = tmp_path / "root"
    for part in ("fixtures/reference/materials", "fixtures/reference/quantum",
                 "fixtures/analytic/quantum"):
        shutil.copytree(ROOT / part, root / part)
    (root / "release").mkdir()
    shutil.copy(ROOT / "release" / "citations.json", root / "release")
    return root


def run(tree):
    out = tree / "references.json"
    code = release_references.main(["--bmat", str(BMAT), "--bqchem", str(BQCHEM), "--root",
                                    str(tree), "--out", str(out)])
    assert out.exists() == (code == 0)
    return code, json.loads(out.read_bytes()) if code == 0 else []


def edit(path, change):
    data = json.loads(path.read_bytes())
    change(data)
    path.write_text(json.dumps(data))


def test_both_editions_have_rows(tree):
    code, rows = run(tree)
    assert code == 0
    quantum = [r for r in rows if r["gate"] == "Q-G07"]
    materials = [r for r in rows if r["gate"] == "M-G05"]
    analytic = list((tree / "fixtures" / "analytic" / "quantum").glob("*sto3g.json"))
    assert len(quantum) == len(analytic) >= 2
    assert len(materials) > 0
    assert len({r["datasetVersion"] for r in materials}) == len(materials)
    assert len(rows) == len(quantum) + len(materials)
    assert all(set(r) == ROW_KEYS and r["status"] == "pass" for r in rows)
    assert {r["engineDigest"] for r in quantum} == {release_references.digest_of(BQCHEM)}
    assert {r["engineDigest"] for r in materials} == {release_references.digest_of(BMAT)}
    assert len({(r["datasetVersion"], r["inputSha256"]) for r in rows}) == len(rows)


def break_quantum(tree):
    edit(tree / "fixtures/reference/quantum/pyscf/h2-sto3g.json",
         lambda d: d.update(e_total=d["e_total"] + 1e-6))


def break_materials(tree):
    path = sorted((tree / "fixtures/reference/materials/lammps").glob("*.json"))[0]
    edit(path, lambda d: d.update(energy_total=d["energy_total"] + 1.0))


@pytest.mark.parametrize("change", [break_quantum, break_materials], ids=["quantum", "materials"])
def test_failing_case_stops_the_build(tree, change):
    change(tree)
    assert run(tree)[0] == 1


def test_no_matching_fixture_exits_1(tree, capsys):
    (tree / "fixtures/reference/quantum/pyscf/h2-sto3g.json").unlink()
    assert run(tree)[0] == 1
    assert "no PySCF fixture" in capsys.readouterr().err


def test_missing_citation_exits_1(tree, capsys):
    edit(tree / "release/citations.json", lambda d: d.pop("SRD 173"))
    assert run(tree)[0] == 1
    assert "no citation for 'SRD 173'" in capsys.readouterr().err


def test_null_tolerance_exits_1(tree, tmp_path, capsys):
    # A verifier that reports a pass without a tolerance: a tiny real program in bmat's place.
    row = json.dumps({"gate": "M-G05", "status": "pass", "case": "c", "tolerance": None})
    fake = tmp_path / "bmat"
    fake.write_text(f"#!/usr/bin/env python3\nprint({row!r})\n")
    fake.chmod(0o755)
    with pytest.raises(release_references.Refused, match="c has no tolerance"):
        release_references.materials_rows(fake, tree / "fixtures/reference/materials", {})


@pytest.mark.parametrize("edition", ["materials", "quantum"])
def test_zero_rows_exits_1(tree, edition):
    if edition == "quantum":
        for path in (tree / "fixtures/analytic/quantum").glob("*sto3g.json"):
            path.unlink()
    else:
        shutil.rmtree(tree / "fixtures/reference/materials/lammps")
        edit(tree / "fixtures/reference/materials/nist/cuboid.json", lambda d: d.update(rows=[]))
    assert run(tree)[0] == 1


def test_duplicate_key_exits_1(tree, capsys):
    quantum = tree / "fixtures/analytic/quantum"
    shutil.copy(quantum / "h2-sto3g.json", quantum / "again-sto3g.json")
    assert run(tree)[0] == 1
    assert "duplicate row" in capsys.readouterr().err


def test_materials_rows_name_their_case(tmp_path):
    rows = [{"gate": "M-G05", "status": "pass", "case": case, "tolerance": 1, "measured": 0,
             "reference_version": "v1", "input_sha256": case} for case in ("cubic", "slab")]
    fake = tmp_path / "bmat"
    fake.write_text("#!/usr/bin/env python3\n" + "".join(f"print({json.dumps(r)!r})\n" for r in rows))
    fake.chmod(0o755)
    named = release_references.materials_rows(fake, tmp_path, {"v1": "c"})
    assert [r["datasetVersion"] for r in named] == ["v1/cubic", "v1/slab"]


def test_a_reference_that_did_not_converge_stops_the_build(tree, capsys):
    for path in (tree / "fixtures" / "reference" / "quantum" / "pyscf").glob("*.json"):
        if not path.name.startswith("field-"):
            edit(path, lambda d: d.update(converged=False))
    assert run(tree)[0] == 1
    assert "did not converge" in capsys.readouterr().err


def engine(tmp_path, body):
    """A stand-in binary that behaves as a broken build would: the real one cannot be made to."""
    path = tmp_path / "bqchem"
    path.write_text("#!/bin/sh\n" + body)
    path.chmod(0o755)
    return path


@pytest.mark.parametrize("body, word", [
    ("exit 4\n", "exited 4"),
    ('while [ "$1" != "--out" ]; do shift; done\necho \'{"outcome": "nonconverged"}\' > "$2/manifest.json"\n',
     "ended nonconverged"),
])
def test_an_engine_that_cannot_compute_a_case_stops_the_build(tree, tmp_path, body, word):
    citations = json.loads((tree / "release" / "citations.json").read_bytes())
    with pytest.raises(release_references.Refused, match=word):
        release_references.quantum_rows(engine(tmp_path, body), tree, citations)


def test_the_script_answers_help():
    script = ROOT / "tools" / "release_references.py"
    done = subprocess.run([sys.executable, str(script), "--help"], capture_output=True, text=True, check=False)
    assert done.returncode == 0 and "--bqchem" in done.stdout
