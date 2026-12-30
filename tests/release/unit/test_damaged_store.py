"""A store with a lost or damaged file must still be restorable, backed up and upgradable."""
import json
import os
import signal
import subprocess
import sys
import time

import psycopg
import pytest

import backup
import release_start
import restore

WARNING = 3


def delete_file(path):
    path.unlink()


def flip_byte(path):
    data = bytearray(path.read_bytes())
    data[0] ^= 1
    path.write_bytes(data)


DAMAGE = pytest.mark.parametrize("damage, problem", [(delete_file, "missing"),
                                                     (flip_byte, "changed")])
KINDS = pytest.mark.parametrize("kind, label", [("artifact_sha", "artifact positions.bsar"),
                                                ("original_sha", "uploaded original")])


def make(world):
    return backup.backup(world.url, world.data, world.backups, "manual")


def cli(world, monkeypatch, *args):
    monkeypatch.setenv("DATABASE_URL", world.url)
    return backup.main([*args, "--data", str(world.data), "--backups", str(world.backups)])


@DAMAGE
@KINDS
def test_restore_repairs_a_damaged_store(world, monkeypatch, capsys, damage, problem, kind, label):
    good = make(world)
    sha = getattr(world, kind)
    content = world.path(sha).read_bytes()
    damage(world.path(sha))
    assert cli(world, monkeypatch, "restore", good.name) == 0
    assert world.path(sha).read_bytes() == content
    output = capsys.readouterr()
    assert sha in output.err and label in output.err and problem in output.err
    (safety,) = [n for n in backup.names(world.backups) if n.endswith("-pre_restore")]
    assert cli(world, monkeypatch, "verify", safety) == WARNING
    assert cli(world, monkeypatch, "verify", good.name) == 0


@DAMAGE
@KINDS
def test_backup_of_a_damaged_store_completes_and_says_so(world, monkeypatch, capsys, damage,
                                                         problem, kind, label):
    good = make(world)
    sha = getattr(world, kind)
    damage(world.path(sha))
    capsys.readouterr()
    assert cli(world, monkeypatch, "backup") == WARNING
    output = capsys.readouterr()
    name = output.out.strip().splitlines()[-1]
    (done,) = [json.loads(line) for line in output.out.splitlines() if line.startswith("{")]
    assert (done["event"], done["level"], done["corrupt_count"]) == ("backup_done", "warn", 1)
    (listed,) = json.loads((world.backups / name / "manifest.json").read_text())["damaged"]
    assert (listed["sha256"], listed["problem"]) == (sha, problem)
    assert listed["name"].startswith(label)
    for text in (output.err,):
        assert sha in text and listed["name"] in text and "INCOMPLETE" in text
    assert cli(world, monkeypatch, "verify", name) == WARNING
    output = capsys.readouterr()
    assert sha in output.err and listed["name"] in output.err
    assert "is complete" not in output.out + output.err
    assert backup.verify(world.backups / good.name)["damaged"] == []


def test_a_damaged_copy_never_replaces_a_good_file(world):
    content = world.path(world.artifact_sha).read_bytes()
    flip_byte(world.path(world.artifact_sha))
    incomplete = make(world)
    world.path(world.artifact_sha).write_bytes(content)
    assert restore.restore(incomplete.name, world.url, world.data, world.backups) == []
    assert world.path(world.artifact_sha).read_bytes() == content


def test_restoring_an_incomplete_backup_keeps_what_it_has_and_says_what_is_wrong(world):
    content = world.path(world.artifact_sha).read_bytes()
    flip_byte(world.path(world.artifact_sha))
    damaged_bytes = world.path(world.artifact_sha).read_bytes()
    world.path(world.original_sha).unlink()
    incomplete = make(world)
    world.path(world.artifact_sha).unlink()
    left = restore.restore(incomplete.name, world.url, world.data, world.backups)
    assert sorted((d["sha256"], d["problem"]) for d in left) == sorted(
        [(world.artifact_sha, "changed"), (world.original_sha, "missing")])
    assert world.path(world.artifact_sha).read_bytes() == damaged_bytes != content


def test_rot_inside_an_incomplete_backup_is_still_found(world):
    flip_byte(world.path(world.artifact_sha))
    incomplete = make(world)
    flip_byte(backup.object_path(incomplete, world.artifact_sha))  # now it matches the name again
    with pytest.raises(backup.BackupError) as raised:
        backup.verify(incomplete)
    assert raised.value.code == "digest_mismatch"


@DAMAGE
def test_upgrade_goes_on_with_a_warning(world, tmp_path, capsys, damage, problem):
    damage(world.path(world.original_sha))
    migrations = tmp_path / "migrations"
    migrations.mkdir()
    for name in ("0100_schema.sql", "0299_dummy.sql"):
        (migrations / name).write_text("select 1;")
    (tmp_path / "meminfo").write_text("MemTotal: 8000000 kB\n")
    (tmp_path / "db.env").write_text(f"DATABASE_URL={world.url}\n")
    saved = os.environ.pop("DATABASE_URL")
    try:
        code = release_start.preflight(world.data, world.backups, migrations,
                                       tmp_path / "meminfo", tmp_path / "db.env")
    finally:
        os.environ["DATABASE_URL"] = saved
    assert code == 0
    error = capsys.readouterr().err
    assert "WARNING" in error and world.original_sha in error and problem in error
    assert [n for n in backup.names(world.backups) if n.endswith("-pre_upgrade")]


def test_a_backup_written_without_the_list_is_still_restorable(world):
    good = make(world)
    manifest = json.loads((good / "manifest.json").read_text())
    del manifest["damaged"]
    (good / "manifest.json").write_text(json.dumps(manifest | {"corrupt": []}))
    content = world.path(world.artifact_sha).read_bytes()
    world.path(world.artifact_sha).unlink()
    assert restore.restore(good.name, world.url, world.data, world.backups) == []
    assert world.path(world.artifact_sha).read_bytes() == content


# Runs a real backup in its own process and stops it at the copying step.
HELD = """
import sys, time
from pathlib import Path
sys.path.insert(0, sys.argv[1])
import backup
def hold(step):
    if step == "copying":
        print("held", flush=True)
        time.sleep(60)
backup.stop_on_signals()
backup.backup(sys.argv[2], Path(sys.argv[3]), Path(sys.argv[4]), "manual", hold)
"""


def held_backup(world):
    child = subprocess.Popen([sys.executable, "-c", HELD, os.path.dirname(backup.__file__),
                              world.url, str(world.data), str(world.backups)],
                             stdout=subprocess.PIPE, encoding="utf-8")
    for line in child.stdout:
        if line.strip() == "held":
            return child
    raise AssertionError("the backup ended before it was held")


def partials(world):
    return list(world.backups.glob("*.partial"))


def wait_for_database(world):
    """The server notices a killed client a moment later."""
    deadline = time.monotonic() + 10
    while restore.other_sessions(world.url):
        assert time.monotonic() < deadline
        time.sleep(0.05)


@pytest.mark.parametrize("sig", [signal.SIGTERM, signal.SIGINT])
def test_a_signalled_backup_removes_its_partial(world, sig):
    child = held_backup(world)
    child.send_signal(sig)
    assert child.wait(timeout=20) != 0
    assert partials(world) == []
    assert backup.names(world.backups) == []


def test_partial_directory_never_listed_and_removed_by_the_next_backup(world):
    good = make(world)
    child = held_backup(world)
    child.kill()
    child.wait(timeout=20)
    (stale,) = partials(world)
    script = world.backups / ".restore-0.sql"
    script.write_text("x")
    assert backup.names(world.backups) == [good.name]
    wait_for_database(world)
    second = make(world)
    assert not stale.exists() and not script.exists()
    assert backup.names(world.backups) == [good.name, second.name]
    assert backup.verify(good)["damaged"] == []


def test_a_running_backup_is_not_taken_for_a_stale_one(world):
    child = held_backup(world)
    try:
        (running,) = partials(world)
        make(world)
        assert running.exists()
    finally:
        child.kill()
        child.wait(timeout=20)
