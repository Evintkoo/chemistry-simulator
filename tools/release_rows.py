"""The A01-A16 and A21-A26 evidence rows that release_check.py requires (plan 09 Task 18).

`run NAME... [--arch A]` runs a named command of RUNS and records its exit code, commit, engine
digests and report below release/evidence/09. `write --candidate C` turns those records, the science
gate rows and the files that people write (release/manual, release/usability/sessions) into rows.
A row is written only when a result says pass or fail: what was not run, was skipped, or belongs to
another commit leaves the gate out, and release_check.py then reports it as absent.
"""
from __future__ import annotations

import argparse
import json
import os
import platform
import subprocess
import sys
import time
import xml.etree.ElementTree as ElementTree
from pathlib import Path

import release_check
import release_gates
import release_usability

REPO = Path(__file__).resolve().parents[1]
EVIDENCE = release_check.EVIDENCE
ARCHES = release_check.ARCHES
PROJECT = "bstudio-09ship"
PORT = "8089"
ENGINE_IMAGE = f"localhost/{PROJECT}-engine:" + "{version}"
APP_IMAGES = tuple(f"localhost/{PROJECT}-{name}:" + "{version}" for name in ("app", "engine", "ops"))
BUNDLE_LIMIT = 350 * 1024

# The suites of plans 06 to 08 run against the shipped stack that the `shipped` run leaves up.
STACK_ENV = {"BSTUDIO_BASE_URL": f"http://localhost:{PORT}", "BSTUDIO_COMPOSE_PROJECT": PROJECT,
             "BSTUDIO_PORT": PORT}
PLAYWRIGHT = ("pnpm", "exec", "playwright", "test", "-c")
VITEST = ("pnpm", "exec", "vitest", "run", "--reporter=default", "--reporter=junit", "--outputFile={report}")


def _playwright(section: str, config: str, *args: str, env: dict | None = None, stack: bool = True) -> dict:
    return {"section": section, "argv": (*PLAYWRIGHT, config, *args, "--reporter=list,json"),
            "report": "json", "env": STACK_ENV if env is None else env, "stack": stack}


def _perf(command: str) -> dict:
    return {"section": "performance", "stack": True, "env": {},
            "argv": ("python3", "tools/release_perf.py", command, "--out", "{section}")}


RUNS: dict[str, dict] = {
    # First: it builds the shipped stack from a clean clone and, with BSTUDIO_KEEP, leaves it up.
    "shipped": _playwright("security", "tests/release/playwright.config.ts", env={"BSTUDIO_KEEP": "1"}),
    "engines": _playwright("isolation", "tests/integration/engines/playwright.config.ts"),
    "web": _playwright("a11y", "tests/integration/web/playwright.config.ts"),
    "faults": _playwright("recovery", "tests/integration/faults/faults.config.ts"),
    "replay-materials": _playwright("recovery", "tests/e2e/materials/materials.config.ts",
                                    "--project=chromium", "replay.spec"),
    "replay-quantum": _playwright("recovery", "tests/e2e/quantum/quantum.config.ts",
                                  "--project=chromium", "replay.spec"),
    **{f"perf-{c}": _perf(c) for c in ("start", "idle", "compute", "api", "cancel")},
    "web-build": {"section": "performance", "argv": ("pnpm", "--filter", "web", "build"), "env": {}},
    "bundle": {"section": "performance", "env": {},
               "argv": ("python3", "tests/web/check_bundle.py", "--dist", "apps/web/dist",
                        "--limit", str(BUNDLE_LIMIT))},
    "vitest": {"section": "a11y", "argv": VITEST, "report": "xml", "env": {}},
    "vitest-web": {"section": "a11y", "argv": (*VITEST, "-c", "tests/web/vitest.config.ts"),
                   "report": "xml", "env": {}},
    "boundaries": {"section": "a11y", "argv": ("python3", "tools/check_boundaries.py"), "env": {}},
    "trace": {"section": "security", "argv": ("uv", "run", "python", "tools/trace.py", "--release"), "env": {}},
    "sbom": {"section": "sbom-{arch}", "env": {}, "stack": True,
             "argv": ("uv", "run", "python", "tools/release_sbom.py", "scan", "--arch", "{arch}",
                      "--out", "{section}", *(part for image in APP_IMAGES for part in ("--image", image)))},
    "clean-clone": {"section": "clean-clone", "env": {},
                    "argv": ("uv", "run", "python", "tools/release_clean_clone.py", "--ref", "{commit}",
                             "--arch", "{arch}", "--out", "{section}/clean-clone-{arch}.json", "--twice")},
}


def test(run: str, title: str) -> tuple:
    return ("test", run, title)


def shipped(title: str) -> tuple:
    return test("shipped", title)


def whole(run: str) -> tuple:
    return ("all", run)


def perf(command: str) -> tuple:
    return ("perf", command)


INTERFACE = "T-S13 finished app within budgets: start, feedback, route and event"
ORBIT = "T-S13 finished app within budgets: orbit and idle"
UPGRADE = "T-S16 upgrade then undo"

# gate -> (section of the row, what the program asks, what proves it). Every proof must hold.
GATES: dict[str, tuple[str, str, tuple]] = {
    "A01": ("performance", "interactive p95 <= 3 s; shell JavaScript <= 350 KiB",
            (perf("start"), shipped(INTERFACE), whole("web-build"), whole("bundle"))),
    "A02": ("performance", "feedback p95 <= 100 ms, route <= 500 ms, event <= 1 s; event gap recovery",
            (shipped(INTERFACE), test("web", "W06-03 a finished run streams once and survives reload, back and reopening"))),
    "A03": ("performance", "orbit median >= 30 fps in Chrome and Safari; no idle rendering; WebGL fallback",
            (shipped(ORBIT), shipped("T-S13 finished app within budgets: without WebGL the projection shows"),
             ("manual", "safari"))),
    "A04": ("isolation", "cancel ack <= 1 s, stopped <= 5 s",
            (perf("cancel"), test("engines", "E05 T-M-S04 a cancelled md run resumes to the bytes of an uninterrupted one"),
             test("engines", "E05 a running direct scf of 64 AOs cancels in time"))),
    "A05": ("isolation", "over-limit work refused; cgroup enforced; no process escape",
            (shipped("memory beyond the limit is killed by the cgroup"),
             test("engines", "E06 T-M-S22 estimates cover real use"),
             test("engines", "E07 each worker succeeds with --as at the estimate plus 512 MiB"))),
    "A06": ("recovery", "100 seeded crashes: no false success and no silent loss; exact backup restore",
            (test("faults", "K01-K03 100 seeded kills never give false success"), shipped("test_round_trip_equal"))),
    "A07": ("a11y", "keyboard, axe and VoiceOver; four widths, zoom, light and dark",
            (shipped("routes are accessible in *"),
             shipped("keyboard journey: create, import, run, read, export"), ("manual", "voiceover"))),
    "A08": ("security", "foreign origin, hostile files, no outbound packet; no high or critical vulnerability",
            (shipped("T-S12 foreign origin changes nothing"),
             shipped("T-S12 foreign origin changes nothing from a real page"),
             shipped("T-S12 hostile upload stores nothing"), shipped("T-S11 no outbound packet"),
             shipped("the capture sees a packet that is sent out (F3)"), shipped("T-S11 worker cannot reach app"),
             whole("sbom"))),
    "A09": ("usability", "three observed users, at least two finish unaided", (("usability",),)),
    "A10": ("migrations", "compose up from a clean clone; upgrade and undo keep the data",
            (whole("clean-clone"), shipped(UPGRADE))),
    "A11": ("science/{arch}", "every science gate passes on the shipped binaries",
            (("science",), shipped("T-FR-909 every shipped reference row passed on the running binaries"))),
    "A12": ("security", "redacted logs, named start-up faults, healthchecks",
            (shipped("port taken"), shipped("low memory"), shipped("a lost secret volume is reported as database"),
             shipped("test_marker_never_in_logs"), shipped("the healthchecks pass, the app's with the published port"))),
    "A13": ("security", "complete trace; no dead control; no unlabelled value",
            (whole("trace"), shipped("the crawl reports exactly the dead controls of the fixture"),
             shipped("no control of the app is dead"), shipped("T-FR-2 only accepted values look accepted"))),
    "A14": ("recovery", "an export verifies and replays with the real engine",
            (test("replay-materials", "T-M-S08 the export replays to the same bytes and the recipe repeats"),
             test("replay-quantum", "T-Q-S07 T-Q-S08 replay"))),
    "A15": ("performance", "run time and memory budgets; 10k atoms at >= 30 fps", (perf("compute"), shipped(ORBIT))),
    "A16": ("sbom-{arch}", "pinned digests, licences and data rights, SBOM and secret scan",
            (whole("sbom"), whole("clean-clone"))),
    "A21": ("a11y", "components with tested stories and axe; no forbidden imports",
            (whole("vitest-web"), whole("boundaries"))),
    "A22": ("a11y", "pure functions, reducers and injected ports", (whole("vitest"), whole("vitest-web"))),
    "A24": ("a11y", "reload, back, deep links, lost connection and stopped engine recover without a second run",
            (test("web", "W06-03 T-M-S21 stale and resume after the server is *"),
             test("web", "W06-03 a finished run streams once and survives reload, back and reopening"),
             shipped("reload, back and deep links keep the page"),
             shipped("a stopped engine shows as stale and recovers without a second run"))),
    "A25": ("performance", "API metadata p95 <= 300 ms with a run active; idle memory",
            (perf("api"), perf("idle"))),
    "A26": ("recovery", "a 2 GiB backup restores within 10 min; upgrade can be undone",
            (shipped("test_restore_2gib_under_t_restore"), shipped(UPGRADE),
             shipped("test_pre_restore_returns_data"))),
}


def host_arch() -> str:
    return "arm64" if platform.machine() in ("arm64", "aarch64") else "amd64"


def read_json(path: Path) -> object:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def engine_digests(root: Path) -> dict[str, str]:
    """The workers inside the shipped engine image; empty when there is none."""
    version = (root / "release" / "VERSION").read_text(encoding="utf-8").strip()
    done = subprocess.run(["docker", "run", "--rm", "--network", "none", "--entrypoint", "sha256sum",
                           ENGINE_IMAGE.format(version=version), "/opt/workers/bmat", "/opt/workers/bqchem"],
                          capture_output=True, text=True, check=False)
    if done.returncode != 0:
        return {}
    pairs = [line.split() for line in done.stdout.splitlines() if line.strip()]
    return {Path(path).name: f"sha256:{digest}" for digest, path in pairs}


def section_dir(root: Path, section: str, arch: str) -> Path:
    return root / EVIDENCE / section.format(arch=arch)


def execute(root: Path, name: str, arch: str, spec: dict, digests=engine_digests) -> dict:
    """Runs one command and records what it did; the record of an earlier run is replaced."""
    folder = section_dir(root, spec["section"], arch)
    folder.mkdir(parents=True, exist_ok=True)
    commit = release_check.tree_commit(root)
    report = folder / f"{name}-{arch}.report.{spec['report']}" if "report" in spec else None
    record_path = folder / f"{name}-{arch}.run.json"
    for old in (record_path, report):
        if old is not None:
            old.unlink(missing_ok=True)
    version = (root / "release" / "VERSION").read_text(encoding="utf-8").strip()
    values = {"arch": arch, "commit": commit, "section": str(folder), "report": str(report), "version": version}
    argv = [part.format(**values) for part in spec["argv"]]
    env = {**os.environ, **spec["env"]}
    if report is not None:
        env["PLAYWRIGHT_JSON_OUTPUT_NAME"] = str(report)
    started = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    code = subprocess.run(argv, cwd=root, env=env, check=False).returncode
    record = {"name": name, "argv": argv, "exit": code, "commit": commit, "arch": arch, "started": started,
              "workerDigests": digests(root) if spec.get("stack") else {}}
    record_path.write_text(json.dumps(record, indent=1) + "\n", encoding="utf-8")
    return record


def report_cases(path: Path) -> list[tuple[str, str]]:
    """(title, pass|fail|skip) of a Playwright JSON or a JUnit XML report."""
    if path.suffix == ".xml":
        cases = []
        for case in ElementTree.parse(path).getroot().iter("testcase"):
            tags = {child.tag for child in case}
            result = "fail" if tags & {"failure", "error"} else "skip" if "skipped" in tags else "pass"
            cases.append((case.get("name", ""), result))
        return cases
    cases = []
    pending = list(json.loads(path.read_text(encoding="utf-8")).get("suites", []))
    while pending:
        suite = pending.pop()
        pending += suite.get("suites", [])
        for spec in suite.get("specs", []):
            statuses = {t.get("status") for t in spec.get("tests", [])}
            result = ("fail" if statuses & {"unexpected", "flaky"} else
                      "pass" if statuses == {"expected"} else "skip")
            cases.append((spec.get("title", ""), result))
    return cases


def title_matches(wanted: str, title: str) -> bool:
    if wanted.endswith("*"):
        return title.startswith(wanted[:-1])
    return title == wanted or title.endswith(f" > {wanted}")


class Facts:
    """What one proof found: pass, fail or missing, with the reason and the files it read."""

    def __init__(self, status: str, note: str, files: list[Path] = (), digests: dict | None = None):
        self.status, self.note, self.files, self.digests = status, note, list(files), digests or {}


def missing(note: str) -> Facts:
    return Facts("missing", note)


def run_record(root: Path, name: str, arch: str, candidate: str) -> tuple[dict, Path] | str:
    path = section_dir(root, RUNS[name]["section"], arch) / f"{name}-{arch}.run.json"
    record = read_json(path)
    if not isinstance(record, dict):
        return f"run `{name}` has not been made on {arch}"
    if record.get("commit") != candidate:
        return f"run `{name}` on {arch} is of {record.get('commit')}, not of the candidate"
    return record, path


def prove(root: Path, proof: tuple, arch: str, candidate: str) -> Facts:
    kind = proof[0]
    if kind == "manual":
        path = root / "release" / "manual" / f"{proof[1]}.json"
        document = read_json(path)
        if not isinstance(document, dict):
            return missing(f"nobody has written release/manual/{proof[1]}.json")
        if document.get("commit") != candidate:
            return missing(f"release/manual/{proof[1]}.json is of another commit")
        steps = document.get("steps") or []
        results = {s.get("result") for s in steps}
        if "fail" in results:
            return Facts("fail", f"{proof[1]}: a step failed", [path])
        if not str(document.get("tester") or "").strip() or results != {"pass"}:
            return missing(f"release/manual/{proof[1]}.json has no tester or an unanswered step")
        return Facts("pass", f"{proof[1]}: {len(steps)} steps by a person", [path])
    if kind == "usability":
        folder = root / "release" / "usability" / "sessions"
        paths = sorted(folder.glob("*.json"))
        if len(paths) < len(release_usability.PARTICIPANTS):
            return missing(f"{len(paths)} of {len(release_usability.PARTICIPANTS)} usability sessions")
        sessions = [read_json(p) for p in paths]
        if not all(isinstance(s, dict) and s.get("commit") == candidate for s in sessions):
            return missing("the usability sessions are unreadable or of another commit")
        problems = release_usability.score(sessions, candidate)
        return Facts("fail" if problems else "pass", "; ".join(problems) or "sessions pass", paths)
    if kind == "science":
        paths = sorted((root / EVIDENCE / "science" / arch).rglob("gates.json"))
        rows = []
        for path in paths:
            found = read_json(path)
            rows += found if isinstance(found, list) else []
        have = {r.get("gate"): r for r in rows if r.get("commit") == candidate and r.get("arch") == arch}
        absent = [g for g in release_gates.REQUIRED if g not in have]
        if absent:
            return missing(f"{len(absent)} science gates of {arch} have no row at the candidate, first {absent[0]}")
        bad = [g for g in release_gates.REQUIRED if have[g].get("status") != "pass"
               and not (have[g].get("status") == "not_applicable" and g in release_gates.NOT_APPLICABLE)]
        return Facts("fail" if bad else "pass",
                     f"science gates failed: {', '.join(bad)}" if bad else f"{len(have)} science rows", paths)

    name = proof[1] if kind != "perf" else f"perf-{proof[1]}"
    found = run_record(root, name, arch, candidate)
    if isinstance(found, str):
        return missing(found)
    record, record_path = found
    digests = record.get("workerDigests") or {}
    if kind == "perf":
        summary_path = record_path.parent / f"{proof[1]}-summary.json"
        summary = read_json(summary_path)
        # release_perf.py exits 1 both for a missed budget and for a measurement it could not make.
        if not isinstance(summary, dict) or not summary.get("rows"):
            return missing(f"{name} wrote no summary")
        slow = [r["name"] for r in summary["rows"] if r.get("ok") is not True]
        numbers = ", ".join(f"{r['name']}={r.get('observed')}" for r in summary["rows"])
        return Facts("fail" if slow or record["exit"] != 0 else "pass", numbers,
                     [record_path, summary_path], digests)
    report_kind = RUNS[name].get("report")
    report = record_path.with_name(f"{name}-{arch}.report.{report_kind}") if report_kind else None
    cases = None
    if report is not None:
        try:
            cases = report_cases(report)
        except (OSError, ValueError, ElementTree.ParseError):
            return missing(f"run `{name}` wrote no readable report")
    files = [record_path] + ([report] if report is not None else [])
    if kind == "all":
        if cases is not None and not cases:
            return missing(f"run `{name}` ran no test")
        failed = record["exit"] != 0 or any(result == "fail" for _, result in cases or [])
        if not failed and any(result == "skip" for _, result in cases or []):
            return missing(f"run `{name}` skipped tests")
        return Facts("fail" if failed else "pass", f"{name}: exit {record['exit']}", files, digests)
    results = [result for title, result in cases or [] if title_matches(proof[2], title)]
    if not results or ("skip" in results and "fail" not in results):
        return missing(f"`{proof[2]}` did not run in `{name}`")
    return Facts("fail" if "fail" in results else "pass", f"{name}: {proof[2]}", files, digests)


def build_row(root: Path, gate: str, arch: str, candidate: str) -> tuple[dict | None, str]:
    """The row of one gate on one architecture, or None and why there is none."""
    _, target, proofs = GATES[gate]
    facts = [prove(root, proof, arch, candidate) for proof in proofs]
    failed = [f for f in facts if f.status == "fail"]
    if not failed and (absent := [f.note for f in facts if f.status == "missing"]):
        return None, "; ".join(dict.fromkeys(absent))
    used = {json.dumps(f.digests, sort_keys=True) for f in facts if f.digests}
    if len(used) > 1:
        return None, "the runs used different engine builds"
    shipped_digests = read_json(root / EVIDENCE / "science" / arch / "digests.json")
    digests = json.loads(used.pop()) if used else shipped_digests
    if not digests:
        return None, f"no engine digests for {arch}: run tools/release_gates.py first"
    files = [p.relative_to(root).as_posix() for f in facts for p in f.files]
    return {"gate": gate, "status": "fail" if failed else "pass",
            "tests": [p[2] for p in proofs if p[0] == "test"],
            "observed": "; ".join(f.note for f in (failed or facts)), "target": target, "commit": candidate,
            "workerDigests": digests, "arch": arch, "run_id": f"rows-{candidate[:12]}",
            "artifacts": list(dict.fromkeys(files))}, ""


def write(root: Path, candidate: str) -> tuple[list[dict], list[str]]:
    """Replaces every product-gates.json with the rows of now; returns them and what is absent."""
    for old in (root / EVIDENCE).rglob("product-gates.json"):
        old.unlink()
    rows: list[dict] = []
    absent: list[str] = []
    sections: dict[str, list[dict]] = {}
    for gate, (section, _, _) in GATES.items():
        built = []
        reasons = []
        for arch in ARCHES:
            row, why = build_row(root, gate, arch, candidate)
            if row is None:
                reasons.append(f"{arch}: {why}")
                continue
            built.append(row)
            sections.setdefault(section.format(arch=arch), []).append(row)
        rows += built
        if not built:
            absent.append(f"{gate}: {reasons[0].removeprefix('arm64: ')}")
    # A23 is the one gate the local scope removes (program plan, "Spec parts replaced").
    digests = read_json(root / EVIDENCE / "science" / "arm64" / "digests.json")
    if digests:
        row = {"gate": "A23", "status": "not_applicable", "reason": "LOCAL", "tests": [], "observed": None,
               "target": "two tenants and three roles", "commit": candidate, "workerDigests": digests,
               "arch": "arm64"}
        rows.append(row)
        sections.setdefault("security", []).append(row)
    else:
        absent.append("A23: no engine digests for arm64: run tools/release_gates.py first")
    for section, found in sections.items():
        folder = root / EVIDENCE / section
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "product-gates.json").write_text(json.dumps(found, indent=1) + "\n", encoding="utf-8")
    return rows, absent


def main(argv: list[str] | None = None, *, root: Path = REPO) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    one = commands.add_parser("run")
    one.add_argument("names", nargs="+", choices=[*RUNS])
    one.add_argument("--arch", choices=ARCHES, default=host_arch())
    commands.add_parser("write").add_argument("--candidate", required=True)
    commands.add_parser("list")
    args = parser.parse_args(argv)
    try:
        if args.command == "list":
            for name, spec in RUNS.items():
                print(f"{name}: {' '.join(spec['argv'])}")
            return 0
        if args.command == "run":
            failed = [n for n in args.names if execute(root, n, args.arch, RUNS[n])["exit"] != 0]
            for name in failed:
                print(f"release_rows: {name} did not pass", file=sys.stderr)
            return 1 if failed else 0
        rows, absent = write(root, args.candidate)
    except OSError as error:
        print(f"release_rows: {error}", file=sys.stderr)
        return 1
    for row in rows:
        print(f"{row['gate']} {row['arch']} {row['status']}")
    for line in absent:
        print(f"release_rows: absent {line}", file=sys.stderr)
    return 1 if absent or any(r["status"] == "fail" for r in rows) else 0


if __name__ == "__main__":
    raise SystemExit(main())
