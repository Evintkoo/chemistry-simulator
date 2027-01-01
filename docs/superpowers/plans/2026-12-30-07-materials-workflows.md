# Materials Workflows Implementation Plan

Part 1: the materials edition (M-D01 to M-D08) composed from plan 05 components and the plan 04 API, run against the real `bmat` worker. Part 2: test specification.

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development or superpowers:executing-plans. Steps use `- [ ]` checkboxes. Read [00 program](2026-12-30-00-program.md), the Interfaces of plans 02, 04, 05 and 06, and MAT 1.1 to 1.5, B02 (DM table), DM1 to DM5, 4.1, 4.2 first.

**Goal:** The user completes each materials workflow in the browser at `localhost`, and every scientific number shown equals what an independent reader finds in the raw artifact.

**Architecture:** One `EditionModule` at `apps/web/src/editions/materials/`, found by plan 05's registry: pure `model/` functions, typed `ui/` components (`DS-DM*`) and route-bound `pages/`. Each workflow adds one file under `features/` that the module discovers, so workflows never edit a shared file. Controls are enabled by the same `domain-core` rules the API runs. The engine computes science; the browser reads arrays, measures geometry and draws.

**Tech Stack:** program table and plan 05 pins. No package is added.

**Spec:** MAT 1.1 to 1.5, B02, DM1 to DM5, 4.1, 4.2. Gates: M-A17 to M-A20 and the browser side of M-S02, S03, S05 to S08, S14, S17.

**Status:** 📋 PLANNED

## What the operator does

1. Confirms the preflight gate (about 10 minutes).
2. Hands this plan to an agent. No input during the run.
3. At the end, on the stack at `http://localhost:8087`: starts the materials tutorial (256-atom FCC, NVE), scrubs the trajectory, computes RDF, exports. Under 10 minutes.
4. Reads `release/evidence/07/gates.json`: one row per gate with status, observed value, target and commit.

## Logging and debugging

The program and plan 05 rules apply. No new server event. Added to plan 05's in-memory client log (`api.log`, same field allowlist and cap):

| Event | Level | Emitter | Fields | Rate |
|---|---|---|---|---|
| `client_input_rejected` | debug | materials forms | code, route | per rejected submit |
| `client_figure_exported` | debug | chart and viewport | code (`png`, `csv`), route | per download |

Each has a test asserting the exact field set. No coordinate or filename is logged. Runbook for "the number looks wrong": take the attempt ID from the provenance panel, copy its files with `stack.py cp` (digests are in the panel), read them with `tests/integration/py/bsim_read.py`, compare with the screen.

## Scope

In: DS-DM01 to DM08; the materials `EditionModule`; the pages `structure`, `experiments/new`, `studies/:sid`, `reference`; run views; compare content; the 256-atom starter, tutorial and model-limit text; bundled examples; rows built from real `bmat verify` runs in tests (program C6: plan 09 generates the shipped file); figure export; `docs/user/materials`; browser proofs in `tests/e2e/materials`.

Out: the quantum edition (plan 08, no shared file); shared components, shell, projects, queue, export and compare shells, draft autosave and Resume (plan 05, used as they are); API, queue, storage, export ZIP (plan 04); the engine (plan 02); the full stack and shared test helpers (plan 06); images, compose, performance, usability study (plan 09).

Removed by the local scope: roles, sign-in, workspaces, staging, image digests, signed-out read-only examples.

Model limits shown to the user: single-species reduced-unit Lennard-Jones; no claim about argon, ruby or any real material.

## Stack and versions

Program table and plan 05 "Stack and versions" apply. Read current docs (context7 or installed types) before using a library.

## Gaps this plan closes

| Gap after plans 01 to 06 | Closed by |
|---|---|
| No materials `EditionModule`; run and compare shells show only generic views | Task 2 |
| No way to build, import or edit a structure | Task 3 |
| No model form, starter, studies or reference page | Tasks 4, 7 to 9, 12 |
| No trajectory view or analysis | Tasks 5, 6 |
| No proof that screen numbers equal artifact numbers | every scenario |

## Alternatives considered

| Choice | Alternative | Why this one |
|---|---|---|
| `features/*.tsx` discovered by glob | One `index.ts` listing every view | Five workflows would edit one file |
| Sweep mean and interval from plan 04's `replicate`, labelled "platform statistic" with N (D19) | New engine `analyze` definition | D19: replicas span several attempts, so no run owns the statistic. The test recomputes it in Python |
| UI calls the same `domain-core` rules as the API | Separate browser form schema | Two rule sets drift |
| Bundled examples are input files under `examples/materials` | Committed example results | Results belong to a build; the user makes them in one click |
| Tests turn real `bmat verify --json` lines into rows | A materials references script | Program C6: plan 09's `release_references.py` alone generates the shipped file |

## Risks

| Risk | Handling | Pinned by |
|---|---|---|
| UI, API and worker rules differ | one `domain-core` path; parity table through all three | `tests/e2e/materials/parity.spec.ts` |
| Unwrap or minimum image wrong but plausible | pure functions with plan 02's P1 tie rule; Python oracle | `geometry.test.ts`, `trajectory.spec.ts` |
| MC shown with time or diffusion | controls not rendered; API refuses | `results.spec.ts` |
| Partial or nonconverged number looks accepted | `ValidityBadge` on every value; studies and compare exclude | every scenario |
| A workflow is silently missing from the module | `complete()` guard on the real module | `feature.test.ts` |
| Materials code leaks into the initial bundle | features import only types, `react` and lazy imports | plan 05 `check_bundle.py`, Task 13 |

## Coverage and hard-to-reach code

Counted: every source file under `apps/web/src/editions/materials/` (Vitest unit and browser projects with v8 coverage) and `tests/e2e/materials/{oracle,gates}.py` (`coverage.py`, branches and subprocesses). Browser journeys do not count; they prove wiring only. `python3 tools/ci.py coverage --plan 07` reports 100% of lines, branches and functions.

| Hard to reach | How the test gets there |
|---|---|
| Success branch of a multi-call action or dependent read | Each materials flow is a pure `Flow` (plan 05 `app/flow.ts`), tested with literal `Reply` values; the action that runs it with `runFlow` and `perform` is called against a dead port |
| Page code | A page only binds `useFlow` (plan 05 `app/useFlow.ts`), a pure state function, an exported `…Actions(api, navigate)` and a view; tests call each action once against plan 05's `testServer` with a schema-checked reply (asserting the recorded request and the exact `navigate` arguments) and once against a dead port (error shown, `navigate` not called) |
| Playback on a hidden page | `nextFrame` is pure; `usePlayback` takes `isHidden()` and the test dispatches `visibilitychange` |
| Lazy imports in `features/*.tsx` | Each feature test renders every component it registers |
| `gates.py` without Playwright | `main(argv, commands)` takes the commands to run; tests pass real small processes that write reports |

Mutation check, critical files: `model/{geometry,units,recipes,latticeForm,ljForm,trajectory,thermo,analysis,sweep,vacancy,reference,compare}.ts`, `starter.ts`, `oracle.py`, `gates.py`. `specs/coverage/07.yaml`: no rows expected.

## Requirements

- **FR-1** Every M-D requirement MUST be completable by keyboard and with WebGL disabled.
- **FR-2** Every displayed scientific value MUST come from an artifact of the named attempt and carry its unit and validity; a platform statistic MUST be labelled as such.
- **FR-3** A control that the engine or API would refuse MUST be absent or disabled with the reason; form, API and worker MUST reject the same inputs of the parity table.
- **FR-4** MC views MUST show move counts and MUST NOT show time, velocity, momentum, kinetic energy, MSD or diffusion.
- **FR-5** The MC recipe MUST send `neighbors.kind = "direct"`.
- **FR-6** An unavailable quantity MUST show "Not available" with the reason from the manifest or rule, never a number or an empty chart.
- **FR-7** Study views MUST show every point with its state; points not `succeeded` and `accepted` MUST be gaps, counted and excluded from statistics.
- **FR-8** Every chart MUST offer CSV and PNG and every viewport PNG; file names carry the attempt ID, never a project name.
- **FR-9** Model limits MUST be visible on designer, run and compare pages, and manifest `limitations` MUST be shown verbatim.
- **FR-10** The reference page MUST show only loaded verification results, with `not_run` shown as not run.
- **NFR-1** The plan 05 initial bundle limit MUST hold and the CSP MUST gain no allowance.
- **NFR-2** A displayed value MUST equal the raw value at full precision in the element's `data-value` (`String(v)`; in plan 05 tables, the cell `title`); shown text MAY round to 6 significant digits.
- **NFR-3** The starter journey MUST complete in under 10 minutes of scripted browser time.
- **NFR-4** Each `materials-*` step MUST finish within 1200 s on the reference laptop.

## Acceptance: hypotheses and proofs

| ID | Hypothesis | Experiment and observable | Falsified if |
|---|---|---|---|
| H1 | Screen numbers are artifact numbers | each scenario compares `data-value` with `bsim_read.py` and stored rows | any mismatch in a double |
| H2 | Form, API and worker reject the same inputs | parity table of Task 13 | one input accepted by any and refused by another |
| H3 | Trajectory geometry is right (M-A17) | first, middle, last frame, wrap, unwrap, minimum image against Python | position differs at all, or distance off by > 1e-12 relative |
| H4 | Analysis is right and MC stays timeless (M-A18) | RDF recomputed in Python; MC pages searched for time and diffusion | RDF bin off by > 1e-10, or any time or diffusion value on an MC page |
| H5 | Vacancy energy is right (M-A19) | formula and LJ sum recomputed in Python | > 1e-9 difference, or a result from nonconverged or mismatched input |
| H6 | Sweep is honest (M-A20) | 2x2x2 with one killed point, duplicate submit | not 8 attempts, a duplicate study, a hidden failure, statistic off by > 1e-12 relative |
| H7 | A run can be replayed and repeated (M-S08) | export, run `REPLAY.md`, submit again | replayed array bytes differ, or repeated summary off by > 1e-10 |
| H8 | A new user path exists | starter journey by script | a step needs a command line, or > 10 minutes |

| Given | When | Then | Req | Test |
|---|---|---|---|---|
| FCC 4x4x4 at density 0.8 | wizard commits | 256 atoms, edge `cbrt(320)` | M-D01 | `structure.spec.ts` |
| MC chosen | form renders | "Moves" field, no timestep field | FR-4 | `designer.spec.ts` |
| `relax` point nonconverged | vacancy study | formation disabled with reason | M-D06 | `vacancy.spec.ts` |
| reference expectation altered | references reloaded, submit | `fail` row, submit refused | FR-10 | `reference.spec.ts` |

### Fault-injection matrix

| ID | One change | Expected |
|---|---|---|
| F1 | Flip one byte of a stored `positions.bsar` | data route 500 `integrity`, viewport error, `client_artifact_rejected`, no frame |
| F2 | `Math.round` for `roundTiesEven` in `minImage` | `geometry.test.ts` tie case fails |
| F3 | Drop `image * L` in `unwrap` | `trajectory.spec.ts` fails |
| F4 | Render the MSD panel for MC | `results.spec.ts` fails |
| F5 | Alter one expected NIST value, reload references | row `fail`; submit 422 `unsupported` |
| F6 | Kill one sweep worker | "1 interrupted"; that cell uses one run and shows no interval |
| F7 | Remove `features/sweep.tsx` | `feature.test.ts` completeness fails |
| F8 | Swap the potential and kinetic columns in `thermoTable` | `simulate.spec.ts` and `thermo.test.ts` fail |

## Execution contract: one shot, nothing left open

The program contract applies. Added:
- A scenario that cannot pass because an earlier plan behaves differently stops the run: record the difference and report it. Never loosen an assertion. Plan 07 edits no file outside its paths.
- No page ships a disabled "coming soon" control, stub view or placeholder text.
- By design: sweep statistics are platform statistics (D19); no covalent bonds are drawn.
- Proof logs go to `release/evidence/07/`.

## Preflight gate

Print one result per line; if any fails, stop with the list.

| Needed | Check |
|---|---|
| Plans 01 to 06 merged | `release/evidence/{02,04,05,06}/` gate files have no `fail` row; `python3 tools/ci.py guard` passes |
| Plan 06 helpers | every row of "Consumes" from plan 06 exists with that signature, including `engineExec` and `setReferences`; `stack("sql", …)` prints tuples only |
| Client methods | the built `Api` type of `@bstudio/web-client` has a method for each route this plan calls; its names are used as they are |
| Reference fixtures | `fixtures/reference/materials/{lammps,nist}` present |
| Stack, browsers, machine | `docker info` answers; Playwright browsers installed; load below 10; 10 GB free |

## Global Constraints

Program and plan 05 constraints apply; every task follows plan 00 "Review of every task" and "Coverage and test quality". Also: `editions/materials` imports no other edition; `model/` imports only `contracts`, `domain-core` and other `model/` files; `ui/` never fetches; organisms take view models and intents; `index.ts` and `features/*.tsx` are in the initial bundle, so they import only types, `react`, `content.ts` and lazy modules; three and ECharts load only through lazy routes; every browser run goes through `python3 tools/heavy.py --`.

## Review Focus

1. Any number on screen computed in the browser without a label, or taken from the wrong artifact, column or frame.
2. Parity: an input the form allows and the API or worker refuses, or the reverse.
3. MC and nonconverged paths: a hidden time axis, diffusion value or formation energy.
4. Study gaps and exclusion counts after retry: stale points, double counting.
5. Python oracles that reuse the code under test instead of the written formula.

## Decisions (all settled)

| # | Decision |
|---|---|
| E1 | Code lives in `editions/materials/{features,model,ui,pages}`; every component in `ui/` has a `DS-DM*` story (page views are `DS-DM08`, since Storybook globs only `ui/`) |
| E2 | Starter NVE: FCC 4x4x4, density 0.8, T 1.2, `dt` 0.002, 10,000 steps, warmup 2,000, thermo stride 10, trajectory stride 50 (160 frames), force_shift 2.5, Verlet skin 0.3, seed 1. Starter MC: same structure, `mc_nvt` T 1.2, 200,000 moves, warmup 50,000, stride 256 / 2560, `initial_step` 0.1, tuned, direct. Starter relax: force 1e-6, energy 1e-10, 5000 steps. All three use `memoryMib` 1024, because the shipped 8 GB setup accepts at most 1792 |
| E3 | Minimum image is `d - L*roundTiesEven(d/L)` (plan 02 P1) |
| E4 | (D19) Replicate interval is `replicate()` from `@bstudio/domain-core/study`; n = 1 shows no interval |
| E5 | The reference page passes `replay: null`; replay is the export of any run (`REPLAY.md`), proved by M-S08 |
| E6 | Vacancy study starts from the designer panel with a removed-atom ID; no state passes between pages through the URL |

## File Structure

Mirror rule: each `.ts`/`.tsx` under `apps/web` has its `.test.ts(x)` (`index.ts`, stories exempt); each `ui/*.tsx` has `.stories.tsx`.

```text
apps/web/src/editions/materials/
  index.ts  feature.ts  content.ts  starter.ts
  features/{structure,designer,trajectory,results,sweep,vacancy,reference,compare}.tsx
  model/{geometry,units,recipes,latticeForm,templates,ljForm,trajectory,thermo,analysis,sweep,vacancy,reference,compare}.ts
  ui/{Scalar,LatticeParameters,PeriodicCellEditor,LJRecipeForm,TrajectoryScrubber,TrajectoryViewport,
      ThermoResultsPanel,AnalysisPanel,SweepForm,SweepMatrix,VacancyForm,VacancyCompare,
      MaterialsEditorView,MaterialsDesignerView,MaterialsStudyView,MaterialsReferenceView,MaterialsCompareView}.tsx
  pages/{Structure,Designer,TrajectoryView,ResultsView,Study,SweepPanel,SweepStudy,VacancyPanel,VacancyStudy,RelaxView,Reference,CompareContent}.tsx
tests/e2e/materials/{materials.config.ts,world.ts,references.ts,oracle.py,test_oracle.py,test_steps.py,gates.py,test_gates.py,ci.steps.json,fixtures/*,*.spec.ts}
examples/materials/{starter-nve.json,starter-mc.json,two-particle.extxyz,two-particle.json}
docs/user/materials/{tutorial,model-limits,reference,reproducibility}.md
specs/requirements/07.yaml  release/evidence/07/  architecture/adr/07-*.md
```

## Parallel groups

Tasks in one group touch different files. A group starts when the groups it waits for are committed. Every browser scenario starts and stops the plan 07 stack inside one `heavy.py` run, so parallel agents never share a live stack.

| Group | Tasks | Files owned (under `editions/materials/` unless a full path) | Waits for |
|---|---|---|---|
| G1 | 1 | `tests/e2e/materials/{materials.config.ts,world.ts,oracle.py,test_oracle.py,ci.steps.json,smoke.spec.ts}` | plan 06 |
| G1 | 2 | `index.ts`, `feature.ts`, `content.ts`, `model/{geometry,units,recipes}`, `ui/Scalar`, `pages/Study` | plan 06 |
| G2 | 3 | `features/structure.tsx`, `model/latticeForm`, `ui/{LatticeParameters,PeriodicCellEditor,MaterialsEditorView}`, `pages/Structure`, `structure.spec.ts`, `fixtures/` | G1 |
| G2 | 4 | `features/designer.tsx`, `starter.ts`, `model/{templates,ljForm}`, `ui/{LJRecipeForm,MaterialsDesignerView}`, `pages/Designer`, `designer.spec.ts`, `examples/materials/starter-{nve,mc}.json` | G1 |
| G3 | 5 trajectory | `features/trajectory.tsx`, `model/trajectory`, `ui/{TrajectoryScrubber,TrajectoryViewport}`, `pages/TrajectoryView`, `trajectory.spec.ts` | G2 |
| G3 | 6 thermodynamics | `features/results.tsx`, `model/{thermo,analysis}`, `ui/{ThermoResultsPanel,AnalysisPanel}`, `pages/ResultsView`, `{simulate,results}.spec.ts` | G2 |
| G3 | 7 sweep | `features/sweep.tsx`, `model/sweep`, `ui/{SweepForm,SweepMatrix,MaterialsStudyView}`, `pages/{SweepPanel,SweepStudy}`, `sweep.spec.ts` | G2 |
| G3 | 8 vacancy | `features/vacancy.tsx`, `model/vacancy`, `ui/{VacancyForm,VacancyCompare}`, `pages/{VacancyPanel,VacancyStudy,RelaxView}`, `vacancy.spec.ts` | G2 |
| G3 | 9 reference | `features/reference.tsx`, `model/reference`, `ui/MaterialsReferenceView`, `pages/Reference`, `reference.spec.ts`, `tests/e2e/materials/references.ts`, `examples/materials/two-particle.*` | G2 |
| G3 | 11 replay | `replay.spec.ts` | G2 |
| G4 | 10 compare | `features/compare.tsx`, `model/compare`, `ui/MaterialsCompareView`, `pages/CompareContent`, `compare.spec.ts` | 6 |
| G4 | 12 tutorial | `docs/user/materials/*`, `journey.spec.ts` | G3 |
| G5 | 13 | `parity.spec.ts`, `a11y.spec.ts`, `gates.py`, `test_gates.py`, `specs/requirements/07.yaml`, `release/evidence/07/` | G4 |

Longest chain: 2 -> 4 -> 6 -> 10 -> 13 (five tasks).

## Consumes

Names are used as written; a missing or different one stops the run at preflight.

| From | Used |
|---|---|
| 05 registry | `EditionModule`, `Starter`, `LiveRun`; `app/providers.tsx` (`useApi`, `useArtifactClient`, `useCapabilities`, `useConnectivity`); `app/editionKit.ts` (`gateAction`, `gateIssues`, `figureName`, `download`); `useServerDraft`, `draftReducer` |
| 05 `app/flow.ts`, `app/useFlow.ts` | `Flow`, `Effect`, `Reply`, `perform`, `runFlow`, `useFlow`. A call is named as the `Api` method (`retryAttempt` for retry) or `rows`; a failed artifact read is an `ApiError` |
| 05 components | `StructureEditor`, `FileDropzone`, `Viewport`, `SelectionMeasurement`, `ScientificChart`, `ResultsTable`, `toCsv`, `MetricValue`, `ValidityBadge`, `ResourceEstimateCard`, `ReferencePanel`, `ScientificStudyPanel`, `DomainInspector` |
| 05 libraries | the edition reads and writes URL search keys with `useSearch({strict:false})` and `useNavigate`; the run shell keeps keys returned by `parseRunExtras` |
| 04 | `@bstudio/domain-core/structure` (`buildLattice`, `validateStructure`), `/recipe` (`validateRecipe`, `estimateResources`), `/study` (`planStudy`, `replicate`) |
| 02 | `bmat build`, `validate`, `verify --suite lj-nist --json --worker-digest`, `worker`; C3 artifacts; summary names of plan 02 Tasks 12 to 15 |
| 06 `helpers/playwright.ts` | `stackConfig({plan: 7, testDir, browsers})` (starts the stack, `down --reset` at the end; `BSTUDIO_BASE_URL` and `BSTUDIO_COMPOSE_PROJECT` point it at a running one) |
| 06 `helpers/stack.ts` | `baseUrl`, `stack(...args)` for `stack.py` `kill worker`, `corrupt <sha256>`, `cp <sha256> <dest>`, `sql "<query>"`, `logs` |
| 06 `helpers/api.ts` | `api()`, `newProject`, `submit`, `settle`, `stored(attemptId, dir)` (files copied from the volume, not through the API), `read(file)` (runs `py/bsim_read.py`: `{header, payload}`); worker digest is `editions[materials].workerDigest` of capabilities through `api()` |
| 06 `helpers/{page,examples}.ts` | `watchPage`, `expectAccessible`, `openRun`, `waitForState`, `seedExamples()` |
| 06 `helpers/stack.ts` | `engineExec(argv: readonly string[], o?: { stdin?: string; put?: Record<string, string>; get?: Record<string, string> }): Promise<{ code: number; stdout: string }>`, backed by `stack.py exec --plan NN [--put NAME=PATH] [--get NAME=PATH] -- ARGV`: in `engine`, a fresh temporary working directory, `put` files or directories copied in, stdin forwarded, `get` copied out, a non-zero exit returned and not thrown |
| 06 `helpers/stack.ts` | `setReferences(file: string \| null): Promise<void>`, backed by `stack.py references <file\|none> --plan NN`: restarts `app` with that `BSTUDIO_REFERENCES_FILE` and returns when ready |

## Tasks

Commands run from the repo root. `*.test.ts` runs in Node, `*.test.tsx` in the browser project. `unit P` = `pnpm exec vitest run -c tests/web/vitest.config.ts --project unit P`. `browser P` = `python3 tools/heavy.py -- pnpm exec vitest run -c tests/web/vitest.config.ts --project browser P` (stories: `--project storybook-light --project storybook-dark`). `e2e S` = `python3 tools/heavy.py -- pnpm exec playwright test -c tests/e2e/materials/materials.config.ts --project=chromium S`. Spec files are under `tests/e2e/materials/`. Every scenario uses the real stack and creates its own project.

### Task 1: Browser harness and Python oracle

**Files:** Create `tests/e2e/materials/{materials.config.ts,test_steps.py,world.ts,oracle.py,test_oracle.py,ci.steps.json,smoke.spec.ts}`.

**Interfaces:** Consumes the plan 06 helpers. Produces
```ts
// materials.config.ts  (not named playwright.config.ts, so ci.py runs it only through the steps below);
//   reads only BSTUDIO_BASE_URL and BSTUDIO_COMPOSE_PROJECT (through stackConfig and the helpers);
//   stackConfig({ plan: 7, testDir: ".", browsers: ["chromium","firefox","webkit"] }); firefox and webkit match only journey and trajectory;
//   grepInvert /@shipped/ on the plan 07 stack, /@dev-stack/ when BSTUDIO_BASE_URL is set
// world.ts
function seedStructure(pid: string, lattice?: { kind: "sc"|"bcc"|"fcc"; cells: [number,number,number]; density: number }): Promise<string>; // newProject and buildLattice, through api()
function oracle<T>(...args: string[]): Promise<T>;
const raw: {                                              // never through the artifact API
  manifest(aid): Promise<ResultManifest>; summary(aid): Promise<ResultManifest["summary"]>;   // manifest.json from stored()
  rows(aid, artifact, offset?, count?): Promise<{ dtype: ArrayDtype; shape: number[]; values: number[] }>;  // stored() + read(), payload decoded by dtype
  config(aid): Promise<RunConfig>;                         // stack("sql"): recipe_revisions.config of the attempt's job
  structure(revisionId): Promise<CanonicalStructure>;      // stack("sql"): structure_revisions.canonical
  jobs(pid): Promise<{ jobs: number; attempts: { id: string; state: AttemptState; configSha256: string }[] }>; // stack("sql")
  corrupt(aid, artifact): Promise<void> };                 // stack("corrupt", sha256)
function shown(l: Locator): Promise<number>;  // data-value (or cell title); fails without a unit and a validity label in its row or panel
function noText(page: Page, pattern: RegExp): Promise<void>;               // main content, aria-label and title
const webglOff: { args: ["--disable-webgl", "--disable-webgl2"] };
```
`oracle.py`: `lj_total(positions, cell, rc, mode)` (MAT 3.2, direct double loop, `round()` minimum image), `rdf(frames, cell, bins, r_max)` with `g[k] = 2 h V / (F N (N-1) (4 pi/3)((k+1)^3-k^3) dr^3)`, `periodic_distance(a, b, cell)` (27 images); CLI prints JSON. It imports nothing from the repo. `ci.steps.json` adds a `unit` step running `uv run pytest tests/e2e/materials`, and the browser suite as separate `e2e` steps (`heavy: true`, `stack: true`), each `pnpm exec playwright test -c tests/e2e/materials/materials.config.ts`, each starting its own stack, each within the 1200 s step limit and runnable alone:

| Step | Arguments |
|---|---|
| `materials-build` | `--project=chromium smoke.spec structure.spec designer.spec` |
| `materials-run` | `--project=chromium trajectory.spec simulate.spec` |
| `materials-analysis` | `--project=chromium results.spec compare.spec replay.spec` |
| `materials-sweep` | `--project=chromium sweep.spec` |
| `materials-studies` | `--project=chromium vacancy.spec reference.spec parity.spec` |
| `materials-journey` | `--project=chromium journey.spec` |
| `materials-a11y` | `--project=chromium a11y.spec` |
| `materials-browsers` | `--project=firefox --project=webkit journey.spec trajectory.spec` |

- [ ] Write `test_oracle.py`: two atoms at `r = 2^(1/6)`, truncate, give `-1` within 1e-12; force_shift at `r = rc` gives 0; `periodic_distance((0.1,0,0),(9.9,0,0),(10,10,10)) == 0.2` within 1e-12; a two-atom RDF puts the exact formula value in one bin.
- [ ] Write `smoke.spec.ts`: a seeded structure is read back by `raw.structure` with 256 ids; `shown` throws on an element without a unit.
- [ ] `test_steps.py`: every `*.spec.ts` in the directory is named by a chromium step of `ci.steps.json`. Task 13 adds the other direction (every name in a step is a file), because Tasks 3 to 12 create the specs the table already names.
- [ ] Run `uv run pytest tests/e2e/materials` and `e2e smoke`, expect FAIL. Implement. Expect PASS.
- [ ] Commit `test(materials): add browser harness and independent LJ oracle`

**Acceptance:** H1 (instrument).

### Task 2: Edition module, feature composition, shared pieces

**Files:** Create `editions/materials/{index.ts,feature.ts,content.ts}`, `model/{geometry,units,recipes}.ts`, `ui/Scalar.tsx`, `pages/Study.tsx` with tests and stories.

**Interfaces:**
```ts
type DesignerPanelProps = { projectId: string; structureId: string | null; parameters: Result<Record<string, unknown>, readonly Issue[]>; seed: number };
type Feature = {
  views?(run: AttemptSnapshot, live: LiveRun): RunTemplateProps["views"];
  parseRunExtras?: EditionModule["parseRunExtras"]; parseCompareExtras?: EditionModule["parseCompareExtras"];
  structurePage?: EditionModule["pages"]["structure"]; experimentPage?: EditionModule["pages"]["experiment"];
  designerPanel?: { order: number; component: ComponentType<DesignerPanelProps> };
  study?: { kind: StudyKind; component: ComponentType<{ study: StudyResponse }> };
  referencePage?: ComponentType; compareContent?: EditionModule["compareContent"]; starters?: readonly Starter[];
};
function composeFeatures(found: Record<string, { default: Feature }>): { module: EditionModule; missing: readonly string[] };
// geometry.ts  (used by trajectory and vacancy)
function roundTiesEven(x: number): number;
function minImage(a: Vec3, b: Vec3, cell: Vec3): Vec3;                                // b - a - L*roundTiesEven((b-a)/L)
// units.ts: the one table of unit texts
function unitLabel(name: string): string;               // unknown name throws
// recipes.ts
function analyzeInput(source: RunConfig, structureId: string, definition: Record<string, unknown>,
  inputs: RecipeInput["inputs"]): RecipeInput;   // source parameters without sampler, plus definition
// Scalar.tsx: MetricValue inside an element carrying data-value={String(value)} and data-testid={name}
```
`index.ts`: `composeFeatures(import.meta.glob(["./features/*.tsx", "!./features/*.test.tsx"], { eager: true })).module` as default export, `edition: "materials"`, `navItems()` = Reference. Views, extras and starters concatenate; `pages.study` is `Study.tsx`, which loads `GET /studies/:sid` and renders the component registered for `study.kind`. A slot with no feature renders `EmptyState`; `missing` names it. Duplicate view id, study kind or extras key throws. `content.ts`: `limits: readonly string[]` (the sentences in Scope), `tutorial: readonly { title; body; to?: string }[]`, keyboard help. `Scalar` is `DS-DM06/Scalar`.

- [ ] Tests (unit): `minImage((0,0,0),(5,0,0),(10,10,10)).x === 5`, `-5` gives `-5`, `6` gives `-4`; `composeFeatures` with two probe features concatenates views in file order and throws on a duplicate view id, a duplicate study kind and a duplicate extras key (three rows); an empty set reports `missing` = `structure, experiment, reference, compare, study:sweep, study:vacancy`; `analyzeInput(mdConfig,…)` has no `sampler`, keeps `model` and `sampling`, and has `definition`; `plan 05 buildRegistry` accepts the default export.
- [ ] Tests (browser): `Scalar` with `0.1+0.2` has `data-value="0.30000000000000004"`; `Study` with an unregistered kind renders `EmptyState`.
- [ ] `unit labels` (table): step `1`, move `moves`, time and lag_time `tau`, potential, kinetic, total, energy and `vacancy_formation_energy` `epsilon`, temperature `epsilon/k_B`, pressure `epsilon/sigma^3`, px `m*sigma/tau`, acceptance and g `1`, step_size, r, distance and displacement `sigma`, msd `sigma^2`, diffusion `sigma^2/tau`, max_force `epsilon/sigma`; `<x>_mean` and `<x>_stderr` take x's unit; `<x>_tau_int`, `<x>_blocks`, `mc_acceptance` and `nve_max_energy_dev_over_max_e0_k0` are `1`; `max_displacement`, `cell_x`, `cell_y`, `cell_z`, `lj_sigma`, `lj_cutoff` `sigma`; `virial_pristine`, `energy_potential_final`, `lj_epsilon` `epsilon`; `volume` `sigma^3`; `dt` `tau`; `lj_cutoff_mode` `1`; `diffusion_ci_low` and `diffusion_ci_high` `sigma^2/tau`; every name in plan 02's "Output units" table is in this one with the same text (asserted count first); unknown name throws.
- [ ] `periodic geometry` in cell (10,20,40): `minImage` of displacement (6,12,21) is (-4,-8,-19).
- [ ] Run `unit` and `browser apps/web/src/editions/materials`, expect FAIL. Implement. Expect PASS.
- [ ] Commit `feat(materials): add edition module with discovered workflows`

**Acceptance:** FR-9 text source; F7 setup.

### Task 3: Structure laboratory (DS-DM01, DS-DM02), M-D01

**Files:** Create `features/structure.tsx`, `model/latticeForm.ts`, `ui/{LatticeParameters,PeriodicCellEditor,MaterialsEditorView}.tsx`, `pages/Structure.tsx`, `structure.spec.ts`, `tests/e2e/materials/fixtures/{lj_4.xyz,lj_8.extxyz,two_species.xyz,short_count.xyz}`.

**Interfaces:**
```ts
type LatticeRaw = { kind: "sc"|"bcc"|"fcc"; cells: [string,string,string]; density: string };
function parseLattice(r: LatticeRaw): Result<Parameters<typeof buildLattice>[0], readonly Issue[]>;
function commitFlow(projectId: string, s: MaterialsStructure, parentId: string | null): Flow<string>; // create revision, then clear the draft section
function removeAtom(s: MaterialsStructure, id: number, parentSha256: string): MaterialsStructure; // ids kept, provenance {kind:"vacancy",params:{removed_id:id},parent_sha256}
type LatticeParametersProps = { value: LatticeRaw; issues: readonly Issue[]; onChange(v: LatticeRaw): void; onGenerate(): void };
```
Route `/materials/projects/:pid/structure`. Generate replaces the draft (undoable). Import: drop a file, XYZ (cell fields required) or extended XYZ, `ImportPreview` with warnings, "Use this structure" commits `source:"import"`. Position and cell edits are draft edits; "Delete atom" is the vacancy tool; "Commit revision" posts `source:"inline"` with `parentId`. Every edit calls `useServerDraft(useApi(), pid).edit("structure", {baseRevisionId, value})`; a successful commit puts the section as null; a draft based on an older revision is offered, not applied.

- [ ] Unit tests: `parseLattice` of cells `["2","3","4"]` gives `[2,3,4]`; rejects density `"0"` and `"abc"`, replicas `"0"`, FCC `["21","20","20"]` (33,600 atoms), each with a path; `removeAtom` of id 7 keeps every other id's exact position and image rows, has provenance `{kind:"vacancy",params:{removed_id:7},parent_sha256}` and does not mutate the input; `commitFlow` with literal replies asks for the structure, then the draft clear, then is done with the new id, and an error reply stops it.
- [ ] e2e `T-M-D01 T-M-S02`: generate FCC 4,4,4 density 0.8, save. `raw.structure`: `atoms.ids` is 1..256, `cell` equals `[Math.cbrt(320)]*3` within 1e-15 relative, and positions by id equal those of `bmat build --lattice fcc --replicas 4,4,4 --density 0.8 --mass 1` (`engineExec`) within 1e-12. SC 3 gives 27, BCC 3 gives 54. Delete atom 7, save: second revision has 255 atoms, no id 7, `parentId` of the first. Import `lj_8.extxyz`: preview count 8, committed positions equal a Python parse of the file (wrapped). `short_count.xyz` shows the line number and adds no revision. `two_species.xyz` rejected. Reload after 3 s restores the uncommitted draft; a second tab ends in the conflict state with "Use server draft" and "Keep mine". Plain XYZ without cell shows the cell field error; with cell fields 5, 6, 7 the committed `cell` is `[5,6,7]`. 51 edits then 50 undos leaves the first edit applied. The whole scenario again with WebGL disabled.
- [ ] Run `unit` and `browser apps/web/src/editions/materials` and `e2e structure`, expect FAIL. Implement; stories `DS-DM01/LatticeParameters` (bad density, cell), `DS-DM02/PeriodicCellEditor` (loading, invalid, conflict, keyboard table), `DS-DM08/MaterialsEditorView`. Run, expect PASS.
- [ ] Commit `feat(materials): add structure lab with lattice wizard, import and vacancy`

**Acceptance:** M-D01; S02; editing table fallback of M-A17.

### Task 4: LJ recipe form, designer and 256-atom starter (DS-DM03), M-D02

**Files:** Create `features/designer.tsx`, `starter.ts`, `model/{templates,ljForm}.ts`, `ui/{LJRecipeForm,MaterialsDesignerView}.tsx`, `pages/Designer.tsx`, `designer.spec.ts`, `examples/materials/starter-{nve,mc}.json`.

**Interfaces:**
```ts
type LjRaw = { ensemble: "nve"|"mc"|"relax"; sigma, epsilon, cutoff, skin: string; cutoffMode: "truncate"|"energy_shift"|"force_shift"; neighbors: "verlet"|"direct";
  temperature, seed, dt, steps, moves, initialStep, forceTol, energyTol, maxSteps, warmup, thermoStride, trajectoryStride, memoryMib: string; removeCom: boolean; tuneMoves: boolean };
const starterNve: LjRaw; const starterMc: LjRaw; const starterRelax: LjRaw;                       // E2
function toRecipeInput(raw: LjRaw, structureId: string): Result<RecipeInput, readonly Issue[]>;
function visibleFields(e: LjRaw["ensemble"]): ReadonlySet<keyof LjRaw>;
function submitFlow(projectId: string, input: RecipeInput, intentKey: string): Flow<{ to: string }>;   // recipe, then job
// starter.ts
function startTutorial(api: Api): Promise<Result<{ to: string }, ApiError>>;  // project, FCC 4x4x4 structure, recipe draft; to = designer page
```
MC: `neighbors` forced to `direct`, selector hidden with "Monte Carlo uses direct pairs"; no `skin`, `dt`, `steps`; counts are labelled "moves". The preflight card shows `estimateResources`; "Validate" calls `recipes/validate`; submit creates the recipe then the job with `intentKey`. The form autosaves draft section `recipe` with the raw object. The designer renders each `designerPanel` below the form and a `DomainInspector` with `content.limits`. `features/designer.tsx` also registers the starter, whose `start` does `import("../starter.ts")`.

- [ ] `every field maps`: one literal `RecipeInput` each for nve (sigma 1.1, epsilon 0.9, cutoff 2.2, skin 0.25, energy_shift, temperature 0.7, seed 17, dt 0.003, steps 1234, warmup 56, strides 7 and 13, memory 777, `removeCom` false), mc (temperature 0.8, moves 4321, initial step 0.15, `tuneMoves` false, truncate, warmup 321, strides 11 and 17; `neighbors` `{kind:"direct"}`, no `dt`) and relax (force 2e-5, energy 3e-9, 4567 steps, force_shift).
- [ ] Unit tests: `toRecipeInput` of each of `starterNve`, `starterMc`, `starterRelax` equals a literal object holding every E2 value, and `examples/materials/starter-{nve,mc}.json` equal the same literals; `"1e999"` yields an issue at the field path; `visibleFields("mc")` excludes `dt, steps, skin, neighbors`; `submitFlow` and the tutorial flow with literal replies make their calls in order and end at the run or designer URL, and each stops on an error reply; `startTutorial` on a dead port returns `network`.
- [ ] e2e `T-M-D02 T-M-S03`: choose template NVE, submit; `raw.config` equals the C1 object with the E2 values exactly. Switch to MC: no element labelled "Timestep" or "Time"; submit; `raw.config` has `neighbors:{kind:"direct"}`. Cutoff 3.3 with skin 0.3 on the 256-atom cell shows the error at cutoff; the same body by `request.post` returns 422 with `path:"/model/cutoff"`. No potential other than LJ is selectable; `kind:"eam"` posted is rejected and the project's recipe count is unchanged. A double click on submit leaves `raw.jobs` count +1. The starter card on `/` creates a project with 256 atoms and opens the designer with E2 values.
- [ ] Run, expect FAIL. Implement; stories `DS-DM03/LJRecipeForm` (NVE, MC, relax, server rejection), `DS-DM08/MaterialsDesignerView`. Run, expect PASS.
- [ ] Commit `feat(materials): add Lennard-Jones designer and 256-atom starter`

**Acceptance:** M-D02; FR-4, FR-5; S03.

### Task 5: Trajectory viewport and scrubber (DS-DM04, DS-DM05), M-D04

**Files:** Create `features/trajectory.tsx`, `model/trajectory.ts`, `ui/{TrajectoryScrubber,TrajectoryViewport}.tsx`, `pages/TrajectoryView.tsx`, `trajectory.spec.ts`.

**Interfaces:**
```ts
function unwrap(pos: Float64Array, images: Int32Array, cell: Vec3): Float64Array;       // x + image*L
function distance(a: Vec3, b: Vec3, cell: Vec3, mode: "euclidean"|"minimum_image"): number;
function nextFrame(s: { index: number; count: number; loaded: ReadonlySet<number>; playing: boolean; hidden: boolean }): number | null;
function frameCsv(ids: Uint32Array, positions: Float64Array): string;          // header id,x,y,z
function frameLabel(sampler: "nve"|"mc_nvt", step: number, dt: number | null): { step: string; time: string | null };
type TrajectoryScrubberProps = { count: number; index: number; label: ReturnType<typeof frameLabel>; playing: boolean; state: "loading"|"ready"|"partial"|"missing"; onSeek(i: number): void; onPlay(): void; onPause(): void };
```
View `trajectory` for `md` and `mc` runs. One frame is one row of `positions`, `images` and `steps`, read with `useArtifactClient().rows`. Cell comes from summary `cell_x, cell_y, cell_z`; MD time is `step * dt` with summary `dt` (absent for MC). A seek aborts the previous frame read with its `AbortSignal` (plan 05 reads never cancel each other). Play advances only to loaded frames, never interpolates, pauses when the document is hidden. URL: `frame` (plan 05 base key), `unwrap`, `mode`. "Export frame" downloads CSV `id,x,y,z` and PNG.

- [ ] Unit tests, cell (10,20,40): `unwrap` of positions (1,2,3), (9,19,39) with images (1,-1,2), (-2,1,-1) is exactly (11,-18,83), (-11,39,-1); x = 0.5 and 9.5 with L = 10: `distance` euclidean 9, minimum image 1.
- [ ] `time labels`: `frameLabel("nve",2500,0.002).time` is `"5 tau"`; `frameLabel("mc_nvt",2560,null).time === null`. `nextFrame` table: playing and next loaded advances; next not loaded, last frame, paused or hidden gives null. `frameCsv` of two atoms equals a literal string. `usePlayback` stops on `visibilitychange` with `isHidden()` true.
- [ ] e2e `T-M-D04 T-M-S06 T-M-A17` on a starter NVE run: scrubber shows 160 frames; for frames 0, 79, 159 the step text is the value of `raw.rows steps` and table values of atoms 1 and 256 equal `raw.rows positions`. The time text of frame 159 is `raw.rows steps` times `raw.summary` `dt`, in `tau`. From the raw frame 159 pick an atom with a non-zero image and a pair with `|dx| > L/2` (else the scenario fails as unable to test). Unwrap of that atom equals `x + image*L` computed in Python. The exported frame CSV equals `id,x,y,z` from raw, wrapped and unwrapped. For that pair: minimum-image distance equals `periodic_distance` within 1e-12 relative; Euclidean equals the plain norm. Seeking to frame 0 and at once to 159 shows the step of 159. Reload keeps frame and toggles. With WebGL disabled the projection and table give the same values. A cancelled run badges frames "Partial". After `raw.corrupt(aid, "positions.bsar")`: HTTP 500 `integrity`, no atoms drawn, `client_artifact_rejected` logged (F1).
- [ ] Run, expect FAIL. Implement; stories `DS-DM04/TrajectoryScrubber` (first, middle, last, streaming, missing), `DS-DM05/TrajectoryViewport`. Run, expect PASS. Run F2 and F3 (commit first, mutate a scratch copy).
- [ ] Commit `feat(materials): add trajectory viewer with unwrap and periodic measurement`

**Acceptance:** M-D04, M-A17, H3; S06; F1, F2, F3.

### Task 6: Thermodynamics, RDF, MSD (DS-DM06), M-D03 and M-D05

**Files:** Create `features/results.tsx`, `model/{thermo,analysis}.ts`, `ui/{ThermoResultsPanel,AnalysisPanel}.tsx`, `pages/ResultsView.tsx`, `{simulate,results}.spec.ts`.

**Interfaces:**
```ts
function thermoTable(columns: readonly string[], rows: Float64Array): SeriesTable;       // x = "step" (md) or "move" (mc)
function invalidCount(t: SeriesTable): Record<string, number>;                          // non-finite per column
type PanelState<T> = { kind: "ready"; value: T } | { kind: "not_computed" } | { kind: "running"; attemptId: string } | { kind: "unavailable"; reason: string } | { kind: "failed"; code: string };
function analysisState(attempt: AttemptSnapshot | null, table: SeriesTable | null): PanelState<SeriesTable>;
function analysisDefinition(kind: "rdf"|"msd", cell: Vec3, frames: number): Record<string, unknown>;
function diffusionText(summary: ResultManifest["summary"], limitations: readonly string[]): { value: number; stderr: number; lo: number; hi: number } | { reason: string };
```
View `results` for `md` and `mc`, view `analysis` for `analyze` runs. Panels: energy (K, U, total; MC: U), temperature, pressure, momentum (MD only), MC acceptance, summary means with standard error, `tau_int`, block count, or "uncertainty not available". "Compute RDF" and "Compute MSD" submit `analyzeInput` recipes (`bins` 200, `r_max = min(L)/2`, `max_lag_frames = floor(F/2)`); attempt ids kept in URL `rdf`, `msd`. The MSD control and panel are not rendered for MC. Reasons `too_few_frames` ("fewer than 100 frames or a fit window under 10 lags"), `non_uniform_times`, `msd_below_sigma2`, `not_diffusive` map to one sentence each. Every panel shows manifest `limitations` verbatim and `content.limits`.

- [ ] `thermo units`: `thermoTable` of the MD and of the MC columns gives the exact unit per column (`step` 1, `time` tau, `potential`/`kinetic`/`total` epsilon, `temperature` epsilon/k_B, `pressure` epsilon/sigma^3, `px`..`pz` m*sigma/tau; MC x = `move` in moves and no `time`).
- [ ] Unit tests: a column with one NaN counts 1; `diffusionText` of diffusion 2, stderr 0.1, ci 1.7 and 2.3 returns those four, and reads limitation `"diffusion_unavailable: too_few_frames"`; `analysisState` table: none, running, failed attempt with its code, ready; `analysisDefinition("rdf",[10,20,40],160)` is `{kind:"rdf",bins:200,r_max:5}` and `("msd",…,161)` has `max_lag_frames` 80. Component tests: summary row with `_stderr`, `_tau_int`, `_blocks` shows all three, without `_stderr` shows "uncertainty not available"; an MC panel has no MSD control; the failed state shows its code.
- [ ] e2e `T-M-D03 T-M-S05`: run starter NVE and MC from the UI; live metrics appear, state "Succeeded", badge "Accepted". For NVE the last total energy equals `raw.rows thermo`, and `lj_total` (force_shift) on the last stored frame equals the shown `U` within 1e-10 relative; shown `nve_max_energy_dev_over_max_e0_k0` equals the summary and is <= 1e-3; every shown summary mean, standard error, `tau_int` and block count equals `raw.summary`; the unit texts of U, T, P and momentum are the labels above. Thermo row counts are asserted first (800 NVE, 586 MC, 20 in the 200-step pair). A 200-step pair (warmup 0, thermo stride 10), `direct` and `verlet`, equal seed: total energies equal within 1e-10 relative at every row. First the two stored configs are read and differ only in `neighbors`. MC acceptance is between 0 and 1 and equals the summary. MC results page: `noText` finds no "time", "momentum", "kinetic", "velocity".
- [ ] e2e `T-M-D05 T-M-A18`: compute RDF; `raw.config` of it has `bins` 200 and `r_max = min(L)/2`; the table has 200 rows, each equals `raw.rows rdf`, and `oracle rdf` over the raw positions gives each `g[k]` within 1e-10. On the 160-frame run compute MSD: its config has `max_lag_frames` 80, the table has 81 rows equal to `raw.rows msd`, `msd[0] = 0`. Unit texts: r `sigma`, MSD `sigma^2`, lag time `tau`, D (when present) `sigma^2/tau`. Every `content.limits` sentence and every `raw.manifest` limitation appears verbatim on the results view. A run with trajectory stride 100 (80 frames) shows diffusion "Not available: fewer than 100 frames". MC page has no MSD control, no "Diffusion" value, no "time" column; an `msd` recipe on it returns 422 `/definition/kind`. CSV rows equal the raw doubles; PNG download has a PNG signature. Pressure summary equals `raw.summary`. After `raw.corrupt(aid, "thermo.bsar")` the results view shows the `integrity` error and no chart renders (plan 06 hand-off). A drift run (the fixture of plan 02's `drift_is_not_accepted`, `dt` 0.02) shows the `mat.nve_drift` warning and "Partial".
- [ ] Run, expect FAIL. Implement; stories `DS-DM06/ThermoResultsPanel` (MD, MC, insufficient sample), `DS-DM06/AnalysisPanel` (not computed, running, unavailable). Run, expect PASS. Run F4 and F8.
- [ ] Commit `feat(materials): add thermodynamic, RDF and MSD results with unavailable states`

**Acceptance:** M-D03, M-D05, M-A18, H4; S05, S07 figures, S17; F4, F8.

### Task 7: Sweep matrix and replicate statistics (DS-DM07), M-D07

**Files:** Create `features/sweep.tsx`, `model/sweep.ts`, `ui/{SweepForm,SweepMatrix,MaterialsStudyView}.tsx`, `pages/{SweepPanel,SweepStudy}.tsx`, `sweep.spec.ts`.

**Interfaces:**
```ts
type SweepRaw = { temperatures: string; densities: string; seeds: string };   // comma separated
function parseSweep(r: SweepRaw): Result<{ temperatures: number[]; densities: number[]; seeds: number[] }, readonly Issue[]>;
function sweepBlocked(points: number, queue: CapabilitiesResponse["queue"], maxPoints: number): string | null;
function sweepCells(study: StudyResponse, summaries: ReadonlyMap<string, ResultManifest["summary"]>, key: string):
  { temperature: number; density: number; used: number; excluded: { state: AttemptState; index: number }[]; stat: ReturnType<typeof replicate> }[];
```
Designer panel (ensembles `nve`, `mc`): preview from `planStudy` lists every point with cell edge, cutoff check and estimate; more than 64 points or more than `maxQueued - queued` disables submit with the reason; submit creates the recipe then `POST /studies` with an idempotency key and opens the study. Study component: `ScientificStudyPanel` plus the matrix; filter by state; a cell opens its attempt; "Retry" on non-succeeded points only. Cells group on point labels `temperature`, `density` (replicas by `seed`). Only `succeeded` and `accepted` points enter statistics. Header: "Platform statistic over independent seeds; not an engine artifact", with N.

- [ ] Unit tests: `parseSweep` of `"1.0, 1.5"` parses; empty, `"a"`, `"1,,2"`, a fractional seed, a negative seed and a duplicate each give an issue path; `sweepBlocked`: 64 points allowed, 65 blocked, 61 queued + 3 allowed, 62 + 3 blocked; `sweepCells` excludes a `failed`, an `interrupted` and a `partial` point and counts each; one value gives `ci95: null`, none gives `mean: null`; the sweep flow with literal replies (recipe, then study) ends at the study URL.
- [ ] e2e `T-M-D07 T-M-A20`: temperatures 1.0,1.5; densities 0.7,0.8; seeds 11,12; 20,000 steps. Preview shows 8 rows. Submit, replay the same request with the same `Idempotency-Key`: same study id; `raw.jobs` shows 8 jobs, 8 distinct `config_sha256`, 8 attempts. `stack("kill", "worker")` once the first attempt is `running` (one slot): it ends `interrupted` and the matrix shows "1 interrupted"; that cell shows n=1, no interval (F6). Other cells: mean and interval of `potential_mean` recomputed in Python from the two raw summaries (t = `tan(0.475 pi)`) equal within 1e-12 relative. Retry the interrupted point only: job count still 8, attempt count 9, the cell then has n=2. An MC sweep (1 temperature, 1 density, 2 seeds, 2,000 moves) submits 2 attempts whose configs set `sampler.temperature`. A 65-point grid is disabled in the UI and the API returns 400 `validation` with no job added.
- [ ] Run, expect FAIL. Implement; stories `DS-DM07/SweepForm` (quota), `DS-DM07/SweepMatrix` (running, failures), `DS-DM08/MaterialsStudyView`. Run, expect PASS.
- [ ] Commit `feat(materials): add sweep matrix with failure-aware replicate statistics`

**Acceptance:** M-D07, M-A20, H6; F6.

### Task 8: Vacancy study (DS-DM07 compare), M-D06

**Files:** Create `features/vacancy.tsx`, `model/vacancy.ts`, `ui/{VacancyForm,VacancyCompare}.tsx`, `pages/{VacancyPanel,VacancyStudy,RelaxView}.tsx`, `vacancy.spec.ts`.

**Interfaces:**
```ts
const FORMATION_KEY = "vacancy_formation_energy";                                 // plan 02 Task 15, units epsilon
type VacancyReady = { ready: true; pristine: string; vacancy: string } | { ready: false; reason: string };
function vacancyReady(study: StudyResponse): VacancyReady;                          // label `vacancy` 0 pristine, 1 vacancy; both succeeded and accepted
type RelaxFrame = { ids: Uint32Array; positions: Float64Array };                  // ids.bsar [N], positions.bsar [N,3]
function displacements(pristine: RelaxFrame, vacancy: RelaxFrame, cell: Vec3): { id: number; distance: number; displacement: number }[]; // common ids, minImage; distance from the removed site
function findFormation(candidates: readonly { attemptId: string; createdAt: string; config: RunConfig }[], pristineSha256: string, vacancySha256: string): string | null; // newest analyze whose input digests match
```
Designer panel (ensemble `relax`): removed atom ID, "Start vacancy study" posts `{kind:"vacancy", atomId}`. Study component: both geometries, relaxation traces (`relax_trace.bsar`, columns from `trace_columns`: step, energy, max_force), "Compute formation energy" submitting `analyzeInput` `{kind:"vacancy_formation"}` with inputs `pristine`, `vacancy` and `structureId` of the pristine point. Atoms are matched by `ids.bsar`, never by array index. `E_f` (summary `vacancy_formation_energy`, units `epsilon`) and `max_displacement` shown are the engine summary. View `relaxation` for `relax` runs shows trace and final geometry.

- [ ] Unit tests: `vacancyReady` table: missing point, running, failed, `partial`, nonconverged ("Relaxation did not converge"), both accepted (ids taken by label, not order); `displacements` in cell (10,20,40) with shuffled ids and one atom moved 0.1 across a boundary: list length N-1, that atom's `displacement` 0.1 and its `distance` from the removed site as hand-computed; `findFormation` ignores another pair and of two matches returns the newer; the study and formation flows with literal replies make their calls in order.
- [ ] e2e `T-M-D06 T-M-A19`: FCC 4,4,4 at density 0.8, remove id 1, relax starter. Both points "Accepted"; vacancy `raw.rows ids` is 2..256. Compute: the stored analyze config has 256 atoms (the pristine structure); shown `E_f` equals `E_vac - (255/256)*E_bulk` from the two `raw.summary` `energy_potential_final` within 1e-12, and `lj_total` over the two final stored frames gives the same `E_f` within 1e-9; `max_displacement` equals Python's within 1e-10. With `max_steps: 1` the button is disabled with the reason, no `E_f` element exists, and posting the analyze recipe is rejected. Relaxation view, converged and nonconverged point: trace rows equal `raw.rows relax_trace` (step, energy, max_force) and geometry rows equal `positions` by `ids`. The unit text of `E_f` is `epsilon`. A vacancy point relaxed with cutoff 3.0 paired with the 2.5 pristine run returns 422.
- [ ] Run, expect FAIL. Implement; stories `DS-DM07/VacancyForm`, `DS-DM07/VacancyCompare`. Run, expect PASS.
- [ ] Commit `feat(materials): add vacancy formation study with converged-pair gating`

**Acceptance:** M-D06, M-A19, H5.

### Task 9: References file and reference page, M-D08

**Files:** Create `examples/materials/{two-particle.extxyz,two-particle.json}`, `tests/e2e/materials/references.ts`, `features/reference.tsx`, `model/reference.ts`, `ui/MaterialsReferenceView.tsx`, `pages/Reference.tsx`, `reference.spec.ts`.

**Interfaces:**
```ts
// tests/e2e/materials/references.ts
function referenceRows(verifyStdout: string): ReferenceRow[];   // one per line: {gate, datasetVersion: reference_version, measured, tolerance,
//   status, inputSha256: input_sha256, engineDigest: workerDigests.bmat, citation: reference_version}; not_applicable dropped;
//   zero rows or a null tolerance throws
function referenceEntries(refs: CapabilitiesResponse["references"], edition: string, digest: string): ReferencePanelProps["entries"]; // materials gates (M-*), current = digest matches
```
The page: `ReferencePanel` (dataset, version, measured, tolerance, status in words, input hash, worker digest, citation; other digest reads "not run for this worker"), tutorial steps from `content.tutorial` with `onStartTutorial` = `startTutorial`, model limits, and download links (`?url` imports) for the two-particle example and the starter inputs. `two-particle.json` states the relax recipe (two atoms, box 10, truncate 2.5, direct, `force_tol` 1e-8, `energy_tol` 1e-12) and the analytic result: separation `2^(1/6)`, energy `-epsilon`.
The shipped references file is plan 09's (program C6); this plan produces none. Hand-off to plan 09: the web build context includes `examples/materials`.

- [ ] Unit test `referenceEntries`: an M row and a Q row with matching and foreign digests give only the M rows, `current` true and false; an empty list gives `[]`; a `not_run` row keeps its status.
- [ ] e2e, tagged `@dev-stack`, rows from `bmat verify --suite lj-nist --fixtures DIR --json --worker-digest D` through `engineExec` (`put` = a copy of `fixtures/reference/materials`): both NIST and LAMMPS rows are `pass`; one expected energy edited in the copy gives a `fail` row with `measured > tolerance`; one LAMMPS case's `convention.cutoff` changed from 2.5 to 3.0 with expected values unchanged gives `fail`.
- [ ] e2e `T-M-D08 T-M-S17`: a test tagged `@shipped` (run by plan 09 on the image, which carries the file): materials rows are not empty, equal `capabilities.references`, and each is `pass` and current. A test tagged `@dev-stack`: convert the unaltered run with `referenceRows`, write the JSON file, `setReferences`; each row on the page equals it; the tutorial button builds the 256-atom starter. Alter one expected NIST value and reload (F5): row "Failed", submit disabled with the reason, API submit 422 `unsupported`; reload the good report, submit works; restore in `finally`. Import the downloaded two-particle file, run its recipe: shown energy is `-1` within 1e-10 and the distance `2^(1/6)` within 1e-8.
- [ ] Run, expect FAIL. Implement; story `DS-DM08/MaterialsReferenceView` (pass, fail, not run). Run, expect PASS.
- [ ] Commit `feat(materials): publish verification results on the reference page`

**Acceptance:** M-D08; FR-10; S17; F5.

### Task 10: Compare content, M-S07

**Files:** Create `features/compare.tsx`, `model/compare.ts`, `ui/MaterialsCompareView.tsx`, `pages/CompareContent.tsx`, `compare.spec.ts`.

**Interfaces:** `parseCompareExtras` returns `{rdf}`: comma-separated attempt UUIDs in run order, invalid ones dropped. `function compareModel(c: ComparisonResponse, thermo: ReadonlyMap<string, SeriesTable>, rdf: readonly (SeriesTable | null)[]): CompareViewProps`. Content: summaries side by side with units, `differences` as a table, overlaid RDF when both runs have an `rdf` id, thermo charts per run, on separate x axes when one is MC, model limits.

- [ ] Unit tests of `compareModel`: two different RDF tables give series labelled by run, each with its own run's values in run order; literal `differences` give literal rows; an MC and an MD table never share an x axis; a bad UUID in `rdf` is dropped; a missing RDF gives "not computed".
- [ ] e2e `T-M-S07`: NVE versus MC at the same model is accepted and `differences` lists the sampler; sigma 1.0 versus 1.1 is refused with the reason, "allow model differences" then lists `/model/sigma`; cutoff 2.5 versus 3.0 is refused and lists `/model/cutoff`; a partial run is refused. Summary values equal `raw.summary`. Every `content.limits` sentence and each run's manifest limitations appear verbatim. The two `rdf` ids survive reload (W06-08's edition search parameter).
- [ ] Run, expect FAIL. Implement; story `DS-DM08/MaterialsCompareView`. Run, expect PASS.
- [ ] Commit `feat(materials): add run comparison with model checks`

**Acceptance:** M-S07.

### Task 11: Replay and repeat, M-S08

**Files:** Create `replay.spec.ts`. No product file: export is plan 04 and 05; a failure is reported, not patched here.

- [ ] e2e `T-M-S08`: export the starter NVE run from its run page; downloaded SHA-256 equals the shown one; `checksums.sha256` verifies in Python. Take the request line and command from `REPLAY.md`, run them with `engineExec` (`stdin` = that line, `put` = a directory holding the exported `config.json`, `get` = the out directory): digest equals the run's worker digest, and `thermo.bsar` and `positions.bsar` bytes equal the exported ones. Submit the same recipe again: same `config_sha256`, summary doubles equal within 1e-10, same engine version, seed and worker digest recorded. `dt` 0.001 gives a different `config_sha256`. Changing one byte of the replayed `config.json` ends `config_digest_mismatch`.
- [ ] Run `e2e replay`. The last assertion is also the proof the check can fail. Expect PASS.
- [ ] Commit `test(materials): prove replay and repeat of an exported run`

**Acceptance:** M-S08, H7.

### Task 12: Tutorial, user docs, journey

**Files:** Create `docs/user/materials/{tutorial,model-limits,reference,reproducibility}.md`, `journey.spec.ts`.

**Interfaces:** Consumes the starter, `content.tutorial`, `content.limits`. `tutorial.md` has one heading per `content.tutorial` step with the same title; `model-limits.md` contains each `content.limits` sentence verbatim.

- [ ] e2e `T-M-S14`: a test reads both markdown files and asserts the headings and sentences above. Then from `/`, following only the tutorial: create, generate, run, scrub, RDF, export ZIP (SHA-256 equals shown) in under 600 s, keyboard only.
- [ ] Run, expect FAIL. Write the docs. Expect PASS.
- [ ] Commit `docs(materials): add tutorial, model limits and reproducibility guide`

**Acceptance:** S14 (scripted), H8, NFR-3.

### Task 13: Parity, accessibility, CSP and gate report

**Files:** Create `parity.spec.ts`, `a11y.spec.ts`, `gates.py`, `test_gates.py`, `specs/requirements/07.yaml`, `release/evidence/07/`; modify `editions/materials/feature.test.ts`.

**Interfaces:** `main(argv, commands=DEFAULT_COMMANDS) -> int`, run as `python3 tests/e2e/materials/gates.py --out FILE [--only GATE]... [--bin dist/bin/linux-<arch>/bmat]` (`workerDigests` is the SHA-256 of `--bin`). It runs the named tests itself (Playwright `--reporter=json --grep <id>`, and the Vitest or pytest files a gate names) and builds rows only from the reports of that run, never an earlier file. Rows `M-A17` to `M-A20` and `M-S02, S03, S05, S06, S07, S08, S14, S17` (12), each `{gate,status,tests,observed,target,commit,workerDigests,arch}`. A named test that is absent, skipped or failed is `fail`; exit 0 only when every row is `pass`.

Parity table, each sent through the form, `request.post` and `bmat validate` (`engineExec`); a row states which surface cannot express it: one accepted control (starter NVE: all three accept, `validate` prints `ok`), then, with the `validate` error code asserted per row: cutoff over half box `invalid_cell`; MC with verlet `unsupported_model`; `dt <= 0`, stride 0, warmup > steps, two species `invalid_shape`; pair at 0.3 sigma `overlapping_atoms`; non-finite number `non_finite`; memory budget 1 MiB `budget_exceeded`.

**Changed by plan 02's engine (recorded 2027-01-01):** the 1 MiB budget is refused by `bmat estimate` (`validate` does not judge
the budget), and two species are `unsupported_model`, not `invalid_shape`. `parity.spec.ts` asserts what the engine does.

- [ ] Write `parity.spec.ts` (all surfaces reject; form and API at the same `path` and code) and `a11y.spec.ts`: every materials route and run view, both themes, widths 360/768/1024/1440 and 200% zoom: `expectAccessible` on each, and `watchPage(...).assertClean()` (no CSP violation, console error or other origin) while visiting each and downloading a PNG; `seedExamples` supplies the runs. `test_gates.py`: a missing test name, a skipped report and a failed report each yield `fail` and exit 1; all passing exits 0; a stale report in the output folder is ignored. `feature.test.ts` also asserts the real module's `missing` is empty and `DS-DM01` to `DS-DM08` each have a story.
- [ ] Run, expect FAIL where rules differ. A rule difference in `domain-core` or an engine is not fixed here: stop and report it. Expect PASS.
- [ ] Full gate: `python3 tools/ci.py all` (includes `check_bundle.py` and every `materials-*` step, Firefox and WebKit among them). Save each step's duration to `release/evidence/07/steps.json`; a step over 900 s is split before the run ends. Run F7 (commit first, mutate a scratch copy) and save the failure with those of F1 to F5 and F8.
- [ ] `python3 tools/heavy.py --timeout-s 7200 -- python3 tests/e2e/materials/gates.py --out release/evidence/07/gates.json`: all `pass`. Write `specs/requirements/07.yaml`; `python3 tools/trace.py` passes.
- [ ] `python3 tools/heavy.py -- python3 tools/mutate.py --critical <the critical files> --out release/evidence/07/mutate.json` exits 0: every surviving change is killed by a new test or recorded as equivalent with its reason.
- [ ] `python3 tools/ci.py coverage --plan 07` exits 0 and `python3 tools/check_tests.py --plan 07` passes; then the final branch review (plan 00).
- [ ] Commit `test(materials): gate materials workflows, rule parity and accessibility`

**Acceptance:** H1 to H8; M-A17 to M-A20; M-S02, S03, S05 to S08, S14, S17; F7.

# Part 2: test specification

Tasks state the assertions. This part adds what is not said there.

| Test file | Extra assertions |
|---|---|
| `model/*.test.ts` | every input deep frozen; fast-check: `wrap(unwrap(x))` returns x within 1e-12, `minImage(a,b) == -minImage(b,a)` |
| `ui/*.test.tsx` | loading, empty, error, unavailable and partial states; no `fetch` call recorded; `client_input_rejected` and `client_figure_exported` have exactly their field sets |
| `ui/*View.test.tsx` | the view renders from plan 01 API fixtures |
| `pages/*.test.tsx` | with the API on a dead port the page shows the error state and no number; each exported action is called |
| `features/*.test.tsx` | contribution shape; `views` returns nothing for a run of another action |

| Oracle | Independent of | Shared, and covered by |
|---|---|---|
| `bsim_read.py` on files copied from the volume | API, TypeScript reader | `.bsar` format; plan 04 and 05 format tests |
| `oracle.py` LJ and RDF | Blood engine | written convention; LAMMPS parity in plan 02 |
| `bmat build` positions | TypeScript `buildLattice` | both follow the same ordering; counts and density checked analytically |
| two-particle example | every engine number | the pair formula |

`specs/requirements/07.yaml` (status `proven`; the test ID starts the Playwright title, one title may carry several):

| Requirement | File in `tests/e2e/materials/` | Task |
|---|---|---|
| M-D01, M-S02 | `structure.spec.ts` | 3 |
| M-D02, M-S03 | `designer.spec.ts` | 4 |
| M-D04, M-S06 | `trajectory.spec.ts` | 5 |
| M-D03, M-S05 | `simulate.spec.ts` | 6 |
| M-D05 | `results.spec.ts` | 6 |
| M-D07 | `sweep.spec.ts` | 7 |
| M-D06 | `vacancy.spec.ts` | 8 |
| M-D08, M-S17 | `reference.spec.ts` | 9 |
| M-S07 | `compare.spec.ts` | 10 |
| M-S08 | `replay.spec.ts` | 11 |

M-S14 is proven by plan 09's usability study; this plan supplies the scripted journey `T-M-S14`.
