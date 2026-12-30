"""The named mutants M1 to M10 of plan 03: each one edit must make its test fail.

    qc_mutate.py --out FILE

Works on a copy of the committed tree, never on the checkout. A named test must pass on the
unchanged copy first, so that a test that is already broken cannot count as catching a mutant.
General mutation is tools/mutate.py (plan 10).
"""

from __future__ import annotations

import argparse
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from dataclasses import dataclass
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
ENGINE = "packages/quantum-engine/src"
SCF = f"{ENGINE}/scf_tests.blood"
PYSCF = f"{ENGINE}/pyscf_ref_tests.blood"
BLOOD_TIMEOUT_S = 1200


class MutationError(Exception):
    """A mutant that cannot be applied, or a test that cannot judge it."""


@dataclass(frozen=True)
class Mutant:
    id: str
    path: str
    old: str
    new: str
    tests: tuple[tuple[str, str], ...]  # (test file, test name)


MUTANTS = (
    Mutant("M1", f"{ENGINE}/fock.blood", "- 0.5 * k.data[i]", "- 1.0 * k.data[i]",
           ((SCF, "h2_energy_closed_form"), (PYSCF, "energies_match_pyscf"))),
    Mutant("M2", f"{ENGINE}/scf.blood", "qc.fock.electronic_energy(p, h, f) + e_nuc",
           "qc.fock.electronic_energy(p, h, f)", ((SCF, "h2_energy_closed_form"),)),
    Mutant("M3", f"{ENGINE}/fock.blood", "for k in 0..n_occ {", "for k in 0..(n_occ + 1) {",
           ((SCF, "converged_gates_hold"),)),
    Mutant("M4", f"{ENGINE}/eri.blood", "+ p.get(q[1], q[3]) * v", "+ p.get(q[2], q[3]) * v",
           ((f"{ENGINE}/eri_tests.blood", "jk_identical_across_providers"),)),
    Mutant("M5", f"{ENGINE}/basis.blood",
           " * std.f64.pow(4.0 * alpha, 0.5 * l.to_f64())", "",
           ((PYSCF, "one_electron_matches_pyscf"),)),
    Mutant("M6", f"{ENGINE}/basis.blood", "let scale = 1.0 / overlap.sqrt()",
           "let scale = 1.0f64",
           ((f"{ENGINE}/basis_tests.blood", "contraction_renormalized"),)),
    Mutant("M7", "tools/qc_experiments.py",
           '"charge": 0, "angstrom": r,\n                        "atoms": [atom(1, [0.0, 0.0, 0.0]), atom(1, [0.0, 0.0, cases.bohr(r)])]',
           '"charge": 0, "angstrom": r,\n                        "atoms": [atom(1, [0.0, 0.0, 0.0]), atom(1, [0.0, 0.0, r])]',
           (("tools/tests/test_qc_experiments.py", "test_angstrom_conversion"),)),
    Mutant("M8", f"{ENGINE}/scf.blood", "converged: done,", "converged: true,",
           ((SCF, "max_iterations_one_is_nonconverged"),)),
    Mutant("M9", f"{ENGINE}/basis.blood",
           "[[1u64, 0u64, 0u64], [0u64, 1u64, 0u64], [0u64, 0u64, 1u64]]",
           "[[1u64, 0u64, 0u64], [0u64, 0u64, 1u64], [0u64, 1u64, 0u64]]",
           ((PYSCF, "one_electron_matches_pyscf"),)),
    Mutant("M10", f"{ENGINE}/eri.blood", "if (s + w + z) % 2 == 0 { 1.0 } else { -1.0 }", "1.0",
           ((f"{ENGINE}/eri_tests.blood", "p_eri_matches_s_derivatives"),)),
)


def apply(text: str, mutant: Mutant) -> str:
    count = text.count(mutant.old)
    if count != 1:
        raise MutationError(f"{mutant.id}: {mutant.old!r} occurs {count} times in {mutant.path}")
    return text.replace(mutant.old, mutant.new)


def run_test(tree: Path, test_file: str, name: str) -> str:
    """`pass` or `fail`. Anything else (no such test, a refused build) is an error."""
    if test_file.endswith(".py"):
        done = subprocess.run(
            [sys.executable, "-m", "pytest", "-p", "no:cacheprovider", "-q",
             f"{test_file}::{name}"],
            cwd=tree, capture_output=True, text=True, check=False,
            env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"})
        verdict = {0: "pass", 1: "fail"}.get(done.returncode)
    else:
        blood = shutil.which("blood") or str(Path.home() / ".blood" / "bin" / "blood")
        done = subprocess.run(
            [blood, "--db", str(tree.parent / "blood-db"), "test", test_file, "-k", name],
            cwd=tree, capture_output=True, text=True, check=False, timeout=BLOOD_TIMEOUT_S)
        counts = dict(re.findall(r"(executed|failed|refused)=(\d+)", done.stdout + done.stderr))
        verdict = None
        if counts.get("executed", "0") != "0" and counts.get("refused") == "0":
            verdict = "fail" if counts.get("failed") != "0" else "pass"
    if verdict is None:
        raise MutationError(f"{name} did not run:\n{(done.stdout + done.stderr)[-2000:]}")
    return verdict


def judge(tree: Path, mutant: Mutant) -> dict:
    """Apply the mutant to `tree`, run its tests, and restore the file."""
    path = tree / mutant.path
    original = path.read_text(encoding="utf-8")
    changed = apply(original, mutant)
    for test_file, name in mutant.tests:
        if run_test(tree, test_file, name) != "pass":
            raise MutationError(f"{mutant.id}: {name} fails without the mutant")
    path.write_text(changed, encoding="utf-8")
    try:
        results = {name: run_test(tree, test_file, name) for test_file, name in mutant.tests}
    finally:
        path.write_text(original, encoding="utf-8")
    return {"mutant": mutant.id, "path": mutant.path, "tests": results,
            "caught": all(v == "fail" for v in results.values())}


def copy_committed(repo: Path, target: Path) -> str:
    """Extract HEAD into `target` and return the commit."""
    commit = subprocess.run(["git", "rev-parse", "HEAD"], cwd=repo, capture_output=True,
                            text=True, check=True).stdout.strip()
    archive = subprocess.run(["git", "archive", "--format=tar", commit], cwd=repo,
                             capture_output=True, check=True).stdout
    with tarfile.open(fileobj=io.BytesIO(archive)) as tar:
        tar.extractall(target, filter="data")
    return commit


def write_build_info(tree: Path, commit: str) -> None:
    """The generated, ignored files without which the workspace does not load."""
    subprocess.run([sys.executable, str(tree / "tools" / "build.py"), "--info-only", "--git",
                    commit], cwd=tree, check=True)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    out = parser.parse_args(argv).out
    with tempfile.TemporaryDirectory(prefix="qc-mutate-") as folder:
        tree = Path(folder) / "tree"
        commit = copy_committed(REPO, tree)
        write_build_info(tree, commit)
        rows = []
        try:
            for mutant in MUTANTS:
                rows.append(judge(tree, mutant))
                print(f"{mutant.id}: {'caught' if rows[-1]['caught'] else 'SURVIVED'}")
        except MutationError as error:
            print(f"qc_mutate: {error}", file=sys.stderr)
            return 1
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"commit": commit, "mutants": rows}, indent=1) + "\n",
                   encoding="utf-8")
    return 0 if all(r["caught"] for r in rows) else 1


if __name__ == "__main__":
    sys.exit(main())
