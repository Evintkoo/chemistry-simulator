"""Build the Blood binaries into dist/bin/<target>/, stamping commit and target into each."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import platform
import shutil
import subprocess
import sys
from collections.abc import Mapping, Sequence
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
# name: (directory, entry, namespace of the generated build_info.blood)
APPS = {
    "bmat": ("apps/bmat-cli", "app.bmat.cli.main", "app.bmat.build"),
    "bqchem": ("apps/bqchem-cli", "app.bqchem.cli.main", "app.bqchem.build"),
    "blood-probe": ("apps/blood-probe", "probe.cli.main", "probe.build"),
}
TARGETS = ("macos-arm64", "linux-arm64", "linux-amd64")
DOCKERFILE = "infrastructure/blood-linux.Dockerfile"
# lzcnt/abm is left out: the emulated amd64 container on an M4 lacks it and the compiler runs there.
CPU_FLAGS = ("avx2", "bmi1", "bmi2", "fma", "f16c", "movbe")
EXIT_USAGE = 2
EXIT_OLD_CPU = 3


def host_target(system: str | None = None, machine: str | None = None) -> str:
    system = system or platform.system()
    machine = machine or platform.machine()
    os_name = {"Darwin": "macos", "Linux": "linux"}.get(system, system.lower())
    arch = {"aarch64": "arm64", "x86_64": "amd64", "AMD64": "amd64"}.get(machine, machine)
    return f"{os_name}-{arch}"


def build_env(env: Mapping[str, str]) -> dict:
    return dict(env, BLOOD_CPU="generic")


def missing_cpu_flags(cpuinfo_text: str) -> list[str]:
    """The required x86-64 flags absent from the first `flags` line; none if there is no such line."""
    for line in cpuinfo_text.splitlines():
        key, _, value = line.partition(":")
        if key.strip() == "flags":
            have = set(value.split())
            return [flag for flag in CPU_FLAGS if flag not in have]
    return []


def cpu_supported(cpuinfo_text: str) -> bool:
    return not missing_cpu_flags(cpuinfo_text)


def binary_path(target: str, name: str) -> str:
    return f"dist/bin/{target}/{name}"


def image_command(target: str) -> list[str]:
    """Builds the image that compiles and runs the Blood binaries of a Linux `target`."""
    return ["docker", "build", "--platform", target.replace("-", "/"),
            "-t", f"bstudio-blood-{target}", "-f", DOCKERFILE, "infrastructure"]


def plan_build(host: str, target: str, git: str, names: Sequence[str] = tuple(APPS),
               *, root: Path = ROOT, blood: str = "blood", container: bool = False,
               user: str | None = None) -> list[list[str]]:
    """The commands that build `names` for `target` on `host`, to be run in `root`.

    `container` builds in the image even for the host's own target. `user` ("uid:gid") is whom a
    Linux host's container writes as, so that it leaves no root-owned files in the tree.
    """
    if target == host and target in TARGETS and not container:
        return [[blood, "build", APPS[n][1], "-o", binary_path(target, n), "--release"]
                for n in names]
    if target not in ("linux-arm64", "linux-amd64"):
        print(f"build: cannot build {target} on {host}", file=sys.stderr)
        raise SystemExit(EXIT_USAGE)
    image = f"bstudio-blood-{target}"
    owner = ["--user", user, "-e", "HOME=/tmp"] if user else []
    return [
        image_command(target),
        ["docker", "run", "--rm", "--platform", target.replace("-", "/"), *owner,
         "-v", f"{root}:/repo", "-w", "/repo", image,
         "python3", "tools/build.py", *names, "--target", target, "--git", git],
    ]


def git_value(root: Path) -> str:
    def git(*args: str) -> str:
        return subprocess.run(["git", *args], cwd=root, check=True, capture_output=True,
                              encoding="utf-8").stdout.strip()

    commit = git("rev-parse", "HEAD")
    return f"{commit}-dirty" if git("status", "--porcelain") else commit


def write_build_info(root: Path, name: str, git: str, target: str) -> None:
    directory, _, namespace = APPS[name]
    (root / directory / "src" / "build_info.blood").write_text(
        f"namespace {namespace}\n\n"
        f"pub const GIT: str = {json.dumps(git)}\n"
        f"pub const TARGET: str = {json.dumps(target)}\n",
        encoding="utf-8")


def find_blood() -> str:
    return shutil.which("blood") or str(Path.home() / ".blood" / "bin" / "blood")


def main(argv: list[str] | None = None, *, root: Path = ROOT, machine: str | None = None,
         cpuinfo: Path = Path("/proc/cpuinfo")) -> int:
    parser = argparse.ArgumentParser(prog="build.py", description=__doc__)
    parser.add_argument("names", nargs="*", metavar="NAME",
                        help=f"{', '.join(APPS)} (default: all)")
    parser.add_argument("--target", choices=TARGETS)
    parser.add_argument("--info-only", action="store_true",
                        help="write the build_info.blood files and stop")
    parser.add_argument("--container", action="store_true",
                        help="build a Linux target in its image even on a host of that target")
    parser.add_argument("--git", help="use this value instead of asking git")
    args = parser.parse_args(argv)
    unknown = [n for n in args.names if n not in APPS]
    if unknown:
        parser.error(f"unknown name: {', '.join(unknown)}")

    machine = machine or platform.machine()
    host = host_target(machine=machine)
    target = args.target or host
    if target not in TARGETS:
        parser.error(f"unsupported host {host}; pass --target")
    names = tuple(args.names) or tuple(APPS)
    git = args.git if args.git is not None else git_value(root)

    if not args.info_only:
        native = target == host and not args.container
        user = f"{os.getuid()}:{os.getgid()}" if host.startswith("linux") else None
        commands = plan_build(host, target, git, names, root=root, blood=find_blood(),
                              container=args.container, user=user)
        # An arm64 build is the only one that does not run an x86-64 compiler on this processor.
        if target != "linux-arm64" and machine in ("x86_64", "AMD64") and cpuinfo.is_file():
            missing = missing_cpu_flags(cpuinfo.read_text(encoding="utf-8", errors="replace"))
            if missing:
                print(f"This processor lacks {', '.join(missing)}. The Blood compiler needs an "
                      "x86-64 processor with AVX2 (Intel from about 2013, AMD from about 2015).",
                      file=sys.stderr)
                return EXIT_OLD_CPU
    else:
        native = True

    # All of them, whatever is built: Blood loads the whole workspace, and a fresh clone has none.
    for name in APPS:
        write_build_info(root, name, git, target)
    if args.info_only:
        return 0

    for index, command in enumerate(commands):
        if native:
            (root / binary_path(target, names[index])).parent.mkdir(parents=True, exist_ok=True)
        done = subprocess.run(command, cwd=root, env=build_env(os.environ))
        if done.returncode != 0:
            print(f"build: {' '.join(command)} exited {done.returncode}", file=sys.stderr)
            return done.returncode
        if native:
            binary = (root / binary_path(target, names[index])).read_bytes()
            print(f"{names[index]} sha256:{hashlib.sha256(binary).hexdigest()}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
