"""Each case changes one field of an otherwise passing set of sessions."""
from __future__ import annotations

from pathlib import Path

import sys

import subprocess

import json

import pytest

import release_usability as usability


def session(name: str, finishes: bool = True) -> dict:
    return {"participant": name, "date": "2027-01-01", "commit": "c1", "os": "macos", "started": True,
            "tasks": [{"id": "starter", "edition": "materials", "completed": finishes, "minutes": 10,
                       "help_given": False}],
            "named_units": True, "named_model": True, "exported": True, "blockers": []}


def passing() -> list[dict]:
    return [session("P1"), session("P2"), session("P3", finishes=False)]


def test_the_passing_set_passes():
    assert usability.score(passing(), "c1") == []


def two_sessions(s):
    del s[2]


def duplicate(s):
    s[2]["participant"] = "P1"


def not_started(s):
    s[2]["started"] = False


def helped(s):
    s[0]["tasks"][0]["help_given"] = True


def one_finisher(s):
    s[1]["tasks"][0]["completed"] = False


def no_units(s):
    s[0]["named_units"] = False


def no_model(s):
    s[0]["named_model"] = False


def no_export(s):
    s[0]["exported"] = False


def mixed_commits(s):
    s[2]["commit"] = "c2"


@pytest.mark.parametrize("change", [two_sessions, duplicate, not_started, helped, one_finisher, no_units,
                                    no_model, no_export, mixed_commits])
def test_one_changed_field_fails(change):
    sessions = passing()
    change(sessions)
    assert usability.score(sessions, "c1") != []


def test_command_scores_files(tmp_path):
    for entry in passing():
        (tmp_path / f"{entry['participant']}.json").write_text(json.dumps(entry))
    assert usability.main(["score", "--sessions", str(tmp_path), "--commit", "c1"]) == 0
    assert usability.main(["score", "--sessions", str(tmp_path), "--commit", "c2"]) == 1
    assert usability.main(["score", "--sessions", str(tmp_path / "none"), "--commit", "c1"]) == 1


def test_the_script_answers_help():
    script = Path(__file__).resolve().parents[1] / "release_usability.py"
    done = subprocess.run([sys.executable, str(script), "--help"], capture_output=True, text=True, check=False)
    assert done.returncode == 0 and "usage:" in done.stdout


def test_a_session_that_is_not_json_is_reported(tmp_path, capsys):
    (tmp_path / "P1.json").write_text("{")
    assert usability.main(["score", "--sessions", str(tmp_path), "--commit", "c"]) == 1
    assert "release_usability:" in capsys.readouterr().err
