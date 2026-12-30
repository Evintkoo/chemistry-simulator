# Local Release Implementation Plan

Part 1 is the plan: part A builds what a user runs (wave 3), part B proves the finished product and releases the source (wave 4). Part 2 is the test specification.

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development or superpowers:executing-plans, task by task, with `- [ ]` steps. Read `2026-12-30-00-program.md` first; it wins on any disagreement. Steps marked **[HUMAN]** are done by a person, never by an agent.

**Goal:** A person with only Docker and git runs `git clone` and `docker compose up -d`, gets a working, isolated workbench that can be backed up and upgraded, and every release gate has saved evidence for the exact source that is tagged.

**Architecture:** `compose.yaml` builds three images from source (app, engine, ops) and runs `postgres`, `app` and `engine`; one-shot `init` (database password) and `preflight` (memory, disk, upgrades) services run before them, and an `ops` service (profile `ops`) does backup and restore. Tests of the shipped stack reuse plan 06's helpers; developer-only Python tools do the rest.

**Tech Stack:** Program "Stack and versions". Plan 06's `tests/integration/{stack.py,helpers,py/bsim_read.py}` drive every test of the shipped stack. Added for developers only: syft, grype, gitleaks, tcpdump and `docker:dind`, all as containers pinned by digest in `release/tools.json`, looked up when first used.

**Spec:** MAT B09, B10, B11, B15, 3.4, 4.1, 4.2, 4.4; QC B11, 4.2, 4.4; as narrowed by the program table "Spec parts replaced by the local scope".

**Status:** 📋 PLANNED

All paths are relative to the repository root.

## What the operator does

A user of the finished product:

| Step | Command or action | Time target |
|---|---|---|
| Start | `git clone <url> bstudio` (a full clone, not a ZIP), `cd bstudio`, `docker compose up -d` | first build: measured in Task 9 and printed in the README; later starts T_START |
| Use | open `http://localhost:8080` | |
| Stop | `docker compose down` (data stays; `down -v` erases data **and backups**) | |
| Back up | `docker compose run --rm ops backup`; copy out with `docker compose cp app:/backups/<name> .` | |
| Upgrade | `git pull`, `docker compose up -d` (backs up first when the database must change) | |
| Undo | `docker compose down`, `git checkout <old tag>`, `docker compose run --rm ops restore <name>`, `docker compose up -d` | T_RESTORE |

Steps that need a person:

| When | Who | Action |
|---|---|---|
| Part B | owner of an x86-64 laptop | Four Docker commands of `docs/release/amd64-handoff.md`, returns one folder (about 1 hour, not measured) |
| Part B | Evint or a tester | VoiceOver checklist and Safari frame rate on the M4; second-machine reachability check |
| Part B | three people and an observer | Usability sessions on their own laptops |
| Part B | independent scientific reviewer | Reads the evidence, replays one export, signs |
| End | Evint | Signs, approves the tag and any push; approves every merge |

An agent MUST NOT create or edit any file under `release/signoff/`, `release/manual/` or `release/usability/sessions/`.

## Logging and debugging

Format, redaction, base events and the 10 MiB x 3 cap are the program's. Added here (Python writes the same JSON shape with `service: "ops"`):

| Event | Level | Emitter | Extra fields |
|---|---|---|---|
| `preflight_failed` | error | ops | reason (`low_memory`, `low_disk`, `schema_newer`, `backup_failed`, `database`), observed, required |
| `backup_done` | info | ops | kind (`manual`, `pre_upgrade`, `pre_restore`), files, bytes, corrupt_count, duration_ms |
| `backup_failed` | error | ops | code, fingerprint |
| `restore_verified` | info | ops | rows_checked, files_checked, mismatches, duration_ms |

`preflight_failed` also prints one plain sentence saying what to change, on stderr. A user reads `docker compose logs preflight`; `docs/user/troubleshooting.md` has one heading per reason and per Docker error below. No alerting; the health page is plan 04's.

## Scope

In: `compose.yaml`; `images/`; `README.md`, `LICENSE`, `.dockerignore`; the references file; first-start checks; backup, restore, upgrade and undo; isolation, no-outbound, attack and hostile-input proofs on the shipped stack; SBOM, license, secret and vulnerability checks; clean-clone and reproducible-build proofs; user docs except the edition tutorials; performance harness; final gates, parity, accessibility, crawl, crash, usability, evidence, sign-off and tag.

Out: everything hosted (dropped by the program table); edition screens and `docs/user/{materials,quantum}` (07, 08); new science. Part A uses no edition screen: its journeys go through the API with the real engines from plan 06.

A defect found in another plan's path is fixed by a failing test first, then a small commit on `main` that Evint approves (program rule 4). It is never fixed on `plan/09`; the ownership check would fail.

## Stack and versions

Program table. Base images and Blood archives come from `architecture/versions.json` (plan 01) by digest and SHA-256. Ubuntu packages in the engine build are installed from a dated `snapshot.ubuntu.com` snapshot, so two builds get the same clang. Before writing `compose.yaml`, read the current Compose docs for `pull_policy`, `additional_contexts: service:`, `depends_on` conditions and `docker compose cp`; record the minimum Compose version in the quickstart.

## Gaps this plan closes

| Gap after plan 06 | Closed by |
|---|---|
| Nothing a user can start; only dev stacks | Tasks 1, 2, 3 |
| No backup, restore, upgrade or undo | Tasks 4, 5 |
| Isolation, guard and limits proved only at dev level | Tasks 6, 7 |
| No SBOM, license or secret check | Task 8 |
| Nobody proved a clean clone works | Task 9 |
| No user docs or performance harness | Tasks 10, 11 |
| Scientific gates never ran on the shipped binaries or on real x86-64 | Tasks 12, 13 |
| No finished-app performance, accessibility, usability or release evidence | Tasks 14 to 19 |

## Alternatives considered

| Alternative | Why not |
|---|---|
| Publish images to a registry | D25: source builds need no account |
| Backup scripts on the host | A user has no Python and no `pg_dump`; a compose service has both on every OS |
| A fixed database password in `compose.yaml` | Workers can reach the Postgres port; a per-install password costs one one-shot service and no user step |
| Backups in a host folder bind mount | Program: named volumes only; `docker compose cp` gets them out |
| Back up from inside the app | The app would need a second code path in plan 04; the database must also be backed up while the app is stopped |
| Restore only into an empty database | A user's undo always starts with data present; restore saves it first, then swaps in one transaction |
| Image tag `latest`, user runs `build` to upgrade | A forgotten `build` runs old code on a new checkout; a versioned tag is missing after `git pull`, so `up` builds it |
| Trust `docker inspect` for isolation | A flag can be accepted and not enforced; probes act from inside and each has a control that must succeed |

## Risks

| Risk | Handling | Pinned by |
|---|---|---|
| A user's build differs from the gated one | Every image build runs the reference suites on its own binaries and fails on a failing case; byte equality is measured and recorded | Task 2 `test_failing_case_stops_the_build` |
| Upgrade damages data | Automatic backup before any migration; failure blocks the start | Task 5, F6 |
| Backup and sweep race, leaving a backup with missing files | Backup holds store lock `(42001, 3)` shared; the sweep only try-locks it exclusive | `test_backup_during_sweep` |
| One corrupt artifact makes every later backup fail | Files already flagged `corrupt_at` are copied and listed; unflagged mismatch fails | `test_flagged_corrupt_still_backs_up` |
| 8 GB laptop gives Docker about 4 GB | Service limits stay below T_VM_MEM (R5); clean-clone build and starters run under 4 GB and 4 CPUs | Task 3, F4, Task 9 |
| An isolation check passes because it cannot fail | Every probe has a control run without the protection | Task 6, F1 to F3 |
| Workers can reach the Postgres port | Per-install password in a file only uid 999 and gid 1000 read; workers are gid 65532+slot with an empty environment; the app is on another network | Task 6 probes, F13 |
| Secret volume lost while the database volume remains | `preflight` reports `database`; `troubleshooting.md` gives the fix (restore the volume pair, or erase both) | `start.spec.ts` |
| A test erases a real user's data | `tests/release/compose.ts` refuses any compose project not starting `bstudio-09ship` | `compose.spec.ts` |
| A gate is reported without being run | `release_check.py` needs commit, digest and observed value per row and accepts no `not_run` | Task 18, F10 |

## Coverage and hard-to-reach code

| Counted files | Measured by |
|---|---|
| `tools/{backup,restore,release_start,release_verify}.py` | their tests, `tests/release/unit/test_<tool>.py`, need `pg_dump` and `psql`, so they run only through `tests/release/ci.steps.json` (stages `unit` and `coverage`, step `release-ops`) inside a test image (`tests/release/coverage.compose.yaml`: `FROM` the ops image plus pinned `coverage` and `pytest`, against devstack 09's Postgres), plus the shipped specs running the same files under `coverage run -p --branch` through that override; the step starts devstack 09, combines the data files and writes `$BSTUDIO_COVERAGE_DIR/release-ops/coverage.json` with `/app/` paths |
| other `tools/release_*.py` | host `pytest` with `coverage.py`, branches and subprocesses; in the gates stage `release_gates_run.py` is run by its test on the host |
| `images/healthcheck.ts` | `deno test --coverage` of `healthcheck_test.ts`, which spawns it, as the `coverage` step `healthcheck` of `images/ci.steps.json`, which starts devstack 09 and writes `lcov.info` |

Dockerfiles, compose, JSON and YAML are not source files; everything under `tests/` and `tools/tests/` is test code. Shipped images never contain the coverage tools.

| Hard to reach | How the test gets there |
|---|---|
| a commit or sweep during a backup; a killed backup | `on_step` pauses from `backup_paused.py` |
| full backup volume | tmpfs-backed volume in a test override |
| `pg_dump` failing; `psql` failing mid-transaction | held lock with `lock_timeout`; `apply_sql` with a failing file |
| low memory or disk, missing AVX2, emulator | pure decisions over literal `meminfo`, `df` and `cpuinfo` text |
| tools that drive Docker (`clean_clone`, `sbom`, `gates`, `perf`, `parity`) | image, Dockerfile, compose file and commands are arguments; the test gives tiny real ones and runs the real Docker |
| orchestration inside the gates stage | the step list is data built by a pure function; the runner is tested with small real commands |
| person results, sign-off | pure scoring and checking over fixture trees |

Mutation check (critical files): `backup.py`, `restore.py`, `release_verify.py`, `release_start.py`, `release_references.py`, `release_gates.py`, `release_parity.py`, `release_perf.py`, `release_sbom.py`, `release_usability.py`, `release_check.py`. Expected rows in `specs/coverage/09.yaml`: none.

## Requirements

RFC 2119.

- FR-901 `docker compose up -d` in a fresh full clone MUST build and start a ready app with no other command, file or variable, on `linux/arm64` and on `linux/amd64` with AVX2 (program FR-4, D31). On a processor without AVX2 the build MUST stop first with a sentence naming AVX2.
- FR-902 Only `127.0.0.1:${BSTUDIO_PORT:-8080}` MUST be published. `app` with `postgres`, and `engine` with `postgres`, MUST be on two separate internal networks; only `app` MUST also join an ordinary bridge; a worker MUST NOT be able to connect to the app; no container MUST mount the Docker socket (D10).
- FR-903 Every container MUST have a read-only root filesystem, `cap_drop: ALL`, `no-new-privileges`, a memory limit, a pids limit and capped logs; only the scheduler runs as root, with exactly the five capabilities of plan 04 P8.
- FR-904 The running product MUST send no packet to an address outside its own Docker networks. `app` has a route out (it publishes the port), so this is proved by capture; `engine` and `postgres` have no route out.
- FR-905 Startup MUST refuse, with a reason, when Docker's memory is below T_VM_MEM, free disk is below 2 GiB, or the database schema is newer than the code.
- FR-906 Before any pending migration on a non-empty database a verified backup MUST exist; if it fails, nothing MUST be migrated.
- FR-907 Restore MUST verify the backup before changing anything, MUST back up current data first, and MUST replace the database in one transaction; it MUST refuse while the app or engine is connected.
- FR-908 The release MUST have an SBOM per image, and MUST fail on a forbidden or unknown license, a found secret, or a critical or high vulnerability without a written exception.
- FR-909 Every image build MUST run the reference suites on the binaries it just built and MUST fail on a failing case; the app MUST show only rows computed in that build, and none as `pass` for another digest (program NFR-2, C6).
- FR-912 The database password MUST be generated per install with no user step and MUST NOT be readable by a worker.
- FR-910 No visible control MUST be dead as defined in Task 15.
- FR-911 Release evidence MUST fail on any required gate that is missing, `not_run`, `fail`, or recorded for another commit or digest.
- NFR-901 T_START, T_IDLE, T_RESTORE, T_API, T_UI, T_FPS, T_MD_WALL, T_QC_WALL and T_CANCEL MUST hold on the shipped stack, with raw samples (program NFR-1); wall limits double on a 4-core 8 GB laptop.
- NFR-902 Whether two builds give identical worker bytes MUST be measured and recorded; it gates nothing.

## Acceptance: hypotheses and proofs

Added thresholds: T_VM_MEM 3584 MiB (a "4 GB" Docker reports less); T_BUILD_FREE 12 GiB; T_PAR_STATIC 1e-10 rel / 1e-10 abs (energy, virial at step 0); T_PAR_SHORT 1e-8 (positions after 100 steps); T_PAR_SCF 1e-8 Eh.

| ID | Hypothesis | Experiment and observable | Falsified if | Gates |
|---|---|---|---|---|
| H1 | A clean machine with only Docker and git, limited to 4 GB and 4 CPUs, can build it and run both starters | `release_clean_clone.py` in an empty `docker:dind` | any extra step, or `ready` not 200 | FR-4, A10, S15 |
| H2 | The shipped stack is isolated and silent (program H4) | probes from inside; packet capture during a full journey; each with a control | a protected action succeeds, a control fails, or one outbound packet | A05, A08, S11, S12 |
| H3 | No web page or crafted file can drive or break the app | foreign `Host`/`Origin` on every mutation route; hostile uploads | a row or file changes, a restart, or a status other than 400, 403, 413, 422, or 429 with `Retry-After` when uploads queue | A08 |
| H4 | An upgrade can be undone without loss (program H6) | upgrade with a dummy migration, restore, compare row digests and file SHA-256 with code sharing nothing with backup | any mismatch | A26, S16, S23 |
| H5 | x86-64 and arm64 builds compute the same science | gates on each; `release_parity.py compare` of two different architectures | outside T_PAR_* or T_FIELD, or a gate fails | A11, S15 |
| H6 | The build refuses wrong science | build with one expected reference value altered | the image builds |  NFR-2 |
| H7 | Budgets hold on the finished app | `release_perf.py`, `perf.spec.ts` | any threshold missed | A01 to A04, A15, A25, S13 |
| H8 | A new user can start and finish a starter (program H5) | three people, own laptops, docs only | fewer than 3 start it, or fewer than 2 finish | A09, S14 |
| H9 | No crash gives false success on the shipped stack (program H3) | plan 06's kill run (100 seeded kills) with `BSTUDIO_BASE_URL` set | a `succeeded` attempt without verifying files, or an attempt left live | A06 |
| H10 | Nothing is released without evidence | `release_check.py` against broken inputs | it exits 0 | A13, A16 |

| Given | When | Then | Req | Test |
|---|---|---|---|---|
| port 8080 taken | `up -d` | Docker names the port; `BSTUDIO_PORT=8090` then works; data intact | FR-901 | `start.spec.ts 'port taken'` |
| Docker with 2 GB | `up -d` | `preflight_failed low_memory`, app not started | FR-905 | `start.spec.ts 'low memory'` |
| old database, new code | `up -d` | backup `pre_upgrade` exists before `migration_applied` | FR-906 | `upgrade.spec.ts` |
| new database, old code | `up -d` | `schema_newer`, names the restore command | FR-905 | `upgrade.spec.ts` |
| app running | `ops restore` | refuses, nothing changed | FR-907 | `backup.spec.ts` |
| a built image | references are read | each row's `engineDigest` equals the running binary's sha256 | FR-909 | `references.spec.ts` |

### Fault-injection matrix

| ID | One change | Expected |
|---|---|---|
| F1 | Override: engine also joins `front` | the no-route probe connects, so the isolation spec fails |
| F2 | Override: `read_only: false` on app | the write probe succeeds, test fails |
| F3 | Run `fetch` of `192.0.2.1` inside `app` during capture | packet counter > 0, test fails |
| F4 | Override: preflight threshold above the Docker memory | exit 1 `low_memory`, app never starts |
| F5 | Flip one byte of a file inside a backup | `ops restore` exits 1 naming it; database unchanged |
| F6 | Fill the backup volume before an upgrade | `backup_failed`; schema version unchanged |
| F7 | Change one hex digit of the Blood archive SHA-256 | image build fails, nothing unpacked |
| F8 | Add a generated private key to a scratch copy of the tree | secret scan exit 1 |
| F9 | Compare an arm64 record with itself | `release_parity.py` exit 1 `same_arch` |
| F10 | One evidence row set to `not_run`, or with another commit | `release_check.py` exit 1 naming the gate |
| F11 | Add a button with no handler to the fixture page | crawl reports it |
| F12 | Change one value in a restored row | `release_verify.py compare` exit 1 |
| F13 | Override: app also joins the engine network | the worker-to-app probe connects, so the isolation spec fails |

## Execution contract: one shot, nothing left open

The program contract applies. Specific to this plan:

- A missing person or laptop is not a reason to substitute. Finish every task that does not need it, mark its rows `not_run` with the blocker, report and stop. A `not_run` row blocks the release; emulation never stands in for the amd64 laptop.
- The release commit C is frozen once the tools of Tasks 12 to 17 are committed and `ci.py coverage --plan 09` and `check_tests.py --plan 09` pass; every final run happens at C, the tag is put on C, and evidence is committed after it. Any later code commit makes a new C. The part A merge needs the same two commands and the branch review.
- A missed threshold is fixed and the whole gate rerun. A change to engine code or an engine image reruns Task 13; any other code change reruns the automated parts of 14 to 16; person results stay only if the screens they used did not change.
- By design, with reasons: no automatic deletion of backups (the user's data; `ops delete` is manual); runs in progress during an upgrade become `interrupted` (C4, one click to retry); Windows and Linux notes say "not tested on real hardware" unless a usability participant or the amd64 laptop ran that OS.
- Done means H1 to H10 hold with evidence in `release/evidence/09/`, `release_check.py check --require-signoff` exits 0, and the tag exists. Merge and push stay with Evint.

## Preflight gate

`python3 tools/release_preflight.py --part a|b` prints one line per row and exits 1 on any FAIL.

| Needed | Check | Before |
|---|---|---|
| Plan 06 merged | `python3 tools/ci.py all` green on a clean tree | part A |
| Docker, Compose at the minimum version, 40 GB free, load below 10 | `docker info` within 20 s; `docker compose version`; `df` | part A |
| Both architectures buildable | `docker buildx ls` lists `linux/amd64` and `linux/arm64` | Task 9 |
| Licence for the source, or "none, private" | written by Evint in `release/people.md` | part A (Task 10 writes `LICENSE`) |
| Engine tools | `tools/{mat_gates,qc_gates}.py` accept `--bin` and `--out`; the pilots run without Docker | part B |
| Plans 07 and 08 merged | clean tree, `ci.py all` green, their gate files exist | part B |
| Plan 10 part B merged | `release/evidence/10/` holds its merged coverage and mutation reports | part B |
| Their specs can target a running app | `tests/e2e/materials/materials.config.ts` and `tests/e2e/quantum/quantum.config.ts` run with `BSTUDIO_BASE_URL` and `BSTUDIO_COMPOSE_PROJECT` set, leaving out `@dev-stack` tests; each edition's `ci.steps.json` lists its browser steps | part B |
| x86-64 laptop, three participants, scientific reviewer | named in `release/people.md` by Evint | Tasks 13, 17 |
| Windows laptop with Docker | optional; without it Windows is documented as untested | Task 17 |

## Global Constraints

Program constraints apply, with its "Coverage and test quality" and "Review of every task" sections for each task. Also:
- Shipped files use no host path, no bind mount and no shell script; every `FROM` and `image:` is pinned by digest or is a locally built `localhost/bstudio-*:<version>`.
- Developer tools are `tools/{backup,restore,release_*}.py` with argv lists, never `shell=True`.
- Tests of the shipped stack run `compose.yaml` as project `bstudio-09ship` with `BSTUDIO_PORT=8089` and use plan 06's helpers with `BSTUDIO_BASE_URL=http://localhost:8089` and `BSTUDIO_COMPOSE_PROJECT=bstudio-09ship`; database-only tests use `tools/devstack.py --plan 09`. Image builds, captures, browser and timing runs go through `python3 tools/heavy.py --` (`--exclusive` for timings). `devstack.py` keeps project `bstudio-09`, so the two never share a volume.
- No tool deletes a user's volume, pushes, tags or publishes.

## Review Focus

1. Restore: any path where a failure leaves a half-replaced database or a missing file.
2. Every isolation and no-outbound proof: does its control really fail the assertion?
3. The database password: file modes, supplementary groups of workers, and anything that prints the environment.
4. `release_check.py`: can an empty, skipped, stale or emulated result count as pass?
5. A fresh clone on a slow 8 GB laptop: build memory, disk and first-start ordering.

## Decisions (all settled)

| # | Decision | Reason |
|---|---|---|
| R1 | `appdb` (app, postgres, preflight, ops) and `enginedb` (engine, postgres), both `internal: true`; `front` is an ordinary bridge for `app` only; app and engine share no network | D10 (names as in plan 06); a port published only on internal networks is not reachable, which `compose.spec.ts` confirms on the installed Docker since the docs do not state it |
| R2 | Tags `localhost/bstudio-{app,engine,ops}:${BSTUDIO_VERSION}`, default equal to `release/VERSION` | A name no public registry can supply; a new version is built by `up` |
| R3 | Images build the workers with plan 01's `tools/build.py` from a full clone, never from a worktree (there `.git` is a file pointing outside the context) | One build path; byte equality across builds is not required |
| R4 | The engine image build writes `references.json` and the app image copies it | Rows are keyed by the digests of the very binaries in the image |
| R5 | Limits: postgres 384m, app 512m, engine `${BSTUDIO_ENGINE_MEMORY:-2304m}`, ops and preflight 256m, init 64m. Running together: 384 + 512 + 2304 + 256 (ops) = 3456 MiB < T_VM_MEM 3584 (preflight runs before app and engine) | Fits a 4 GB Docker; default run budget is 1152 MiB (D26); a bigger laptop raises one variable |
| R6 | `preflight` is a one-shot service that `app` waits for | One place for start checks and the pre-upgrade backup |
| R7 | A backup is a directory `<utc>-<kind>/{manifest.json,db.dump,objects/}` | Copyable with `docker compose cp`, no archive parsing |
| R8 | A one-shot `init` service writes `/secrets/{password,db.env}` once (owner 999, group 1000, mode 0640); Postgres reads `POSTGRES_PASSWORD_FILE`, app and engine start with `deno run --env-file=/secrets/db.env` | Per-install password, no user step, no wrapper script, no change to plan 04's code |

## File Structure

```text
compose.yaml  README.md  LICENSE  .dockerignore
images/{app,engine,ops}.Dockerfile  images/{healthcheck.ts,healthcheck_test.ts,ci.steps.json,workers.json,ubuntu-snapshot.txt}
tools/{backup,restore,release_fetch_blood,release_references,release_start,release_preflight,
       release_verify,release_clone,release_sbom,release_clean_clone,release_docs,release_perf,release_gates,release_parity,
       release_gates_run,release_usability,release_check}.py      tools/tests/test_<each>.py
       (tests of backup, restore, release_start and release_verify: tests/release/unit/test_<each>.py)
tests/release/{compose.ts,ci.steps.json,playwright.config.ts,*.spec.ts,
       fixtures/dead-control.html,parity/*.json,hostile/make.py}
docs/user/{quickstart,windows,macos,linux,backup-upgrade,troubleshooting,models-and-units,
       limitations,export-replay,errors,privacy-retention,known-issues}.md
docs/release/{amd64-handoff,manual-checks,usability-protocol,release-notes}.md
release/{VERSION,tools.json,citations.json,people.md,licenses/{policy.yaml,reference-data.yaml},manual/,usability/,signoff/,evidence/09/}
specs/requirements/09.yaml
```

No `database/migrations/02xx` file is needed; the upgrade test creates its dummy migration in a scratch copy.

## Parallel groups

| Group | Tasks | Files owned | Waits for |
|---|---|---|---|
| A0 | 1, then 2 | `release/{VERSION,tools.json,citations.json}`; `compose.yaml`, `images/**`, `.dockerignore`; `tools/release_{fetch_blood,references,preflight,start,clone}.py`; `tests/release/{compose.ts,playwright.config.ts,ci.steps.json,compose.spec.ts,references.spec.ts}` | plan 06 |
| A1a | 4, then 3 | the same compose and image files; `tools/{backup,restore,release_verify,release_start}.py`; `tests/release/{backup,start}.spec.ts` | A0 |
| A1b | 7 | `tests/release/{attack,hostile}.spec.ts`, `hostile/` | A0 |
| A1c | 8 | `tools/release_sbom.py`, `release/licenses/` | A0 |
| A1d | 10 | `README.md`, `LICENSE`, `docs/user/*`, `tools/release_docs.py` | A0 |
| A1e | 11 | `tools/release_perf.py` | A0 |
| A2 | 5; 6; 9 | 5: `upgrade.spec.ts`; 6: `{isolation,outbound}.spec.ts`; 9: `tools/release_clean_clone.py` | A1a (10 for the command list of 9) |
| B1 | 12, 14, 15, 16, 17 (heavy runs serialise on the lock) | 12: `tools/release_parity.py`, `tests/release/parity/`; 14: `{a11y,perf,labels}.spec.ts`, `manual-checks.md`; 15: `crawl.spec.ts`, `fixtures/`; 16: `release/evidence/09/recovery/`; 17: `tools/release_usability.py`, `usability-protocol.md`, `usability.spec.ts` | plans 07, 08; part A |
| B2 | 13 | `images/engine.Dockerfile`, `tools/release_{gates,gates_run}.py`, `amd64-handoff.md` | 12 |
| B3 | 18, then 19 | `tools/release_check.py`, `specs/requirements/09.yaml`, `release/evidence/09/`, `release-notes.md` | all |

`playwright.config.ts` and `ci.steps.json` are created once in Task 2 and later spec tasks do not edit them: the steps file runs the whole directory and names no spec, and the config sets `grepInvert: /@dev-stack|@release/`, or `/@dev-stack/` when `BSTUDIO_RELEASE_SESSIONS=1`. Longest chain: 1, 2, 4, 3, 9, then 12, 13, 18, 19.

## Tasks

### Task 1: Version, preflight and toolchain download

**Files:** Create `release/VERSION`, `tools/release_fetch_blood.py`, `tools/release_preflight.py`; tests mirrored.
**Interfaces:** `python3 tools/release_fetch_blood.py --arch arm64|amd64 --dest DIR`: URL and SHA-256 from `versions.json` `blood.archives.{linux-arm64,linux-x86_64}` (D25); verifies before unpacking.
- [ ] Tests: `test_bad_checksum_unpacks_nothing` (local HTTP server, F7), `test_amd64_uses_x86_64_archive`; `test_preflight_decisions`, one parametrised row per preflight row (docker, Compose version, disk, load, both arches, engine tool flags, each plan merged, plan 10 evidence, licence line, people named, edition configs): each failing input gives FAIL and exit 1, the all-good input exit 0. The decision is a pure function over the collected facts.
- [ ] Run `uv run pytest tools/tests/test_release_fetch_blood.py tools/tests/test_release_preflight.py`; FAIL. Implement. PASS.
- [ ] Commit `build(release): add preflight and checked toolchain fetch`.

**Acceptance:** F7.

### Task 2: Images and compose.yaml

**Files:** Create `compose.yaml` (`init`, `postgres`, `app`, `engine`; Tasks 4 and 3 add `ops` and `preflight`), `images/{app,engine,ops}.Dockerfile`, `.dockerignore`, `images/{healthcheck.ts,healthcheck_test.ts,ci.steps.json,workers.json,ubuntu-snapshot.txt}`, `release/tools.json`, `tools/release_references.py`, `tools/release_clone.py`, `release/citations.json`, `tools/release_start.py` (`init-secret` only), `tests/release/coverage.compose.yaml`, `images/ci.steps.json`, `images/healthcheck_test.ts`, `tests/release/{compose.ts,playwright.config.ts,ci.steps.json,compose.spec.ts,references.spec.ts}`.

**Interfaces:**
- `engine.Dockerfile` stages: `build` (Ubuntu by digest, snapshot apt, clang, git, python3; `release_start.py --build-check` once Task 3 adds it; fetch Blood; `COPY . .` of the clone including `.git`; `BLOOD_CPU=generic python3 tools/build.py bmat bqchem`; `release_references.py`) and `runtime` (compose `target: runtime`; Deno by digest with `prlimit` and coreutils; `apps/scheduler`, `packages`, installed dependencies; `/opt/workers/{bmat,bqchem}`, `references.json`, an empty `/work` (root, 0711) that initialises the `work` volume). `.dockerignore` excludes only untracked paths (`.dev`, `node_modules`, `dist`, `.claude/worktrees`), so the build tree is not `-dirty`.
- `app.Dockerfile`: a first stage `check` from the pinned Python image runs `release_start.py --build-check` and the Node stage copies its marker, so it cannot be skipped; Node by digest builds `apps/web/dist` (`pnpm install --frozen-lockfile`, `APP_VERSION`, from the whole tree); runtime is Deno with `apps/api`, `packages`, `database/migrations`, `dist` and `COPY --from=workers /opt/workers/references.json` (`additional_contexts: {workers: "service:engine"}`).
- `ops.Dockerfile`: `postgres:18` by digest plus python3 and `psycopg` from `uv.lock`, `tools/`, `database/migrations`. It creates `/data` (1000:1000, 2770), `/backups` (1000:1000) and `/secrets` (999:1000, 0750), so new named volumes take that ownership.
- `release_references.py --bmat P --bqchem P --root DIR --out FILE`, two steps. **Check**: `bmat verify --suite lj-nist --fixtures fixtures/reference/materials` and `bqchem energy` on each `fixtures/analytic/quantum/*sto3g.json` against the PySCF fixture of identical atoms, charge and basis (T_PYSCF); any failing or unmatched case exits 1, so the image does not build. **Rows**: the same runs, written as one `ReferenceRow` array for both editions with `engineDigest` = `sha256:` of the binary run; materials rows from `verify --json --worker-digest` (`datasetVersion` = `reference_version`, `inputSha256` = `input_sha256`, `not_applicable` lines dropped), quantum rows with gate `Q-G07`; citations from `release/citations.json`, keyed by `reference_version` for materials and by `pyscf-<version>` for quantum. A missing citation, a null tolerance or zero rows of either edition exits 1. Nothing comes from plans 07 or 08. Plan 04 rejects duplicates, so `(gate, datasetVersion, inputSha256, engineDigest)` is unique per case: `datasetVersion` is `reference_version` for materials (rows differ by `input_sha256`, which covers the case `<lammps|nist>/<configuration>/<cutoff_mode>/rc<cutoff>`) and `pyscf-<version>/<name>` for quantum; a repeated key exits 1.
- `compose.yaml` (`name: bstudio`):

| Service | user | volumes | networks | waits for | healthcheck |
|---|---|---|---|---|---|
| `init` | 999:1000 | `secrets:/secrets` | none | | `restart: "no"` |
| `postgres` | 999:999, `group_add: [1000]` | `pgdata:/var/lib/postgresql`, `secrets:/secrets:ro` | appdb, enginedb | init completed | `pg_isready` |
| `preflight` | 1000:1000 | `artifacts:/data`, `backups:/backups`, secrets ro | appdb | postgres healthy | `restart: "no"` |
| `app` | 1000:1000 | `artifacts:/data`, `backups:/backups:ro`, secrets ro | appdb, front | preflight `service_completed_successfully` | `healthcheck.ts app` |
| `engine` | 0:1000 | `artifacts:/data`, `work:/work`, secrets ro | enginedb | app healthy | `healthcheck.ts engine` |
| `ops` (profile `ops`) | 1000:1000 | as preflight | appdb | postgres healthy | none |

All: `read_only: true`, tmpfs `/tmp` (postgres also `/var/run/postgresql`; engine `/tmp` mode 0700 root; engine `/work` is the disk-backed named volume `work`, mode 0711 root, so run inputs and outputs use no memory), `cap_drop: [ALL]`, `security_opt: [no-new-privileges:true]`, `mem_limit` = `memswap_limit` (R5), `pids_limit: 256`, `logging: json-file, max-size 10m, max-file 3`; long-running services `restart: unless-stopped`; engine `init: true`, `cap_add: [SETUID, SETGID, KILL, CHOWN, DAC_OVERRIDE]`; app `ports: ["127.0.0.1:${BSTUDIO_PORT:-8080}:8080"]`. Environment is plan 04's hand-off list, except that `DATABASE_URL` comes only from `/secrets/db.env` (R8).
- `release_start.py init-secret`: each file is ensured on its own. If `password` is absent, 32 random bytes as URL-safe text; if `db.env` is absent or does not match `password`, it is rebuilt from it (`DATABASE_URL=postgres://bstudio:<p>@postgres:5432/bstudio`). Temp name and rename, mode 0640; nothing prints the password.
- `healthcheck.ts app`: raw `Deno.connect` to `127.0.0.1:8080`, `GET /health/ready` with `Host: localhost:${BSTUDIO_PORT}` (published port, not the listen port); exit 0 only on 200. `healthcheck.ts engine`: `engines.json` parses and advisory lock `(42001, 1)` is held.
- `compose.ts`: `shipped(args, o?: {overrides?: string[]})` runs `docker compose -p bstudio-09ship -f compose.yaml [...]`; it throws unless the project starts `bstudio-09ship`. `playwright.config.ts` is `stackConfig({plan: 9, testDir: "."})` and sets the two `BSTUDIO_` variables before it, so plan 06's helpers start no stack; global setup is `shipped up`.
- `release_clone.py --dest DIR [--worktree PATH]`: `git clone --no-hardlinks` of the worktree's `HEAD`, then copies its modified and untracked files over (so an uncommitted tree builds as `-dirty`). `compose.ts` and `release_gates.py` always build from such a clone. The engine build fails with "a full git clone is required" when `.git` is not a directory.
- `release/tools.json`: digest pins of the developer images (syft, grype, gitleaks, tcpdump, `docker:dind`), looked up in the registry, never typed from memory.
- [ ] Tests: `test_release_start.py` (`second_init_keeps_password`, `file_modes`, `test_missing_db_env_is_rebuilt_from_password`, password in neither stdout nor stderr), `test_release_references.py` (Part 2), `test_release_clone.py` (`worktree_clone_has_git_directory`, `uncommitted_change_is_dirty`); `images/healthcheck_test.ts` (step in `images/ci.steps.json`, `stack: true`, devstack 09's Postgres) against real servers: ready 200 exits 0, 503 and refused connection exit non-zero; `engine` with invalid `engines.json` or the lock not held exits non-zero, with both exits 0; `compose.spec.ts`: images and compose pins match `versions.json`; version default matches `release/VERSION`; limits of the services that run together, ops included, sum below T_VM_MEM; `/work` is a volume, not tmpfs; every FR-903 key from `docker compose config --format json`; refuses a user project; up, `seedExamples`, every example `succeeded`; healthcheck `Host` uses port 8089; headers (CSP equals plan 05 Task 18 string, assets `immutable`, `index.html` `no-cache`); port taken; worker manifests declare no network capability; log caps. `references.spec.ts`: `capabilities.references` is not empty for both editions, every row is `pass` and its `engineDigest` equals that edition's `workerDigest`.
- [ ] Run `python3 tools/heavy.py -- pnpm exec playwright test -c tests/release/playwright.config.ts compose references`; FAIL. Implement. PASS.
- [ ] Commit `build(release): add source-built images and compose stack`.

**Acceptance:** FR-901, FR-903, FR-909, FR-912, H6; S15.

### Task 3: First start and clear failures

**Files:** Extend `tools/release_start.py` and its test; add `preflight` to `compose.yaml`, the `--build-check` step to the app and engine builds; extend `tests/release/start.spec.ts`. Runs after Task 4.
**Interfaces:** `release_start.py` (preflight entry): in order, `MemTotal` >= T_VM_MEM; free space of `/data` >= 2 GiB; database reachable; applied versions in `app.schema_migrations` not above the image's highest (`schema_newer`, printing the `ops restore` command); if the ledger exists and files are pending, run `backup(kind="pre_upgrade")` and verify it. Any failure: event, sentence, exit 1. `--build-check`: first, on amd64, plan 01's `cpu_supported` over the text of `/proc/cpuinfo`, which stops with "This computer's processor lacks AVX2, which the compiler needs"; then free disk >= T_BUILD_FREE and memory >= T_VM_MEM. It runs in both image builds before anything expensive. A missing ledger means a new install: no backup.
- [ ] Tests: `test_decide_table` (pure decision over cpuinfo, memory, disk, applied and shipped versions; a cpuinfo without `avx2` is refused with the sentence, one with it passes), `test_low_memory` (F4), `test_schema_newer_names_restore`, `test_new_install_makes_no_backup`, `test_postgres_not_ready_is_database_reason`, `test_failed_pre_upgrade_backup_migrates_nothing` (a held table lock and `PGOPTIONS=-c lock_timeout=1s` make the real `pg_dump` fail; `backup_failed` and `preflight_failed` fields asserted exactly).
- [ ] Run; FAIL. Implement. PASS. Commit `feat(release): add first-start checks and failure messages`.

Docker missing or stopped cannot be detected by our code: `troubleshooting.md` quotes what the shell prints in each case and what to install or start.

**Acceptance:** FR-905, F4.

### Task 4: Backup and restore

**Files:** Create `tools/backup.py`, `tools/restore.py`, `tools/release_verify.py`, tests; `tests/release/backup.spec.ts`; add `ops` to `compose.yaml` and `backups:/backups:ro` to `app`.

**Interfaces:**
- `docker compose run --rm ops backup|list|verify <name>|restore <name>|delete <name>`.
- `backup(db_url, data_dir, out_dir, kind, on_step=lambda name: None) -> Path`; `on_step` is called with `listed`, `dumped` and `copying`, the CLI passes nothing, and `tests/release/backup_paused.py` (mounted by a test override) passes one that waits for a file. It works as follows: take `pg_advisory_lock_shared(42001, 3)` for the whole run; open a repeatable-read transaction, export its snapshot, `pg_dump -Fc --snapshot`; in the same snapshot list `artifacts.sha256`, non-null `structure_revisions.original_sha256` and `exports.sha256` where `state = 'succeeded'`; copy `objects/<2 hex>/<sha256>` while hashing; write `manifest.json` `{format: 1, kind, created, app_version, schema_version, dump_sha256, files:[{sha256,bytes}], corrupt:[sha256]}` last, then rename the directory from `.partial`. Refuse first if free space < database size + file bytes + 1 GiB.
- `restore(name)`: (1) refuse if `pg_stat_activity` shows another session on the database; (2) verify dump and every file hash; (3) if schema `app` exists, `backup(kind="pre_restore")`; (4) add missing files (temp name, fsync, rename; never delete); (5) `pg_restore -f` to SQL, then `apply_sql(db_url, file)`, which is `psql --single-transaction -v ON_ERROR_STOP=1 -c "drop schema if exists app cascade" -f restore.sql`; (6) emit `restore_verified`. Names match `^[0-9TZ]+-(manual|pre_upgrade|pre_restore)$`.
- `release_verify.py snapshot --out F | compare A B` (a missing table or row, a changed file or an empty snapshot each exit 1): per table `count` and SHA-256 of rows in primary-key order, plus SHA-256 of every referenced file read with `hashlib`. It imports nothing from `backup.py`.
- [ ] Tests, shipped stack:

| Test | Input | Expected |
|---|---|---|
| `test_round_trip_equal` | journey, snapshot, backup, copy out, `down -v`, fresh `up`, stop app and engine, copy back, restore | `compare` equal; this is also restore with no `app` schema |
| `test_backup_during_commits` | runs finish while backup is paused at `listed` | rows of the restored dump reference exactly the manifest's files (fails without `--snapshot`) |
| `test_backup_during_sweep` | paused at `copying`, sweep triggered with unreferenced files present | its exclusive try-lock fails and the files remain |
| `test_pre_restore_returns_data` | delete a project, add another, restore, then restore the `pre_restore` backup | the added project is back |
| `test_full_backup_volume_aborts_restore` | `backups` overridden by a small tmpfs-backed volume, filled | exit 1, database unchanged (same override for F6) |
| `test_unflagged_mismatch_fails`, `test_missing_object_fails` | one object flipped, one deleted | non-zero, `backup_failed`, no listed backup |
| `test_flagged_corrupt_still_backs_up` | flagged artifact | succeeds, listed under `corrupt` |
| `test_restore_refuses` (table) | bad dump hash, missing file, unknown name, `.partial` directory, unknown manifest format, flipped byte (F5) | exit 1, no SQL run |
| `test_failed_sql_leaves_database` | `apply_sql` with a file whose last statement errors | old schema and rows remain |
| `test_restore_refused_while_app_up` | app running | refused, unchanged |
| `test_ops_list_verify_delete` | two backups, one flipped; `delete ../x` | `verify` names the file; only the named backup is removed; `../x` refused |
| `test_partial_directory_never_listed`, `test_copy_out_and_back`, `test_restore_2gib_under_t_restore` | kill `ops` mid-copy; the two documented `docker compose cp` commands (`create ops` first); 2 GiB | not listed; files identical; <= T_RESTORE |
| `test_compare_refuses` (table) | one value (F12), missing table, missing row, changed file byte, two empty snapshots | exit 1 each |

  `backup_done` and `restore_verified` are asserted field by field.
- [ ] Run; FAIL. Implement. PASS. Commit `feat(release): add backup, restore and independent verification`.

**Acceptance:** FR-907, F5, F12; A26, S23.

### Task 5: Upgrade and undo

**Files:** Create `tests/release/upgrade.spec.ts`.
- [ ] Test: build the current tree as version N and run a journey; in a scratch clone add `database/migrations/0299_dummy.sql` (adds a table) and set version N+1; `up -d` there: assert a `pre_upgrade` backup whose time precedes `migration_applied`, data still readable. Then start N: `preflight` exits `schema_newer`. Then `ops restore` with the N checkout, `up -d`, `release_verify.py compare` with the pre-upgrade snapshot: equal. F6: same with the backup volume filled: schema unchanged.
- [ ] Also: upgrade while a long run is live ends `interrupted`, never `succeeded`; retry succeeds.
- [ ] Run; expect FAIL only where Tasks 3 and 4 are wrong; fix there. PASS. Commit `test(release): rehearse upgrade and undo`.

**Acceptance:** H4, FR-906, F6; S16, M-S16, Q-S16.

### Task 6: Isolation and no outbound traffic

**Files:** Create `tests/release/{isolation,outbound}.spec.ts`.
**Interfaces:** probes run with `docker compose exec`. Controls use an override file or a throwaway container and must show the action succeeding.

| Probe | Protected result | Control |
|---|---|---|
| TCP to `1.1.1.1:443` and DNS lookup of `example.com` from engine and postgres | both fail | F1: engine on `front` connects |
| As uid 65532 in engine, TCP connect to `app:8080` and to each of app's addresses (`docker inspect`) and to each network's gateway | every attempt fails | F13: app also on `enginedb` connects |
| As uid 65532, connect to `postgres:5432` without and with a wrong password; read `/secrets/db.env` and `password` | authentication refused; permission denied | the scheduler's own uid reads the file and connects |
| Two fresh installs | different passwords | |
| `exec -u 0`: write a file at `/`, in every service | fails | F2, for every service: succeeds with `read_only: false` |
| `/proc/1/status` uid and `CapEff` | app 1000 and empty; engine exactly the five | without `cap_drop` the mask differs |
| A live worker's uid and environment | 65532 or 65533, empty | the scheduler's own environment is not empty |
| Allocate past `mem_limit` in engine | cgroup `oom_kill` rises | same allocation below the limit succeeds |
| Connect to the LAN address of the laptop on the port | refused; `inspect` shows `HostIp` 127.0.0.1 only | a container published on `0.0.0.0` answers the same probe |
| Docker socket in any mount | absent | |

`outbound.spec.ts`: a tcpdump sidecar with `--network container:<app|engine|postgres>` records from before `up` readiness through both journeys and an export; count packets and DNS queries whose destination is neither loopback nor one of the project's subnets (from `docker network inspect`). Expect 0, and each of the three sidecars MUST have captured more than 0 packets inside the subnets, so a capture that saw nothing fails. F3 expects more than 0 outbound.
- [ ] Write; run with F1 to F3 first and see each control trip the assertion; then run clean: PASS. A real leak is a defect: report it, do not filter it.
- [ ] **[HUMAN]** From a second machine on the same network open `http://<laptop-ip>:8080`: must fail; record in `release/manual/second-machine.json`.
- [ ] Commit `test(release): prove isolation and no outbound traffic`.

**Acceptance:** H2, FR-902, FR-904, F1 to F3; A05, A08, S11, S12.

### Task 7: Host, Origin and hostile inputs

**Files:** Create `tests/release/{attack,hostile}.spec.ts`, `hostile/make.py`.
- [ ] `attack.spec.ts`, raw cases over `node:net`: plan 04's `guard_test.ts` host and origin table with port 8089; the mutating operations read from `packages/contracts/openapi.yaml`, whose count MUST equal 18 (counted by hand from program C6) and each of which MUST answer other than 404 with a good `Origin`, then with `Origin: https://evil.example` and with `Host: evil.example` gives 403, `release_verify.py snapshot` unchanged, `request_refused` logged; a new operation without a request case fails the test; static, health and SSE paths refuse a foreign `Host`; no response has `Access-Control-*`.
- [ ] In the same spec: a page served from another origin submits a `text/plain` form, a multipart upload and a `fetch` to the app; assert three `request_refused` events and nothing changed.
- [ ] `hostile.spec.ts`, files generated at run time by `hostile/make.py`: 64 MiB + 1 byte; invalid UTF-8; 10 MB line; count line 1000000000; `nan` coordinates; zip bomb, gzip and tar uploaded as XYZ; filename `../../etc/passwd`; multipart with 1,000 parts; JSON of depth 33 and of 8 MiB + 1; 64 concurrent maximum uploads. Each: 400, 413 or 422 (the concurrent ones also 429 with `Retry-After`, at least one 422), nothing stored, no container restart, `ready` 200. A project named `../../x<script>` exports a ZIP whose entries stay inside the target when extracted, and the UI shows it as text.
- [ ] Run; FAIL only on defects (fixed per Scope). PASS. Commit `test(release): attack the shipped stack`.

**Acceptance:** H3; A08, M-S12, Q-S12.

### Task 8: SBOM, licenses, secrets, vulnerabilities

**Files:** Create `tools/release_sbom.py`, test, `release/tools.json`, `release/licenses/{policy.yaml,reference-data.yaml}`.
**Interfaces:** `release_sbom.py scan --arch A --out DIR` -> `sbom.json` (CycloneDX per image), `licenses.txt`, `secrets.json`, `vulns.json`; exit 1 per FR-908, decided by a pure `judge(reports, policy) -> list[Problem]`. The images to scan are arguments. Secret scan covers git history, working tree and each exported image filesystem. Allowed dependency licenses are listed in `policy.yaml` (MIT, Apache-2.0, BSD-2, BSD-3, ISC, MPL-2.0, PostgreSQL, Zlib, Unicode, OFL); base-image OS packages have a per-digest exception with reason, confirmed by Evint. `reference-data.yaml`: one row per directory under `fixtures/` and `packages/domain-core/data/`: `{path, source_url, license, redistributed, rights_note}`; an unlisted directory or empty license fails. Tool flags are read from each pinned tool's `--help`.
- [ ] Tests: `test_judge_table`: critical and high without exception fail, with a reasoned exception pass; GPL fails; empty licence, empty SBOM, unknown licence, unlisted fixture directory and exception without reason fail; the clean input passes. With the real scanners on tiny images and repos: a key generated at run time in the tree (F8), only in git history, and only in an image layer each fail.
- [ ] Run; FAIL. Implement. PASS. Scan both architectures; fix findings. Commit `build(release): add image content gate`.

**Acceptance:** FR-908, F8; A16.

### Task 9: Clean clone and reproducibility record

**Files:** Create `tools/release_clean_clone.py`, test.
**Interfaces:** `release_clean_clone.py --ref <commit> --arch A --out FILE [--twice]`: makes a git bundle of the ref; starts a pinned `docker:dind` (privileged, empty daemon, no cache) with `--memory 4g --memory-swap 4g --cpus 4`, which bounds the build and the stack inside it and copies the bundle in; inside, asserts `python3`, `node`, `deno`, `pnpm` and `blood` are absent, then runs exactly `git clone bundle bstudio`, `cd bstudio`, `docker compose up -d --wait`, and fetches `/health/ready` with `wget` and `Host: localhost:8080`. Records build time, image sizes, peak disk and each worker sha256. It then runs both editions' starters to `succeeded` inside the same limits, with no OOM kill: `seedExamples` runs in a pinned Node container (in `release/tools.json`) started inside dind with `--network host`, because the app listens only on dind's own loopback. The container is a test instrument, not a user step. `--twice` also rebuilds with `--no-cache` and records `reproducible: true|false` with both digests; it never fails on that.
- [ ] Tests: `test_extra_step_is_not_possible` (the command list is asserted literally), `test_different_digests_are_recorded_not_failed`, `test_clean_clone_reaches_ready`, `test_dind_is_limited_to_4g_4cpus`, `test_each_bad_observation_exits_1` (table over the pure `verdict`: `ready` not 200, OOM kill, a starter not `succeeded`, a forbidden tool present).
- [ ] Run; FAIL. Implement. PASS on arm64 and on amd64 (`DOCKER_DEFAULT_PLATFORM`, emulated), with `--twice`; save `release/evidence/09/clean-clone/`.
- [ ] Commit `test(release): prove clean clone start and record reproducibility`.

**Acceptance:** H1, FR-901, NFR-902.

### Task 10: User documentation

**Files:** Create `README.md` (the quickstart commands, requirements, stop and data warning, links), `LICENSE` per Evint's answer ("none, private": a file saying all rights reserved), the `docs/user/*.md` of "File Structure", `tools/release_docs.py`, test.
**Interfaces:** `release_docs.py` fails on: a listed file missing; an `ErrorCode`, worker error code, preflight reason or C1 limit absent from `errors.md`, `troubleshooting.md` or `limitations.md`; a `docker compose` command in the docs whose service or subcommand does not exist; a dead relative link; `TBD`, `TODO`, `lorem`. Content: the README and quickstart state the processor requirement (arm64, or x86-64 with AVX2: Intel from about 2013, AMD from about 2015, some later Pentium and Celeron models lack it); every method with formula, units and the citation actually used; results stay in Docker volumes on this laptop, how deletion and the 30-day restore work, and that backups keep deleted data until the user deletes them; no accuracy claim without a gate id. Platform notes: Windows (Docker Desktop with WSL 2, raising WSL memory, run the same commands in PowerShell or WSL); macOS (Docker Desktop memory and disk settings); Linux (Docker Engine plus Compose plugin, the `docker` group; rootless Docker is untested and says so).
- [ ] Tests: one broken temporary copy per rule. Run; FAIL. Write docs and checker. PASS.
- [ ] Commit `docs: add quickstart, platform notes and user reference`.

**Acceptance:** S14 (input), M-S14, Q-S14.

### Task 11: Performance harness

**Files:** Create `tools/release_perf.py`, test.
**Interfaces:** `release_perf.py {start|idle|compute|api|cancel} --out DIR` against the shipped stack, raw CSV plus summary with CPU, cores, RAM, Docker memory, load and arch; `evaluate(samples, limit, stat, min_n) -> Row`. `start`: 10 `up` with images present (T_START). `idle`: after 60 s quiet, summed RSS from `docker stats`. `compute`: M001 (256 atoms, 10,000 steps), H2 and H2O, 5-point scan, 64^3 field; at least 10 repeats after one warm-up, RSS from cgroup `memory.peak`; a sample begun with load above 2 is repeated and counted. `api`: seed 1,000 finished attempts by SQL, one run live, 200 requests per metadata route, p95 from server `duration_ms`. `cancel`: 20 real runs, ack and stop times.
- [ ] Tests: percentile is nearest rank, `sorted[ceil(p*n)-1]`, checked against a hand-computed list; `test_fails_over_threshold` (of 20 samples one slow one passes p95 and two fail; a `max` statistic fails on one), `test_too_few_samples_is_fail`, `test_min_laptop_doubles_wall_limits_only`.
- [ ] Run; FAIL. Implement. PASS. Commit `test(perf): add shipped-stack performance harness`.

**Acceptance:** NFR-901 (mechanism).

### Task 12: Cross-architecture parity tool

**Files:** Create `tools/release_parity.py`, test, `tests/release/parity/*.json`.
**Interfaces:** `release_parity.py record --bin-dir D --out DIR` runs the cases and writes outputs plus `{arch, blood_version, git, binary_sha256}`; `compare A B --out FILE` -> rows `{case,quantity,max_abs,max_rel,limit,ok}`; exit 1 if `arch` is equal (F9), `binary_sha256` is equal or `git` differs, so nothing is ever compared with itself. The limit of each row comes from a pure `limit_for(case, quantity)`. Cases: two-atom LJ at r = 0.95, 1.2, 2.4 in three cutoff modes; FCC 256 step-0 energy and virial; 100 NVE steps; 1,000 MC moves (acceptance count equal, energy T_PAR_SHORT); H2, He, H2O SCF total energy; H2 64^3 density (T_FIELD).
- [ ] Tests: `test_limit_table` (literal limit per case and quantity), `test_value_past_limit_fails` (one value shifted by 10 x the limit), `test_mc_acceptance_off_by_one_fails`, `test_missing_case_fails`, `test_same_arch_refused`, `test_same_digest_refused`, `test_git_differs_refused`.
- [ ] Run; FAIL. Implement. PASS. Commit `test(release): add cross-architecture parity`.

**Acceptance:** F9.

### Task 13: Scientific gates on the shipped binaries, arm64 and real amd64

**Files:** Add a `gates` stage to `images/engine.Dockerfile` (compose keeps `target: runtime`); create `tools/release_gates.py`, `tools/release_gates_run.py`, tests, `docs/release/amd64-handoff.md`.
**Interfaces:**
- Stage `gates`: `FROM build` (so the same binary bytes), which already holds the whole clone, plus `uv sync --locked` with `UV_PROJECT_ENVIRONMENT=/opt/venv` (a `.venv` in the tree would make it `-dirty`). What the gate scripts of plans 02 and 03 read, and the stage MUST hold: `fixtures/reference/materials/`, `fixtures/reference/quantum/` (with `e-q02-cases.json` and `e-q02.json`), `fixtures/analytic/`, `packages/contracts/constants.json`, `packages/domain-core/data/{basis-catalog.json,bse/}`, `tools/{heavy,mat_gates,qc_gates,qc_experiments}.py`, `tools/experiments/{mat,qc}/`.
- The stage sets `ENV BSTUDIO_HEAVY=1`: `mat_em01.py` to `mat_em04.py` call `bmat` through `tools/heavy.py`, and with this set it passes through without taking a lock or waiting on the container's load. `release_gates.py` already holds the machine lock on the host; on the amd64 laptop nothing else is meant to run.
- `release_gates_run.py` (the stage's entry point) saves `blood --json test`, runs `mat_em01.py` to `mat_em04.py` with `--bin /opt/workers/bmat` (the default `mat_em04.py --bin` run is the E-M04 gate), then `mat_gates.py` and `qc_gates.py` with `--bin /opt/workers/...` and `--test-report`, `release_parity.py record`, and timed M001, H2, H2O, scan and field runs; writes `/out`.
- No gate needs a LAMMPS or PySCF container or a network: the run uses `--network none`. E-Q02 reads the committed curve; a changed or missing reference is `fail`. `mat_em04.py --lammps-timing` is a developer-host step, saved as information, and is not a gate.
- `release_gates.py --arch A --out DIR` builds and runs the stage under `heavy.py` and fails on any row not `pass` (M-G12 `not_applicable` D16, Q-G11 to Q-G13 D15), a `-dirty` commit, a commit other than C, or a digest differing from the engine image's binary. Required: M-G01 to M-G11, E-M01 to E-M04, Q-G01 to Q-G10, Q-G14, E-Q01, E-Q02, E-Q04, E-Q05, Q-A17, Q-A19.
- [ ] Tests: `test_dirty_commit_refused`, `test_other_commit_refused`, `test_missing_gate_is_not_run`, `test_fail_row_exits_1`, `test_required_gate_not_applicable_fails`, `test_digest_must_match_image`, `test_emulated_cpuinfo_refuses` (literal cpuinfo texts, emulated and real), `test_stage_holds_every_gate_input` (each path above exists in the built stage and `git status` there is clean), `test_heavy_passes_through_in_stage`.
- [ ] Run; FAIL. Implement. PASS. Commit `test(release): rerun scientific gates on shipped binaries`. A gate tool that cannot take these paths is fixed in its owner's file (Scope).
- [ ] At C run `--arch arm64`; save `release/evidence/09/science/arm64/`.
- [ ] **[HUMAN]** On a real x86-64 laptop with only Docker and git, from a bundle of C: `docker compose up -d`; `docker build -f images/engine.Dockerfile --target gates -t bstudio-gates .`; `docker run --network none --name gates bstudio-gates`; `docker cp gates:/out ./amd64-results`. Send the folder back. `release_gates_run.py` refuses to report if `is_emulated(cpuinfo_text)`.
- [ ] Record whether the digests equal the emulated amd64 build (information only), compare arm64 against amd64, save `science/amd64/`, `science/parity.json`.

**Acceptance:** H5; A11, S15, NFR-2.

### Task 14: Performance, browsers and accessibility on the finished app

**Files:** Create `tests/release/{a11y,perf,labels}.spec.ts`, `docs/release/manual-checks.md`.
- [ ] `labels.spec.ts`, title `T-FR-2 only accepted values look accepted`: on the shipped stack a nonconverged `scf`, a cancelled `md` and an accepted run; every number on run, compare and study pages of the first two carries its validity label, comparison and export refuse or label them. See it fail once with the label removed in a scratch build.
- [ ] `perf.spec.ts`, 20 cold runs in Chrome on the M4: start to "New project" enabled (p95 <= 3 s); click to pending paint (<= 100 ms) and route to heading (<= 500 ms); server event `at` to screen (<= 1 s); 10,000-atom orbit for 10 s, median >= 30 fps, then 0 renders in 2 s idle; WebGL disabled shows the fallback. Bundle limit is plan 05's `check_bundle.py`, rerun. Write first with a sample test: a CSV of 20 runs with two slow ones fails p95, with one slow one passes.
- [ ] Run `release_perf.py` (all five) under `heavy.py --exclusive`.
- [ ] `a11y.spec.ts`: every route, both editions, in chromium, firefox, webkit at 360, 768, 1024, 1440 and 200% zoom, light and dark: axe with no serious or critical violation, keyboard journey create, import, run, read, export; CSP violation listener; reload, back, deep link and 30 s engine stop show stale then recover without a second run.
- [ ] Against the shipped stack (project `bstudio-09ship`, both `BSTUDIO_` variables): plan 06's `engines` and `web` suites; then every `e2e` step of `tests/e2e/materials/ci.steps.json` (`materials-*`, eight) and of `tests/e2e/quantum/ci.steps.json` (`quantum-*`, ten), each as `python3 tools/heavy.py -- pnpm exec playwright test -c tests/e2e/<edition>/<edition>.config.ts <that step's arguments>`. `@shipped` tests are included; `@dev-stack` ones leave themselves out and stay on the dev stacks. Then `python3 tools/ci.py all` at C (A21, A22).
- [ ] **[HUMAN]** `manual-checks.md` (plan 05's VoiceOver checklist for both editions, plus Safari median frame time) -> `release/manual/{voiceover,safari}.json` with `commit`, `tester`, `date`, `steps:[{id,result,note}]`.
- [ ] Commit `test(release): measure finished app performance and accessibility`.

**Acceptance:** H7; A01 to A04, A07, A15, A21, A22, A24, A25, S10, S13.

### Task 15: Dead-control crawl

**Files:** Create `tests/release/crawl.spec.ts`, `fixtures/dead-control.html`.
**Interfaces:** `crawl.spec.ts` visits every route of the router, both editions, with seeded running, finished, failed and deleted data. Controls are all visible elements with role `button`, `link`, `menuitem`, `tab`, `checkbox`, `radio`, `switch`, `combobox`, `slider`, `textbox`, `spinbutton`, plus `summary` and file inputs. Each is activated once on a freshly loaded page: click; for a combobox choose another option; `ArrowRight` on a slider; type a value in a text field. Destructive controls are not confirmed. A control **does nothing** when, within 2 s of activation, none of these happens: URL or scroll position changes; a request is sent that an idle 2 s window of the same page did not send; the accessibility tree or ARIA state changes other than focus (elements marked `data-live` ignored); a dialog, menu, popover or file chooser opens or closes; a download starts; the clipboard changes; a canvas's pixels change; a validation message appears; or the field's own value changes and is then read by a later action of the same form. Also dead: a disabled control without a non-empty accessible description giving the reason, and a link that ends on the not-found page. Exempt: the already selected tab, radio or current navigation link. The spec fails with the list.
- [ ] Instrument test first: on the fixture page it reports exactly the dead button, the dead link and the unexplained disabled button (F11).
- [ ] Run; FAIL. Implement; fix each dead control in its owning package (Scope). PASS. Commit `test(release): add dead-control crawl`.

**Acceptance:** FR-910, F11; A13, S19.

### Task 16: Crash and recovery on the shipped stack

**Files:** none new; output `release/evidence/09/recovery/`.
- [ ] `python3 tools/heavy.py -- pnpm exec playwright test -c tests/integration/faults/faults.config.ts` with `BSTUDIO_BASE_URL` and `BSTUDIO_COMPOSE_PROJECT=bstudio-09ship` and a printed `BSTUDIO_SEED`: plan 06's 100 kills of worker, scheduler, app and Postgres, its minimum hit counts and its planted fault (F2 of plan 06). Save the report.
- [ ] A false success is a product defect (Scope); a helper that assumes the dev stack is fixed in plan 06's file, on `main`.

**Acceptance:** H9; A06, M-S09, Q-S09.

### Task 17: Usability and scientific review

**Files:** Create `tools/release_usability.py`, test, `docs/release/usability-protocol.md`, `tests/release/usability.spec.ts`.
**Interfaces:** session file `release/usability/sessions/P1.json` to `P3.json`: `{"participant","date","commit","os","started":bool,"tasks":[{"id","edition","completed":bool,"minutes","help_given":bool}],"named_units":bool,"named_model":bool,"exported":bool,"blockers":[str]}`. `score --sessions DIR --commit C`: exactly 3 distinct participants; pass needs all 3 `started` without help and at least 2 who finish a starter without help, name units and model, and export. Protocol: consented; participant gets the repository and nothing else; the observer does not help, a request is recorded; stop at 45 minutes; no personal data beyond `P1..P3`. `usability.spec.ts`, title `T-M-S14 T-Q-S14 scored sessions pass`, tagged `@release` (left out of normal runs; `release_check.py check --require-signoff` runs it with `BSTUDIO_RELEASE_SESSIONS=1`): scores the real session files for C and fails when they are absent or do not pass. It is the only proof of S14; the scorer's unit tests prove the scorer and are listed under no requirement.
- [ ] Tests, each flipping one field of an otherwise passing set: 2 sessions, a duplicate participant, one not `started`, `help_given` on a needed finisher, only 1 finishing, `named_units`, `named_model`, `exported` false, mixed commits: each fails; the passing set passes. Run; FAIL. Implement. PASS. Commit `test(ux): add usability protocol and scoring`.
- [ ] **[HUMAN]** Three sessions. Fix each blocker with a test (Scope) and repeat the affected session.
- [ ] **[HUMAN]** Scientific reviewer (not the author) checks models, conventions, units, both science folders and one replay following `export-replay.md` (values within T_PAR_STATIC, A14) -> `release/signoff/science.json`.

**Acceptance:** H8; A09, A14, S14.

### Task 18: Evidence collection and trace

**Files:** Create `tools/release_check.py`, test, `specs/requirements/09.yaml`.
**Interfaces:** `release_check.py collect --candidate C | check [--require-signoff]` over `release/evidence/09/{science,browser,a11y,performance,isolation,security,recovery,migrations,clean-clone,usability,sbom*}`. Row: program C6 keys plus `run_id`, `artifacts`, `reason`. Every row carries C; digests must be those of the per-arch images; `dev` digests, `-dirty` commits, skipped tests in any report and P0 or P1 entries in `known-issues.md` fail. M-A17 to M-A20 and Q-A17 to Q-A20 come from each edition's own gate run at C against the shipped stack, both `BSTUDIO_` variables set: `python3 tools/heavy.py --timeout-s 7200 -- python3 tests/e2e/materials/gates.py --out release/evidence/09/browser/materials-gates.json`, and `QUANTUM_GATES=release/evidence/09/browser/quantum-gates.json python3 tools/heavy.py --timeout-s 7200 -- pnpm exec playwright test -c tests/e2e/quantum/quantum.config.ts --project=chromium`. Only the `M-A` and `Q-A` rows are taken (S14 rows from these files are ignored), their commit and digests are checked like any other row, and the rows of plans 07 and 08's runs are never copied. Also required: `python3 tools/ci.py coverage` (every plan) and `python3 tools/check_tests.py` for every plan, both run at C and exit 0 (FR-6, FR-7); and plan 10 part B's reports in `release/evidence/10/` (H8), accepted only if no file under `apps`, `packages`, `tools`, `reference`, `images`, `tests` or `database` outside plan 09's paths, tests included, changed between their commit and C, else plan 10's check is rerun. Required: A01 to A16 and A21, A22, A24 to A26; A23 `not_applicable` `LOCAL`; the science list of Task 13 on both arches; `uv run python tools/trace.py --release` exits 0.
`09.yaml`: `FR-1`, `FR-2`, `FR-4`, `NFR-1`, `NFR-2` and M/Q `S11` to `S16`, `S18`, `S23`, each naming test titles (never file names) from the Part 2 table; S18 is `test_marker_never_in_logs` (a marker project name, filename and coordinate appear 0 times in `docker compose logs` and in the diagnostics export after both journeys, in `hostile.spec.ts`). `M-S14` and `Q-S14` stay `planned` until the sessions pass.
- [ ] Tests, one broken fixture tree per case, each exit 1 naming it: `not_run`, `fail`, another commit (F10), `dev` digest, `-dirty`, per-arch digest mismatch, P0 or P1 known issue, required gate absent from a present file, empty file, row without `observed`, missing file, unallowed `not_applicable`, skipped test, emulated CPU in amd64 rows, trace failure, failed coverage or check_tests, stale plan 10 report; with `--require-signoff`: missing signature, `reject`, the same name twice, another candidate. The complete tree passes.
- [ ] Run; FAIL. Implement. PASS. `collect`, `check`: exit 0. Have a `verifier` agent check paths and counts and an `adversarial-reviewer` refute five sampled rows.
- [ ] Commit `chore(release): collect and check release evidence`.

**Acceptance:** H10, FR-911, F10; A12, A13, S18.

### Task 19: Sign-off and tagged source release

**Files:** Create `docs/release/release-notes.md`; evidence summary `release/evidence/09/signoff-packet.md`.
- [ ] `python3 tools/heavy.py -- python3 tools/mutate.py --critical <the critical files> --out release/evidence/09/mutate.json` exits 0: every surviving change is killed by a new test or recorded as equivalent with its reason.
- [ ] `python3 tools/ci.py coverage --plan 09` (exit 0) and `python3 tools/check_tests.py --plan 09` (exit 0); then one reviewer reads the whole branch before Evint is asked to merge. A change here makes a new C.
- [ ] Write the packet (C, digests per arch, gate table, reproducibility record, open P2/P3, limits, untested platforms) and the notes.
- [ ] **[HUMAN]** Evint signs `release/signoff/evint.json` `{"name","date","candidate","decision":"approve|reject","notes"}`. `check --require-signoff` needs `science` and `evint` approvals for C with different names: exit 0.
- [ ] `release_clean_clone.py --ref C` once more: ready.
- [ ] Ask Evint; only after a yes create the annotated tag `v<version>` on C (after the approved merge) and commit the evidence on top. Push of branch or tag only on a separate yes.

**Acceptance:** A16; program Task 5.

# Part 2: test specification

Tools: `tools/tests/test_<tool>.py`, no Docker unless named; `backup`, `restore`, `release_start` and `release_verify` in `tests/release/unit/`, run inside the test image. Shipped stack: `tests/release/*.spec.ts` with plan 06's `helpers/*` and `py/bsim_read.py`, run by `ci.steps.json` (stage `e2e`, `heavy: true`) and by the tasks above. Test names and assertions are in the tasks; files not fully listed there:

| File | Tests | Key assertions |
|---|---|---|
| `test_release_references.py` | `failing_case_stops_the_build` (one case per edition), `no_matching_fixture_exits_1`, `missing_citation_exits_1`, `null_tolerance_exits_1`, `zero_rows_exits_1`, `duplicate_key_exits_1`, `both_editions_have_rows` | each altered fixture copy exits 1; row keys as in `api.ts` `ReferenceRow`; real host binaries |
| `test_backup.py` | `manifest_written_last`, `name_pattern_rejects_traversal`, `low_space_refused` | no directory without `.partial` lacks `manifest.json`; `../x` refused |
| `test_restore.py` | `verifies_before_connecting_for_write`, `never_deletes_objects`, refusals table | bad hash: no SQL run |
| `test_release_verify.py` | `one_changed_value_differs`, `imports_nothing_from_backup` | parsed import list |
| `test_release_clean_clone.py` | `commands_are_exactly_the_documented_ones` | the list equals the quickstart code block |

Requirement to test map (`09.yaml`); every entry is a test title, and the `T-` titles and `test_round_trip_equal` are the Playwright titles of the specs of Tasks 4 to 7 and 14 (`T-S11` in `isolation.spec.ts` and `outbound.spec.ts`, `T-S12` in `attack.spec.ts` and `hostile.spec.ts`, `T-S13` in `perf.spec.ts`, `T-S16` in `upgrade.spec.ts`, `test_round_trip_equal` in `backup.spec.ts`):

| ID | Tests |
|---|---|
| FR-4, M/Q-S15 | `test_clean_clone_reaches_ready`, `test_extra_step_is_not_possible` |
| FR-1 | `release_rejects_uncovered` (plan 01's trace test) |
| FR-2 | `T-FR-2 only accepted values look accepted` |
| M/Q-S11, S12 | `T-S11 worker cannot reach app`, `T-S11 no outbound packet`, `T-S12 foreign origin changes nothing`, `T-S12 hostile upload stores nothing` |
| M/Q-S13, NFR-1 | `test_fails_over_threshold`, `T-S13 finished app within budgets` |
| M/Q-S14 | `T-M-S14 T-Q-S14 scored sessions pass` |
| M/Q-S16, S23 | `T-S16 upgrade then undo`, `test_round_trip_equal` |
| M/Q-S18 | `test_marker_never_in_logs` |
| NFR-2 | `test_failing_case_stops_the_build`, `test_digest_must_match_image`, `test_same_arch_refused` |

Plan-local: FR-901, 903, 909 `compose.spec.ts`, `references.spec.ts`; 902, 904, 912 `isolation.spec.ts`, `outbound.spec.ts`; 905 to 907 `start.spec.ts`, `upgrade.spec.ts`, `backup.spec.ts`; 908 `test_release_sbom.py`; 910 `crawl.spec.ts`; 911 `test_release_check.py`; NFR-901 `test_release_perf.py`; NFR-902 `test_different_digests_are_recorded_not_failed`.
