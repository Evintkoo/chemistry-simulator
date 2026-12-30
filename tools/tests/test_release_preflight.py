import pytest

import release_preflight

PEOPLE = """# people
- licence: none, private
- amd64-laptop: A
- participant: B
- participant: C
- participant: D
- reviewer: E
"""
GOOD = {
    "clean": True, "ci_green": True, "integration": True, "docker": True, "compose": "2.39.3\n",
    "free_gb": 40.0, "load": 9.9, "buildx": "linux/amd64, linux/arm64", "people": PEOPLE,
    "help": {t: "--bin PATH --out DIR" for t in release_preflight.ENGINE_TOOLS},
    "editions": ["materials", "quantum"], "evidence10": True,
}


def failed(facts, part="b"):
    return [name for name, ok in release_preflight.decide(facts, part) if not ok]


def test_all_good_exits_0(capsys):
    assert release_preflight.main(["--part", "b"], facts=GOOD) == 0
    lines = capsys.readouterr().out.splitlines()
    assert len(lines) == 15
    assert all(line.startswith("PASS  ") for line in lines)


@pytest.mark.parametrize("change, row", [
    ({"clean": False}, "plan 06 merged"),
    ({"ci_green": False}, "plan 06 merged"),
    ({"integration": False}, "plan 06 merged"),
    ({"docker": False}, "docker info"),
    ({"compose": "2.39.2"}, "Compose"),
    ({"compose": ""}, "Compose"),
    ({"free_gb": 39.9}, "40 GB"),
    ({"load": 10.0}, "load below"),
    ({"buildx": "linux/arm64"}, "buildx"),
    ({"people": PEOPLE.replace("- licence: none, private", "- licence:")}, "licence"),
    ({"help": {"tools/mat_gates.py": "--bin --out", "tools/qc_gates.py": "--bin"}}, "qc_gates"),
    ({"help": {"tools/qc_gates.py": "--bin --out"}}, "mat_gates"),
    ({"editions": ["quantum"]}, "plan 07"),
    ({"editions": ["materials"]}, "plan 08"),
    ({"evidence10": False}, "plan 10"),
    ({"people": PEOPLE.replace("- amd64-laptop: A\n", "")}, "x86-64"),
    ({"people": PEOPLE.replace("- participant: D", "- participant: C")}, "participants"),
    ({"people": PEOPLE.replace("- reviewer: E", "- reviewer: ")}, "reviewer"),
])
def test_preflight_decisions(change, row, capsys):
    facts = GOOD | change
    assert any(row in name for name in failed(facts))
    assert release_preflight.main(["--part", "b"], facts=facts) == 1
    assert "FAIL  " in capsys.readouterr().out


def test_part_a_does_not_ask_for_part_b_things():
    facts = GOOD | {"editions": [], "evidence10": False, "help": {}}
    assert failed(facts, "a") == []
    assert len(release_preflight.decide(facts, "a")) == 7
