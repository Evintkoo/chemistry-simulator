"""Scores the usability sessions (plan 09 Task 17, H8). A person writes the session files."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

PARTICIPANTS = ("P1", "P2", "P3")
FINISHERS_NEEDED = 2


def finished_unaided(session: dict) -> bool:
    """Finished a starter without help, named units and model, and exported."""
    return (any(t.get("completed") is True and t.get("help_given") is False for t in session.get("tasks") or [])
            and all(session.get(key) is True for key in ("named_units", "named_model", "exported")))


def score(sessions: list[dict], commit: str) -> list[str]:
    """Every reason these sessions do not pass."""
    problems = []
    names = [s.get("participant") for s in sessions]
    if len(sessions) != len(PARTICIPANTS) or sorted(map(str, names)) != list(PARTICIPANTS):
        problems.append(f"exactly the participants {', '.join(PARTICIPANTS)} are needed, got {names}")
    for session in sessions:
        who = session.get("participant")
        if session.get("commit") != commit:
            problems.append(f"{who}: session of commit {session.get('commit')}, not {commit}")
        if session.get("started") is not True:
            problems.append(f"{who}: did not start the app without help")
    finishers = sum(finished_unaided(s) for s in sessions)
    if finishers < FINISHERS_NEEDED:
        problems.append(f"{finishers} finished a starter unaided, named units and model and exported; "
                        f"{FINISHERS_NEEDED} are needed")
    return problems


def load(folder: Path) -> list[dict]:
    return [json.loads(path.read_text(encoding="utf-8")) for path in sorted(folder.glob("*.json"))]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    one = commands.add_parser("score")
    one.add_argument("--sessions", type=Path, required=True)
    one.add_argument("--commit", required=True)
    args = parser.parse_args(argv)
    try:
        problems = score(load(args.sessions), args.commit)
    except (OSError, ValueError) as error:
        print(f"release_usability: {error}", file=sys.stderr)
        return 1
    for problem in problems:
        print(f"release_usability: {problem}", file=sys.stderr)
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
