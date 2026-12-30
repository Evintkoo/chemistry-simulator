"""merge_order.py as a real process on real temporary repositories."""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(HERE), str(HERE / "py")]
import merge_order  # noqa: E402
from gitrepo import Repo  # noqa: E402

SHARED = "packages/materials-engine/src/a.blood"
TEXT = "one\ntwo\nthree\n"


@pytest.fixture
def repo(tmp_path):
    repo = Repo(tmp_path / "repo")
    repo.commit({SHARED: TEXT, "README.md": "x\n"}, "base")
    return repo


def run(repo: Repo, *branches: str) -> subprocess.CompletedProcess:
    return subprocess.run([sys.executable, str(HERE / "merge_order.py"), "--base", "main",
                           "--branches", ",".join(branches), "--root", str(repo.root)],
                          capture_output=True, encoding="utf-8")


def trees(done: subprocess.CompletedProcess) -> list[str]:
    return [line.rsplit(" ", 1)[1] for line in done.stdout.splitlines() if line.startswith("order ")]


def no_worktrees_left(repo: Repo) -> bool:
    return len(repo.git("worktree", "list").splitlines()) == 1


def test_orders_give_one_tree_FR_5(repo):
    repo.branch("plan/02", {SHARED: TEXT + "four\n"})
    repo.branch("plan/03", {"packages/quantum-engine/src/b.blood": "b\n"})
    done = run(repo, "plan/02", "plan/03")
    assert done.returncode == 0, done.stderr
    found = trees(done)
    assert len(found) == 2 and found[0] == found[1] and len(found[0]) == 40
    assert no_worktrees_left(repo)


def test_conflict_exits_1_and_names_the_file_F7(repo):
    repo.branch("plan/02", {SHARED: "one\nTWO\nthree\n"})
    repo.branch("plan/03", {SHARED: "one\n2\nthree\n"})
    done = run(repo, "plan/02", "plan/03")
    assert done.returncode == 1
    assert f"conflict in plan/03: {SHARED}" in done.stderr
    assert f"conflict in plan/02: {SHARED}" in done.stderr
    assert no_worktrees_left(repo)


def test_ownership_violation_exits_1(repo):
    repo.branch("plan/02", {"apps/api/src/x.ts": "x\n"})
    repo.branch("plan/03", {"packages/quantum-engine/src/b.blood": "b\n"})
    done = run(repo, "plan/02", "plan/03")
    assert done.returncode == 1
    assert "plan/02 may not touch apps/api/src/x.ts" in done.stderr
    assert "plan/03 may not touch" not in done.stderr


def test_an_existing_worktree_is_left_alone(repo):
    repo.branch("plan/02", {SHARED: TEXT + "four\n"})
    kept = repo.root / ".claude" / "worktrees" / "plan-06-order-a"
    repo.git("worktree", "add", "-q", "--detach", str(kept), "main")
    (kept / "mine").write_text("unsaved", encoding="utf-8")
    assert run(repo, "plan/02").returncode == 1
    assert (kept / "mine").read_text(encoding="utf-8") == "unsaved"


def test_a_branch_of_another_form_is_refused(repo):
    assert run(repo, "feature").returncode == 2


@pytest.mark.parametrize(("tree_a", "tree_b", "conflicts", "owners", "code"), [
    ("t", "t", [], [], 0),
    ("t", "u", [], [], 1),
    ("t", "t", ["f"], [], 1),
    ("t", "t", [], ["o"], 1),
    (None, None, [], [], 1),
])
def test_verdict(tree_a, tree_b, conflicts, owners, code):
    assert merge_order.verdict(tree_a, tree_b, conflicts, owners) == code
