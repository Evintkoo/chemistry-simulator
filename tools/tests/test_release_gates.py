"""The judgement of the gate rows, then the gates stage in the real image."""
from __future__ import annotations

import json
import subprocess
import sys

import pytest

import build
import release_gates as gates

# The image is built for this processor: a CI runner cannot run the other one's binaries.
ARCH = build.host_target().split("-")[1]

DIGESTS = {"bmat": "sha256:aa", "bqchem": "sha256:bb"}
STAGE_INPUTS = (
    "fixtures/reference/materials", "fixtures/reference/quantum/e-q02-cases.json",
    "fixtures/reference/quantum/e-q02.json", "fixtures/analytic", "packages/contracts/constants.json",
    "packages/domain-core/data/basis-catalog.json", "packages/domain-core/data/bse", "tools/heavy.py",
    "tools/mat_gates.py", "tools/qc_gates.py", "tools/qc_experiments.py", "tools/experiments/mat",
    "tools/experiments/qc",
)


def passing() -> list[dict]:
    def row(gate, status="pass", **more):
        worker = "bmat" if gate.startswith(("M-", "E-M")) else "bqchem"
        return {"gate": gate, "status": status, "commit": "c1", "arch": "arm64",
                "workerDigests": {worker: DIGESTS[worker]}, **more}

    deferred = [row(g, "not_applicable", reason=r) for g, r in gates.NOT_APPLICABLE.items()]
    return [row(g) for g in gates.REQUIRED] + deferred


def judge(rows):
    return gates.judge(rows, "c1", DIGESTS, "arm64")


def change(gate, **values):
    rows = passing()
    next(r for r in rows if r["gate"] == gate).update(values)
    return judge(rows)


def test_complete_rows_pass():
    assert len(gates.REQUIRED) == 32
    assert judge(passing()) == []


def test_dirty_commit_refused():
    assert change("M-G01", commit="c1-dirty") == ["M-G01: a dirty commit c1-dirty"]


def test_other_commit_refused():
    assert change("Q-G07", commit="c2") == ["Q-G07: commit c2 is not c1"]


def test_missing_gate_is_not_run():
    assert judge([r for r in passing() if r["gate"] != "E-Q02"]) == ["E-Q02: not_run, there is no row"]


def test_fail_row_exits_1():
    assert change("M-G05", status="fail") == ["M-G05: fail"]
    assert change("M-G05", status="not_run") == ["M-G05: not_run"]


def test_required_gate_not_applicable_fails():
    assert change("M-G01", status="not_applicable", reason="D16") == ["M-G01: not_applicable is not allowed"]
    assert change("M-G12", reason="LOCAL") == ["M-G12: not_applicable is not allowed"]


def test_digest_must_match_image():
    assert change("M-G02", workerDigests={"bmat": "sha256:cc"}) == [
        "M-G02: the digest differs from the engine image's binary"]
    assert change("M-G02", workerDigests={}) != []


def test_the_stage_runs_without_a_network(tmp_path):
    found = gates.commands("arm64", tmp_path / "clone", tmp_path / "out")
    run = found[2]
    assert run[run.index("--network") + 1] == "none"
    assert found[1][found[1].index("--target") + 1] == "gates"
    assert gates.parse_sha256sum("aa  /opt/workers/bmat\nbb  /opt/workers/bqchem\n") == DIGESTS


@pytest.fixture(scope="module")
def stage(tmp_path_factory):
    clone = tmp_path_factory.mktemp("gates") / "clone"
    found = gates.commands(ARCH, clone, clone.parent / "out")
    for argv in found[:2]:
        subprocess.run(argv, check=True)
    return f"bstudio-gates:{ARCH}"


def in_stage(image, *argv):
    return subprocess.run(["docker", "run", "--rm", "--network", "none", "--entrypoint", argv[0], image,
                           *argv[1:]], capture_output=True, text=True, check=False)


@pytest.mark.heavy
def test_stage_holds_every_gate_input(stage):
    for path in STAGE_INPUTS:
        assert in_stage(stage, "test", "-e", f"/repo/{path}").returncode == 0, path
    assert in_stage(stage, "git", "-C", "/repo", "status", "--porcelain").stdout == ""


@pytest.mark.heavy
def test_heavy_passes_through_in_stage(stage):
    done = in_stage(stage, "/opt/venv/bin/python", "/repo/tools/heavy.py", "--", "printenv", "BSTUDIO_HEAVY")
    assert (done.returncode, done.stdout.strip()) == (0, "1")


def python(code: str) -> list[str]:
    return [sys.executable, "-c", code]


def stage_of(out_rows, gates_exit=0, fail=None, checksum="print('aa  /opt/workers/bmat\\nbb  /opt/workers/bqchem')"):
    """The six commands of a stage as real processes; `fail` names the one that exits 1."""
    def steps(arch, clone, out):
        code = {"clone": "", "build": "", "gates": f"print('ran'); raise SystemExit({gates_exit})",
                "copy": f"open({str(out / 'gates.json')!r}, 'w').write({json.dumps(out_rows)!r})",
                "engine": "", "checksum": checksum}
        if fail:
            code[fail] = "raise SystemExit(1)"
        return [python(c) for c in code.values()]
    return steps


def plain(argv):
    return argv


def test_a_stage_gives_its_rows_log_and_digests(tmp_path):
    assert gates.execute("arm64", tmp_path, stage_of(passing(), gates_exit=1), plain) == DIGESTS
    assert (tmp_path / "gates.log").read_text() == "ran\n"
    assert len(gates.gate_rows(tmp_path)) == len(passing())


@pytest.mark.parametrize("fail, word", [("clone", "exited 1"), ("build", "exited 1"), ("copy", "no results"),
                                        ("engine", "did not build"), ("checksum", "cannot read")])
def test_a_broken_step_stops_the_stage(tmp_path, fail, word):
    with pytest.raises(RuntimeError, match=word):
        gates.execute("arm64", tmp_path, stage_of(passing(), fail=fail), plain)


def test_the_command_writes_digests_and_judges(tmp_path, capsys):
    def stage(rows, **options):
        return lambda arch, out: gates.execute(arch, out, stage_of(rows, **options), plain)

    args = ["--arch", "arm64", "--out", str(tmp_path), "--candidate", "c1"]
    assert gates.main(args, stage=stage(passing())) == 0
    assert json.loads((tmp_path / "digests.json").read_text()) == DIGESTS
    assert gates.main(args, stage=stage([])) == 1
    assert "not_run" in capsys.readouterr().err
    assert gates.main(args, stage=stage(passing(), fail="build")) == 1
    assert "release_gates:" in capsys.readouterr().err


def test_the_stage_runs_under_the_heavy_lock():
    assert gates.under_lock(["x"])[-3:] == ["14400", "--", "x"]


def test_the_script_answers_help():
    done = subprocess.run([sys.executable, str(gates.REPO / "tools" / "release_gates.py"), "--help"],
                          capture_output=True, text=True, check=False)
    assert done.returncode == 0 and "--arch" in done.stdout


def test_a_row_of_another_architecture_is_named():
    assert change("M-G01", arch="amd64") == ["M-G01: arch amd64 is not arm64"]
