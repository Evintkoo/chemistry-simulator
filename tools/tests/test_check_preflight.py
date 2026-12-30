import hashlib
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

import pytest

import check_preflight as cp

REPO = Path(__file__).resolve().parents[2]
SCRIPT = REPO / "tools" / "check_preflight.py"
SHA = "cc95dee3f8a31e936fe7514a99278d6b0498cbb72079a117b37cb08515e1ce2a"
PINS = {
    "blood": {"version": "0.0.27", "archives": {"macos-arm64": {"sha256": SHA}}},
    "tools": {"uv": "1.2.3", "deno": "2.3.4", "node": "22.1.0", "pnpm": "12.0.1"},
}


def fake_path(tmp_path: Path, name: str, script: str) -> dict:
    """Put a real executable on a temporary PATH."""
    bindir = tmp_path / "bin"
    bindir.mkdir(exist_ok=True)
    exe = bindir / name
    exe.write_text("#!/bin/sh\n" + script + "\n", encoding="utf-8")
    exe.chmod(0o755)
    return {**os.environ, "PATH": f"{bindir}{os.pathsep}{os.environ['PATH']}"}


def use(monkeypatch, env: dict) -> None:
    monkeypatch.setenv("PATH", env["PATH"])


def git_repo(path: Path, branch: str = "main") -> Path:
    path.mkdir(exist_ok=True)
    git = ["git", "-C", str(path), "-c", "user.name=t", "-c", "user.email=t@t",
           "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null"]
    subprocess.run([*git, "init", "-q", "-b", branch], check=True)
    subprocess.run([*git, "commit", "-q", "--allow-empty", "-m", "x"], check=True)
    return path


def write_pins(repo: Path, pins: dict = PINS) -> None:
    (repo / "architecture").mkdir(exist_ok=True)
    (repo / "architecture" / "versions.json").write_text(json.dumps(pins), encoding="utf-8")


def fake_blood(home: Path, version: str, sha: str) -> None:
    exe = home / ".blood" / "bin" / "blood"
    exe.parent.mkdir(parents=True)
    exe.write_text(f"#!/bin/sh\necho 'blood {version} (#abc)'\n", encoding="utf-8")
    exe.chmod(0o755)
    toolchain = home / ".blood" / "toolchains" / "v0.0.27"
    toolchain.mkdir(parents=True)
    (toolchain / ".archive-sha256").write_text(sha + "\n", encoding="utf-8")


def test_line_format():
    assert str(cp.check("disk", True, "a")) == "preflight: disk PASS a"
    assert str(cp.check("disk", False, "b")) == "preflight: disk FAIL b"


def test_docker_timeout_is_fail(tmp_path, monkeypatch):
    use(monkeypatch, fake_path(tmp_path, "docker", "exec sleep 30"))
    start = time.monotonic()
    line = cp.check_docker(timeout_s=2)
    assert time.monotonic() - start < 10
    assert (line.name, line.ok) == ("docker", False)
    assert "timed out" in line.detail


def test_docker_exit_status(tmp_path, monkeypatch):
    use(monkeypatch, fake_path(tmp_path, "docker", "exit 0"))
    assert cp.check_docker().ok
    use(monkeypatch, fake_path(tmp_path, "docker", "echo no daemon >&2; exit 1"))
    line = cp.check_docker()
    assert not line.ok
    assert line.detail == "no daemon"


def test_docker_missing_is_fail(tmp_path, monkeypatch):
    monkeypatch.setenv("PATH", str(tmp_path))
    assert not cp.check_docker().ok


def test_disk_boundary():
    assert not cp.check_disk(40 * 10**9 - 1).ok
    assert cp.check_disk(40 * 10**9).ok


def test_load_boundary():
    assert cp.check_load(9.99).ok
    assert not cp.check_load(10.0).ok


def test_swap_boundary():
    assert cp.check_swap(8 * 10**9 - 1).ok
    assert not cp.check_swap(8 * 10**9).ok


def test_parse_swap_used():
    mac = "vm.swapusage: total = 40960.00M  used = 37888.00M  free = 3072.00M  (encrypted)"
    assert cp.parse_swap_used(mac) == 39728447488
    linux = ("MemTotal:       16384000 kB\nSwapCached:          12 kB\n"
             "SwapTotal:       8388604 kB\nSwapFree:        6291452 kB\n")
    assert cp.parse_swap_used(linux) == 2147483648


def test_parse_swap_used_refuses_other_text():
    with pytest.raises(ValueError):
        cp.parse_swap_used("MemTotal: 1 kB\n")


def test_read_swap_text(tmp_path, monkeypatch):
    meminfo = tmp_path / "meminfo"
    meminfo.write_text("SwapTotal: 1 kB\n", encoding="utf-8")
    assert cp.read_swap_text(meminfo) == "SwapTotal: 1 kB\n"
    use(monkeypatch, fake_path(tmp_path, "sysctl", "echo used = 1.00M"))
    assert cp.read_swap_text(tmp_path / "absent") == "used = 1.00M"


def test_unreadable_swap_is_fail(tmp_path, monkeypatch):
    use(monkeypatch, fake_path(tmp_path, "sysctl", "echo nonsense"))
    [line] = cp.run_checks(tmp_path, {"swap"}, meminfo=tmp_path / "absent")
    assert (line.name, line.ok) == ("swap", False)


@pytest.mark.parametrize(
    "version_out, sha, ok",
    [
        ("blood 0.0.26 (#fcb6d629, store vintage #b6a0044a)", SHA, False),
        ("blood 0.0.27 (#fcb6d629, store vintage #b6a0044a)", "d" + SHA[1:], False),
        ("blood 0.0.27 (#fcb6d629, store vintage #b6a0044a)", SHA, True),
        ("blood 0.0.270", SHA, False),
    ],
)
def test_blood_version_or_digest_mismatch_fails(version_out, sha, ok):
    assert cp.check_blood(version_out, sha, PINS).ok is ok


def test_blood_line_reads_the_installed_toolchain(tmp_path, monkeypatch):
    write_pins(tmp_path)
    fake_blood(tmp_path / "home", "0.0.27", SHA)
    monkeypatch.setenv("HOME", str(tmp_path / "home"))
    [line] = cp.run_checks(tmp_path, {"blood"})
    assert (line.name, line.ok) == ("blood", True)


def test_blood_absent_or_pins_absent_is_fail(tmp_path, monkeypatch):
    monkeypatch.setenv("HOME", str(tmp_path / "home"))
    [no_pins] = cp.run_checks(tmp_path, {"blood"})
    write_pins(tmp_path)
    [no_blood] = cp.run_checks(tmp_path, {"blood"})
    assert not no_pins.ok and "versions.json" in no_pins.detail
    assert not no_blood.ok and no_blood.name == "blood"


def fake_tools(tmp_path: Path, node: str) -> dict:
    fake_path(tmp_path, "uv", "echo 'uv 1.2.3 (abc 2026-10-13)'")
    fake_path(tmp_path, "deno", "echo 'deno 2.3.4 (stable)'; echo 'v8 14.9.207.2'")
    fake_path(tmp_path, "node", f"echo 'v{node}'")
    return fake_path(tmp_path, "pnpm", "echo 12.0.1")


def test_tools_versions_must_match(tmp_path, monkeypatch):
    write_pins(tmp_path)
    use(monkeypatch, fake_tools(tmp_path, "22.1.0"))
    [good] = cp.run_checks(tmp_path, {"tools"})
    assert (good.name, good.ok) == ("tools", True)
    fake_tools(tmp_path, "22.1.1")
    [bad] = cp.run_checks(tmp_path, {"tools"})
    assert not bad.ok
    assert "node 22.1.1 != 22.1.0" in bad.detail


def test_tools_absent_is_fail(tmp_path, monkeypatch):
    write_pins(tmp_path)
    monkeypatch.setenv("PATH", str(tmp_path))
    [line] = cp.run_checks(tmp_path, {"tools"})
    assert not line.ok
    assert all(name in line.detail for name in ("uv", "deno", "node", "pnpm"))


def test_commit_needs_a_main_branch(tmp_path):
    [good] = cp.run_checks(git_repo(tmp_path / "a"), {"commit"})
    [bad] = cp.run_checks(git_repo(tmp_path / "b", "other"), {"commit"})
    assert good.ok and not bad.ok


def test_need_filters_lines(tmp_path):
    lines = cp.run_checks(tmp_path, {"load", "disk"})
    assert [line.name for line in lines] == ["disk", "load"]


def test_unknown_need_is_refused(tmp_path):
    with pytest.raises(ValueError):
        cp.run_checks(tmp_path, {"dsik"})
    with pytest.raises(SystemExit) as stop:
        cp.main(["--need", "dsik"])
    assert stop.value.code == 2


def test_output_has_one_line_per_check(tmp_path, monkeypatch, capsys):
    use(monkeypatch, fake_path(tmp_path, "docker", "exit 0"))
    cp.main([])
    out = capsys.readouterr().out.splitlines()
    found = [re.fullmatch(r"preflight: (\w+) (PASS|FAIL) .+", line) for line in out]
    assert [m and m.group(1) for m in found] == [
        "commit", "docker", "disk", "load", "swap", "blood", "tools"]


def run_cli(env: dict) -> int:
    argv = [sys.executable, str(SCRIPT), "--need", "docker"]
    return subprocess.run(argv, env=env, capture_output=True, timeout=30).returncode


def test_any_fail_exits_1(tmp_path, monkeypatch):
    env = fake_path(tmp_path, "docker", "exit 1")
    assert run_cli(env) == 1
    use(monkeypatch, env)
    assert cp.main(["--need", "load,docker"]) == 1


def test_all_pass_exits_0(tmp_path, monkeypatch):
    env = fake_path(tmp_path, "docker", "exit 0")
    assert run_cli(env) == 0
    use(monkeypatch, env)
    assert cp.main(["--need", "docker"]) == 0


NPM = """typescript typescript-eslint eslint @eslint/js vitest @vitest/browser-playwright
@playwright/test @axe-core/playwright fast-check dependency-cruiser @types/node esbuild
@vitest/coverage-v8 ajv json-schema-to-typescript openapi-typescript yaml @types/react postgres
fflate hono echarts @tanstack/react-query react react-dom radix-ui tailwindcss @types/react-dom
three @react-three/fiber @react-three/drei @tanstack/react-table @tanstack/react-virtual
@types/three @tanstack/react-router react-hook-form vite @vitejs/plugin-react @tailwindcss/vite
storybook @storybook/react-vite @storybook/addon-a11y @storybook/addon-vitest""".split()
PYTHON = """pytest pytest-cov coverage mpmath jsonschema PyYAML rfc8785 basis-set-exchange
psycopg""".split()


def test_versions_complete_and_pinned():
    v = json.loads((REPO / "architecture" / "versions.json").read_text(encoding="utf-8"))
    assert v["schema"] == "versions/1"
    assert re.fullmatch(r"\d{4}-\d\d-\d\d", v["recorded"])
    assert v["blood"]["version"] == "0.0.27"
    assert v["blood"]["commit"] == "635fdfc3b31d20361847ba01d5da6d3fd8193937"
    archives = v["blood"]["archives"]
    assert set(archives) == {"macos-arm64", "linux-arm64", "linux-x86_64"}
    assert archives["macos-arm64"]["sha256"] == SHA
    for name, archive in archives.items():
        assert re.fullmatch(r"[0-9a-f]{64}", archive["sha256"])
        assert archive["url"].endswith(f"/v0.0.27/blood-0.0.27-{name}.tar.gz")
    assert {"uv", "deno", "node", "pnpm", "actionlint"} <= set(v["tools"])
    assert set(NPM) <= set(v["npm"])
    assert set(PYTHON) <= set(v["python"])
    assert set(v["images"]) == {"postgres", "ubuntu", "python", "deno", "node"}
    for ref in v["images"].values():
        assert re.fullmatch(r"[a-z0-9./_-]+@sha256:[0-9a-f]{64}", ref)
    assert v["actions"]
    for sha in v["actions"].values():
        assert re.fullmatch(r"[0-9a-f]{40}", sha)
    for group in ("tools", "npm", "python"):
        for name, value in v[group].items():
            if name == "codata-2018":  # a committed listing: pinned by digest, not version
                assert re.fullmatch(r"[0-9a-f]{64}", value["sha256"])
                continue
            assert re.fullmatch(r"\d+(\.\d+)+", value), (group, name, value)
    assert v["npm"]["vitest"] == v["npm"]["@vitest/coverage-v8"]


def test_python_pins_match_pyproject():
    v = json.loads((REPO / "architecture" / "versions.json").read_text(encoding="utf-8"))
    text = (REPO / "pyproject.toml").read_text(encoding="utf-8")
    pinned = re.findall(r'"([A-Za-z0-9_-]+)(?:\[\w+\])?==([\d.]+)"', text)
    assert dict(pinned) == v["python"]


def test_codata_listing_matches_its_pin():
    v = json.loads((REPO / "architecture" / "versions.json").read_text(encoding="utf-8"))
    listing = REPO / "packages/contracts/fixtures/reference/codata-2018.txt"
    assert hashlib.sha256(listing.read_bytes()).hexdigest() == v["tools"]["codata-2018"]["sha256"]


def test_swap_that_cannot_be_read_is_an_error(tmp_path, monkeypatch):
    env = fake_path(tmp_path, "sysctl", "echo refused >&2; exit 1")
    monkeypatch.setenv("PATH", env["PATH"])
    with pytest.raises(OSError, match="refused"):
        cp.read_swap_text(tmp_path / "no-meminfo")
