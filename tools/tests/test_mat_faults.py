"""The built `bmat` when the disk has no room for the next line they print.

Stdout is a file that is already almost as large as the process may make a file
(`RLIMIT_FSIZE`, with `SIGXFSZ` ignored), so the write of a chosen line fails with `EFBIG`, as
on a full quota. The limit is far above what the artifacts need, so only stdout is hit.
Every line a command prints is failed once.
"""
from __future__ import annotations

import hashlib
import json
import resource
import signal
import subprocess
from pathlib import Path

import pytest

from test_mat_common import REPO, bmat_path, mat_common, md_config, relax_config

pytestmark = pytest.mark.heavy

LIMIT = 1 << 26
# The first lines of a transcript and its last two: the later metric lines fail the same way.
FIRST, LAST = 12, 2


def run(argv: list[str], stdout: Path, room: int | None, stdin: str, cwd: Path) -> tuple[int, bytes]:
    """Runs `argv` with stdout in a file that can take `room` more bytes (None: any number)."""
    start = 0 if room is None else LIMIT - room
    with stdout.open("wb") as out:
        out.truncate(start)

    def quota() -> None:
        signal.signal(signal.SIGXFSZ, signal.SIG_IGN)
        resource.setrlimit(resource.RLIMIT_FSIZE, (LIMIT, resource.getrlimit(resource.RLIMIT_FSIZE)[1]))

    with stdout.open("ab") as out:
        done = subprocess.run(argv, input=stdin.encode(), stdout=out, stderr=subprocess.PIPE, cwd=cwd,
                              preexec_fn=quota, restore_signals=False, timeout=600, check=False)
    with stdout.open("rb") as out:
        out.seek(start)
        return done.returncode, out.read()


def fail_each_line(tmp_path: Path, argv, stdin: str = "") -> int:
    """Returns how many lines were failed. `argv(folder)` is the command of one attempt, which
    writes its files under `folder`."""
    def attempt(name: str, room: int | None) -> tuple[int, bytes]:
        folder = tmp_path / name
        folder.mkdir()
        return run(argv(folder), folder / "stdout", room, stdin, REPO)

    code, whole = attempt("whole", None)
    assert code == 0, whole
    lines = whole.splitlines(keepends=True)
    assert lines
    picked = sorted({*range(min(FIRST, len(lines))), *range(max(0, len(lines) - LAST), len(lines))})
    for index in picked:
        room = sum(len(line) for line in lines[:index])
        for again in range(3):
            code, printed = attempt(f"line{index}-{again}", room)
            # Progress lines are timed, so a loaded machine prints fewer of them and all can fit:
            # no write failed then. Fail the last line of what this attempt did print instead.
            if code != 0 or len(printed) > room or not printed.endswith(b"\n"):
                break
            room = len(printed) - len(printed.splitlines(keepends=True)[-1])
        assert code == 1, (index, code, printed)
        assert len(printed) <= room, (index, printed)
    return len(picked)


def written(folder: Path, name: str, config: dict) -> tuple[str, str]:
    data = mat_common.canonical_bytes(config)
    (folder / name).write_bytes(data)
    return str(folder / name), hashlib.sha256(data).hexdigest()


def request(digest: str | None) -> str:
    lines = [{"protocol": "1.0", "type": "request", "request_id": "r1", "action": "capabilities"}]
    if digest is not None:
        lines.append({
            "protocol": "1.0", "type": "request", "request_id": "r2", "action": "run", "job_id": "j",
            "attempt_id": "a", "config_ref": "config.json", "config_sha256": digest, "inputs": [],
            "memory_budget_mib": 2048,
        })
    return "".join(json.dumps(line) + "\n" for line in lines)


def short_mc() -> dict:
    from test_mat_common import mc_config
    return mc_config(200)


MATERIALS = {"md": md_config, "mc": short_mc, "relax": lambda: relax_config(50, 1.0)}


@pytest.mark.parametrize("action", sorted(MATERIALS))
def test_materials_commands_fail_when_a_line_cannot_be_written(tmp_path, action):
    config, _ = written(tmp_path, "config.json", MATERIALS[action]())
    bmat = str(bmat_path())
    failed = {}
    for command in ("validate", "estimate", "run"):
        folder = tmp_path / command
        folder.mkdir()
        extra = ["--out"] if command == "run" else []
        failed[command] = fail_each_line(folder, lambda at: [bmat, command, "--config", config,
                                           *([*extra, str(at / "out")] if extra else [])])
    assert min(failed.values()) >= 1, failed


@pytest.mark.parametrize("action", sorted(MATERIALS))
def test_materials_worker_fails_when_a_line_cannot_be_written(tmp_path, action):
    _, digest = written(tmp_path, "config.json", MATERIALS[action]())
    bmat = str(bmat_path())
    failed = fail_each_line(tmp_path, lambda at: [bmat, "worker", "--in", str(tmp_path), "--out", str(at / "out")],
                            request(digest))
    assert failed >= 1


def test_materials_reports_fail_when_a_line_cannot_be_written(tmp_path):
    config, _ = written(tmp_path, "config.json", md_config())
    bmat = str(bmat_path())
    done = tmp_path / "done"
    subprocess.run([bmat, "run", "--config", config, "--out", str(done)], check=True, capture_output=True)
    commands = {
        "version": lambda at: [bmat, "version"],
        "build": lambda at: [bmat, "build", "--lattice", "sc", "--replicas", "3,3,3", "--density", "0.8",
                             "--mass", "1", "--out", str(at / "s.json")],
        "inspect": lambda at: [bmat, "inspect", "--run", str(done)],
        "analyze": lambda at: [bmat, "analyze", "--run", str(done), "--config", config, "--observables",
                               "rdf,msd", "--out", str(at / "out")],
        "benchmark": lambda at: [bmat, "benchmark", "--suite", "neighbor-scaling", "--atoms", "256",
                                 "--repeats", "1"],
        "verify": lambda at: [bmat, "verify", "--suite", "lj-nist", "--fixtures",
                              "fixtures/reference/materials"],
    }
    failed = {}
    for name, argv in commands.items():
        folder = tmp_path / name
        folder.mkdir()
        failed[name] = fail_each_line(folder, argv)
    assert min(failed.values()) >= 1, failed
