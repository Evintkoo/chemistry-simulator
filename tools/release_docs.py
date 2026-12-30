"""Checks the user documentation against the code it describes (plan 09 Task 10)."""
from __future__ import annotations

import argparse
import re
import shlex
import sys
from pathlib import Path

import yaml

REPO = Path(__file__).resolve().parents[1]
REQUIRED = (
    "README.md", "LICENSE",
    *(f"docs/user/{name}.md" for name in (
        "quickstart", "windows", "macos", "linux", "backup-upgrade", "troubleshooting", "models-and-units",
        "limitations", "export-replay", "errors", "privacy-retention", "known-issues")),
)
# The reasons of `preflight_failed` (plan 09 "Logging and debugging").
PREFLIGHT_REASONS = ("low_memory", "low_disk", "schema_newer", "backup_failed", "database")
COMPOSE_COMMANDS = ("up", "down", "run", "exec", "logs", "cp", "build", "ps", "create", "pull", "stop", "start",
                    "restart", "config", "version", "ls")
OPS_COMMANDS = ("backup", "list", "verify", "restore", "delete")
# `docker compose` flags that take a value.
VALUED_FLAGS = ("-p", "-f", "--profile", "--project-name", "--file", "--entrypoint", "--since", "-e", "-u", "-w")


def error_codes(root: Path) -> list[str]:
    """Request error codes of the API and worker error codes of the engines."""
    api = (root / "packages" / "contracts" / "src" / "api.ts").read_text(encoding="utf-8")
    union = re.search(r"export type ErrorCode\s*=(.*?);", api, re.DOTALL)
    blood = (root / "packages" / "blood-core" / "src" / "errors.blood").read_text(encoding="utf-8")
    worker = re.findall(r"=>\s*core\.protocol\.ErrorCode\.(\w+)", blood)
    if union is None or not worker:
        raise ValueError("cannot read the error codes from the sources")
    snake = [re.sub(r"(?<!^)(?=[A-Z])", "_", name).lower() for name in worker]
    return list(dict.fromkeys(re.findall(r'"(\w+)"', union[1]) + snake))


def limit_phrases(root: Path) -> list[str]:
    """The limits of the capabilities contract, written as the documentation must write them."""
    api = (root / "packages" / "contracts" / "src" / "api.ts").read_text(encoding="utf-8")
    found = {name: int(value) for name, value in re.findall(r"\b(max\w+): (\d+)", api)}
    return [f"{found['maxAtoms']:,}", f"{found['maxAo']} atomic orbitals",
            f"{found['maxUploadBytes'] // 1024 ** 2} MiB", f"{found['maxGrid']}^3", f"{found['maxMemoryMib']} MiB",
            f"{found['maxStudyPoints']} points", "threads = 1"]


def compose_commands(text: str) -> list[list[str]]:
    """The words after `docker compose` in code blocks and inline code."""
    code = re.findall(r"```[a-z]*\n(.*?)```", text, re.DOTALL)
    code += re.findall(r"`([^`\n]+)`", re.sub(r"```[a-z]*\n.*?```", "", text, flags=re.DOTALL))
    commands = []
    for line in "\n".join(code).splitlines():
        for match in re.finditer(r"docker compose\s+([^;&|#]*)", line):
            commands.append(shlex.split(match[1].replace("<", "").replace(">", ""), posix=True))
    return commands


def command_problem(words: list[str], services: set[str]) -> str | None:
    at = 0

    def skip_flags() -> None:
        nonlocal at
        while at < len(words) and words[at].startswith("-"):
            at += 2 if words[at] in VALUED_FLAGS else 1

    skip_flags()
    if at >= len(words):
        return None
    command = words[at]
    at += 1
    if command not in COMPOSE_COMMANDS:
        return f"unknown subcommand {command}"
    skip_flags()
    rest = words[at:]
    if command == "cp":
        named = [w.split(":", 1)[0] for w in rest if re.match(r"[a-z][a-z0-9_-]*:", w)]
    elif command in ("run", "exec"):
        named = rest[:1]
    elif command in ("logs", "up", "stop", "start", "restart", "build", "create"):
        named = [w for w in rest if not w.startswith("-")]
    else:
        named = []
    unknown = [name for name in named if name not in services]
    if unknown:
        return f"unknown service {unknown[0]}"
    if command == "run" and rest[:1] == ["ops"] and len(rest) > 1 and rest[1] not in OPS_COMMANDS:
        return f"unknown ops command {rest[1]}"
    return None


def link_problems(path: Path, text: str) -> list[str]:
    plain = re.sub(r"```.*?```", "", text, flags=re.DOTALL)
    problems = []
    for target in re.findall(r"\]\(([^)\s]+)\)", plain):
        if re.match(r"[a-z]+:", target) or target.startswith("#"):
            continue
        if not (path.parent / target.split("#", 1)[0]).exists():
            problems.append(f"dead link {target}")
    return problems


def check(root: Path) -> list[str]:
    errors = [f"{name}: missing" for name in REQUIRED if not (root / name).is_file()]

    def text_of(name: str) -> str:
        path = root / name
        return path.read_text(encoding="utf-8") if path.is_file() else ""

    for name, words in (("docs/user/errors.md", [f"`{c}`" for c in error_codes(root)]),
                        ("docs/user/limitations.md", limit_phrases(root)),
                        ("docs/user/troubleshooting.md", [f"\n## {r}\n" for r in PREFLIGHT_REASONS])):
        text = text_of(name)
        errors += [f"{name}: does not mention {word.strip()}" for word in words if word not in text]
    compose = root / "compose.yaml"
    services = set(yaml.safe_load(compose.read_text(encoding="utf-8"))["services"]) if compose.is_file() else set()
    if not services:
        errors.append("compose.yaml: missing")
    pages = [root / "README.md", *sorted((root / "docs" / "user").glob("*.md")),
             *sorted((root / "docs" / "release").glob("*.md"))]
    for path in filter(Path.is_file, pages):
        name = path.relative_to(root).as_posix()
        text = path.read_text(encoding="utf-8")
        errors += [f"{name}: {p}" for p in link_problems(path, text)]
        errors += [f"{name}: contains {word}" for word in re.findall(r"\b(TBD|TODO|[Ll]orem)\b", text)]
        if services:
            for words in compose_commands(text):
                problem = command_problem(words, services)
                if problem:
                    errors.append(f"{name}: docker compose {' '.join(words)}: {problem}")
    return errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=REPO)
    args = parser.parse_args(argv)
    errors = check(args.root)
    for error in errors:
        print(f"release_docs: {error}", file=sys.stderr)
    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
