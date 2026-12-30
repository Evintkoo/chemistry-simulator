"""Every browser spec of this directory is run by a chromium step, and every file a step names exists."""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def test_every_spec_is_in_a_chromium_step():
    steps = json.loads((HERE / "ci.steps.json").read_text(encoding="utf-8"))
    named = {arg for step in steps if "--project=chromium" in step["argv"]
             for arg in step["argv"] if arg.endswith(".spec")}
    missing = sorted(p.stem for p in HERE.glob("*.spec.ts") if p.stem not in named)
    assert missing == []


def test_every_file_named_by_a_step_exists():
    steps = json.loads((HERE / "ci.steps.json").read_text(encoding="utf-8"))
    for step in steps:
        for arg in step["argv"]:
            if arg.endswith(".spec"):
                assert (HERE / f"{arg}.ts").is_file(), f"{step['name']}: {arg}"
            elif "/" in arg:
                assert (HERE.parents[2] / arg).exists(), f"{step['name']}: {arg}"
