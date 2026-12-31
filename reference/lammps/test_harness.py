"""The harness against real LAMMPS. Runs only inside the harness container."""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import fetch_nist  # noqa: E402
import gen_fixtures  # noqa: E402
import time_snapshots  # noqa: E402

import lammps  # noqa: E402  (the harness container has it; anywhere else these tests must fail)

pytestmark = pytest.mark.heavy

NIST = gen_fixtures.FIXTURES / "nist"
LAMMPS = gen_fixtures.FIXTURES / "lammps"
KEYS = {"schema", "engine", "input_sha256", "convention", "cell", "positions", "energy_total",
        "forces", "virial"}
RUN_KEYS = {"velocities", "dt", "steps", "final_positions", "final_energy_total"}


def committed() -> dict[str, dict]:
    return {p.stem: json.loads(p.read_text(encoding="ascii")) for p in sorted(LAMMPS.glob("*.json"))}


def phi(r: float) -> float:
    return 4.0 * (r**-12 - r**-6)


def dphi(r: float) -> float:
    return 4.0 * (-12.0 * r**-13 + 6.0 * r**-7)


def test_extra_pair_is_installed():
    lmp = lammps.lammps(cmdargs=["-log", "none", "-screen", "none", "-nocite"])
    try:
        assert "EXTRA-PAIR" in lmp.installed_packages
    finally:
        lmp.close()


def test_require_package_refuses():
    with pytest.raises(RuntimeError, match="EXTRA-PAIR"):
        gen_fixtures.require_package([])


@pytest.mark.parametrize("r", [0.95, 1.2, 2.4])
def test_smooth_linear_is_the_force_shift_formula(r):
    case = next(c for c in gen_fixtures.cases() if c["name"] == f"pair{r}_force_shift_rc2.5")
    got = gen_fixtures.run_case(case, "test")
    d = case["positions"][1][0] - case["positions"][0][0]
    want = phi(d) - phi(2.5) - (d - 2.5) * dphi(2.5)
    assert math.isclose(got["energy_total"], want, rel_tol=1e-12, abs_tol=1e-12)


def test_fixtures_have_all_keys():
    fixtures = committed()
    assert len(fixtures) == len(gen_fixtures.cases())
    for name, fixture in fixtures.items():
        assert set(fixture) == KEYS | (RUN_KEYS if name.startswith("nve") else set()), name
        assert fixture["engine"]["version"] and len(fixture["input_sha256"]) == 64


def test_regeneration_reproduces_committed_numbers(tmp_path):
    names = gen_fixtures.generate(tmp_path, "test")
    fixtures = committed()
    assert sorted(names) == sorted(fixtures)
    for name in names:
        new = json.loads((tmp_path / f"{name}.json").read_text(encoding="ascii"))
        old = fixtures[name]
        assert new["input_sha256"] == old["input_sha256"], name
        for key in ("energy_total", "virial", "forces", "final_positions", "final_energy_total"):
            if key in old:
                _close(new[key], old[key], f"{name}.{key}")


def _close(a, b, where: str) -> None:
    if isinstance(b, list):
        assert len(a) == len(b), where
        for x, y in zip(a, b, strict=True):
            _close(x, y, where)
    else:
        assert math.isclose(a, b, rel_tol=1e-12, abs_tol=1e-12), where


def test_nist_table_has_every_configuration_and_scheme():
    rows = json.loads((NIST / "cuboid.json").read_text(encoding="ascii"))["rows"]
    assert len({(r["configuration"], r["cutoff_mode"], r["cutoff"]) for r in rows}) == len(rows) == 12


def _source_urls(tarball: Path) -> list[str]:
    source = NIST / "source"
    return ["--cuboid-url", (source / "cuboid.html").as_uri(), "--eos-url", (source / "eos.html").as_uri(),
            "--tarball-url", tarball.as_uri()]


def test_fetch_reproduces_committed_json(tmp_path):
    tarball = NIST / "source" / "ljsampleconfigurations.tar.gz"
    assert fetch_nist.main([*_source_urls(tarball), "--out", str(tmp_path)]) == 0
    made = [p.relative_to(tmp_path) for p in sorted(tmp_path.rglob("*.json"))]
    assert len(made) == 6
    for path in made:
        assert (tmp_path / path).read_bytes() == (NIST / path).read_bytes(), str(path)


def test_saved_pages_carry_no_access_token(tmp_path):
    source = NIST / "source"
    pages = {}
    for name in ("cuboid.html", "eos.html"):
        text = (source / name).read_bytes()
        assert b'_access_token":"REDACTED"' in text, name
        pages[name] = tmp_path / name
        pages[name].write_bytes(text.replace(b'_access_token":"REDACTED"', b'_access_token":"pk.made-up"'))
    out = tmp_path / "out"
    assert fetch_nist.main(["--cuboid-url", pages["cuboid.html"].as_uri(), "--eos-url", pages["eos.html"].as_uri(),
                            "--tarball-url", (source / "ljsampleconfigurations.tar.gz").as_uri(), "--out", str(out)]) == 0
    for name in pages:
        assert (out / "source" / name).read_bytes() == (source / name).read_bytes(), name


def test_fetch_refuses_an_altered_tarball(tmp_path):
    altered = tmp_path / "altered.tar.gz"
    altered.write_bytes((NIST / "source" / "ljsampleconfigurations.tar.gz").read_bytes() + b"x")
    assert fetch_nist.main([*_source_urls(altered), "--out", str(tmp_path / "out")]) != 0
    assert not (tmp_path / "out").exists()


def test_time_snapshot_reports_positive_times(tmp_path, capsys):
    cell, positions = gen_fixtures.jittered_fcc(4, 0.8)
    snapshot = tmp_path / "s.json"
    snapshot.write_text(json.dumps({"cell": cell, "positions": positions, "cutoff": 2.5,
                                    "cutoff_mode": "force_shift", "sigma": 1.0, "epsilon": 1.0}))
    assert time_snapshots.main([str(snapshot)]) == 0
    [result] = json.loads(capsys.readouterr().out)
    assert result["atoms"] == 256
    assert result["pair_s"] > 0 and result["loop_s"] > 0


def test_main_writes_fixtures(tmp_path, monkeypatch):
    monkeypatch.setenv("REFERENCE_IMAGE_DIGEST", "test")
    assert gen_fixtures.main(["--out", str(tmp_path)]) == 0
    assert len(list(tmp_path.glob("*.json"))) >= 30
