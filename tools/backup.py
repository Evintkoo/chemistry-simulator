"""Back up the database and the stored files into one directory per backup (program R7).

    backup.py backup | list | verify NAME | restore NAME | delete NAME

Exit 3 is a warning: it was done, but stored files are missing or damaged and are listed.
A damaged store never stops a backup or a restore: that would also stop its repair.
"""
from __future__ import annotations

import argparse
import contextlib
import errno
import fcntl
import hashlib
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import time
import uuid
from collections.abc import Callable, Iterator
from datetime import datetime, timezone
from pathlib import Path

import psycopg
from psycopg.conninfo import conninfo_to_dict

NAME = re.compile(r"^[0-9TZ]+-(manual|pre_upgrade|pre_restore)$")
FORMAT = 1
SPARE_BYTES = 1024 ** 3
CHUNK = 1024 * 1024
DUMP_LOCK_WAIT_MS = 60_000  # pg_dump ignores lock_timeout; without this it could wait for ever
EXIT_WARNING = 3
# Every stored file a row refers to, with words that tell a person which one it is.
FILES_SQL = """
select sha, string_agg(label, ', ' order by label) from (
    select sha256 as sha, format('artifact %s of attempt %s', name, attempt_id) as label from app.artifacts
    union all select original_sha256, format('uploaded original of structure %s in project %s', id, project_id)
        from app.structure_revisions where original_sha256 is not null
    union all select sha256, format('export %s', id) from app.exports
        where state = 'succeeded' and sha256 is not null
) referenced group by sha order by sha
"""


class BackupError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


def log(level: str, event: str, **fields: object) -> None:
    """One JSON line in the program's shape, service `ops`."""
    now = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    line = {"ts": now, "level": level, "event": event, "service": "ops",
            "version": os.environ.get("APP_VERSION") or "dev", "trace_id": str(uuid.uuid4()),
            **fields}
    print(json.dumps(line, separators=(",", ":")), flush=True)


def fingerprint(message: str) -> str:
    return hashlib.sha256(message.encode()).hexdigest()[:12]


def database_url(env_file: Path = Path("/secrets/db.env")) -> str:
    """DATABASE_URL from the environment, else from the file the init service wrote."""
    url = os.environ.get("DATABASE_URL")
    if url:
        return url
    for line in env_file.read_text(encoding="utf-8").splitlines():
        key, _, value = line.partition("=")
        if key == "DATABASE_URL":
            return value
    raise BackupError("database", "no DATABASE_URL")


def pg_env(db_url: str) -> dict[str, str]:
    """The libpq environment of a URL, so that no password appears in an argument list."""
    names = {"host": "PGHOST", "port": "PGPORT", "user": "PGUSER", "password": "PGPASSWORD",
             "dbname": "PGDATABASE"}
    parts = conninfo_to_dict(db_url)
    return {**os.environ, **{env: str(parts[key]) for key, env in names.items() if key in parts}}


def run_pg(db_url: str, argv: list[str], code: str) -> None:
    done = subprocess.run(argv, env=pg_env(db_url), capture_output=True, encoding="utf-8",
                          errors="replace")
    if done.returncode != 0:
        raise BackupError(code, f"{argv[0]} exited {done.returncode}: {done.stderr.strip()}")


def object_path(root: Path, sha: str) -> Path:
    return root / "objects" / sha[:2] / sha


def file_digest(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        while chunk := source.read(CHUNK):
            digest.update(chunk)
    return digest.hexdigest()


def fsync_path(path: Path) -> None:
    fd = os.open(path, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def readable_digest(path: Path) -> str | None:
    """None when there is no file or the disk will not give its bytes."""
    try:
        return file_digest(path)
    except OSError as error:
        if error.errno in (errno.ENOENT, errno.EIO, errno.EACCES):
            return None
        raise


def warning(title: str, damaged: list[dict]) -> None:
    """On screen, never in the log events, which carry counts only."""
    print(f"WARNING: {title}: {len(damaged)} stored file(s) are missing or damaged.",
          file=sys.stderr)
    for entry in damaged:
        print(f"  {entry['problem']}: {entry['name']}, expected sha256 {entry['sha256']}",
              file=sys.stderr)
    sys.stderr.flush()


@contextlib.contextmanager
def volume_lock(out_dir: Path) -> Iterator[None]:
    """Held while writing to the backup volume. Whoever finds it free removes what a killed
    process left behind; finished backups are never touched."""
    out_dir.mkdir(parents=True, exist_ok=True)
    fd = os.open(out_dir / ".lock", os.O_RDWR | os.O_CREAT, 0o644)
    try:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            pass
        else:
            for stale in out_dir.glob("*.partial"):
                shutil.rmtree(stale)
            for stale in out_dir.glob(".restore-*.sql"):
                stale.unlink()
        fcntl.flock(fd, fcntl.LOCK_SH)
        yield
    finally:
        os.close(fd)


def stop_on_signals() -> None:
    """Turn a stop request into an exception, so that cleanup runs. As the first process of a
    container, SIGTERM would otherwise be ignored."""
    def stop(number: int, frame: object) -> None:
        raise SystemExit(128 + number)

    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)


def copy_hashed(source: Path, target: Path) -> tuple[str, int]:
    """Copy and sync, returning the digest and size of the bytes copied."""
    target.parent.mkdir(parents=True, exist_ok=True)
    digest = hashlib.sha256()
    size = 0
    with source.open("rb") as read, target.open("wb") as write:
        while chunk := read.read(CHUNK):
            digest.update(chunk)
            size += len(chunk)
            write.write(chunk)
        write.flush()
        os.fsync(write.fileno())
    return digest.hexdigest(), size


def backup_name(kind: str, now: datetime | None = None) -> str:
    now = now or datetime.now(timezone.utc)
    return f"{now:%Y%m%dT%H%M%S%f}Z-{kind}"


def backup(db_url: str, data_dir: Path, out_dir: Path, kind: str,
           on_step: Callable[[str], None] = lambda name: None) -> Path:
    """One backup directory. A damaged store still gives one, listing what is wrong in the
    manifest's `damaged`. Raises BackupError and leaves no listed backup."""
    started = time.monotonic()
    name = backup_name(kind)
    if not NAME.match(name):
        raise BackupError("name", f"unknown backup kind {kind!r}")
    partial = out_dir / f"{name}.partial"
    try:
        with volume_lock(out_dir):
            try:
                manifest = _write(db_url, data_dir, partial, kind, on_step)
                partial.rename(out_dir / name)
                fsync_path(out_dir)
            except BaseException:
                shutil.rmtree(partial, ignore_errors=True)
                raise
    except Exception as error:
        code = error.code if isinstance(error, BackupError) else type(error).__name__
        log("error", "backup_failed", code=code, fingerprint=fingerprint(str(error)))
        if isinstance(error, BackupError):
            raise
        raise BackupError(code, str(error)) from error
    log("warn" if manifest["damaged"] else "info", "backup_done", kind=kind,
        files=len(manifest["files"]), bytes=sum(f["bytes"] for f in manifest["files"]),
        corrupt_count=len(manifest["damaged"]),
        duration_ms=round((time.monotonic() - started) * 1000))
    if manifest["damaged"]:
        warning(f"backup {name} is INCOMPLETE", manifest["damaged"])
    return out_dir / name


def _write(db_url: str, data_dir: Path, partial: Path, kind: str,
           on_step: Callable[[str], None]) -> dict:
    with psycopg.connect(db_url, autocommit=True) as lock:
        # Shared, for the whole run: the sweep only try-locks it exclusive, so nothing is deleted.
        lock.execute("select pg_advisory_lock_shared(42001, 3)")
        with psycopg.connect(db_url) as conn:
            conn.isolation_level = psycopg.IsolationLevel.REPEATABLE_READ
            snapshot = conn.execute("select pg_export_snapshot()").fetchone()[0]
            schema = conn.execute("select to_regclass('app.schema_migrations') is not null").fetchone()[0]
            version, referenced = 0, []
            if schema:
                version = conn.execute(
                    "select coalesce(max(version), 0) from app.schema_migrations").fetchone()[0]
                referenced = conn.execute(FILES_SQL).fetchall()
            size = conn.execute("select pg_database_size(current_database())").fetchone()[0]
            present = sum(object_path(data_dir, sha).stat().st_size
                          for sha, _ in referenced if object_path(data_dir, sha).is_file())
            partial.parent.mkdir(parents=True, exist_ok=True)
            free = shutil.disk_usage(partial.parent).free
            if free < size + present + SPARE_BYTES:
                raise BackupError("low_space", f"{free} bytes free, "
                                  f"{size + present + SPARE_BYTES} needed")
            partial.mkdir()
            on_step("listed")
            dump = partial / "db.dump"
            scope = ["--schema=app", f"--snapshot={snapshot}"] if schema else []
            run_pg(db_url, ["pg_dump", "-Fc", f"--lock-wait-timeout={DUMP_LOCK_WAIT_MS}", *scope,
                            "-f", str(dump)], "dump_failed")
            fsync_path(dump)
            on_step("dumped")
        on_step("copying")
        files, damaged = [], []
        for sha, label in referenced:
            source = object_path(data_dir, sha)
            target = object_path(partial, sha)
            if not source.is_file():
                damaged.append({"sha256": sha, "name": label, "problem": "missing"})
                continue
            try:
                copied, length = copy_hashed(source, target)
            except OSError as error:
                if error.errno not in (errno.EIO, errno.EACCES):
                    raise
                target.unlink(missing_ok=True)
                damaged.append({"sha256": sha, "name": label, "problem": "unreadable"})
                continue
            entry = {"sha256": sha, "bytes": length}
            if copied != sha:
                # Kept as it is: damaged data may still be worth something.
                entry["stored_sha256"] = copied
                damaged.append({"sha256": sha, "name": label, "problem": "changed"})
            files.append(entry)
    manifest = {"format": FORMAT, "kind": kind,
                "created": datetime.now(timezone.utc).isoformat(),
                "app_version": os.environ.get("APP_VERSION") or "dev",
                "schema_version": version, "dump_sha256": file_digest(dump),
                "files": files, "damaged": damaged}
    text = partial / "manifest.json"
    text.write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf-8")
    fsync_path(text)
    for folder, _, _ in os.walk(partial):
        fsync_path(Path(folder))
    return manifest


def backup_dir(out_dir: Path, name: str) -> Path:
    """The directory of a listed backup. A name that is not a backup name never reaches the disk."""
    if not NAME.match(name):
        raise BackupError("name", f"not a backup name: {name}")
    path = out_dir / name
    if not (path / "manifest.json").is_file():
        raise BackupError("unknown_backup", f"no backup named {name}")
    return path


def names(out_dir: Path) -> list[str]:
    if not out_dir.is_dir():
        return []
    return sorted(p.name for p in out_dir.iterdir()
                  if NAME.match(p.name) and (p / "manifest.json").is_file())


def verify(path: Path) -> dict:
    """The manifest, after the dump and every file have been re-read and compared.

    Raises when the backup differs from what was written. A non-empty `damaged` in the
    result means it was written from a damaged store and is not intact."""
    try:
        manifest = json.loads((path / "manifest.json").read_text(encoding="utf-8"))
        known = manifest["format"] == FORMAT
        # Backups written before this list existed were only made of whole stores.
        files, damaged = manifest["files"], manifest.get("damaged", [])
        dump_sha = manifest["dump_sha256"]
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise BackupError("manifest", f"unreadable manifest in {path.name}") from error
    if not known:
        raise BackupError("format", f"unknown manifest format in {path.name}")
    if not (path / "db.dump").is_file() or file_digest(path / "db.dump") != dump_sha:
        raise BackupError("dump_mismatch", f"db.dump of {path.name} is missing or changed")
    for entry in files:
        sha = entry["sha256"]
        if not re.fullmatch(r"[0-9a-f]{64}", sha):
            raise BackupError("manifest", f"bad digest in {path.name}")
        file = object_path(path, sha)
        if not file.is_file():
            raise BackupError("missing_object", f"file {sha} is missing from {path.name}")
        # A file that was already damaged when it was saved is compared with what was copied.
        if file_digest(file) != entry.get("stored_sha256", sha):
            raise BackupError("digest_mismatch", f"file {sha} in {path.name} does not match")
    manifest["damaged"] = damaged
    return manifest


def delete(out_dir: Path, name: str) -> None:
    shutil.rmtree(backup_dir(out_dir, name))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="backup.py", description=__doc__)
    parser.add_argument("command", choices=("backup", "list", "verify", "restore", "delete"))
    parser.add_argument("name", nargs="?")
    parser.add_argument("--data", type=Path, default=Path("/data"))
    parser.add_argument("--backups", type=Path, default=Path("/backups"))
    args = parser.parse_args(argv)
    if (args.name is None) == (args.command in ("verify", "restore", "delete")):
        parser.error(f"{args.command} takes {'a' if args.name is None else 'no'} backup name")
    stop_on_signals()
    damaged: list[dict] = []
    try:
        if args.command == "backup":
            path = backup(database_url(), args.data, args.backups, "manual")
            damaged = json.loads((path / "manifest.json").read_text(encoding="utf-8"))["damaged"]
            print(path.name)
        elif args.command == "list":
            for name in names(args.backups):
                print(name)
        elif args.command == "verify":
            damaged = verify(backup_dir(args.backups, args.name))["damaged"]
            if damaged:
                warning(f"backup {args.name} is INCOMPLETE", damaged)
            else:
                print(f"{args.name} is complete")
        elif args.command == "delete":
            delete(args.backups, args.name)
        else:
            import restore
            damaged = restore.restore(args.name, database_url(), args.data, args.backups)
    except (BackupError, psycopg.Error, OSError) as error:
        print(f"ops {args.command}: {error}", file=sys.stderr)
        return 1
    return EXIT_WARNING if damaged else 0


if __name__ == "__main__":
    raise SystemExit(main())
