"""One broken copy of the documentation per rule."""
from __future__ import annotations

from pathlib import Path

import sys

import subprocess

import shutil

import pytest

import release_docs as docs

SERVICES = ("init", "postgres", "preflight", "app", "engine", "ops")


@pytest.fixture
def tree(tmp_path):
    """The real documentation and sources, with a LICENSE and a compose file of the planned services."""
    shutil.copytree(docs.REPO / "docs" / "user", tmp_path / "docs" / "user")
    shutil.copytree(docs.REPO / "docs" / "release", tmp_path / "docs" / "release")
    shutil.copy(docs.REPO / "README.md", tmp_path / "README.md")
    for name in ("packages/contracts/src/api.ts", "packages/blood-core/src/errors.blood"):
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(docs.REPO / name, tmp_path / name)
    (tmp_path / "LICENSE").write_text("test fixture\n")
    (tmp_path / "compose.yaml").write_text("services:\n" + "".join(f"  {s}: {{}}\n" for s in SERVICES))
    return tmp_path


def test_the_written_documentation_passes(tree):
    assert docs.check(tree) == []


def test_codes_and_limits_come_from_the_sources():
    codes = docs.error_codes(docs.REPO)
    assert len(codes) == 23
    assert {"queue_full", "config_digest_mismatch", "io_error"} <= set(codes)
    assert docs.limit_phrases(docs.REPO)[:4] == ["32,768", "64 atomic orbitals", "64 MiB", "128^3"]


def change(tree, name, old, new):
    path = tree / name
    text = path.read_text()
    assert old in text
    path.write_text(text.replace(old, new))


@pytest.mark.parametrize("name, old, new, message", [
    ("docs/user/errors.md", "`queue_full`", "`queue`", "queue_full"),
    ("docs/user/errors.md", "`singular_overlap`", "`x`", "singular_overlap"),
    ("docs/user/troubleshooting.md", "## schema_newer", "## schema", "schema_newer"),
    ("docs/user/limitations.md", "32,768", "32768", "32,768"),
    ("docs/user/quickstart.md", "docker compose logs app", "docker compose logs api", "unknown service api"),
    ("docs/user/backup-upgrade.md", "ops restore <name>", "ops rollback <name>", "unknown ops command rollback"),
    ("docs/user/quickstart.md", "docker compose down", "docker compose destroy", "unknown subcommand destroy"),
    ("docs/user/quickstart.md", "(macos.md)", "(mac.md)", "dead link mac.md"),
    ("docs/user/linux.md", "Rootless Docker is untested.", "TODO", "contains TODO"),
    ("README.md", "## Stop", "Lorem ipsum\n\n## Stop", "contains Lorem"),
])
def test_one_broken_copy_per_rule(tree, name, old, new, message):
    change(tree, name, old, new)
    errors = docs.check(tree)
    assert errors and all(message in e for e in errors), errors


def test_a_missing_file_fails(tree):
    (tree / "LICENSE").unlink()
    assert docs.check(tree) == ["LICENSE: missing"]


def test_the_script_answers_help():
    script = Path(__file__).resolve().parents[1] / "release_docs.py"
    done = subprocess.run([sys.executable, str(script), "--help"], capture_output=True, text=True, check=False)
    assert done.returncode == 0 and "usage:" in done.stdout


def test_unreadable_error_codes_are_an_error(tree):
    (tree / "packages/blood-core/src/errors.blood").write_text("")
    with pytest.raises(ValueError, match="error codes"):
        docs.error_codes(tree)


def test_flags_alone_are_a_command():
    assert docs.command_problem(["--help"], set(SERVICES)) is None


def test_without_compose_services_the_commands_are_not_judged(tree, capsys):
    (tree / "compose.yaml").write_text("services: {}\n")
    assert docs.check(tree) == ["compose.yaml: missing"]
    assert docs.main(["--root", str(tree)]) == 1
    assert "release_docs: compose.yaml: missing" in capsys.readouterr().err
