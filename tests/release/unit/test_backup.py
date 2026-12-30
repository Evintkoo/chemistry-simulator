import json
import os
import subprocess
import sys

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
    assert (manifest["format"], manifest["kind"], manifest["damaged"]) == (1, "manual", [])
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
    assert [p.name for p in world.backups.iterdir()] == [".lock"]
    (failed,) = events(capsys.readouterr().out)
    assert (failed["event"], failed["level"], failed["code"]) == ("backup_failed", "error",
                                                                  "low_space")
    assert len(failed["fingerprint"]) == 12


def test_flagged_and_damaged_is_listed_as_damaged(world):
    world.path(world.artifact_sha).write_bytes(b"flipped")
    world.query("update app.artifacts set corrupt_at = clock_timestamp()")
    manifest = backup.verify(make(world))
    assert [(d["sha256"], d["problem"]) for d in manifest["damaged"]] == [
        (world.artifact_sha, "changed")]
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


def test_the_url_comes_from_the_environment_or_the_secret_file(tmp_path, monkeypatch):
    env_file = tmp_path / "db.env"
    env_file.write_text("OTHER=1\nDATABASE_URL=postgres://a@b/c\n")
    monkeypatch.delenv("DATABASE_URL")
    assert backup.database_url(env_file) == "postgres://a@b/c"
    env_file.write_text("OTHER=1\n")
    with pytest.raises(backup.BackupError) as raised:
        backup.database_url(env_file)
    assert raised.value.code == "database"


def test_an_unknown_kind_and_an_unreachable_database_are_refused(world, capsys):
    with pytest.raises(backup.BackupError) as raised:
        backup.backup(world.url, world.data, world.backups, "weekly")
    assert raised.value.code == "name"
    nowhere = "postgres://bstudio@127.0.0.1:1/postgres"
    with pytest.raises(backup.BackupError) as raised:
        backup.backup(nowhere, world.data, world.backups, "manual")
    assert raised.value.code == "OperationalError"
    assert backup.names(world.backups) == []
    assert events(capsys.readouterr().out)[-1]["event"] == "backup_failed"


def test_a_database_without_the_schema_is_backed_up_and_restored(empty_db, tmp_path):
    data, backups = tmp_path / "data", tmp_path / "backups"
    data.mkdir()  # /data is a volume, so it is always there
    path = backup.backup(empty_db, data, backups, "manual")
    manifest = backup.verify(path)
    assert (manifest["schema_version"], manifest["files"]) == (0, [])
    assert restore.restore(path.name, empty_db, data, backups) == []
    assert (data / "objects").is_dir()


def test_a_stored_file_that_cannot_be_read_is_listed(world):
    target = world.path(world.artifact_sha)
    if os.geteuid() == 0:  # root reads through any mode; this file gives EIO instead
        target.unlink()
        target.symlink_to("/proc/self/mem")
    else:
        target.chmod(0)
    manifest = backup.verify(make(world))
    assert [(d["sha256"], d["problem"]) for d in manifest["damaged"]] == [
        (world.artifact_sha, "unreadable")]
    assert backup.readable_digest(target) is None


def test_only_a_missing_or_unreadable_file_is_no_digest(tmp_path):
    assert backup.readable_digest(tmp_path / "absent") is None
    with pytest.raises(IsADirectoryError):
        backup.readable_digest(tmp_path)


@pytest.mark.parametrize("manifest, code", [
    ("{", "manifest"),
    ('{"format": 1}', "manifest"),
    (None, "manifest"),
])
def test_a_manifest_that_cannot_be_trusted_is_refused(world, manifest, code):
    path = make(world)
    text = path / "manifest.json"
    if manifest is None:  # a digest that would leave the backup folder
        good = json.loads(text.read_text())
        good["files"][0]["sha256"] = "../../x"
        manifest = json.dumps(good)
    text.write_text(manifest)
    with pytest.raises(backup.BackupError) as raised:
        backup.verify(path)
    assert raised.value.code == code


@pytest.mark.parametrize("args", [["list", "extra"], ["verify"]])
def test_a_command_takes_a_name_exactly_when_it_needs_one(args):
    done = subprocess.run([sys.executable, backup.__file__, *args], capture_output=True,
                          encoding="utf-8")
    assert done.returncode == 2
    assert "backup name" in done.stderr
