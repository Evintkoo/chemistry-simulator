"""Put one backup back: verify it, save the current data, then swap the database in one transaction."""
from __future__ import annotations

import os
import time
import uuid
from pathlib import Path

import psycopg

import backup
from backup import BackupError


def other_sessions(db_url: str) -> int:
    with psycopg.connect(db_url, autocommit=True) as conn:
        return conn.execute(
            "select count(*) from pg_stat_activity where datname = current_database() "
            "and pid <> pg_backend_pid() and backend_type = 'client backend'").fetchone()[0]


def make_store_dir(path: Path) -> None:
    """Group readable and set-group-id, as the app and the engine make them."""
    try:
        path.mkdir()
    except FileExistsError:
        return
    path.chmod(0o2770)


def add_missing(source_root: Path, data_dir: Path, manifest: dict) -> None:
    """Copy the files the store lacks or holds damaged. Nothing is ever deleted."""
    make_store_dir(data_dir / "objects")
    for entry in manifest["files"]:
        sha = entry["sha256"]
        target = backup.object_path(data_dir, sha)
        if target.is_file() and (sha in manifest["corrupt"] or backup.file_digest(target) == sha):
            continue
        make_store_dir(target.parent)
        temp = target.parent / f".{uuid.uuid4().hex}"
        try:
            backup.copy_hashed(backup.object_path(source_root, sha), temp)
            temp.chmod(0o640)
            os.replace(temp, target)
        finally:
            temp.unlink(missing_ok=True)
        backup.fsync_path(target.parent)


def apply_sql(db_url: str, file: Path) -> None:
    """Drop the schema and load the file as one transaction: all of it or none of it."""
    backup.run_pg(db_url, ["psql", "-X", "-q", "--single-transaction", "-v", "ON_ERROR_STOP=1",
                           "-c", "drop schema if exists app cascade", "-f", str(file)],
                  "restore_failed")


def check_rows(db_url: str, data_dir: Path) -> tuple[int, int]:
    """(rows that refer to a file, referenced files the store does not hold)."""
    with psycopg.connect(db_url) as conn:
        if conn.execute("select to_regclass('app.artifacts') is null").fetchone()[0]:
            return 0, 0
        rows = conn.execute(backup.FILES_SQL).fetchall()
    missing = sum(1 for sha, corrupt in rows
                  if not corrupt and not backup.object_path(data_dir, sha).is_file())
    return len(rows), missing


def restore(name: str, db_url: str, data_dir: Path, out_dir: Path) -> None:
    started = time.monotonic()
    path = backup.backup_dir(out_dir, name)
    if other_sessions(db_url):
        raise BackupError("in_use", "the database is in use; run `docker compose stop app engine` "
                          "first")
    manifest = backup.verify(path)
    with psycopg.connect(db_url) as conn:
        has_data = conn.execute("select to_regnamespace('app') is not null").fetchone()[0]
    if has_data:
        backup.backup(db_url, data_dir, out_dir, "pre_restore")
    add_missing(path, data_dir, manifest)
    # On the backup volume: /tmp is memory.
    script = out_dir / f".restore-{uuid.uuid4().hex}.sql"
    try:
        backup.run_pg(db_url, ["pg_restore", "-f", str(script), str(path / "db.dump")],
                      "restore_failed")
        apply_sql(db_url, script)
    finally:
        script.unlink(missing_ok=True)
    rows, mismatches = check_rows(db_url, data_dir)
    backup.log("info", "restore_verified", rows_checked=rows,
               files_checked=len(manifest["files"]), mismatches=mismatches,
               duration_ms=round((time.monotonic() - started) * 1000))
    if mismatches:
        raise BackupError("missing_object", f"{mismatches} referenced files are missing")
