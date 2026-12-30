"""The plan 03 gates as C6 evidence rows.

    qc_gates.py --bin PATH --out DIR [--test-report FILE]

Writes DIR/gates.json. Needs a clean tree. Never starts a container: every external reference is
a committed file under fixtures/reference/quantum.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import platform
import shutil
import subprocess
import sys
import uuid
from pathlib import Path

import qc_experiments as qc
from mat_common import read_run  # on sys.path through qc_experiments

REPO = Path(__file__).resolve().parents[1]
TEST_GLOBS = ("packages/quantum-engine/src/*_tests.blood", "apps/bqchem-cli/src/*_tests.blood")
CONFIGS = REPO / "fixtures" / "analytic" / "quantum"

TEST_GATES = {
    "Q-G01": ["electron_count", "odd_electron_rejected", "triplet_rejected",
              "coincident_rejected", "nan_rejected", "duplicate_id_rejected", "z11_rejected",
              "empty_atoms_rejected"],
    "Q-G02": ["s_overlap_analytic", "s_kinetic_analytic", "s_attraction_analytic",
              "self_overlap_is_one", "p_overlap_kinetic_match_s_derivatives",
              "p_attraction_matches_s_derivatives", "one_electron_matches_pyscf"],
    "Q-G03": ["boys_at_zero", "boys_matches_mpmath", "boys_f0_matches_erf", "boys_derivative",
              "boys_switch_continuous"],
    "Q-G04": ["ssss_analytic", "eightfold_symmetry", "schwarz_bound",
              "p_eri_matches_s_derivatives", "eri_matches_pyscf"],
    "Q-G05": ["eig_2x2", "eig_tridiagonal", "eig_residual_and_orthogonality",
              "orth_gives_identity", "orth_drops_dependent"],
    "Q-G06": ["he_energy_closed_form", "h2_energy_closed_form", "converged_gates_hold"],
    "Q-G07": ["energies_match_pyscf"],
    "Q-G08": ["translation_invariant", "rotation_invariant", "permutation_invariant"],
    "Q-G09": ["max_iterations_one_is_nonconverged", "nonconverged_summary_has_no_energy",
              "nonconverged_is_partial"],
    "Q-G10": ["providers_agree", "jk_identical_across_providers", "screened_dimer_skips"],
    "Q-G14": ["estimate_dense_64", "preflight_rejects_dense_64", "preflight_rejects_65",
              "request_budget_caps_config"],
    "Q-A17": ["field_matches_pyscf", "field_h2o_matches_pyscf", "density_integral_refines",
              "field_orbital_cli"],
    "Q-A19": ["manifest_energy_adds_up", "same_artifacts_as_cli", "capabilities_then_run"],
}
TARGETS = {
    "Q-G02": "T_S_ANALYTIC, T_ERI", "Q-G03": "T_BOYS 1e-10 rel", "Q-G04": "T_ERI 1e-9 scaled",
    "Q-G05": "T_EIG 1e-10", "Q-G06": "T_SCF 1e-8", "Q-G07": "T_PYSCF 1e-7 Eh",
    "Q-G08": "T_INV 1e-8 Eh", "Q-G10": "T_DIRECT 1e-8 Eh, T_SCREEN",
    "Q-A17": "T_FIELD 1e-6 scaled", "Q-A19": "|e_total - e_elec - e_nuc| <= 1e-10",
}
PILOTS = {"E-Q01": "e-q01", "E-Q02": "e-q02", "E-Q04": "e-q04", "E-Q05": "e-q05"}
DEFERRED = ("Q-G11", "Q-G12", "Q-G13")


class GateError(Exception):
    pass


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def worker_digest(binary: Path) -> str:
    if not binary.is_file():
        raise GateError(f"no binary at {binary}")
    return "sha256:" + sha256_file(binary)


def arch() -> str:
    return "arm64" if platform.machine().lower() in ("arm64", "aarch64") else "amd64"


def clean_commit(repo: Path) -> str:
    """HEAD, refused when anything differs from it."""
    def git(*args: str) -> str:
        return subprocess.run(["git", *args], cwd=repo, capture_output=True, text=True,
                              check=True).stdout.strip()

    if git("status", "--porcelain"):
        raise GateError("the tree is not clean: commit first")
    return git("rev-parse", "HEAD")


def test_results(report: dict) -> dict[str, str]:
    """`pass`, `fail` or `skipped` by test name, from a `blood --json test` report."""
    out: dict[str, str] = {}
    for choice in report.get("choices", []):
        seen = choice.get("observation")
        passed = not choice.get("refusal") and seen is not None and seen["stop"] == "Complete"
        name = choice["name"].rsplit(".", 1)[-1]
        if out.get(name) != "fail":
            out[name] = "pass" if passed else "fail"
    for key, verdict in (("refusals", "fail"), ("exclusions", "skipped")):
        for item in report.get(key, []):
            out[item["name"].rsplit(".", 1)[-1]] = verdict
    return out


def judge_tests(tests: list[str], results: dict[str, str]) -> tuple[str, str]:
    """A gate passes only if every named test ran and passed."""
    bad = [f"{t}: {results.get(t, 'missing')}" for t in tests if results.get(t) != "pass"]
    if bad or not tests:
        return "fail", "; ".join(bad) or "no test named"
    return "pass", f"{len(tests)} of {len(tests)} tests passed"


def make_row(gate: str, status: str, tests: list[str], observed, target, run: dict,
             artifacts: list[Path] = (), reason: str | None = None) -> dict:
    row = {"gate": gate, "status": status, "tests": tests, "observed": observed,
           "target": target, "commit": run["commit"],
           "workerDigests": {"bqchem": run["digest"]}, "arch": run["arch"],
           "run_id": run["run_id"],
           "artifacts": [{"path": str(p.relative_to(run["out"])), "sha256": sha256_file(p)}
                         for p in artifacts if p.is_file()]}
    if reason is not None:
        row["reason"] = reason
    return row


def deferred_rows(run: dict) -> list[dict]:
    return [make_row(g, "not_applicable", [], None, None, run, reason="D15") for g in DEFERRED]


def pilot_row(gate: str, binary: Path, run: dict, **options) -> dict:
    """Run one pilot. A missing or changed reference is a failure, never `not_run`."""
    name = PILOTS[gate]
    folder = run["out"] / gate
    try:
        summary = qc.PILOTS[name](binary, folder, **options)
        status, observed = summary["status"], {
            k: v for k, v in summary.items() if k not in ("pilot", "status")}
    except (qc.ReferenceError_, RuntimeError, OSError, subprocess.CalledProcessError) as error:
        status, observed = "fail", str(error)
    return make_row(gate, status, [name], observed, "plan 03 Task 15 pass rule", run,
                    [folder / "summary.json", folder / "raw.csv"])


def screen_case(binary: Path, run: dict) -> tuple[str, str]:
    try:
        summary = qc.screen_check(binary, run["out"] / "screen-check")
    except (qc.ReferenceError_, RuntimeError, OSError, subprocess.CalledProcessError) as error:
        return "fail", f"screen-check: {error}"
    return summary["status"], f"screen-check: {summary['reasons'] or 'passed'}"


def bqchem(binary: Path, *args: str) -> None:
    done = subprocess.run([str(binary), *args], capture_output=True, text=True, check=False)
    if done.returncode != 0:
        raise RuntimeError(f"bqchem {args[0]} exited {done.returncode}: {done.stderr.strip()}")


def cli_cases(binary: Path, out: Path, references: Path = qc.REFERENCE) -> dict[str, tuple[str, str]]:
    """Q-A19 and Q-A17 on the shipped binary."""
    scf, field = out / "cli-scf", out / "cli-field"
    results = {}
    try:
        bqchem(binary, "energy", "--config", str(CONFIGS / "h2-sto3g.json"), "--out", str(scf))
        run = read_run(scf)
        gap = abs(run.scalar("e_total") - run.scalar("e_electronic") - run.scalar("e_nuclear"))
        ok = run.data["validity"] == "accepted" and gap <= 1e-10
        results["Q-A19"] = ("pass" if ok else "fail",
                            f"{run.data['validity']}, energy gap {gap!r}")
    except (RuntimeError, OSError, KeyError) as error:
        results["Q-A19"] = ("fail", str(error))
    try:
        bqchem(binary, "field", "--config", str(CONFIGS / "h2-field.json"), "--scf", str(scf),
               "--out", str(field))
        reference = qc.reference_case(references, "field-h2")["rho"]
        values = read_run(field).arrays["field"].values
        error = qc.largest(values, reference, False) / max(map(abs, reference))
        results["Q-A17"] = ("pass" if error <= 1e-6 else "fail", f"scaled field error {error!r}")
    except (RuntimeError, OSError, KeyError, qc.ReferenceError_) as error:
        results["Q-A17"] = ("fail", str(error))
    return results


def blood_report(repo: Path, out: Path) -> Path:
    blood = shutil.which("blood") or str(Path.home() / ".blood" / "bin" / "blood")
    files = [str(p.relative_to(repo)) for g in TEST_GLOBS for p in sorted(repo.glob(g))]
    done = subprocess.run([blood, "--json", "test", *files], cwd=repo, capture_output=True,
                          text=True, check=False)
    path = out / "blood-test.json"
    path.write_text(done.stdout, encoding="utf-8")
    return path


def gates(binary: Path, out: Path, report_file: Path | None, repo: Path = REPO) -> list[dict]:
    digest = worker_digest(binary)
    commit = clean_commit(repo)
    out.mkdir(parents=True, exist_ok=True)
    run = {"commit": commit, "digest": digest, "arch": arch(), "run_id": uuid.uuid4().hex,
           "out": out}
    if report_file is None:
        report = blood_report(repo, out)
    else:
        report = out / "blood-test.json"
        if report_file.resolve() != report.resolve():
            shutil.copyfile(report_file, report)
    results = test_results(json.loads(report.read_bytes()))
    extra = cli_cases(binary, out)
    extra["Q-G10"] = screen_case(binary, run)

    rows = []
    for gate, tests in TEST_GATES.items():
        status, observed = judge_tests(tests, results)
        if gate in extra:
            case_status, case_observed = extra[gate]
            status = status if case_status == "pass" else "fail"
            observed = f"{observed}; {case_observed}"
        rows.append(make_row(gate, status, tests, observed, TARGETS.get(gate, "all pass"), run,
                             [report]))
    rows.extend(pilot_row(gate, binary, run) for gate in PILOTS)
    rows.extend(deferred_rows(run))
    return rows


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bin", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--test-report", type=Path)
    args = parser.parse_args(argv)
    try:
        rows = gates(args.bin.resolve(), args.out.resolve(), args.test_report)
    except (GateError, OSError, subprocess.CalledProcessError) as error:
        print(f"qc_gates: {error}", file=sys.stderr)
        return 1
    (args.out / "gates.json").write_text(json.dumps(rows, indent=1) + "\n", encoding="utf-8")
    for row in rows:
        print(f"{row['gate']}: {row['status']}")
    return 0 if all(r["status"] in ("pass", "not_applicable") for r in rows) else 1


if __name__ == "__main__":
    sys.exit(main())
