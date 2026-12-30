"""check_traps.py with the real Blood compiler."""
from __future__ import annotations

import shutil
from pathlib import Path

import pytest

import check_traps

REPO = Path(__file__).resolve().parents[2]


def copy_root(into: Path) -> Path:
    for folder in ("packages/blood-core", "tools/testdata/traps"):
        shutil.copytree(REPO / folder, into / folder)
    for name in ("workspace.blood", "package.lock"):
        shutil.copy(REPO / name, into / name)
    return into


@pytest.mark.heavy
@pytest.mark.parametrize("package", sorted(check_traps.MEMBERS))
def test_the_traps_of_each_package_hold(package):
    assert check_traps.main([package]) == 0


@pytest.mark.heavy
def test_a_contract_that_is_gone_fails_the_check(tmp_path, capsys):
    root = copy_root(tmp_path)
    matrix = root / "packages/blood-core/src/matrix.blood"
    text = matrix.read_text()
    contract = "-> f64 requires i < m.rows && j < m.cols {"
    assert text.count(contract) == 1
    matrix.write_text(text.replace(contract, "-> f64 {"))
    assert check_traps.main(["blood-core", "--root", str(root)]) == 1
    assert "did not pass" in capsys.readouterr().err


def test_an_unknown_package_is_a_usage_error():
    with pytest.raises(SystemExit) as stop:
        check_traps.main(["materials-engine"])
    assert stop.value.code == 2
