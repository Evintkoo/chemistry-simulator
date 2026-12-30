"""Plan 07 gate report: runs the named tests and builds rows only from the reports of this run.

    python3 tests/e2e/materials/gates.py --out FILE [--only GATE]... [--bin dist/bin/linux-<arch>/bmat]

Exit 0 only when every row is `pass`.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import platform
import re
import subprocess
import sys
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
MODEL = "apps/web/src/editions/materials/model"

# gate -> (Playwright test ids, Vitest files)
GATES: dict[str, tuple[tuple[str, ...], tuple[str, ...]]] = {
    "M-A17": (("T-M-A17",), (f"{MODEL}/geometry.test.ts", f"{MODEL}/trajectory.test.ts")),
    "M-A18": (("T-M-A18",), (f"{MODEL}/analysis.test.ts",)),
    "M-A19": (("T-M-A19",), (f"{MODEL}/vacancy.test.ts",)),
    "M-A20": (("T-M-A20",), (f"{MODEL}/sweep.test.ts",)),
    **{f"M-S{n}": ((f"T-M-S{n}",), ()) for n in ("02", "03", "05", "06", "07", "08", "14", "17")},
}


@dataclass(frozen=True)
class Command:
    """A test run that writes its JSON report to `{report}`, in `argv` or in `env`."""

    kind: str  # "playwright" or "vitest"
    argv: tuple[str, ...]
    env: dict[str, str] = field(default_factory=dict)


def default_commands(gates: list[str]) -> list[Command]:
    ids = sorted({i for gate in gates for i in GATES[gate][0]})
    files = sorted({f for gate in gates for f in GATES[gate][1]})
    commands = [Command(
        "playwright",
        ("pnpm", "exec", "playwright", "test", "-c", "tests/e2e/materials/materials.config.ts",
         "--project=chromium", "--reporter=json", "--grep", "|".join(ids)),
        {"PLAYWRIGHT_JSON_OUTPUT_NAME": "{report}"},
    )]
    if files:
        commands.append(Command("vitest", (
            "pnpm", "exec", "vitest", "run", "-c", "tests/web/vitest.config.ts", "--project", "unit",
            "--reporter=json", "--outputFile={report}", *files)))
    return commands


DEFAULT_COMMANDS = default_commands


def playwright_results(report: dict) -> list[tuple[str, bool]]:
    """(title, passed) of every spec; a skipped or flaky test has not passed."""
    found = []

    def walk(suite: dict) -> None:
        for spec in suite.get("specs", []):
            tests = spec.get("tests", [])
            passed = bool(tests) and all(
                t.get("status") == "expected" and any(r.get("status") == "passed" for r in t.get("results", []))
                for t in tests)
            found.append((spec["title"], passed))
        for child in suite.get("suites", []):
            walk(child)

    for suite in report.get("suites", []):
        walk(suite)
    return found


def vitest_results(report: dict) -> list[tuple[str, bool]]:
    """(file, passed) of every assertion."""
    return [(result["name"], assertion["status"] == "passed")
            for result in report.get("testResults", []) for assertion in result.get("assertionResults", [])]


def run(commands: list[Command], folder: Path) -> tuple[list[tuple[str, bool]], list[tuple[str, bool]]]:
    reports: dict[str, list[tuple[str, bool]]] = {"playwright": [], "vitest": []}
    for number, command in enumerate(commands):
        report = folder / f"{number}-{command.kind}.json"
        argv = [a.replace("{report}", str(report)) for a in command.argv]
        env = {**os.environ, **{k: v.replace("{report}", str(report)) for k, v in command.env.items()}}
        subprocess.run(argv, cwd=ROOT, env=env, check=False)  # the report says what failed
        if report.is_file():
            parse = playwright_results if command.kind == "playwright" else vitest_results
            reports[command.kind] += parse(json.loads(report.read_text(encoding="utf-8")))
    return reports["playwright"], reports["vitest"]


def row(gate: str, specs: list[tuple[str, bool]], files: list[tuple[str, bool]]) -> dict:
    ids, wanted = GATES[gate]
    tests, passed, total, complete = [*ids, *wanted], 0, 0, True
    for found in [
        *([ok for title, ok in specs if re.search(rf"\b{re.escape(i)}\b", title)] for i in ids),
        *([ok for name, ok in files if Path(name).as_posix().endswith(w)] for w in wanted),
    ]:
        complete = complete and bool(found) and all(found)
        passed += sum(found)
        total += len(found)
    return {"gate": gate, "status": "pass" if complete else "fail", "tests": tests,
            "observed": f"{passed} of {total} passed", "target": "every named test is present and passes"}


def arch_of(binary: Path) -> str:
    named = re.search(r"linux-(arm64|amd64)", str(binary))
    if named:
        return named[1]
    return "arm64" if platform.machine() in ("arm64", "aarch64") else "amd64"


def main(argv: list[str], commands=DEFAULT_COMMANDS) -> int:
    """`commands` is a list of `Command`, or a function of the chosen gates that returns one."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--only", action="append", choices=sorted(GATES))
    parser.add_argument("--bin", type=Path)
    args = parser.parse_args(argv)
    binary = args.bin or ROOT / "dist" / "bin" / f"linux-{arch_of(Path())}" / "bmat"
    if not binary.is_file():
        print(f"gates: no worker binary at {binary}", file=sys.stderr)
        return 2
    gates = args.only or list(GATES)
    commit = subprocess.run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture_output=True, encoding="utf-8",
                            check=True).stdout.strip()
    with tempfile.TemporaryDirectory() as folder:
        specs, files = run(commands(gates) if callable(commands) else commands, Path(folder))
    digest = "sha256:" + hashlib.sha256(binary.read_bytes()).hexdigest()
    rows = [{**row(gate, specs, files), "commit": commit, "workerDigests": {"bmat": digest}, "arch": arch_of(binary)}
            for gate in gates]
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(rows, indent=2) + "\n", encoding="utf-8")
    for r in rows:
        print(f"{r['gate']}: {r['status']} ({r['observed']})")
    return 0 if all(r["status"] == "pass" for r in rows) else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
