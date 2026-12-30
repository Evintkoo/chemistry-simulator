"""Compare two states of an installation without any code of the backup tool.

    release_verify.py snapshot --out FILE|- [--data DIR]
    release_verify.py compare A B
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from pathlib import Path

import psycopg
from psycopg import sql

REFERENCED = """
select sha256 from app.artifacts
union select original_sha256 from app.structure_revisions where original_sha256 is not null
union select sha256 from app.exports where state = 'succeeded' and sha256 is not null
"""


def database_url(env_file: Path = Path("/secrets/db.env")) -> str:
    if url := os.environ.get("DATABASE_URL"):
        return url
    text = env_file.read_text(encoding="utf-8")
    return text.partition("DATABASE_URL=")[2].splitlines()[0]


def table_digest(conn: psycopg.Connection, table: str) -> dict:
    keys = [r[0] for r in conn.execute(
        "select a.attname from pg_index i join pg_attribute a on a.attrelid = i.indrelid "
        "and a.attnum = any(i.indkey) where i.indrelid = %s::regclass and i.indisprimary "
        "order by array_position(i.indkey, a.attnum)", (f'app."{table}"',))]
    order = sql.SQL(", ").join(map(sql.Identifier, keys)) if keys else sql.SQL("1")
    query = sql.SQL("select to_jsonb(t)::text from app.{} t order by {}").format(
        sql.Identifier(table), order)
    digest = hashlib.sha256()
    count = 0
    for (row,) in conn.execute(query):
        digest.update(row.encode() + b"\n")
        count += 1
    return {"rows": count, "sha256": digest.hexdigest()}


def file_digest(path: Path) -> str | None:
    if not path.is_file():
        return None
    with path.open("rb") as source:
        return hashlib.file_digest(source, "sha256").hexdigest()


def snapshot(db_url: str, data_dir: Path) -> dict:
    with psycopg.connect(db_url) as conn:
        conn.execute("set timezone to 'UTC'")
        tables = [r[0] for r in conn.execute(
            "select tablename from pg_tables where schemaname = 'app' order by 1")]
        shot: dict = {"tables": {t: table_digest(conn, t) for t in tables}, "files": {}}
        if "artifacts" in tables:
            for (sha,) in conn.execute(REFERENCED):
                shot["files"][sha] = file_digest(data_dir / "objects" / sha[:2] / sha)
    return shot


def differences(a: dict, b: dict) -> list[str]:
    """Why the two snapshots are not proof of the same data; empty only when they are."""
    problems = []
    for label, shot in (("first", a), ("second", b)):
        if not any(t["rows"] for t in shot.get("tables", {}).values()):
            problems.append(f"the {label} snapshot is empty")
    for kind in ("tables", "files"):
        left, right = a.get(kind, {}), b.get(kind, {})
        for key in sorted(left.keys() | right.keys()):
            if key not in left or key not in right:
                problems.append(f"{kind[:-1]} {key} is in only one snapshot")
            elif left[key] != right[key]:
                problems.append(f"{kind[:-1]} {key} differs")
    for sha, digest in a.get("files", {}).items():
        if digest is None:
            problems.append(f"file {sha} was already missing")
    return problems


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="release_verify.py", description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    shot = commands.add_parser("snapshot")
    shot.add_argument("--out", required=True)
    shot.add_argument("--data", type=Path, default=Path("/data"))
    compare = commands.add_parser("compare")
    compare.add_argument("a", type=Path)
    compare.add_argument("b", type=Path)
    args = parser.parse_args(argv)
    if args.command == "snapshot":
        result = snapshot(database_url(), args.data)
        text = json.dumps(result, indent=1, sort_keys=True) + "\n"
        if args.out == "-":
            sys.stdout.write(text)
        else:
            Path(args.out).write_text(text, encoding="utf-8")
        return 0 if any(t["rows"] for t in result["tables"].values()) else 1
    problems = differences(json.loads(args.a.read_text(encoding="utf-8")),
                           json.loads(args.b.read_text(encoding="utf-8")))
    for problem in problems:
        print(problem)
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
