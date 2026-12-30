import hashlib
import json
import shutil

import qc_gen_basis_blood as gen


def copy_data(tmp_path):
    data = tmp_path / "data"
    shutil.copytree(gen.DATA, data)
    return data


def test_committed_file_is_what_the_tool_writes(tmp_path):
    out = tmp_path / "basis_data.blood"
    assert gen.main(["--out", str(out)]) == 0
    assert out.read_bytes() == gen.OUT.read_bytes()


def test_constants_hold_the_source_bytes_and_catalog_strings():
    text = gen.render(gen.DATA)
    catalog = json.loads((gen.DATA / "basis-catalog.json").read_bytes())
    assert len(catalog["entries"]) == 2
    for entry in catalog["entries"]:
        source = (gen.DATA / "bse" / f"{entry['name'].lower()}.json").read_text("utf-8")
        assert f'r#"{source}"#' in text
        assert f'r#"{entry["sha256"]}"#' in text
        assert hashlib.sha256(source.encode("utf-8")).hexdigest() == entry["sha256"]


def test_source_digest_mismatch_fails(tmp_path, capsys):
    data = copy_data(tmp_path)
    out = tmp_path / "basis_data.blood"
    assert gen.main(["--data", str(data), "--out", str(out)]) == 0
    out.unlink()
    source = data / "bse" / "sto-3g.json"
    edited = bytearray(source.read_bytes())
    edited[edited.index(b"1")] = ord("2")
    source.write_bytes(bytes(edited))
    assert gen.main(["--data", str(data), "--out", str(out)]) == 1
    assert not out.exists()
    assert "sha256" in capsys.readouterr().err


def test_raw_string_terminator_is_refused():
    try:
        gen._raw('a"#b')
    except gen.BasisDataError:
        return
    raise AssertionError("accepted a raw string terminator")
