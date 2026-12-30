import json
import threading

import psycopg
import pytest

import backup
import restore


def events(out: str) -> list[dict]:
    return [json.loads(line) for line in out.splitlines() if line.startswith('{"ts"')]


def make(world, on_step=lambda name: None):
    return backup.backup(world.url, world.data, world.backups, "manual", on_step)


def test_backup_holds_dump_every_file_and_manifest(world, capsys):
    path = make(world)
    manifest = backup.verify(path)
    assert backup.NAME.match(path.name)
    assert {f["sha256"] for f in manifest["files"]} == {
        world.artifact_sha, world.original_sha, world.export_sha}
    assert (manifest["format"], manifest["kind"], manifest["corrupt"]) == (1, "manual", [])
    assert manifest["schema_version"] == max(
        v for (v,) in world.query("select version from app.schema_migrations"))
    (done,) = events(capsys.readouterr().out)
    assert (done["level"], done["event"], done["service"]) == ("info", "backup_done", "ops")
    assert (done["kind"], done["files"], done["corrupt_count"]) == ("manual", 3, 0)
    assert done["bytes"] == 9000 + 16 + 13
    assert done["duration_ms"] >= 0


def test_manifest_written_last(world):
    seen = []

    def look(step):
        partials = list(world.backups.glob("*.partial"))
        seen.append((step, len(partials), (partials[0] / "manifest.json").exists(),
                     backup.names(world.backups)))

    path = make(world, look)
    assert seen == [(step, 1, False, []) for step in ("listed", "dumped", "copying")]
    assert backup.names(world.backups) == [path.name]
    assert list(world.backups.glob("*.partial")) == []


@pytest.mark.parametrize("name", ["../x", "..", "20261230T000000Z-manual.partial",
                                  "20261230T000000Z-other", "a/20261230T000000Z-manual", ""])
def test_name_pattern_rejects_traversal(world, name):
    with pytest.raises(backup.BackupError) as raised:
        backup.delete(world.backups, name)
    assert raised.value.code == "name"
    assert world.backups.is_dir()


def test_low_space_refused(world, capsys):
    # A sparse file larger than the free space: real sizes, no real bytes.
    import shutil
    with world.path(world.artifact_sha).open("r+b") as file:
        file.truncate(shutil.disk_usage(world.backups).free)
    with pytest.raises(backup.BackupError) as raised:
        make(world)
    assert raised.value.code == "low_space"
    assert list(world.backups.iterdir()) == []
    (failed,) = events(capsys.readouterr().out)
    assert (failed["event"], failed["level"], failed["code"]) == ("backup_failed", "error",
                                                                  "low_space")
    assert len(failed["fingerprint"]) == 12


@pytest.mark.parametrize("damage, code", [
    (lambda path: path.write_bytes(b"flipped"), "digest_mismatch"),
    (lambda path: path.unlink(), "missing_object"),
])
def test_unflagged_mismatch_or_missing_object_fails(world, damage, code):
    damage(world.path(world.artifact_sha))
    with pytest.raises(backup.BackupError) as raised:
        make(world)
    assert raised.value.code == code
    assert backup.names(world.backups) == []
    assert list(world.backups.iterdir()) == []


def test_flagged_corrupt_still_backs_up(world):
    world.path(world.artifact_sha).write_bytes(b"flipped")
    world.query("update app.artifacts set corrupt_at = clock_timestamp()")
    manifest = backup.verify(make(world))
    assert manifest["corrupt"] == [world.artifact_sha]
    assert len(manifest["files"]) == 3


def test_backup_during_commits_matches_its_own_dump(world):
    def commit(step):
        if step == "listed":
            world.add_artifact(b"finished while paused", "late.bsar")

    path = make(world, commit)
    assert len(backup.verify(path)["files"]) == 3
    restore.restore(path.name, world.url, world.data, world.backups)
    assert world.query("select name from app.artifacts") == [("positions.bsar",)]


def test_backup_during_sweep_holds_the_store(world):
    held = []

    def sweep(step):
        with psycopg.connect(world.url) as conn:  # the sweep's own first statement
            held.append(conn.execute("select pg_try_advisory_xact_lock(42001, 3)").fetchone()[0])

    make(world, sweep)
    assert held == [False, False, False]
    sweep("after")
    assert held[-1] is True


def test_partial_directory_never_listed(world):
    stop = threading.Event()

    def die(step):
        if step == "copying":
            stop.set()
            raise KeyboardInterrupt  # as a killed process: no cleanup handler for BaseException

    with pytest.raises(KeyboardInterrupt):
        make(world, die)
    assert stop.is_set()
    assert len(list(world.backups.glob("*.partial"))) == 1
    assert backup.names(world.backups) == []


def test_ops_list_verify_delete(world, capsys, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", world.url)
    dirs = ["--data", str(world.data), "--backups", str(world.backups)]
    first, second = make(world), make(world)
    backup.object_path(second, world.original_sha).write_bytes(b"flipped")
    capsys.readouterr()
    assert backup.main(["list", *dirs]) == 0
    assert capsys.readouterr().out.split() == [first.name, second.name]
    assert backup.main(["verify", first.name, *dirs]) == 0
    assert backup.main(["verify", second.name, *dirs]) == 1
    assert world.original_sha in capsys.readouterr().err
    assert backup.main(["delete", "../data", *dirs]) == 1
    assert world.data.is_dir()
    assert backup.main(["delete", second.name, *dirs]) == 0
    assert backup.names(world.backups) == [first.name]


def test_pg_env_keeps_the_password_out_of_arguments():
    env = backup.pg_env("postgres://u:se-cret@h:5433/d")
    assert (env["PGHOST"], env["PGPORT"], env["PGUSER"], env["PGPASSWORD"], env["PGDATABASE"]) == (
        "h", "5433", "u", "se-cret", "d")
