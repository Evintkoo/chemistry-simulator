"""Run the Blood capability probes of one target and judge what they printed.

    python3 tools/check_probes.py --target macos-arm64|linux-arm64|linux-amd64
        [--fixtures PATH] [--binary PATH] [--out PATH]

`blood-probe` only reports; every verdict is made here, by a pure `judge_<probe>(observed)`.
Exit 0 when every row is ok, 1 when a row is not, 2 when the probes cannot be run.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import platform
import random
import struct
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
FIXTURES = REPO / "fixtures" / "analytic" / "f64_functions.json"
TARGETS = ("macos-arm64", "linux-arm64", "linux-amd64")
ROWS = ("args", "math", "arrays", "files", "stdin", "ndjson", "sha256", "alloc",
        "alloc-unchecked", "cancel", "trap", "blas")
AMD64_ROWS = ("cpu",)
ULP_LIMITS = {"sqrt": 0, "exp": 4, "erf": 4, "ln": 4}  # T_ULP, NFR-1.2
ARGS = ["a", "b c", "", "é", "-x"]
ARRAY_N = 1_000_000
STDIN_LEN = 3 * 1024 * 1024
OVER_LEN = 9 * 1024 * 1024
SHA_LENGTHS = (0, 55, 56, 63, 64, 65, 1024 * 1024)
TEXT = 'quote " slash \\ line\nnext\ttab é 漢 🙂'
TEXT_LINES = 10_000
LONG_LINE_BYTES = 262_143
CANCEL_LIMIT_S = 1.0
RUN_TIMEOUT_S = 120


def bits(x: float) -> int:
    return struct.unpack("<Q", struct.pack("<d", x))[0]


def from_bits(b: int) -> float:
    return struct.unpack("<d", struct.pack("<Q", b))[0]


def ulp_distance(a_bits: int, b_bits: int) -> float:
    """Representable doubles between two bit patterns; infinite if either is a NaN."""
    def ordered(b: int) -> int:
        magnitude = b & 0x7FFFFFFFFFFFFFFF
        if magnitude > 0x7FF0000000000000:
            raise ValueError("nan")
        return -magnitude if b >> 63 else magnitude

    try:
        return abs(ordered(a_bits) - ordered(b_bits))
    except ValueError:
        return float("inf")


def json_line(text: str) -> dict | None:
    try:
        value = json.loads(text)
    except ValueError:
        return None
    return value if isinstance(value, dict) else None


# ---- judges ----------------------------------------------------------------

def judge_args(o: dict) -> tuple[bool, str]:
    if o["exit"] != 0:
        return False, f"exit {o['exit']}"
    if o["got"] != o["sent"]:
        return False, f"got {o['got']!r}, sent {o['sent']!r}"
    return True, "arguments round trip, program name absent"


def judge_math(o: dict) -> tuple[bool, str]:
    if o["exit"] != 0:
        return False, f"exit {o['exit']}"
    if not o["points"] or len(o["points"]) != o["expected_points"]:
        return False, f"{len(o['points'])} of {o['expected_points']} points answered"
    worst: dict[str, float] = {}
    for p in o["points"]:
        worst[p["fn"]] = max(worst.get(p["fn"], 0), ulp_distance(p["got_bits"], p["want_bits"]))
    bad = {fn: u for fn, u in worst.items() if u > ULP_LIMITS[fn]}
    detail = " ".join(f"{fn}={u}ulp" for fn, u in worst.items())
    return not bad, detail


def judge_arrays(o: dict) -> tuple[bool, str]:
    n = ARRAY_N
    want = {"n": n, "sum_bits": bits(float(n * (n - 1) // 2)), "copy_len": n // 2 - n // 4,
            "copy_sum_bits": bits(float(sum(range(n // 4, n // 2))))}
    got = o["out"] or {}
    wrong = [k for k, v in want.items() if got.get(k) != v]
    if o["exit"] != 0 or wrong:
        return False, f"exit {o['exit']}, wrong {wrong}"
    return True, f"{got['ns']} ns"


def judge_files(o: dict) -> tuple[bool, str]:
    if o["exit"] != 0:
        return False, f"exit {o['exit']}"
    if o["target_sha256"] != o["data_sha256"]:
        return False, "target bytes differ"
    if o["entries"] != ["target"]:
        return False, f"directory holds {o['entries']}"
    return True, "replaced, no tmp left"


def judge_stdin(o: dict) -> tuple[bool, str]:
    if o["exit"] != 0 or o["len"] != o["sent_len"] or o["sha256"] != o["sent_sha256"]:
        return False, f"chunked input: exit {o['exit']}, len {o['len']}"
    if o["over_exit"] == 0:
        return False, "input over the cap was accepted"
    return True, f"{o['len']} bytes read, over the cap exits {o['over_exit']}"


def judge_ndjson(o: dict) -> tuple[bool, str]:
    lines = o["lines"]
    floats = o["floats"]
    want = TEXT_LINES + 1 + len(floats)
    if o["exit"] != 0 or len(lines) != want:
        return False, f"exit {o['exit']}, {len(lines)} of {want} lines"
    parsed = [json_line(line) for line in lines]
    if any(p is None for p in parsed):
        return False, "a line does not parse"
    for i, p in enumerate(parsed[:TEXT_LINES]):
        if p != {"i": i, "text": TEXT}:
            return False, f"text line {i} differs"
    long_len = len(lines[TEXT_LINES].encode())
    if long_len != LONG_LINE_BYTES:
        return False, f"long line is {long_len} bytes"
    for sent, p in zip(floats, parsed[TEXT_LINES + 1:]):
        if p.get("parsed_bits") != sent or "x" not in p or bits(float(p["x"])) != sent:
            return False, f"f64 bits {sent} did not survive: {p}"
    return True, f"{want} lines, {len(floats)} f64 bit patterns survive"


def judge_sha256(o: dict) -> tuple[bool, str]:
    lengths = tuple(c["len"] for c in o["cases"])
    if lengths != SHA_LENGTHS:
        return False, f"lengths tried {lengths}"
    wrong = [c["len"] for c in o["cases"] if c["exit"] != 0 or c["got"] != c["want"]]
    return not wrong, f"wrong for lengths {wrong}" if wrong else "digests equal hashlib"


def judge_alloc(o: dict) -> tuple[bool, str]:
    refused, allowed = o["refused"], o["allowed"]
    if refused["exit"] != 0 or json_line(refused["stdout"]) != {"error": "budget_exceeded"}:
        return False, f"over budget: {refused}"
    want = {"ok": True, "mib": 16, "sum": 16 * 256}
    if allowed["exit"] != 0 or json_line(allowed["stdout"]) != want:
        return False, f"within budget: {allowed}"
    return True, "budget refused before allocating"


def judge_alloc_unchecked(o: dict) -> tuple[bool, str]:
    if '"ok":true' in o["stdout"]:
        return False, "allocation above the limit reported ok"
    failed = o["exit"] == 137 if o["expect_exit"] == 137 else o["exit"] != 0
    return failed, f"{o['mib']} MiB: exit {o['exit']}: {o['stderr']}"


def judge_cancel(o: dict) -> tuple[bool, str]:
    if o["first"] != {"state": "polling"} or o["early"]:
        return False, f"before the file: {o['first']}, early answer {o['early']}"
    if o["second"] != {"state": "ack"} or o["exit"] != 0:
        return False, f"after the file: {o['second']}, exit {o['exit']}"
    return o["ack_s"] <= CANCEL_LIMIT_S, f"ack after {o['ack_s']:.3f} s"


def judge_trap(o: dict) -> tuple[bool, str]:
    ok = o["exit"] == 101 and o["stdout"] == ""
    return ok, f"exit {o['exit']}, {len(o['stdout'])} bytes on stdout"


def matmul(a: list[int], b: list[int]) -> list[float]:
    """3x2 by 2x4, row-major."""
    return [float(sum(a[i * 2 + k] * b[k * 4 + j] for k in range(2)))
            for i in range(3) for j in range(4)]


def judge_blas(o: dict) -> tuple[bool, str]:
    want = matmul(o["a"], o["b"])
    ok = o["exit"] == 0 and o["c"] == want
    return ok, "product equals Python's" if ok else f"exit {o['exit']}, got {o['c']}, want {want}"


def judge_cpu(o: dict) -> tuple[bool, str]:
    ok = o["blood_version_exit"] == 0 and o["math_exit"] == 0 and o["cpu_supported"]
    return ok, (f"blood --version {o['blood_version_exit']}, probe math {o['math_exit']}, "
                f"cpu_supported {o['cpu_supported']}, flags: {o['flags']}")


JUDGES = {
    "args": judge_args, "math": judge_math, "arrays": judge_arrays, "files": judge_files,
    "stdin": judge_stdin, "ndjson": judge_ndjson, "sha256": judge_sha256, "alloc": judge_alloc,
    "alloc-unchecked": judge_alloc_unchecked, "cancel": judge_cancel, "trap": judge_trap,
    "blas": judge_blas, "cpu": judge_cpu,
}


def judge(probe: str, observed: dict) -> tuple[bool, str]:
    """A judge that cannot read its observation says no."""
    try:
        return JUDGES[probe](observed)
    except (KeyError, TypeError, ValueError, IndexError) as error:
        return False, f"unreadable observation: {error!r}"


def passed(rows: list[dict], target: str) -> bool:
    need = ROWS + (AMD64_ROWS if target == "linux-amd64" else ())
    return all(any(r["probe"] == name and r["ok"] for r in rows) for name in need) and all(
        r["ok"] for r in rows)


def compact(value):
    """The observation as it goes into the report: long texts and lists are cut."""
    if isinstance(value, str) and len(value) > 300:
        return f"{value[:100]}... ({len(value)} chars)"
    if isinstance(value, list):
        if len(value) > 100:
            return [compact(v) for v in value[:5]] + [f"... ({len(value)} items)"]
        return [compact(v) for v in value]
    if isinstance(value, dict):
        return {k: compact(v) for k, v in value.items()}
    return value


# ---- collectors ------------------------------------------------------------

def host_target() -> str:
    system = {"Darwin": "macos", "Linux": "linux"}.get(platform.system(), platform.system())
    machine = {"x86_64": "amd64", "aarch64": "arm64"}.get(platform.machine(), platform.machine())
    return f"{system}-{machine}"


def image_name() -> str:
    pins = json.loads((REPO / "architecture" / "versions.json").read_text(encoding="utf-8"))
    image = pins["images"].get("ubuntu")
    if not image:
        raise LookupError("architecture/versions.json has no images.ubuntu")
    return image


class Target:
    """How to start the probe binary of one target: directly, or in a container."""

    def __init__(self, target: str, binary: Path, work: Path) -> None:
        self.target = target
        self.binary = binary.resolve()
        self.work = work.resolve()
        self.native = target == host_target()

    def argv(self, args: list[str], docker_flags: tuple[str, ...] = (),
             image: str | None = None) -> list[str]:
        if self.native:
            return [str(self.binary), *args]
        docker = ["docker", "run", "--rm", "-i", "--init",
                  "--platform", self.target.replace("-", "/", 1), *docker_flags,
                  "-v", f"{self.binary}:{self.binary}:ro", "-v", f"{self.work}:{self.work}"]
        return [*docker, image or image_name(), str(self.binary), *args]

    def run(self, args: list[str], stdin: bytes = b"",
            docker_flags: tuple[str, ...] = ()) -> subprocess.CompletedProcess:
        return subprocess.run(self.argv(args, docker_flags), input=stdin, capture_output=True,
                              timeout=RUN_TIMEOUT_S, check=False)


def text(data: bytes) -> str:
    return data.decode("utf-8", errors="replace")


def outcome(done: subprocess.CompletedProcess) -> dict:
    return {"exit": done.returncode, "stdout": text(done.stdout), "stderr": text(done.stderr)[:300]}


def collect_args(t: Target, _fixtures: Path) -> dict:
    done = t.run(["probe", "args", *ARGS])
    got = json.loads(done.stdout) if done.returncode == 0 else None
    return {"exit": done.returncode, "sent": ARGS, "got": got}


def collect_math(t: Target, fixtures: Path) -> dict:
    points = json.loads(fixtures.read_text(encoding="utf-8"))["points"]
    stdin = "".join(json.dumps({"fn": p["fn"], "x_bits": p["x_bits"]}) + "\n" for p in points)
    done = t.run(["probe", "math"], stdin.encode())
    answers = [json_line(line) for line in text(done.stdout).splitlines()]
    return {"exit": done.returncode, "expected_points": len(points), "points": [
        {"fn": p["fn"], "x_bits": p["x_bits"], "want_bits": p["y_bits"], "got_bits": a["y_bits"]}
        for p, a in zip(points, answers) if a]}


def collect_arrays(t: Target, _fixtures: Path) -> dict:
    done = t.run(["probe", "arrays"])
    return {"exit": done.returncode, "out": json_line(text(done.stdout))}


def collect_files(t: Target, _fixtures: Path) -> dict:
    directory = t.work / "files"
    directory.mkdir()
    (directory / "target").write_bytes(b"the old bytes, longer than the new ones" * 100)
    data = random.Random(1).randbytes(100_000)
    done = t.run(["probe", "files", "--dir", str(directory)], data)
    target = directory / "target"
    return {"exit": done.returncode, "data_sha256": hashlib.sha256(data).hexdigest(),
            "target_sha256": hashlib.sha256(target.read_bytes()).hexdigest()
            if target.exists() else None,
            "entries": sorted(p.name for p in directory.iterdir())}


def feed_in_chunks(argv: list[str], data: bytes, chunk: int, delay_s: float) -> tuple[int, bytes]:
    with subprocess.Popen(argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL) as child:
        watchdog = threading.Timer(RUN_TIMEOUT_S, child.kill)
        watchdog.start()
        try:
            try:
                for at in range(0, len(data), chunk):
                    child.stdin.write(data[at:at + chunk])
                    child.stdin.flush()
                    time.sleep(delay_s)
                child.stdin.close()
            except BrokenPipeError:
                pass  # the child stopped reading: its exit code says why
            out = child.stdout.read()
            return child.wait(), out
        finally:
            watchdog.cancel()


def collect_stdin(t: Target, _fixtures: Path) -> dict:
    data = random.Random(2).randbytes(STDIN_LEN)
    code, out = feed_in_chunks(t.argv(["probe", "stdin"]), data, 256 * 1024, 0.02)
    got = json_line(text(out)) or {}
    over = t.run(["probe", "stdin"], bytes(OVER_LEN))
    return {"exit": code, "len": got.get("len"), "sha256": got.get("sha256"),
            "sent_len": len(data), "sent_sha256": hashlib.sha256(data).hexdigest(),
            "over_exit": over.returncode}


def float_patterns() -> list[int]:
    fixed = [0.1, 1 / 3, 3.141592653589793, -0.0, 0.0, 5e-324, -5e-324,
             2.2250738585072014e-308, 1.7976931348623157e308, -1.7976931348623157e308,
             2.0**53 + 2, 1e300, 1e-300, 1e21, 1e-7]
    rng = random.Random(3)
    patterns = [bits(x) for x in fixed]
    while len(patterns) < 500:
        b = rng.getrandbits(64)
        if (b >> 52) & 0x7FF != 0x7FF:  # finite
            patterns.append(b)
    return patterns


def collect_ndjson(t: Target, _fixtures: Path) -> dict:
    floats = float_patterns()
    stdin = "".join(f'{{"x_bits":{b},"x":{from_bits(b)!r}}}\n' for b in floats)
    done = t.run(["probe", "ndjson"], stdin.encode())
    lines = text(done.stdout).split("\n")
    if lines and lines[-1] == "":
        lines.pop()
    return {"exit": done.returncode, "lines": lines, "floats": floats,
            "stderr": text(done.stderr)[:300]}


def collect_sha256(t: Target, _fixtures: Path) -> dict:
    cases = []
    for length in SHA_LENGTHS:
        data = random.Random(length).randbytes(length)
        done = t.run(["probe", "sha256"], data)
        got = json_line(text(done.stdout)) or {}
        cases.append({"len": length, "exit": done.returncode,
                      "want": hashlib.sha256(data).hexdigest(), "got": got.get("sha256")})
    return {"cases": cases}


def collect_alloc(t: Target, _fixtures: Path) -> dict:
    return {
        "refused": outcome(t.run(["probe", "alloc", "--mib", "64", "--budget-mib", "32"])),
        "allowed": outcome(t.run(["probe", "alloc", "--mib", "16", "--budget-mib", "32"])),
    }


def collect_alloc_unchecked(t: Target, _fixtures: Path) -> dict:
    """macOS: 2^40 MiB must fail. Linux: F11, 1024 MiB in a 256 MiB container is killed."""
    linux = t.target.startswith("linux")
    mib = 1024 if linux else 2**40
    flags = ("--memory", "256m", "--memory-swap", "256m") if linux else ()
    if linux and t.native:
        raise LookupError("F11 needs a container: run this target from another host")
    done = t.run(["probe", "alloc-unchecked", "--mib", str(mib)], docker_flags=flags)
    return {**outcome(done), "mib": mib, "expect_exit": 137 if linux else None}


def collect_cancel(t: Target, _fixtures: Path) -> dict:
    directory = t.work / "cancel"
    directory.mkdir()
    argv = t.argv(["probe", "cancel", "--dir", str(directory)])
    with subprocess.Popen(argv, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL) as child:
        watchdog = threading.Timer(RUN_TIMEOUT_S, child.kill)
        watchdog.start()
        lines: list[tuple[float, str]] = []
        reader = threading.Thread(
            target=lambda: lines.extend((time.monotonic(), text(x)) for x in child.stdout),
            daemon=True)
        reader.start()
        try:
            while not lines and child.poll() is None:
                time.sleep(0.005)
            time.sleep(0.2)
            early = len(lines) > 1
            (directory / "cancel").write_bytes(b"")
            created = time.monotonic()
            code = child.wait()
            reader.join(timeout=5)
        finally:
            watchdog.cancel()
            child.kill()
    second = lines[1] if len(lines) > 1 else (created + RUN_TIMEOUT_S, "")
    return {"first": json_line(lines[0][1]) if lines else None, "early": early,
            "second": json_line(second[1]), "ack_s": second[0] - created, "exit": code}


def collect_trap(t: Target, _fixtures: Path) -> dict:
    return outcome(t.run(["probe", "trap"]))


def collect_blas(t: Target, _fixtures: Path) -> dict:
    rng = random.Random(4)
    a = [rng.randint(-1000, 1000) for _ in range(6)]
    b = [rng.randint(-1000, 1000) for _ in range(8)]
    done = t.run(["probe", "blas"], json.dumps({"a": a, "b": b}).encode())
    got = json_line(text(done.stdout)) or {}
    return {"exit": done.returncode, "a": a, "b": b, "c": got.get("c"),
            "stderr": text(done.stderr)[:300]}


def collect_cpu(t: Target, _fixtures: Path, blood_image: str) -> dict:
    """Q5: what the emulated amd64 container reports, and that compiler and binary run there."""
    from build import cpu_supported  # plan 01 Task 3

    def inside(*command: str, stdin: bytes = b"") -> subprocess.CompletedProcess:
        argv = ["docker", "run", "--rm", "-i", "--platform", "linux/amd64",
                "-v", f"{t.binary}:{t.binary}:ro", blood_image, *command]
        return subprocess.run(argv, input=stdin, capture_output=True,
                              timeout=RUN_TIMEOUT_S, check=False)

    cpuinfo = text(inside("cat", "/proc/cpuinfo").stdout)
    flags = next((line for line in cpuinfo.splitlines() if line.startswith("flags")), "")
    math_in = json.dumps({"fn": "sqrt", "x_bits": bits(2.0)}) + "\n"
    return {
        "blood_version_exit": inside("blood", "--version").returncode,
        "math_exit": inside(str(t.binary), "probe", "math", stdin=math_in.encode()).returncode,
        "cpu_supported": bool(flags) and cpu_supported(cpuinfo),
        "flags": flags,
    }


COLLECTORS = {
    "args": collect_args, "math": collect_math, "arrays": collect_arrays, "files": collect_files,
    "stdin": collect_stdin, "ndjson": collect_ndjson, "sha256": collect_sha256,
    "alloc": collect_alloc, "alloc-unchecked": collect_alloc_unchecked, "cancel": collect_cancel,
    "trap": collect_trap, "blas": collect_blas,
}


def run_row(name: str, collect) -> dict:
    try:
        observed = collect()
    except (OSError, ValueError, KeyError, LookupError, ImportError,
            subprocess.SubprocessError) as error:
        return {"probe": name, "ok": False, "observed": {"error": repr(error)}}
    ok, detail = judge(name, observed)
    return {"probe": name, "ok": ok, "observed": {"detail": detail, **compact(observed)}}


def run_probes(target: str, binary: Path, fixtures: Path, blood_image: str) -> list[dict]:
    with tempfile.TemporaryDirectory(prefix="bstudio-probes-") as work:
        t = Target(target, binary, Path(work))
        rows = [run_row(name, lambda c=COLLECTORS[name]: c(t, fixtures)) for name in ROWS]
        if target == "linux-amd64":
            rows.append(run_row("cpu", lambda: collect_cpu(t, fixtures, blood_image)))
    return rows


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--target", required=True, choices=TARGETS)
    parser.add_argument("--fixtures", type=Path, default=FIXTURES)
    parser.add_argument("--binary", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--blood-image", default="bstudio-blood-linux:amd64",
                        help="image of infrastructure/blood-linux.Dockerfile (cpu row)")
    args = parser.parse_args(argv)
    binary = args.binary or REPO / "dist" / "bin" / args.target / "blood-probe"
    if not binary.is_file():
        print(f"check_probes: {binary} does not exist; build it first", file=sys.stderr)
        return 2
    out = args.out or REPO / "release" / "evidence" / "01" / "probes" / f"{args.target}.json"
    started = time.monotonic()
    rows = run_probes(args.target, binary, args.fixtures, args.blood_image)
    for row in rows:
        detail = row["observed"].get("detail", row["observed"].get("error"))
        print(f"probe: {row['probe']} {'PASS' if row['ok'] else 'FAIL'} {detail}")
    pins = json.loads((REPO / "architecture" / "versions.json").read_text(encoding="utf-8"))
    out.parent.mkdir(parents=True, exist_ok=True)
    report = {"target": args.target, "blood_version": pins["blood"]["version"], "rows": rows}
    out.write_text(json.dumps(report, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    ok = passed(rows, args.target)
    print(f"probes: {args.target} {'PASS' if ok else 'FAIL'} {time.monotonic() - started:.1f} "
          f"-> {out}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
