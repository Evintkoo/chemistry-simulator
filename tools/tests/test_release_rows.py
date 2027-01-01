"""The trees here are inputs to the writer, built in a temporary folder; none is evidence."""
from __future__ import annotations

import hashlib

import subprocess

import json
import sys
from xml.sax.saxutils import quoteattr

import pytest

import release_check
import release_gates
import release_rows as rows

COMMIT = "a" * 40
DIGESTS = {"bmat": "sha256:" + "1" * 64, "bqchem": "sha256:" + "2" * 64}


def put(root, path, value):
    file = root / path
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(value if isinstance(value, str) else json.dumps(value), encoding="utf-8")
    return file


def titles_of(run):
    found = [p[2] for _, _, proofs in rows.GATES.values() for p in proofs if p[0] == "test" and p[1] == run]
    return sorted({t.replace("*", "one") for t in found}) or ["any test"]


def report(root, run, arch, results):
    spec = rows.RUNS[run]
    path = rows.section_dir(root, spec["section"], arch) / f"{run}-{arch}.report.{spec['report']}"
    if spec["report"] == "xml":
        child = {"pass": "", "fail": "<failure/>", "skip": "<skipped/>"}
        body = "".join(f"<testcase name={quoteattr(t)}>{child[r]}</testcase>" for t, r in results.items())
        put(root, path, f"<testsuites><testsuite>{body}</testsuite></testsuites>")
    else:
        status = {"pass": "expected", "fail": "unexpected", "skip": "skipped"}
        specs = [{"title": t, "tests": [{"status": status[r]}]} for t, r in results.items()]
        put(root, path, {"suites": [{"title": "file", "specs": specs}], "stats": {}})


def record(root, run, arch="arm64", **change):
    spec = rows.RUNS[run]
    value = {"name": run, "exit": 0, "commit": COMMIT, "arch": arch,
             "workerDigests": DIGESTS if spec.get("stack") else {}, **change}
    put(root, rows.section_dir(root, spec["section"], arch) / f"{run}-{arch}.run.json", value)


@pytest.fixture
def tree(tmp_path):
    for run, spec in rows.RUNS.items():
        record(tmp_path, run)
        if "report" in spec:
            report(tmp_path, run, "arm64", {t: "pass" for t in titles_of(run)})
        if run.startswith("perf-"):
            command = run.removeprefix("perf-")
            put(tmp_path, f"{rows.EVIDENCE}/performance/{command}-summary.json",
                {"rows": [{"name": command, "observed": 1.0, "ok": True}]})
    put(tmp_path, f"{rows.EVIDENCE}/science/arm64/digests.json", DIGESTS)
    put(tmp_path, f"{rows.EVIDENCE}/science/arm64/gates.json",
        [{"gate": g, "status": "pass", "commit": COMMIT, "arch": "arm64"} for g in release_gates.REQUIRED])
    for name in ("safari", "voiceover"):
        put(tmp_path, f"release/manual/{name}.json",
            {"commit": COMMIT, "tester": "T", "steps": [{"id": "1", "result": "pass"}]})
    session = {"commit": COMMIT, "started": True, "named_units": True, "named_model": True, "exported": True,
               "tasks": [{"completed": True, "help_given": False}]}
    for who in ("P1", "P2", "P3"):
        put(tmp_path, f"release/usability/sessions/{who}.json", {**session, "participant": who})
    return tmp_path


def by_gate(found):
    return {r["gate"]: r for r in found}


def test_every_required_gate_has_a_rule():
    assert set(rows.GATES) == set(release_check.PRODUCT_GATES)


def test_complete_tree_gives_rows_the_checker_accepts(tree):
    found, absent = rows.write(tree, COMMIT)
    assert absent == []
    assert set(by_gate(found)) == set(release_check.PRODUCT_GATES) | {"A23"}
    for row in found:
        assert release_check.row_problems(row, COMMIT, {"arm64": DIGESTS}) == []
    read = release_check.gather_rows(tree, [])
    assert {r["gate"] for _, r in read} >= set(release_check.PRODUCT_GATES)


def test_nothing_recorded_gives_no_product_row(tmp_path):
    found, absent = rows.write(tmp_path, COMMIT)
    assert found == []
    assert [line.split(":")[0] for line in absent] == [*rows.GATES, "A23"]


@pytest.mark.parametrize("run,change", [("engines", {"commit": "b" * 40}), ("engines", {"commit": COMMIT + "-dirty"})])
def test_a_run_of_another_commit_is_missing(tree, run, change):
    record(tree, run, **change)
    found, absent = rows.write(tree, COMMIT)
    assert "A04" not in by_gate(found)
    assert any(line.startswith("A04:") and "not of the candidate" in line for line in absent)


def test_a_failed_test_gives_a_fail_row(tree):
    results = {t: "pass" for t in titles_of("faults")}
    report(tree, "faults", "arm64", {t: "fail" for t in results})
    assert by_gate(rows.write(tree, COMMIT)[0])["A06"]["status"] == "fail"


@pytest.mark.parametrize("results", [{}, {t: "skip" for t in titles_of("faults")}, {"another test": "pass"}])
def test_a_test_that_did_not_run_is_missing(tree, results):
    report(tree, "faults", "arm64", results)
    assert "A06" not in by_gate(rows.write(tree, COMMIT)[0])


def test_a_missed_budget_fails_and_no_summary_is_missing(tree):
    put(tree, f"{rows.EVIDENCE}/performance/api-summary.json", {"rows": [{"name": "api", "ok": False}]})
    (tree / rows.EVIDENCE / "performance" / "compute-summary.json").unlink()
    found = by_gate(rows.write(tree, COMMIT)[0])
    assert found["A25"]["status"] == "fail"
    assert "A15" not in found


def test_a_failed_command_fails_its_gates(tree):
    record(tree, "sbom", exit=1)
    found = by_gate(rows.write(tree, COMMIT)[0])
    assert [found[g]["status"] for g in ("A08", "A16")] == ["fail", "fail"]


def test_what_a_person_has_not_written_is_missing(tree):
    (tree / "release/manual/voiceover.json").unlink()
    (tree / "release/usability/sessions/P3.json").unlink()
    found = by_gate(rows.write(tree, COMMIT)[0])
    assert "A07" not in found and "A09" not in found


def test_runs_of_different_builds_give_no_row(tree):
    record(tree, "perf-cancel", workerDigests={"bmat": "sha256:" + "9" * 64})
    record(tree, "engines", workerDigests=DIGESTS)
    found, absent = rows.write(tree, COMMIT)
    assert "A04" not in by_gate(found)
    assert any("different engine builds" in line for line in absent)


def test_a_stale_row_file_is_removed(tree):
    rows.write(tree, COMMIT)
    (tree / "release/usability/sessions/P3.json").unlink()
    rows.write(tree, COMMIT)
    assert not (tree / rows.EVIDENCE / "usability" / "product-gates.json").exists()


def test_execute_records_the_exit_code_and_report(tmp_path):
    for args in (("init", "-q"), ("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q",
                                  "--allow-empty", "-m", "x")):
        release_check.git(tmp_path, *args)
    put(tmp_path, "release/VERSION", "0.1.0\n")
    program = "import sys; open(sys.argv[1], 'w').write('<testsuites/>'); sys.exit(3)"
    spec = {"section": "a11y", "argv": (sys.executable, "-c", program, "{report}"), "report": "xml", "env": {}}
    done = rows.execute(tmp_path, "vitest", "arm64", spec)
    assert done["exit"] == 3 and done["workerDigests"] == {}
    assert done["commit"].startswith(release_check.git(tmp_path, "rev-parse", "HEAD").strip())
    assert (tmp_path / rows.EVIDENCE / "a11y" / "vitest-arm64.report.xml").read_text() == "<testsuites/>"


@pytest.mark.parametrize("change, word", [
    ({"commit": "b" * 40}, "another commit"), ({"tester": " "}, "no tester"),
    ({"steps": [{"id": "1", "result": None}]}, "unanswered"), ({"steps": []}, "unanswered"),
])
def test_a_manual_file_that_proves_nothing(tree, change, word):
    path = tree / "release/manual/voiceover.json"
    path.write_text(json.dumps({**json.loads(path.read_text()), **change}))
    found, absent = rows.write(tree, COMMIT)
    assert "A07" not in by_gate(found)
    assert any(line.startswith("A07:") and word in line for line in absent)


def test_a_manual_step_that_failed_fails_the_gate(tree):
    put(tree, "release/manual/voiceover.json",
        {"commit": COMMIT, "tester": "T", "steps": [{"id": "1", "result": "fail"}]})
    assert by_gate(rows.write(tree, COMMIT)[0])["A07"]["status"] == "fail"


def test_sessions_of_another_commit_prove_nothing(tree):
    put(tree, "release/usability/sessions/P1.json", {"participant": "P1", "commit": "b" * 40})
    found, absent = rows.write(tree, COMMIT)
    assert "A09" not in by_gate(found)
    assert any(line.startswith("A09:") and "another commit" in line for line in absent)


def xml(run):
    return f"{rows.EVIDENCE}/{rows.RUNS[run]['section']}/{run}-arm64.report.xml"


@pytest.mark.parametrize("report_text, word", [
    (None, "no readable report"), ("<broken", "no readable report"), ("<testsuites/>", "ran no test"),
    ('<testsuites><testcase name="a"><skipped/></testcase></testsuites>', "skipped tests"),
])
def test_a_whole_suite_without_a_full_report_is_missing(tree, report_text, word):
    if report_text is None:
        (tree / xml("vitest")).unlink()
    else:
        put(tree, xml("vitest"), report_text)
    found, absent = rows.write(tree, COMMIT)
    assert "A22" not in by_gate(found)
    assert any(line.startswith("A22:") and word in line for line in absent)


def test_the_digests_of_the_image_that_is_not_there_are_empty(tmp_path):
    put(tmp_path, "release/VERSION", "0.0.0-no-such-image\n")
    assert rows.engine_digests(tmp_path) == {}
    assert rows.host_arch() in rows.ARCHES


def test_an_earlier_record_and_report_are_replaced(tmp_path):
    for args in (("init", "-q"), ("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q",
                                  "--allow-empty", "-m", "x")):
        release_check.git(tmp_path, *args)
    put(tmp_path, "release/VERSION", "0.1.0\n")
    spec = {"section": "a11y", "argv": (sys.executable, "-c", "pass"), "report": "xml", "env": {}}
    old = put(tmp_path, f"{rows.EVIDENCE}/a11y/vitest-arm64.report.xml", "<old/>")
    rows.execute(tmp_path, "vitest", "arm64", spec)
    assert not old.exists()
    plain = {"section": "a11y", "argv": (sys.executable, "-c", "pass"), "env": {}}
    assert rows.execute(tmp_path, "boundaries", "arm64", plain)["exit"] == 0


def test_the_commands(tree, capsys):
    assert rows.main(["list"], root=tree) == 0
    assert "perf-api: python3" in capsys.readouterr().out
    assert rows.main(["write", "--candidate", COMMIT], root=tree) == 0
    assert "A01 arm64 pass" in capsys.readouterr().out
    (tree / "release/manual/safari.json").unlink()
    assert rows.main(["write", "--candidate", COMMIT], root=tree) == 1
    assert "absent A03" in capsys.readouterr().err
    assert rows.main(["run", "boundaries"], root=tree) == 1
    assert "release_rows:" in capsys.readouterr().err


def test_a_run_from_the_command_line(tmp_path, capsys):
    for args in (("init", "-q"), ("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q",
                                  "--allow-empty", "-m", "x")):
        release_check.git(tmp_path, *args)
    put(tmp_path, "release/VERSION", "0.1.0\n")
    # The tree has no checker script, so the real command fails and is named.
    assert rows.main(["run", "boundaries"], root=tmp_path) == 1
    assert "boundaries did not pass" in capsys.readouterr().err


def test_the_script_answers_help():
    done = subprocess.run([sys.executable, str(rows.REPO / "tools" / "release_rows.py"), "--help"],
                          capture_output=True, text=True, check=False)
    assert done.returncode == 0 and "write" in done.stdout


@pytest.mark.heavy
def test_the_digests_come_from_the_binaries_in_the_engine_image(tmp_path):
    version = f"test-{tmp_path.name[-12:]}".replace("_", "-")
    image = rows.ENGINE_IMAGE.format(version=version)
    put(tmp_path, "release/VERSION", version + "\n")
    put(tmp_path, "build/Dockerfile",
        "FROM busybox:1.36\nRUN mkdir -p /opt/workers && echo a > /opt/workers/bmat && echo b > /opt/workers/bqchem\n")
    subprocess.run(["docker", "build", "-q", "-t", image, str(tmp_path / "build")], check=True, capture_output=True)
    try:
        assert rows.engine_digests(tmp_path) == {
            "bmat": "sha256:" + hashlib.sha256(b"a\n").hexdigest(),
            "bqchem": "sha256:" + hashlib.sha256(b"b\n").hexdigest()}
    finally:
        subprocess.run(["docker", "image", "rm", image], check=True, capture_output=True)
