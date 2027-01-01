from pathlib import Path
import sys
import subprocess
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


def test_the_script_answers_help():
    script = Path(__file__).resolve().parents[1] / "release_preflight.py"
    done = subprocess.run([sys.executable, str(script), "--help"], capture_output=True, text=True, check=False)
    assert done.returncode == 0 and "usage:" in done.stdout


def test_a_command_that_cannot_run_or_takes_too_long_is_a_failure():
    assert release_preflight.output(["/nonexistent/tool"]) == (False, "")
    assert release_preflight.output([sys.executable, "-c", "import time; time.sleep(5)"], timeout=1) == (False, "")
    assert release_preflight.output([sys.executable, "-c", "print(1)"]) == (True, "1\n")


def test_the_facts_of_a_small_real_tree(tmp_path):
    for args in (["init", "-q"], ["config", "user.email", "t@example.invalid"], ["config", "user.name", "t"]):
        subprocess.run(["git", "-C", str(tmp_path), *args], check=True)
    (tmp_path / "tools").mkdir()
    (tmp_path / "tools" / "ci.py").write_text("raise SystemExit(0)\n")
    (tmp_path / "tools" / "mat_gates.py").write_text("print('--bin --out')\n")
    empty = release_preflight.collect("a", tmp_path)
    assert (empty["clean"], empty["ci_green"], empty["integration"]) == (False, True, False)
    assert (empty["editions"], empty["people"], empty["evidence10"], empty["help"]) == ([], "", False, {})
    for path in ("tests/e2e/quantum/quantum.config.ts", "tests/e2e/quantum/ci.steps.json",
                 "tests/integration/helpers/a.ts", "release/people.md", "release/evidence/10/a.json"):
        (tmp_path / path).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / path).write_text(PEOPLE)
    for args in (["add", "-A"], ["commit", "-qm", "c"]):
        subprocess.run(["git", "-C", str(tmp_path), *args], check=True)
    full = release_preflight.collect("b", tmp_path)
    assert (full["clean"], full["integration"], full["evidence10"]) == (True, True, True)
    assert full["editions"] == ["quantum"] and full["people"] == PEOPLE
    assert "--bin --out" in full["help"]["tools/mat_gates.py"] and full["help"]["tools/qc_gates.py"] == ""
    assert full["free_gb"] > 0 and full["load"] >= 0
