"""Every commit of plan 06 that touches another plan's path must be listed in fixes.json.

    check_fixes.py --base REF --fixes release/evidence/06/fixes.json [--root DIR]
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools"))
import check_ownership  # noqa: E402

KEYS = ("commit", "seam", "plan", "paths", "cause", "unitTest")
MIN_SHA = 7


def git(cwd: Path, *args: str) -> str:
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, encoding="utf-8").stdout


def load(fixes: Path) -> list[dict]:
    """The entries; a missing file means none. Raises ValueError on an incomplete entry."""
    if not fixes.is_file():
        return []
    entries = json.loads(fixes.read_text(encoding="utf-8"))
    if not isinstance(entries, list):
        raise ValueError("fixes.json is not an array")
    for number, entry in enumerate(entries):
        missing = [key for key in KEYS if not isinstance(entry, dict) or not entry.get(key)]
        if missing:
            raise ValueError(f"entry {number} lacks {', '.join(missing)}")
        if len(entry["commit"]) < MIN_SHA:
            raise ValueError(f"entry {number}: commit needs at least {MIN_SHA} characters")
    return entries


def problems(commits: dict[str, list[str]], entries: list[dict]) -> list[str]:
    """`commits` maps a commit id to the paths it touches."""
    out = []
    for commit, paths in commits.items():
        foreign = [p for p in paths if "06" not in check_ownership.owner(p, ROOT)]
        listed = {p for e in entries if commit.startswith(e["commit"]) for p in e["paths"]}
        out += [f"{commit[:12]} touches {p} without an entry in fixes.json" for p in foreign if p not in listed]
    return out


def commits_since(root: Path, base: str) -> dict[str, list[str]]:
    found = {}
    for commit in git(root, "rev-list", "--no-merges", f"{base}..HEAD").split():
        names = git(root, "diff-tree", "--no-commit-id", "--no-renames", "--name-only", "-r", "--root", "-z", commit)
        found[commit] = [p for p in names.split("\0") if p]
    return found


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="check_fixes.py", description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--base", required=True)
    parser.add_argument("--fixes", required=True, type=Path)
    parser.add_argument("--root", type=Path, default=ROOT)
    args = parser.parse_args(argv)
    root = args.root.resolve()
    try:
        found = problems(commits_since(root, args.base), load(root / args.fixes))
    except (ValueError, subprocess.CalledProcessError) as error:
        print(f"check_fixes: {getattr(error, 'stderr', '') or error}", file=sys.stderr)
        return 1
    for line in found:
        print(f"check_fixes: {line}", file=sys.stderr)
    return 1 if found else 0


if __name__ == "__main__":
    raise SystemExit(main())
