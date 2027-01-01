"""One broken fixture tree per case: each must be named. The complete tree passes.

The trees are inputs to the checker, built in a temporary repository; none is evidence.
"""
from __future__ import annotations

from pathlib import Path

import json
import subprocess
import sys

import pytest

import release_check as checker
import release_gates

DIGESTS = {arch: {"bmat": "sha256:" + c * 64, "bqchem": "sha256:" + d * 64}
           for arch, c, d in (("arm64", "a", "b"), ("amd64", "c", "d"))}
REAL_CPU = "vendor_id\t: GenuineIntel\n"
PASS = (sys.executable, "-c", "raise SystemExit(0)")


def git(root, *args):
    done = subprocess.run(["git", "-C", str(root), "-c", "user.name=t", "-c", "user.email=t@t", *args],
                          capture_output=True, text=True, check=True)
    return done.stdout.strip()


def write(root, path, value):
    target = root / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(value if isinstance(value, str) else json.dumps(value))


def row(gate, commit, arch="arm64", status="pass", **more):
    return {"gate": gate, "status": status, "tests": ["t"], "observed": 1, "target": 1, "commit": commit,
            "workerDigests": dict(DIGESTS[arch]), "arch": arch, **more}


@pytest.fixture
def tree(tmp_path):
    git(tmp_path, "init", "-q")
    write(tmp_path, "apps/a.ts", "1")
    write(tmp_path, "docs/user/known-issues.md", "| ID | Severity | Issue |\n|---|---|---|\n| K1 | P2 | x |\n")
    git(tmp_path, "add", "-A")
    git(tmp_path, "commit", "-qm", "c")
    commit = git(tmp_path, "rev-parse", "HEAD")
    base = checker.EVIDENCE
    for section in checker.SECTIONS:
        write(tmp_path, f"{base}/{section}/note.txt", "fixture")
    for arch in checker.ARCHES:
        write(tmp_path, f"{base}/science/{arch}/digests.json", DIGESTS[arch])
        write(tmp_path, f"{base}/science/{arch}/gates.json",
              [row(g, commit, arch) for g in release_gates.REQUIRED])
    write(tmp_path, f"{base}/science/amd64/cpuinfo.txt", REAL_CPU)
    write(tmp_path, f"{base}/browser/materials-gates.json",
          [row(g, commit) for g in checker.BROWSER_GATES] + [row("M-S14", commit, status="fail")])
    product = [row(g, commit) for g in checker.PRODUCT_GATES]
    product.append(row("A23", commit, status="not_applicable", reason="LOCAL"))
    write(tmp_path, f"{base}/a11y/gates.json", product)
    write(tmp_path, f"{base}/evidence.json", {"candidate": commit, "commands": [
        {"name": name, "exit": 0, "commit": commit} for name, _ in checker.COMMANDS]})
    write(tmp_path, "release/evidence/10/coverage.json", {"commit": commit})
    for signer, name in (("science", "Reviewer"), ("evint", "Owner")):
        write(tmp_path, f"release/signoff/{signer}.json",
              {"name": name, "date": "2027-01-01", "candidate": commit, "decision": "approve", "notes": ""})
    return tmp_path, commit


def edit(root, path, change):
    target = root / path
    document = json.loads(target.read_text())
    change(document)
    target.write_text(json.dumps(document))


def product_row(root, gate, **values):
    edit(root, f"{checker.EVIDENCE}/a11y/gates.json",
         lambda rows: next(r for r in rows if r["gate"] == gate).update(values))


def assert_named(root, word, **options):
    problems = checker.check(root, usability=PASS, **options)
    assert any(word in p for p in problems), problems


def test_complete_tree_passes(tree):
    root, _ = tree
    assert checker.check(root, usability=PASS) == []
    assert checker.check(root, require_signoff=True, usability=PASS) == []


@pytest.mark.parametrize("values, word", [
    ({"status": "not_run"}, "not_run"),
    ({"status": "fail"}, "A05 arm64: fail"),
    ({"commit": "f" * 40}, "another commit"),
    ({"commit": "abc-dirty"}, "dirty"),
    ({"workerDigests": {"bmat": "dev"}}, "is not a build"),
    ({"workerDigests": DIGESTS["amd64"]}, "differs from the arm64 image"),
    ({"status": "not_applicable", "reason": "LOCAL"}, "not_applicable is not allowed"),
    ({"observed": None, "tests": []}, "no observed value"),
])
def test_one_bad_row(tree, values, word):
    root, _ = tree
    product_row(root, "A05", **values)
    assert_named(root, word)


def test_row_without_observed(tree):
    root, _ = tree
    edit(root, f"{checker.EVIDENCE}/a11y/gates.json", lambda rows: rows[0].pop("observed"))
    assert_named(root, "row without observed")


def test_required_gate_absent_from_a_present_file(tree):
    root, _ = tree
    edit(root, f"{checker.EVIDENCE}/a11y/gates.json", lambda rows: rows.pop(0))
    assert_named(root, "A01: required gate absent")


@pytest.mark.parametrize("path, content, word", [
    (f"{checker.EVIDENCE}/recovery/note.txt", None, "recovery: missing file"),
    (f"{checker.EVIDENCE}/recovery/note.txt", "", "empty file"),
    (f"{checker.EVIDENCE}/recovery/report.json", '{"stats": {"skipped": 1}}', "skipped test"),
    (f"{checker.EVIDENCE}/science/amd64/cpuinfo.txt", "vendor_id\t: VirtualApple\n", "emulated CPU"),
    ("docs/user/known-issues.md", "| K2 | P1 | broken |\n", "known issue"),
    ("release/evidence/10/coverage.json", None, "plan 10"),
])
def test_one_bad_file(tree, path, content, word):
    root, _ = tree
    if content is None:
        (root / path).unlink()
    else:
        write(root, path, content)
    assert_named(root, word)


@pytest.mark.parametrize("name, values, word", [
    ("trace", {"exit": 1}, "trace: failed"),
    ("coverage", {"exit": 1}, "coverage: failed"),
    ("check_tests-04", {"commit": "f" * 40}, "another commit"),
])
def test_one_bad_command(tree, name, values, word):
    root, _ = tree
    edit(root, f"{checker.EVIDENCE}/evidence.json",
         lambda d: next(c for c in d["commands"] if c["name"] == name).update(values))
    assert_named(root, word)


def test_stale_plan_10_report(tree):
    root, _ = tree
    old = git(root, "rev-parse", "HEAD")
    write(root, "release/evidence/10/coverage.json", {"commit": old})
    write(root, "apps/a.ts", "2")
    git(root, "add", "apps/a.ts")
    git(root, "commit", "-qm", "later")
    edit(root, f"{checker.EVIDENCE}/evidence.json", lambda d: d.update(candidate=git(root, "rev-parse", "HEAD")))
    assert_named(root, "stale plan 10 report")
    assert checker.stale_paths(["tools/release_perf.py", "images/app.Dockerfile", "docs/x.md"]) == []
    assert checker.stale_paths(["tools/ci.py"]) == ["tools/ci.py"]


@pytest.mark.parametrize("signer, values, word", [
    ("evint", {"name": ""}, "missing signature"),
    ("science", {"decision": "reject"}, "reject"),
    ("evint", {"name": "reviewer"}, "same name twice"),
    ("evint", {"candidate": "f" * 40}, "another candidate"),
])
def test_signoff(tree, signer, values, word):
    root, _ = tree
    edit(root, f"release/signoff/{signer}.json", lambda d: d.update(values))
    assert checker.check(root, usability=PASS) == []
    assert_named(root, word, require_signoff=True)


def test_missing_signature_file_and_failing_sessions(tree):
    root, _ = tree
    (root / "release/signoff/evint.json").unlink()
    assert_named(root, "missing signature", require_signoff=True)
    failing = (sys.executable, "-c", "import os; raise SystemExit(os.environ['BSTUDIO_RELEASE_SESSIONS'] == '1')")
    assert "usability: the scored sessions do not pass" in checker.check(root, True, failing)


def test_collect_records_exit_and_tree(tree):
    root, commit = tree
    results = checker.collect(root, commit, commands=(("good", PASS), ("bad", (sys.executable, "-c", "exit(2)"))))
    assert [(r["exit"], r["commit"]) for r in results] == [(0, commit), (2, commit)]
    write(root, "apps/a.ts", "changed")
    assert checker.tree_commit(root) == f"{commit}-dirty"


def test_no_evidence_at_all_exits_1(tmp_path):
    assert checker.main(["check"], root=tmp_path) == 1


def test_the_script_answers_help():
    script = Path(__file__).resolve().parents[1] / "release_check.py"
    done = subprocess.run([sys.executable, str(script), "--help"], capture_output=True, text=True, check=False)
    assert done.returncode == 0 and "usage:" in done.stdout


@pytest.mark.parametrize("path, content, word", [
    (f"{checker.EVIDENCE}/recovery/report.xml", '<testsuite skipped="2"/>', "skipped test"),
    (f"{checker.EVIDENCE}/a11y/gates.json", "[]", "a11y/gates.json: empty"),
    (f"{checker.EVIDENCE}/a11y/gates.json", "{", "gates.json: missing or unreadable"),
    (f"{checker.EVIDENCE}/science/amd64/cpuinfo.txt", None, "cpuinfo.txt: missing file"),
    ("docs/user/known-issues.md", None, "known-issues.md: missing file"),
    (f"{checker.EVIDENCE}/evidence.json", "[]", "evidence.json: no candidate"),
    ("release/evidence/10/coverage.json", "{}", "no report names its commit"),
    ("release/evidence/10/coverage.json", json.dumps({"commit": "e" * 40}), "release/evidence/10: git diff"),
    ("release/signoff/evint.json", "[1]", "signoff: "),
])
def test_one_more_bad_file(tree, path, content, word):
    root, _ = tree
    if content is None:
        (root / path).unlink()
    else:
        write(root, path, content)
    if path.startswith("release/signoff"):
        write(root, path, {"name": "Reviewer", "decision": "approve", "candidate": tree[1]})
        word = "the same name twice"
    assert_named(root, word, require_signoff=path.startswith("release/signoff"))


def test_a_signature_that_is_not_an_object_counts_for_nothing(tree):
    root, _ = tree
    write(root, "release/signoff/evint.json", "[1]")
    assert checker.check(root, require_signoff=True, usability=PASS) == []


def test_reports_that_are_not_objects_have_no_skips(tree):
    root, _ = tree
    write(root, f"{checker.EVIDENCE}/recovery/list.json", "[1]")
    write(root, f"{checker.EVIDENCE}/recovery/text.json", "not json")
    assert checker.check(root, usability=PASS) == []


def test_a_row_without_a_digest_and_a_missing_command(tree):
    root, _ = tree
    product_row(root, "A05", workerDigests={})
    edit(root, f"{checker.EVIDENCE}/evidence.json",
         lambda d: d.update(candidate="f" * 40, commands=d["commands"][1:]))
    problems = checker.check(root, usability=PASS)
    assert any("no worker digest" in p for p in problems)
    assert "coverage: not_run" in problems


def test_another_candidate_in_the_command_record(tree):
    root, commit = tree
    assert "evidence.json: another candidate" in checker.command_problems(root, "f" * 40)
    write(root, f"{checker.EVIDENCE}/evidence.json", "[]")
    assert checker.command_problems(root, commit) == []


def test_git_failing_is_reported(tmp_path, capsys):
    assert checker.main(["collect", "--candidate", "c"], root=tmp_path) == 1
    assert "release_check: git rev-parse" in capsys.readouterr().err


def test_collect_from_the_command_line(tree, capsys):
    root, commit = tree
    # The real gate commands do not exist in this tree, so every one fails and is named.
    assert checker.main(["collect", "--candidate", commit], root=root) == 1
    err = capsys.readouterr().err
    assert all(f"release_check: {name} did not pass" in err for name, _ in checker.COMMANDS)
