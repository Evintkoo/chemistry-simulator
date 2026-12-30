import json
import math
import subprocess
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from oracle import lj_total, periodic_distance, rdf  # noqa: E402

BOX = [10.0, 10.0, 10.0]


def test_two_atoms_at_the_minimum():
    r = 2 ** (1 / 6)
    assert lj_total([[0, 0, 0], [r, 0, 0]], BOX, 5.0, "truncate") == pytest.approx(-1.0, abs=1e-12)
    assert lj_total([0, 0, 0, r, 0, 0], BOX, 5.0, "truncate") == pytest.approx(-1.0, abs=1e-12)


def test_force_shift_vanishes_at_the_cutoff():
    assert lj_total([[0, 0, 0], [2.5, 0, 0]], BOX, 2.5, "force_shift") == pytest.approx(0.0, abs=1e-15)


def test_periodic_distance_crosses_the_boundary():
    assert periodic_distance([0.1, 0, 0], [9.9, 0, 0], BOX) == pytest.approx(0.2, abs=1e-12)


def test_two_atom_rdf_fills_one_bin():
    g = rdf([[[0, 0, 0], [1.25, 0, 0]]], BOX, 10, 5.0)
    expected = 2 * 1 * 1000.0 / (1 * 2 * 1 * (4 * math.pi / 3) * (3**3 - 2**3) * 0.5**3)
    assert g == pytest.approx([0, 0, expected, 0, 0, 0, 0, 0, 0, 0], rel=1e-12)


def test_cli_reads_stdin_and_refuses_unknown_names():
    script = str(Path(__file__).resolve().parent / "oracle.py")
    args = ["periodic_distance", "[0,0,0]", "[1,0,0]", "[10,10,10]"]
    done = subprocess.run([sys.executable, "-I", script], input=json.dumps(args), capture_output=True, text=True, check=True)
    assert json.loads(done.stdout) == 1.0
    assert subprocess.run([sys.executable, "-I", script, "nothing"], capture_output=True).returncode == 2
