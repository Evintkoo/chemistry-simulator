"""The named mutants M1 to M7 of the materials engine (general mutation is tools/mutate.py).

Each mutant is one literal replacement in a temporary copy of the committed tree. It is
`caught` when `blood test` then fails on a test, `survived` when everything passes, and
`invalid` when it does not compile or fails in any other way.
"""
from __future__ import annotations

import argparse
import io
import json
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
from dataclasses import asdict, dataclass
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
MAT = "packages/materials-engine/src"


@dataclass(frozen=True)
class Mutant:
    id: str
    file: str
    find: str
    replace: str


MUTANTS = (
    Mutant("M1", f"{MAT}/lj.blood", "if r2 >= p.rc * p.rc { return (0.0, 0.0) }", ""),
    Mutant("M2", f"{MAT}/lj.blood", "(energy, f_over_r)", "(energy, -f_over_r)"),
    Mutant("M3", f"{MAT}/forces.blood", "pe.add(u)", "pe.add(2.0 * u)"),
    Mutant("M4", f"{MAT}/forces.blood", "cell.min_image(rij)", "rij"),
    Mutant("M5", "packages/blood-core/src/random.blood", "seed + stream * std.rand.SPLITMIX_GAMMA",
           "seed + 1 + stream * std.rand.SPLITMIX_GAMMA"),
    Mutant("M6", f"{MAT}/lj.blood", "g + p.du_rc / r", "g + p.du_rc"),
    Mutant("M7", f"{MAT}/neighbors.blood", "moved > half_skin", "false"),
)


class MutationError(Exception):
    """The run cannot be trusted: a bad Find string or a failing unmutated tree."""


def apply(text: str, mutant: Mutant) -> str:
    matches = text.count(mutant.find)
    if matches != 1:
        raise MutationError(f"{mutant.id}: {mutant.find!r} matches {matches} places in {mutant.file}")
    return text.replace(mutant.find, mutant.replace)


def classify(exit_code: int, report: dict) -> tuple[str, list[str]]:
    """Verdict and failed test names of one `blood --json test` run."""
    failed = sorted(c["name"] for c in report["choices"]
                    if c["observation"] and c["observation"]["stop"] == "Failed")
    if report["refusals"]:
        return "invalid", failed
    if exit_code == 0:
        return "survived", failed
    return ("caught" if failed else "invalid"), failed


def blood_binary() -> str:
    return shutil.which("blood") or os.path.expanduser("~/.blood/bin/blood")


def blood_test(root: Path, db: Path) -> tuple[str, list[str]]:
    argv = [blood_binary(), "--db", str(db), "--json", "test", "--skip-tag", "science", "--skip-tag", "timing"]
    done = subprocess.run(argv, cwd=root, capture_output=True, text=True, check=False)
    try:
        report = json.loads(done.stdout)
    except json.JSONDecodeError:
        # A tree that does not load has no report.
        return "invalid", []
    return classify(done.returncode, report)


def copy_committed(source: Path, target: Path) -> str:
    """Unpack HEAD of `source` into `target`; returns the commit."""
    def git(*args: str) -> bytes:
        return subprocess.run(["git", "-C", str(source), *args], capture_output=True, check=True).stdout

    commit = git("rev-parse", "HEAD").decode().strip()
    with tarfile.open(fileobj=io.BytesIO(git("archive", "--format=tar", commit))) as archive:
        archive.extractall(target, filter="data")
    return commit


def run_mutants(source: Path, mutants: tuple[Mutant, ...]) -> dict:
    with tempfile.TemporaryDirectory(prefix="mat-mutate-") as tmp:
        root, db = Path(tmp) / "tree", Path(tmp) / "db"
        commit = copy_committed(source, root)
        # Every Find string is checked before the first run.
        originals = {m.file: (root / m.file).read_text(encoding="utf-8") for m in mutants}
        mutated = [apply(originals[m.file], m) for m in mutants]
        verdict, failed = blood_test(root, db)
        if verdict != "survived":
            raise MutationError(f"the unmutated tree does not pass blood test: {verdict} {failed}")
        results = []
        for mutant, text in zip(mutants, mutated, strict=True):
            path = root / mutant.file
            path.write_text(text, encoding="utf-8")
            verdict, failed = blood_test(root, db)
            path.write_text(originals[mutant.file], encoding="utf-8")
            results.append({**asdict(mutant), "verdict": verdict, "failed": failed})
    return {"commit": commit, "mutants": results}


def passed(report: dict) -> bool:
    return all(r["verdict"] == "caught" for r in report["mutants"])


def main(argv: list[str] | None = None, source: Path = REPO, mutants: tuple[Mutant, ...] = MUTANTS) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(argv)
    try:
        report = run_mutants(source, mutants)
    except (MutationError, FileNotFoundError) as error:
        print(f"mat_mutate: {error}", file=sys.stderr)
        return 2
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    for r in report["mutants"]:
        print(f"{r['id']} {r['verdict']} {' '.join(r['failed'])}".rstrip())
    return 0 if passed(report) else 1


if __name__ == "__main__":
    sys.exit(main())
