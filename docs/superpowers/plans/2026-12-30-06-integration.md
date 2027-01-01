# Integration Implementation Plan

Part 1 is the plan (running stack, shared test helpers, engine seams, web seams, fault runs). Part 2 is the test specification.

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development or superpowers:executing-plans, with `- [ ]` steps. Read `2026-12-30-00-program.md` first; it wins on any disagreement. Then read the Interfaces sections of plans 02 to 05.

**Goal:** Prove every seam between the engines, the backend and the web foundation once, with real parts, and leave plans 07, 08 and 09 one shared way to run and test the app.

**Architecture:** One compose overlay runs `app` and `engine` from plan 04's Linux test image with the repo, the Linux worker binaries and the built web app mounted read-only, next to the devstack Postgres. Playwright drives it (browser and plain Node tests); a Python reader that shares no code with the product judges stored files.

**Tech Stack:** Program table. Playwright 1.66.1 (Chromium, Firefox, WebKit), Python through `uv`, Docker Compose.

**Spec:** none of its own; program H3, H7 and the hand-off table of plan 05 ("Handed to plan 06").

**Status:** 📋 PLANNED

## What the operator does

1. Clears the preflight gate.
2. `python3 tools/heavy.py --timeout-s 1200 -- python3 tests/integration/stack.py up --plan 06` (target 10 minutes cold). The app is at `http://localhost:8086`.
3. `python3 tests/integration/stack.py seed --plan 06` fills it with the example runs and can be clicked through.
4. `python3 tests/integration/stack.py down --plan 06 --reset` removes it.

## Logging and debugging

Program format and redaction. This plan adds no product event. Every run of a suite saves `docker compose logs` to `release/evidence/06/logs/<suite>.ndjson`, on failure too. L01 checks the live logs: each program event emitted by `app` or `engine` occurs with its fields, every line of those two services parses as JSON, and no line holds a marker project name or coordinate. Debugging a failed seam: `stack.py logs`, then the attempt's `error_code`, then `stack.py cp` of the stored files and `bsim_read.py`.

## Scope

In: `tests/integration/**`, `specs/requirements/06.yaml`, `release/evidence/06/`, `architecture/adr/06-*.md`, and fixes in paths of plans 02 to 05 when a seam test fails.
Out: edition pages (07, 08); `images/`, `compose.yaml`, backup, x86-64 hardware, frame rate and load (09). Paths of plan 01 are never edited here (program rule 4).

**Fixes.** Allowed only with a failing seam test. Order: (1) write a failing test at the lowest level in the owning plan's package that shows the defect; (2) fix; (3) both pass; (4) commit `fix(<area>): <what> (seam <test id>)`; (5) add to `release/evidence/06/fixes.json`: `{"commit","seam","plan","paths":[],"cause","unitTest"}`. `check_fixes.py` fails when a commit of `plan/06` touches a path outside this plan without an entry. A fix that changes a contract, a shared fixture, an estimate formula or a plan 01 path is rule 4: stop and ask Evint. A fix is reviewed like a task and keeps the owning plan's coverage at 100% (`ci.py coverage --plan <owner>`). A change of T_AS_HEADROOM needs an ADR (plan 04). A fix that changes an engine's arithmetic reruns that engine's reference gates.

## Stack and versions

Program table. No new dependency and no new Dockerfile: the services use `tests/backend/engine.Dockerfile` (plan 04), which has Deno and `prlimit`.

**How the stack runs in this wave: containers for both apps, not host processes.** The scheduler needs Linux (`prlimit`, uid switching, `/proc`, cgroups), so it cannot run on macOS; an app on the host would then share files with a container engine across a bind mount with different ownership. Plan 09 owns the shipped images, so this overlay mounts the source instead of building one.

## Gaps this plan closes

- No plan has run `bmat` or `bqchem` under the scheduler; plan 04 used `blood-probe` only.
- Memory and output estimates, and `--as` headroom, were never compared with a real engine.
- The web client has never met the real API, and no one has a way to start the whole app.
- Plans 07 and 08 would each write their own stack helper, file reader and example data.

## Alternatives considered

| Alternative | Why not |
|---|---|
| Deno and Vite dev processes on the host | The scheduler cannot run on macOS |
| Minimal images in `images/` | Plan 09's path; a mounted repo needs no rebuild after a fix |
| Deno tests for engine seams, Playwright for web | Two runners need two stack lifecycles; Playwright also runs plain Node tests |
| Fault runs inside `ci.py` | 100 kills do not fit the 1200 s step limit; they run by hand and leave evidence |
| Read results through the API only | The API would be judging itself |

## Risks

| Risk | Handling | Pinned by |
|---|---|---|
| Real engines reserve more address space than `--as` allows | measure minimal `--as` | E07 |
| Estimate below real use, so the platform admits a run that dies | compare peak RSS and bytes | E06 |
| Files written by `engine` (root) are unreadable by `app` (uid 1000) | every artifact is read back through the API | E02 |
| A kill test never hits a live process and passes empty | minimum hit counts, planted fault | K01, K02 |
| Three groups fight over one stack | every stack run holds `heavy.py`'s lock and resets the stack | `stack.py` test |
| Deno dependencies missing inside the image | `up` fills a named volume `denodir` with `deno install --frozen` | `stack.py up` |
| A judge that always passes | every judge is shown a planted fault | the unit specs and `py` tests |

## Coverage and hard-to-reach code

Files that count: `stack.py`, `merge_order.py`, `check_fixes.py`, `py/bsim_read.py`, `helpers/*.ts`. Spec files, their Playwright and Vitest configs, YAML and JSON do not. Python: `coverage.py` with branches and subprocesses over `tests/integration/py`, which runs `stack.py` and the other tools as real processes against real Docker and real git repositories. TypeScript: `vitest run -c tests/integration/vitest.config.ts` with `@vitest/coverage-v8` over `unit/*.spec.ts` against a live stack and a real Chromium; the engine and web suites add nothing to the count. Both are `ci.steps.json` steps of stage `coverage` (`stack` and `heavy` true): `integration-py` ends with `coverage json -o $BSTUDIO_COVERAGE_DIR/integration-py/coverage.json`, `integration-ts` uses the lcov reporter with `reportsDirectory` `$BSTUDIO_COVERAGE_DIR/integration-ts`. Files of plans 02 to 05 that this plan fixes are covered by the unit test the fix procedure demands and measured with their own plan. The Vitest files are `*.spec.ts` so that `deno test` does not collect them.

| Hard to reach | How the test gets there |
|---|---|
| `up` never becomes ready | `up --workers FILE` naming `/bin/false`, `--ready-timeout-s 30`: exit 1 |
| Docker unreachable | `DOCKER_HOST=unix:///nonexistent`: exit 1 with a message |
| amd64 naming on an arm64 laptop, and the reverse | pure `arch_of(machine)`, table of both and an unknown value (exit 2) |
| `references` rollback | a file that is not an array |
| Unequal merge trees | pure `verdict(tree_a, tree_b, conflicts, owners)` |
| `bsim_read.py` under `python3 -I` | `read()` runs `uv run python -I`, so the subprocess is the measured interpreter |
| Teardown with `BSTUDIO_KEEP`, `BSTUDIO_BASE_URL` | the unit spec calls `stackConfig`, setup and teardown with each environment |
| Code that runs inside the page | `page.ts` evaluates constant string expressions; every decision is made in Node |
| A false success that the product never produces | `killVerdict` is pure and takes planted rows |

Mutation check, critical files: `merge_order.py`, `check_fixes.py`, `py/bsim_read.py`, `helpers/judge.ts`. `specs/coverage/06.yaml`: no rows.

## Requirements

RFC 2119.

- FR-601 Both real workers MUST register through `BSTUDIO_WORKERS_FILE`, and the reported digest MUST be the SHA-256 of the running binary.
- FR-602 Every action MUST finish through the API with stored files that the independent reader accepts.
- FR-603 A platform run and a CLI run of one config MUST give byte-identical artifacts.
- FR-604 A cancelled real `md` run MUST resume to artifacts byte-identical to an uninterrupted run.
- FR-605 Real peak RSS MUST NOT exceed `memoryMib`, stored bytes MUST NOT exceed `outputBytes`, and each worker MUST succeed with `--as` equal to estimate + 512 MiB.
- FR-606 Every row of plan 05's "Handed to plan 06" table MUST pass.
- FR-607 `stack.py`, the helpers, the reader and the example set MUST be usable by plans 07, 08 and 09 unchanged.
- NFR-601 Each of the `engines` and `web` suites MUST finish within 1200 s on the reference laptop.

`specs/requirements/06.yaml` marks `proven`: M/Q-S01, S02, S04, S09, S21, S22 and program FR-3, FR-5, with test names of Part 2.

## Acceptance: hypotheses and proofs

Thresholds are the program's (T_CANCEL, T_NVE, T_PYSCF, T_SCF, T_FIELD, T_MD_WALL) and plan 04's T_AS_HEADROOM.

| ID | Hypothesis | Experiment and observable | Falsified if |
|---|---|---|---|
| H1 | Wave 1 branches are independent (program H7) | merge plan/02..05 onto their common base in two orders; compare tree ids; `ci.py all` | a conflict, unequal trees, a red stage, or an ownership violation on any branch |
| H2 | Every action works end to end | E02 to E04 | any action not `succeeded`/`accepted`, or the reader disagrees |
| H3 | No crash gives false success (program H3) | 100 seeded kills | one `succeeded` attempt with a missing or mis-hashed file, or an attempt left live |
| H4 | Estimates and limits fit real engines | E06, E07 | real use above estimate, or a case fails at the 512 MiB headroom |
| H5 | Resume and CLI replay are exact | E05, E08 | any differing byte |
| H6 | Browser and server agree | W06-01 to W06-13 | any assertion fails |
| H7 | A reconnecting page loses and repeats nothing | W06-03 in three browsers | a missing or repeated `seq` |
| H8 | The checks can fail | F1 to F8 and the planted faults of the unit specs | an injected fault stays green |
| H9 | The tools and helpers are fully tested | `ci.py coverage --plan 06`, `check_tests.py --plan 06` | a missed line, branch or function, or a refused test |

| Given | When | Then | Req | Test |
|---|---|---|---|---|
| both binaries mounted | stack starts | `/capabilities` lists both editions and their digests | FR-601 | E01 |
| a 64-atom lattice | `md` through the API | frames, energies and hashes agree with the reader | FR-602 | E02 |
| H2O, one iteration | `scf` | `nonconverged`, `partial`, no energy, `field` refused | FR-602 | E04 |
| a cancelled `md` run | resume | arrays equal the uninterrupted run | FR-604 | E05 |
| the biggest allowed case | run | RSS and bytes within the estimate | FR-605 | E06 |

**H1 is waived (recorded 2027-01-01, not passed):** the owner ordered all work directly on `main` ("why u do it on the worktree, do it in main"), so no `plan/02` to `plan/05` branches exist to merge in two
orders. `merge_order.py` and its tests stay.

### Fault-injection matrix

| ID | One change | Expected |
|---|---|---|
| F1 | Flip one byte of a stored real `positions.bsar` | client gets `integrity`; `artifact_integrity_failed` logged |
| F2 | Delete one object of a `succeeded` attempt, then run the K checker | it counts 1 |
| F3 | Point the materials entry of the workers file at `/bin/false` | engine exits non-zero, health `engine: false` |
| F4 | Change one byte of a copied `positions` payload before the reader compare | E02 comparison fails |
| F5 | Lower one estimate passed to the E06 comparison to real use minus 1 MiB | E06 check fails |
| F6 | `--as` below the binary's image size in E07 | the run fails, so the bisection has a real lower bound |
| F7 | Two merge-order scratch branches that edit one line differently (temp repo) | `merge_order.py` exits 1 |
| F8 | A commit touching `apps/api` without a `fixes.json` entry (temp repo) | `check_fixes.py` exits 1 |

## Execution contract: one shot, nothing left open

Program contract applies. Done means H1 to H9 hold with evidence in `release/evidence/06/`, `python3 tools/ci.py all` is green on the merged tree, and `fixes.json` lists every fix. No seam test is weakened to pass. Parts of the hand-off that need an edition module are not open items: they are named in "Hand-offs to plans 07, 08 and 09".

## Preflight gate

Print one line per row; stop on any failure.

| Needed | Check |
|---|---|
| Plans 02 to 05 merged, branches `plan/02..05` still exist | `git branch --list 'plan/0[2-5]'`; `python3 tools/ci.py all` passes |
| Coverage and test-check tools (plan 10 part A) | `python3 tools/ci.py coverage --plan 01` and `python3 tools/check_tests.py --plan 01` exit 0 |
| Docker, 15 GB free, load below 10 | `docker info` within 20 s; `df -g .`; `uptime` |
| Both workers build for Linux | `python3 tools/heavy.py -- python3 tools/build.py bmat bqchem --target linux-<arch>` |
| Playwright browsers (a download; Evint approves) | `pnpm exec playwright install chromium firefox webkit` |
| Port 8086 free | `lsof -i :8086` shows nothing |

## Global Constraints

Program constraints apply, and every task follows plan 00 "Review of every task". Also: one worktree, `.claude/worktrees/plan-06`; no `page.route` or stub for anything under `/api`; no sleep used as a proof (poll a state with a deadline); every suite starts from a reset stack; seeds are printed and can be set with `BSTUDIO_SEED`.

## Review Focus

1. Any check where both sides come from product code: the reader must import nothing from `packages/`.
2. Kill runs: proof that kills hit live processes, and the SQL that defines false success.
3. E07: the address-space number, not RSS, decides headroom.
4. Fixes: each has a unit test in the owning package, and no contract moved.
5. The reconnect test restores the stack in `finally`.

## Decisions (all settled)

| # | Decision | Reason |
|---|---|---|
| I1 | Plan 04's hand-off: `app` as `1000:1000`; `engine` as `0:1000`, `cap_drop: ALL` plus `SETUID, SETGID, KILL, CHOWN, DAC_OVERRIDE`, `read_only`, disk volume `work` at `/work` (0711) and tmpfs `/tmp` (0700), `init: true`; volume `data` at `/data`; a one-shot `init` service chowns it to `1000:1000`. Workers get uid and gid `65532 + slot` from the scheduler | Same shape plan 09 will ship |
| I2 | Internal networks `appdb` (`app`, `postgres`) and `enginedb` (`engine`, `postgres`); `app` and `engine` share none. `app` and `postgres` also join the default network for their 127.0.0.1 ports (`${BSTUDIO_PORT}:8080`; devstack's `554NN`) | D10, D23; D24 gets the real published port |
| I3 | Engine `mem_limit` 4 GiB (`BSTUDIO_ENGINE_MEM`), `LOG_LEVEL=debug`, no references file | Fixed `engineMemoryMib` makes estimates repeatable |
| I4 | `up` always rebuilds workers and web, then recreates containers | A stale binary would prove nothing |
| I5 | `down --reset` removes the volumes and `.dev/plan-NN` through `devstack.py reset` | Worktrees share project names |
| I6 | All suites are `*.spec.ts` under `tests/integration/{engines,web}`, each with its own `playwright.config.ts` and its own `ci.steps.json` (stage `e2e`, `heavy` and `stack` true, argv `pnpm exec playwright test -c <that config>`), because `ci.py` globs no Playwright config outside `tests/web`. Durations are recorded; a step over 900 s is split by spec before the run ends; `faults/faults.config.ts` runs by hand | Step limit of 1200 s |
| I7 | With `BSTUDIO_BASE_URL` set, helpers start no stack and use compose project `BSTUDIO_COMPOSE_PROJECT` for service control | Plan 09 runs the same tests on its images |
| I8 | Hand runs (`exec`) are root in a throwaway directory under `/work` | other users cannot list or write `/work` (0711) and cannot enter `/tmp` (0700); a hand run is a developer's instrument, not a worker |

## File Structure

```text
tests/integration/
  stack.py  stack.compose.yaml  workers.json  ci.steps.json  {engines,web}/ci.steps.json  merge_order.py  check_fixes.py
  py/{bsim_read.py, test_bsim_read.py, test_stack.py, test_merge_order.py, test_check_fixes.py}
  helpers/{stack,api,page,examples,playwright,judge}.ts
  vitest.config.ts  unit/{stack,api,page,examples,playwright,judge}.spec.ts
  engines/{playwright.config.ts, registry,hand,isolation,actions,quantum,control,limits,logs}.spec.ts
  web/{playwright.config.ts, web-client,artifact-reader,reconnect,draft-sync,jobs,projects,run,compare,
       settings,about,csp,version,a11y}.spec.ts
  faults/{faults.config.ts, kills.spec.ts}
```

Plan 05 names two files `*.test.ts`; here they are `web-client.spec.ts` and `draft-sync.spec.ts` so that one runner and no other runner picks them up.

## Shared interfaces (used by plans 07, 08, 09)

```text
python3 tests/integration/stack.py up [--workers FILE] [--ready-timeout-s N]|down [--reset]|seed|logs|stop|start|pause|unpause|kill <service|worker>|
        app-version <v>|cp <sha256> <dest>|corrupt <sha256>|sql "<query>"|env|
        exec [--put NAME=PATH]... [--get NAME=PATH]... -- ARGV...|references <file|none>   --plan NN   # NN 06..09
```
Compose project `bstudio-NN`, port `8080 + NN`, files `infrastructure/dev.compose.yaml` plus `stack.compose.yaml`. `up` returns when `/health/ready` is ok, with `engine: true`.

- **`env`** prints `KEY=VALUE` lines: every line of `devstack.py env` (`DATABASE_URL`, `PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`, `BSTUDIO_PORT`, `BSTUDIO_DATA_DIR`, `LOG_LEVEL`; the host-side view), then `BSTUDIO_BASE_URL=http://localhost:<port>`, `BSTUDIO_COMPOSE_PROJECT=bstudio-NN` and `BSTUDIO_ARCH=arm64|amd64`.
- **`sql "<query>"`** runs `psql` in `postgres` and prints tuples only (`-tA`: no header, no row count, columns joined by `|`); an SQL error exits non-zero.
- **`exec`** runs `ARGV` in the `engine` container, as root without the worker limits, in a fresh directory under `/work` that it removes afterwards. `--put NAME=PATH` copies the host file or directory `PATH` in as `NAME`; `--get NAME=PATH` copies `NAME` out to the host `PATH` after the command, whatever its exit code (a `NAME` the command did not create is skipped). Parent directories of a `NAME` given to `--get` are created before the command runs. Files travel as a `tar` stream over `docker compose exec` (one mechanism for `/work` and `/tmp`). `argv[0]` of `bmat` or `bqchem` means `/opt/workers/<name>`. Stdin is forwarded; stdout, stderr and the exit code are the command's.
- **`references <file|none>`** takes a JSON array of `ReferenceRow` (program C6), copies it to `.dev/plan-NN/refs/references.json` (mounted read-only at `/refs` in `app`, where `BSTUDIO_REFERENCES_FILE` always points), recreates `app` only (it alone reads the file, at start) and returns when ready. `none` removes the file: the table is then empty. If `app` does not become ready, the previous file is put back, `app` is recreated, and the command exits 1. With `BSTUDIO_BASE_URL` set it exits 2: a shipped image has its references baked in.

```ts
// helpers/playwright.ts
export function stackConfig(o: { plan: number; testDir: string; browsers?: ("chromium"|"firefox"|"webkit")[] }): PlaywrightTestConfig; // workers 1, globalSetup up, teardown down --reset (kept with BSTUDIO_KEEP=1); grepInvert /@shipped/ on a dev stack, /@dev-stack/ when BSTUDIO_BASE_URL is set
// helpers/stack.ts
export const baseUrl: string;  export function stack(...args: string[]): Promise<string>;
export function engineExec(argv: readonly string[], o?: { stdin?: string; put?: Record<string, string>; get?: Record<string, string> }):
  Promise<{ code: number; stdout: string }>;                  // stack.py exec; key = name in the container, value = host path; a non-zero code is returned, not thrown
export function setReferences(file: string | null): Promise<void>;   // stack.py references <file|none>
// helpers/api.ts   (createApi from @bstudio/web-client with Origin set)
export function api(): Api;                                                // running worker digest: api() capabilities, editions[].workerDigest
export function newProject(edition: Edition, name?: string): Promise<ProjectDetail>;
export function submit(projectId: string, input: RecipeInput): Promise<JobResponse>;       // recipe, then job
export function settle(attemptId: string, timeoutMs: number): Promise<AttemptSnapshot>;    // terminal state or throws
export function stored(attemptId: string, dir: string): Promise<ArtifactInfo[]>;           // copies from the volume, not via the API
export function read(file: string): { header: object; payload: Uint8Array };               // runs bsim_read.py
// helpers/page.ts
export function watchPage(page: Page): { assertClean(): void };   // CSP violations, console errors, other origins
export function expectAccessible(page: Page): Promise<void>;      // axe serious/critical, one h1, no horizontal overflow
export function openRun(page: Page, edition: Edition, attemptId: string): Promise<void>;
export function waitForState(page: Page, state: AttemptState, timeoutMs: number): Promise<void>;
// helpers/judge.ts   pure; imports no product package
export function ljSum(positions: Float64Array, cell: number[], lj: { sigma; epsilon; cutoff; mode }): { energy: number; maxForce: number };
export function msd(unwrapped: Float64Array, frames: number, atoms: number, maxLag: number): Float64Array;   // centre of mass removed, all origins
export function estimateViolations(rows: { case; memoryMib; rssMib; outputBytes; storedBytes }[]): string[];
export function minimalPassing(run: (bytes: number) => Promise<boolean>, lo: number, hi: number, step: number): Promise<number>;  // throws if run(lo) succeeds or run(hi) fails
export function killVerdict(attempts, artifacts, objects): string[];       // the K02 violations
export function killRunValid(trials): string[];                            // the K03 violations
export function logViolations(lines: string[], required: Record<string, string[]>, markers: string[]): string[];
// helpers/examples.ts
export function seedExamples(): Promise<Examples>;
type Examples = { materials: { projectId; md; mc; relax; rdf; msd; vacancy; cancelledMd }; quantum: { projectId; h2; h2o; densityField; orbitalField; nonconverged } }; // attempt ids
```
`bsim_read.py` (standard library only, run with `python3 -I`): `array <file>` prints the header and the payload as base64 and exits 1 on bad magic, version, padding, or a payload length that differs from shape times dtype; `manifest <dir>` checks every listed file's size and SHA-256.

## Parallel groups

All agents work in the one worktree and commit only their own files (a product fix is one commit by the agent that found it). Every command that starts the stack goes through `heavy.py`, so groups take turns on it and write in parallel.

| Group | Tasks | Files owned | Waits for |
|---|---|---|---|
| G0a merge check | 1 | `merge_order.py`, its test | preflight |
| G0b base | 2, then 3 | `stack*`, `workers.json`, `ci.steps.json`, `helpers/**`, `unit/**`, `vitest.config.ts`, `py/bsim_read*`, `py/test_stack.py`, `engines/{playwright.config,registry.spec,hand.spec,isolation.spec}.ts`, `engines/ci.steps.json` | preflight |
| G1 engine seams | 4, 5, 6 | `engines/{actions,quantum}`; `engines/control`; `engines/limits` | 3 |
| G2 web seams | 7, 8, 9 | `web/ci.steps.json`, `web/{playwright.config,web-client,artifact-reader,draft-sync,about,csp,version}*`; `web/{jobs,projects,run,compare,settings,a11y}`; `web/reconnect` | 3 |
| G3 faults | 10 | `faults/**` | 3 |
| G4 close | 11 | `engines/logs`, `check_fixes*`, `specs/requirements/06.yaml`, `release/evidence/06/` | 1, G1, G2, G3 |

Longest chain: 2 -> 3 -> 8 -> 11.

## Tasks

`S <dir>` means `python3 tools/heavy.py --timeout-s 1200 -- pnpm exec playwright test -c tests/integration/<dir>/playwright.config.ts`. A seam test is expected to pass on correct code, so "see it fail" means: run its fault row (F-id) or assert a deliberately wrong value once, record the failure, then run the real test. A red real test starts the Fixes procedure.

### Task 1: Merge-order check
**Files:** `merge_order.py`, `py/test_merge_order.py`.
**Interfaces:** `merge_order.py --base REF --branches A,B,C,D [--root DIR]`: two detached worktrees under `.claude/worktrees/plan-06-order-{a,b}`, merging in the given and the reverse order; runs `check_ownership.py` per branch; exit 0 only with no conflict and equal `HEAD^{tree}`; removes its own two worktrees.
- [ ] Tests on temp repositories: disjoint branches exit 0; F7 exits 1 naming the file and both worktrees are gone afterwards; `ownership_violation_exits_1`; `verdict` table: equal trees and no conflict 0; unequal trees, a conflict or an ownership failure 1. Run, FAIL; implement; PASS.
- [ ] Run on `plan/02..05` with the plan 01 merge commit as base, then `ci.py all` in order a (equal trees make order b the same input). Save tree ids and the log to `release/evidence/06/h7/`. A difference stops the plan.
- [ ] Commit `test(integration): prove wave 1 merges in either order`
**Acceptance:** H1, F7; program FR-5.

### Task 2: Running stack, reader and helpers
**Files:** `stack.py`, `stack.compose.yaml`, `workers.json`, `ci.steps.json` (stage `unit`: `uv run pytest tests/integration/py`; stage `coverage`: see Coverage), `helpers/{stack,api,page,playwright,judge}.ts`, `vitest.config.ts`, `unit/{stack,api,page,playwright,judge}.spec.ts`, `engines/isolation.spec.ts`, `py/{bsim_read,test_bsim_read,test_stack}.py`, `engines/{playwright.config.ts,ci.steps.json}`. `test_stack.py` also checks that each of `engines` and `web` that has a `playwright.config.ts` has a step naming it.
**Interfaces:** "Shared interfaces" above. `workers.json`: `[{"edition":"materials","path":"/opt/workers/bmat"},{"edition":"quantum","path":"/opt/workers/bqchem"}]`, with `dist/bin/linux-<arch>` mounted at `/opt/workers`.
- [ ] `test_bsim_read`: a file written with `struct` is accepted; `array` rejects bad magic, version, padding, short payload, shape mismatch; `manifest_rejects_flipped_byte`, `_wrong_size`, `_missing_file`, `_empty_artifacts`, each exit 1 naming the file, beside an accepted manifest. FAIL, implement, PASS.
- [ ] `test_stack`, real processes: unknown command, missing `--plan`, `--plan 05` and `10` exit 2; 06 gives port 8086; rendered compose has `engine` on `enginedb` only, no network holding both `app` and `engine`, every published port on 127.0.0.1; `env` prints exactly the listed keys; `sql "select 1/0"` exits non-zero; `cp` of an unknown digest exits 1; `exec --get` of a name not created writes nothing and keeps the command's code; `references x` with `BSTUDIO_BASE_URL` set exits 2; after `down --reset` the volumes and `.dev/plan-NN` are gone; the `up` rows of the Coverage table. Each of `engines` and `web` with a `playwright.config.ts` has a step naming it. FAIL, implement, PASS.
- [ ] `unit/judge.spec.ts`, hand values: two atoms at 1.5 sigma, force-shifted 2.5, give the energy and force written as literals; `msd` of one atom moving (1,0,0) per frame among two atoms is 0, 0.25, 1; `estimateViolations` reports rss above estimate, rss missing or <= 1 MiB, stored 0 or above estimate, and nothing for a good row; `minimalPassing` finds 640 for a `run` true from 640, and throws when `run(lo)` is true; `killVerdict` reports a live attempt, a missing object, a wrong hash, an unlisted required artifact, two successes of one job; `killRunValid` reports 14 live hits of any one target and 19 successes; `logViolations` reports a missing event, a missing field, a non-JSON line, a marker.
- [ ] `unit/page.spec.ts`, real Chromium on a real local server: a clean page passes `watchPage` and `expectAccessible`; each of a console error, a CSP violation, a request to a second port, two `h1`, an `img` without `alt`, a 2000 px wide element makes the helper throw.
- [ ] `unit/{stack,api,playwright}.spec.ts` on the live stack: every export once with a literal expectation, and its error: `stack("nope")` rejects; `engineExec` returns a non-zero code; `settle` with 1 ms throws; `stored` of an unknown attempt throws; `read` of a corrupt file throws; `openRun` then `waitForState` for a state never reached throws after its timeout.
- [ ] `engines/isolation.spec.ts` (E11): `foreign_host_403`; as uid 65532 (`setpriv` through `engineExec`, asserting `id -u`), `bash` `/dev/tcp` connects to `postgres:5432` and to neither `app:8080` nor `1.1.1.1:443`.
- [ ] `python3 tools/ci.py integration --plan 06 --list` and the same without `--list` must not fail for lack of Deno test files; if it does, that is a plan 01 defect (rule 4).
- [ ] Commit `test(integration): add running stack, independent reader and helpers`
**Acceptance:** FR-607.

### Task 3: Registration and example runs
**Files:** `engines/registry.spec.ts`, `engines/hand.spec.ts`, `helpers/examples.ts`, `unit/examples.spec.ts` (every id returned; states `succeeded` except `cancelledMd` `cancelled` and `nonconverged` `nonconverged`; ids distinct).
- [ ] E01: `engines.json` and `/capabilities` list both editions; each digest equals Python `hashlib` of the mounted binary; actions are `md,mc,relax,analyze` and `scf,field`; `resume` is a materials feature. `bqchem basis --name N --elements 1,...,10` run with `engineExec`, `rfc8785`-canonicalized by Python, equals each served `basisSets` entry, whose names are exactly `sto-3g` and `6-31g`. F3.
- [ ] E09 and E10 in `hand.spec.ts` (Part 2): the `engineExec` and `setReferences` tests. FAIL first with the helper's command absent, then PASS. Commit `test(integration): prove hand runs and references loading`.
- [ ] `seedExamples`: structures use `buildLattice` (FCC 4x4x4) and inline H2, H2O; runs are short (each under 30 s) and state `memoryMib` 1024, which also fits the shipped engine; `cancelledMd` is a long run cancelled after its first metrics event. `stack.py seed` calls it and prints the ids.
- [ ] Commit `test(integration): register real engines and seed example runs`
**Acceptance:** FR-601, F3.

### Task 4: Every action through the API
**Files:** `engines/actions.spec.ts`, `engines/quantum.spec.ts`. Assertions: Part 2, E02 to E04.
- [ ] Write E02 to E04; record F1, F4; run `S engines`; fix through the Fixes procedure; commit `test(integration): prove every action against stored files`
**Acceptance:** H2, FR-602, F1, F4.

### Task 5: Cancel, resume and replay
**Files:** `engines/control.spec.ts`. Assertions: E05, E08.
- [ ] Write, run, commit `test(integration): prove cancel, resume and CLI equality with real engines`
**Acceptance:** H5, FR-603, FR-604.

### Task 6: Estimates and process limits
**Files:** `engines/limits.spec.ts`. Assertions: E06, E07.
- [ ] Write; record F5, F6; run; save the table (case, estimate, RSS, bytes, minimal `--as`) to `release/evidence/06/limits.json`; commit `test(integration): compare estimates and limits with real engines`
**Acceptance:** H4, FR-605.

### Task 7: Client, reader, draft, headers
**Files:** `web/playwright.config.ts`, `web/ci.steps.json`, `web/{web-client,artifact-reader,draft-sync,about,csp,version}.spec.ts`.
`createArtifactClient` needs a Worker, so the spec bundles `artifact.worker.ts` and a three-line entry (esbuild `stdin`, no source file) and serves both by `page.route` at `/__reader` on the app's origin; nothing else is routed.
- [ ] W06-01, 02, 04, 10, 11, 12 (assertions in plan 05's table). W06-12 is tagged `@dev-stack` and uses `stack.py app-version e2e-new` against the web build `dev`, then restores it. Run `S web`; commit `test(integration): prove web client against the real API`
**Acceptance:** H6, F1.

### Task 8: Browser workflows
**Files:** `web/{jobs,projects,run,compare,settings,a11y}.spec.ts`.
- [ ] W06-05 to 09 and 13 (plan 05's table), each using `seedExamples` and `watchPage`; `run` and `a11y` also in Firefox and WebKit. Run `S web`; commit `test(integration): prove browser workflows on the live stack`
**Acceptance:** H6.

### Task 9: Reconnect in three browsers
**Files:** `web/reconnect.spec.ts`, in Chromium, Firefox and WebKit.
- [ ] W06-03. The `seq` list rendered by the page must equal `select seq from app.events where attempt_id = ...` (`stack.py sql`). Assert once against a list with one `seq` removed to see it fail. Commit `test(integration): prove event reconnect in three browsers`
**Acceptance:** H7.

### Task 10: Seeded kills
**Files:** `faults/{faults.config.ts,kills.spec.ts}`. Assertions: K01 to K03.
- [ ] Write; K02 and K03 call `killVerdict` and `killRunValid`; record F2 on the live data (delete one object, verdict counts 1); run `python3 tools/heavy.py --timeout-s 7200 -- pnpm exec playwright test -c tests/integration/faults/faults.config.ts`; save seed, the 100 rows and counts to `release/evidence/06/kills.json`; commit `test(integration): 100 seeded kills never give false success`
**Acceptance:** H3, F2.

### Task 11: Logs, trace, fixes and evidence
**Files:** `engines/logs.spec.ts`, `check_fixes.py`, `py/test_check_fixes.py`, `specs/requirements/06.yaml`, `release/evidence/06/`.
**Interfaces:** `check_fixes.py --base REF --fixes release/evidence/06/fixes.json [--root DIR]`.
- [ ] `check_fixes` tests on temp repositories: `covered_commit_exits_0`; `entry_for_other_commit_exits_1`; `unlisted_path_exits_1`; F8 (no entry) exits 1; a commit inside plan 06 paths only needs none. FAIL, implement, PASS. Run it on the branch.
- [ ] L01. Write `06.yaml`. `uv run python tools/trace.py` passes; then assert that every M/Q ID whose program "Proven in" column names only 04, 05 or 06 has a `proven` entry, and record any that does not as a failure.
- [ ] After the last fix, rerun `S engines`, `S web`, `ci.py all`, and, if any fix touched `apps/scheduler`, `apps/api` or `server-kit`, rerun Task 10.
- [ ] `gates.json`: program C6 rows for A04, A05, A06, A22, A24 with both worker digests and `arch`. Commit `docs: add integration evidence`
- [ ] `python3 tools/heavy.py -- python3 tools/mutate.py --critical tests/integration/helpers/judge.ts tests/integration/py/bsim_read.py tests/integration/merge_order.py tests/integration/check_fixes.py --out release/evidence/06/mutate.json` exits 0: every surviving change is killed by a new test or recorded as equivalent with its reason.
- [ ] `python3 tools/ci.py coverage --plan 06` exits 0; `python3 tools/check_tests.py --plan 06` exits 0.
- [ ] Final branch review (plan 00, "Review of every task", item 6).
**Acceptance:** H1 to H9.

## Hand-offs to plans 07, 08 and 09

- 07 and 08: use `engineExec` and `setReferences`, and read worker digests from `/capabilities`; no own compose helper or override file. Tests that call `setReferences` run only on the dev stack. Import `helpers/*`, use `stackConfig({plan: 7 or 8, testDir})` in `tests/e2e/<edition>/<edition>.config.ts`. Edition-only parts of the hand-off are theirs: the edition search parameter surviving reload (W06-08), edition views and structure or experiment pages, and "no chart renders" for a corrupted artifact inside an edition view (W06-02 proves the client's `integrity` error).
- 09: set `BSTUDIO_BASE_URL` and `BSTUDIO_COMPOSE_PROJECT` to run `engines`, `web` and the kill run on the shipped images; `stack.compose.yaml` (I1, I2) is the working shape for `compose.yaml`; `limits.json` has the measured memory numbers.

# Part 2: test specification

Test titles start with the ID; those that prove a requirement also carry `T-M-Sxx T-Q-Sxx` for `06.yaml`: E02 (S01, S02, S09), E05 (S04), E06 (S22), W06-03 (S21); E02 also carries FR-3, and `merge_order` test `test_orders_give_one_tree` carries FR-5.

## engines/hand.spec.ts

**E09 engineExec.** `put: {"a.txt": <host file>, d: <host directory holding b.bin>}`, `stdin: "in"`, `get: {"out/c": <host path>}`, argv `sh -c 'cat - a.txt d/b.bin > out/c; echo done; exit 3'`: resolves with `code` 3 (no throw) and `stdout` `done`, the host file equals the three byte strings joined, and the directory under `/work` is gone. `bmat validate --config c.json` with a valid config gives code 0, with one unknown key a non-zero code.
**E10 references** (tagged `@dev-stack`, left out when `BSTUDIO_BASE_URL` is set). With `digest` = `editions[materials].workerDigest` from `/capabilities` (also equal to Python's hash of the binary): load one `fail` row with that `engineDigest`: capabilities lists it and an `md` recipe is refused 422 while an `scf` recipe is accepted. The same row with another digest is listed as `not_run` and blocks nothing. A file that is not an array exits 1 and the previous rows are still listed. `setReferences(null)`: the list is empty and the `md` recipe is accepted. The test clears in `finally`.

## engines/actions.spec.ts

Refusals assert the status and `code`, and an unchanged job count.

**E02 materials actions.** For `md`, `mc`, `relax`, `analyze` with `rdf`, `msd`, `vacancy_formation`: state `succeeded`, validity `accepted`; artifact names are exactly C3's plus `manifest.json`; for each file, `bsim_read manifest` passes and the API's `sha256` and data bytes (all chunks) equal the copied file and its payload. Structure imported once by upload (extended XYZ) and once inline, with equal canonical bytes. Physics, computed in the test from the payloads:
- `md`: frame count is `floor(steps/stride) - floor(warmup/stride)`, above 0, and every frame has a thermo row (assert the matched count); `ljSum` of each equals column `potential` within 1e-10 relative; positions differ between first and last frame; the last `kinetic` equals `sum(0.5 m v^2)` of `velocities_final`; `total == potential + kinetic`; `max|total - total0| / max(|total0|, kinetic0)` is at most T_NVE.
- `mc`: the same frame and energy checks; no `time` column; `mc_acceptance` in (0, 1).
- `relax`: one atom of the lattice is moved by 0.1 sigma; the initial `maxForce` is above `force_tol`, the final one at `positions.bsar` is at most it, the energy fell and positions changed.
- `vacancy_formation`: summary equals `E_vac - (N-1)/N * E_bulk` from the two input manifests within 1e-12 relative.
- `rdf`, `msd`: shapes match `bins` and `max_lag_frames`; rdf is 0 below `0.8 sigma` and above 1 somewhere in the first shell; `msd.bsar` equals `msd()` of `positions + images * cell` within 1e-10, starting at 0 and ending above 0.

## engines/quantum.spec.ts

**E03 scf and field.** Structure, basis name and expected energy come from a committed `fixtures/reference/quantum` case (H2 and H2O): `e_total` within T_PYSCF. With `density.bsar` P and `overlap.bsar` S, `sum_ij P_ij S_ij` equals the electron count within T_SCF. `field` density of H2 on a 64^3 grid with 6 bohr margin integrates (cell volume from the grid as plan 01's schema defines it) to 2 within 1%, and so does twice the squared orbital 0. H2O is not integrated: the oxygen 1s core is too narrow for this spacing (errors up to about 1 electron, depending on where the nucleus falls between points). Instead ten H2O grid values are compared with the density Python computes from P, the basis and the grid, to 1e-8 relative. API bytes equal files as in E02.
**E04 nonconverged.** `max_iterations: 1` on H2O: `nonconverged`, `partial`, only trace, overlap, diagnostics and manifest; summary has no `e_total` or `e_electronic`; a `field` recipe on it is 422 `scientific_validation` with issue `input_not_accepted`, and a comparison of it with an accepted run is 422 `scientific_validation`; the same `field` on an accepted H2O run is accepted.

## engines/control.spec.ts

**E05 cancel and resume.** 256 atoms, 20,000 steps. Cancel after the third metrics event: 202 within 1 s, terminal `cancelled` within 5 s, `checkpoint.bin` present. Resume: `succeeded`, `resumeOf` set; its first metrics `step` is above the cancelled attempt's last one, and its manifest `inputs` lists `previous` with the cancelled manifest's digest; `thermo`, `positions`, `images`, `steps` and `velocities_final` equal byte for byte those of an uninterrupted run of the same recipe. Quantum: cancel a running 64-AO `direct` scf, same time limits, state `cancelled`.
**E08 CLI replay.** For `md` and `scf`: the stored config, run with `bmat run` / `bqchem energy` through `engineExec`, gives artifacts with the manifest's digests.

## engines/limits.spec.ts

**E06 estimates.** Cases, each of which MUST be accepted and succeed: `md` 256 atoms 10,000 steps (also wall <= 120 s), `md` 32,768 atoms 100 steps, `mc` 864 atoms, `relax` 256, `rdf`, `msd`, `vacancy_formation`, `scf` 64 AO `dense`, `packed` and `direct`, `field` 128^3. `estimateViolations` over them is empty: `rss_peak_mib` of the `attempt_terminal` line (above 1 MiB; a case under 1 s is measured by polling `VmHWM` in `engineExec`) <= `memoryMib`, and the sum of artifact `bytes`, above 0, <= `outputBytes`. One `md` with `memory_budget_mib: 1` is refused at recipe creation: 422 `scientific_validation`, issue `budget_exceeded`.
**E07 address space.** For each E06 case `minimalPassing` runs the binary with `engineExec` under `prlimit --as=X` (lower bound 16 MiB, which it asserts to fail; step 16 MiB): the result is <= `(memoryMib + 512) MiB`. Then submit the biggest case of each edition with `memory_budget_mib = memoryMib` (the tightest limit the platform can set): `succeeded`.

## web specs

W06-01 to W06-13: assertions are plan 05's table, unchanged except the two file names and the W06-12 method. W06-02 also asserts that the number of frames read equals `shape[0]` and is above 0. W06-07 compares every displayed summary value and digest with `stored()` output.

## faults/kills.spec.ts

**K01 runs.** 25 trials each for worker (`kill worker`: SIGKILL of the `bmat` or `bqchem` pid), scheduler (`kill engine`), `app` and `postgres`, order and delay (uniform in 0 to 1.2 times that run's measured duration, taken from three unkilled runs) from the seed. Each trial: submit a short `md` or `scf`, kill, `start` the service, `settle`; a submit that got no reply is repeated with the same idempotency key and must give one job.
**K02 verdict.** After all trials, from `stack.py sql`: no attempt in `queued`, `starting`, `running`, `cancelling` or `finalizing`; for every `succeeded` attempt, each artifact row's object exists and `hashlib` equals `sha256`, and every required artifact of its action is listed; no job has two `succeeded` attempts. Count of violations is 0. F2.
**K03 not empty.** At least 20 trials end `succeeded` and at least 20 do not; at least 15 trials of each of the four targets hit a live attempt. Otherwise the run is invalid and fails.

## engines/logs.spec.ts

**L01.** The test creates a project named `MARKER-7f3a` with an atom coordinate `1.2345678901`, runs one job, sends a foreign `Host`, fills the queue with `engine` stopped until a submit is refused (then deletes that project and starts `engine`), and reads a corrupted artifact. It then reads live `stack.py logs`, which hold its own `job_id`. `logViolations` is empty: `http_request`, `request_refused`, `job_submitted`, `submit_refused`, `attempt_state`, `attempt_terminal`, `scheduler_started`, `engine_registered`, `artifact_integrity_failed`, `sse_open`, `sse_close`, `migration_applied` each occur with the program's fields; neither marker occurs anywhere.
