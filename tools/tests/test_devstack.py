"""devstack.py: the env file without containers, and (heavy) a real Postgres."""
from __future__ import annotations

import json
import os
import random
import re
import shutil
import socket
import stat
from pathlib import Path

import pytest

import devstack

REPO = Path(__file__).resolve().parents[2]


def unique_name() -> str:
    return f"bstudio-test-{os.getpid()}-{random.randrange(10**9)}"


def values(text: str) -> dict:
    return dict(line.split("=", 1) for line in text.splitlines())


def env_of(root: Path, capsys, *argv: str) -> dict:
    assert devstack.main([*argv, "env"], root=root) == 0
    return values(capsys.readouterr().out)


def test_env_is_stable_and_private(tmp_path, capsys):
    name = ["--name", unique_name(), "--pg-port", "55999"]
    first = env_of(tmp_path, capsys, "--plan", "04", *name)
    assert env_of(tmp_path, capsys, "--plan", "04", *name) == first
    env_file = tmp_path / ".dev" / name[1] / "env"
    assert stat.S_IMODE(env_file.stat().st_mode) == 0o600
    password = first["PGPASSWORD"]
    assert re.fullmatch(r"[0-9a-f]{32}", password)
    assert first == {
        "DATABASE_URL": f"postgres://bstudio:{password}@127.0.0.1:55999/bstudio",
        "PGHOST": "127.0.0.1", "PGPORT": "55999", "PGUSER": "bstudio", "PGPASSWORD": password,
        "PGDATABASE": "bstudio", "BSTUDIO_PORT": "8084",
        "BSTUDIO_DATA_DIR": str(tmp_path.resolve() / ".dev" / name[1] / "data"),
        "LOG_LEVEL": "debug",
    }


@pytest.mark.parametrize("plan, pg_port, port", [("04", 55404, 8084), ("09", 55409, 8089)])
def test_ports_by_plan(tmp_path, plan, pg_port, port):
    stack = devstack.Stack(tmp_path, plan, None, None)
    env = stack.new_env()
    assert (env["PGPORT"], env["BSTUDIO_PORT"]) == (str(pg_port), str(port))
    assert stack.project == f"bstudio-{plan}"
    assert stack.env_file == tmp_path / ".dev" / f"plan-{plan}" / "env"


@pytest.mark.parametrize("plan", ["00", "10", "4"])
def test_bad_plan_exits_2(tmp_path, plan):
    with pytest.raises(SystemExit) as stop:
        devstack.main(["--plan", plan, "env"], root=tmp_path)
    assert stop.value.code == 2


@pytest.mark.parametrize("extra", [["--name", "x"], ["--pg-port", "55999"]],
                         ids=["name_without_port", "port_without_name"])
def test_name_without_port_exits_2(tmp_path, extra):
    with pytest.raises(SystemExit) as stop:
        devstack.main(["--plan", "04", *extra, "env"], root=tmp_path)
    assert stop.value.code == 2


def test_compose_file_uses_the_pinned_postgres():
    pins = json.loads((REPO / "architecture" / "versions.json").read_text(encoding="utf-8"))
    text = devstack.COMPOSE_FILE.read_text(encoding="utf-8")
    assert f"image: {pins['images']['postgres']}\n" in text


class Live:
    """A stack of this test's own: unique project, free port, removed at the end."""

    def __init__(self, root: Path) -> None:
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        self.root = root
        self.name = unique_name()
        self.port = port
        self.env_file = root / ".dev" / self.name / "env"

    def run(self, command: str) -> int:
        return devstack.main(["--plan", "04", "--name", self.name, "--pg-port", str(self.port),
                              command], root=self.root)

    def query(self, sql: str):
        import psycopg

        url = values(self.env_file.read_text(encoding="utf-8"))["DATABASE_URL"]
        with psycopg.connect(url, autocommit=True) as connection:
            cursor = connection.execute(sql)
            return cursor.fetchall() if cursor.description else None


@pytest.fixture
def live(tmp_path):
    stack = Live(tmp_path)
    try:
        yield stack
    finally:
        assert stack.run("reset") == 0


@pytest.mark.heavy
def test_up_query_down(live):
    assert live.run("up") == 0
    assert live.query("select current_setting('server_version_num')::int / 10000") == [(18,)]
    assert live.run("down") == 0


@pytest.mark.heavy
def test_lost_env_file_is_refused(live, capsys):
    assert live.run("up") == 0
    assert live.run("down") == 0
    live.env_file.unlink()
    assert live.run("up") == 1
    assert "reset" in capsys.readouterr().err
    assert not live.env_file.exists()


@pytest.mark.heavy
def test_down_keeps_rows_reset_drops_them(live):
    assert live.run("up") == 0
    live.query("create table kept (n int)")
    live.query("insert into kept values (7)")
    assert live.run("down") == 0
    assert live.run("up") == 0
    assert live.query("select n from kept") == [(7,)]
    assert live.run("reset") == 0
    assert not live.env_file.exists()
    assert live.run("up") == 0
    assert live.query("select to_regclass('kept') is null") == [(True,)]


@pytest.mark.heavy
def test_reset_clears_a_volume_from_another_worktree(live):
    assert live.run("up") == 0
    live.env_file.unlink()
    assert live.run("reset") == 0
    assert live.run("up") == 0
    assert live.query("select 1") == [(1,)]


@pytest.fixture
def no_docker(monkeypatch, tmp_path):
    """The real docker program, told to use a socket where nothing listens."""
    monkeypatch.setenv("DOCKER_HOST", f"unix://{tmp_path}/nothing.sock")
    monkeypatch.delenv("DOCKER_CONTEXT", raising=False)


def test_up_without_docker_says_so_and_writes_nothing(tmp_path, no_docker, capsys):
    name = ["--name", unique_name(), "--pg-port", "55999"]
    assert devstack.main(["--plan", "04", *name, "up"], root=tmp_path) == 1
    assert "Docker does not answer" in capsys.readouterr().err
    assert not (tmp_path / ".dev").exists()


def test_without_docker_the_env_is_shown_and_removal_fails(tmp_path, no_docker, capfd):
    name = unique_name()
    args = ["--plan", "04", "--name", name, "--pg-port", "55999"]
    assert devstack.main([*args, "env"], root=tmp_path) == 0
    for command in ("up", "down", "reset"):
        assert devstack.main([*args, command], root=tmp_path) != 0, command
    assert (tmp_path / ".dev" / name / "env").is_file()  # a failed reset keeps the password
    shutil.rmtree(tmp_path / ".dev")
    assert devstack.main([*args, "down"], root=tmp_path) != 0
    assert not (tmp_path / ".dev").exists()


def test_without_a_docker_program_nothing_is_said_about_the_volume(tmp_path, monkeypatch):
    monkeypatch.setenv("PATH", str(tmp_path))
    assert devstack.Stack(tmp_path, "04", None, None).volume_exists() is None


def test_a_volume_whose_password_is_not_here_is_not_overwritten(tmp_path, capsys, monkeypatch):
    docker = tmp_path / "bin" / "docker"
    docker.parent.mkdir()
    # A docker that knows every volume, and one that cannot say.
    docker.write_text("#!/bin/sh\nexit 0\n")
    docker.chmod(0o755)
    monkeypatch.setenv("PATH", f"{docker.parent}:{os.environ['PATH']}")
    assert devstack.main(["--plan", "04", "env"], root=tmp_path) == 1
    assert "its password is unknown" in capsys.readouterr().err
    assert not (tmp_path / ".dev").exists()


def test_a_reset_that_docker_refuses_keeps_the_password(tmp_path, capsys, monkeypatch):
    stack = devstack.Stack(tmp_path, "04", None, None)
    stack.write_env()
    docker = tmp_path / "bin" / "docker"
    docker.parent.mkdir()
    docker.write_text("#!/bin/sh\nexit 3\n")
    docker.chmod(0o755)
    monkeypatch.setenv("PATH", f"{docker.parent}:{os.environ['PATH']}")
    assert devstack.main(["--plan", "04", "reset"], root=tmp_path) == 3
    assert stack.env_file.is_file()
