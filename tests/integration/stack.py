"""The whole app in containers for plans 06 to 09: Postgres, app and engine from the mounted repo.

    stack.py up [--workers FILE] [--ready-timeout-s N] | down [--reset] | seed | logs | env
    stack.py stop|start|pause|unpause SERVICE | kill SERVICE|worker | app-version VERSION
    stack.py cp SHA256 DEST | corrupt SHA256 | sql QUERY | references FILE|none
    stack.py exec [--put NAME=PATH]... [--get NAME=PATH]... -- ARGV...
Every command takes --plan 06|07|08|09: compose project bstudio-NN, app on port 8080+NN.
"""
from __future__ import annotations

import argparse
import io
import json
import os
import platform
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
import devstack  # noqa: E402

PLANS = ("06", "07", "08", "09")
HERE = ROOT / "tests" / "integration"
OVERLAY = HERE / "stack.compose.yaml"
SERVICES = ("postgres", "app", "engine")
ARCHES = {"arm64": "arm64", "aarch64": "arm64", "x86_64": "amd64", "amd64": "amd64", "AMD64": "amd64"}
SHA256 = re.compile(r"[0-9a-f]{64}")
READY_TIMEOUT_S = 600.0
EXIT_USAGE = 2
# Kills the newest process started from /opt/workers. Command lines are readable without ptrace rights.
KILL_WORKER = ('found=1; for p in /proc/[0-9]*; do case "$(tr "\\0" " " < $p/cmdline 2>/dev/null)" in '
               '"/opt/workers/"*) kill -9 "${p#/proc/}" && found=0;; esac; done; exit $found')
FLIP_LAST_BYTE = ("const f=Deno.openSync(Deno.args[0],{read:true,write:true});const n=f.statSync().size;"
                  "const b=new Uint8Array(1);f.seekSync(n-1,Deno.SeekMode.Start);f.readSync(b);b[0]^=1;"
                  "f.seekSync(n-1,Deno.SeekMode.Start);f.writeSync(b);f.close();")


class Failure(Exception):
    def __init__(self, message: str, code: int = 1) -> None:
        super().__init__(message)
        self.code = code


def arch_of(machine: str) -> str:
    if machine not in ARCHES:
        raise Failure(f"unsupported machine {machine!r}", EXIT_USAGE)
    return ARCHES[machine]


def object_path(sha256: str) -> str:
    if not SHA256.fullmatch(sha256):
        raise Failure(f"not a sha256: {sha256}", EXIT_USAGE)
    return f"/data/objects/{sha256[:2]}/{sha256}"


def shipped() -> bool:
    """With BSTUDIO_BASE_URL set the stack belongs to somebody else (plan 09's images)."""
    return "BSTUDIO_BASE_URL" in os.environ


class Stack:
    def __init__(self, plan: str) -> None:
        self.plan = plan
        self.dev = devstack.Stack(ROOT, plan, None, None)
        self.state = self.dev.state
        self.port = 8080 + int(plan)
        self.project = (shipped() and os.environ.get("BSTUDIO_COMPOSE_PROJECT")) or self.dev.project

    def variables(self) -> dict[str, str]:
        """What the compose files interpolate."""
        env = self.dev.read_env() if self.dev.env_file.is_file() else self.dev.new_env()
        version = self.state / "app_version"
        return {
            **os.environ,
            **env,
            "BSTUDIO_DENO_IMAGE": json.loads((ROOT / "architecture" / "versions.json").read_text("utf-8"))["images"]["deno"],
            "BSTUDIO_ROOT": str(ROOT),
            "BSTUDIO_STATE": str(self.state),
            "BSTUDIO_ARCH": arch_of(platform.machine()),
            "BSTUDIO_ENGINE_MEM": os.environ.get("BSTUDIO_ENGINE_MEM", "4g"),
            "APP_VERSION": version.read_text(encoding="utf-8") if version.is_file() else "dev",
        }

    def command(self, *args: str) -> list[str]:
        files = [] if shipped() else ["-f", str(devstack.COMPOSE_FILE), "-f", str(OVERLAY)]
        return ["docker", "compose", "-p", self.project, *files, *args]

    def compose(self, *args: str, **options) -> subprocess.CompletedProcess:
        # `compose exec -T` reads stdin: only the command of `exec` may consume ours.
        if "input" not in options:
            options.setdefault("stdin", subprocess.DEVNULL)
        return subprocess.run(self.command(*args), cwd=ROOT, env=self.variables(), **options)

    def checked(self, *args: str, **options) -> subprocess.CompletedProcess:
        done = self.compose(*args, **options)
        if done.returncode != 0:
            raise Failure(f"docker compose {' '.join(args)} exited {done.returncode}", done.returncode)
        return done

    def ready(self) -> bool:
        """Ready, and the scheduler holds its lock."""
        url = f"http://127.0.0.1:{self.port}/health/ready"
        request = urllib.request.Request(url, headers={"Host": f"localhost:{self.port}"})
        try:
            with urllib.request.urlopen(request, timeout=5) as reply:
                body = json.load(reply)
        except (urllib.error.URLError, OSError, ValueError):
            return False
        return body["status"] == "ok" and body["checks"].get("engine") is True

    def wait_ready(self, timeout_s: float) -> bool:
        deadline = time.monotonic() + timeout_s
        while True:
            # engines.json is written before the scheduler takes work, after it holds the lock.
            if self.ready() and self.compose("exec", "-T", "app", "test", "-f", "/data/engines.json",
                                             capture_output=True).returncode == 0:
                return True
            if time.monotonic() >= deadline:
                return False
            time.sleep(1)


def run(command: list[str], **options) -> None:
    done = subprocess.run(command, cwd=ROOT, **options)
    if done.returncode != 0:
        raise Failure(f"{' '.join(command)} exited {done.returncode}")


def docker_answers() -> None:
    try:
        done = subprocess.run(["docker", "info"], capture_output=True, timeout=devstack.DOCKER_TIMEOUT_S)
    except (OSError, subprocess.TimeoutExpired) as error:
        raise Failure(f"Docker does not answer: {error}") from error
    if done.returncode != 0:
        raise Failure("Docker does not answer")


def up(stack: Stack, args: argparse.Namespace) -> int:
    if shipped():
        raise Failure("BSTUDIO_BASE_URL is set: this stack is not started from here", EXIT_USAGE)
    arch = arch_of(platform.machine())
    docker_answers()
    if not (ROOT / "node_modules").is_dir():
        raise Failure("node_modules is missing; run `pnpm install --frozen-lockfile`")
    if devstack.ensure_env(stack.dev, need_docker=True):
        return 1
    # Always rebuilt: a stale binary or web build would prove nothing.
    run([sys.executable, "tools/build.py", "bmat", "bqchem", "--target", f"linux-{arch}"], stdout=sys.stderr)
    run(["pnpm", "--filter", "@bstudio/web", "build"], stdout=sys.stderr, env={**os.environ, "APP_VERSION": "dev"})
    (stack.state / "refs").mkdir(parents=True, exist_ok=True)
    (stack.state / "app_version").unlink(missing_ok=True)
    shutil.copyfile(args.workers or HERE / "workers.json", stack.state / "workers.json")
    stack.checked("build", "init", stdout=sys.stderr)
    stack.checked("up", "-d", "--force-recreate", stdout=sys.stderr)
    if not stack.wait_ready(args.ready_timeout_s):
        stack.compose("logs", "--tail", "50", "app", "engine", stdout=sys.stderr)
        raise Failure(f"not ready after {args.ready_timeout_s:g} s")
    return 0


def down(stack: Stack, args: argparse.Namespace) -> int:
    stack.checked("down", "--remove-orphans", *(["--volumes"] if args.reset else []), stdout=sys.stderr)
    return devstack.reset(stack.dev) if args.reset else 0


def seed(stack: Stack, _args: argparse.Namespace) -> int:
    """Bundles helpers/examples.ts, which Node cannot load by itself, and runs it."""
    stack.state.mkdir(parents=True, exist_ok=True)
    bundle = stack.state / "seed.mjs"
    entry = ('import {seedExamples} from "./tests/integration/helpers/examples.ts";'
             'console.log(JSON.stringify(await seedExamples(), null, 2));')
    banner = 'import{createRequire}from"node:module";const require=createRequire(import.meta.url);'
    run(["pnpm", "exec", "esbuild", "--bundle", "--platform=node", "--format=esm", "--tsconfig=tsconfig.json",
         "--log-level=warning", "--sourcefile=seed.ts", "--loader=ts", f"--banner:js={banner}",
         f"--outfile={bundle}"], input=entry, encoding="utf-8")
    run(["node", str(bundle)], env={**os.environ, "BSTUDIO_PLAN": stack.plan, "BSTUDIO_ROOT": str(ROOT)})
    return 0


def logs(stack: Stack, _args: argparse.Namespace) -> int:
    return stack.compose("logs", "--no-color", "--no-log-prefix", "app", "engine").returncode


def service(stack: Stack, args: argparse.Namespace) -> int:
    return stack.compose(args.command, args.service, stdout=sys.stderr).returncode


def kill(stack: Stack, args: argparse.Namespace) -> int:
    if args.target == "worker":
        return stack.compose("exec", "-T", "engine", "sh", "-c", KILL_WORKER).returncode
    return stack.compose("kill", args.target, stdout=sys.stderr).returncode


def recreate_app(stack: Stack) -> bool:
    stack.checked("up", "-d", "--force-recreate", "--no-deps", "app", stdout=sys.stderr)
    return stack.wait_ready(60)


def app_version(stack: Stack, args: argparse.Namespace) -> int:
    stack.state.mkdir(parents=True, exist_ok=True)
    (stack.state / "app_version").write_text(args.version, encoding="utf-8")
    if not recreate_app(stack):
        raise Failure("app did not become ready")
    return 0


def references(stack: Stack, args: argparse.Namespace) -> int:
    if shipped():
        raise Failure("references are baked into a shipped image", EXIT_USAGE)
    target = stack.state / "refs" / "references.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    before = target.read_bytes() if target.is_file() else None

    def put(content: bytes | None) -> None:
        if content is None:
            target.unlink(missing_ok=True)
        else:
            target.write_bytes(content)

    put(None if args.file == "none" else Path(args.file).read_bytes())
    if recreate_app(stack):
        return 0
    put(before)
    recreate_app(stack)
    raise Failure("app refused the references file; the previous one is back")


def copy_out(stack: Stack, args: argparse.Namespace) -> int:
    return stack.compose("cp", f"app:{object_path(args.sha256)}", args.dest, stdout=sys.stderr).returncode


def corrupt(stack: Stack, args: argparse.Namespace) -> int:
    path = object_path(args.sha256)
    return stack.compose("exec", "-T", "engine", "deno", "eval", FLIP_LAST_BYTE, "--", path).returncode


def sql(stack: Stack, args: argparse.Namespace) -> int:
    return stack.compose("exec", "-T", "postgres", "psql", "-U", "bstudio", "-d", "bstudio",
                         "-v", "ON_ERROR_STOP=1", "-tA", "-c", args.query).returncode


def show_env(stack: Stack, _args: argparse.Namespace) -> int:
    code = devstack.show_env(stack.dev)
    if code == 0:
        print(f"BSTUDIO_BASE_URL={os.environ.get('BSTUDIO_BASE_URL', f'http://localhost:{stack.port}')}")
        print(f"BSTUDIO_COMPOSE_PROJECT={stack.project}")
        print(f"BSTUDIO_ARCH={arch_of(platform.machine())}")
    return code


def pairs(values: list[str]) -> list[tuple[str, Path]]:
    found = []
    for value in values:
        name, _, path = value.partition("=")
        parts = Path(name).parts
        if not name or not path or name.startswith("/") or ".." in parts:
            raise Failure(f"expected NAME=PATH with a relative NAME, got {value!r}", EXIT_USAGE)
        found.append((name, Path(path)))
    return found


def execute(stack: Stack, args: argparse.Namespace) -> int:
    """Runs a command in engine, as root and without the worker limits, in a throwaway directory."""
    puts, gets = pairs(args.put), pairs(args.get)
    argv = list(args.argv)
    if not argv:
        raise Failure("exec needs a command after --", EXIT_USAGE)
    if argv[0] in ("bmat", "bqchem"):
        argv[0] = f"/opt/workers/{argv[0]}"
    in_engine = ("exec", "-T", "engine")
    made = stack.checked(*in_engine, "mktemp", "-d", "/work/hand.XXXXXX", capture_output=True)
    directory = made.stdout.decode().strip()
    try:
        if puts:
            buffer = io.BytesIO()
            with tarfile.open(fileobj=buffer, mode="w") as tar:
                for name, path in puts:
                    tar.add(path, arcname=name)
            # As root tar would hand the files to the host user, which it then may not chmod (no FOWNER).
            stack.checked(*in_engine, "tar", "-xf", "-", "--no-same-owner", "-C", directory, input=buffer.getvalue())
        parents = [f"{directory}/{Path(name).parent}" for name, _ in gets]
        if parents:
            stack.checked(*in_engine, "mkdir", "-p", *parents)
        code = stack.compose("exec", "-T", "-w", directory, "engine", *argv, stdin=None).returncode
        for name, path in gets:
            fetch(stack, directory, name, path)
        return code
    finally:
        stack.compose(*in_engine, "rm", "-rf", directory)


def fetch(stack: Stack, directory: str, name: str, path: Path) -> None:
    """Copies directory/name to `path`; a name the command did not create is skipped."""
    if stack.compose("exec", "-T", "engine", "test", "-e", f"{directory}/{name}").returncode != 0:
        return
    done = stack.checked("exec", "-T", "engine", "tar", "-cf", "-", "-C", directory, name, capture_output=True)
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=path.parent) as scratch:
        with tarfile.open(fileobj=io.BytesIO(done.stdout)) as tar:
            tar.extractall(scratch, filter="data")
        os.replace(Path(scratch) / name, path)


def parse(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(prog="stack.py", description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)

    def add(name: str, handler) -> argparse.ArgumentParser:
        command = commands.add_parser(name)
        command.add_argument("--plan", required=True, choices=PLANS)
        command.set_defaults(handler=handler)
        return command

    start_up = add("up", up)
    start_up.add_argument("--workers", type=Path)
    start_up.add_argument("--ready-timeout-s", type=float, default=READY_TIMEOUT_S)
    add("down", down).add_argument("--reset", action="store_true")
    add("seed", seed)
    add("logs", logs)
    add("env", show_env)
    for name in ("stop", "start", "pause", "unpause"):
        add(name, service).add_argument("service", choices=SERVICES)
    add("kill", kill).add_argument("target", choices=(*SERVICES, "worker"))
    add("app-version", app_version).add_argument("version")
    copy = add("cp", copy_out)
    copy.add_argument("sha256")
    copy.add_argument("dest")
    add("corrupt", corrupt).add_argument("sha256")
    add("sql", sql).add_argument("query")
    add("references", references).add_argument("file")
    hand = add("exec", execute)
    hand.add_argument("--put", action="append", default=[])
    hand.add_argument("--get", action="append", default=[])

    # What follows `--` is the command for exec, untouched.
    cut = argv.index("--") if "--" in argv else len(argv)
    args = parser.parse_args(argv[:cut])
    args.argv = argv[cut + 1:]
    return args


def main(argv: list[str]) -> int:
    args = parse(argv)
    try:
        return args.handler(Stack(args.plan), args)
    except Failure as error:
        print(f"stack: {error}", file=sys.stderr)
        return error.code
    except OSError as error:
        print(f"stack: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
