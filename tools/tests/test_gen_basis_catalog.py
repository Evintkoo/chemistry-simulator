import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest
import rfc8785

import gen_basis_catalog as gen

DATA = gen.DATA
CATALOG = json.loads((DATA / "basis-catalog.json").read_bytes())
ENTRIES = {e["name"]: e for e in CATALOG["entries"]}
SCRIPT = Path(gen.__file__)


def shells(name, z):
    return [s for s in ENTRIES[name]["shells"] if s["z"] == z]


def check(data):
    command = [sys.executable, str(SCRIPT), "--check", "--data-dir", str(data)]
    return subprocess.run(command, capture_output=True, text=True, encoding="utf-8")


def test_regeneration_is_identical():
    result = check(DATA)
    assert result.returncode == 0, result.stderr


def test_entry_sha_matches_source_file():
    assert sorted(ENTRIES) == ["6-31g", "sto-3g"]
    assert [e["name"] for e in CATALOG["entries"]] == ["6-31g", "sto-3g"]
    for name, entry in ENTRIES.items():
        assert entry["sha256"] == hashlib.sha256((DATA / "bse" / f"{name}.json").read_bytes()).hexdigest()
        assert entry["source"] == "basis-set-exchange 0.12"
        assert entry["version"]
    assert CATALOG["schema"] == "basis-catalog/1"
    assert CATALOG["bse_version"] == "0.12"


def test_elements_1_to_10():
    for entry in ENTRIES.values():
        zs = [s["z"] for s in entry["shells"]]
        assert sorted(set(zs)) == list(range(1, 11))
        assert zs == sorted(zs)


def test_l_order_and_sp_split():
    assert [s["l"] for s in shells("sto-3g", 6)] == [0, 0, 1]
    assert [s["l"] for s in shells("6-31g", 8)] == [0, 0, 0, 1, 1]


def test_ao_counts():
    def count(name):
        return sum(1 if s["l"] == 0 else 3 for z in (8, 1, 1) for s in shells(name, z))

    assert count("sto-3g") == 7
    assert count("6-31g") == 13


def test_catalog_is_canonical():
    raw = (DATA / "basis-catalog.json").read_bytes()
    assert raw == rfc8785.dumps(json.loads(raw))


def test_mutated_exponent_detected(tmp_path):
    copy = tmp_path / "data"
    shutil.copytree(DATA, copy)
    assert check(copy).returncode == 0
    catalog = json.loads((copy / "basis-catalog.json").read_bytes())
    catalog["entries"][0]["shells"][0]["exponents"][0] += 1.0
    (copy / "basis-catalog.json").write_bytes(rfc8785.dumps(catalog))
    result = check(copy)
    assert result.returncode == 1
    assert "differs: basis-catalog.json" in result.stderr


def test_sp_rows_match_source():
    source = json.loads((DATA / "bse" / "sto-3g.json").read_bytes())
    (sp,) = [s for s in source["elements"]["6"]["electron_shells"] if s["angular_momentum"] == [0, 1]]
    valence = shells("sto-3g", 6)[1:]
    assert [s["l"] for s in valence] == [0, 1]
    for shell, row in zip(valence, sp["coefficients"]):
        assert shell["coefficients"] == [float(x) for x in row]
        assert shell["exponents"] == [float(x) for x in sp["exponents"]]


def test_row_count_mismatch_fails():
    shell = {"angular_momentum": [0, 1], "exponents": ["1.0"], "coefficients": [["1.0"]]}
    with pytest.raises(ValueError, match="1 coefficient rows for 2 angular momenta"):
        gen.shells_of([shell], 6)
    shell["coefficients"].append(["2.0"])
    assert [s["l"] for s in gen.shells_of([shell], 6)] == [0, 1]


def test_without_check_the_catalog_is_written(tmp_path):
    copy = tmp_path / "data"
    shutil.copytree(DATA, copy)
    (copy / "basis-catalog.json").unlink()
    assert gen.main(["--data-dir", str(copy)]) == 0
    assert (copy / "basis-catalog.json").read_bytes() == (DATA / "basis-catalog.json").read_bytes()
