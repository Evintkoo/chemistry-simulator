import json
import subprocess

import pytest

import mat_mutate
from mat_mutate import Mutant

SOURCE = """namespace tiny.a

pub fn two() -> u64 { 2 }

pub fn unused() -> u64 { 7 }

test "two_is_two" { assert two() == 2 }
"""
FILE = "src/a.blood"


@pytest.fixture
def project(tmp_path):
    """A committed one-file Blood package."""
    root = tmp_path / "project"
    (root / "src").mkdir(parents=True)
    (root / "package.blood").write_text('Package {\n    name: "tiny"\n}\n')
    (root / FILE).write_text(SOURCE)
    for args in (["init", "-q"], ["add", "-A"],
                 ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "t"]):
        subprocess.run(["git", "-C", str(root), *args], check=True)
    return root


def run(project, tmp_path, *mutants):
    out = tmp_path / "report.json"
    code = mat_mutate.main(["--out", str(out)], source=project, mutants=mutants)
    verdicts = {r["id"]: r["verdict"] for r in json.loads(out.read_text())["mutants"]} if out.exists() else {}
    return code, verdicts


def test_the_seven_named_mutants():
    assert [m.id for m in mat_mutate.MUTANTS] == ["M1", "M2", "M3", "M4", "M5", "M6", "M7"]


@pytest.mark.parametrize("find", ["no such text", "u64"])
def test_a_find_string_must_match_exactly_once(find):
    with pytest.raises(mat_mutate.MutationError):
        mat_mutate.apply(SOURCE, Mutant("X", FILE, find, ""))


def test_classify():
    failed = {"name": "t", "observation": {"stop": "Failed"}}
    assert mat_mutate.classify(1, {"choices": [failed], "refusals": []}) == ("caught", ["t"])
    assert mat_mutate.classify(0, {"choices": [], "refusals": []}) == ("survived", [])
    assert mat_mutate.classify(2, {"choices": [], "refusals": [{"name": "t"}]}) == ("invalid", [])
    assert mat_mutate.classify(1, {"choices": [], "refusals": []}) == ("invalid", [])


@pytest.mark.heavy
def test_caught_mutant_exits_0(project, tmp_path):
    assert run(project, tmp_path, Mutant("C", FILE, "{ 2 }", "{ 3 }")) == (0, {"C": "caught"})


@pytest.mark.heavy
def test_identity_survives_and_exits_1(project, tmp_path):
    assert run(project, tmp_path, Mutant("I", FILE, "{ 2 }", "{ 2 }")) == (1, {"I": "survived"})


@pytest.mark.heavy
def test_compile_error_is_invalid_and_exits_1(project, tmp_path):
    assert run(project, tmp_path, Mutant("B", FILE, "{ 2 }", '{ "x" }')) == (1, {"B": "invalid"})


@pytest.mark.heavy
@pytest.mark.parametrize("find", ["no such text", "u64"])
def test_bad_find_string_is_an_error(project, tmp_path, find):
    assert run(project, tmp_path, Mutant("X", FILE, find, "")) == (2, {})
