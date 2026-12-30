"""A real database per test, with the shipped migrations, and a small seeded installation.

DATABASE_URL names a Postgres whose role may create databases, and pg_dump, pg_restore and psql
of the same major version are on PATH. Run inside the test image (tests/release/coverage.compose.yaml).
"""
from __future__ import annotations

import hashlib
import os
import sys
import uuid
from dataclasses import dataclass
from pathlib import Path

import psycopg
import pytest

ROOT = Path(__file__).resolve().parents[3]
TOOLS = ROOT / "tools"
MIGRATIONS = ROOT / "database" / "migrations"
sys.path.insert(0, str(TOOLS))


def apply_migrations(url: str) -> None:
    with psycopg.connect(url) as conn:
        conn.execute("create schema app")
        conn.execute("create table app.schema_migrations (version int primary key, "
                     "name text not null, sha256 text not null, "
                     "applied_at timestamptz not null default clock_timestamp())")
        for path in sorted(MIGRATIONS.glob("[0-9]*.sql")):
            text = path.read_text(encoding="utf-8")
            conn.execute(text)
            conn.execute("insert into app.schema_migrations (version, name, sha256) "
                         "values (%s, %s, %s)",
                         (int(path.name[:4]), path.name, hashlib.sha256(text.encode()).hexdigest()))


@pytest.fixture
def empty_db():
    """The URL of a new database with nothing in it."""
    admin = os.environ["DATABASE_URL"]
    name = f"t_{uuid.uuid4().hex}"
    with psycopg.connect(admin, autocommit=True) as conn:
        conn.execute(f"create database {name}")
    yield f"{admin.rsplit('/', 1)[0]}/{name}"
    with psycopg.connect(admin, autocommit=True) as conn:
        conn.execute(f"drop database {name} with (force)")


@dataclass
class World:
    url: str
    data: Path
    backups: Path
    project: str
    attempt: str
    artifact_sha: str
    original_sha: str
    export_sha: str

    def query(self, sql: str, *params) -> list[tuple]:
        with psycopg.connect(self.url, autocommit=True) as conn:
            done = conn.execute(sql, params or None)
            return done.fetchall() if done.description else []

    def path(self, sha: str) -> Path:
        return self.data / "objects" / sha[:2] / sha

    def put(self, content: bytes) -> str:
        sha = hashlib.sha256(content).hexdigest()
        self.path(sha).parent.mkdir(parents=True, exist_ok=True)
        self.path(sha).write_bytes(content)
        return sha

    def add_artifact(self, content: bytes, name: str) -> str:
        sha = self.put(content)
        self.query("insert into app.artifacts (attempt_id, name, kind, sha256, bytes, "
                   "block_sha256, validity) values (%s, %s, 'x', %s, %s, '{}', 'accepted')",
                   self.attempt, name, sha, len(content))
        return sha


@pytest.fixture
def world(empty_db, tmp_path):
    apply_migrations(empty_db)
    w = World(empty_db, tmp_path / "data", tmp_path / "backups", "", "", "", "", "")
    w.data.mkdir()
    w.backups.mkdir()
    w.original_sha = w.put(b"original upload\n")
    w.export_sha = w.put(b"an export zip")
    with psycopg.connect(empty_db) as conn:
        w.project = str(conn.execute("insert into app.projects (edition, name) values "
                                     "('materials', 'p') returning id").fetchone()[0])
        structure = conn.execute(
            "insert into app.structure_revisions (project_id, sha256, canonical, atom_count, "
            "units, original_sha256) values (%s, %s, 'x', 1, 'lj', %s) returning id",
            (w.project, "a" * 64, w.original_sha)).fetchone()[0]
        recipe = conn.execute(
            "insert into app.recipe_revisions (project_id, structure_id, action, config, "
            "config_sha256, estimate, memory_budget_mib) values (%s, %s, 'md', 'x', %s, '{}', 1) "
            "returning id", (w.project, structure, "b" * 64)).fetchone()[0]
        job = conn.execute(
            "insert into app.jobs (project_id, recipe_id, idempotency_key, request_sha256) "
            "values (%s, %s, 'key-00000001', 'r') returning id", (w.project, recipe)).fetchone()[0]
        w.attempt = str(conn.execute("insert into app.attempts (job_id, attempt_no) values "
                                     "(%s, 1) returning id", (job,)).fetchone()[0])
        conn.execute("insert into app.exports (attempt_ids, idempotency_key, request_sha256, "
                     "state, sha256, bytes) values (array[%s]::uuid[], 'export-0001', 'r', "
                     "'succeeded', %s, 13)", (w.attempt, w.export_sha))
    w.artifact_sha = w.add_artifact(b"positions" * 1000, "positions.bsar")
    return w
