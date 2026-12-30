"""A branch `plan/NN` may only touch the paths plan NN owns (program plan, "File ownership")."""
from __future__ import annotations

import argparse
import re
import subprocess
import sys
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PROGRAM = "docs/superpowers/plans/2026-12-30-00-program.md"
PLANS = tuple(f"{n:02d}" for n in range(1, 11))
ROOT_FILES = {
    "workspace.blood", "package.lock", "package.json", "pnpm-workspace.yaml", "pnpm-lock.yaml",
    "deno.json", "deno.lock", "tsconfig.json", "tsconfig.base.json", "eslint.config.js",
    "vitest.config.ts", ".dependency-cruiser.cjs", "pyproject.toml", "uv.lock", ".gitignore",
    ".gitattributes",
    "packages/domain-core/package.json", "packages/domain-core/tsconfig.json",
    "packages/domain-core/vitest.config.ts",
}
PLAN_RECORDS = (
    r"architecture/adr/(\d\d)-[^/]*\.md",
    r"specs/(?:requirements|coverage)/(\d\d)\.yaml",
    r"release/evidence/(\d\d)/.+",
    r"docs/superpowers/plans/2026-12-30-(\d\d)-[^/]*\.md",
)
MANIFEST = re.compile(r"(?:packages|apps)/[^/]+/(?:package\.json|package\.blood|tsconfig\.json|"
                      r"vitest\.config\.ts)")
PLACEHOLDER = re.compile(r"((?:packages|apps)/[^/]+)/src/"
                         r"(?:index\.ts|doc\.blood|cli\.blood|cli_tests\.blood)")
TOOL_TEST = re.compile(r"(?:tools/tests|tests/release/unit)/test_([^/]+\.py)")


def _braces(pattern: str) -> list[str]:
    found = re.search(r"\{([^{}]*)\}", pattern)
    if not found:
        return [pattern]
    return [done for choice in found[1].split(",")
            for done in _braces(pattern[:found.start()] + choice + pattern[found.end():])]


def _row(cell: str) -> tuple[list[str], list[str]]:
    """(owned patterns, excluded patterns) of one table cell."""
    owned: list[str] = []
    excluded: list[str] = []
    end_of_pattern = -1
    excepting = False
    for found in re.finditer(r"`([^`]*)`|\(([^)]*)\)|\bexcept\b", cell):
        code, parenthesis = found[1], found[2]
        if code is not None:
            code = code.rstrip("/")
            if excepting:
                base = owned[-1]
                excluded.append(code if code.startswith(f"{base}/") else f"{base}/{code}")
            else:
                owned.append(code)
                end_of_pattern = found.end()
            excepting = False
        elif parenthesis is not None:
            # "`dir` (manifests, `a`, `b`)" narrows the directory to the named parts.
            parts = [p for p in re.findall(r"`([^`]*)`", parenthesis) if not p.startswith(".")]
            if parts and owned and cell[max(end_of_pattern, 0):found.start()].strip() == "":
                base = owned.pop()
                owned += [f"{base}/{part}" for part in parts]
        else:
            excepting = True
    return ([p for o in owned for p in _braces(o)], [p for e in excluded for p in _braces(e)])


@lru_cache
def table(root: Path = ROOT) -> dict[str, tuple[list[str], list[str]]]:
    text = (root / PROGRAM).read_text(encoding="utf-8")
    section = text.split("**File ownership.**", 1)[1].split("**Sharing", 1)[0]
    rows = {plan: _row(cell) for plan, cell in
            re.findall(r"^\|\s*(\d\d)\s*\|(.*)\|\s*$", section, re.MULTILINE)}
    if set(rows) != set(PLANS):
        raise ValueError(f"ownership table of {PROGRAM} has rows {sorted(rows)}")
    return rows


def _matches(pattern: str, path: str) -> bool:
    regex = "".join(r"[^/]*" if part == "*" else r"\d\d[^/]*" if part == "xx" else re.escape(part)
                    for part in re.split(r"(\*|(?<=\d\d)xx)", pattern))
    tail = r"(?:/.*)?"
    if "." not in pattern.rsplit("/", 1)[-1]:
        # A directory `x` also owns the single file `x.ts` and its test.
        tail = r"(?:/.*|\.ts|\.test\.ts)?"
    return re.fullmatch(regex + tail, path) is not None


def _from_table(path: str, root: Path) -> set[str]:
    named, globbed = set(), set()
    for plan, (owned, excluded) in table(root).items():
        if any(_matches(pattern, path) for pattern in excluded):
            continue
        if path in owned:
            named.add(plan)
        elif any(_matches(pattern, path) for pattern in owned):
            globbed.add(plan)
    return named or globbed


def _record_owner(path: str) -> str | None:
    for pattern in PLAN_RECORDS:
        found = re.fullmatch(pattern, path)
        if found and found[1] in PLANS:
            return found[1]
    return None


def owner(path: str, root: Path = ROOT) -> set[str]:
    """The plans named for `path`; empty when nobody owns it."""
    record = _record_owner(path)
    if record:
        return {record}
    if path in ROOT_FILES or MANIFEST.fullmatch(path):
        return {"01"}
    placeholder = PLACEHOLDER.fullmatch(path)
    if placeholder:
        return {"01"} | _from_table(path, root)
    test = TOOL_TEST.fullmatch(path)
    if test:
        tool = owner(f"tools/{test[1]}", root)
        if tool or path.startswith("tools/"):
            return tool
    return _from_table(path, root)


def may_touch(plan: str, path: str, root: Path, base_holds) -> bool:
    """`base_holds(file)` says whether the merge base already has `file`."""
    owners = owner(path, root)
    if plan in owners:
        return True
    if plan == "06":
        return _record_owner(path) is None and bool(owners & {"02", "03", "04", "05"})
    if plan == "10":
        if "01" in owners and not any(
                base_holds(f"specs/requirements/{n}.yaml") for n in ("02", "03", "04", "05")):
            return True
        return all(base_holds(f"specs/requirements/{n}.yaml") for n in ("07", "08"))
    return False


def _git(root: Path, *args: str) -> str:
    return subprocess.run(["git", *args], cwd=root, check=True, capture_output=True,
                          encoding="utf-8").stdout


def changed_files(root: Path, merge_base: str) -> list[str]:
    changed = _git(root, "diff", "--no-renames", "--name-only", "-z", merge_base)
    untracked = _git(root, "ls-files", "--others", "--exclude-standard", "-z")
    return sorted({p for p in (changed + untracked).split("\0") if p})


def main(argv: list[str] | None = None, *, root: Path = ROOT) -> int:
    parser = argparse.ArgumentParser(prog="check_ownership.py", description=__doc__)
    parser.add_argument("--plan", choices=PLANS)
    parser.add_argument("--base", default="main")
    parser.add_argument("--files", nargs="+", metavar="PATH")
    parser.add_argument("--owner", metavar="FILE", help="print the plan that owns FILE")
    args = parser.parse_args(argv)

    if args.owner:
        owners = owner(args.owner, root)
        print(" ".join(sorted(owners)) if owners else "no owner")
        return 0 if owners else 1

    plan = args.plan
    if plan is None:
        branch = _git(root, "rev-parse", "--abbrev-ref", "HEAD").strip()
        found = re.fullmatch(r"plan/(\d\d)", branch)
        if not found or found[1] not in PLANS:
            print("check_ownership: not a plan branch")
            return 0
        plan = found[1]

    merge_base = None
    if args.files is None or plan == "10":
        merge_base = _git(root, "merge-base", args.base, "HEAD").strip()

    def base_holds(path: str) -> bool:
        return subprocess.run(["git", "cat-file", "-e", f"{merge_base}:{path}"], cwd=root,
                              capture_output=True).returncode == 0

    files = args.files or changed_files(root, merge_base)
    foreign = [p for p in files if not may_touch(plan, p, root, base_holds)]
    for path in foreign:
        owners = sorted(owner(path, root))
        whose = f"owned by plan {', '.join(owners)}" if owners else "no owner"
        print(f"check_ownership: plan {plan} may not touch {path} ({whose})", file=sys.stderr)
    return 1 if foreign else 0


if __name__ == "__main__":
    raise SystemExit(main())
