"""heavy.py with real processes and real locks, always on a lock file of the test's own."""
from __future__ import annotations

import fcntl
import json
import os
import signal
import subprocess
import sys
import time
from pathlib import Path

import pytest

import heavy

HEAVY = str(Path(heavy.__file__))
# A load limit no machine reaches, and a short poll, so tests do not depend on how busy we are.
FAST = ["--max-load", "1e9", "--poll-s", "0.05"]


@pytest.fixture
def env(tmp_path):
    return heavy_env(tmp_path)


def heavy_env(tmp_path: Path) -> dict:
    env = {k: v for k, v in os.environ.items() if k not in ("BSTUDIO_HEAVY", "BLOOD_JOBS")}
    env["BSTUDIO_HEAVY_LOCK"] = str(tmp_path / "heavy.lock")
    return env


def py(code: str, *args: object) -> list[str]:
    return [sys.executable, "-c", code, *map(str, args)]


def command(options: list[str], cmd: list[str]) -> list[str]:
    return [sys.executable, HEAVY, *options, "--", *cmd]


def run(env: dict, options: list[str], cmd: list[str], timeout: float = 30):
    return subprocess.run(command(options, cmd), env=env, capture_output=True,
                          encoding="utf-8", timeout=timeout)


def start(env: dict, options: list[str], cmd: list[str]) -> subprocess.Popen:
    return subprocess.Popen(command(options, cmd), env=env, stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE, encoding="utf-8")


def until(condition, what: str, limit: float = 20.0) -> None:
    end = time.monotonic() + limit
    while not condition():
        assert time.monotonic() < end, f"timed out waiting until {what}"
        time.sleep(0.02)


def alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    return True


def tickets(env: dict) -> list[Path]:
    queue = Path(env["BSTUDIO_HEAVY_LOCK"]).parent / "queue"
    return sorted(queue.iterdir()) if queue.is_dir() else []


def lock_is_taken(env: dict) -> bool:
    fd = os.open(env["BSTUDIO_HEAVY_LOCK"], os.O_RDWR | os.O_CREAT, 0o644)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        return True
    finally:
        os.close(fd)
    return False


INTERVAL = ("import sys,time\n"
            "start = time.monotonic_ns()\n"
            "time.sleep(2)\n"
            "open(sys.argv[1], 'w').write(f'{start} {time.monotonic_ns()}')\n")

# Writes its pid, then lives until killed.
SLEEPER = ("import os,sys,time\n"
           "open(sys.argv[1], 'w').write(str(os.getpid()))\n"
           "time.sleep(60)\n")


def overlap(files: list[Path]) -> bool:
    (a0, a1), (b0, b1) = (map(int, f.read_text().split()) for f in files)
    return a0 < b1 and b0 < a1


def read_pid(path: Path) -> int:
    until(lambda: path.is_file() and path.read_text() != "", f"{path.name} is written")
    return int(path.read_text())


def test_two_processes_never_overlap(env, tmp_path):
    bare = [tmp_path / "a", tmp_path / "b"]
    for child in [subprocess.Popen(py(INTERVAL, f), env=env) for f in bare]:
        assert child.wait(timeout=30) == 0
    assert overlap(bare), "without heavy.py the two must overlap, or this test proves nothing"

    locked = [tmp_path / "c", tmp_path / "d"]
    for child in [start(env, FAST, py(INTERVAL, f)) for f in locked]:
        _, err = child.communicate(timeout=30)
        assert child.returncode == 0, err
    assert not overlap(locked)


def test_nested_call_does_not_deadlock(env):
    done = run(env, FAST, command(FAST, py("print('inner')")))
    assert (done.returncode, done.stdout) == (0, "inner\n")


def test_nested_exclusive_call_still_waits_for_the_load(env, tmp_path):
    env["BSTUDIO_HEAVY"] = "1"
    marker = tmp_path / "ran"
    done = run(env, ["--exclusive", "--max-load", "-1", "--poll-s", "0.05",
                     "--wait-timeout-s", "0.3"], py("open(__import__('sys').argv[1],'w')", marker))
    assert done.returncode == 75
    assert not marker.exists()


def test_killed_holder_releases_lock(env, tmp_path):
    pid_file = tmp_path / "pid"
    holder = start(env, FAST, py(SLEEPER, pid_file))
    orphan = read_pid(pid_file)
    try:
        holder.kill()
        holder.wait(timeout=10)
        done = run(env, FAST + ["--wait-timeout-s", "10"], py("print('next')"))
        assert (done.returncode, done.stdout) == (0, "next\n")
    finally:
        os.killpg(orphan, signal.SIGKILL)


def test_lock_is_free_while_waiting_for_load(env):
    waiter = start(env, ["--max-load", "-1", "--poll-s", "0.02"], py("pass"))
    try:
        until(lambda: tickets(env), "the waiter is queued")
        for _ in range(20):
            assert not lock_is_taken(env)
            time.sleep(0.02)
        assert waiter.poll() is None
    finally:
        waiter.kill()
        waiter.communicate(timeout=10)


@pytest.fixture
def held_lock(env):
    """The test holds the heavy lock itself, so every heavy.py has to wait."""
    fd = os.open(env["BSTUDIO_HEAVY_LOCK"], os.O_RDWR | os.O_CREAT, 0o644)
    fcntl.flock(fd, fcntl.LOCK_EX)

    def release() -> None:
        fcntl.flock(fd, fcntl.LOCK_UN)

    yield release
    os.close(fd)


APPEND = "import sys; open(sys.argv[1], 'a').write(sys.argv[2])"


def test_first_come_first_served(env, tmp_path, held_lock):
    log = tmp_path / "order"
    waiters = []
    # The last waiter polls fastest, so only the queue can keep it behind the others.
    for index, poll in enumerate(["0.3", "0.1", "0.01"]):
        waiters.append(start(env, ["--max-load", "1e9", "--poll-s", poll], py(APPEND, log, index)))
        until(lambda: len(tickets(env)) == index + 1, f"waiter {index} is queued")
    held_lock()
    for waiter in waiters:
        waiter.communicate(timeout=30)
        assert waiter.returncode == 0
    assert log.read_text() == "012"


def test_dead_waiter_is_skipped(env, held_lock):
    dead = start(env, FAST, py("print('dead')"))
    until(lambda: len(tickets(env)) == 1, "the first waiter is queued")
    dead_ticket = tickets(env)[0]
    dead.kill()
    dead.communicate(timeout=10)
    assert dead_ticket.exists()

    live = start(env, FAST + ["--wait-timeout-s", "10"], py("print('live')"))
    until(lambda: not dead_ticket.exists(), "the dead ticket is removed")
    held_lock()
    out, _ = live.communicate(timeout=30)
    assert (live.returncode, out) == (0, "live\n")


@pytest.mark.parametrize("argv", [["echo", "x"], []], ids=["missing_double_dash", "nothing"])
def test_missing_double_dash_exits_2(env, argv):
    done = subprocess.run([sys.executable, HEAVY, *argv], env=env, capture_output=True, timeout=30)
    assert done.returncode == 2


def test_empty_command_exits_2(env):
    assert run(env, FAST, []).returncode == 2


def test_wait_timeout_exits_75_and_does_not_run(env, tmp_path, held_lock):
    marker = tmp_path / "ran"
    done = run(env, FAST + ["--wait-timeout-s", "0.3"], py(APPEND, marker, "x"))
    assert done.returncode == 75
    assert "command not started" in done.stderr
    assert not marker.exists()
    assert tickets(env) == []


def test_timeout_message_names_the_reason(env, tmp_path):
    brief = ["--poll-s", "0.05", "--wait-timeout-s", "0.4"]
    loaded = run(env, ["--max-load", "-1", *brief], py("pass"))
    assert "heavy: gave up after 0.4 s waiting for load " in loaded.stderr
    assert "above limit -1; command not started" in loaded.stderr

    pid_file = tmp_path / "pid"
    holder = start(env, FAST, py(SLEEPER, pid_file))
    try:
        read_pid(pid_file)
        locked = run(env, ["--max-load", "1e9", *brief], py("pass"))
        assert f"waiting for lock held by pid {holder.pid} (" in locked.stderr
        ahead = start(env, FAST, py("pass"))
        try:
            until(lambda: len(tickets(env)) == 1, "a job is queued ahead")
            queued = run(env, ["--max-load", "1e9", *brief], py("pass"))
            assert "waiting for 1 jobs ahead; command not started" in queued.stderr
        finally:
            ahead.kill()
            ahead.communicate(timeout=10)
    finally:
        holder.terminate()
        holder.communicate(timeout=10)


def test_command_timeout_exits_124(env):
    done = run(env, FAST + ["--timeout-s", "0.5"], py("import time; time.sleep(60)"))
    assert done.returncode == 124


@pytest.mark.parametrize("code", [0, 7])
def test_exit_code_passes_through(env, code):
    assert run(env, FAST, py(f"raise SystemExit({code})")).returncode == code


def test_signalled_child_exit_137(env):
    done = run(env, FAST, py("import os,signal; os.kill(os.getpid(), signal.SIGKILL)"))
    assert done.returncode == 137


def test_missing_command_exits_127(env, tmp_path):
    done = run(env, FAST, [str(tmp_path / "no-such-program")])
    assert done.returncode == 127
    assert "cannot start" in done.stderr


@pytest.mark.parametrize("signum", [signal.SIGTERM, signal.SIGINT])
def test_sigterm_forwarded(env, tmp_path, signum):
    ready, got = tmp_path / "ready", tmp_path / "got"
    child = ("import signal,sys,time\n"
             "def handler(number, frame):\n"
             "    open(sys.argv[2], 'w').write(str(number))\n"
             "    raise SystemExit(5)\n"
             "signal.signal(signal.SIGTERM, handler)\n"
             "signal.signal(signal.SIGINT, handler)\n"
             "open(sys.argv[1], 'w').close()\n"
             "time.sleep(60)\n")
    proc = start(env, FAST, py(child, ready, got))
    until(ready.exists, "the child handles signals")
    proc.send_signal(signum)
    proc.communicate(timeout=30)
    assert got.read_text() == str(int(signum))
    assert proc.returncode == 5


def test_ignoring_child_is_killed(env, tmp_path):
    pid_file = tmp_path / "pid"
    child = "import signal; signal.signal(signal.SIGTERM, signal.SIG_IGN)\n" + SLEEPER
    began = time.monotonic()
    done = run(env, FAST + ["--timeout-s", "1"], py(child, pid_file))
    assert done.returncode == 124
    assert time.monotonic() - began >= 11, "SIGKILL came before the 10 s grace was over"
    assert not alive(int(pid_file.read_text()))


def test_default_wait_timeout_is_14400():
    assert heavy.parse_args(["--", "x"]).wait_timeout_s == 14400


def test_child_env_has_marker(env):
    done = run(env, FAST, py("import os; print(os.environ['BSTUDIO_HEAVY'])"))
    assert done.stdout == "1\n"


def test_blood_jobs_set_and_preserved(env):
    show = py("import os; print(os.environ['BLOOD_JOBS'])")
    assert run(env, FAST, show).stdout == f"{min(4, max(1, os.cpu_count() // 2))}\n"
    assert run(env | {"BLOOD_JOBS": "7"}, FAST, show).stdout == "7\n"


def test_child_is_niced(env):
    # The system caps niceness, so "plus 10" is what a bare process gets from the same step.
    parent = os.nice(0)
    plus_ten = subprocess.run(py("import os; os.nice(10); print(os.nice(0))"),
                              capture_output=True, encoding="utf-8", timeout=30).stdout
    done = run(env, FAST, py("import os; print(os.nice(0))"))
    assert done.stdout == plus_ten
    assert int(plus_ten) > parent or parent >= 19


def test_holder_is_written_into_the_lock_file(env):
    show = py("import os,sys; sys.stdout.write(open(os.environ['BSTUDIO_HEAVY_LOCK']).read())")
    proc = start(env, FAST, show)
    out, _ = proc.communicate(timeout=30)
    info = json.loads(out)
    assert info["pid"] == proc.pid
    assert info["cmd"] == " ".join(show)
    assert isinstance(info["since"], float)


@pytest.mark.parametrize("args, expected", [
    ((4.0, 4, False, None), True),
    ((4.1, 4, False, None), False),
    ((2.0, 8, True, None), False),
    ((1.9, 8, True, None), True),
    ((3.0, 4, False, 3.0), True),
    ((3.1, 4, False, 3.0), False),
])
def test_may_start_table(args, expected):
    assert heavy.may_start(*args) is expected
