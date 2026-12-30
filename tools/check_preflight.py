"""Preflight gate: one PASS or FAIL line per check, exit 1 on any FAIL."""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
NEEDS = ("commit", "docker", "disk", "load", "swap", "blood", "tools")
TOOLS = ("uv", "deno", "node", "pnpm")
DISK_MIN_BYTES = 40 * 10**9
LOAD_LIMIT = 10.0
SWAP_LIMIT_BYTES = 8 * 10**9
DOCKER_TIMEOUT_S = 20
COMMAND_TIMEOUT_S = 30


@dataclass(frozen=True)
class Line:
    name: str
    ok: bool
    detail: str

    def __str__(self) -> str:
        return f"preflight: {self.name} {'PASS' if self.ok else 'FAIL'} {self.detail}"


def check(name: str, ok: bool, detail: str) -> Line:
    return Line(name, ok, detail)


def check_disk(free_bytes: int) -> Line:
    return check("disk", free_bytes >= DISK_MIN_BYTES,
                 f"{free_bytes} bytes free, need >= {DISK_MIN_BYTES}")


def check_load(load1: float) -> Line:
    return check("load", load1 < LOAD_LIMIT, f"1-minute load {load1:.2f}, need < {LOAD_LIMIT:g}")


def parse_swap_used(text: str) -> int:
    """Swap in use, in bytes, from `sysctl vm.swapusage` or `/proc/meminfo`."""
    mac = re.search(r"\bused = (\d+(?:\.\d+)?)M", text)
    if mac:
        return int(float(mac.group(1)) * 1024**2)
    kib = dict(re.findall(r"^(SwapTotal|SwapFree):\s+(\d+) kB", text, re.MULTILINE))
    if len(kib) != 2:
        raise ValueError("no swap figures found")
    return (int(kib["SwapTotal"]) - int(kib["SwapFree"])) * 1024


def check_swap(used_bytes: int) -> Line:
    return check("swap", used_bytes < SWAP_LIMIT_BYTES,
                 f"{used_bytes} bytes in use, need < {SWAP_LIMIT_BYTES}")


def check_blood(version_out: str, archive_sha: str, pins: dict) -> Line:
    """`pins` is the parsed versions.json."""
    version = pins["blood"]["version"]
    wanted = pins["blood"]["archives"]["macos-arm64"]["sha256"]
    if version not in version_out.split():
        return check("blood", False, f"want {version}, got {version_out!r}")
    if archive_sha != wanted:
        return check("blood", False, f"archive sha256 {archive_sha!r} != {wanted}")
    return check("blood", True, f"{version}, archive sha256 matches")


def _run(argv: list[str], timeout_s: float, cwd: Path | None = None) -> tuple[bool, str]:
    try:
        done = subprocess.run(argv, cwd=cwd, capture_output=True, encoding="utf-8",
                              errors="replace", timeout=timeout_s)
    except subprocess.TimeoutExpired:
        return False, f"{argv[0]} timed out after {timeout_s} s"
    except OSError as error:
        return False, f"{argv[0]}: {error.strerror}"
    if done.returncode == 0:
        return True, done.stdout.strip()
    return False, done.stderr.strip() or f"{argv[0]} exited {done.returncode}"


def check_commit(repo: Path) -> Line:
    ok, out = _run(["git", "rev-parse", "--verify", "main"], COMMAND_TIMEOUT_S, repo)
    return check("commit", ok, f"main is {out}" if ok else out)


def check_docker(timeout_s: float = DOCKER_TIMEOUT_S) -> Line:
    ok, out = _run(["docker", "info", "--format", "{{.ServerVersion}}"], timeout_s)
    return check("docker", ok, f"daemon answered {out}".strip() if ok else out.splitlines()[0])


def read_swap_text(meminfo: Path) -> str:
    if meminfo.is_file():
        return meminfo.read_text(encoding="utf-8")
    ok, out = _run(["sysctl", "vm.swapusage"], COMMAND_TIMEOUT_S)
    if not ok:
        raise OSError(out)
    return out


def _pins(repo: Path) -> dict:
    return json.loads((repo / "architecture" / "versions.json").read_text(encoding="utf-8"))


def _blood_line(repo: Path) -> Line:
    pins = _pins(repo)
    home = Path.home() / ".blood"
    ok, out = _run([str(home / "bin" / "blood"), "--version"], COMMAND_TIMEOUT_S)
    if not ok:
        return check("blood", False, out)
    sha_file = home / "toolchains" / f"v{pins['blood']['version']}" / ".archive-sha256"
    sha = sha_file.read_text(encoding="utf-8").strip()
    return check_blood(out, sha, pins)


def _tools_line(repo: Path) -> Line:
    pinned = _pins(repo)["tools"]
    good, bad = [], []
    for name in TOOLS:
        ok, out = _run([name, "--version"], COMMAND_TIMEOUT_S, repo)
        found = re.search(r"\d+\.\d+\.\d+", out) if ok else None
        if not found:
            bad.append(f"{name} missing ({out})")
        elif found.group() != pinned[name]:
            bad.append(f"{name} {found.group()} != {pinned[name]}")
        else:
            good.append(f"{name} {found.group()}")
    return check("tools", not bad, ", ".join(bad or good))


def run_checks(repo: Path, need: set[str], *, meminfo: Path = Path("/proc/meminfo")) -> list[Line]:
    unknown = set(need) - set(NEEDS)
    if unknown:
        raise ValueError(f"unknown check: {', '.join(sorted(unknown))}")
    checks = {
        "commit": lambda: check_commit(repo),
        "docker": check_docker,
        "disk": lambda: check_disk(shutil.disk_usage(repo).free),
        "load": lambda: check_load(os.getloadavg()[0]),
        "swap": lambda: check_swap(parse_swap_used(read_swap_text(meminfo))),
        "blood": lambda: _blood_line(repo),
        "tools": lambda: _tools_line(repo),
    }
    lines = []
    for name in NEEDS:
        if name not in need:
            continue
        try:
            lines.append(checks[name]())
        except (OSError, ValueError, KeyError) as error:
            # A check that cannot be read is a FAIL, and the others still run.
            source = "versions.json: " if name in ("blood", "tools") else ""
            lines.append(check(name, False, f"{source}{error!r}"))
    return lines


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--need", default=",".join(NEEDS),
                        help=f"comma-separated checks (default: {','.join(NEEDS)})")
    args = parser.parse_args(argv)
    need = set(args.need.split(","))
    if need - set(NEEDS):
        parser.error(f"--need takes: {', '.join(NEEDS)}")
    lines = run_checks(REPO, need)
    for line in lines:
        print(line)
    return 0 if all(line.ok for line in lines) else 1


if __name__ == "__main__":
    raise SystemExit(main())
