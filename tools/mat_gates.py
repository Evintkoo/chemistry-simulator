"""Gate report of the materials engine: M-G01 to M-G12 and E-M01 to E-M04 (plan 02 Task 24).

Needs no container and no network: M-G05 and M-G10 compare with the committed LAMMPS and
NIST outputs, so it also runs inside the shipped image.
"""
from __future__ import annotations

import argparse
import json
import platform
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "tools" / "experiments" / "mat"))

import mat_common  # noqa: E402

FIXTURES = REPO / "fixtures" / "reference" / "materials"
# The tests that decide each plain gate.
TEST_GATES = {
    "M-G01": ["si_round_trip", "unknown_unit_rejected", "tie_rule", "antisymmetric", "wrap_invariance",
              "invalid_cells", "cutoff_too_large"],
    "M-G02": ["finite_difference_all_modes", "force_is_minus_energy_gradient"],
    "M-G03": ["equal_and_opposite", "translation_invariant", "permutation_invariant"],
    "M-G04": ["verlet equals direct over 1000 cases", "verlet_matches_direct_small_box"],
    "M-G05": ["lammps_matches_all_modes", "nist_table"],
    "M-G06": ["free_particle", "harmonic_order", "time_reversal"],
    "M-G07": ["nve_fixture_stable"],
    "M-G08": ["accept_ratio", "three_state_boltzmann", "two_atom_radial_distribution"],
    "M-G09": ["resume_is_bitwise_identical", "resume_rejects_changed_config", "flipped_byte", "bad_fields"],
    "M-G11": ["all_malformed_rejected"],
}
EXPERIMENTS = ("E-M01", "E-M02", "E-M03", "E-M04")


class Refused(Exception):
    """An input that cannot be used as evidence."""


def test_passes(name: str, report: dict) -> bool:
    """True when the report has the test and every test of that name completed."""
    found = [c for c in report["choices"] if c["name"].endswith(f".{name}")]
    return bool(found) and all(c["observation"] and c["observation"]["stop"] == "Complete" for c in found)


def gate_row(identity: dict, gate: str, status: str, tests: list[str], observed=None, target=None) -> dict:
    return {"gate": gate, "status": status, "tests": tests, "observed": observed, "target": target, **identity}


def test_gate(identity: dict, gate: str, tests: list[str], report: dict, cases: list[dict] | None = None) -> dict:
    """A gate decided by tests and, for M-G05, by the rows of `bmat verify`."""
    bad = [t for t in tests if not test_passes(t, report)]
    if cases is None:
        return gate_row(identity, gate, "fail" if bad else "pass", tests)
    failed = [c["case"] for c in cases if c["status"] != "pass"]
    status = "fail" if bad or failed or not cases else "pass"
    return gate_row(identity, gate, status, tests + [c["case"] for c in cases], len(failed), 0)


def experiment_rows(identity: dict, gate: str, path: Path) -> list[dict]:
    """The rows of `gate` from one rows.json; rows of another build fail."""
    rows = json.loads(path.read_bytes()) if path.is_file() else []
    rows = [r for r in rows if r["gate"] == gate]
    if not rows:
        return [gate_row(identity, gate, "fail", [f"{path.parent.name}/{path.name} has no {gate} row"])]
    return [r if all(r[k] == v for k, v in identity.items()) else {**r, "status": "fail"} for r in rows]


def gates(identity: dict, report: dict, cases: list[dict], evidence: Path) -> list[dict]:
    rows = [test_gate(identity, gate, tests, report, cases if gate == "M-G05" else None)
            for gate, tests in TEST_GATES.items()]
    rows += experiment_rows(identity, "M-G10", evidence / "E-M01" / "rows.json")
    rows.append({**gate_row(identity, "M-G12", "not_applicable", []), "reason": "D16"})
    for name in EXPERIMENTS:
        rows += experiment_rows(identity, name, evidence / name / "rows.json")
    return sorted(rows, key=lambda r: r["gate"])


def saved_report(path: Path, commit: str) -> dict:
    """A saved `blood --json test` report; `<report>.commit` names the commit it ran on."""
    stamp = path.with_name(path.name + ".commit")
    if not stamp.is_file() or stamp.read_text().strip() != commit:
        raise Refused(f"{path.name} is not from commit {commit} (see {stamp.name})")
    return json.loads(path.read_bytes())


def run_tests(out: Path) -> dict:
    argv = [sys.executable, str(mat_common.HEAVY), "--", "blood", "--json", "test", "--timeout", "1200"]
    done = subprocess.run(argv, cwd=REPO, capture_output=True, text=True, check=False)
    try:
        report = json.loads(done.stdout)
    except json.JSONDecodeError:
        raise Refused(f"blood test gave no report: {done.stderr.strip()}") from None
    head = subprocess.run(["git", "-C", str(REPO), "rev-parse", "HEAD"], capture_output=True, text=True,
                          check=True).stdout
    (out / "test-report.json").write_text(done.stdout, encoding="utf-8")
    (out / "test-report.json.commit").write_text(head, encoding="utf-8")
    return report


def verify_cases(bin: Path, digest: str) -> list[dict]:
    done = subprocess.run([str(bin), "verify", "--suite", "lj-nist", "--fixtures", str(FIXTURES), "--json",
                           "--worker-digest", digest], capture_output=True, text=True, check=False)
    # 1 means some case failed or did not run; the rows say which.
    if done.returncode not in (0, 1):
        raise Refused(f"bmat verify exited {done.returncode}: {done.stderr.strip()}")
    return [json.loads(line) for line in done.stdout.splitlines() if line.strip()]


def host_target() -> str:
    if sys.platform == "darwin":
        return "macos-arm64"
    return "linux-arm64" if platform.machine().lower() in ("aarch64", "arm64") else "linux-amd64"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bin", type=Path, default=REPO / "dist" / "bin" / host_target() / "bmat")
    parser.add_argument("--out", type=Path, default=REPO / "release" / "evidence" / "02")
    parser.add_argument("--test-report", type=Path)
    args = parser.parse_args(argv)
    version = mat_common.bmat_version(args.bin)
    digest = mat_common.worker_digest(args.bin)
    identity = {"commit": version["git"], "workerDigests": {"bmat": digest},
                "arch": mat_common.arch_of(version["target"])}
    args.out.mkdir(parents=True, exist_ok=True)
    try:
        report = saved_report(args.test_report, version["git"]) if args.test_report else run_tests(args.out)
        cases = verify_cases(args.bin, digest)
    except Refused as error:
        print(f"mat_gates: {error}", file=sys.stderr)
        return 2
    rows = gates(identity, report, cases, args.out)
    (args.out / "gates.json").write_text(json.dumps(rows, indent=2) + "\n", encoding="utf-8")
    for r in rows:
        print(f"{r['gate']} {r['status']}")
    return 0 if all(r["status"] in ("pass", "not_applicable") for r in rows) else 1


if __name__ == "__main__":
    sys.exit(main())
