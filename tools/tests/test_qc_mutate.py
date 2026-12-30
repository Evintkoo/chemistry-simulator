"""The mutation tool on a tiny temporary tree, and its mutant table against this tree."""

from __future__ import annotations

import subprocess
from pathlib import Path

import pytest

import qc_mutate

REPO = Path(__file__).resolve().parents[2]


def tiny_tree(tmp_path: Path) -> Path:
    tree = tmp_path / "tree"
    tree.mkdir()
    (tree / "mod.py").write_text("X = 1\nY = 2\nTWICE = 'a' 'a'\n", encoding="utf-8")
    (tree / "test_mod.py").write_text("import mod\n\ndef test_x():\n    assert mod.X == 1\n",
                                      encoding="utf-8")
    return tree


def mutant(old: str, new: str) -> qc_mutate.Mutant:
    return qc_mutate.Mutant("T1", "mod.py", old, new, (("test_mod.py", "test_x"),))


def test_replacement_matching_nothing_is_error(tmp_path):
    with pytest.raises(qc_mutate.MutationError, match="0 times"):
        qc_mutate.judge(tiny_tree(tmp_path), mutant("Z = 3", "Z = 4"))


def test_replacement_matching_twice_is_error(tmp_path):
    with pytest.raises(qc_mutate.MutationError, match="2 times"):
        qc_mutate.judge(tiny_tree(tmp_path), mutant("'a'", "'b'"))


def test_passing_test_is_not_caught(tmp_path):
    tree = tiny_tree(tmp_path)
    assert qc_mutate.judge(tree, mutant("Y = 2", "Y = 3"))["caught"] is False
    assert qc_mutate.judge(tree, mutant("X = 1", "X = 5"))["caught"] is True
    assert (tree / "mod.py").read_text(encoding="utf-8").startswith("X = 1\nY = 2\n")


def test_a_test_that_already_fails_is_error(tmp_path):
    tree = tiny_tree(tmp_path)
    (tree / "mod.py").write_text("X = 2\nY = 2\n", encoding="utf-8")
    with pytest.raises(qc_mutate.MutationError, match="without the mutant"):
        qc_mutate.judge(tree, mutant("Y = 2", "Y = 3"))


def test_a_missing_test_is_error(tmp_path):
    tree = tiny_tree(tmp_path)
    with pytest.raises(qc_mutate.MutationError, match="did not run"):
        qc_mutate.run_test(tree, "test_mod.py", "test_absent")


def test_every_mutant_applies_to_this_tree():
    assert [m.id for m in qc_mutate.MUTANTS] == [f"M{i}" for i in range(1, 11)]
    for item in qc_mutate.MUTANTS:
        text = (REPO / item.path).read_text(encoding="utf-8")
        assert qc_mutate.apply(text, item) != text
        for test_file, name in item.tests:
            source = (REPO / test_file).read_text(encoding="utf-8")
            assert f'test "{name}"' in source or f"def {name}(" in source, name


def test_copy_holds_the_committed_tree_only(tmp_path):
    repo = tmp_path / "repo"
    repo.mkdir()
    (repo / "a.txt").write_text("committed", encoding="utf-8")
    for args in (["init", "-q"], ["add", "a.txt"],
                 ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "a"]):
        subprocess.run(["git", *args], cwd=repo, check=True)
    (repo / "a.txt").write_text("edited", encoding="utf-8")
    commit = qc_mutate.copy_committed(repo, tmp_path / "copy")
    assert len(commit) == 40
    assert (tmp_path / "copy" / "a.txt").read_text(encoding="utf-8") == "committed"
