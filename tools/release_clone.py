"""A full clone of a worktree with its uncommitted files, for image builds (a worktree has no .git dir)."""
from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def git(folder: Path, *args: str) -> str:
    return subprocess.run(["git", "-C", str(folder), *args], check=True, capture_output=True,
                          encoding="utf-8").stdout


def changed_paths(status: str) -> list[str]:
    """The paths of `git status --porcelain -z`, both names of a rename."""
    fields = iter(status.split("\0"))
    paths = []
    for field in fields:
        if not field:
            continue
        paths.append(field[3:])
        if "R" in field[:2] or "C" in field[:2]:
            paths.append(next(fields))
    return paths


def clone(worktree: Path, dest: Path) -> None:
    head = git(worktree, "rev-parse", "HEAD").strip()
    subprocess.run(["git", "clone", "--quiet", "--no-hardlinks", "--no-checkout",
                    str(worktree), str(dest)], check=True)
    git(dest, "checkout", "--quiet", "--detach", head)
    status = git(worktree, "status", "--porcelain", "-z", "--untracked-files=all")
    for name in changed_paths(status):
        source, target = worktree / name, dest / name
        if target.is_symlink() or target.is_file():
            target.unlink()
        if source.is_symlink() or source.is_file():
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, target, follow_symlinks=False)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="release_clone.py", description=__doc__)
    parser.add_argument("--dest", required=True, type=Path)
    parser.add_argument("--worktree", type=Path, default=ROOT)
    args = parser.parse_args(argv)
    if args.dest.exists() and any(args.dest.iterdir()):
        print(f"release_clone: {args.dest} is not empty", file=sys.stderr)
        return 1
    try:
        clone(args.worktree.resolve(), args.dest.resolve())
    except (subprocess.CalledProcessError, OSError) as error:
        print(f"release_clone: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
