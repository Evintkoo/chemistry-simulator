"""stack.py as a real process. Tests marked heavy start the stack of plan 06 on real Docker."""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]
STACK = ROOT / "tests" / "integration" / "stack.py"
sys.path.insert(0, str(STACK.parent))
import stack  # noqa: E402

ENV_KEYS = ["DATABASE_URL", "PGHOST", "PGPORT", "PGUSER", "PGPASSWORD", "PGDATABASE", "BSTUDIO_PORT",
            "BSTUDIO_DATA_DIR", "LOG_LEVEL", "BSTUDIO_BASE_URL", "BSTUDIO_COMPOSE_PROJECT", "BSTUDIO_ARCH"]


def run(*args: str, env: dict | None = None, **options) -> subprocess.CompletedProcess:
    return subprocess.run([sys.executable, str(STACK), *args], cwd=ROOT, capture_output=True,
                          env={**os.environ, **(env or {})}, encoding="utf-8", **options)


@pytest.mark.parametrize("args", [
    ["frobnicate", "--plan", "06"],
    ["env"],
    ["env", "--plan", "05"],
    ["env", "--plan", "10"],
])
def test_usage_errors_exit_2(args):
    assert run(*args).returncode == 2


@pytest.mark.parametrize(("machine", "arch"), [
    ("arm64", "arm64"), ("aarch64", "arm64"), ("x86_64", "amd64"), ("AMD64", "amd64")])
def test_arch_of(machine, arch):
    assert stack.arch_of(machine) == arch


def test_arch_of_an_unknown_machine_exits_2():
    with pytest.raises(stack.Failure) as caught:
        stack.arch_of("riscv64")
    assert caught.value.code == 2


def test_plan_06_is_on_port_8086():
    assert stack.Stack("06").port == 8086


def test_rendered_compose_keeps_app_and_engine_apart():
    """Needs the docker CLI only, not its daemon."""
    subject = stack.Stack("06")
    done = subject.compose("config", "--format", "json", capture_output=True, encoding="utf-8")
    assert done.returncode == 0, done.stderr
    services = json.loads(done.stdout)["services"]
    assert set(services) == {"postgres", "init", "app", "engine"}
    assert list(services["engine"]["networks"]) == ["enginedb"]
    assert set(services["app"]["networks"]) & set(services["engine"]["networks"]) == set()
    ports = [port for service in services.values() for port in service.get("ports", [])]
    assert len(ports) == 2
    assert [port["host_ip"] for port in ports] == ["127.0.0.1", "127.0.0.1"]
    assert str(next(p["published"] for p in services["app"]["ports"])) == "8086"


def test_env_prints_the_listed_keys():
    done = run("env", "--plan", "06")
    assert done.returncode == 0, done.stderr
    lines = [line.split("=", 1) for line in done.stdout.splitlines()]
    assert [key for key, _ in lines] == ENV_KEYS
    values = dict(lines)
    assert values["BSTUDIO_BASE_URL"] == "http://localhost:8086"
    assert values["BSTUDIO_COMPOSE_PROJECT"] == "bstudio-06"


def test_references_on_a_shipped_stack_exits_2():
    assert run("references", "x", "--plan", "06", env={"BSTUDIO_BASE_URL": "http://localhost:1"}).returncode == 2


def test_cp_of_a_malformed_digest_exits_2(tmp_path):
    assert run("cp", "../../etc/passwd", str(tmp_path / "x"), "--plan", "06").returncode == 2


def test_every_suite_with_a_config_has_a_step_naming_it():
    suites = [name for name in ("engines", "web") if (STACK.parent / name / "playwright.config.ts").is_file()]
    assert suites
    for name in suites:
        steps = json.loads((STACK.parent / name / "ci.steps.json").read_text(encoding="utf-8"))
        config = f"tests/integration/{name}/playwright.config.ts"
        assert any(config in step["argv"] and step["stage"] == "e2e" and step["heavy"] and step["stack"]
                   for step in steps), name


def test_docker_unreachable_exits_1():
    done = run("up", "--plan", "06", env={"DOCKER_HOST": "unix:///nonexistent"})
    assert done.returncode == 1
    assert "Docker does not answer" in done.stderr


@pytest.fixture
def clean_stack():
    assert run("down", "--plan", "06", "--reset").returncode == 0
    yield
    assert run("down", "--plan", "06", "--reset").returncode == 0


@pytest.mark.heavy
def test_up_with_a_worker_that_fails_exits_1(tmp_path, clean_stack):
    workers = tmp_path / "workers.json"
    workers.write_text(json.dumps([{"edition": "materials", "path": "/bin/false"}]), encoding="utf-8")
    done = run("up", "--plan", "06", "--workers", str(workers), "--ready-timeout-s", "30")
    assert done.returncode == 1
    assert "not ready after 30 s" in done.stderr


@pytest.mark.heavy
def test_commands_on_a_running_stack(tmp_path, clean_stack):
    assert run("up", "--plan", "06").returncode == 0
    assert run("sql", "select 1, 2", "--plan", "06").stdout == "1|2\n"
    assert run("sql", "select 1/0", "--plan", "06").returncode != 0
    assert run("cp", "0" * 64, str(tmp_path / "x"), "--plan", "06").returncode == 1
    made = tmp_path / "made"
    done = run("exec", "--get", f"nothing={made}", "--plan", "06", "--", "sh", "-c", "exit 3")
    assert done.returncode == 3
    assert not made.exists()


@pytest.mark.heavy
def test_down_reset_removes_volumes_and_state():
    assert run("up", "--plan", "06").returncode == 0
    assert run("down", "--plan", "06", "--reset").returncode == 0
    done = subprocess.run(["docker", "volume", "ls", "-q", "--filter", "label=com.docker.compose.project=bstudio-06"],
                          capture_output=True, encoding="utf-8", check=True)
    assert done.stdout == ""
    assert not (ROOT / ".dev" / "plan-06").exists()
