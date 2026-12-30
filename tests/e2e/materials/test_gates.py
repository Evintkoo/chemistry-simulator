"""gates.py against real small processes that write reports."""
import hashlib
import json
import re
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gates  # noqa: E402

WRITE = "import pathlib, sys; pathlib.Path(sys.argv[1]).write_text(sys.argv[2])"


def playwright(*specs: tuple[str, str]) -> gates.Command:
    """A process that reports each (title, status)."""
    report = {"suites": [{"suites": [{"specs": [
        {"title": title, "tests": [{"status": status, "results": [{"status": "passed" if status == "expected" else status}]}]}
        for title, status in specs]}]}]}
    return gates.Command("playwright", (sys.executable, "-c", WRITE, "{report}", json.dumps(report)))


def vitest(*files: tuple[str, str]) -> gates.Command:
    report = {"testResults": [{"name": f"/repo/{name}", "assertionResults": [{"status": status}]} for name, status in files]}
    return gates.Command("vitest", (sys.executable, "-c", WRITE, "{report}", json.dumps(report)))


@pytest.fixture
def binary(tmp_path: Path) -> Path:
    path = tmp_path / "linux-amd64" / "bmat"
    path.parent.mkdir()
    path.write_bytes(b"worker")
    return path


def run(tmp_path: Path, binary: Path, commands: list, *only: str) -> tuple[int, list[dict]]:
    out = tmp_path / "evidence" / "gates.json"
    flags = [f for gate in only for f in ("--only", gate)]
    code = gates.main(["--out", str(out), "--bin", str(binary), *flags], commands)
    return code, json.loads(out.read_text(encoding="utf-8"))


GEOMETRY = f"{gates.MODEL}/geometry.test.ts"
TRAJECTORY = f"{gates.MODEL}/trajectory.test.ts"


def test_all_passing_exits_0(tmp_path, binary):
    commands = [playwright(("T-M-D04 T-M-A17 viewer", "expected"), ("T-M-S02 lab", "expected")),
                vitest((GEOMETRY, "passed"), (TRAJECTORY, "passed"))]
    code, rows = run(tmp_path, binary, commands, "M-A17", "M-S02")
    assert code == 0
    assert [(r["gate"], r["status"], r["observed"]) for r in rows] == [
        ("M-A17", "pass", "3 of 3 passed"), ("M-S02", "pass", "1 of 1 passed")]
    assert rows[0]["workerDigests"] == {"bmat": "sha256:" + hashlib.sha256(b"worker").hexdigest()}
    assert rows[0]["arch"] == "amd64"
    assert re.fullmatch(r"[0-9a-f]{40}|[0-9a-f]{64}", rows[0]["commit"])


@pytest.mark.parametrize("specs", [
    [("T-M-S03 other gate", "expected")],  # the named test is absent
    [("T-M-S02 lab", "skipped")],
    [("T-M-S02 lab", "unexpected")],
    [("T-M-S02 lab", "expected"), ("T-M-S02 second", "flaky")],
])
def test_absent_skipped_or_failed_is_fail(tmp_path, binary, specs):
    code, rows = run(tmp_path, binary, [playwright(*specs)], "M-S02")
    assert code == 1
    assert rows[0]["status"] == "fail"


def test_a_missing_vitest_file_is_fail(tmp_path, binary):
    code, rows = run(tmp_path, binary, [playwright(("T-M-A17 x", "expected")), vitest((GEOMETRY, "passed"))], "M-A17")
    assert (code, rows[0]["status"]) == (1, "fail")


def test_a_stale_report_in_the_output_folder_is_ignored(tmp_path, binary):
    stale = tmp_path / "evidence" / "0-playwright.json"
    stale.parent.mkdir()
    stale.write_text(json.dumps({"suites": [{"specs": [
        {"title": "T-M-S02 old", "tests": [{"status": "expected", "results": [{"status": "passed"}]}]}]}]}))
    silent = gates.Command("playwright", (sys.executable, "-c", "pass"))
    code, rows = run(tmp_path, binary, [silent], "M-S02")
    assert (code, rows[0]["observed"]) == (1, "0 of 0 passed")


def test_every_gate_is_reported(tmp_path, binary):
    _, rows = run(tmp_path, binary, [])
    assert [r["gate"] for r in rows] == ["M-A17", "M-A18", "M-A19", "M-A20", "M-S02", "M-S03", "M-S05", "M-S06",
                                         "M-S07", "M-S08", "M-S14", "M-S17"]


def test_a_missing_binary_exits_2(tmp_path):
    assert gates.main(["--out", str(tmp_path / "g.json"), "--bin", str(tmp_path / "none")], []) == 2


def test_the_default_commands_run_the_named_tests():
    browser, unit = gates.default_commands(["M-A17", "M-S02"])
    assert browser.argv[-1] == "T-M-A17|T-M-S02"
    assert unit.argv[-2:] == (GEOMETRY, TRAJECTORY)
