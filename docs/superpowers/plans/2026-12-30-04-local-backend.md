# Local Backend Implementation Plan
Part 1 is the plan (guard, revisions, queue, supervisor, artifacts, API). Part 2 is the test specification.

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development or superpowers:executing-plans, with `- [ ]` steps. Read `2026-12-30-00-program.md` first; it wins on any disagreement.

**Goal:** The API and scheduler behind the local app: projects, revisions, queue, supervised Blood workers, verified artifacts, events, studies, exports.

**Architecture:** `apps/api` (container `app`) and `apps/scheduler` (container `engine`) share PostgreSQL and one data volume. Every state change that can race is a compare-and-set on the state, inside one statement or one short transaction. Domain rules are pure functions in `domain-core`; the apps are the effect shell.

**Tech Stack:** Deno 2.9.0, Hono 5.0.6, postgres.js 4.4.0, PostgreSQL 18.x, ECharts 6.1.0 (server SVG), AJV 8.21.0, `fflate` (pinned by plan 01). util-linux `prlimit` in the engine image.

**Spec:** MAT B03-B07, B09, B10, B12 (DM1, DM4), B15; QC B12 (DQ1, DQ4); as narrowed by the program's local scope.

**Status:** 📋 PLANNED

## What the operator does
1. Clears the preflight gate (5 minutes).
2. `python3 tools/devstack.py --plan 04 up` (Postgres ready in 1 minute; tests of the runner itself use `--name NAME --pg-port P`), then `python3 tools/heavy.py -- python3 tests/backend/run.py build`.
3. `python3 tests/backend/run.py test` (target 10 minutes); reads `release/evidence/04/gates.json`.

A user never runs an operator command for this part: migrations, default rows, reference loading, purge, expiry and file sweep all happen inside the two processes.

## Logging and debugging
Format, redaction and base events are the program's. `server-kit` `log(e: LogEvent)` takes a closed union, so free text cannot be logged; it drops events below `LOG_LEVEL` (default `info`). Added events:

| Event | Level | Emitter | Extra fields |
|---|---|---|---|
| `engine_registered` | info | engine | edition, engine_version, digest prefix |
| `study_submitted` | info | app | kind, point count |
| `export_state` | info | engine | state, code, bytes, duration_ms |
| `project_purged` | info | engine | project_id |
| `sweep_removed` | info | engine | file count, bytes |
| `worker_protocol_error` | warn | engine | code, fingerprint, line number |
| `stale_commit_rejected` | warn | engine | attempt_id |
| `scheduler_lock_lost` | error | engine | code |

`attempt_terminal.code` is a C2 worker code or one of `scheduler_restart`, `wall_timeout`, `oom_killed`, `disk_exceeded`, `protocol_violation`, `worker_trap`, `worker_killed`, `artifact_mismatch`, `start_failed`, `commit_failed`. Debug level logs step names (`claim`, `stage`, `spawn`, `verify`, `place`, `commit`). Stuck queue: the health page shows `engine: false` when no scheduler holds the lock. Every program event this plan emits and every row above has one test (`captureLogs`, `assertEvent`).

## Scope
In: `apps/api` (also serves the built web app), `apps/scheduler`, `packages/server-kit`, `packages/domain-core/src/{structure,recipe,study,export}` and `src/attempt.ts`, `database/migrations/01xx`, `tests/backend`, `specs/requirements/04.yaml`, `release/evidence/04/`.
Out: contracts and API types (01); engines (02, 03); web (05); real engines and capabilities read from them (06); compose, images, backup, restore (09). Everything here runs against `blood-probe` only.

## Stack and versions
Program table. Tests of the engine side need Linux (`prlimit`, uid switching), so all Deno backend tests run in the image `tests/backend/engine.Dockerfile` (Deno base image by digest from `architecture/versions.json`) on the devstack network.

## Gaps this plan closes
- No SQL exists for claim, restart, terminal commit or purge.
- A range read cannot check a whole-file digest; per-block digests close this.
- The API container has no worker binaries, yet must report their capabilities; the scheduler publishes `engines.json`.
- An orphan sweep and a commit can race on a content-addressed file; one advisory lock closes this.

## Alternatives considered
| Alternative | Why not |
|---|---|
| Lease and heartbeat per attempt | One scheduler; the advisory lock plus the restart rule give the same safety |
| Container per run | Needs the Docker socket (D10) |
| Purge and export expiry delete files themselves | One sweep that removes unreferenced files is the only deleter of stored objects |
| Checking the queue bound with a bare `count(*)` | Two submitters both see 63; a transaction lock serialises them |
| Event pruning | One user; a long run is a few thousand small rows |
| Automatic retry | Hides faults; retry is one click |

## Risks
| Risk | Handling | Pinned by |
|---|---|---|
| Crash between files and database | rows exist only if the terminal transaction commits | `crash_test.ts` |
| Sweep deletes a file a commit is about to reference | writers hold the store lock shared, sweep takes it exclusive | `sweep_test.ts` |
| Cancel and success cross | CAS on state plus a table check constraint | `jobs_test.ts` 200 races |
| Scheduler loses its lock connection | claim runs on that connection; process exits 1 | `race_test.ts` database restart |
| Blood reserves more address space than `--as` allows | headroom `T_AS_HEADROOM`; plan 06 confirms with real engines | `supervisor_test.ts` |
| Worker leaves a child, or reads the other slot | per-slot uid and gid, kill by uid, `--nproc`, private scratch directories | `supervisor_test.ts` |
| One bad run takes the scheduler down | every other error ends that attempt only | `commit_test.ts` |
| Another website drives the app | guard before every route | `guard_test.ts` |
| Terminal state or revision changed by a bug | triggers and constraints | `schema_test.ts` inventory |

## Coverage and hard-to-reach code
Program "Coverage and test quality" applies to `apps/api`, `apps/scheduler`, `packages/server-kit`, `domain-core/src/{structure,recipe,study,export}`, `src/attempt.ts` and `tests/backend/run.py`; `main.ts` files count. `domain-core` is measured by Vitest; everything in Deno by `run.py test --coverage DIR`, which runs `deno test --coverage`, converts to `DIR/lcov.info` with repository-relative `SF:` paths and mounts `DIR` writable (`BSTUDIO_COVERAGE_DIR` in the container), where the constraint inventory of `schema_test.ts` also writes `constraints.json` as `[{"name","table","violated_by":[test]}]`; `run.py` by `coverage.py` through `tests/backend/test_run.py` (listed in `tests/backend/ci.steps.json`). Spawned API and scheduler processes inherit `DENO_COVERAGE_DIR`. Tried on Deno 2.9.0: such a child writes coverage when it returns, throws, calls `Deno.exit` or handles `SIGTERM`, and writes none when killed by `SIGKILL` or an unhandled `SIGTERM`. So both `main.ts` handle `SIGTERM` (API: shut the server down; scheduler: `Deno.exit(0)`), tests stop processes with `SIGTERM`, and nothing is covered only by a `SIGKILL` test. With `--coverage`, `run.py` leaves out `api_load_test.ts` (time limits). `tests/backend/helpers` and `crash-main.ts` are test code.

| Hard to reach | How the test gets there |
|---|---|
| waits of 500 ms to 1 h (SSE poll and heartbeat, supervisor poll, capabilities timeout, maintenance) | intervals are fields of `Deps` with the production values as defaults; `maintenance.ts` `runOnce(deps)` is called directly |
| kernel files (`memory.events`, `memory.max`, `VmHWM`), `df`, protocol limits | pure `parseOomKills`, `parseMemoryMax`, `parseVmHwm`, `parseDf`, `checkLine`, `throttle`, `freeMib`; `deps.oomEventsPath` points at a file the test edits |
| crash points, a file changed between verification and placing | the injected `Checkpoint`: `crash-main.ts` exits, `commit_test.ts` edits an output file at C04 |
| `abandon` itself failing | the test adds a trigger that raises on `error_code = 'commit_failed'`; the process exits 1 |
| disk refusal | recipe rows with a huge `outputBytes`; data directory on `/small` |
| a thrown unknown error (503) | `createApp` mounts a route that throws |

Mutation critical files: `attempt.ts`; `structure/import.ts`; `recipe/{validate,estimate}.ts`; `study/{plan,compare,aggregate}.ts`; `export/plan.ts`; `server-kit/src/{store,events,attempts}.ts`; `guard.ts`, `static.ts`, `routes/jobs.ts`; scheduler `lock,claim,limits,run-worker,supervisor,verify,commit,purge,sweep`. `specs/coverage/04.yaml` has no rows.

## Requirements
RFC 2119.

- FR-401 Every request with a disallowed `Host`, and every mutation with a missing or different `Origin`, MUST get 403 before any handler runs; no response carries a CORS header.
- FR-402 Structure and recipe revisions and terminal attempts MUST be immutable; uploaded originals MUST be kept byte for byte.
- FR-403 Submit with the same idempotency key and body MUST return the same job; a different body MUST return 409.
- FR-404 At most 64 attempts MUST be queued; a queue insert MUST be refused below 2 GiB free disk; claim order MUST be FIFO; at most `BSTUDIO_SLOTS` (1, at most 2) attempts MUST be live.
- FR-405 A second scheduler MUST exit 3 and change nothing.
- FR-406 A cancel answered 202 MUST never end `succeeded`.
- FR-407 Artifacts MUST become visible only in the transaction that sets the terminal state, after the host has recomputed every digest.
- FR-408 One artifact data response MUST NOT exceed 8 MiB, and every byte sent MUST have passed its block digest.
- FR-409 A study MUST create all of its jobs or none.
- FR-410 A deleted project MUST be hidden at once, restorable until `purge_at` (30 days), then purged with its rows, every export and comparison that includes one of its attempts, and its unshared files.
- FR-411 Drafts, projects and preferences MUST use row versions; a stale write MUST return 409 and change nothing.
- FR-412 Export charts MUST be drawn from values decoded from the artifact, never averaged or interpolated; above 5,000 rows a stated subset is drawn and the chart says how many of how many.
- FR-413 Only a `cancelled` attempt with a `checkpoint.bin` MUST be resumable.
- NFR-401 Cancel MUST be acknowledged within 1 s and the worker stopped within 5 s (T_CANCEL).
- NFR-402 Metadata routes MUST have server p95 <= 300 ms with one run active and 1,000 stored attempts (T_API).
- NFR-403 Stored metrics events MUST NOT exceed 5 per second per attempt.

`specs/requirements/04.yaml` maps M- and Q- S01, S02, S04, S09, S11, S12, S21, S22 to the tests named in Part 2.

## Acceptance: hypotheses and proofs
| ID | Hypothesis | Experiment and observable | Falsified if |
|---|---|---|---|
| H1 | Cancel is fast and safe | 20 held probe runs cancelled; time to 202 and to process exit | ack > 1 s, stop > 5 s, or state not `cancelled` |
| H2 | Limits hold | real processes exceed `--as`, `--fsize`, CPU, wall limit, output total | any run ends `succeeded`, or a process survives |
| H3 | No crash gives false success | 100 seeded injections at C01-C07 | a `succeeded` attempt whose files are missing or mis-hash, or an attempt live after restart |
| H4 | Only the local page can drive the API | the guard table plus every registered mutation route with a foreign `Origin` | one request is not 403, or a row changes |
| H5 | Events replay without loss | reconnect with `Last-Event-ID` mid-run | a missing or duplicated `seq` |
| H6 | Stored files stay correct and referenced | flipped byte; sweep looping during 200 commits | bad bytes served, or a referenced file missing |
| H7 | The queue is exact | concurrent submit, retry, study, cancel | a duplicate job, a 65th queued row, a partial study |

Thresholds: T_CANCEL, T_API (program); T_CHUNK 8 MiB; T_BLOCK 4 MiB; T_AS_HEADROOM 512 MiB (frozen; plan 06 may change it only by ADR).

| Given | When | Then | Req | Test |
|---|---|---|---|---|
| same key, same body | submit twice | one job | FR-403 | `jobs_test.ts` |
| 63 queued | two concurrent submits | one 202, one 429 `queue_full` | FR-404 | `jobs_test.ts` |
| run in `finalizing` | cancel | 409, run succeeds | FR-406 | `jobs_test.ts` |
| deleted project | retry its attempt | 404 | FR-410 | `purge_test.ts` |
| two projects share a file | one is purged | file stays | FR-410 | `purge_test.ts` |
| stale `If-Match` | PATCH project | 409 | FR-411 | `projects_test.ts` |
| 8 MiB + 1 row | GET data | 413 | FR-408 | `artifacts_test.ts` |
| interrupted attempt | resume | 422 `unsupported` | FR-413 | `jobs_test.ts` |

### Fault-injection matrix
| ID | One change | Expected |
|---|---|---|
| F1 | Flip one byte of a stored artifact | 500 `integrity`, `artifact_integrity_failed`, no bytes; health reports 1 integrity error |
| F2 | Probe asked to finish `nonconverged` (program F6) | `nonconverged`, validity `partial`; comparison refuses it |
| F3 | SIGKILL the worker during `running` (program F4) | `interrupted` `worker_killed`; retry is attempt 2 |
| F4 | Start a second scheduler (program F5) | exit 3; no row changes |
| F5 | `POST` with `Origin: https://evil.example`, or `Host: evil.example` (program F7) | 403, `request_refused`, nothing stored |
| F6 | SIGKILL the scheduler container during `running` | on restart `interrupted` `scheduler_restart` |
| F7 | Replace an output file with a symlink before verification | `failed` `artifact_mismatch`, nothing stored |
| F8 | `wallLimitS: 1` on a held run | `interrupted` `wall_timeout` |
| F9 | XYZ count line says one atom more | 422 with line number, no revision |
| F10 | Change one value passed to the chart renderer | chart data test fails |

## Execution contract: one shot, nothing left open
Program contract applies. Done means H1-H7 and F1-F10 hold with evidence in `release/evidence/04/`. If `blood-probe` or `api.ts` lacks an item in the preflight table, stop and report it (program rule 4). By design, not open: PNG is a browser download (D17); no automatic retry; on `SIGTERM` the scheduler exits at once and the restart rule marks live attempts.

## Preflight gate
Print one line per row; stop on any failure.

| Needed | Check |
|---|---|
| Plan 01 merged | `python3 tools/ci.py all` passes on a clean tree |
| Docker, 10 GB free, load below 10 | `docker info` within 20 s; `df -g .`; `uptime` |
| Deno image has `prlimit` | `docker run --rm <pinned image> prlimit --version` |
| `blood-probe` for the Docker architecture | `python3 tools/build.py --target linux-<arch>`; it answers `capabilities` with features `md,mc,relax,analyze,resume,scf,field` |
| Probe run can end each way | `probe-config` accepts `hold_ms` and `finish: succeeded|nonconverged|failed`; a cancel file gives `cancelled` |
| Contracts | `api.ts` exports the request and response types of every C6 route (and `Issue`, `ErrorCode`), with response fixtures in `fixtures/api/`; `constants.json`, `fixtures/estimate/materials.json`, `data/basis-catalog.json` exist |
| Package exports | `@bstudio/domain-core` resolves `./structure`, `./recipe`, `./study`, `./export`, `./attempt` |
| Devstack | `tools/devstack.py --plan 04 up` writes `DATABASE_URL`; compose project `bstudio-04`, service `postgres` |

## Global Constraints
Program constraints apply, including plan 00 "Review of every task" for each task. Also: parameterized postgres.js templates only (`sql.unsafe` only in the migration runner); `domain-core` reads no clock, random source, environment or file; database time is `clock_timestamp()`; `int8` is parsed to a safe integer in `server-kit` (postgres.js returns strings by default); `app` never starts a worker; any pytest that uses Docker or a Blood binary is marked `@pytest.mark.heavy`; tests use their own projects and never truncate shared tables except in `world.reset()` of a dedicated test database.

## Review Focus
1. The SQL of claim, start, cancel, terminal commit and restart: every pair that can cross.
2. Store lock: every writer and the sweep.
3. Guard order: nothing, static files and health included, runs before it.
4. Worker output as hostile input: symlinks, names, sizes, lying manifests, line floods.
5. Purge against retry, restore, export and duplicate.

## Decisions (all settled)
| # | Decision | Reason |
|---|---|---|
| P1 | Advisory lock keys `(42001, n)`: 1 scheduler (session), 2 queue inserts, 3 file store, 4 migrations (all transaction) | Two-integer form is visible in `pg_locks` |
| P2 | Claim and restart recovery run on the connection that holds lock 1 | A scheduler that lost the lock cannot claim |
| P3 | Job state is its latest attempt's state | One source of truth |
| P4 | Canonical structure and config bytes are `bytea` columns; originals, artifacts and export ZIPs are files | Only large or user-supplied bytes need files |
| P5 | Recipe inputs must be attempts of the same project | Purge cannot break another project |
| P6 | Duplicate copies structures and recipes without inputs; no runs, drafts | Input recipes would point into the source project |
| P7 | Capabilities actions are the worker's `features` filtered by edition; `resume` is a feature | The reply has no actions field |
| P8 | Worker uid and gid are both `65532 + slot`; the scheduler runs as root with only `SETUID, SETGID, KILL, CHOWN, DAC_OVERRIDE` | Two slots cannot read or signal each other |
| P9 | A worker killed by a signal we did not send is `interrupted`; a rise in cgroup `oom_kill` makes it `failed(oom_killed)` | Program F4 |
| P10 | SSE sends `resync` only when the cursor is ahead of the attempt (a restored backup) | No pruning |
| P11 | Mutations without `Origin` are refused; command-line clients send it | Browsers always send it on non-GET requests |

**Hand-offs to plan 09 (compose and images).** `engine`: root with the P8 capabilities, group 1000, `read_only`, a disk-backed named volume `work` at `/work` (not tmpfs: worker output must not use memory; no other container mounts it; the image's `/work` is root, 0711) and tmpfs `/tmp` (mode 0700, root), `init: true`, a memory limit. Two internal networks (D10): `app` with `postgres`, `engine` with `postgres`; plan 09 tests that a process run as uid 65532 in `engine` cannot connect to `app:8080`. Postgres requires a password, because workers can reach its port. `app`: uid and gid 1000. Both mount the `artifacts` volume at `/data`. The `app` healthcheck sends `Host: localhost:${BSTUDIO_PORT}`. Environment: `DATABASE_URL`, `BSTUDIO_PORT` (published port, default 8080), `BSTUDIO_LISTEN` (default `0.0.0.0:8080`), `BSTUDIO_DATA_DIR` (`/data`), `BSTUDIO_WORK_DIR` (`/work`), `BSTUDIO_WORKERS_FILE`, `BSTUDIO_SLOTS`, `BSTUDIO_WEB_DIR`, `BSTUDIO_REFERENCES_FILE`, `APP_VERSION`, `LOG_LEVEL`. The engine image contains util-linux and coreutils.

## File Structure
Mirror rule: each `x.ts` has `x.test.ts` in `domain-core` (Vitest) and `x_test.ts` in the apps and `server-kit` (Deno); `index.ts` and `main.ts` are exempt.
```text
database/migrations/0100_schema.sql
packages/domain-core/src/attempt.ts
packages/domain-core/src/structure/{import,lattice,validate,index}.ts
packages/domain-core/src/recipe/{validate,estimate,compose,required,index}.ts
packages/domain-core/src/study/{plan,compare,aggregate,index}.ts
packages/domain-core/src/export/{plan,charts,index}.ts
packages/server-kit/src/{config,log,db,migrate,errors,store,bsar-header,events,attempts,index}.ts   (manifests are plan 01's, frozen)
apps/api/src/{main,app,guard,static,capabilities}.ts
apps/api/src/routes/{health,preferences,diagnostics,projects,drafts,structures,recipes,jobs,events,artifacts,studies,exports}.ts
apps/scheduler/src/{main,lock,claim,engines,run-worker,limits,supervisor,verify,commit,purge,sweep,charts,exporter,maintenance,crash}.ts
tests/backend/{run.py,test_run.py,ci.steps.json,engine.Dockerfile,helpers/*.ts,*_test.ts}
```
`server-kit` holds what both apps need; apps never import each other. SQL used by one app lives in that app's file of the same feature.

## Parallel groups
| Group | Tasks (one agent each) | Files owned | Waits for |
|---|---|---|---|
| G1 | 1, 2, 3, 5, 6 | `attempt.ts`; `structure/`; `recipe/`; `export/`; server-kit `config,log,db,migrate,errors`, `0100_schema.sql`, `tests/backend/{run.py,engine.Dockerfile,helpers}` | plan 01 |
| G2 | 4, 7 | `study/`; server-kit `store,bsar-header,events,attempts` | 4: Task 3; 7: Task 6 |
| G3 | 8, 10 | api `main,app,guard,static`, `routes/{health,preferences,diagnostics}`; scheduler `run-worker,limits,supervisor` | 1, 3, 7 |
| G4 | 9, 11, 13, 14, 15 | 9: scheduler `lock,claim,engines`; 11: `routes/{projects,drafts,structures}`; 13: `routes/{jobs,events}`; 14: scheduler `verify,commit,purge,sweep`; 15: `routes/artifacts` | G3; 9 needs 10; 11 needs 2 |
| G5 | 12, 16, 17 | 12: `capabilities.ts`, `routes/recipes`; 16: `routes/studies`; 17: `routes/exports`, scheduler `charts,exporter` | 12: 3, 9; 16: 4, 13; 17: 5, 14 |
| G6 | 18 | both `main.ts`, scheduler `maintenance.ts`, `crash.ts`, `tests/backend/*_test.ts`, evidence | all |

Route modules export `mount(app: Hono, deps: Deps): void`. A module's tests call `createApp(deps, [mount])`, so no G4 or G5 task edits a shared file (`Claim` is declared in `supervisor.ts`); Task 18 lists the mounts in `main.ts`. Longest chain: 6 -> 7 -> 10 -> 14 -> 17 -> 18.

## Tasks
`T <file>` means `python3 tests/backend/run.py test <file>` (Deno test in the engine image); domain tests use `pnpm --filter @bstudio/domain-core test`. Each task: write the named tests, run and expect FAIL, implement, run and expect PASS, commit with the message given.

### Task 1: Attempt reducer
**Files:** `domain-core/src/attempt.ts`, `attempt.test.ts`.
**Interfaces:** `type AttemptInput = "claim"|"started"|"cancel"|"worker_succeeded"|"worker_nonconverged"|"worker_failed"|"worker_cancelled"|"worker_interrupted"|"committed"|"commit_failed"|"restart"`; `reduceAttempt(state, input): Result<AttemptState, DomainError>`; `isTerminal(state): boolean`; `lowerValidity(a, b): Validity` over `accepted > partial > invalid`.
- [ ] Table tests over every state and input. Legal: queued+claim=starting; queued+cancel=cancelled; starting+started=running; starting+cancel=starting; starting+worker_failed=failed; starting+restart=interrupted; running+cancel=cancelling; running+worker_succeeded=finalizing; running+worker_nonconverged=nonconverged; running+worker_failed=failed; running+worker_interrupted=interrupted; running+restart=interrupted; cancelling+cancel=cancelling; cancelling+(any `worker_*` or `restart`)=cancelled; finalizing+committed=succeeded; finalizing+commit_failed=failed; finalizing+restart=interrupted. All other pairs are `conflict`. `isTerminal` for all ten states; `lowerValidity` for all nine pairs.
- [ ] Commit `feat(domain): attempt state reducer`
**Acceptance:** FR-406.

### Task 2: Structure import and lattice
**Files:** `domain-core/src/structure/*`, fixtures beside the tests.
**Interfaces:** `parseStructure(bytes, options: ImportOptions): Result<{structure: CanonicalStructure; warnings: Issue[]}, DomainError>`; `buildLattice({kind: "sc"|"bcc"|"fcc"; cells: [n,n,n]; density}): Result<CanonicalStructure, DomainError>`; `validateStructure(s): Issue[]`.
Rules: fatal UTF-8 decoding; file <= 64 MiB; line <= 4096 bytes; one frame; declared count equals rows; finite numbers; materials 1..32768 atoms, quantum 1..64. Plain XYZ needs `options.cell`. Extended XYZ accepts an orthorhombic `Lattice` and `Properties=species:S:1:pos:R:3`; other keys are warnings; a non-orthorhombic lattice is `unsupported`. Materials is single species: two elements are an error, the one maps to `"A"` with a warning. Positions wrap into the cell and `images` record the shift. Materials pairs closer than 1e-8 are errors; quantum nuclei closer than 0.1 bohr are `scientific_validation`. Molecules convert to bohr with `constants.bohr_in_angstrom`; electron parity must match `multiplicity`. Ids are 1..N and never reused after a defect edit.
- [ ] Tests: each format and each rejection with the reported line (F9); H-H 0.74 angstrom gives `0.74 / 0.529177210903` bohr within 1e-12; FCC 4x4x4 at density 0.8442 gives 256 atoms and edge `cbrt(256/0.8442)`; fast-check `parse(write(s)) == s`; each limit at its value and one past (line 4096/4097, atoms 32768/32769 and 64/65, file 64 MiB and one byte more); `x = -0.1` in a cell of 10 gives 9.9 with image -1; H2 with multiplicity 2 rejected; materials pair at 0.9e-8 rejected, 1.1e-8 accepted; duplicate id rejected; nuclei at 0.099 bohr rejected, 0.101 accepted.
- [ ] Commit `feat(domain): structure import and lattice builder`
**Acceptance:** F9; S02.

### Task 3: Recipe validation, estimate, config
**Files:** `domain-core/src/recipe/*`.
**Interfaces:**
```ts
validateRecipe(s: CanonicalStructure, input: RecipeInput, caps: EditionCaps, runs: InputRun[]): Result<ValidatedRecipe, DomainError>  // InputRun {name, config, sha256}
estimateResources(v: ValidatedRecipe): ResourceEstimate
composeRunConfig(v: ValidatedRecipe): Json                                   // exactly C1
encodeRunConfig(config: Json): Promise<Result<{bytes: Uint8Array; sha256: Sha256Hex}, DomainError>>  // canonicalize + sha256Hex
requiredArtifacts(action: string, definitionKind?: string): readonly string[]
```
`estimateResources` (integers, checked against `Number.MAX_SAFE_INTEGER`):
- materials memory: `nb = ceil((4*PI/3)*(rc+skin)^3 * N/V / 2) + 1` (`skin = 0` for `direct`), `frames = floor(steps/trajectory_stride) + 1` (`moves` for `mc`), `memory = 16 MiB + 256 N + 6 N nb + 36 N frames + 96 (floor(steps/thermo_stride) + 1)`; `relax` uses `frames = 1` and `max_steps` thermo rows. Tested against `fixtures/estimate/materials.json`. `memoryMib` above `execution.memory_budget_mib` is `scientific_validation`, issue `budget_exceeded` at `/execution/memory_budget_mib`.
- materials output (an upper bound): `frames*(N*36+4) + (floor(steps/thermo_stride)+1)*128 + N*160 + 8 MiB`; `relax` `max_steps*64 + N*24 + 8 MiB`; `analyze` 8 MiB.
- quantum: `n` = AO count over `basis.shells` with matching `z` (`l=0` is 1, `l=1` is 3); `eri = 8*n^4` dense, `8*M(M+1)/2` with `M=n(n+1)/2` packed, 0 direct; `memory = 64 MiB + eri + 8*n*n*28`; `output = 32*n*n + 8 MiB`; `field` adds `8*nx*ny*nz` to both.
- `wallLimitS` 3600. `memoryMib` > 4096, output > 2 GiB, `n` > 64 or a grid axis > 128 is `scientific_validation`.

Parameters are validated by `validateContract("config", composed)`, no coercion, no silent defaults. The server refuses everything the engines refuse (plans 02 and 03). A `vacancy_formation` config embeds the pristine run's structure and `structureId` is that run's revision; quantum `basis: {name}` is replaced by the whole catalog entry from `caps.basisSets`. `sv` = `scientific_validation`, `F` = frames of the input run, `floor(steps/trajectory_stride) - floor(warmup_steps/trajectory_stride)`.

| ID | Refused | Code, issue path |
|---|---|---|
| R1 | schema violation: unknown or missing key, type, `threads != 1`, backend not `scalar`, `sampler`/`definition`/`inputs` on the wrong action, any non-finite number | `validation`, instance path |
| R2 | estimate above the budget, 4096 MiB or the engine total; output above 2 GiB; more than 32,768 atoms | `sv` `budget_exceeded`, `/execution/memory_budget_mib` |
| R3 | action absent from `caps` | `unsupported` |
| R4 | an input attempt that is not `succeeded` **and** `accepted` (a `succeeded` `partial` run included), or a wrong set of names: `rdf`, `msd` take `run`; `vacancy_formation` `pristine`, `vacancy`; `field` `scf`; others none | `sv` `input_not_accepted`, `validation` for names, `/inputs` |
| M1 | no atoms, duplicate id, not exactly one species, species index not 0, cell not three finite positive values | `sv`, `/structure` |
| M2 | a minimum-image pair closer than 0.5 sigma (cell-binned search) | `sv` `overlapping_atoms`, `/structure` |
| M3 | `sigma`, `epsilon` or `cutoff` not positive, `skin < 0` | `sv`, `/model`, `/neighbors/skin` |
| M4 | `cutoff + skin` above half the shortest box side (`skin = 0` for `direct`) | `sv`, `/model/cutoff` |
| M5 | `mc` with `neighbors.kind` not `direct` | `unsupported`, `/neighbors/kind` |
| M6 | `md`, `mc`: `initial_temperature <= 0` | `sv`, `/initial_temperature` |
| M7 | `dt <= 0`; `mc` `temperature <= 0`, `initial_step <= 0`, `moves < 1`; `relax` `force_tol <= 0`, `energy_tol < 0`, `max_steps < 1` | `sv`, `/sampler/*` |
| M8 | a stride of 0; `warmup_steps` above `steps` (`moves` for `mc`) | `sv`, `/sampling/*` |
| M9 | `remove_com` with fewer than 2 atoms | `sv`, `/remove_com` |
| M10 | `rdf`: `bins` outside 1..10000, `r_max` not in (0, half the box], fewer than 2 atoms | `sv`, `/definition/*` |
| M11 | `msd`: `max_lag_frames` outside `1..F-1` | `sv`, `/definition/max_lag_frames` |
| M12 | `msd` of an `mc` run (`rdf` of `mc` is allowed) | `unsupported` `unsupported_model`, `/definition/kind` |
| M13 | `rdf`, `msd`: cell, model or atom count differ from the input run | `sv`, `/structure`, `/model` |
| M14 | `vacancy_formation`: inputs differ in model or cell, vacancy ids not a subset of pristine ids, count not one less | `sv`, `/inputs` |
| Q1 | no atoms, more than 64, duplicate id | `sv`, `/structure/atoms` |
| Q2 | `Z` above 10 or below 1, unknown basis, client-supplied `shells`, method not `rhf` | `unsupported`, `/structure/atoms/i/z`, `/basis`, `/method` |
| Q3 | `multiplicity` not 1 | `sv`, `/structure/multiplicity` |
| Q4 | electron count `sum(Z) - charge` odd or not positive | `sv`, `/structure/charge` |
| Q5 | nuclei closer than 0.1 bohr | `sv` `overlapping_atoms`, `/structure` |
| Q6 | more than 64 AOs | `sv` `budget_exceeded`, `/basis` |
| Q7 | `max_iterations` outside 1..1000, `damping` outside [0, 1) | `sv`, `/scf/*` |
| Q8 | grid axis outside 1..128, or `a0 . (a1 x a2) == 0` | `sv`, `/grid/shape`, `/grid/axes` |
| Q9 | `orbital_index` not an integer in `0..n_ao-1` | `sv`, `/orbital_index` |
| Q10 | `field`: nuclei or `basis.sha256` differ from the `scf` input's | `sv`, `/inputs` |

`requiredArtifacts`: `md`/`mc` `thermo.bsar, positions.bsar, images.bsar, steps.bsar, checkpoint.bin, diagnostics.jsonl`, and for `md` only `velocities_final.bsar`; `relax` `relax_trace.bsar, positions.bsar, ids.bsar, diagnostics.jsonl`; `analyze` `rdf.bsar` or `msd.bsar`, none for `vacancy_formation`; `scf` `scf_trace.bsar, coefficients.bsar, orbital_energies.bsar, density.bsar, overlap.bsar, diagnostics.jsonl`; `field` `field.bsar`; `probe` none. The API composes only C1 actions; `probe` rows exist only when a test inserts them.
- [ ] Tests: one table test per row ID, named `rule R1` .. `rule Q10`, each with the passing neighbour (`warmup_steps = steps` passes, `steps + 1` fails; three coplanar axes fail Q8; with a shortest side of 6, `cutoff 2.5, skin 0.5` passes and `skin 0.51` reports `/model/cutoff`, as does `direct` with `cutoff 3.01`). `requiredArtifacts` equals the literal list for all seven actions and kinds and `[]` for `probe`. `estimate_output`, N=256, steps 10000, strides 10 and 100: md 9488916; mc with 1000 moves 8543916; relax with 500 steps 8426752; analyze 8388608. Quantum `n=2`: memory packed 67109808, dense 67109888, direct 67109760, output 8388736; a 64^3 field adds 2097152 to direct memory (69206912) and output (10485888); dense `n=64` gives `eri = 134217728`. The C1 example round-trips; key order does not change the hash; the catalog entry is embedded byte for byte; a browser bundle of the module builds with no Node or Deno import.
- [ ] Commit `feat(domain): recipe validation, estimate and hashed run config`
**Acceptance:** FR-413 rule; S12.

### Task 4: Studies, comparison, replica statistics
**Files:** `domain-core/src/study/*`.
**Interfaces:** `planStudy(base: ValidatedRecipe, s, req: StudyRequest): Result<StudyPoint[], DomainError>`; `checkComparable(items: ComparableRun[], allow: boolean): Result<Difference[], DomainError>`; `replicate(values: number[]): {n: number; mean: number|null; ci95: [number,number]|null}` (D19); `studentT975(df): number` (CDF by Simpson integration, bisection to 1e-12).
Sweep = temperatures x densities x seeds in that order; density rescales cell and positions uniformly. `mc` sweeps set `sampler.temperature` and `initial_temperature`. Bond scan: two H at 0 and `d` on z, one new structure per distance. Vacancy: two `relax` points, pristine and with `atomId` removed (parent digest in provenance). Points 1..64 with unique config hashes; 0 or more than 64 is `validation` (HTTP 400). Comparable: 2..16 attempts, one edition, all `accepted`, same units; differences in `model`, `basis.sha256`, `method` or cutoff mode are refused (`scientific_validation`) unless `allow`, then listed; seeds, temperatures and `sampler` differences are always listed.
- [ ] Tests: 2x2x2 sweep gives 8 ordered unique points with `N/V` within 1e-12 of target and unchanged fractional coordinates; `mc` points set both temperatures; bond scan `[1.4, 2.0]` puts the atoms at z `{0, d}`; vacancy has N-1 atoms; points 0, 65 and a duplicate hash give `validation`, 64 pass; comparisons of 1 and 17 are refused, 2 and 16 pass; non-accepted, mixed editions and units refused; a differing sigma, basis digest, method or cutoff mode refused then listed with `allow`; two `dt` values listed; `studentT975(1)` equals `Math.tan(Math.PI*0.475)` and `studentT975(2)` equals `0.95*Math.sqrt(2/(4*0.975*0.025))` within 1e-9; `replicate([1,2,3])` has mean 2 and `ci95` 2 -/+ 2.484138 within 1e-6, `[5]` has `ci95: null`, `[]` has `mean: null`; inputs deep-frozen.
- [ ] Commit `feat(domain): study planning, comparison rules and replica statistics`
**Acceptance:** FR-409 rules.

### Task 5: Export plan and chart specs
**Files:** `domain-core/src/export/*`.
**Interfaces:** `planExport(runs: ExportRun[]): Result<ExportEntry[], DomainError>` (safe names, <= 10,000 entries; `payload_too_large` when the upper bound of uncompressed bytes, artifacts and originals plus 25 bytes per CSV value plus 1 MiB per chart, exceeds 2 GiB); `chartIndices(totalRows): number[]`; `planCharts(run): ChartSpec[]`, `ChartSpec {file, title, x: {name,units}, y: {name,units}, log, artifact, xColumn, yColumn}`; `chartPoints(spec, rows: Float64Array[]): [number, number|null][]` over the picked rows only.
Charts: each `thermo.bsar` column against the first (`summary.thermo_columns`); each `scf_trace.bsar` column against `iter` (`summary.trace_columns`; `residual` log when all positive); `rdf` g against r; `msd` against lag time; `orbital_energies` against index; `relax_trace` `energy` and `max_force` against `step`. `chartIndices` returns every row when `T <= 5000`, else `floor(k*(T-1)/4999)` for `k = 0..4999` (first and last included). Non-finite values are gaps. The title ends with `(shown S of T points)`. Titles of runs whose validity is not `accepted` start with `PARTIAL`.
- [ ] Tests: hostile project names give entry names without `..` or leading `/`; one spec per column; points equal the array values with `NaN` as `null`; `chartIndices(5000)` has 5,000 entries, `chartIndices(5001)` has 5,000 strictly increasing from 0 to 5000; every title of a `succeeded` run with validity `partial` starts `PARTIAL`, none for `accepted`; 10,000 entries and an upper bound of exactly 2 GiB pass, one more fails.
- [ ] Commit `feat(domain): export plan and chart specifications`
**Acceptance:** FR-412 rules.

### Task 6: server-kit base, schema, test image
**Files:** server-kit `config,log,db,migrate,errors`, `database/migrations/0100_schema.sql`, `tests/backend/{run.py,engine.Dockerfile,helpers}`, `tests/backend/schema_test.ts`.
**Interfaces:** `loadConfig(env): Result<Config, DomainError>`; `connect(url): Sql`; `migrate(sql, dir): Promise<number>`; `problem(e: DomainError, traceId): Response` (RFC 9457, program C5 status order). `run.py build|test [--name NAME] [--coverage DIR] [files]` (default project `bstudio-04`; `DATABASE_URL` from the devstack state with the host rewritten to `postgres:5432`) first runs `devstack.py up` for that project (a no-op when up), builds the image and runs `deno test --frozen -A` in it as `--user 0:1000`, `--read-only` with tmpfs `/tmp`, `/work`, `/data` and `/small` (1 MiB) on network `<project>_default`, repo mounted read-only.
`migrate` runs one transaction: `select pg_advisory_xact_lock(42001, 4)`; creates the schema and ledger below; applies each unapplied `NNNN_name.sql` in order; a recorded file whose SHA-256 changed is an error.
```sql
create schema if not exists app;
create table if not exists app.schema_migrations (version int primary key, name text not null, sha256 text not null, applied_at timestamptz not null default clock_timestamp());
```
`0100_schema.sql`:
```sql
create table app.projects (id uuid primary key default uuidv7(), edition text not null check (edition in ('materials','quantum')), name text not null check (length(name) between 1 and 200), row_version int not null default 1,
  created_at timestamptz not null default clock_timestamp(), archived_at timestamptz, deleted_at timestamptz, purge_at timestamptz, check ((deleted_at is null) = (purge_at is null)));
create table app.structure_revisions (id uuid primary key default uuidv7(), project_id uuid not null references app.projects (id), parent_id uuid, sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'), canonical bytea not null,
  atom_count int not null check (atom_count between 1 and 32768), units text not null, original_sha256 text check (original_sha256 ~ '^[0-9a-f]{64}$'), original_redistributable boolean not null default true,
  created_at timestamptz not null default clock_timestamp(), unique (project_id, id), foreign key (project_id, parent_id) references app.structure_revisions (project_id, id));
create table app.recipe_revisions (id uuid primary key default uuidv7(), project_id uuid not null, structure_id uuid not null,
  action text not null, config bytea not null, config_sha256 text not null check (config_sha256 ~ '^[0-9a-f]{64}$'),
  inputs jsonb not null default '[]', estimate jsonb not null, memory_budget_mib int not null check (memory_budget_mib between 1 and 4096), created_at timestamptz not null default clock_timestamp(), unique (project_id, id),
  foreign key (project_id, structure_id) references app.structure_revisions (project_id, id));
create table app.studies (id uuid primary key default uuidv7(), project_id uuid not null references app.projects (id),
  kind text not null check (kind in ('sweep','bond_scan','vacancy')), plan jsonb not null, idempotency_key text not null unique check (length(idempotency_key) between 8 and 128),
  request_sha256 text not null, created_at timestamptz not null default clock_timestamp(), unique (project_id, id));
create table app.jobs (id uuid primary key default uuidv7(), project_id uuid not null, recipe_id uuid not null, study_id uuid,
  study_index int, idempotency_key text not null unique check (length(idempotency_key) between 8 and 128), request_sha256 text not null, created_at timestamptz not null default clock_timestamp(),
  foreign key (project_id, recipe_id) references app.recipe_revisions (project_id, id), foreign key (project_id, study_id) references app.studies (project_id, id));
create table app.attempts (id uuid primary key default uuidv7(), job_id uuid not null references app.jobs (id), attempt_no int not null,
  state text not null default 'queued' check (state in ('queued','starting','running','cancelling','finalizing','succeeded','failed','cancelled','interrupted','nonconverged')),
  seq bigint not null default 0, cancel_requested_at timestamptz, created_at timestamptz not null default clock_timestamp(),
  started_at timestamptz, finished_at timestamptz, engine_version text, worker_digest text, error_code text, validity text check (validity in ('accepted','partial','invalid')), wall_ms bigint, rss_peak_mib int,
  resume_of uuid references app.attempts (id), request_key text unique check (length(request_key) between 8 and 128), unique (job_id, attempt_no), check (not (state = 'succeeded' and cancel_requested_at is not null)),
  check (validity is distinct from 'accepted' or state = 'succeeded'), check (state not in ('failed','interrupted') or validity = 'invalid'));
create unique index attempts_one_live on app.attempts (job_id) where state in ('queued','starting','running','cancelling','finalizing');
create index attempts_queue on app.attempts (created_at, id) where state = 'queued';
create table app.events (attempt_id uuid not null references app.attempts (id), seq bigint not null, kind text not null check (kind in ('phase','metrics','warning','terminal')), at timestamptz not null default clock_timestamp(),
  body jsonb not null check (pg_column_size(body) <= 8192), primary key (attempt_id, seq));
create table app.artifacts (id uuid primary key default uuidv7(), attempt_id uuid not null references app.attempts (id), name text not null check (name ~ '^[A-Za-z0-9_.-]+$' and name not in ('.','..')), kind text not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'), bytes bigint not null check (bytes >= 0), block_sha256 text[] not null, dtype text, shape bigint[], payload_offset int, units text,
  validity text not null check (validity in ('accepted','partial','invalid')), corrupt_at timestamptz, unique (attempt_id, name));
create index artifacts_sha on app.artifacts (sha256);
create table app.verifications (gate text not null, dataset_version text not null, input_sha256 text not null, engine_digest text not null,
  tolerance double precision not null, measured double precision, status text not null check (status in ('pass','fail','not_run')), citation text not null, primary key (gate, dataset_version, input_sha256, engine_digest));
create table app.comparisons (id uuid primary key default uuidv7(), attempt_ids uuid[] not null, result jsonb not null, created_at timestamptz not null default clock_timestamp());
create table app.exports (id uuid primary key default uuidv7(), attempt_ids uuid[] not null, idempotency_key text not null unique check (length(idempotency_key) between 8 and 128), request_sha256 text not null,
  state text not null default 'queued' check (state in ('queued','running','succeeded','failed','expired')), sha256 text, bytes bigint, expires_at timestamptz, attempts int not null default 0, error_code text,
  created_at timestamptz not null default clock_timestamp());
create table app.drafts (project_id uuid primary key references app.projects (id), body jsonb not null check (octet_length(body::text) <= 16777216),
  row_version int not null default 1, updated_at timestamptz not null default clock_timestamp());
create table app.preferences (id smallint primary key check (id = 1), value jsonb not null, row_version int not null default 1);
insert into app.preferences (id, value) values (1, '{"theme":"system","numberFormat":"auto"}');

create function app.revision_guard() returns trigger language plpgsql as $$
begin if tg_op = 'DELETE' and current_setting('bstudio.purge', true) = 'on' then return old; end if; raise exception 'revision is immutable' using errcode = '55000';
end $$;
create trigger structure_guard before update or delete on app.structure_revisions for each row execute function app.revision_guard();
create trigger recipe_guard before update or delete on app.recipe_revisions for each row execute function app.revision_guard();
create function app.attempt_guard() returns trigger language plpgsql as $$
begin if old.state in ('succeeded','failed','cancelled','interrupted','nonconverged') then raise exception 'terminal attempt is immutable' using errcode = '55000'; end if;
  if old.cancel_requested_at is not null and new.cancel_requested_at is distinct from old.cancel_requested_at then raise exception 'cancel cannot be withdrawn' using errcode = '55000'; end if; return new;
end $$;
create trigger attempt_guard before update on app.attempts for each row execute function app.attempt_guard();
```
- [ ] `migrate_test.ts`: second run is a no-op; a changed applied file fails; two concurrent runs both return.
- [ ] `schema_test.ts`: a literal table with one violating statement and SQLSTATE per constraint and trigger, plus the unique index `attempts_one_live` (second live attempt). Not-null cases are a literal `table.column` list. The test asserts that the names in the table equal the names in `pg_constraint` (all types, not-null included) and `pg_trigger` (not internal) of schema `app`, so an added, removed or untested one fails; under `--coverage` it writes `constraints.json`. The `(project_id, id)` keys are proved by their composite foreign keys (a reference into another project, 23503). Lengths and ranges are tried at the limit and one past. `structure_guard` and `recipe_guard`: update and delete give 55000, update also with `bstudio.purge = 'on'`; `attempt_guard`: update of each of the five terminal states, and clearing `cancel_requested_at`, give 55000.
- [ ] `config_test.ts`, `db_test.ts`, `errors_test.ts`, `log_test.ts`: slots 1 and 2 pass, 0 and 3 fail; missing database URL, bad port and bad log level fail; `int8` 2^53-1 parses, 2^53 errors; the status for each `ErrorCode`; `log` writes exactly the event's fields and no marker path, and drops `debug` at `info`.
- [ ] `test_run.py`: `run.py test` with no files selects every `*_test.ts` under `server-kit`, `apps/api`, `apps/scheduler` and `tests/backend` of a temporary tree; a planted failing test exits non-zero; `--coverage DIR` writes `lcov.info` naming a file a spawned process alone ran.
- [ ] Commit `feat(platform): local schema, migration runner and backend test image`
**Acceptance:** FR-402, FR-406.

### Task 7: File store, events, cancel
**Files:** server-kit `store,bsar-header,events,attempts`.
**Interfaces:**
```ts
lockStoreShared(tx): Promise<void>            // select pg_advisory_xact_lock_shared(42001, 3)
makeStoreDir(path): Promise<void>             // mkdir, then chmod 2770 only if this call created it
placeFile(tx, dataDir, source: ReadableStream<Uint8Array>, expect?: {sha256; bytes}): Promise<Result<{sha256; bytes; blocks: string[]}, DomainError>>  // caller holds the lock
openVerified(dataDir, sha256, blocks, start, length): Promise<Result<ReadableStream<Uint8Array>, DomainError>>  // code "integrity"
readBsarHeader(prefix: Uint8Array): Result<{dtype; shape; units; payloadBytes; payloadOffset}, DomainError>  // offset = 12 + header length
appendEvent(tx, attemptId, fromStates: AttemptState[], kind, body): Promise<number | null>
cancelAttempt(tx, attemptId): Promise<Result<AttemptState, DomainError>>
```
`placeFile` writes `tmp/<random>` while hashing the whole file and each 4 MiB block (incremental `node:crypto`), and returns `integrity` without renaming when digest or size differ from `expect`; else it fsyncs, renames it over `objects/<2 hex>/<sha256>` (also when that exists, which repairs a damaged copy), fsyncs the directory. Directories are 2770 and files 0640, group 1000, so both containers can create in each other's directories; every `mkdir` and file create is followed by `chmod`, because the umask masks the mode. It then repairs flags, locking only flagged rows:
```sql
update app.artifacts set corrupt_at = null where sha256 = $1 and corrupt_at is not null;
``` `openVerified` checks every covering block before returning any byte.

`appendEvent` (no row: the state moved, nothing written):
```sql
with s as (update app.attempts set seq = seq + 1 where id = $1 and state = any($2::text[]) returning id, seq)
insert into app.events (attempt_id, seq, kind, body) select id, seq, $3, $4::jsonb from s returning seq;
```
`cancelAttempt`, in the caller's transaction:
```sql
update app.attempts set state = 'cancelled', cancel_requested_at = clock_timestamp(), finished_at = clock_timestamp(), seq = seq + 1 where id = $1 and state = 'queued' returning seq;
insert into app.events (attempt_id, seq, kind, body) values ($1, $2, 'terminal', $3::jsonb);   -- only after a row above
-- only when the first statement returned no row:
with old as (select id, state from app.attempts where id = $1 and state in ('starting','running','cancelling') for update)
update app.attempts a set cancel_requested_at = coalesce(a.cancel_requested_at, clock_timestamp()), state = case when a.state = 'running' then 'cancelling' else a.state end
  from old where a.id = old.id returning a.state, old.state as was;
```
No row from both is `conflict` (`finalizing` or terminal). `was = 'running'` appends a `phase` event `cancelling`.
- [ ] Tests: as the engine (root, group 1000, umask 027) create `objects/xx`, then as uid and gid 1000 write a file in it and in `tmp/`; a wrong `expect` renames nothing; two transactions placing the same two contents in opposite order both commit; block-crossing ranges round-trip; with a byte flipped in block 2, a read over blocks 1 and 2 returns `integrity` and no byte; a missing file is `integrity`; placing the content again repairs it and clears `corrupt_at`; `readBsarHeader` gives offset `12 + length` and rejects a short prefix and a wrong magic; cancel in each state; repeated cancel appends one event; 1,000 concurrent `appendEvent` give `seq` 1..1000.
- [ ] Commit `feat(server-kit): content store, events and cancel`
**Acceptance:** H1 (database), H6.

### Task 8: API skeleton, guard, health
**Files:** `apps/api/src/{main,app,guard,static}.ts`, `routes/{health,preferences,diagnostics}.ts`. `Issue` and `ErrorCode` come from `packages/contracts/src/api.ts`. `If-Match` is the row version in the form plan 01's `openapi.yaml` declares.
**Interfaces:** `createApp(deps: {sql, config, log}, mounts: ((app, deps) => void)[]): Hono`; `guard(req: {method: string; host: string|null; origin: string|null}, port: number): "ok"|"host"|"origin"`.
Guard (D24): `host`, lower-cased, must be exactly `localhost:P`, `127.0.0.1:P` or `[::1]:P` with `P = BSTUDIO_PORT`; when `P` is 80 the portless forms also pass. Any method other than GET, HEAD and OPTIONS also needs `origin` equal to `"http://" + host`. It is the first middleware, covering API, static and health; refusal is 403 `forbidden` and `request_refused` with reason `host` or `origin`. No `Access-Control-*` header is ever set. Every response, errors included, carries `x-app-version` (`APP_VERSION`, default `dev`); API responses carry `Cache-Control: no-store`. JSON bodies over 8 MiB and JSON deeper than 32 are refused (413, 400). A database 23514 on the drafts body check is 413. Unknown exceptions log a fingerprint and return 503 without detail. `static.ts` serves `BSTUDIO_WEB_DIR` (the image's `apps/web/dist`) and resolves no path outside it (decoded path and `realpath` must stay inside): a file under `assets/` is `Cache-Control: public, max-age=31536000, immutable`; every other file, and `index.html` returned for any unknown path outside `/api` and `/health`, is `no-cache`. Every response carries `Content-Security-Policy` with exactly the string of plan 05 Task 18:
```text
default-src 'self'; script-src 'self'; style-src 'self'; worker-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
```
`live` returns ok without I/O. `ready` returns `{status, checks: {database, migrations, store, engine, disk}, diskFreeBytes, integrityErrors}`, 503 when `database`, `migrations` or `store` fails. `store` writes and removes a file in `health/` (not `tmp/`, which the sweep empties); `disk` is free >= 2 GiB, read from `df -Pk BSTUDIO_DATA_DIR`; `engine` and `integrityErrors` are:
```sql
select exists (select 1 from pg_locks where locktype = 'advisory' and classid = 42001 and objid = 1 and objsubid = 2 and granted and database = (select oid from pg_database where datname = current_database())) as engine,
  (select count(*)::int from app.artifacts where corrupt_at is not null) as integrity_errors;
```
Preferences: `GET` returns the row and `ETag`; `PATCH` needs `If-Match`, no row is 409:
```sql
update app.preferences set value = value || $1::jsonb, row_version = row_version + 1 where id = 1 and row_version = $2 returning value, row_version;
```
Diagnostics: the `DiagnosticsBundle` fields only.
- [ ] `guard_test.ts`, port 8080, asserting each result: hosts `localhost:8080`, `LOCALHOST:8080`, `127.0.0.1:8080`, `[::1]:8080` ok; `null`, `evil.example`, `evil.example:8080`, `localhost`, `localhost:8081`, `localhost.:8080`, `localhost:8080.evil.example`, `::1:8080`, `[::1]`, `[0:0:0:0:0:0:0:1]:8080`, `127.1:8080`, `0.0.0.0:8080`, `localhost:8080, evil.example` -> host. POST with host `localhost:8080`: origin `http://localhost:8080` ok; missing, `"null"`, `http://127.0.0.1:8080`, `https://localhost:8080`, `http://localhost`, `http://localhost:8080/`, `https://evil.example` -> origin; host `[::1]:8080` with origin `http://[::1]:8080` ok. Port 80: `localhost` ok. GET without origin ok; OPTIONS with a foreign origin gets no CORS header.
- [ ] `static_test.ts`, a directory the test creates (not plan 05's build): `/`, a deep link and `assets/app-abc123.js` carry the exact policy and cache headers; unknown `/api/v1/x` is a 404 problem; `/..%2f..%2fsentinel`, `/%2e%2e%2fsentinel` and a symlink pointing outside never return the sentinel.
- [ ] Server tests with raw TCP: missing `Host` 403; `Host: evil.example` on `/`, the asset and `/health/ready` 403; F5; a JSON body of 8 MiB passes and one byte more is 413; depth 32 passes, 33 is 400; a thrown error is 503 without its message; API responses carry `no-store`.
- [ ] `health_test.ts`: healthy is 200 with every check true; data on `/small` gives 200 with `disk: false`; an unwritable store, missing migrations or a dead database give 503; `engine` is true only while (42001,1) is held in this database, not for (42001,2) or another database.
- [ ] `preferences_test.ts`: GET has an `ETag`; PATCH `{theme: "dark"}` keeps `numberFormat`; a stale or missing `If-Match` changes nothing. `diagnostics_test.ts`: two seeded attempts give two entries with exactly `generatedAt, version, attempts[].{id,state,errorCode,wallMs,engineVersion,workerDigest}` and no marker name or coordinate.
- [ ] Commit `feat(api): local request guard, static web, health and preferences`
**Acceptance:** H4, F5; FR-401.

### Task 9: Scheduler lock, claim, recovery, engine registry
**Files:** scheduler `lock,claim,engines`.
**Interfaces:** `acquireLock(sql): Promise<LockConn | null>` (a reserved connection); `recover(lock): Promise<number>`; `claim(lock, engines, freeMib, totalMib): Promise<Claim|null>`; `start(sql, attemptId): Promise<"running"|"cancelling"|"lost">`; `registerEngines(config): Promise<Engine[]>`, `Engine {edition, path, digest, engineVersion, features}`.
`BSTUDIO_WORKERS_FILE` is `[{"edition":"materials","path":"/opt/workers/bmat"},...]`, one entry per edition. At start, `digest` is `sha256:<hex>` of the file (D27) and a `capabilities` request is run through the same limited spawn as a run; any failure, or no reply within 10 s, stops start-up. The result, with `slots` and `engineMemoryMib` (cgroup `memory.max`, else physical), is written atomically to `$BSTUDIO_DATA_DIR/engines.json`. `totalMib = engineMemoryMib - 512`.

Start-up order: `select pg_try_advisory_lock(42001, 1)` on the reserved connection (false: exit 3), wait until the API's migrations are present, `recover`, empty `BSTUDIO_WORK_DIR`, `secureScratch`, `reapSlot` both slots, register, loop. Every second the lock connection runs `select 1`; an error means `scheduler_lock_lost` and exit 1.

`recover`, on the lock connection:
```sql
with dead as (update app.attempts set state = case when state = 'cancelling' then 'cancelled' else 'interrupted' end, validity = case when state = 'cancelling' then 'partial' else 'invalid' end,
    error_code = case when state = 'cancelling' then null else 'scheduler_restart' end, finished_at = clock_timestamp(), seq = seq + 1
  where state in ('starting','running','cancelling','finalizing') returning id, seq, state, validity, error_code)
insert into app.events (attempt_id, seq, kind, body)
select id, seq, 'terminal', jsonb_build_object('type','terminal','state',state,'validity',validity,'code',error_code) from dead returning attempt_id;
```
`claim`, on the lock connection, every 500 ms while live < slots. `$1` registered editions, `$2` free MiB, `$3..$6` materials digest, quantum digest, materials version, quantum version, `$7` total MiB. FIFO: a head that does not fit yet blocks the queue; one larger than the machine is claimed and failed with `budget_exceeded` (C2).
```sql
with head as (select a.id, r.memory_budget_mib, p.edition from app.attempts a join app.jobs j on j.id = a.job_id join app.projects p on p.id = j.project_id join app.recipe_revisions r on r.id = j.recipe_id
   where a.state = 'queued' and p.deleted_at is null and p.edition = any($1::text[]) order by a.created_at, a.id limit 1 for update of a)
update app.attempts a set state = 'starting', started_at = clock_timestamp(), worker_digest = case head.edition when 'materials' then $3::text else $4::text end,
       engine_version = case head.edition when 'materials' then $5::text else $6::text end from head where a.id = head.id and (head.memory_budget_mib <= $2::int or head.memory_budget_mib > $7::int)
returning a.id, a.job_id, head.edition, head.memory_budget_mib;
```
`start`, after inputs are staged and before the spawn, then `appendEvent` of a `phase`; no row is `lost`; `cancelling` spawns nothing and commits `cancelled`:
```sql
update app.attempts set state = case when cancel_requested_at is null then 'running' else 'cancelling' end where id = $1 and state = 'starting' returning state;
```
- [ ] `lock_test.ts`: a second lock returns null and changes no row (F4); `pg_terminate_backend` on the lock backend alone makes the process log `scheduler_lock_lost` and exit 1 within 3 s. `claim_test.ts`: recovery from each live state; two claims never return one id; FIFO across 20 rows; a 2000 MiB head with 1000 MiB free claims nothing although a later row fits; a head of `totalMib` is claimed, `totalMib + 1` ends `failed` `budget_exceeded`; a deleted project's head and an unregistered edition's are skipped for the next row; `freeMib` table; cancel racing claim 200 times ends `cancelled` or with `cancel_requested_at` set; cancel during `starting` gives `cancelling` from `start`; `start` on a row no longer `starting` is `lost`. `engines_test.ts`: every field of `engines.json` against the probe (digest against `sha256sum`); a missing binary, a script that hangs and one that answers garbage each fail; `parseMemoryMax` for a number and `max`.
- [ ] Commit `feat(scheduler): single-owner lock, FIFO claim, recovery and engine registry`
**Acceptance:** F4; FR-404, FR-405.

### Task 10: Limited worker process and supervisor
**Files:** scheduler `limits,run-worker,supervisor`.
**Interfaces:**
```ts
limitArgv(l: {memoryBudgetMib; outputBytes; wallLimitS}, command: string[]): string[]
spawnOptions(slot: number, cwd: string): Deno.CommandOptions   // clearEnv: true, env: {}, uid and gid 65532+slot, all pipes
reapSlot(slot: number): Promise<void>          // as that uid and gid: /bin/sh -c 'kill -KILL -1'
secureScratch(): Promise<void>                 // chmod 0700 (root) /tmp and /dev/shm, 0711 (root) the work root
runWorker(spec: WorkerSpec, onEvent, cancel?: AbortSignal): Promise<Result<WorkerRun, DomainError>>
outcomeOf(run: WorkerRun, facts: {oomCounterRose; overOutput; cancelRequested}): {state; code: string|null}
supervise(claim: Claim, deps): Promise<WorkerResult>          // {state, code, outDir, terminal, wallMs, rssPeakMib}
```
`limitArgv` returns exactly, with `A = (memoryBudgetMib + 512) * 1048576`:
```text
/usr/bin/prlimit --as=A:A --fsize=outputBytes:outputBytes --cpu=N:N+5 --nproc=64:64 --core=0:0 -- {command...}
```
`N = wallLimitS + 10`: the soft limit sends `SIGXCPU` before the hard limit kills. The command is `{binary} worker --in {work}/in --out {work}/out`. Work root `$BSTUDIO_WORK_DIR` is the `work` volume, emptied at start and 0711 root, set by `secureScratch` whatever the mount gave, so a worker can enter its own directory but not list or create others; `{attemptId}/` is 0750 root with the slot gid; `in/` is 0550 (files 0440), same owner, holding `config.json` (stored bytes, digest rechecked) and `inputs/<name>/manifest.json` with every file it lists, each copied through `openVerified`, for `run`, `pristine`, `vacancy`, `scf`, `previous` (the `resume_of` attempt); `out/` mode 0700 owned by the worker uid. The run request carries `inputs:[{name, ref, sha256}]`; a staging failure is `failed(input_integrity)`. When the direct process exits or is killed, `reapSlot` kills everything left under that uid, the pipes are drained for at most 1 s and then cancelled. Only then does the scheduler chown `out/` back and read it. At start the scheduler runs `secureScratch` and `reapSlot` for both slots.

`runWorker`: fixed argv, no shell; write one request line then close stdin; read stdout and stderr concurrently; each line <= 256 KiB, valid against `protocol`, matching ids, `seq` previous + 1, nothing after terminal; a violation kills. A `metrics` line has at most 32 keys of at most 64 characters, `phase` and warning `code` are at most 64 characters and a warning `message` at most 1,024; more is a violation. An event insert that fails with 23514 or 22P05 is a violation too. On abort write `in/cancel`, wait 3 s, `SIGKILL`; on timeout `SIGKILL`. Keep a 4 KiB stderr tail, log only its fingerprint. `onEvent` stores at most one metrics event per 200 ms (keep the latest); phase, warning (code only) are never dropped; over 100 warnings is a violation.

`outcomeOf`, first match: timeout or `SIGXCPU` -> `interrupted(wall_timeout)`; over-output or `SIGXFSZ` -> `failed(disk_exceeded)`; this process died by `SIGKILL` that we did not send, without a terminal line, and the cgroup `oom_kill` counter rose -> `failed(oom_killed)`; violation -> `failed(protocol_violation)`; exit 101 -> `failed(worker_trap)`; spawn error -> `failed(start_failed)`; signal without terminal line -> `cancelled` if requested, else `interrupted(worker_killed)`; exit without terminal line -> `failed(protocol_violation)`; unrequested `cancelled` -> `failed(protocol_violation)`; otherwise the terminal outcome and its error code. `cancelRequested` turns every state into `cancelled`.

After exit the size of `out/` is checked once more, and a pending metrics event is stored before the terminal one. The supervisor polls every 500 ms: `select cancel_requested_at is not null from app.attempts where id = $1`, the size of `out/` against `outputBytes`, and `VmHWM` from `/proc/<pid>/status`.
- [ ] `limits_test.ts`: `limitArgv` equals the literal list; `/usr/bin/env` prints nothing; `id -u` and `id -G` print exactly 65532 and 65533 per slot; after `secureScratch`, writes to `in/x`, `/tmp`, `/dev/shm` and `/var/tmp` fail and only `out/` is writable; slot 0 cannot read slot 1's `config.json` or the data directory; `sh -c 'sleep 30 & exit 0'` returns within 2 s leaving no process of that uid; a CPU loop with `wallLimitS: 0` dies with `SIGXCPU`; `blood-probe probe alloc-unchecked --mib 1024` under `memoryBudgetMib: 1` fails; `head -c 2M /dev/zero > f` under 1 MiB dies with `SIGXFSZ`.
- [ ] `run-worker_test.ts`, `checkLine` and `cat` fixtures: a line of 262,144 bytes passes, probe `oversized_line` fails; wrong id, `seq` gap, a line after terminal, 33 keys, a 65-character key, phase or code, a 1,025-character message and the 101st warning are violations, the values one below pass; a `\u0000` string (22P05) and a body over 8,192 bytes (23514) are violations; `/bin/echo x` is one. `throttle` table; a script pacing metrics for 2 s stores 9 to 11 rows, the last equal to the last emitted, and every warning.
- [ ] `supervisor_test.ts`: probe succeeded, nonconverged, failed; `trap` -> `worker_trap`; `exit_without_terminal` -> `protocol_violation`; `SIGKILL` (F3); 1 s timeout (F8); cancel under 5 s; `hang` with cancel: `in/cancel` exists, the process dies after 3 to 5 s, `cancelled`; two 0.7 MiB files under a 1 MiB limit give `disk_exceeded` both when the process sleeps and when it exits at once; an external `SIGKILL` with `oomEventsPath` counting up is `oom_killed` and the other slot's run stays `succeeded`; staged inputs hash like their sources and a corrupted one is `input_integrity`; the `outcomeOf`, `parseOomKills` and `parseVmHwm` tables.
- [ ] Commit `feat(scheduler): prlimit-bounded worker supervisor`
**Acceptance:** H1, H2, F3, F8; NFR-401, NFR-403.

### Task 11: Projects, drafts, imports, structures
**Files:** `routes/{projects,drafts,structures}.ts`.
Lists use keyset cursors on `(created_at, id)`, `limit` <= 100, and filter `deleted_at is null` (`?deleted=true` lists restorable ones; `archived` filters archived ones; `q` is `position(lower($q) in lower(name)) > 0`). Archived projects refuse writes (409). Every write to a project's children first takes `select id from app.projects where id = $1 and deleted_at is null for share` (no row: 404).
```sql
insert into app.projects (edition, name) values ($1, $2) returning *;
update app.projects set name = coalesce($2, name), row_version = row_version + 1, archived_at = case when $3::boolean is null then archived_at when $3::boolean then coalesce(archived_at, clock_timestamp()) end
 where id = $1 and row_version = $4 and deleted_at is null returning *;                                  -- no row: 409
-- delete: then cancelAttempt for each id from the select, same transaction; 204
update app.projects set deleted_at = clock_timestamp(), purge_at = clock_timestamp() + interval '30 days', row_version = row_version + 1 where id = $1 and deleted_at is null returning purge_at;
select a.id from app.attempts a join app.jobs j on j.id = a.job_id where j.project_id = $1 and a.state in ('queued','starting','running','cancelling') order by a.created_at, a.id;
update app.projects set deleted_at = null, purge_at = null, row_version = row_version + 1 where id = $1 and deleted_at is not null and purge_at > clock_timestamp() returning *;                  -- no row: 409
```
`duplicateOf` (same edition) locks the source as above, inserts the project `$2`, then:
```sql
with src as (select id, uuidv7() as new_id from app.structure_revisions where project_id = $1),
s as (insert into app.structure_revisions (id, project_id, parent_id, sha256, canonical, atom_count, units, original_sha256, original_redistributable, created_at)
  select m.new_id, $2::uuid, pm.new_id, o.sha256, o.canonical, o.atom_count, o.units, o.original_sha256, o.original_redistributable, o.created_at
    from app.structure_revisions o join src m on m.id = o.id left join src pm on pm.id = o.parent_id returning 1)
insert into app.recipe_revisions (project_id, structure_id, action, config, config_sha256, inputs, estimate, memory_budget_mib, created_at)
select $2::uuid, m.new_id, r.action, r.config, r.config_sha256, r.inputs, r.estimate, r.memory_budget_mib, r.created_at
  from app.recipe_revisions r join src m on m.id = r.structure_id where r.project_id = $1 and r.inputs = '[]'::jsonb;
```
Draft: `GET` without a row is `rowVersion: 0`. `PUT` with `If-Match: 0` inserts, else updates; no row is 409. Invalid drafts are stored as they are. The request limit is 8 MiB; the column allows twice that because `jsonb` text adds spaces, and its violation is 413.
```sql
insert into app.drafts (project_id, body) values ($1, $2::jsonb) on conflict do nothing returning row_version;
update app.drafts set body = $2::jsonb, row_version = row_version + 1, updated_at = clock_timestamp() where project_id = $1 and row_version = $3 returning row_version;
```
Import: multipart `file` + `ImportOptions`; the 64 MiB cap is enforced on the stream; bytes go to `imports/{projectId}/{importId}` and a preview is returned. A `parentId` not found in the project is 404. `POST structures` with `source: "import"` (a UUID under this project, else 404) re-reads and re-parses the staged bytes, never the client's preview; in one transaction: `lockStoreShared`, `placeFile` of the original, then
```sql
insert into app.structure_revisions (project_id, parent_id, sha256, canonical, atom_count, units, original_sha256, original_redistributable)
values ($1, $2, $3, $4, $5, $6, $7, $8) returning id, created_at;
```
- [ ] `projects_test.ts`: create, rename, stale 409, two concurrent PATCH give one 200; name of 200 characters passes, 201 is 400; 101 rows with equal `created_at` page at `limit` 100 without gap or repeat, `limit` 101 is 400; `q` and `archived`; every child write on an archived project is 409; duplicate copies parents, skips input recipes and refuses another edition; delete hides project, attempts and artifacts and cancels live work; restore, and restore after `purge_at` 409.
- [ ] `drafts_test.ts`: two concurrent PUT give one 409; 60,000 values of `1e300` (small request, over 16 MiB as `jsonb` text) give 413. `structures_test.ts`: upload equals the stored original byte for byte; 64 MiB passes, one byte more is 413; foreign `importId` 404; each import rejection stores nothing; `source: "inline"` valid and invalid (nothing stored); `GET /structures/:rid`; a parent from another project is 404.
- [ ] Commit `feat(api): projects, drafts, imports and structure revisions`
**Acceptance:** FR-402, FR-410, FR-411; S01, S02.

### Task 12: Recipes and capabilities
**Files:** `apps/api/src/capabilities.ts`, `routes/recipes.ts`.
Capabilities are read from `engines.json` on each request (absent: `editions: []`, submit 503). `GET /capabilities` returns, per edition: engine version, worker digest, actions, features, basis sets (quantum: the plan 01 catalog; materials: none); plus `limits {maxAtoms 32768, maxAo 64, maxUploadBytes 67108864, maxGrid 128, maxMemoryMib 4096, maxStudyPoints 64, defaultMemoryMib: min(2048, floor(engineMemoryMib/2))}`, `queue {running, queued, slots, maxQueued: 64}`, `storage {usedBytes, freeBytes}` (`du -sk` and `df -Pk` of the data directory), `retentionDays: 30` and `references` (`ReferenceRow[]` from `verifications`; a row whose `engine_digest` is not the edition's current worker digest is returned as `not_run` with `measured: null`, never as `pass`). `queue` is `select count(*) filter (where state = 'queued')::int as queued, count(*) filter (where state in ('starting','running','cancelling','finalizing'))::int as running from app.attempts`. At start the API replaces the table with `BSTUDIO_REFERENCES_FILE`, a JSON array of `ReferenceRow` (program C6), in one transaction (absent file: empty table; an invalid file stops start-up). One gate has one row per case, told apart by `inputSha256`, which plan 02 makes differ per case, cutoff mode and radius. Two rows with the same gate, dataset version, input digest and engine digest stop start-up with `duplicate reference row: gate <g>, dataset <d>, input <h>, engine <e>`:
```sql
delete from app.verifications;
insert into app.verifications (gate, dataset_version, input_sha256, engine_digest, tolerance, measured, status, citation)
values ($1,$2,$3,$4,$5,$6,$7,$8);
```
Validate and create return `unsupported` while `select 1 from app.verifications where engine_digest = $1 and status = 'fail' limit 1` returns a row. Input attempts must belong to the same project, be `succeeded` and `accepted`; `sha256` is their `manifest.json` artifact digest. Create:
```sql
insert into app.recipe_revisions (project_id, structure_id, action, config, config_sha256, inputs, estimate, memory_budget_mib)
values ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8) returning id, created_at;
```
- [ ] Tests with the probe's `engines.json`: without the file `editions` is empty and submit is 503; `queue` counts equal seeded rows and `storage.usedBytes` grows by a placed file; actions per edition; a changed digest changes the reported one; validate answers `ok: true` and `ok: false` and writes no row; a `fail` row for the current digest gives 422 and `pass` does not; rows for another digest report `not_run` and block nothing; an absent references file leaves the table empty, an invalid one stops start-up, a shorter one removes rows; two rows of one gate with different inputs load; a duplicated row fails with that message and keeps the old rows; input from another project 404; stored bytes hash to `config_sha256`; a budget of `engineMemoryMib - 512` passes, one more is refused.
- [ ] Commit `feat(api): capabilities and immutable recipe revisions`
**Acceptance:** FR-402; S12.

### Task 13: Submit, retry, resume, cancel, jobs, events
**Files:** `routes/{jobs,events}.ts`. Test recipes are rows inserted by the helper with `action = 'probe'` and probe-config bytes.
**Interfaces:** `submitJob(tx, {projectId, recipeId, key, requestSha256, studyId?, studyIndex?})`; pure `planReplay(after, seq): "resync"|"replay"`.
A missing `Idempotency-Key`, or one outside 8 to 128 characters, is 400 `validation` on every route that takes it. Every queue insert runs in a transaction that first executes `select pg_advisory_xact_lock(42001, 2)`. Then, before an insert, two refusals (429 `queue_full`, issues `queue_length` or `disk_low`): `select count(*)::int from app.attempts where state = 'queued'` plus the new rows exceeds 64; free disk, minus the `outputBytes` of every queued and live attempt and of the new ones, below 2 GiB (`df` of the data directory; both volumes are on Docker's disk, and the floor covers the second copy during commit):
```sql
select coalesce(sum((r.estimate->>'outputBytes')::bigint), 0)::bigint from app.attempts a join app.jobs j on j.id = a.job_id join app.recipe_revisions r on r.id = j.recipe_id
 where a.state in ('queued','starting','running','cancelling','finalizing');
```
Memory admission counts `memoryMib` only.

Submit, after the lock (project row first: none is 404; then replay by key: equal `request_sha256` returns that job, else 409; an archived project is 409 for a new key):
```sql
select p.archived_at from app.projects p join app.recipe_revisions r on r.project_id = p.id where p.id = $1 and r.id = $2 and p.deleted_at is null for share of p;
select id, request_sha256 from app.jobs where idempotency_key = $1;
insert into app.jobs (project_id, recipe_id, study_id, study_index, idempotency_key, request_sha256) values ($1,$2,$3,$4,$5,$6) returning id;
insert into app.attempts (job_id, attempt_no, state, seq) values ($1, 1, 'queued', 1) returning id;
insert into app.events (attempt_id, seq, kind, body) values ($1, 1, 'phase', '{"type":"phase","phase":"queued","state":"queued"}');
```
Retry and resume, after the lock (`$1` source attempt):
```sql
select p.archived_at from app.projects p join app.jobs j on j.project_id = p.id join app.attempts a on a.job_id = j.id where a.id = $1 and p.deleted_at is null for share of p;                                  -- none: 404
select id, job_id, attempt_no, resume_of from app.attempts where request_key = $1;                        -- $1 = Idempotency-Key
select a.job_id, a.state, a.attempt_no from app.attempts a where a.id = $1 and a.attempt_no = (select max(m.attempt_no) from app.attempts m where m.job_id = a.job_id) for update;
insert into app.attempts (job_id, attempt_no, state, seq, resume_of, request_key) values ($1, $2, 'queued', 1, $3, $4) returning id;
-- then the queued event as above
```
A replay is the attempt with that key, the source's job, `attempt_no` = source + 1 and the same kind (`resume_of` null for retry); any other use of the key is 409. An archived project is 409 for a new key. No latest row: 409. Retry: source terminal and not `succeeded`. Resume: materials, source `cancelled` with an artifact `checkpoint.bin`, else 422 `unsupported`. Cancel route: `cancelAttempt`, 202 with the snapshot; hidden attempt 404.

Snapshot reads state and `seq` in one statement. `GET /jobs` filters by `state`, `edition`, `projectId`, `studyId`. Every `AttemptSnapshot` (`GET /attempts/:aid`, job list, submit, cancel) carries `projectName`: the snapshot query joins `app.jobs` and `app.projects`.

Events: `after` = `Last-Event-ID`, else `?after`, else 0. A terminal attempt with `after >= seq` sends its terminal row and closes. Else `after > seq` sends `resync` and closes. Else send `seq > after order by seq` in pages of 500, then poll every 500 ms; `: hb` every 15 s; close after `terminal` or when the project is hidden. Frame `id: {seq}`, `event: {kind}`, `data: StreamEvent` (stored body plus `seq`, `attemptId`, `at`); `Cache-Control: no-store`.
- [ ] `jobs_test.ts`: `projectName` follows a rename; 20 concurrent submits with one key give one job; different body 409; keys of 8 and 128 characters give 202, 7, 129 and none 400; with (42001,2) held by the test, two submits are both seen waiting in `pg_locks`, and at 63 queued one gets 202; at 64 a replayed key still returns its job and a new retry is 429 `queue_length`; a recipe whose `outputBytes` exceeds free space minus 2 GiB is `disk_low`, and so is one that only fits without the queued bytes; 2 concurrent retries with one key give one attempt, 3 keys give one and two 409; retry of a non-latest or `succeeded` attempt 409; one key reused for resume or another source 409; resume of `failed`, `interrupted`, quantum, or cancelled without checkpoint 422; cancel in `finalizing` 409; retry under a deleted project 404; retry and resume on an archived project 409, an earlier key still 202.
- [ ] `events_test.ts`: 1,201 events arrive contiguous; `Last-Event-ID` wins over `?after`; reconnect while events are appended gives no gap or repeat; `after = seq + 5` is `resync` on a live attempt and the terminal frame on a terminal one; `: hb` with a short interval; deleting the project closes the stream.
- [ ] Commit `feat(api): idempotent queue routes and resumable events`
**Acceptance:** H5, H7; FR-403, FR-404, FR-406, FR-413.

### Task 14: Verify, commit, purge, sweep
**Files:** scheduler `verify,commit,purge,sweep`.
**Interfaces:** `verifyArtifacts(outDir, terminal, expect: {configSha256; action; definitionKind?}): Promise<Result<Manifest, DomainError>>`; `commit(attemptId, result: WorkerResult, deps): Promise<"committed"|"stale">`; `abandon(attemptId, deps): Promise<void>`; `purgeOne(sql): Promise<boolean>`; `sweep(sql, dataDir, now): Promise<number>`.
Order (crash points in brackets; [C01] is after the claim, [C02] after the worker exits):
1. For `succeeded` only; no row means reread, `cancelling` commits `cancelled`. [C03] follows.
```sql
update app.attempts set state = 'finalizing' where id = $1 and state = 'running' returning state;
```
2. Verify: manifest digest equals the terminal line's, schema `manifest`, names safe, every file regular by `lstat`, size and host SHA-256 equal, `config_sha256` equal, `.bsar` header dtype, shape and payload length equal to the manifest, and for `succeeded` every `requiredArtifacts` file present. Failure, here or from `placeFile`, logs `artifact_integrity_failed` and stores no artifact: it commits `failed(artifact_mismatch)`, or, when the state is `cancelling` on the first run or the rerun, `cancelled` with validity `partial`.
3. One transaction: `lockStoreShared`; `placeFile` each kept file with its verified digest and size, in digest order [C04 mid copy, C05 after some renames]; then
```sql
update app.attempts set state = $3, validity = $4, error_code = $5, wall_ms = $6, rss_peak_mib = $7, finished_at = clock_timestamp(), seq = seq + 1 where id = $1 and state = $2 returning seq;
insert into app.artifacts (attempt_id, name, kind, sha256, bytes, block_sha256, dtype, shape, payload_offset, units, validity)
values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11);
insert into app.events (attempt_id, seq, kind, body) values ($1, $2, 'terminal', $3::jsonb);
```
[C06] before commit, [C07] after it, then the work directory is removed. No row from the update: rollback, `select state from app.attempts where id = $1`; `cancelling` runs the transaction again with `$2 = 'cancelling'`, `$3 = 'cancelled'`, `$4 = 'partial'`; anything else logs `stale_commit_rejected`.

Allowed `from -> to`, and the stored validity, which is `lowerValidity(ceiling, manifest.validity)` (C4; the ceiling alone when there is no verified manifest). `$4`, every artifact row and the terminal event carry that value. Any other pair throws before SQL.

| from | to | ceiling |
|---|---|---|
| starting | failed | invalid |
| running | nonconverged | partial |
| running | failed, interrupted | invalid |
| finalizing | succeeded | accepted (so `succeeded` `partial` is legal, a drifting MD run) |
| finalizing | failed | invalid |
| cancelling | cancelled | partial (`invalid` from `abandon`) |

A `partial` run is never shown as accepted: `analyze`, `field` and comparisons refuse it (R4), and exports include it with `PARTIAL` taken from the validity, not the state.

Any other error in staging, supervise or commit (`ENOSPC`, `EACCES` and database errors included) is caught per attempt: the transaction rolls back, `reapSlot` runs, and `abandon` ends that attempt alone. If `abandon` itself fails, the scheduler exits 1 and the restart rule applies.
```sql
with dead as (update app.attempts set state = case when state = 'cancelling' then 'cancelled' else 'failed' end, validity = 'invalid', error_code = 'commit_failed',
    finished_at = clock_timestamp(), seq = seq + 1 where id = $1 and state in ('starting','running','cancelling','finalizing') returning id, seq, state)
insert into app.events (attempt_id, seq, kind, body)
select id, seq, 'terminal', jsonb_build_object('type','terminal','state',state,'validity','invalid','code','commit_failed') from dead returning attempt_id;
```
Kept files: `succeeded`, `nonconverged`, `cancelled` keep everything the manifest lists plus `manifest.json` (none if there is no manifest); `failed` keeps only `diagnostics.jsonl`.

`purgeOne`, one transaction, at start and hourly until false:
```sql
select set_config('bstudio.purge', 'on', true);
select p.id from app.projects p where p.deleted_at is not null and p.purge_at <= clock_timestamp() and not exists (select 1 from app.attempts a join app.jobs j on j.id = a.job_id
     where j.project_id = p.id and a.state in ('queued','starting','running','cancelling','finalizing')) order by p.purge_at limit 1 for update of p;
delete from app.exports where attempt_ids && (select coalesce(array_agg(a.id), '{}') from app.attempts a join app.jobs j on j.id = a.job_id where j.project_id = $1);
delete from app.comparisons where attempt_ids && (select coalesce(array_agg(a.id), '{}') from app.attempts a join app.jobs j on j.id = a.job_id where j.project_id = $1);
delete from app.events where attempt_id in (select a.id from app.attempts a join app.jobs j on j.id = a.job_id where j.project_id = $1);
delete from app.artifacts where attempt_id in (select a.id from app.attempts a join app.jobs j on j.id = a.job_id where j.project_id = $1);
delete from app.attempts where job_id in (select id from app.jobs where project_id = $1);
delete from app.jobs where project_id = $1;
delete from app.studies where project_id = $1;
delete from app.drafts where project_id = $1;
delete from app.recipe_revisions where project_id = $1;
delete from app.structure_revisions where project_id = $1;
delete from app.projects where id = $1;
```
`sweep`, one transaction, at start, hourly and after a purge; it is the only deleter of stored objects:
```sql
select pg_try_advisory_xact_lock(42001, 3);     -- false: skip this round
select sha256 from app.artifacts union select original_sha256 from app.structure_revisions where original_sha256 is not null union select sha256 from app.exports where sha256 is not null;
```
It removes every file under `objects/` not in that set and every file in `tmp/`, then commits. Files under `imports/` older than 24 h are removed too.
- [ ] `verify_test.ts`, one edit per case, each `artifact_mismatch` with no artifact row: manifest digest, schema, `config_sha256`, `.bsar` dtype, shape and payload length, size, artifact digest, `../` name, symlink (F7), FIFO, a missing required file (`action = 'md'` on a probe run).
- [ ] `commit_test.ts`: a probe run commits and Python `hashlib` agrees with every digest; kept files by state (failed, nonconverged, cancelled, each with and without a manifest) are the exact names; a bad digest with a pending cancel is `cancelled` `partial`; a file edited at C04 is `artifact_mismatch`; a manifest edited to `validity: partial` (terminal digest updated) commits `succeeded` `partial` on attempt, artifacts and event, and `validateRecipe` refuses it as `analyze` input; data on `/small` and `objects` replaced by a file end `commit_failed` (`cancelled` if pending) while the other slot succeeds; `commit` on an `interrupted` attempt is `"stale"`, logged, no artifacts, row unchanged; two identical runs share one file.
- [ ] `commit_test.ts`, state: cancel accepted while the worker ends `succeeded`, `nonconverged`, `failed` or killed gives `cancelled`; 200 random-order cancel-against-commit races never follow a 202 with `succeeded`, after both forced orders are shown to work; every pair outside the table is refused; `sql_matches_reducer`: cancel, restart and each commit outcome applied to a real row in every state ends where `reduceAttempt` says.
- [ ] `purge_test.ts`: a project not deleted, and one with `purge_at` in an hour, survive and `purgeOne` is false; a project with every child kind is removed while another project's comparison, export and shared file survive; two due projects need two calls; a live attempt blocks; with a pool of one, deleting a revision afterwards is 55000. Both race orders are forced: an uncommitted restore (made before `purge_at`, committed after) makes a concurrent purge skip the project; a purge held at a child row the test has locked makes restore give 409 and retry 404, each seen waiting in `pg_locks`.
- [ ] `sweep_test.ts`: seeded artifact, original, export ZIP, orphan, `tmp/` file and imports aged 23:59 and 24:01 leave the exact surviving set and count; a held shared lock makes the round skip; during 200 commits some rounds run and some skip, planted orphans disappear and no referenced file is lost.
- [ ] Commit `feat(scheduler): verified artifact commit, purge and sweep`
**Acceptance:** H3, H6, F7; FR-407, FR-410.

### Task 15: Artifact routes
**Files:** `routes/artifacts.ts`.
`GET /attempts/:aid/artifacts` returns manifest, stored config and artifact rows. `GET /artifacts/:id/data?offset&count` counts rows of dimension 0 for `.bsar` and bytes otherwise; more than 8,388,608 bytes is 413, out of range 400; headers `X-Bsim-Dtype`, `X-Bsim-Shape`, `X-Bsim-Offset`, `ETag` = sha256. Both are 404 for a hidden project. On `integrity`: 500, log, and
```sql
update app.artifacts set corrupt_at = coalesce(corrupt_at, clock_timestamp()) where sha256 = $1;
```
- [ ] Tests: first, last and block-crossing ranges equal the file bytes; 8,388,608 bytes pass, one row more is 413; out of range 400; hidden project 404; F1 with the health count.
- [ ] Commit `feat(api): verified range reads`
**Acceptance:** F1; FR-408.

### Task 16: Studies and comparisons
**Files:** `routes/studies.ts` (both, with GET by id).
A study is one transaction: queue lock; project row `for share`; replay by key (same hash returns it, else 409); `planStudy`; then
```sql
insert into app.studies (project_id, kind, plan, idempotency_key, request_sha256) values ($1,$2,$3::jsonb,$4,$5) returning id;
```
and per point the structure and recipe inserts and `submitJob` with key `study:{studyId}:{index}`. The queue check counts all points at once. `GET` returns each point with its latest attempt. A comparison locks its projects and requires all attempts found, then stores the computed response:
```sql
select a.id from app.projects p join app.jobs j on j.project_id = p.id join app.attempts a on a.job_id = j.id where a.id = any($1::uuid[]) and p.deleted_at is null order by p.id for share of p;
insert into app.comparisons (attempt_ids, result) values ($1::uuid[], $2::jsonb) returning id;
```
`GET /comparisons/:id` is 404 when any of its attempts is in a deleted project.
- [ ] Tests: with 62 queued, a 3-point study adds no study, structure, recipe, job or attempt; replay returns the same ids, another body 409; GET equals the POST body; a retried point shows the new attempt; a partial run is refused, two accepted ones compare.
- [ ] Commit `feat(api): atomic studies and checked comparisons`
**Acceptance:** H7; FR-409.

### Task 17: Exports
**Files:** `routes/exports.ts`, scheduler `charts,exporter`.
**Interfaces:** `renderSvg(spec, points): string`; `runExport(id, deps)`.
Chart rendering uses `echarts/core` with `LineChart`, `GridComponent`, `TitleComponent`, `SVGRenderer`; `echarts.init(null, null, {renderer: "svg", ssr: true, width: 800, height: 480})`, `animation: false`, value axes (`log` when `spec.log`), `showSymbol: false`, line colour `#1f77b4`, `renderToSVGString()`, `dispose()`.

`POST` (with `Idempotency-Key`) checks projects as a comparison does, requires every attempt terminal, and runs `planExport`, so an export over 2 GiB is 413 before anything is written. The exporter never holds a whole series: it reads artifacts in 4 MiB verified blocks, writes CSV rows as it reads, and keeps only the picked chart rows. A key that returns no row is looked up: same request hash replays the export, else 409. The scheduler runs one export at a time:
```sql
insert into app.exports (attempt_ids, idempotency_key, request_sha256) values ($1::uuid[], $2, $3) on conflict (idempotency_key) do nothing returning id;
select id, request_sha256 from app.exports where idempotency_key = $1;
update app.exports set state = case when attempts >= 3 then 'failed' else 'queued' end, error_code = case when attempts >= 3 then 'attempts_exhausted' end where state = 'running';     -- at start
update app.exports set state = 'running', attempts = attempts + 1 where id = (select id from app.exports where state = 'queued' order by created_at, id limit 1 for update skip locked) returning id, attempt_ids;
update app.exports set state = 'succeeded', sha256 = $2, bytes = $3, expires_at = clock_timestamp() + interval '24 hours', error_code = null
 where id = $1 and state = 'running';                       -- in the export transaction below
update app.exports set state = case when attempts >= 3 then 'failed' else 'queued' end, error_code = $2 where id = $1 and state = 'running';
update app.exports set state = 'expired', sha256 = null, bytes = null where state = 'succeeded' and expires_at <= clock_timestamp();  -- hourly
```
The export transaction is: begin, `lockStoreShared`, stream the ZIP with `fflate` to `tmp/`, `placeFile`, the `succeeded` update, commit; the lock is taken first so the sweep cannot empty `tmp/` under it. Layout `attempt-{id}/`: `config.json`, `manifest.json`, artifacts, `thermo.csv` or `scf_trace.csv` (shortest round-trip f64, units in the header), `charts/{name}.svg` with `charts/{name}.json` (spec and exact points), `report.md` (title, method, units, validity on the first line, summary, limitations, chart links), `input/original` (only `input/original.sha256` when redistribution is `restricted`); root `citations.txt` (reference citations for the digest; basis name, version, source), `checksums.sha256`, `REPLAY.md` (engine version, worker digest, the exact C2 request line and command). Download verifies the whole file, then streams; it is 404 unless `state = 'succeeded' and expires_at > clock_timestamp()` and no project is hidden.
- [ ] Tests: the ZIP's entry list equals a literal list and `checksums.sha256` covers every other entry (checked with Python `zipfile`); the key lines of `report.md` (first line `PARTIAL` for a partial run), `citations.txt` and `REPLAY.md`; original bytes present, restricted only the hash; CSV equals `.bsar` doubles bit for bit; a 20,000-row series prints `shown 5000 of 20000` and its CSV has 20,000 rows; Python reads each `.bsar` with `struct` and `charts/{name}.json` equals the columns at the stated indices; the SVG path with `stroke="#1f77b4"` has one vertex per finite point, affine in the values (log10 on log axes) within 0.51 px; a mutated point fails both (F10).
- [ ] Tests: one key twice gives one export, another body 409; a running attempt is refused; a huge seeded `bytes` is 413 with no row; a corrupt artifact ends `failed` with `error_code` after 3 tries, as does an exporter killed three times; `succeeded` past `expires_at` is 404 before the hourly update; a hidden export is 404; an expired file is swept; a sweep started mid-stream skips its round.
- [ ] Commit `feat(platform): checksummed export packages with charts`
**Acceptance:** F10; FR-412.

### Task 18: Wiring, crash and race proofs, evidence
**Files:** both `main.ts`, scheduler `maintenance.ts` (`runOnce(deps)`: purge until false, expire exports, sweep) with `maintenance_test.ts`, scheduler `crash.ts`, `tests/backend/{crash,race,flow,api_load}_test.ts`, `specs/requirements/04.yaml`, `release/evidence/04/`.
`main.ts` of the API: config, migrate, load references, serve with all mounts. Scheduler: Task 9 start-up, claim loop, supervise then commit per slot, export loop, `runOnce` at start and hourly. `crash.ts` exports `type Checkpoint = (p: "C01"|..|"C07") => void`; `main.ts` passes a no-op; `tests/backend/crash-main.ts` passes one that calls `Deno.exit(137)` at `CRASH_AT` on the n-th hit, so production code has no switch.
- [ ] `flow_test.ts`: both processes, the scheduler started before the API migrates; import, seeded probe recipe, submit, events, data, export; an `analyze` recipe on a `partial` run is 422 `input_not_accepted`; 100 purge-against-restore-and-retry races through the routes leave a whole project or none; every mutation route with a foreign `Origin` is 403 with unchanged row counts, and every route taking a project-owned id is 404 for a deleted project (a route without a case fails); `resume_ok`: resume of a cancelled probe run has `resume_of`, gets `previous` and succeeds; 20 cancels of held runs each answer within 1 s, exit within 5 s and end `cancelled` (H1); with slots 1, then 2, the most live attempts sampled equals the slots; both processes exit non-zero on bad configuration.
- [ ] `maintenance_test.ts`: one `runOnce` purges all due projects, expires exports and then sweeps their files.
- [ ] `crash_test.ts`: 100 seeded (point, n) pairs, each point at least 10 times, `n` in 1..3, seed printed; each trial queues 3 attempts for one slot; assert the crashing process exited 137, restart a normal scheduler; the attempt that was crashed is `interrupted` for C01-C06 and `succeeded` for C07, the other two are `succeeded`, each job has one attempt, every file is present and hashes right, the work directory is empty and after a sweep no object is unreferenced.
- [ ] `race_test.ts`: second process exits 3; 50 queued attempts run once each with 2 slots, one terminal event each; `SIGKILL` of the scheduler mid-run (F6); Postgres restart mid-run: scheduler exits 1, restart gives a terminal state, never a false success; a failing `abandon` exits 1.
- [ ] `api_load_test.ts`: 1,000 stored attempts, one held run, 200 requests per metadata route, p95 <= 300 ms.
- [ ] Run F1-F10; save `gates.json` (A04, A05, A06, A22, A24 rows, C6 evidence shape) with logs.
- [ ] `python3 tools/ci.py coverage --plan 04` exits 0; `python3 tools/mutate.py --critical <the critical files> --out release/evidence/04/mutation.json` exits 0; `python3 tools/check_tests.py --plan 04` passes.
- [ ] `python3 tools/ci.py all`; commit `test(backend): crash, race and flow proofs`; one reviewer reads the whole branch before Evint is asked to merge.
**Acceptance:** H1-H7.

# Part 2: test specification
Test names and assertions are in the tasks. Helpers in `tests/backend/helpers/`:

- `world.ts`: `makeWorld()` migrates a database named after the test file, makes temp data and work directories and an `engines.json`; `seedProbeRecipe({holdMs, finish, wallLimitS?, outputBytes?, action = "probe"})` inserts project, structure and recipe rows; `seedResult(files)` inserts a finished attempt whose `.bsar` files it writes and places; `runScheduler()` starts the real process.
- `client.ts`: `fetch` with correct `Host` and `Origin`, and `raw(request)` over TCP for guard cases.
- `logs.ts`: `captureLogs()`, `assertEvent(name, fields)`, `assertNoSecrets(lines, markers)`.

| Requirement | Test |
|---|---|
| M/Q-S01, S02 | `routes/projects_test.ts`, `routes/structures_test.ts` |
| M/Q-S04, S09 | `routes/jobs_test.ts`, `commit_test.ts`, `crash_test.ts`, `routes/drafts_test.ts` |
| M/Q-S11, S12 | `guard_test.ts`, `supervisor_test.ts`, `flow_test.ts` (log redaction) |
| M/Q-S21, S22 | `routes/events_test.ts`, `race_test.ts`, `limits_test.ts` |

Route tests also assert that each response has exactly the keys of its `packages/contracts/fixtures/api/*.json` fixture.
