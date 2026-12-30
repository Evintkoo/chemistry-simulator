"""The per-plan Postgres for tests: compose project bstudio-NN, state in .dev/plan-NN."""
from __future__ import annotations

import argparse
import os
import secrets
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
COMPOSE_FILE = ROOT / "infrastructure" / "dev.compose.yaml"
PLANS = tuple(f"{n:02d}" for n in range(1, 10))
DOCKER_TIMEOUT_S = 20


class Stack:
    def __init__(self, root: Path, plan: str, name: str | None, pg_port: int | None) -> None:
        self.plan = plan
        self.project = name or f"bstudio-{plan}"
        self.pg_port = pg_port or 55400 + int(plan)
        self.state = root / ".dev" / (name or f"plan-{plan}")
        self.env_file = self.state / "env"
        self.volume = f"{self.project}_pgdata"

    def new_env(self) -> dict[str, str]:
        password = secrets.token_hex(16)
        return {
            "DATABASE_URL": f"postgres://bstudio:{password}@127.0.0.1:{self.pg_port}/bstudio",
            "PGHOST": "127.0.0.1",
            "PGPORT": str(self.pg_port),
            "PGUSER": "bstudio",
            "PGPASSWORD": password,
            "PGDATABASE": "bstudio",
            "BSTUDIO_PORT": str(8080 + int(self.plan)),
            "BSTUDIO_DATA_DIR": str(self.state.resolve() / "data"),
            "LOG_LEVEL": "debug",
        }

    def read_env(self) -> dict[str, str]:
        lines = self.env_file.read_text(encoding="utf-8").splitlines()
        return dict(line.split("=", 1) for line in lines if line)

    def write_env(self) -> None:
        """Create the env file once, readable by its owner only."""
        self.state.mkdir(parents=True, exist_ok=True)
        text = "".join(f"{key}={value}\n" for key, value in self.new_env().items())
        fd = os.open(self.env_file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as out:
            out.write(text)

    def volume_exists(self) -> bool | None:
        """None when Docker cannot say."""
        try:
            done = subprocess.run(["docker", "volume", "inspect", self.volume],
                                  capture_output=True, encoding="utf-8", timeout=DOCKER_TIMEOUT_S)
        except (OSError, subprocess.TimeoutExpired):
            return None
        if done.returncode == 0:
            return True
        return False if "no such volume" in done.stderr.lower() else None

    def compose(self, *args: str, env: dict[str, str]) -> int:
        command = ["docker", "compose", "-p", self.project, "-f", str(COMPOSE_FILE), *args]
        return subprocess.run(command, env={**os.environ, **env}).returncode


def fail(message: str) -> int:
    print(f"devstack: {message}", file=sys.stderr)
    return 1


def ensure_env(stack: Stack, *, need_docker: bool) -> int:
    if stack.env_file.is_file():
        return 0
    exists = stack.volume_exists()
    if exists:
        return fail(f"volume {stack.volume} exists but {stack.env_file} does not, so its password "
                    f"is unknown; run `python3 tools/devstack.py --plan {stack.plan} reset`")
    if exists is None and need_docker:
        return fail("Docker does not answer")
    stack.write_env()
    return 0


def up(stack: Stack) -> int:
    code = ensure_env(stack, need_docker=True)
    if code:
        return code
    return stack.compose("up", "-d", "--wait", env=stack.read_env())


def down(stack: Stack) -> int:
    env = stack.read_env() if stack.env_file.is_file() else stack.new_env()
    return stack.compose("down", env=env)


def reset(stack: Stack) -> int:
    # The values only fill in the compose file; removal does not log in.
    code = stack.compose("down", "--volumes", env=stack.new_env())
    if code:
        return code
    if stack.state.exists():
        shutil.rmtree(stack.state)
    return 0


def show_env(stack: Stack) -> int:
    code = ensure_env(stack, need_docker=False)
    if code == 0:
        sys.stdout.write(stack.env_file.read_text(encoding="utf-8"))
    return code


ACTIONS = {"up": up, "down": down, "reset": reset, "env": show_env}


def main(argv: list[str] | None = None, *, root: Path = ROOT) -> int:
    parser = argparse.ArgumentParser(prog="devstack.py", description=__doc__)
    parser.add_argument("--plan", required=True, choices=PLANS)
    parser.add_argument("--name", help="replaces the compose project and state directory")
    parser.add_argument("--pg-port", type=int, help="replaces the Postgres port")
    parser.add_argument("command", choices=ACTIONS)
    args = parser.parse_args(argv)
    if (args.name is None) != (args.pg_port is None):
        parser.error("--name and --pg-port are given together")
    return ACTIONS[args.command](Stack(root, args.plan, args.name, args.pg_port))


if __name__ == "__main__":
    raise SystemExit(main())
