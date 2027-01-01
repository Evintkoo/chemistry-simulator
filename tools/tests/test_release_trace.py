"""release_trace.py on a small real tree; the tree is an input, not evidence."""
from __future__ import annotations

from pathlib import Path

import sys

import subprocess

import json

import yaml

import release_trace
import trace as trace_tool

PLAN = """## Requirements
- **FR-7** Every thing MUST work.
- **FR-8** Nothing names a test for this one.
| H1 | it works (M-G05) |
| H2 | by its task |
| H3 | needs a run |
| F1 | one change | `a.test.ts` fails |

### Task 1: a
- [ ] Tests: `the task proves it`, `not a test anywhere`.
**Acceptance:** H2, program F8.
"""
PROGRAM = "| F8 | one byte | refused |\n"


def put(root, path, text):
    (root / path).parent.mkdir(parents=True, exist_ok=True)
    (root / path).write_text(text, encoding="utf-8")


def tree(root):
    put(root, "docs/superpowers/plans/2026-12-30-02-x.md", PLAN)
    put(root, "docs/superpowers/plans/2026-12-30-00-program.md", PROGRAM)
    put(root, "src/a.test.ts", 'test("from the file", f)\ntest("M-G05 tagged", f)\n'
        'test("the task proves it", f)\ntest("does FR-7", f)\n')


def rows(root):
    assert release_trace.main([], root=root) == 0
    found = {}
    for path in (root / "specs" / "requirements").glob("*.yaml"):
        found |= {e["id"]: e for e in yaml.safe_load(path.read_text())["requirements"]}
    return found


def test_rows_get_the_tests_their_plan_names(tmp_path):
    tree(tmp_path)
    found = rows(tmp_path)
    assert found["P02.H1"]["tests"] == ["M-G05 tagged"]
    assert found["P02.H2"]["tests"] == ["the task proves it"]
    assert found["P00.F8"]["tests"] == ["the task proves it"]
    assert "from the file" in found["P02.F1"]["tests"]
    assert found["P02.FR-8"] == {"id": "P02.FR-8", "status": "missing",
                                 "reason": "no existing test is named for this row"}


def test_the_written_files_pass_trace_and_fail_a_release(tmp_path, capsys):
    tree(tmp_path)
    rows(tmp_path)
    assert trace_tool.check(tmp_path, release=False) == []
    assert "P02.FR-8: not settled" in trace_tool.check(tmp_path, release=True)


def test_a_gate_is_proven_only_by_passing_rows(tmp_path):
    tree(tmp_path)
    assert rows(tmp_path)["A06"]["status"] == "missing"
    path = "release/evidence/09/recovery/product-gates.json"
    put(tmp_path, path, json.dumps([{"gate": "A06", "status": "pass", "commit": "c1"}]))
    # Without a recorded candidate, and then for another commit, the row proves nothing.
    assert rows(tmp_path)["A06"]["status"] == "missing"
    put(tmp_path, "release/evidence/09/evidence.json", json.dumps({"candidate": "c2"}))
    assert rows(tmp_path)["A06"]["status"] == "missing"
    put(tmp_path, "release/evidence/09/evidence.json", json.dumps({"candidate": "c1"}))
    assert rows(tmp_path)["A06"] == {"id": "A06", "status": "proven", "evidence": [path]}
    put(tmp_path, path, json.dumps([{"gate": "A06", "status": "fail", "commit": "c1"}]))
    assert rows(tmp_path)["A06"]["status"] == "missing"


def test_waived_and_superseded_rows_say_why(tmp_path):
    tree(tmp_path)
    found = rows(tmp_path)
    assert found["P00.TASK-LOGS"]["status"] == "waived"
    assert "directly on main" in found["P00.TASK-LOGS"]["reason"]


def test_a_report_proves_its_row_only_for_the_candidate(tmp_path):
    tree(tmp_path)
    put(tmp_path, "docs/superpowers/plans/2026-12-30-10-x.md", "| H6 | at 100% |\n")
    report = "release/evidence/10/coverage.json"
    put(tmp_path, "release/evidence/09/evidence.json", json.dumps({"candidate": "c1"}))
    for text in ("not json", json.dumps({"commit": "c0"}), json.dumps(["c1"])):
        put(tmp_path, report, text)
        assert rows(tmp_path)["P10.H6"]["status"] == "missing"
    put(tmp_path, report, json.dumps({"commit": "c1"}))
    assert rows(tmp_path)["P10.H6"] == {"id": "P10.H6", "status": "proven", "evidence": [report]}


def test_a_row_keeps_every_test_its_plan_names(tmp_path):
    tree(tmp_path)
    put(tmp_path, "src/many.test.ts", "".join(f'test("M-G05 number {n:02d}", f)\n' for n in range(30)))
    assert len(rows(tmp_path)["P02.H1"]["tests"]) == 31


def test_a_planted_title_proves_nothing(tmp_path):
    """A title inside a string, a comment, test data or a method call is not a test of any suite."""
    tree(tmp_path)
    planted = 'test("M-G05 planted", f)'
    put(tmp_path, "tools/tests/test_run.py", f'def test_real():\n    write(\'Deno.test("M-G05 planted", x)\')\n'
        f'    write("""\n{planted}\ndef test_planted(): pass\n""")\n')
    put(tmp_path, "src/b.test.ts", f"// {planted}\n/* {planted} */\nconst a = `\n${{x}} {planted}`;\n"
        f"const b = '{planted}';\nconst c = /test\\(\"M-G05 planted\"/;\n"
        f'pattern.test("M-G05 planted");\ntest.skip("M-G05 planted", f);\n')
    put(tmp_path, "src/c_tests.blood", 'test "M-G05 real blood" {\n    let s = "test \\"M-G05 planted\\""\n}\n'
        '// test "M-G05 planted"\n')
    put(tmp_path, "src/testdata/d.test.ts", planted)
    put(tmp_path, "src/e_test.ts", 'Deno.test("M-G05 real deno", f)\n<p>it\'s</p>\n'
        'it.each([["a)"]])("M-G05 real table", f)\nDeno.test({ name: "M-G05 real object", fn })\n')
    assert rows(tmp_path)["P02.H1"]["tests"] == [
        "M-G05 real blood", "M-G05 real deno", "M-G05 real object", "M-G05 real table", "M-G05 tagged"]


def test_a_named_tool_range_superseded_row_and_usage(tmp_path, capsys):
    tree(tmp_path)
    put(tmp_path, "tools/tests/test_thing.py", "def test_thing_works(): pass\n")
    put(tmp_path, "docs/superpowers/plans/2026-12-30-05-x.md",
        "- **FR-19** x\n- **FR-21** `tools/thing.py` MUST work.\n| F1 | y |\n| F2 | y |\n\n"
        "### Task 1: t\n- [ ] `the task proves it`\n**Acceptance:** F1 to F2.\n")
    found = rows(tmp_path)
    assert found["P05.FR-19"]["status"] == "superseded" and found["P05.FR-19"]["section"].endswith("§4")
    assert found["P05.FR-21"]["tests"] == ["test_thing_works"]
    assert found["P05.F2"]["tests"] == ["the task proves it"]
    assert release_trace.main(["extra"], root=tmp_path) == 2
    assert "usage:" in capsys.readouterr().err


def test_the_trace_writer_refuses_arguments():
    script = Path(__file__).resolve().parents[1] / "release_trace.py"
    done = subprocess.run([sys.executable, str(script), "--help"], capture_output=True, text=True, check=False)
    assert done.returncode == 2 and "usage:" in done.stderr
