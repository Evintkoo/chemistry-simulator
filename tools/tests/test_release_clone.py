from pathlib import Path
import sys
import subprocess

import pytest

import build
import release_clone


def git(folder, *args):
    subprocess.run(["git", "-C", str(folder), "-c", "user.email=t@example.invalid",
                    "-c", "user.name=t", "-c", "commit.gpgsign=false", *args],
                   check=True, capture_output=True)


@pytest.fixture
def worktree(tmp_path):
    """A linked worktree, where `.git` is a file."""
    main = tmp_path / "main"
    main.mkdir()
    git(main, "init", "-q")
    (main / ".gitignore").write_text("ignored/\n")
    (main / "kept.txt").write_text("kept\n")
    (main / "gone.txt").write_text("gone\n")
    (main / "old name.txt").write_text("renamed\n")
    git(main, "add", "-A")
    git(main, "commit", "-q", "-m", "one")
    linked = tmp_path / "linked"
    git(main, "worktree", "add", "-q", "-b", "side", str(linked))
    (linked / "side.txt").write_text("side\n")
    git(linked, "add", "-A")
    git(linked, "commit", "-q", "-m", "two")
    return linked


def test_worktree_clone_has_git_directory(tmp_path, worktree):
    assert (worktree / ".git").is_file()
    dest = tmp_path / "clone"
    assert release_clone.main(["--dest", str(dest), "--worktree", str(worktree)]) == 0
    assert (dest / ".git").is_dir()
    assert (dest / "side.txt").read_text() == "side\n"
    assert not build.git_value(dest).endswith("-dirty")
    assert build.git_value(dest) == build.git_value(worktree)


def test_uncommitted_change_is_dirty(tmp_path, worktree):
    (worktree / "kept.txt").write_text("changed\n")
    (worktree / "gone.txt").unlink()
    git(worktree, "mv", "old name.txt", "new name.txt")
    (worktree / "added").mkdir()
    (worktree / "added" / "file.txt").write_text("new\n")
    (worktree / "ignored").mkdir()
    (worktree / "ignored" / "x").write_text("x")
    dest = tmp_path / "clone"
    assert release_clone.main(["--dest", str(dest), "--worktree", str(worktree)]) == 0
    assert (dest / "kept.txt").read_text() == "changed\n"
    assert (dest / "added" / "file.txt").read_text() == "new\n"
    assert (dest / "new name.txt").read_text() == "renamed\n"
    assert not (dest / "gone.txt").exists()
    assert not (dest / "old name.txt").exists()
    assert not (dest / "ignored").exists()
    assert build.git_value(dest).endswith("-dirty")


def test_refuses_a_destination_that_holds_files(tmp_path, worktree):
    dest = tmp_path / "full"
    dest.mkdir()
    (dest / "mine").write_text("mine")
    assert release_clone.main(["--dest", str(dest), "--worktree", str(worktree)]) == 1
    assert (dest / "mine").read_text() == "mine"


def test_the_script_answers_help():
    script = Path(__file__).resolve().parents[1] / "release_clone.py"
    done = subprocess.run([sys.executable, str(script), "--help"], capture_output=True, text=True, check=False)
    assert done.returncode == 0 and "usage:" in done.stdout


def test_a_source_that_is_not_a_repository_is_reported(tmp_path, capsys):
    assert release_clone.main(["--dest", str(tmp_path / "out"), "--worktree", str(tmp_path)]) == 1
    assert "release_clone:" in capsys.readouterr().err
