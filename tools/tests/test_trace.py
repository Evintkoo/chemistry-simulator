"""trace.py on small real trees."""
from __future__ import annotations

import sys
import subprocess
from pathlib import Path

import pytest

import trace as trace_tool


def requirements(root: Path, name: str, *entries: str) -> None:
    path = root / "specs" / "requirements" / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("requirements:\n" + "".join(f"  - {{{e}}}\n" for e in entries),
                    encoding="utf-8")


def source(root: Path, path: str, text: str) -> None:
    (root / path).parent.mkdir(parents=True, exist_ok=True)
    (root / path).write_text(text, encoding="utf-8")


def run(root: Path, *extra: str) -> int:
    return trace_tool.main(["--root", str(root), *extra])


def covered(ident: str, test: str) -> str:
    return f"id: {ident}, status: has_test, tests: [{test}]"


def test_missing_test_name_fails(tmp_path, capsys):
    requirements(tmp_path, "01.yaml", covered("FR-1.1", "test_nowhere"))
    assert run(tmp_path) == 1
    assert "test_nowhere" in capsys.readouterr().err


SCRIPT = 'test("T-M-S24 does it", f)\n'


@pytest.mark.parametrize("path,text,title", [
    ("packages/a/src/x_tests.blood", 'test "T-M-S24 does it" {\n}\n', "T-M-S24 does it"),
    ("packages/a/src/x.test.ts", SCRIPT, "T-M-S24 does it"), ("packages/a/src/x.test.tsx", SCRIPT, "T-M-S24 does it"),
    ("apps/api/src/x_test.ts", 'Deno.test("T-M-S24 does it", f)\n', "T-M-S24 does it"),
    ("tests/e2e/x.spec.ts", SCRIPT, "T-M-S24 does it"), ("tools/tests/test_x.py", "def test_it(): pass\n", "test_it"),
])
def test_every_kind_of_test_source_counts(tmp_path, path, text, title):
    source(tmp_path, path, text)
    requirements(tmp_path, "01.yaml", covered("FR-1.1", title), f"id: FR-1.2, status: has_test, tests: ['{title}']")
    assert run(tmp_path) == 0


@pytest.mark.parametrize("ident", ["M-S25", "M-S00", "Q-D09", "XR-1", "FR-1.2.3", "M-S1"])
def test_unknown_id_fails(tmp_path, ident):
    requirements(tmp_path, "01.yaml", f"id: {ident}, status: planned, tests: [t]")
    assert run(tmp_path) == 1


def test_program_and_local_ids_pass(tmp_path):
    requirements(tmp_path, "01.yaml", *[
        f"id: {ident}, status: planned, tests: [t]"
        for ident in ["M-S24", "Q-D08", "NFR-2", "QFR-04", "MNFR-01", "FR-1.11"]])
    assert run(tmp_path) == 0


@pytest.mark.parametrize("status", ["planned", "has_test", "proven"])
def test_empty_tests_fails(tmp_path, status):
    requirements(tmp_path, "01.yaml", f"id: FR-1.1, status: {status}, tests: []")
    assert run(tmp_path) == 1


def test_merge_two_files(tmp_path, capsys):
    requirements(tmp_path, "01.yaml", covered("FR-1", "test_one"))
    requirements(tmp_path, "02.yaml", covered("FR-2", "test_two"))
    source(tmp_path, "tools/tests/test_x.py", "def test_one(): pass\n")
    assert run(tmp_path) == 1
    err = capsys.readouterr().err
    assert "02.yaml: FR-2" in err and "01.yaml" not in err


def test_local_reason_required(tmp_path):
    requirements(tmp_path, "01.yaml", "id: M-S20, status: not_applicable, tests: []")
    assert run(tmp_path) == 1
    requirements(tmp_path, "01.yaml",
                 "id: M-S20, status: not_applicable, tests: [], reason: LOCAL")
    assert run(tmp_path) == 0


def program_ids() -> list:
    return ([f"{e}-S{n:02d}" for e in "MQ" for n in range(1, 25)]
            + [f"{e}-D{n:02d}" for e in "MQ" for n in range(1, 9)]
            + [f"FR-{n}" for n in range(1, 6)] + ["NFR-1", "NFR-2"])


def test_release_rejects_uncovered(tmp_path, capsys):
    ids = program_ids()
    source(tmp_path, "tools/tests/test_x.py", "def test_one(): pass\n")
    requirements(tmp_path, "01.yaml", *[covered(i, "test_one") for i in ids])
    assert run(tmp_path, "--release") == 0
    requirements(tmp_path, "01.yaml", *[covered(i, "test_one") for i in ids if i != "Q-D08"],
                 "id: Q-D08, status: planned, tests: [test_one]")
    assert run(tmp_path, "--release") == 1
    assert capsys.readouterr().err == "trace: Q-D08: no real test and no reason\n"


def test_default_mode_allows_uncovered(tmp_path):
    requirements(tmp_path, "01.yaml", "id: M-S01, status: planned, tests: [later]")
    assert run(tmp_path) == 0


def test_duplicate_id_fails(tmp_path):
    requirements(tmp_path, "01.yaml", "id: FR-1, status: planned, tests: [a]",
                 "id: FR-1, status: planned, tests: [b]")
    assert run(tmp_path) == 1


def test_both_statuses_fail_release(tmp_path, capsys):
    source(tmp_path, "tools/tests/test_x.py", "def test_one(): pass\n")
    requirements(tmp_path, "01.yaml", *[covered(i, "test_one") for i in program_ids()])
    requirements(tmp_path, "02.yaml", "id: FR-1, status: not_applicable, reason: LOCAL")
    assert run(tmp_path) == 0
    assert run(tmp_path, "--release") == 1
    assert capsys.readouterr().err == "trace: FR-1: both covered and not_applicable\n"


def test_a_part_of_a_title_is_not_a_test(tmp_path):
    requirements(tmp_path, "01.yaml", covered("FR-1", "foo"))
    source(tmp_path, "tools/tests/test_x.py", "def test_foo_bar(): pass\n")
    assert run(tmp_path) == 1
    requirements(tmp_path, "01.yaml", covered("FR-1", "test_foo_bar"))
    assert run(tmp_path) == 0


@pytest.mark.parametrize("name", ["a", "runs", "M-S2"])
def test_a_word_of_a_title_is_not_a_test_id(tmp_path, name):
    requirements(tmp_path, "01.yaml", covered("FR-1", name))
    source(tmp_path, "src/x.test.ts", 'test("runs a T-M-S24 child", f)\n')
    assert run(tmp_path) == 1


def test_a_fixture_string_proves_nothing_in_a_hand_edited_row(tmp_path, capsys):
    source(tmp_path, "src/x_test.ts", 'Deno.test("real", f)\nconst made = \'Deno.test("runs a child", f)\';\n')
    source(tmp_path, "tools/tests/test_x.py", "def test_real():\n    write('test(\"T-M-S24 planted\", f)')\n")
    source(tmp_path, "src/fixtures/y.test.ts", 'test("runs a child", f)\n')
    for name in ("runs a child", "T-M-S24"):
        requirements(tmp_path, "04.yaml", covered("FR-1", f"'{name}'"))
        assert run(tmp_path) == 1
        assert f"no test is titled {name!r}" in capsys.readouterr().err


def test_name_in_non_test_file_fails(tmp_path):
    requirements(tmp_path, "01.yaml", covered("FR-1", "test_foo"))
    source(tmp_path, "tools/x.py", "def test_foo(): pass\n")
    assert run(tmp_path) == 1


def test_documents_and_entries_without_their_form_are_reported(tmp_path, capsys):
    source(tmp_path, "specs/requirements/01.yaml", "other: 1\n")
    requirements(tmp_path, "02.yaml", "status: proven", "id: FR-1.1, status: done, tests: [a]")
    assert run(tmp_path) == 1
    err = capsys.readouterr().err
    assert "no `requirements` list" in err
    assert "entry without an id" in err
    assert "unknown status 'done'" in err


def test_the_script_passes_on_an_empty_tree(tmp_path):
    script = Path(__file__).resolve().parents[1] / "trace.py"
    (tmp_path / "specs" / "requirements").mkdir(parents=True)
    done = subprocess.run([sys.executable, str(script), "--root", str(tmp_path)], check=False)
    assert done.returncode == 0


def test_waived_superseded_and_missing_need_their_reason(tmp_path, capsys):
    source(tmp_path, "docs/specs/s.md", "x\n")
    requirements(tmp_path, "05.yaml",
                 "id: P05.H1, status: waived, reason: ordered",
                 "id: P05.FR-19, status: superseded, reason: new home, section: docs/specs/s.md §4",
                 "id: P05.F-M1, status: missing, reason: no test")
    assert run(tmp_path) == 0
    requirements(tmp_path, "05.yaml", "id: P05.H1, status: waived",
                 "id: P05.FR-19, status: superseded, reason: new home, section: docs/specs/none.md §4")
    assert run(tmp_path) == 1
    err = capsys.readouterr().err
    assert "waived needs a reason" in err and "superseded needs" in err


def test_proven_by_evidence_needs_the_file(tmp_path):
    requirements(tmp_path, "09.yaml", "id: A06, status: proven, evidence: [release/evidence/09/x.json]")
    assert run(tmp_path) == 1
    source(tmp_path, "release/evidence/09/x.json", "[]\n")
    assert run(tmp_path) == 0
    source(tmp_path, "tools/tests/test_x.py", "def test_one(): pass\n")
    requirements(tmp_path, "09.yaml", "id: A06, status: proven, tests: [test_one]")
    assert run(tmp_path) == 1


def test_release_refuses_an_unsettled_row_and_an_unlisted_plan_row(tmp_path, capsys):
    source(tmp_path, "tools/tests/test_x.py", "def test_one(): pass\n")
    source(tmp_path, "docs/superpowers/plans/2026-12-30-02-x.md",
           "- **FR-M01** x\n| H1 | x |\n| F-M2 | x |\n")
    requirements(tmp_path, "00.yaml", *[covered(i, "test_one") for i in program_ids()])
    requirements(tmp_path, "02.yaml", covered("P02.FR-M01", "test_one"), "id: P02.H1, status: missing, reason: r")
    assert run(tmp_path, "--release") == 1
    assert capsys.readouterr().err == ("trace: P02.H1: not settled\n"
                                       "trace: P02.F-M2: a plan row that no requirements file lists\n")


def test_a_plan_file_without_a_number_has_no_rows(tmp_path):
    source(tmp_path, "docs/superpowers/plans/notes.md", "| H1 | x |\n")
    assert trace_tool.plan_rows(tmp_path) == {}
