import json
import os
import subprocess
import sys
import uuid
from pathlib import Path

import psycopg
import pytest

import backup
import release_start

TOOL = release_start.__file__
GOOD_MEMINFO = "MemTotal:        8000000 kB\n"
AVX2 = "flags\t\t: fpu avx2 bmi1 bmi2 fma f16c movbe\n"


def cli(*args, **env):
    clean = {k: v for k, v in os.environ.items() if k != "DATABASE_URL"}
    return subprocess.run([sys.executable, TOOL, *map(str, args)], capture_output=True,
                          encoding="utf-8", env=clean | env)


def secrets_for(tmp_path, url):
    folder = tmp_path / "secrets"
    folder.mkdir(exist_ok=True)
    (folder / "db.env").write_text(f"DATABASE_URL={url}\n")
    return folder


def preflight(tmp_path, url, data, backups, *, meminfo=GOOD_MEMINFO, migrations=None, **env):
    (tmp_path / "meminfo").write_text(meminfo)
    data.mkdir(exist_ok=True)
    extra = ["--migrations", migrations] if migrations else []
    return cli("--secrets", secrets_for(tmp_path, url), "--data", data, "--backups", backups,
               "--meminfo", tmp_path / "meminfo", *extra, **env)


def events(done):
    return [json.loads(line) for line in done.stdout.splitlines()]


def test_second_init_keeps_password(tmp_path):
    assert cli("init-secret", "--secrets", tmp_path).returncode == 0
    password = (tmp_path / "password").read_text()
    assert len(password) == 43  # 32 random bytes, URL-safe base64 without padding
    assert cli("init-secret", "--secrets", tmp_path).returncode == 0
    assert (tmp_path / "password").read_text() == password
    assert (tmp_path / "db.env").read_text() == (
        f"DATABASE_URL=postgres://bstudio:{password}@postgres:5432/bstudio\n")
    assert sorted(p.name for p in tmp_path.iterdir()) == ["db.env", "password"]


def test_two_installs_get_different_passwords(tmp_path):
    for name in ("a", "b"):
        (tmp_path / name).mkdir()
        release_start.init_secret(tmp_path / name)
    assert (tmp_path / "a" / "password").read_text() != (tmp_path / "b" / "password").read_text()


def test_file_modes(tmp_path):
    old = os.umask(0o077)
    try:
        release_start.init_secret(tmp_path)
    finally:
        os.umask(old)
    assert (tmp_path / "password").stat().st_mode & 0o777 == 0o640
    assert (tmp_path / "db.env").stat().st_mode & 0o777 == 0o640


@pytest.mark.parametrize("damage", [lambda p: p.unlink(), lambda p: p.write_text("stale\n")])
def test_missing_db_env_is_rebuilt_from_password(tmp_path, damage):
    release_start.init_secret(tmp_path)
    wanted = (tmp_path / "db.env").read_text()
    damage(tmp_path / "db.env")
    release_start.init_secret(tmp_path)
    assert (tmp_path / "db.env").read_text() == wanted


def test_password_is_never_printed(tmp_path):
    done = [cli("init-secret", "--secrets", tmp_path) for _ in range(2)]
    password = (tmp_path / "password").read_text()
    assert all(password not in d.stdout + d.stderr for d in done)


@pytest.mark.parametrize("machine, cpuinfo, free, mem, message", [
    ("x86_64", AVX2, 12288, 3584, None),
    ("aarch64", "Features : fp asimd\n", 12288, 3584, None),
    ("x86_64", "flags : fpu sse2\n", 12288, 3584,
     "This computer's processor lacks AVX2, which the compiler needs."),
    ("x86_64", AVX2, 12287, 3584, "12287 MiB of free disk and needs 12288"),
    ("x86_64", AVX2, 12288, 3583, "3583 MiB of memory and needs 3584"),
])
def test_decide_table_for_builds(machine, cpuinfo, free, mem, message):
    found = release_start.build_problem(machine, cpuinfo, free, mem)
    assert found == message if message is None else message in found


@pytest.mark.parametrize("applied, shipped, reason, backup_needed", [
    (None, {100}, None, False),
    (set(), {100}, None, True),
    ({100}, {100}, None, False),
    ({100}, {100, 299}, None, True),
    ({100, 299}, {100}, "schema_newer", False),
])
def test_decide_table_for_schemas(applied, shipped, reason, backup_needed):
    found = release_start.schema_problem(applied, shipped, "NAME")
    assert (found.reason if found else None) == reason
    assert release_start.needs_backup(applied, shipped) is backup_needed


def test_disk_and_memory_limits():
    assert release_start.disk_problem(2048, release_start.T_DATA_FREE_MIB) is None
    assert release_start.disk_problem(2047, release_start.T_DATA_FREE_MIB).reason == "low_disk"
    assert release_start.memory_problem(3584) is None
    assert release_start.memory_problem(3583).reason == "low_memory"
    assert release_start.mem_total_mib("MemFree: 1 kB\nMemTotal: 4096 kB\n") == 4


def test_low_memory(tmp_path, world):  # F4
    done = preflight(tmp_path, world.url, world.data, world.backups,
                     meminfo="MemTotal: 2097152 kB\n")
    assert done.returncode == 1
    (event,) = events(done)
    assert (event["event"], event["level"], event["service"]) == ("preflight_failed", "error", "ops")
    assert (event["reason"], event["observed"], event["required"]) == ("low_memory", 2048, 3584)
    assert "raise it" in done.stderr


def test_ready_database_passes_without_a_backup(tmp_path, world):
    done = preflight(tmp_path, world.url, world.data, world.backups)
    assert (done.returncode, done.stdout, done.stderr) == (0, "", "")
    assert backup.names(world.backups) == []


def test_schema_newer_names_restore(tmp_path, world):
    older = backup.backup(world.url, world.data, world.backups, "pre_upgrade")
    world.query("insert into app.schema_migrations (version, name, sha256) "
                "values (299, '0299_new.sql', 'x')")
    done = preflight(tmp_path, world.url, world.data, world.backups)
    assert done.returncode == 1
    (event,) = events(done)
    assert (event["reason"], event["observed"]) == ("schema_newer", 299)
    assert f"docker compose run --rm ops restore {older.name}" in done.stderr


def test_new_install_makes_no_backup(tmp_path, empty_db):
    done = preflight(tmp_path, empty_db, tmp_path / "data", tmp_path / "backups")
    assert (done.returncode, done.stdout) == (0, "")
    assert not (tmp_path / "backups").exists()


def test_postgres_not_ready_is_database_reason(tmp_path):
    done = preflight(tmp_path, "postgres://bstudio:x@127.0.0.1:1/bstudio", tmp_path / "data",
                     tmp_path / "backups")
    assert done.returncode == 1
    (event,) = events(done)
    assert (event["reason"], event["observed"], event["required"]) == (
        "database", "unreachable", "reachable")
    assert "x@127" not in done.stdout + done.stderr


def newer_migrations(tmp_path):
    folder = tmp_path / "migrations"
    folder.mkdir()
    for name in ("0100_schema.sql", "0299_dummy.sql"):
        (folder / name).write_text("create table app.dummy (x int);")
    return folder


def test_pending_migration_is_backed_up_first(tmp_path, world):
    done = preflight(tmp_path, world.url, world.data, world.backups,
                     migrations=newer_migrations(tmp_path))
    assert done.returncode == 0, done.stderr
    (name,) = backup.names(world.backups)
    assert name.endswith("-pre_upgrade")
    assert [e["event"] for e in events(done)] == ["backup_done"]


def test_failed_pre_upgrade_backup_migrates_nothing(tmp_path, world):
    # A role that may read what the backup lists but not dump everything: the real pg_dump fails.
    role = f"r_{uuid.uuid4().hex}"
    world.query(f"create role {role} login password 'pw'")
    try:
        world.query(f"grant usage on schema app to {role}")
        world.query(f"grant select on app.schema_migrations, app.artifacts, app.exports, "
                    f"app.structure_revisions to {role}")
        host = world.url.split("@", 1)[1]
        done = preflight(tmp_path, f"postgres://{role}:pw@{host}", world.data, world.backups,
                         migrations=newer_migrations(tmp_path))
    finally:
        world.query(f"drop owned by {role}")
        world.query(f"drop role {role}")
    assert done.returncode == 1
    failed, refused = events(done)
    assert (failed["event"], failed["code"]) == ("backup_failed", "dump_failed")
    assert set(failed) == {"ts", "level", "event", "service", "version", "trace_id", "code",
                           "fingerprint"}
    assert (refused["event"], refused["reason"], refused["observed"], refused["required"]) == (
        "preflight_failed", "backup_failed", "dump_failed", "verified backup")
    assert backup.names(world.backups) == []
    assert world.query("select to_regclass('app.dummy') is null") == [(True,)]


def test_a_meminfo_or_migrations_folder_without_content_is_an_error(tmp_path):
    with pytest.raises(ValueError):
        release_start.mem_total_mib("MemFree: 1 kB\n")
    with pytest.raises(FileNotFoundError):
        release_start.shipped_versions(tmp_path)


def test_too_little_disk_stops_the_start(tmp_path, world, capsys):
    (tmp_path / "meminfo").write_text(GOOD_MEMINFO)
    code = release_start.preflight(world.data, world.backups, tmp_path, tmp_path / "meminfo",
                                   tmp_path / "db.env", data_free_mib=1 << 40)  # no disk has it
    assert code == 1
    assert "free disk" in capsys.readouterr().err


def test_the_build_check_reads_this_machine():
    if Path("/proc/meminfo").exists():
        done = cli("--build-check")
        assert done.returncode in (0, 1) and (done.returncode == 1) == bool(done.stderr)
    else:  # outside Linux there is nothing to read, and it must not pass
        with pytest.raises(FileNotFoundError):
            release_start.main(["--build-check"])


def test_the_build_check_refuses_a_docker_with_little_memory(tmp_path):
    (tmp_path / "meminfo").write_text("MemTotal:        2000000 kB\n")
    if Path("/proc/cpuinfo").exists():
        done = cli("--build-check", "--meminfo", tmp_path / "meminfo")
        assert done.returncode == 1 and ("memory" in done.stderr or "disk" in done.stderr or "AVX2" in done.stderr)
