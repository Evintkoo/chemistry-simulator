import json

import psycopg
import pytest

import backup
import release_verify
import restore


def make(world):
    return backup.backup(world.url, world.data, world.backups, "manual")


def state(world):
    return release_verify.snapshot(world.url, world.data)


def test_round_trip_into_a_database_without_the_schema(world, capsys):
    before = state(world)
    path = make(world)
    world.query("drop schema app cascade")
    world.path(world.artifact_sha).unlink()
    capsys.readouterr()
    restore.restore(path.name, world.url, world.data, world.backups)
    assert release_verify.differences(before, state(world)) == []
    assert backup.names(world.backups) == [path.name]  # no schema: nothing to save first
    event = json.loads(capsys.readouterr().out.splitlines()[-1])
    assert (event["event"], event["rows_checked"], event["files_checked"], event["mismatches"]) == (
        "restore_verified", 3, 3, 0)
    assert event["duration_ms"] >= 0


def test_pre_restore_returns_data(world):
    path = make(world)
    world.query("insert into app.projects (edition, name) values ('quantum', 'added later')")
    restore.restore(path.name, world.url, world.data, world.backups)
    assert world.query("select count(*) from app.projects") == [(1,)]
    (saved,) = [n for n in backup.names(world.backups) if n.endswith("-pre_restore")]
    restore.restore(saved, world.url, world.data, world.backups)
    assert world.query("select name from app.projects where edition = 'quantum'") == [
        ("added later",)]


def test_never_deletes_objects(world):
    path = make(world)
    extra = world.put(b"not in the backup")
    restore.restore(path.name, world.url, world.data, world.backups)
    assert world.path(extra).read_bytes() == b"not in the backup"


def bad_dump(world, path):
    with (path / "db.dump").open("ab") as file:
        file.write(b"x")


def missing_file(world, path):
    backup.object_path(path, world.artifact_sha).unlink()


def flipped_byte(world, path):  # F5
    file = backup.object_path(path, world.artifact_sha)
    data = bytearray(file.read_bytes())
    data[0] ^= 1
    file.write_bytes(data)


def unknown_format(world, path):
    manifest = json.loads((path / "manifest.json").read_text())
    (path / "manifest.json").write_text(json.dumps(manifest | {"format": 2}))


@pytest.mark.parametrize("damage", [bad_dump, missing_file, flipped_byte, unknown_format])
def test_restore_refuses(world, damage, capsys):
    path = make(world)
    world.query("insert into app.projects (edition, name) values ('quantum', 'keep me')")
    before = state(world)
    damage(world, path)
    with pytest.raises(backup.BackupError):
        restore.restore(path.name, world.url, world.data, world.backups)
    assert state(world) == before
    # Verification comes before the pre-restore backup and before any SQL.
    assert backup.names(world.backups) == [path.name]
    assert list(world.backups.glob(".restore-*")) == []


@pytest.mark.parametrize("name", ["20261230T000000Z-manual", "x.partial", "../x"])
def test_unknown_names_are_refused(world, name):
    before = state(world)
    with pytest.raises(backup.BackupError):
        restore.restore(name, world.url, world.data, world.backups)
    assert state(world) == before


def test_restore_refused_while_another_session_is_connected(world):
    path = make(world)
    with psycopg.connect(world.url, autocommit=True) as app:
        app.execute("select 1")
        with pytest.raises(backup.BackupError) as raised:
            restore.restore(path.name, world.url, world.data, world.backups)
    assert raised.value.code == "in_use"
    assert backup.names(world.backups) == [path.name]


def test_failed_sql_leaves_database(world, tmp_path):
    before = state(world)
    script = tmp_path / "bad.sql"
    script.write_text("create schema app;\ncreate table app.t (x int);\nselect 1/0;\n")
    with pytest.raises(backup.BackupError) as raised:
        restore.apply_sql(world.url, script)
    assert raised.value.code == "restore_failed"
    assert state(world) == before
