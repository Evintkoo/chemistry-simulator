import json
import os
import resource
import shutil
import signal
import subprocess
import time
from pathlib import Path

import pytest

import check_probe_worker as cw
import check_probes as cp
from test_mat_faults import fail_each_line

REPO = Path(__file__).resolve().parents[2]
BINARY = Path(os.environ.get("BLOOD_PROBE")
              or REPO / "dist" / "bin" / cp.host_target() / "blood-probe")
ON_AXIS = cw.CASES["on_axis"]


def binary() -> Path:
    assert BINARY.is_file(), f"build it first: python3 tools/build.py blood-probe ({BINARY})"
    return BINARY


def lines(done: subprocess.CompletedProcess) -> list[dict]:
    return [json.loads(x) for x in done.stdout.decode().splitlines()]


def test_analytic_by_hand():
    cfg = cw.config(ON_AXIS)
    cfg["model"]["cutoff_mode"] = "truncate"
    energy, forces = cw.analytic(cfg)
    r6 = 1.5**-6
    assert energy == pytest.approx(4 * (r6 * r6 - r6), rel=1e-14)
    # Attraction: atom 0 is pulled towards atom 1, along +x.
    assert forces[0] == pytest.approx(-24 * (2 * r6 * r6 - r6) / 1.5, rel=1e-14)
    assert forces[0] > 0 and forces[3] == -forces[0]


def test_judge_rejects_a_flipped_sign():
    cfg = cw.config(cw.CASES["off_axis"])
    energy, forces = cw.analytic(cfg)
    assert cw.judge(cfg, forces, energy) == []
    assert cw.judge(cfg, [-f for f in forces], energy)
    assert cw.judge(cfg, forces, energy * (1 + 1e-9))
    assert cw.judge(cfg, forces[:3], energy)


@pytest.mark.heavy
@pytest.mark.parametrize("name", list(cw.CASES))
def test_forces_match_formula(tmp_path, name):
    cfg = cw.config(cw.CASES[name])
    done, out_dir = cw.run_worker(binary(), tmp_path, cfg)
    assert done.returncode == 0
    header, forces = cw.read_bsar_f64(out_dir / "forces.bsar")
    assert header["shape"] == [2, 3]
    assert header["units"] == "epsilon/sigma"
    for got, want in zip(forces, cw.analytic(cfg)[1], strict=True):
        assert got == pytest.approx(want, rel=1e-12, abs=1e-15)


@pytest.mark.heavy
def test_main_passes(capsys):
    assert cw.main(["--binary", str(binary())]) == 0
    assert capsys.readouterr().out.count("PASS") == 2


@pytest.mark.heavy
def test_summary_energy_matches_formula(tmp_path):
    cfg = cw.config(ON_AXIS)
    done, out_dir = cw.run_worker(binary(), tmp_path, cfg)
    manifest = json.loads((out_dir / "manifest.json").read_text(encoding="utf-8"))
    want = cw.analytic(cfg)[0]
    assert manifest["summary"]["energy_total"]["value"] == pytest.approx(want, rel=1e-12)
    metrics = [x for x in lines(done) if x.get("kind") == "metrics"]
    assert len(metrics) == 1
    assert metrics[0]["values"]["energy_total"] == pytest.approx(want, rel=1e-12)


@pytest.mark.heavy
def test_trap_exits_101(tmp_path):
    done, _ = cw.run_worker(binary(), tmp_path, cw.config(ON_AXIS, finish="trap"))
    assert done.returncode == 101
    assert [x["type"] for x in lines(done)] == ["event", "event", "event"]


@pytest.mark.heavy
def test_exit_without_terminal(tmp_path):
    cfg = cw.config(ON_AXIS, finish="exit_without_terminal")
    done, _ = cw.run_worker(binary(), tmp_path, cfg)
    assert done.returncode == 0
    assert "terminal" not in [x["type"] for x in lines(done)]


@pytest.mark.heavy
def test_oversized_line_length(tmp_path):
    cfg = cw.config(ON_AXIS, finish="oversized_line")
    done, out_dir = cw.run_worker(binary(), tmp_path, cfg)
    assert done.returncode == 0
    raw = done.stdout.split(b"\n")
    long = [x for x in raw if len(x) > 262144]
    assert [len(x) for x in long] == [262145]
    assert json.loads(long[0])["kind"] == "warning"
    got = lines(done)
    assert [x["seq"] for x in got] == list(range(1, len(got) + 1))
    assert got[-1]["outcome"] == "succeeded"
    assert (out_dir / "manifest.json").is_file()


def start(binary_path: Path, root: Path, cfg: dict) -> tuple[subprocess.Popen, Path]:
    in_dir, out_dir, line = cw.prepare(root, cfg)
    child = subprocess.Popen(cw.worker_argv(binary_path, in_dir, out_dir), stdin=subprocess.PIPE,
                             stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    child.stdin.write(line)
    child.stdin.close()
    return child, in_dir


def wait_for_compute(child: subprocess.Popen) -> None:
    for line in child.stdout:
        if json.loads(line).get("phase") == "compute":
            return
    pytest.fail("no compute phase")


@pytest.mark.heavy
@pytest.mark.timing
def test_hang_ignores_cancel(tmp_path):
    child, in_dir = start(binary(), tmp_path, cw.config(ON_AXIS, finish="hang"))
    try:
        wait_for_compute(child)
        (in_dir / "cancel").write_bytes(b"")
        with pytest.raises(subprocess.TimeoutExpired):
            child.wait(timeout=6)
    finally:
        child.kill()
        child.communicate()


@pytest.mark.heavy
@pytest.mark.timing
def test_cancel_stops_within_5s(tmp_path):
    child, in_dir = start(binary(), tmp_path, cw.config(ON_AXIS, hold_ms=60000))
    try:
        wait_for_compute(child)
        time.sleep(0.5)
        assert child.poll() is None
        (in_dir / "cancel").write_bytes(b"")
        created = time.monotonic()
        out, _ = child.communicate(timeout=10)
        assert time.monotonic() - created < 5.0
    finally:
        child.kill()
    assert child.returncode == 0
    assert json.loads(out.splitlines()[-1])["outcome"] == "cancelled"


@pytest.mark.heavy
def test_closed_stdout_is_not_success(tmp_path):
    child, _ = start(binary(), tmp_path, cw.config(ON_AXIS, hold_ms=1000))
    child.stdout.close()
    assert child.wait(timeout=30) != 0


@pytest.mark.heavy
def test_flipped_force_sign_fails(tmp_path):
    """F2: a mutant worker, built from a scratch copy, is caught."""
    tree = tmp_path / "tree"
    for part in ("apps/blood-probe", "packages/blood-core"):
        shutil.copytree(REPO / part, tree / part,
                        ignore=shutil.ignore_patterns("host", "node_modules", "dist"))
    shutil.copy(REPO / "package.lock", tree)
    (tree / "workspace.blood").write_text(
        'Workspace {\n    members: ["packages/blood-core", "apps/blood-probe"]\n'
        '    toolchain: "0.0.27"\n}\n', encoding="utf-8")
    source = tree / "apps" / "blood-probe" / "src" / "lj_pair.blood"
    text = source.read_text(encoding="utf-8")
    right = "result.force_on_0[k] = over_r * d[k]"
    assert text.count(right) == 1
    source.write_text(text.replace(right, "result.force_on_0[k] = -over_r * d[k]"),
                      encoding="utf-8")
    mutant = tmp_path / "mutant"
    blood = shutil.which("blood") or str(Path.home() / ".blood" / "bin" / "blood")
    subprocess.run([blood, "--db", str(tmp_path / "db"), "build", "probe.cli.main", "-o",
                    str(mutant), "--release"], cwd=tree, check=True, timeout=600,
                   env={**os.environ, "BLOOD_CPU": "generic"})
    assert cw.main(["--binary", str(mutant)]) == 1


@pytest.mark.heavy
def test_a_hanging_worker_says_no_more_until_it_is_killed(tmp_path):
    child, _ = start(binary(), tmp_path, cw.config(ON_AXIS, finish="hang"))
    try:
        wait_for_compute(child)
        with pytest.raises(subprocess.TimeoutExpired):
            child.wait(timeout=1.5)
    finally:
        child.kill()
        out, _ = child.communicate()
    assert b'"type":"terminal"' not in out


@pytest.mark.heavy
def test_every_line_the_worker_cannot_print_fails_it(tmp_path):
    def argv(folder: Path) -> list[str]:
        in_dir, out_dir, _ = cw.prepare(folder, cw.config(ON_AXIS))
        return cw.worker_argv(binary(), in_dir, out_dir)

    line = cw.prepare(tmp_path / "request", cw.config(ON_AXIS))[2]
    assert fail_each_line(tmp_path, argv, line.decode()) > 3


@pytest.mark.heavy
def test_artifacts_that_do_not_fit_on_the_disk_fail_the_attempt(tmp_path):
    """No file may grow past 16 bytes: stdout is a pipe, so only the artifacts are hit."""
    in_dir, out_dir, line = cw.prepare(tmp_path, cw.config(ON_AXIS))

    def quota() -> None:
        signal.signal(signal.SIGXFSZ, signal.SIG_IGN)
        resource.setrlimit(resource.RLIMIT_FSIZE, (16, resource.getrlimit(resource.RLIMIT_FSIZE)[1]))

    done = subprocess.run(cw.worker_argv(binary(), in_dir, out_dir), input=line, capture_output=True,
                          preexec_fn=quota, restore_signals=False, timeout=60, check=False)
    assert done.returncode == 0, done.stderr
    assert lines(done)[-1]["outcome"] == "failed"
    assert lines(done)[-1]["error"]["code"] == "io_error"
    assert not (out_dir / "manifest.json").exists()


PROBES = {
    "args": ([], ""),
    "math": ([], '{"fn":"sqrt","x_bits":4616189618054758400}\n'),
    "arrays": ([], ""),
    "stdin": ([], "abc"),
    "ndjson": ([], '{"x_bits":4609434218613702656,"x":1.5}\n'),
    "alloc": (["--mib", "1", "--budget-mib", "2"], ""),
    "alloc-unchecked": (["--mib", "1"], ""),
    "cancel": ([], ""),
    "blas": ([], '{"a":[1,0,0,1,0,0],"b":[1,2,3,4,5,6,7,8]}'),
}


@pytest.mark.heavy
@pytest.mark.parametrize("name", list(PROBES))
def test_every_line_a_probe_cannot_print_fails_it(tmp_path, name):
    flags, stdin = PROBES[name]

    def argv(folder: Path) -> list[str]:
        if name == "cancel":
            (folder / "cancel").write_bytes(b"")
            return [str(binary()), "probe", name, "--dir", str(folder)]
        return [str(binary()), "probe", name, *flags]

    assert fail_each_line(tmp_path, argv, stdin) >= 1


@pytest.mark.heavy
@pytest.mark.parametrize("name", ["files", "stdin", "math", "ndjson", "blas"])
def test_a_probe_that_cannot_read_stdin_fails(tmp_path, name):
    """Stdin is a folder, so the read itself fails."""
    fd = os.open(tmp_path, os.O_RDONLY)
    try:
        done = subprocess.run([str(binary()), "probe", name, "--dir", str(tmp_path)], stdin=fd,
                              capture_output=True, timeout=60, check=False)
    finally:
        os.close(fd)
    assert done.returncode == 1, done
    assert done.stderr.startswith(f"probe {name}: ".encode())


@pytest.mark.heavy
@pytest.mark.parametrize("extra", [{"finish": "failed"}, {"finish": "nonconverged"}, {"finish": "cancelled"},
                                   {"finish": "oversized_line"}, {"hold_ms": 1000}],
                         ids=lambda extra: "-".join(map(str, *extra.items())))
def test_every_line_of_every_ending_that_cannot_be_printed_fails_the_worker(tmp_path, extra):
    def argv(folder: Path) -> list[str]:
        in_dir, out_dir, _ = cw.prepare(folder, cw.config(ON_AXIS, **extra))
        return cw.worker_argv(binary(), in_dir, out_dir)

    line = cw.prepare(tmp_path / "request", cw.config(ON_AXIS, **extra))[2]
    capabilities = b'{"protocol":"1.0","type":"request","request_id":"r1","action":"capabilities"}\n'
    assert fail_each_line(tmp_path, argv, (capabilities + line).decode()) > 1
