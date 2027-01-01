"""The staged gate: `ci.py <stage>|all`. Steps are found on disk; heavy ones go through heavy.py."""
from __future__ import annotations

import argparse
import json
import os
import re
import signal
import subprocess
import sys
import time
from dataclasses import dataclass
from pathlib import Path

import build
import check_ownership

REPO = Path(__file__).resolve().parents[1]
STAGES = ("guard", "build", "lint", "unit", "probe", "integration", "coverage", "e2e")
# The integration sequence, run by this file inside one hold of the heavy lock.
BACKEND = "backend-run"
STEP_TIMEOUT_S = 1200
# 100 crash trials and the race proofs: 21 minutes on a loaded laptop.
BACKEND_TIMEOUT_S = 3600
FULL_COVERAGE_TIMEOUT_S = 7200
BUNDLE_LIMIT = 358400
# One Blood test computes longer than the runner's 30 s default on a slow machine. The others
# keep the default, so that a hang still shows quickly. Keyed by file: blood refuses a limit that
# names no selected test.
BLOOD_TEST_LIMITS = {"packages/materials-engine/src/nve_tests.blood":
                     "--timeout=mat.nve.nve_fixture_stable=120"}
BUNDLE_PLANS = ("05", "06", "07", "08")
APP_DIRS = {"blood-probe": "apps/blood-probe", "bmat": "apps/bmat-cli",
            "bqchem": "apps/bqchem-cli"}
SKIP_DIRS = {"node_modules", "dist", "__pycache__", "target"}
NO_UNIT_DENO = ("tests/", "apps/api/", "apps/scheduler/", "packages/server-kit/")
NODE_VITEST = r"packages/(contracts|domain-core)/.*\.test\.tsx?"
WEB_VITEST = (r"(packages/(design-tokens|ui|ui-science|web-client)|apps/web|tests/web)/"
              r".*\.test\.tsx?")


@dataclass(frozen=True)
class Step:
    stage: str
    name: str
    argv: tuple[str, ...] = ()  # empty: the step's file is absent
    heavy: bool = False
    cleanup: bool = False  # runs even after a failure
    ok_codes: tuple[int, ...] = (0,)
    timeout_s: int = STEP_TIMEOUT_S


class ConfigError(Exception):
    pass


def selected(plan: str | None, owners: set[str]) -> bool:
    """With a plan, run what it or plan 01 owns; plan 06 and no plan run everything."""
    return plan is None or plan == "06" or bool(owners & {plan, "01"})


def branch_plan(root: Path) -> str | None:
    done = subprocess.run(["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd=root,
                          capture_output=True, encoding="utf-8")
    found = re.fullmatch(r"plan/(\d\d)", done.stdout.strip())
    return found[1] if found and found[1] in check_ownership.PLANS else None


class Tree:
    """The files of one checkout."""

    def __init__(self, root: Path) -> None:
        self.root = root
        self.files: list[str] = []
        for folder, folders, names in os.walk(root):
            folders[:] = sorted(f for f in folders
                                if f not in SKIP_DIRS and not f.startswith("."))
            relative = Path(folder).relative_to(root)
            self.files += [(relative / name).as_posix() for name in sorted(names)]
        self.step_dirs = {f.rpartition("/")[0] for f in self.files
                          if f.endswith("/ci.steps.json")}

    def has(self, path: str) -> bool:
        return (self.root / path).exists()

    def matching(self, pattern: str) -> list[str]:
        return [f for f in self.files if re.fullmatch(pattern, f)]

    def runs_through_steps(self, path: str) -> bool:
        parts = path.split("/")[:-1]
        return any("/".join(parts[:n]) in self.step_dirs for n in range(1, len(parts) + 1))


class Planner:
    def __init__(self, root: Path, plan: str | None) -> None:
        self.tree = Tree(root)
        self.plan = plan
        self.custom = self._custom_steps()

    def _custom_steps(self) -> list[tuple[Step, set[str]]]:
        found = []
        for path in self.tree.matching(r"(.*/)?ci\.steps\.json"):
            for entry in json.loads((self.tree.root / path).read_text(encoding="utf-8")):
                if entry["stage"] not in STAGES:
                    raise ConfigError(f"{path}: unknown stage {entry['stage']!r}")
                step = Step(entry["stage"], entry["name"], tuple(entry["argv"]),
                            heavy=entry.get("heavy", False))
                found.append((step, check_ownership.owner(path, REPO)))
        return found

    def _mine(self, files: list[str]) -> list[str]:
        return [f for f in files if selected(self.plan, check_ownership.owner(f, REPO))]

    def _when(self, stage: str, name: str, needs: str, argv: list[str], **options) -> Step:
        return Step(stage, name, tuple(argv) if self.tree.has(needs) else (), **options)

    def _runner(self, stage: str, name: str, found: list[str], argv: list[str],
                **options) -> list[Step]:
        """A test runner gets only the selected files; with none at all it is absent."""
        mine = self._mine(found)
        if mine:
            return [Step(stage, name, (*argv, *mine), **options)]
        return [] if found else [Step(stage, name)]

    def guard(self) -> list[Step]:
        uv = ["uv", "run", "--frozen", "--project", str(REPO), "python"]
        plan = ["--plan", self.plan] if self.plan else []

        def tool(name: str, interpreter: list[str], *args: str) -> Step:
            path = f"tools/{name}"
            return self._when("guard", name, path, [*interpreter, path, *args])

        steps = [
            tool("trace.py", uv),
            tool("check_mirror.py", [sys.executable]),
            tool("check_constants.py", [sys.executable]),
            tool("check_boundaries.py", [sys.executable]),
            tool("check_ownership.py", [sys.executable], *plan),
            tool("gen_basis_catalog.py", uv, "--check"),
        ]
        if self.tree.has("tools/check_tests.py"):
            steps.append(tool("check_tests.py", uv, *plan))
        return steps

    def build(self) -> list[Step]:
        return [
            self._when("build", "build-info", "tools/build.py",
                       [sys.executable, "tools/build.py", "--info-only"]),
            self._when("build", "contracts-generate", "packages/contracts/package.json",
                       ["pnpm", "--filter", "@bstudio/contracts", "generate"]),
            self._when("build", "generated-unchanged", "packages/contracts/generated",
                       ["git", "diff", "--exit-code", "--", "packages/contracts/generated"]),
        ]

    def lint(self) -> list[Step]:
        blood = build.find_blood()
        steps = [
            # The sources name build_info.blood, which git does not hold.
            self._when("lint", "build-info", "tools/build.py",
                       [sys.executable, "tools/build.py", "--info-only"]),
            self._when("lint", "blood-check", "workspace.blood", [blood, "check"], heavy=True),
            self._when("lint", "blood-lint", "workspace.blood", [blood, "lint"], heavy=True),
            self._when("lint", "eslint", "eslint.config.js", ["pnpm", "exec", "eslint", "."]),
        ]
        steps += [Step("lint", f"tsc {path}", ("pnpm", "exec", "tsc", "--noEmit", "-p", path))
                  for path in self.tree.matching(r"(.*/)?tsconfig\.json")]
        steps.append(self._when("lint", "deno-lint", "deno.json", ["deno", "lint"]))
        return steps

    def unit(self) -> list[Step]:
        tree = self.tree
        apps = [name for name, folder in APP_DIRS.items() if tree.has(folder)]
        steps = [Step("unit", "build", (sys.executable, "tools/build.py", *apps)
                      if apps and tree.has("tools/build.py") else (), heavy=True)]

        python = [f for f in tree.matching(r"tools/(.*/)?tests/test_[^/]*\.py"
                                           r"|tests/web/test_check_bundle\.py")
                  if not tree.runs_through_steps(f)]
        pytest = ["uv", "run", "--frozen", "--project", str(REPO), "pytest", "-m"]
        # Exit 5 is pytest's "nothing selected", which is fine for either half.
        steps += self._runner("unit", "pytest", python, [*pytest, "not heavy"], ok_codes=(0, 5))
        steps += self._runner("unit", "pytest-heavy", python, [*pytest, "heavy"], heavy=True,
                              ok_codes=(0, 5))

        vitest = ["pnpm", "exec", "vitest", "run"]
        steps += self._runner("unit", "vitest", tree.matching(NODE_VITEST), vitest)
        config = "tests/web/vitest.config.ts"
        web = tree.matching(WEB_VITEST) if tree.has(config) else []
        steps += self._runner("unit", "vitest-web", web, [*vitest, "-c", config], heavy=True)

        blood = tree.matching(r"(packages|apps)/.*_tests\.blood")
        limits = [BLOOD_TEST_LIMITS[f] for f in self._mine(blood) if f in BLOOD_TEST_LIMITS]
        steps += self._runner("unit", "blood-test", blood,
                              [build.find_blood(), "test", *limits], heavy=True)
        deno = [f for f in tree.matching(r".*_test\.ts")
                if not f.startswith(NO_UNIT_DENO) and not tree.runs_through_steps(f)]
        steps += self._runner("unit", "deno-test", deno, ["deno", "test", "-A"])
        return steps

    def probe(self) -> list[Step]:
        target = build.host_target()
        return [
            self._when("probe", "build", "tools/build.py",
                       [sys.executable, "tools/build.py", "blood-probe"], heavy=True),
            self._when("probe", "check_probes.py", "tools/check_probes.py",
                       [sys.executable, "tools/check_probes.py", "--target", target], heavy=True),
            self._when("probe", "check_probe_worker.py", "tools/check_probe_worker.py",
                       [sys.executable, "tools/check_probe_worker.py"], heavy=True),
        ]

    def integration(self) -> list[Step]:
        if not selected(self.plan, {"04"}):
            return []
        argv = [sys.executable, str(Path(__file__).resolve()), BACKEND,
                "--root", str(self.tree.root)]
        return [self._when("integration", "backend", "tests/backend/run.py", argv, heavy=True,
                           timeout_s=BACKEND_TIMEOUT_S)]

    def coverage(self) -> list[Step]:
        plan = ["--plan", self.plan] if self.plan else []
        return [self._when("coverage", "cov_gate.py", "tools/cov_gate.py",
                           [sys.executable, "tools/cov_gate.py", *plan], heavy=True,
                           timeout_s=STEP_TIMEOUT_S if plan else FULL_COVERAGE_TIMEOUT_S)]

    def e2e(self) -> list[Step]:
        steps = []
        if selected(self.plan, {"05"}):
            config = "tests/web/playwright.config.ts"
            steps.append(self._when("e2e", "playwright-web", config,
                                    ["pnpm", "exec", "playwright", "test", "-c", config],
                                    heavy=True))
        if self.plan is None or self.plan in BUNDLE_PLANS:
            check = "tests/web/check_bundle.py"
            steps.append(self._when("e2e", "web-build", check,
                                    ["pnpm", "--filter", "web", "build"], heavy=True))
            steps.append(self._when("e2e", "check-bundle", check,
                                    [sys.executable, check, "--dist", "apps/web/dist",
                                     "--limit", str(BUNDLE_LIMIT)], heavy=True))
        return steps

    def steps(self, stage: str) -> list[Step]:
        found = getattr(self, stage)()
        if stage != "coverage":  # its ci.steps.json entries are run by cov_gate.py itself
            found += [step for step, owners in self.custom
                      if step.stage == stage and selected(self.plan, owners)]
        return found


def backend_steps() -> list[Step]:
    stack = (sys.executable, "tools/devstack.py", "--plan", "04")
    # reset first: another worktree may have left the volume with a password we do not have.
    return [
        Step("integration", "stack-reset", (*stack, "reset")),
        Step("integration", "stack-up", (*stack, "up")),
        # The probe worker the tests start, built for this host.
        Step("integration", "backend-build", (sys.executable, "tests/backend/run.py", "build")),
        Step("integration", "backend-tests", (sys.executable, "tests/backend/run.py", "test")),
        Step("integration", "stack-cleanup", (*stack, "reset"), cleanup=True),
    ]


def command(step: Step, root: Path) -> list[str]:
    if not step.heavy:
        return list(step.argv)
    return [sys.executable, str(root / "tools" / "heavy.py"), "--timeout-s", str(step.timeout_s),
            "--", *step.argv]


def run(steps: list[Step], root: Path) -> int:
    """Run in order; the first failure ends the run, except for cleanup steps."""
    env = dict(os.environ)
    env.setdefault("BLOOD_CPU", "generic")
    failed = 0
    for step in steps:
        if not step.argv or (failed and not step.cleanup):
            continue
        argv = command(step, root)
        began = time.monotonic()
        try:
            code = subprocess.run(argv, cwd=root, env=env).returncode
        except OSError as error:
            print(f"ci: {argv[0]}: {error.strerror}", file=sys.stderr)
            code = 127
        passed = code in step.ok_codes
        print(f"ci: {step.stage} {step.name} {'PASS' if passed else 'FAIL'} "
              f"{time.monotonic() - began:.1f}", flush=True)
        if not passed:
            print(f"ci: failed command: {json.dumps(argv)}", flush=True)
            failed = failed or (code if code > 0 else 128 - code)
    return failed


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="ci.py", description=__doc__)
    parser.add_argument("stage", help=f"{', '.join(STAGES)} or all")
    parser.add_argument("--plan", choices=check_ownership.PLANS)
    parser.add_argument("--list", action="store_true", help="print the steps, run nothing")
    parser.add_argument("--root", type=Path, default=REPO)
    args = parser.parse_args(argv)
    if args.stage not in (*STAGES, "all", BACKEND):
        parser.error(f"unknown stage {args.stage!r}")
    root = args.root.resolve()

    if args.stage == BACKEND:
        # When heavy.py stops the group, the running step dies and the cleanup still happens.
        for signum in (signal.SIGINT, signal.SIGTERM):
            signal.signal(signum, lambda *_: None)
        return run(backend_steps(), root)

    try:
        planner = Planner(root, args.plan or branch_plan(root))
    except ConfigError as error:
        print(f"ci: {error}", file=sys.stderr)
        return 2
    stages = STAGES if args.stage == "all" else (args.stage,)
    steps = [step for stage in stages for step in planner.steps(stage)]
    if args.list:
        for step in steps:
            what = " ".join(command(step, root)) if step.argv else "absent"
            print(f"ci: {step.stage} {step.name}: {what}")
        return 0
    return run(steps, root)


if __name__ == "__main__":
    raise SystemExit(main())
