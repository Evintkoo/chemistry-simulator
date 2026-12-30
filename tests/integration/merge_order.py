"""Proves that plan branches are independent: they merge in either order into the same tree,
and each touches only its own paths.

    merge_order.py --base REF --branches plan/02,plan/03,plan/04,plan/05 [--root DIR]
"""
from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
import check_ownership  # noqa: E402

IDENTITY = ("-c", "user.name=merge-order", "-c", "user.email=merge-order@localhost", "-c", "commit.gpgsign=false")


def verdict(tree_a: str | None, tree_b: str | None, conflicts: list[str], owners: list[str]) -> int:
    """0 only with no conflict, no ownership violation and two equal trees."""
    return 0 if not conflicts and not owners and tree_a is not None and tree_a == tree_b else 1


def git(cwd: Path, *args: str) -> str:
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, encoding="utf-8").stdout.strip()


def violations(root: Path, base: str, branch: str) -> list[str]:
    """Paths the branch changed that its plan does not own, by this repository's ownership table."""
    plan = re.fullmatch(r"plan/(\d\d)", branch)[1]
    merge_base = git(root, "merge-base", base, branch)

    def base_holds(path: str) -> bool:
        return subprocess.run(["git", "cat-file", "-e", f"{merge_base}:{path}"], cwd=root,
                              capture_output=True).returncode == 0

    changed = git(root, "diff", "--no-renames", "--name-only", "-z", merge_base, branch)
    return [f"{branch} may not touch {path}" for path in changed.split("\0")
            if path and not check_ownership.may_touch(plan, path, ROOT, base_holds)]


def merge_all(worktree: Path, branches: list[str]) -> tuple[str | None, list[str]]:
    """(tree id, []) or (None, the conflicts of the first branch that does not merge)."""
    for branch in branches:
        done = subprocess.run(["git", *IDENTITY, "merge", "--no-ff", "--no-edit", branch], cwd=worktree,
                              capture_output=True, encoding="utf-8")
        if done.returncode != 0:
            files = git(worktree, "diff", "--name-only", "--diff-filter=U").splitlines()
            return None, [f"{branch}: {name}" for name in files] or [f"{branch}: {done.stderr.strip()}"]
    return git(worktree, "rev-parse", "HEAD^{tree}"), []


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="merge_order.py", description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--base", required=True)
    parser.add_argument("--branches", required=True)
    parser.add_argument("--root", type=Path, default=ROOT)
    args = parser.parse_args(argv)
    branches = args.branches.split(",")
    if not all(re.fullmatch(r"plan/\d\d", branch) for branch in branches):
        parser.error("every branch is named plan/NN")
    root = args.root.resolve()
    trees: dict[str, str | None] = {}
    conflicts: list[str] = []
    made: list[Path] = []
    try:
        owners = [line for branch in branches for line in violations(root, args.base, branch)]
        for name, order in (("a", branches), ("b", branches[::-1])):
            worktree = root / ".claude" / "worktrees" / f"plan-06-order-{name}"
            git(root, "worktree", "add", "--detach", str(worktree), args.base)
            made.append(worktree)
            trees[name], found = merge_all(worktree, order)
            conflicts += found
            print(f"order {name} ({' '.join(order)}): tree {trees[name]}")
    except subprocess.CalledProcessError as error:
        print(f"merge_order: {' '.join(error.cmd)}: {error.stderr.strip()}", file=sys.stderr)
        return 1
    finally:
        # Only the worktrees this run added; one that already existed made `add` fail.
        for worktree in made:
            git(root, "worktree", "remove", "--force", str(worktree))
    for line in [*(f"conflict in {c}" for c in conflicts), *owners]:
        print(f"merge_order: {line}", file=sys.stderr)
    return verdict(trees["a"], trees["b"], conflicts, owners)


if __name__ == "__main__":
    raise SystemExit(main())
