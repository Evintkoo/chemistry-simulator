import ast
import copy
from pathlib import Path

import pytest

import release_verify

TOOL = Path(release_verify.__file__)


def test_imports_nothing_from_backup():
    tree = ast.parse(TOOL.read_text(encoding="utf-8"))
    imported = {a.name for node in ast.walk(tree) if isinstance(node, ast.Import)
                for a in node.names}
    imported |= {node.module for node in ast.walk(tree) if isinstance(node, ast.ImportFrom)}
    assert imported == {"__future__", "argparse", "hashlib", "json", "os", "sys", "pathlib",
                        "psycopg"}


def shot(world):
    return release_verify.snapshot(world.url, world.data)


def test_same_data_is_equal(world):
    assert release_verify.differences(shot(world), shot(world)) == []
    assert shot(world)["tables"]["artifacts"]["rows"] == 1
    assert len(shot(world)["files"]) == 3


def test_one_changed_value_differs(world):  # F12
    before = shot(world)
    world.query("update app.projects set name = 'q'")
    assert release_verify.differences(before, shot(world)) == ["table projects differs"]


@pytest.mark.parametrize("change, problem", [
    (lambda s, sha: s["tables"].pop("drafts"), "table drafts is in only one snapshot"),
    (lambda s, sha: s["tables"]["artifacts"].update(rows=0), "table artifacts differs"),
    (lambda s, sha: s["files"].update({sha: "0" * 64}), "differs"),
    (lambda s, sha: s["files"].pop(sha), "is in only one snapshot"),
])
def test_compare_refuses(world, change, problem, tmp_path):
    before = shot(world)
    after = copy.deepcopy(before)
    change(after, world.artifact_sha)
    assert any(problem in p for p in release_verify.differences(before, after))


def test_two_empty_snapshots_are_not_equal(tmp_path, empty_db):
    empty = release_verify.snapshot(empty_db, tmp_path)
    assert release_verify.differences(empty, empty) == [
        "the first snapshot is empty", "the second snapshot is empty"]


def test_cli_exit_codes(world, tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", world.url)
    a, b = tmp_path / "a.json", tmp_path / "b.json"
    assert release_verify.main(["snapshot", "--out", str(a), "--data", str(world.data)]) == 0
    world.path(world.artifact_sha).write_bytes(b"changed")
    assert release_verify.main(["snapshot", "--out", str(b), "--data", str(world.data)]) == 0
    assert release_verify.main(["compare", str(a), str(a)]) == 0
    assert release_verify.main(["compare", str(a), str(b)]) == 1
