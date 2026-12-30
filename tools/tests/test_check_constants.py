"""One changed digit in any of the three places makes the check fail."""
from __future__ import annotations

import sys
import subprocess
from pathlib import Path

import pytest

import check_constants

REPO = Path(__file__).resolve().parents[2]
BOHR_ROW = "Bohr radius" + " " * 49 + "5.291 772 109 "
PATHS = (check_constants.JSON_PATH, check_constants.BLOOD_PATH, check_constants.CODATA_PATH)


def copy_tree(root: Path) -> None:
    for name in PATHS:
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_bytes((REPO / name).read_bytes())


def test_unchanged_passes(tmp_path: Path) -> None:
    copy_tree(tmp_path)
    assert check_constants.main(["--root", str(tmp_path)]) == 0


@pytest.mark.parametrize(
    ("name", "old", "new"),
    [
        (check_constants.BLOOD_PATH, "0.529177210903", "0.529177210904"),
        (check_constants.JSON_PATH, "0.529177210903", "0.529177210904"),
        (check_constants.CODATA_PATH, BOHR_ROW + "03 e-11", BOHR_ROW + "04 e-11"),
        (check_constants.BLOOD_PATH, "4.3597447222071e-18", "4.3597447222072e-18"),
    ],
)
def test_changed_value_fails(tmp_path: Path, name: str, old: str, new: str) -> None:
    copy_tree(tmp_path)
    text = (tmp_path / name).read_text(encoding="utf-8")
    assert text.count(old) == 1
    (tmp_path / name).write_text(text.replace(old, new), encoding="utf-8")
    assert check_constants.main(["--root", str(tmp_path)]) == 1


def test_missing_constant_is_an_error(tmp_path: Path) -> None:
    copy_tree(tmp_path)
    path = tmp_path / check_constants.BLOOD_PATH
    path.write_text(path.read_text(encoding="utf-8").replace("HARTREE_J", "OTHER"), encoding="utf-8")
    with pytest.raises(ValueError, match="HARTREE_J"):
        check_constants.main(["--root", str(tmp_path)])


def test_a_row_that_is_listed_twice_is_an_error(tmp_path: Path) -> None:
    copy_tree(tmp_path)
    path = tmp_path / check_constants.CODATA_PATH
    text = path.read_text(encoding="utf-8")
    row = next(line for line in text.splitlines() if line.startswith("Bohr radius "))
    path.write_text(f"{text}\n{row}\n", encoding="utf-8")
    with pytest.raises(ValueError, match="found 2"):
        check_constants.main(["--root", str(tmp_path)])


def test_the_script_passes_on_this_checkout() -> None:
    script = REPO / "tools" / "check_constants.py"
    assert subprocess.run([sys.executable, str(script)], check=False).returncode == 0
