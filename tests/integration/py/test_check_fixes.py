"""check_fixes.py as a real process on real temporary repositories."""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(HERE / "py")]
from gitrepo import Repo  # noqa: E402

FIXES = "release/evidence/06/fixes.json"
FOREIGN = "apps/api/src/app.ts"


@pytest.fixture
def repo(tmp_path):
    repo = Repo(tmp_path / "repo")
    repo.commit({"README.md": "x\n"}, "base")
    repo.git("tag", "base")
    return repo


def entry(commit: str, paths: list[str]) -> dict:
    return {"commit": commit, "seam": "E02", "plan": "04", "paths": paths, "cause": "c", "unitTest": "t"}


def run(repo: Repo, entries: list | None = None) -> subprocess.CompletedProcess:
    if entries is not None:
        repo.commit({FIXES: json.dumps(entries)}, "fixes")
    return subprocess.run([sys.executable, str(HERE / "check_fixes.py"), "--base", "base",
                           "--fixes", FIXES, "--root", str(repo.root)], capture_output=True, encoding="utf-8")


def test_covered_commit_exits_0(repo):
    commit = repo.commit({FOREIGN: "a\n"})
    done = run(repo, [entry(commit[:10], [FOREIGN])])
    assert done.returncode == 0, done.stderr


def test_entry_for_other_commit_exits_1(repo):
    first = repo.commit({"apps/api/src/other.ts": "o\n"})
    second = repo.commit({FOREIGN: "a\n"})
    done = run(repo, [entry(first, ["apps/api/src/other.ts", FOREIGN])])
    assert done.returncode == 1
    assert f"{second[:12]} touches {FOREIGN}" in done.stderr


def test_unlisted_path_exits_1(repo):
    commit = repo.commit({FOREIGN: "a\n", "apps/scheduler/src/main.ts": "m\n"})
    done = run(repo, [entry(commit, [FOREIGN])])
    assert done.returncode == 1
    assert "apps/scheduler/src/main.ts" in done.stderr
    assert FOREIGN not in done.stderr


def test_no_entry_exits_1_F8(repo):
    repo.commit({FOREIGN: "a\n"})
    done = run(repo)
    assert done.returncode == 1
    assert FOREIGN in done.stderr


def test_commit_inside_plan_06_needs_none(repo):
    repo.commit({"tests/integration/x.py": "x\n", "specs/requirements/06.yaml": "a: 1\n"})
    done = run(repo)
    assert done.returncode == 0, done.stderr


def test_incomplete_entry_exits_1(repo):
    commit = repo.commit({FOREIGN: "a\n"})
    done = run(repo, [{**entry(commit, [FOREIGN]), "unitTest": ""}])
    assert done.returncode == 1
    assert "lacks unitTest" in done.stderr
