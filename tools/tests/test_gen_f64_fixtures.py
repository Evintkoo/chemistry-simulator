import json

import gen_f64_fixtures as gen


def points(fn: str) -> dict:
    return {p["x_bits"]: p["y_bits"] for p in gen.build()["points"] if p["fn"] == fn}


def test_sqrt_4_is_2():
    assert gen.reference("sqrt", 4.0) == 2.0
    assert gen.bits(gen.reference("sqrt", 4.0)) == 0x4000000000000000


def test_known_values():
    assert points("exp")[gen.bits(0.0)] == gen.bits(1.0)
    assert points("ln")[gen.bits(1.0)] == gen.bits(0.0)
    assert points("exp")[gen.bits(1.0)] == 0x4005BF0A8B145769  # e


def test_point_counts():
    assert [len(points(fn)) for fn in ("sqrt", "exp", "erf", "ln")] == [14, 14, 14, 13]


def test_regeneration_is_byte_identical(tmp_path):
    assert gen.main(["--out", str(tmp_path / "a.json")]) == 0
    assert gen.main(["--out", str(tmp_path / "b.json")]) == 0
    first = (tmp_path / "a.json").read_bytes()
    assert first == (tmp_path / "b.json").read_bytes()
    assert first == gen.OUT.read_bytes()
    assert json.loads(first)["schema"] == "f64-functions/1"
