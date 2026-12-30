"""Nothing is released without evidence (plan 09 Task 18, FR-911).

`collect --candidate C` runs the repository gates at C and records their exit codes;
`check [--require-signoff]` judges everything below release/evidence/09. Gate rows (program C6) are
read from every file named `*gates.json` there; `science/<arch>/` also holds `digests.json` and, for
amd64, `cpuinfo.txt`, as tools/release_gates_run.py writes them.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path

import release_gates
import release_gates_run

REPO = Path(__file__).resolve().parents[1]
ARCHES = ("arm64", "amd64")
EVIDENCE = "release/evidence/09"
SECTIONS = tuple(f"science/{a}" for a in ARCHES) + (
    "browser", "a11y", "performance", "isolation", "security", "recovery", "migrations", "clean-clone",
    "usability") + tuple(f"sbom-{a}" for a in ARCHES)
PRODUCT_GATES = tuple(f"A{n:02d}" for n in (*range(1, 17), 21, 22, 24, 25, 26))
BROWSER_GATES = tuple(f"{e}-A{n}" for e in "MQ" for n in range(17, 21))
NOT_APPLICABLE = {"A23": "LOCAL", **release_gates.NOT_APPLICABLE}
ROW_KEYS = ("gate", "status", "tests", "observed", "target", "commit", "workerDigests", "arch")
DIGEST = re.compile(r"sha256:[0-9a-f]{64}")
SIGNERS = ("science", "evint")
# Directories whose change after plan 10's reports makes them stale, and plan 09's own paths.
GUARDED = ("apps", "packages", "tools", "reference", "images", "tests", "database")
PLAN_09_PATHS = re.compile(
    r"tools/(backup|restore|release_\w+)\.py|tools/tests/test_release_\w+\.py|images/|tests/release/|"
    r"database/migrations/02")
COMMANDS = (("coverage", ("python3", "tools/ci.py", "coverage")),
            *((f"check_tests-{n:02d}", ("python3", "tools/check_tests.py", "--plan", f"{n:02d}"))
              for n in range(1, 11)),
            ("trace", ("uv", "run", "python", "tools/trace.py", "--release")))
USABILITY = ("pnpm", "exec", "playwright", "test", "-c", "tests/release/playwright.config.ts", "usability")


def git(root: Path, *args: str) -> str:
    done = subprocess.run(["git", "-C", str(root), *args], capture_output=True, text=True, check=False)
    if done.returncode != 0:
        raise OSError(f"git {args[0]}: {done.stderr.strip()}")
    return done.stdout


def tree_commit(root: Path) -> str:
    """HEAD, marked when the tree differs from it outside the evidence and sign-off folders."""
    head = git(root, "rev-parse", "HEAD").strip()
    status = git(root, "status", "--porcelain", "--", ".", ":!release/evidence", ":!release/signoff",
                 ":!release/usability", ":!release/manual")
    return f"{head}-dirty" if status.strip() else head


def collect(root: Path, candidate: str, commands=COMMANDS) -> list[dict]:
    results = []
    for name, argv in commands:
        commit = tree_commit(root)
        code = subprocess.run(argv, cwd=root, capture_output=True, check=False).returncode
        results.append({"name": name, "argv": list(argv), "exit": code, "commit": commit})
    out = root / EVIDENCE
    out.mkdir(parents=True, exist_ok=True)
    (out / "evidence.json").write_text(json.dumps({"candidate": candidate, "commands": results}, indent=1) + "\n",
                                       encoding="utf-8")
    return results


def load(path: Path, problems: list[str]) -> object:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        problems.append(f"{path.name}: missing or unreadable ({path.parent.name})")
        return None


def skipped(path: Path) -> bool:
    """True for a test report (Playwright JSON, `blood --json test`, JUnit) with a skipped test."""
    if path.suffix == ".xml":
        return re.search(r'\bskipped="[1-9]', path.read_text(encoding="utf-8")) is not None
    try:
        document = json.loads(path.read_text(encoding="utf-8"))
    except ValueError:
        return False
    if not isinstance(document, dict):
        return False
    stats = document.get("stats")
    return bool(document.get("exclusions")) or (isinstance(stats, dict) and bool(stats.get("skipped")))


def row_problems(row: dict, candidate: str, digests: dict) -> list[str]:
    gate = row.get("gate", "?")
    name = f"{gate} {row.get('arch', '?')}"
    absent = [key for key in ROW_KEYS if key not in row]
    if absent:
        return [f"{name}: row without {', '.join(absent)}"]
    problems = []
    if row["status"] == "not_applicable":
        if NOT_APPLICABLE.get(gate) != row.get("reason"):
            problems.append(f"{name}: not_applicable is not allowed")
    elif row["status"] != "pass":
        problems.append(f"{name}: {row['status']}")
    elif row["observed"] is None and not row["tests"]:
        problems.append(f"{name}: no observed value")
    commit = str(row["commit"])
    if commit.endswith("-dirty"):
        problems.append(f"{name}: dirty commit")
    elif commit != candidate:
        problems.append(f"{name}: another commit ({commit})")
    used = row["workerDigests"]
    if not used:
        problems.append(f"{name}: no worker digest")
    for worker, digest in (used or {}).items():
        if not DIGEST.fullmatch(str(digest)):
            problems.append(f"{name}: {worker} digest {digest} is not a build")
        elif digests.get(row["arch"], {}).get(worker) != digest:
            problems.append(f"{name}: {worker} digest differs from the {row['arch']} image")
    return problems


def gather_rows(root: Path, problems: list[str]) -> list[tuple[str, dict]]:
    """(section, row) of every row file; browser files give only the M-A and Q-A rows."""
    base = root / EVIDENCE
    rows = []
    for path in sorted(base.rglob("*gates.json")):
        section = path.parent.relative_to(base).as_posix()
        found = load(path, problems)
        if found is None:
            continue
        if not isinstance(found, list) or not found:
            problems.append(f"{section}/{path.name}: empty")
            continue
        if section == "browser":
            found = [r for r in found if str(r.get("gate", "")).startswith(("M-A", "Q-A"))]
        rows += [(section, r) for r in found]
    return rows


def evidence_problems(root: Path, candidate: str) -> list[str]:
    base = root / EVIDENCE
    problems: list[str] = []
    for section in SECTIONS:
        files = [p for p in (base / section).rglob("*") if p.is_file()]
        if not files:
            problems.append(f"{section}: missing file")
        problems += [f"{section}/{p.name}: empty file" for p in files if p.stat().st_size == 0]
        problems += [f"{section}/{p.name}: skipped test" for p in files
                     if p.suffix in (".json", ".xml") and skipped(p)]
    digests = {}
    for arch in ARCHES:
        found = load(base / "science" / arch / "digests.json", problems)
        digests[arch] = found if isinstance(found, dict) else {}
    cpuinfo = base / "science" / "amd64" / "cpuinfo.txt"
    if not cpuinfo.is_file():
        problems.append("science/amd64/cpuinfo.txt: missing file")
    elif release_gates_run.is_emulated(cpuinfo.read_text(encoding="utf-8")):
        problems.append("science/amd64: emulated CPU")
    rows = gather_rows(root, problems)
    for _, row in rows:
        problems += row_problems(row, candidate, digests)
    have = {(section, row.get("gate"), row.get("arch")) for section, row in rows}
    gates = {gate for _, gate, _ in have}
    problems += [f"{gate}: required gate absent" for gate in (*PRODUCT_GATES, "A23") if gate not in gates]
    problems += [f"{gate}: required gate absent from browser" for gate in BROWSER_GATES
                 if not any(s == "browser" and g == gate for s, g, _ in have)]
    for arch in ARCHES:
        problems += [f"{gate}: required gate absent for {arch}" for gate in release_gates.REQUIRED
                     if not any(s.startswith(f"science/{arch}") and g == gate and a == arch for s, g, a in have)]
    return problems


def known_issue_problems(root: Path) -> list[str]:
    path = root / "docs" / "user" / "known-issues.md"
    if not path.is_file():
        return ["docs/user/known-issues.md: missing file"]
    return [f"known issue blocks the release: {line.strip()}"
            for line in path.read_text(encoding="utf-8").splitlines()
            if re.match(r"\|[^|]*\|\s*P[01]\s*\|", line)]


def command_problems(root: Path, candidate: str) -> list[str]:
    problems: list[str] = []
    document = load(root / EVIDENCE / "evidence.json", problems)
    if not isinstance(document, dict):
        return problems
    if document.get("candidate") != candidate:
        problems.append("evidence.json: another candidate")
    results = {r["name"]: r for r in document.get("commands", [])}
    for name, _ in COMMANDS:
        found = results.get(name)
        if found is None:
            problems.append(f"{name}: not_run")
        elif found["exit"] != 0:
            problems.append(f"{name}: failed with exit {found['exit']}")
        elif found["commit"] != candidate:
            problems.append(f"{name}: run at {found['commit']}, another commit")
    return problems


def stale_paths(changed: list[str]) -> list[str]:
    return [p for p in changed if p.split("/", 1)[0] in GUARDED and not PLAN_09_PATHS.match(p)]


def plan_10_problems(root: Path, candidate: str) -> list[str]:
    reports = sorted((root / "release" / "evidence" / "10").glob("*.json"))
    if not reports:
        return ["release/evidence/10: missing file (plan 10 part B reports)"]
    problems: list[str] = []
    commits = set()
    for path in reports:
        document = load(path, problems)
        found = document if isinstance(document, list) else [document]
        commits |= {entry["commit"] for entry in found if isinstance(entry, dict) and "commit" in entry}
    if not commits:
        problems.append("release/evidence/10: no report names its commit")
    for commit in sorted(commits):
        try:
            changed = git(root, "diff", "--name-only", commit, candidate, "--", *GUARDED).splitlines()
        except OSError as error:
            problems.append(f"release/evidence/10: {error}")
            continue
        if stale := stale_paths(changed):
            problems.append(f"release/evidence/10: stale plan 10 report, {stale[0]} changed since {commit}")
    return problems


def signoff_problems(root: Path, candidate: str) -> list[str]:
    problems: list[str] = []
    names = []
    for signer in SIGNERS:
        path = root / "release" / "signoff" / f"{signer}.json"
        if not path.is_file():
            problems.append(f"signoff {signer}: missing signature")
            continue
        document = load(path, problems)
        if not isinstance(document, dict):
            continue
        name = str(document.get("name") or "").strip()
        if not name:
            problems.append(f"signoff {signer}: missing signature")
        if document.get("decision") != "approve":
            problems.append(f"signoff {signer}: {document.get('decision')}")
        if document.get("candidate") != candidate:
            problems.append(f"signoff {signer}: another candidate")
        names.append(name.casefold())
    if len(names) == len(SIGNERS) and len(set(names)) == 1:
        problems.append("signoff: the same name twice")
    return problems


def check(root: Path, require_signoff: bool = False, usability=USABILITY) -> list[str]:
    problems: list[str] = []
    document = load(root / EVIDENCE / "evidence.json", problems)
    candidate = document.get("candidate") if isinstance(document, dict) else None
    if not candidate:
        return problems or ["evidence.json: no candidate"]
    problems += evidence_problems(root, candidate)
    problems += known_issue_problems(root) + command_problems(root, candidate) + plan_10_problems(root, candidate)
    if require_signoff:
        problems += signoff_problems(root, candidate)
        env = {**os.environ, "BSTUDIO_RELEASE_SESSIONS": "1"}
        if subprocess.run(usability, cwd=root, env=env, check=False).returncode != 0:
            problems.append("usability: the scored sessions do not pass")
    return problems


def main(argv: list[str] | None = None, *, root: Path = REPO) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("collect").add_argument("--candidate", required=True)
    commands.add_parser("check").add_argument("--require-signoff", action="store_true")
    args = parser.parse_args(argv)
    try:
        if args.command == "collect":
            results = collect(root, args.candidate)
            failed = [r["name"] for r in results if r["exit"] != 0 or r["commit"] != args.candidate]
            for name in failed:
                print(f"release_check: {name} did not pass at {args.candidate}", file=sys.stderr)
            return 1 if failed else 0
        problems = check(root, args.require_signoff)
    except OSError as error:
        print(f"release_check: {error}", file=sys.stderr)
        return 1
    for problem in problems:
        print(f"release_check: {problem}", file=sys.stderr)
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
