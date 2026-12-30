"""One heavy command at a time on this machine: a queued, re-entrant lock around CMD."""
from __future__ import annotations

import argparse
import fcntl
import json
import os
import signal
import subprocess
import sys
import time
from contextlib import contextmanager
from pathlib import Path

WAIT_TIMEOUT_S = 14400.0
KILL_GRACE_S = 10.0
# A nested call escalates sooner than its parent, so its own group dies before it is killed.
NESTED_GRACE_S = 5.0
EXIT_TIMEOUT = 124
EXIT_GAVE_UP = 75
DEFAULT_LOCK = "~/.cache/bstudio/heavy.lock"


def may_start(load1: float, ncpu: int, exclusive: bool, max_load: float | None) -> bool:
    if max_load is not None:
        return load1 <= max_load
    if exclusive:
        return load1 < 2.0
    return load1 <= ncpu


class GaveUp(Exception):
    """The wait limit passed; the message says what was being waited for."""


class Waiter:
    """Sleeps between attempts, says once why it waits, and gives up at the deadline."""

    def __init__(self, timeout_s: float, poll_s: float) -> None:
        self.timeout_s = timeout_s
        self.poll_s = poll_s
        self.deadline = time.monotonic() + timeout_s
        self.said = ""

    def wait(self, reason: str) -> None:
        left = self.deadline - time.monotonic()
        if left <= 0:
            raise GaveUp(f"heavy: gave up after {self.timeout_s:g} s waiting for {reason}; "
                         "command not started")
        # The load figure changes on every poll, so only the kind of wait is announced again.
        kind = reason.split()[0]
        if kind != self.said:
            self.said = kind
            print(f"heavy: waiting for {reason}", file=sys.stderr, flush=True)
        time.sleep(min(self.poll_s, left))


def _load_reason(args: argparse.Namespace, load1: float) -> str:
    if args.max_load is not None:
        limit = args.max_load
    else:
        limit = 2.0 if args.exclusive else float(os.cpu_count() or 1)
    return f"load {load1:.2f} above limit {limit:g}"


def _load_ok(args: argparse.Namespace, load1: float) -> bool:
    return may_start(load1, os.cpu_count() or 1, args.exclusive, args.max_load)


def _open_locked(path: Path, flags: int) -> int | None:
    """An fd holding an OS lock on `path`, or None when someone else holds it."""
    fd = os.open(path, flags, 0o644)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        os.close(fd)
        return None
    return fd


@contextmanager
def _queue_lock(state: Path):
    fd = os.open(state / "queue.lock", os.O_RDWR | os.O_CREAT, 0o644)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        os.close(fd)


def _join_queue(state: Path) -> tuple[Path, int]:
    (state / "queue").mkdir(parents=True, exist_ok=True)
    with _queue_lock(state):
        ticket = state / "queue" / f"{time.time_ns():020d}-{os.getpid()}"
        fd = os.open(ticket, os.O_RDWR | os.O_CREAT | os.O_EXCL, 0o644)
        fcntl.flock(fd, fcntl.LOCK_EX)
    return ticket, fd


def _jobs_ahead(state: Path, ticket: Path) -> int:
    """Live tickets older than ours; tickets of dead waiters are deleted."""
    ahead = 0
    with _queue_lock(state):
        for other in sorted((state / "queue").iterdir()):
            if other.name >= ticket.name:
                break
            fd = _open_locked(other, os.O_RDWR)
            if fd is None:
                ahead += 1
            else:
                other.unlink()
                os.close(fd)
    return ahead


def _holder(lock: Path) -> str:
    try:
        info = json.loads(lock.read_text(encoding="utf-8"))
        return f"lock held by pid {info['pid']} ({info['cmd']})"
    except (OSError, ValueError, KeyError, TypeError):
        return "lock held by another process"


def acquire(args: argparse.Namespace, lock: Path, waiter: Waiter) -> int:
    """Steps 3 and 4: wait in line, then take the heavy lock. Returns the fd holding it."""
    state = lock.parent
    ticket, ticket_fd = _join_queue(state)
    try:
        while ahead := _jobs_ahead(state, ticket):
            waiter.wait(f"{ahead} jobs ahead")
        while True:
            load1 = os.getloadavg()[0]
            if not _load_ok(args, load1):
                waiter.wait(_load_reason(args, load1))
                continue
            fd = _open_locked(lock, os.O_RDWR | os.O_CREAT)
            if fd is None:
                waiter.wait(_holder(lock))
                continue
            load1 = os.getloadavg()[0]
            if not _load_ok(args, load1):
                os.close(fd)
                waiter.wait(_load_reason(args, load1))
                continue
            info = {"pid": os.getpid(), "cmd": " ".join(args.cmd), "since": time.time()}
            os.ftruncate(fd, 0)
            os.write(fd, json.dumps(info).encode("utf-8"))
            return fd
    finally:
        # Under the queue lock, so nobody is looking at the ticket while it goes away.
        with _queue_lock(state):
            ticket.unlink(missing_ok=True)
            os.close(ticket_fd)


def _signal_group(pgid: int, sig: int) -> bool:
    """False once the group has no process left to signal."""
    try:
        os.killpg(pgid, sig)
    except (ProcessLookupError, PermissionError):  # macOS says EPERM for an all-zombie group
        return False
    return True


def run_child(cmd: list[str], timeout_s: float | None, nested: bool) -> int:
    env = dict(os.environ, BSTUDIO_HEAVY="1")
    env.setdefault("BLOOD_JOBS", str(min(4, max(1, (os.cpu_count() or 1) // 2))))

    child: subprocess.Popen | None = None
    pending: list[int] = []
    escalate_at: float | None = None

    def forward(signum: int, _frame: object) -> None:
        nonlocal escalate_at
        if child is None:
            pending.append(signum)
            return
        _signal_group(child.pid, signum)
        if nested and escalate_at is None:
            escalate_at = time.monotonic() + NESTED_GRACE_S

    previous = {s: signal.signal(s, forward) for s in (signal.SIGINT, signal.SIGTERM)}
    try:
        try:
            child = subprocess.Popen(cmd, env=env, start_new_session=True,
                                     preexec_fn=lambda: os.nice(10))
        except OSError as error:
            print(f"heavy: cannot start {cmd[0]}: {error.strerror}", file=sys.stderr)
            return 127
        for signum in pending:
            forward(signum, None)

        deadline = None if timeout_s is None else time.monotonic() + timeout_s
        while child.poll() is None:
            now = time.monotonic()
            if deadline is not None and now >= deadline:
                print(f"heavy: command exceeded {timeout_s:g} s, stopping it",
                      file=sys.stderr, flush=True)
                _stop_group(child)
                return EXIT_TIMEOUT
            if escalate_at is not None and now >= escalate_at:
                _signal_group(child.pid, signal.SIGKILL)
            time.sleep(0.05)
        code = child.returncode
        return code if code >= 0 else 128 - code
    finally:
        for signum, handler in previous.items():
            signal.signal(signum, handler)


def _stop_group(child: subprocess.Popen) -> None:
    """SIGTERM the group, and SIGKILL whatever of it is left after the grace period."""
    _signal_group(child.pid, signal.SIGTERM)
    end = time.monotonic() + KILL_GRACE_S
    while time.monotonic() < end:
        child.poll()  # reap the leader, or the group never looks empty
        if not _signal_group(child.pid, 0):
            break
        time.sleep(0.05)
    _signal_group(child.pid, signal.SIGKILL)
    child.wait()


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="heavy.py", usage="heavy.py [options] -- CMD [ARG...]", description=__doc__)
    parser.add_argument("--exclusive", action="store_true", help="also wait for a load below 2")
    parser.add_argument("--wait-timeout-s", type=float, default=WAIT_TIMEOUT_S)
    parser.add_argument("--timeout-s", type=float)
    parser.add_argument("--max-load", type=float)
    parser.add_argument("--poll-s", type=float, default=2.0)
    split = argv.index("--") if "--" in argv else len(argv)
    args = parser.parse_args(argv[:split])
    args.cmd = argv[split + 1:]
    if not args.cmd:
        parser.error("no command: put it after --")
    return args


def main(argv: list[str] | None = None) -> int:
    args = parse_args(sys.argv[1:] if argv is None else argv)
    nested = os.environ.get("BSTUDIO_HEAVY") == "1"
    waiter = Waiter(args.wait_timeout_s, args.poll_s)
    lock_fd = None
    try:
        if not nested:
            lock = Path(os.environ.get("BSTUDIO_HEAVY_LOCK") or DEFAULT_LOCK).expanduser()
            lock_fd = acquire(args, lock, waiter)
        elif args.exclusive:
            while not _load_ok(args, load1 := os.getloadavg()[0]):
                waiter.wait(_load_reason(args, load1))
    except GaveUp as error:
        print(error, file=sys.stderr)
        return EXIT_GAVE_UP
    except KeyboardInterrupt:
        return 128 + signal.SIGINT
    try:
        return run_child(args.cmd, args.timeout_s, nested)
    finally:
        if lock_fd is not None:
            os.ftruncate(lock_fd, 0)
            os.close(lock_fd)


if __name__ == "__main__":
    raise SystemExit(main())
