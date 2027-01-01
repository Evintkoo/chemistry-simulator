"""Start checks of the shipped stack and of its image builds.

    release_start.py                 preflight: memory, disk, database, upgrade backup
    release_start.py init-secret     create the database password once
    release_start.py --build-check   stop an image build that cannot succeed
"""
from __future__ import annotations

import argparse
import os
import platform
import secrets
import shutil
import sys
from dataclasses import dataclass
from pathlib import Path

from build import cpu_supported

ROOT = Path(__file__).resolve().parents[1]
MIB = 1024 ** 2
T_VM_MEM_MIB = 3584
T_DATA_FREE_MIB = 2048
T_BUILD_FREE_MIB = 12 * 1024
AVX2_SENTENCE = "This computer's processor lacks AVX2, which the compiler needs"


@dataclass(frozen=True)
class Problem:
    reason: str
    observed: object
    required: object
    sentence: str


def mem_total_mib(meminfo: str) -> int:
    for line in meminfo.splitlines():
        if line.startswith("MemTotal:"):
            return int(line.split()[1]) // 1024
    raise ValueError("no MemTotal line")


def memory_problem(mem_mib: int) -> Problem | None:
    if mem_mib >= T_VM_MEM_MIB:
        return None
    return Problem("low_memory", mem_mib, T_VM_MEM_MIB,
                   f"Docker has {mem_mib} MiB of memory and needs {T_VM_MEM_MIB}: raise it in "
                   "Docker's resource settings.")


def disk_problem(free_mib: int, required_mib: int) -> Problem | None:
    if free_mib >= required_mib:
        return None
    return Problem("low_disk", free_mib, required_mib,
                   f"Docker has {free_mib} MiB of free disk and needs {required_mib}: free some "
                   "space, or raise Docker's disk limit.")


def build_problem(machine: str, cpuinfo: str, free_mib: int, mem_mib: int) -> str | None:
    if machine in ("x86_64", "AMD64") and not cpu_supported(cpuinfo):
        return f"{AVX2_SENTENCE}."
    found = disk_problem(free_mib, T_BUILD_FREE_MIB) or memory_problem(mem_mib)
    return found.sentence if found else None


def schema_problem(applied: set[int] | None, shipped: set[int], restore_name: str) -> Problem | None:
    """`applied` is None for a database that has no migration ledger yet."""
    newest = max(shipped, default=0)
    if not applied or max(applied) <= newest:
        return None
    return Problem("schema_newer", max(applied), newest,
                   "The database was written by a newer version. Update the source again, or run "
                   f"`docker compose run --rm ops restore {restore_name}`.")


def needs_backup(applied: set[int] | None, shipped: set[int]) -> bool:
    return applied is not None and bool(shipped - applied)


def shipped_versions(migrations: Path) -> set[int]:
    found = {int(p.name[:4]) for p in migrations.glob("[0-9][0-9][0-9][0-9]_*.sql")}
    if not found:
        raise FileNotFoundError(f"no migrations in {migrations}")
    return found


def write_secret(path: Path, text: str) -> None:
    temp = path.with_name(f".{path.name}.{secrets.token_hex(8)}")
    fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o640)
    with os.fdopen(fd, "w", encoding="utf-8") as out:
        os.fchmod(out.fileno(), 0o640)
        out.write(text)
        out.flush()
        os.fsync(out.fileno())
    os.replace(temp, path)


def init_secret(directory: Path) -> None:
    """Each file on its own, so a half-finished first start is completed by the next."""
    password_file = directory / "password"
    if not password_file.is_file():
        write_secret(password_file, secrets.token_urlsafe(32))
    password = password_file.read_text(encoding="utf-8")
    wanted = f"DATABASE_URL=postgres://bstudio:{password}@postgres:5432/bstudio\n"
    env_file = directory / "db.env"
    if not env_file.is_file() or env_file.read_text(encoding="utf-8") != wanted:
        write_secret(env_file, wanted)


def fail(problem: Problem) -> int:
    import backup
    backup.log("error", "preflight_failed", reason=problem.reason, observed=problem.observed,
               required=problem.required)
    print(problem.sentence, file=sys.stderr, flush=True)
    return 1


def preflight(data_dir: Path, backups_dir: Path, migrations: Path, meminfo: Path,
              env_file: Path, data_free_mib: int = T_DATA_FREE_MIB) -> int:
    # Imported here: the build check runs on an image that has no database driver.
    import backup
    import psycopg

    if found := memory_problem(mem_total_mib(meminfo.read_text(encoding="utf-8"))):
        return fail(found)
    if found := disk_problem(shutil.disk_usage(data_dir).free // MIB, data_free_mib):
        return fail(found)
    try:
        url = backup.database_url(env_file)
        with psycopg.connect(url, connect_timeout=5) as conn:
            applied = None
            if conn.execute("select to_regclass('app.schema_migrations') is not null").fetchone()[0]:
                applied = {r[0] for r in conn.execute("select version from app.schema_migrations")}
    except (psycopg.Error, OSError, backup.BackupError):
        return fail(Problem("database", "unreachable", "reachable",
                            "The database does not accept the stored password or does not answer: "
                            "see docs/user/troubleshooting.md, heading database."))
    shipped = shipped_versions(migrations)
    upgrades = [n for n in backup.names(backups_dir) if n.endswith("-pre_upgrade")]
    if found := schema_problem(applied, shipped, upgrades[-1] if upgrades else "<name>"):
        return fail(found)
    if needs_backup(applied, shipped):
        try:
            made = backup.verify(backup.backup(url, data_dir, backups_dir, "pre_upgrade"))
        except backup.BackupError as error:
            return fail(Problem("backup_failed", error.code, "verified backup",
                                "The backup before the upgrade failed, so nothing was changed: "
                                "see docs/user/troubleshooting.md, heading backup_failed."))
        if made["damaged"]:
            # Refusing would leave an app that does not start and nothing better to save.
            print("WARNING: the upgrade goes on, but its safety backup is incomplete. Restore an "
                  "earlier good backup to repair: see docs/user/backup-upgrade.md.",
                  file=sys.stderr, flush=True)
    return 0


def build_check(meminfo: Path) -> int:
    cpuinfo = Path("/proc/cpuinfo").read_text(encoding="utf-8", errors="replace")
    message = build_problem(platform.machine(), cpuinfo, shutil.disk_usage("/").free // MIB,
                            mem_total_mib(meminfo.read_text(encoding="utf-8")))
    if message:
        print(message, file=sys.stderr)
        return 1
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="release_start.py", description=__doc__)
    parser.add_argument("command", nargs="?", choices=("init-secret",))
    parser.add_argument("--build-check", action="store_true")
    parser.add_argument("--secrets", type=Path, default=Path("/secrets"))
    parser.add_argument("--data", type=Path, default=Path("/data"))
    parser.add_argument("--backups", type=Path, default=Path("/backups"))
    parser.add_argument("--migrations", type=Path, default=ROOT / "database" / "migrations")
    parser.add_argument("--meminfo", type=Path, default=Path("/proc/meminfo"))
    args = parser.parse_args(argv)
    if args.command is None and not args.build_check:
        import backup
        backup.stop_on_signals()
    if args.build_check:
        return build_check(args.meminfo)
    if args.command == "init-secret":
        init_secret(args.secrets)
        return 0
    return preflight(args.data, args.backups, args.migrations, args.meminfo,
                     args.secrets / "db.env")


if __name__ == "__main__":
    raise SystemExit(main())
