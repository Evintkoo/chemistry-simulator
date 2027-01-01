"""One PASS or FAIL line per thing plan 09 needs from the laptop, the tree and Evint."""
from __future__ import annotations

import argparse
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MIN_COMPOSE = (2, 39, 3)  # `additional_contexts: service:` with its fixes
MIN_FREE_GB = 40
MAX_LOAD = 10
ARCHES = ("linux/amd64", "linux/arm64")
ENGINE_TOOLS = ("tools/mat_gates.py", "tools/qc_gates.py")
EDITIONS = ("materials", "quantum")


def version_tuple(text: str) -> tuple[int, ...]:
    found = re.search(r"(\d+)\.(\d+)\.(\d+)", text)
    return tuple(map(int, found.groups())) if found else (0, 0, 0)


def people(text: str) -> dict[str, list[str]]:
    """`- key: value` lines of release/people.md; an empty value names nobody."""
    found: dict[str, list[str]] = {}
    for key, value in re.findall(r"^- *([a-z0-9-]+) *:[ \t]*(\S.*?)[ \t]*$", text, re.M):
        found.setdefault(key, []).append(value)
    return found


def decide(facts: dict, part: str) -> list[tuple[str, bool]]:
    """(row name, passed) for every row of the part; pure."""
    named = people(facts["people"])
    rows = [
        ("plan 06 merged: ci.py all green on a clean tree", facts["clean"] and facts["ci_green"]
         and facts["integration"]),
        ("docker info answers", facts["docker"]),
        ("Compose >= " + ".".join(map(str, MIN_COMPOSE)),
         version_tuple(facts["compose"]) >= MIN_COMPOSE),
        (f"{MIN_FREE_GB} GB free disk", facts["free_gb"] >= MIN_FREE_GB),
        (f"load below {MAX_LOAD}", facts["load"] < MAX_LOAD),
        ("buildx has both architectures", all(a in facts["buildx"] for a in ARCHES)),
        ("licence written in release/people.md", bool(named.get("licence"))),
    ]
    if part == "b":
        for tool in ENGINE_TOOLS:
            rows.append((f"{tool} accepts --bin and --out",
                         all(flag in facts["help"].get(tool, "") for flag in ("--bin", "--out"))))
        for edition, plan in zip(EDITIONS, ("07", "08")):
            rows.append((f"plan {plan} merged", facts["clean"] and facts["ci_green"]
                         and edition in facts["editions"]))
        rows += [
            ("plan 10 part B evidence", facts["evidence10"]),
            ("x86-64 laptop named", bool(named.get("amd64-laptop"))),
            ("three participants named", len(set(named.get("participant", []))) >= 3),
            ("scientific reviewer named", bool(named.get("reviewer"))),
        ]
    return rows


def output(argv: list[str], timeout: int = 20, cwd: Path = ROOT) -> tuple[bool, str]:
    try:
        done = subprocess.run(argv, cwd=cwd, capture_output=True, encoding="utf-8",
                              errors="replace", timeout=timeout)
    except (OSError, subprocess.TimeoutExpired):
        return False, ""
    return done.returncode == 0, done.stdout


def collect(part: str, root: Path = ROOT) -> dict:
    tests = root / "tests" / "e2e"
    editions = [e for e in EDITIONS if (tests / e / f"{e}.config.ts").is_file()
                and (tests / e / "ci.steps.json").is_file()]
    people_file = root / "release" / "people.md"
    evidence = root / "release" / "evidence" / "10"
    status_ok, status = output(["git", "status", "--porcelain"], cwd=root)
    return {
        "clean": status_ok and not status.strip(),
        "ci_green": output([sys.executable, "tools/ci.py", "all"], timeout=7200, cwd=root)[0],
        "integration": (root / "tests" / "integration" / "helpers").is_dir(),
        "docker": output(["docker", "info"])[0],
        "compose": output(["docker", "compose", "version", "--short"])[1],
        "free_gb": shutil.disk_usage(root).free / 1e9,
        "load": os.getloadavg()[0],
        "buildx": output(["docker", "buildx", "ls"])[1],
        "people": people_file.read_text(encoding="utf-8") if people_file.is_file() else "",
        "help": {t: output([sys.executable, t, "--help"], cwd=root)[1] for t in ENGINE_TOOLS}
        if part == "b" else {},
        "editions": editions,
        "evidence10": evidence.is_dir() and any(evidence.iterdir()),
    }


def main(argv: list[str] | None = None, *, facts: dict | None = None) -> int:
    parser = argparse.ArgumentParser(prog="release_preflight.py", description=__doc__)
    parser.add_argument("--part", required=True, choices=("a", "b"))
    args = parser.parse_args(argv)
    rows = decide(facts if facts is not None else collect(args.part), args.part)
    for name, passed in rows:
        print(f"{'PASS' if passed else 'FAIL'}  {name}")
    return 0 if all(passed for _, passed in rows) else 1


if __name__ == "__main__":
    raise SystemExit(main())
