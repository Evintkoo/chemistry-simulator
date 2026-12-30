"""The built `bqchem` when the disk has no room for the next line it prints (see test_mat_faults)."""
from __future__ import annotations

import hashlib
import subprocess

import pytest

from test_mat_common import REPO
from test_mat_faults import fail_each_line, request
from test_qc_basis import bqchem_path

pytestmark = pytest.mark.heavy

H2 = REPO / "fixtures" / "analytic" / "quantum" / "h2-sto3g.json"


def test_quantum_commands_fail_when_a_line_cannot_be_written(tmp_path):
    bqchem = str(bqchem_path())
    done = tmp_path / "done"
    subprocess.run([bqchem, "energy", "--config", str(H2), "--out", str(done)], check=True, capture_output=True)
    commands = {
        "validate": lambda at: [bqchem, "validate", "--config", str(H2)],
        "estimate": lambda at: [bqchem, "estimate", "--config", str(H2)],
        "energy": lambda at: [bqchem, "energy", "--config", str(H2), "--out", str(at / "out")],
        "inspect": lambda at: [bqchem, "inspect", "--run", str(done)],
        "basis": lambda at: [bqchem, "basis", "--name", "sto-3g", "--elements", "1"],
        "benchmark": lambda at: [bqchem, "benchmark", "--config", str(H2), "--repeats", "1"],
    }
    failed = {}
    for name, argv in commands.items():
        folder = tmp_path / name
        folder.mkdir()
        failed[name] = fail_each_line(folder, argv)
    assert min(failed.values()) >= 1, failed


def test_quantum_worker_fails_when_a_line_cannot_be_written(tmp_path):
    data = H2.read_bytes()
    (tmp_path / "config.json").write_bytes(data)
    bqchem = str(bqchem_path())
    failed = fail_each_line(tmp_path, lambda at: [bqchem, "worker", "--in", str(tmp_path), "--out", str(at / "out")],
                            request(hashlib.sha256(data).hexdigest()))
    assert failed >= 1
