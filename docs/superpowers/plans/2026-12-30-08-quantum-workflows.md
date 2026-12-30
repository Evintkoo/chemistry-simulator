# Quantum Workflows Implementation Plan

Part 1: every Q-D workflow in the browser, composed from plan 05 components and the plan 04 API, run against the real worker. Part 2: test specification.

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development or superpowers:executing-plans. Steps use `- [ ]` checkboxes. Read [00 program](2026-12-30-00-program.md), the Interfaces of plans [03](2026-12-30-03-quantum-engine.md), [04](2026-12-30-04-local-backend.md) and [05](2026-12-30-05-web-foundation.md), and QC 1.1 to 1.5, B02 (DQ table), DQ1 to DQ5, 4.1, 4.2 first.

**Goal:** A user completes each quantum workflow in the browser, and every scientific number shown equals what an independent reader finds in the raw artifact.

**Architecture:** One `EditionModule` under `apps/web/src/editions/quantum/`, found by plan 05's registry: pure `model/` functions, typed `ui/` organisms (`DS-DQ*`) and `pages/`. Controls are enabled by the same pure `domain-core` rules the API runs. The engine computes science; the browser reads arrays, measures geometry, meshes and draws.

**Tech Stack:** program table and plan 05 pins. No new package.

**Spec:** QC 1.1 to 1.5, B02, DQ1 to DQ5, 4.1, 4.2. Gates Q-A17 to Q-A20, and the browser side of Q-S03, S05, S06, S07, S08, S17.

**Status:** 📋 PLANNED

## What the operator does

1. Confirms the preflight gate (about 10 minutes on a running stack).
2. Hands this plan to agents. No input during the run.
3. At the end, on the stack `bstudio-08` (`http://localhost:8088`): starts the H2 starter, runs RHF, views the density, exports. Under 10 minutes.
4. Reads `release/evidence/08/gates.json`: one row per gate with status, observed value, target and commit.

## Logging and debugging

The program and plan 05 rules apply. No new server events. Added to plan 05's in-memory client log through `api.log` (its field allowlist and cap):

| Event | Level | Emitter | Fields | Rate |
|---|---|---|---|---|
| `client_input_rejected` | debug | edition forms | code, route | per rejected submit |
| `client_mesh_failed` | info | field view | code (`shape`, `non_finite`, `too_large`), attemptId | per failure |
| `client_figure_exported` | debug | chart and viewport | code (`png`, `csv`), route | per download |

Each has a test asserting the exact field set. No coordinate, filename, basis shell or field value is logged. Runbook for "the number looks wrong": take the attempt ID from the provenance panel, copy the run's files off the volume (`python3 tests/integration/stack.py cp <sha256> <dest> --plan 08`), decode them with `python3 -I tests/integration/py/bsim_read.py`, compare with the screen.

## Scope

In: DS-DQ01 to DS-DQ08; the quantum `EditionModule` (pages `structure`, `experiment`, `study`, `reference`, run views, compare content, navigation); the H2 starter and tutorial text; the reference page over the loaded references file; compare, replay and repeat (Q-S08); model-limit and interpretation text; figure export; quantum examples and user docs; browser proofs for Q-D01 to Q-D08 and Q-A17 to Q-A20.

Out: shared components, shell, projects, queue, settings, docs page, run and compare shells (plan 05); API, queue, store, export ZIP and its charts (plan 04); engine (plan 03); stack, browser and raw-reader helpers (plan 06); materials (plan 07); images, the shipped `references.json` (built in the engine image by `release_references.py`), timing, frame rate, VoiceOver, the usability test (plan 09).

Model limits shown to users: gas-phase, fixed-nuclei, nonrelativistic closed-shell RHF in a finite STO-3G or 6-31G basis, without electron correlation; H to Ne; at most 64 basis functions.

## Stack and versions

Program table and plan 05 apply. The only developer-only test container added to plan 06's stack is plan 03's `reference/pyscf` image. Read current docs (context7 or installed types) before using a library.

## Gaps this plan closes

| Gap after plans 01 to 06 | Closed by |
|---|---|
| No quantum module in the registry | Task 1 |
| No way to build, import or edit a molecule | Task 2 |
| No method form, SCF monitor, energies, orbital table | Tasks 3, 4 |
| No field views; no bond scan | Tasks 5, 6 |
| No reference page; no starter, compare or replay | Tasks 7, 8 |
| No proof that screen numbers equal artifact numbers | every scenario, gated by Task 9 |

## Alternatives considered

| Choice | Alternative | Why this one |
|---|---|---|
| UI calls the same `domain-core` rules as the API | Separate browser form schema | Two rule sets drift; parity is then only a hope |
| Basis names and shell counts from capabilities; the server embeds the shells (D20) | Browser sends basis data | The browser never supplies basis data |
| Field slices on a 2D canvas by our pure function | ECharts heatmap | 128x128 cells with exact value readout and a signed scale; no extra chart type |
| Residual chart plots `log10(residual)` computed here, labelled, beside the raw table | A log axis in the shared chart | `ScientificChartProps` has no log option and plan 05 is finished |
| Bond scan starts from a view on a finished H2 run | A section on the designer | The study needs a stored recipe; its own file lets scan and designer be built at once |
| Failed scan point made by an iteration limit read from the same binary | A hard-coded limit | A frozen count could differ between CPU architectures |

## Risks

| Risk | Handling | Pinned by |
|---|---|---|
| UI rules and API rules differ | one `domain-core` path; parity table also run against the worker CLI | `parity.spec.ts` |
| SCF monitor implies completion | progress is null; no `%` in the page | `scf.spec.ts` |
| Density and orbital mixed up, lobes swapped | metadata from config; sign legend; fixture compare | `field.spec.ts` |
| Partial or nonconverged number looks accepted | `ValidityBadge` on every value; scan and compare exclude | `energy.spec.ts`, `scan.spec.ts` |
| A failed scan point is bridged by the curve | failed point stays in the table as null | `scan.test.ts`, `scan.spec.ts` |
| Quantum code enters the initial bundle | pages lazy; `check_bundle.py` | Task 9 |
| The reference file names a different binary than the one running | digest taken from the binary; page says "not run for this worker" | `reference.spec.ts` |

## Coverage and hard-to-reach code

Program "Coverage and test quality" binds. Counted: every `.ts` and `.tsx` under `apps/web/src/editions/quantum/` except tests and stories (plan 10 Scope), measured by the Vitest unit project (`*.test.ts`, Node) and browser project (`*.test.tsx`). Browser journeys prove wiring and count for nothing. TypeScript under `tests/e2e` does not count; Python there would, and this plan's only Python file, `test_steps.py`, is a test.

Design rules that make 100% reachable:
- Every decision is in `model/`. A `pages/` file holds only hook calls and JSX: no condition or loop, and no function except those React runs while rendering.
- An action of several dependent calls is plan 05's `Flow` (W21): a pure function in `model/*Page.ts` (literal replies in, next call out), run with `useFlow` for page data and `runFlow(perform…)` for a click. A single call goes straight to `useApi()`. This plan writes no chaining helper of its own.
- The two polled pages (study, field) wrap `runFlow` in `useQuery` with `refetchInterval`; `model/result.ts` (Task 1) `toViewState(q: {data?: Result<T, ApiError>; isPending: boolean})` gives that the shape of `useFlow`: `{state: "loading"} | {state: "error"; error} | {state: "ready"; value}`.
- Artifact and mesh calls do not cancel each other: `model/meshes.ts` `replacer(): () => AbortSignal` aborts the previous signal and returns a new one, for each new isovalue or field.
- A page navigates with `useNavigate` of `@tanstack/react-router` (plan 05 allows it).

| Flow | Calls in order |
|---|---|
| `starterFlow` (`model/starter.ts`) | `createProject`, `createStructure`, `putDraft` |
| `submitFlow` (designer) | `createRecipe`, `submitJob` |
| `scfDataFlow` (SCF and energy views) | `listArtifacts`, `rows` |
| `submitFieldFlow` | `listArtifacts`, `getProject`, `createRecipe`, `submitJob` |
| `fieldFlow` | `getAttempt`, `listArtifacts`, `rows` |
| `studyFlow` | `getStudy`, `listArtifacts` per finished point |
| `compareFlow` | `listArtifacts` per run |

Each has a table test beside it: literal replies, the call names in order, the `done` value, and an error reply ending it with no further call.

| Hard to reach | How the test gets there |
|---|---|
| a later step of a multi-call action | literal replies to the pure `Flow`; no server |
| a page's binding lines and error state | render the page in the browser project under `AppProviders` and a memory router with no API behind the dev server: loading, then `ErrorNotice` with a code |
| the lazy loaders of `index.ts` | `index.render.test.tsx` renders every page and view element under `AppProviders` and a memory router and asserts its `<h1>`; every page shows that heading in every state (loading, error, ready), so the test stays true when the shells are filled |
| mesh refusals | real bad arrays through the real mesh worker: wrong length, one NaN, a 128^3 checkerboard (over the 4,000,000 triangle cap) |
| no 2D canvas context | `paintSlice(canvas, …): boolean` on a canvas that already holds a WebGL context |
| out-of-range URL `slice` or `orbital` | `clampView` with literal values |

Critical files for the mutation check (every surviving change is killed): `model/{moleculeForm,scan,scanPage,meshes,slices,fieldRecipe,basisForm,scfView,orbitals,elements,compare,reference,result,scfPage,fieldPage,designerPage,comparePage,starter}.ts`. Expected rows in `specs/coverage/08.yaml`: none.

## Requirements

- **QFR-801** Every Q-D requirement MUST be completable by keyboard and with WebGL disabled.
- **QFR-802** Every displayed scientific value MUST come from an artifact of the named attempt and carry its unit and validity.
- **QFR-803** A control that the engine or API would refuse MUST be absent or disabled with the refusal reason; UI, API and worker MUST reject the same inputs of the parity table.
- **QFR-804** An unavailable quantity MUST show "Not available" or "—" with the reason, never a number or an empty chart.
- **QFR-805** The scan view MUST show every point with its state; points not `succeeded` and `accepted` MUST be gaps, counted and excluded.
- **QFR-806** The SCF monitor MUST NOT show a completion percentage or remaining time; iteration 1 MUST show no ΔE.
- **QFR-807** Field views MUST show quantity, units, grid origin, axes and shape, and isovalue; changing isovalue or slice MUST NOT submit a job.
- **QFR-808** Every chart MUST offer CSV and PNG and every viewport PNG; file names carry the attempt ID, never project names.
- **QFR-809** Model limits MUST be visible on designer, run and compare views, and manifest `limitations` MUST be shown verbatim.
- **QFR-810** The reference page MUST show only loaded verification results, with `not_run` shown as not run.
- **QFR-811** A basis MUST be submitted by name only.
- **QFR-812** A run MUST be repeatable from its stored recipe and replayable from its export with the same worker binary.
- **QNFR-801** The bundle limit and Content-Security-Policy of plan 05 MUST still hold.
- **QNFR-802** A displayed value MUST equal the raw value at full precision in the element's `data-value` (`String(v)`); shown text MAY round to 6 significant digits.
- **QNFR-803** The H2 starter journey MUST complete in under 10 minutes of scripted browser time.

## Acceptance: hypotheses and proofs

Thresholds are the program's: `T_PYSCF` 1e-7 Eh, `T_FIELD` 1e-6 scaled, integral within 1% of N_e.

| ID | Hypothesis | Experiment and observable | Falsified if |
|---|---|---|---|
| H1 | Screen numbers are artifact numbers | each scenario compares `data-value` with the independent reader's output | any mismatch in a double |
| H2 | UI, API and worker reject the same inputs | parity table of Task 9 through all three | one input accepted by any and refused by another |
| H3 | Fields are right (Q-A17, Q-A18) | PySCF grid fixture; mesh bounds and slice readout against raw | aligned error > 1e-6, integral off 2 electrons by > 1%, isovalue change creates a job |
| H4 | Energies are consistent (Q-A19) | E_total identity and residual from the raw summary | identity > 1e-10, residual >= 1e-8, or a total energy shown for a nonconverged run |
| H5 | The scan is honest (Q-A20) | five distances; PySCF at the same bohr values; one point stopped by an iteration limit, one cancelled while queued | \|dE\| > T_PYSCF, a repeated config hash, or a value or line at a failed point |
| H6 | A stored run can be repeated and replayed (Q-S08) | run again; run the exported request with the same binary | different config hash or artifact bytes |
| H7 | A failing reference blocks the worker | alter one expected energy, reload references | submit accepted, or row not "Failed" |
| H8 | The starter works from the user docs alone | scripted journey that clicks only the labels named in the doc | a label is missing, a CLI step is needed, or > 10 minutes |

| Given | When | Then | Req | Test |
|---|---|---|---|---|
| H2 with charge 1 | submit | field error at `/charge`, API 422 | Q-D01 | `molecule.spec.ts` |
| water, 6-31G | designer renders | 13 AO, 5 occupied | Q-D02 | `designer.spec.ts` |
| running SCF | monitor renders | indeterminate progress, no `%` | QFR-806 | `scf.spec.ts` |
| converged H2 | fields view, isovalue changed | mesh changes, job count unchanged | QFR-807 | `field.spec.ts` |
| one nonconverged scan point | curve renders | gap, "1 excluded" | QFR-805 | `scan.spec.ts` |
| altered reference expectation | reload, submit | "Failed" row, submit refused | QFR-810 | `reference.spec.ts` |

### Fault-injection matrix

| ID | One change | Expected |
|---|---|---|
| F1 | Flip one byte of a stored `field.bsar` | data route 500 `integrity`, error shown, `client_artifact_rejected`, no surface |
| F2 | `max_iterations: 1` on H2 | "Not converged", no total energy, field action disabled |
| F3 | Orbital picker always uses column 0 (mutant) | `field.spec.ts` slice readout fails |
| F4 | `scanSeries` drops failed points instead of writing null (mutant) | `scan.test.ts` and `scan.spec.ts` fail |
| F5 | `scfRowsFromSeries` writes 0 for a missing `delta_e` (mutant) | `scfView.test.ts` fails |
| F6 | Alter one expected PySCF energy, reload references | reference row "Failed"; submit 422 `unsupported` |
| F7 | Put `shells` into the submitted `basis` (mutant) | `basisForm.test.ts` fails; API rejects |
| F8 | Remove one named test from the Playwright run | the gate reporter marks its row `fail` |

## Execution contract: one shot, nothing left open

The program contract applies. Added:
- A scenario that cannot pass because plan 03, 04, 05 or 06 behaves differently stops the run: record the difference and report it. Never loosen an assertion, never edit another plan's path.
- No page ships a disabled "coming soon" control, stub view or placeholder text. The page shells of Task 1 are all replaced before the run ends (Task 9 checks).
- By design: drawn bonds are labelled "display guess" (no bond order is computed); only H2 can be scanned (Q-D06); no resume for quantum (Q-G13, D15).
- Proof logs go to `release/evidence/08/`.

## Preflight gate

Print one result per line; if any fails, stop with the list.

| Needed | Check |
|---|---|
| Plan 06 merged, so 02 to 05 too | every row of `release/evidence/06/` gate file is `pass`; the files under "Consumes" exist |
| `perform` accepts a `null` client for flows without `rows` | `apps/web/src/app/flow.ts` signature |
| Quantum worker passed its gates | `release/evidence/03/gates.json` rows are `pass` or `not_applicable` |
| Stack starts | `python3 tools/heavy.py --timeout-s 1200 -- pnpm exec playwright test -c tests/integration/engines/playwright.config.ts` passes |
| Reference harness image builds | `docker build --platform linux/amd64 reference/pyscf` |
| Playwright Chromium, 10 GB free disk, load below 10 | `uptime`, `df -g .` |

## Global Constraints

Program and plan 05 constraints apply. Also: `editions/quantum` never imports `editions/materials`; `model/` imports only `contracts`, `domain-core`, types of `ui-science` and `web-client`, and `app/flow.ts`; `ui/` never fetches; organisms take view models and intents; three, ECharts and edition pages load only through lazy imports; browser suites run only through `tools/heavy.py`, one at a time. Every task follows program "Review of every task".

## Review Focus

1. Any number on screen computed in the browser and not labelled, or taken from the wrong artifact, column, orbital or grid index.
2. Parity: an input the form allows and the API or worker refuses, or the reverse.
3. Nonconverged and cancelled paths: a hidden energy, orbital table, field or curve segment.
4. Study gaps and exclusion counts after retry: stale points, double counting.
5. Python and PySCF oracles that reuse the code under test.

## Decisions (all settled)

| # | Decision |
|---|---|
| Q1 | Code lives in `apps/web/src/editions/quantum/{model,ui,pages}`; `ui/` holds the DS stories |
| Q2 | H2 starter: nuclei at z = ±0.37 angstrom, charge 0, singlet, STO-3G, core guess, tolerances 1e-10 / 1e-8 / 1e-8, 100 iterations, damping 0, DIIS off, dense, screening 0, overlap threshold 1e-8, seed 1, memory `limits.defaultMemoryMib` (D26, in place of the QC 4.2 value 4096) |
| Q3 | Orbital occupancy shown is 2 for index < `n_occupied`, else 0; indices are 1-based on screen, 0-based in `orbital_index`; a density field sends `orbital_index: 0` |
| Q4 | Display bond: line when distance < 1.2 x (sum of covalent radii in `model/elements.ts`, source cited in that file), labelled "display guess" |
| Q5 | Default isovalue 0.02 bohr^-3 (density), 0.05 bohr^-3/2 (orbital); default grid pads the nuclei box by 6 bohr, spacing 0.4 bohr, growing until every axis is <= 128 |
| Q6 | "Run again" submits a new job for the same recipe revision; nothing is recomputed in the browser |
| Q7 | The H2 starter saves a recipe draft with `baseRevisionId: null`; the user presses Submit |
| Q8 | The references file is a JSON array of `ReferenceRow`. Plan 09's `release_references.py` alone generates the shipped one for both editions (program C6); tests here load their own rows from real runs |

## Consumes

From plan 05: `EditionModule`, `Starter`, `LiveRun` (`app/editionRegistry.ts`); `useApi`, `useArtifactClient`, `useMeshClient`, `useCapabilities`, `useConnectivity`; `Flow`, `perform`, `runFlow` (`app/flow.ts`), `useFlow` (`app/useFlow.ts`); `useNavigate`; `gateAction`, `gateIssues`, `figureName`, `download`; `useServerDraft`, `draftReducer`; `intentKey`; `StructureEditor`, `Viewport`, `ScientificChart`, `ResultsTable`, `buildChartOption`, `toCsv`, `isosurface`, `signedLobes`, `orbitalColors`, `densityColor`; `FileDropzone`, `ValidityBadge`, `ReferencePanel`, `ScientificStudyPanel`, `DomainInspector`.

From plan 04 (`@bstudio/domain-core`, browser safe): `validateStructure`, `parseStructure`, `validateRecipe`, `estimateResources`, `composeRunConfig`, and the C6 routes.

From plan 06, shared browser-test helpers and the independent raw reader, used as written there:

| File | Used |
|---|---|
| `tests/integration/helpers/playwright.ts` | `stackConfig({plan: 8, testDir})`: one worker, `stack.py up`, teardown `down --reset` |
| `tests/integration/helpers/stack.ts` | `baseUrl`; `stack(...args)` for `stack.py` `cp <sha256> <dest>`, `corrupt <sha256>`, `sql "<query>"`, each with `--plan 08`; `engineExec(argv, {stdin?, put?, get?}) -> {code, stdout}` (`stack.py exec`; `put` sends files into the engine container, `get` brings them back); `setReferences(file \| null)` (`stack.py references <file\|none>`) |
| `tests/integration/helpers/api.ts` | `api()`, `newProject`, `submit`, `settle`, `stored(attemptId, dir)` (copies from the volume, not through the API), `read(file)` |
| `tests/integration/helpers/page.ts` | `watchPage`, `expectAccessible`, `openRun`, `waitForState` |
| `tests/integration/py/bsim_read.py` | `array`, `manifest`: the independent reader, run by `read` with `python3 -I` |

The worker in the engine container is `/opt/workers/bqchem`.

## File Structure

One test per source file (program mirror rule, pages included); `ui/*.tsx` also has `.stories.tsx`; `pages/*.tsx` only binds queries and routes and has no story, because Storybook scans `ui/`; `index.ts` is tested by `index.test.ts`.

```text
apps/web/src/editions/quantum/
  index.ts  content.ts
  model/{starter,elements,orbitals,result,moleculeForm,basisForm,scfView,fieldRecipe,slices,meshes,scan,compare,reference}.ts
  model/{moleculePage,designerPage,scfPage,fieldPage,scanPage,referencePage,comparePage}.ts
  ui/{ChargeSpinField,MoleculeEditor,BasisMethodForm,SCFMonitor,EnergyResults,OrbitalSelector,IsovalueField,ElectronicFieldViewport,BondScan}.tsx
  ui/{MoleculeView,DesignerView,ScfRunView,EnergyRunView,FieldRunView,ScanStartView,StudyView,ReferenceView,CompareView}.tsx
  pages/{Molecule,Designer,ScfRun,EnergyRun,FieldRun,ScanStart,Study,Reference,CompareContent}.tsx
examples/quantum/{h2.xyz,water.xyz,h32_lines_bohr.xyz,h34_bohr.xyz,h2-starter.config.json,h2-starter.expected.json}
docs/user/quantum/{h2-starter,reference,limits}.md
tests/e2e/quantum/{quantum.config.ts,tsconfig.json,ci.steps.json,test_steps.py}
  support/{helpers,pyscf,references,gateRows,gateReporter}.ts  support/gateRows.test.ts
  {molecule,designer,scf,energy,field,scan,reference,interpretation,replay,journey,parity,cross,a11y}.spec.ts
specs/requirements/08.yaml  release/evidence/08/  architecture/adr/08-quantum-workflows.md
```

## Parallel groups

Each group after S works in its own worktree `.claude/worktrees/plan-08-<group>` branched from `plan/08` once Task 1 is committed, and merges back when green. All use compose project `bstudio-08`: every Playwright run holds the `heavy.py` lock for its whole life and `stack.py up` and `down --reset` bracket it, so groups never share a live stack (plan 06 I4, I5).

| Group | Task | Files owned | Waits for |
|---|---|---|---|
| S skeleton | 1 | `index.ts`, `content.ts`, `model/{starter,elements,orbitals,result}*`, `index.render.test.tsx`, page shells, `tests/e2e/quantum/{quantum.config.ts,tsconfig.json,ci.steps.json,test_steps.py,support/{helpers,pyscf}.ts}`, `examples/quantum/*.xyz` | plan 06 |
| A molecule editor | 2 | `model/{moleculeForm,moleculePage}*`, `ui/{ChargeSpinField,MoleculeEditor}*`, `ui/MoleculeView*`, `pages/Molecule*`, `molecule.spec.ts` | S |
| B designer | 3 | `model/{basisForm,designerPage}*`, `ui/{BasisMethodForm,DesignerView}*`, `pages/Designer*`, `designer.spec.ts` | S |
| C SCF monitor | 4 | `model/{scfView,scfPage}*`, `ui/{SCFMonitor,EnergyResults,ScfRunView,EnergyRunView}*`, `pages/{ScfRun,EnergyRun}*`, `{scf,energy}.spec.ts` | S |
| D fields | 5 | `model/{fieldRecipe,slices,meshes,fieldPage}*`, `ui/{OrbitalSelector,IsovalueField,ElectronicFieldViewport,FieldRunView}*`, `pages/FieldRun*`, `field.spec.ts` | S |
| E scan | 6 | `model/{scan,scanPage}*`, `ui/{BondScan,ScanStartView,StudyView}*`, `pages/{ScanStart,Study}*`, `scan.spec.ts` | S |
| F reference | 7 | `model/{reference,referencePage}*`, `ui/ReferenceView*`, `pages/Reference*`, `support/references.ts`, `reference.spec.ts`, `architecture/adr/08-quantum-workflows.md` (Task 6 writes its answer in its commit message and Task 9 copies it in) | S |
| G compare and replay | 8 | `model/{compare,comparePage}*`, `ui/CompareView*`, `pages/CompareContent*`, the `replay` prop in `pages/Reference.tsx`, `examples/quantum/h2-starter.*`, `docs/user/quantum/**`, `{interpretation,replay,journey}.spec.ts` | A, B, C, D, F |
| H gates | 9 | `{parity,cross,a11y}.spec.ts`, `support/{gateRows,gateReporter}*`, `tests/e2e/quantum/{ci.steps.json,test_steps.py}`, `specs/requirements/08.yaml`, `release/evidence/08/**`, ADR additions | E, G |

A, B, C, D, E and F run at the same time. Longest chain: 1 -> 5 -> 8 -> 9.

## Tasks

`unit <path>` means `pnpm vitest run -c tests/web/vitest.config.ts --project unit <path>`; `browser <path>` the same with `--project browser`, under `heavy.py`. `e2e <name>` means `python3 tools/heavy.py -- pnpm exec playwright test -c tests/e2e/quantum/quantum.config.ts --project=chromium <name>`. Paths without a prefix are under `apps/web/src/editions/quantum/` or `tests/e2e/quantum/`.

### Task 1: Module skeleton, shared model and browser-test support

Every action that sends a single call is tested once against plan 05's `testServer` (recorded request and exact `navigate` arguments) and once against a dead port, in the task that adds it.

**Files:** Create `index.ts`, `index.test.ts`, `index.render.test.tsx`, `content.ts`, `content.test.ts`, `model/{starter,elements,orbitals,result}.ts` with tests, the nine `pages/*.tsx` shells with tests, their nine `ui/*View.tsx` shells with tests and stories, `tests/e2e/quantum/{quantum.config.ts,tsconfig.json,ci.steps.json,test_steps.py}`, `support/{helpers,pyscf}.ts`, `examples/quantum/{h2,water,h32_lines_bohr,h34_bohr}.xyz`.

**Interfaces:**
```ts
// model/starter.ts
type QcRaw = { basis: string; energyTol: string; rmsTol: string; residualTol: string; maxIterations: string; damping: string; screening: string;
  overlapThreshold: string; memoryMib: string; seed: string; diis: boolean; provider: "dense"|"packed"|"direct" };
const starterH2: Omit<QcRaw, "memoryMib">;                    // Q2
const h2Structure: QuantumStructure;                          // atomic units, z = ∓0.37 / BOHR_IN_ANGSTROM
const h2Starter: Starter;   // in index.ts; title and summary from content.ts; creates project "H2 starter", inline structure, PUT draft recipe (Q7); returns {to: `/quantum/projects/{id}/experiments/new`}; its `start(api)` imports `model/starter.ts` lazily and runs `starterFlow` with `perform(api, null, …)`: `Starter.start` receives no artifact client and the flow has no `rows` effect, so plan 05's `client` parameter must accept `null` (preflight checks it)
// model/elements.ts
function toDisplay(bohr: number, unit: "bohr"|"angstrom"): number;
const elements: readonly { z: number; symbol: string; covalentRadiusBohr: number }[];   // Z 1..10
function displayBonds(atoms: readonly { id: number; z: number; pos: Vec3 }[]): readonly [number, number][];
// model/orbitals.ts
function orbitalRows(energies: Float64Array, nOcc: number): { index: number; energy: number; occupancy: 0|2 }[];
// content.ts
const limits: readonly string[]; const interpretation: readonly string[]; const tutorial: readonly { title: string; body: string }[];
```
Page props (view shells render only the `<h1>`): `Molecule`, `Designer` `{projectId}`; `Study` `{studyId}`; `Reference` none; `ScfRun`, `EnergyRun`, `ScanStart` `{run: AttemptSnapshot; live: LiveRun}`; `FieldRun` `{run}`; `CompareContent` `{comparison: ComparisonResponse}`. A `pages/` file is the bound default component; its pure view (props only) is the `ui/` file of the same group.

`index.ts` statically imports only types, `react` and `content.ts`; every page is `React.lazy`. `views(run, live)`: action `scf` gives ids `scf`, `energy`, `fields`, `scan`; `field` gives `fields`. `parseRunExtras` keeps `{field?: UUID, iso?: number > 0, axis?: 0|1|2, slice?: integer >= 0, orbital?: integer >= 0}` and drops anything else; `parseCompareExtras` returns `{}`. `navItems`: Reference.

`quantum.config.ts` is `stackConfig({plan: 8, testDir: ".", browsers: ["chromium", "firefox", "webkit"]})`, with the gate reporter when `QUANTUM_GATES` names an output file (Task 9). It is not named `playwright.config.ts`, so `ci.py` does not run the whole directory as one step.
`ci.steps.json` has a `unit` step `uv run pytest tests/e2e/quantum` and these `e2e` steps (`heavy: true`, `stack: true`), each `pnpm exec playwright test -c tests/e2e/quantum/quantum.config.ts`, each starting its own stack, within the 1200 s step limit and runnable alone:

| Step | Arguments |
|---|---|
| `quantum-build` | `--project=chromium molecule.spec designer.spec` |
| `quantum-scf` | `--project=chromium scf.spec energy.spec` |
| `quantum-field` | `--project=chromium field.spec` |
| `quantum-scan` | `--project=chromium scan.spec` |
| `quantum-reference` | `--project=chromium reference.spec` |
| `quantum-compare` | `--project=chromium interpretation.spec replay.spec` |
| `quantum-journey` | `--project=chromium journey.spec` |
| `quantum-checks` | `--project=chromium parity.spec cross.spec` |
| `quantum-a11y` | `--project=chromium a11y.spec` |
| `quantum-browsers` | `--project=firefox --project=webkit journey.spec` |

`support/helpers.ts`: `seedMolecule(xyzText, units, charge?, multiplicity?) -> {projectId, structureId}`; `submitScf(structureId, projectId, over?: Partial<QcRaw>) -> attemptId`; `raw`, built only on plan 06's reader: `config(attemptId)` and `jobs(projectId) -> {count, states}` and `original(revisionId) -> sha256` by `sql`, `summary(attemptId)` and `rows(attemptId, artifact, offset?, count?)` by `stored` plus `read`, `corrupt(attemptId, artifact)` by the artifact's digest and `stack.py corrupt`; `shown(locator): Promise<number>` reads `data-value` and fails unless a unit and a validity badge are in its row or panel; `noText(page, pattern)` over main content, `aria-label`s and `title`s; `webglOff` (Chromium `--disable-webgl --disable-webgl2`).
`support/pyscf.ts`: `pyscfEnergies(cases: {name; basis; charge; atoms: {z; xyz_bohr}[]}[]): Promise<{name; e_total; converged}[]>` runs plan 03's `run.py --cases` in the `reference/pyscf` image with `--network=none`, mounting what `reference/pyscf/test_harness.py` mounts.

XYZ inputs: `h2.xyz` H at z = -0.37 and +0.37 (angstrom); `water.xyz` a water geometry (angstrom) tilted out of the axis planes; `h32_lines_bohr.xyz` for k = 0..15 H at `(4k, 0, 0)` and `(4k, 0, 1.4)`; `h34_bohr.xyz` the same for k = 0..16.

- [ ] Write tests: `index.test.ts` (`buildRegistry` accepts the module; `parseRunExtras({iso: "-1", axis: "3", slice: "2"})` gives `{slice: 2}`; view ids per action); `starter.test.ts` (`h2Structure` z values equal `∓0.37/0.529177210903` exactly; `validateStructure` returns no issue); `elements.test.ts` (H2 at 1.4 bohr gives one bond, at 6 bohr none); `orbitals.test.ts` (`nOcc` 1 gives occupancies 2, 0); `starter.test.ts` also `starterH2` `toEqual` `{basis: "sto-3g", energyTol: "1e-10", rmsTol: "1e-8", residualTol: "1e-8", maxIterations: "100", damping: "0", screening: "0", overlapThreshold: "1e-8", seed: "1", diis: false, provider: "dense"}`, charge 0 and multiplicity 1, and the `starterFlow` table; `result.test.ts` (three view states from literals); `index.test.ts` also runs `start` against dead port `http://127.0.0.1:1` and gets code `network`; `content.test.ts` (no string contains "UHF", "MP2", "DFT", "excitation" or "band gap"; `limits` names "closed-shell", "correlation", "STO-3G"); `test_steps.py` (every `*.spec.ts` in the directory is named by a chromium step of `ci.steps.json`).
- [ ] Run `unit apps/web/src/editions/quantum`; expect FAIL. Implement. Run; expect PASS. Build the web app once; three and ECharts are not in the initial chunk (`python3 tests/web/check_bundle.py --dist apps/web/dist --limit 358400`).
- [ ] Commit `feat(quantum): add edition module skeleton and browser test support`

**Acceptance:** supports every H; QNFR-801.

### Task 2: Molecule editor and charge/spin (DS-DQ01, DS-DQ02), Q-D01

**Files:** Create `model/moleculeForm.ts`, `ui/{ChargeSpinField,MoleculeEditor}.tsx`, `molecule.spec.ts`; replace `ui/MoleculeView.tsx`, `pages/Molecule.tsx`; siblings.

**Interfaces:**
```ts
function electrons(zs: readonly number[], charge: string, multiplicity: string): Result<{ nElectrons: number; nOcc: number }, readonly Issue[]>; // even, singlet
function angleDeg(a: Vec3, b: Vec3, c: Vec3): number;
type ChargeSpinFieldProps = { charge: string; multiplicity: string; electrons: number | null; issues: readonly Issue[]; onChange(v: {charge: string; multiplicity: string}): void };
```
Elements offered are Z 1 to 10. The units selector changes display only; stored values are bohr. Two selected nuclei give a distance, three an angle. Import requires units, charge, multiplicity, shows the preview with warnings and commits with `source: "import"`. Edits are draft edits through `useServerDraft(api, projectId).edit("structure", …)` and `StructureEditor`; "Commit revision" posts `source: "inline"` with `parentId` and clears the section. Atom ids are never reused.

- [ ] Unit tests: H2 charge "1" rejected at `/charge`, multiplicity "3" at `/multiplicity`; `angleDeg` of orthogonal unit vectors is 90; water with charge "0", "2", "-2" gives electrons and nOcc 10/5, 8/4, 12/6; inputs deep-frozen.
- [ ] e2e `T-Q-D01 T-Q-S02 molecule`: import `h2.xyz` as angstrom: the committed structure read by `GET /structures/:rid` has z equal to `±0.37/0.529177210903` within 1e-15; distance shows `0.74/0.529177210903` bohr and 0.74 angstrom; `raw original` SHA-256 equals the file's, computed in the test. Water angle equals Python `atan2` within 1e-10. Nuclei 0.099 bohr apart, charge 1, multiplicity 3, Z 11: each rejected in the form and by `POST` (422). Edit, undo, redo; reload after 3 s restores the autosaved draft; a second page on the same project ends in the conflict state with "Use server draft" and "Keep mine". Import water with charge -2 and commit: the stored `charge` is -2 and the form shows 12 electrons. Delete a nucleus and commit: second revision with `parentId` of the first and no reused id. Whole scenario again with `webglOff`, keyboard only.
- [ ] Run unit and `e2e molecule`; expect FAIL. Implement; stories `DS-DQ01/ChargeSpinField`, `DS-DQ02/MoleculeEditor` (loading, invalid, conflict, keyboard table), `DS-DQ08/MoleculeView`. Run; expect PASS.
- [ ] Commit `feat(quantum): add molecule editor with charge, spin and units`

**Acceptance:** Q-D01; H1.

### Task 3: Basis and method designer (DS-DQ03), Q-D02

**Files:** Create `model/basisForm.ts`, `ui/BasisMethodForm.tsx`, `designer.spec.ts`; replace `ui/DesignerView.tsx`, `pages/Designer.tsx`; siblings.

**Interfaces:**
```ts
function aoCount(shells: BasisSet["shells"], zs: readonly number[]): Result<number, readonly Issue[]>; // s=1, p=3; element without shells is an issue
function eriBytes(n: number, provider: QcRaw["provider"]): number;                    // 8n^4; 8M(M+1)/2 with M=n(n+1)/2; 0
function toRecipeInput(raw: QcRaw, structureId: string, sets: readonly BasisSet[], zs: readonly number[]): Result<RecipeInput, readonly Issue[]>;
```
`parameters` is `{basis: {name}, method: "rhf", scf: {guess: "core", …}, integrals: {provider, screening_threshold}, algebra: {backend: "pure", overlap_eigenvalue_threshold}, execution: {backend: "scalar", threads: 1, memory_budget_mib}}`. Method is fixed text "RHF", not a selector. Basis choices are the names in `editions[].basisSets`. The page shows shells per element, AO count, occupied count, basis name, version, source, sha256, ERI bytes and `estimateResources` memory per provider, and the limits. "Validate" calls `recipes/validate`; Submit creates the recipe then the job with `intentKey`; `gateAction` disables it with its reason. A draft recipe section is loaded into the form.

- [ ] Unit tests: water STO-3G AO 7, 6-31G 13; H2 STO-3G 2; a Z without shells gives an issue; `eriBytes(13, p)` for dense, packed, direct is 228488, 33488, 0; `toRecipeInput` of `{basis: "6-31g", energyTol: "1e-9", rmsTol: "2e-7", residualTol: "3e-6", maxIterations: "42", damping: "0.25", screening: "1e-11", overlapThreshold: "4e-8", memoryMib: "777", seed: "9", diis: true, provider: "packed"}` `toEqual` `{structureId, action: "scf", seed: 9, inputs: [], parameters: {basis: {name: "6-31g"}, method: "rhf", scf: {guess: "core", energy_tol_hartree: 1e-9, density_rms_tol: 2e-7, residual_tol: 3e-6, max_iterations: 42, damping: 0.25, diis: true}, integrals: {provider: "packed", screening_threshold: 1e-11}, algebra: {backend: "pure", overlap_eigenvalue_threshold: 4e-8}, execution: {backend: "scalar", threads: 1, memory_budget_mib: 777}}}` (F7); `"1e999"` yields an issue at the field path.
- [ ] e2e `T-Q-D02 T-Q-S03 designer`: for water and 6-31G the form shows 13 AO, 5 occupied and dense ERI `228488` bytes; the digest shown equals the catalog entry's `sha256` read from `packages/domain-core/data/basis-catalog.json` by the test. The submitted request body has `basis: {name}` and no `shells`; `raw config` basis equals the whole catalog entry. A `POST` that supplies `shells`, an unknown basis name, or `method: "uhf"` is rejected with no recipe row added (project detail unchanged). No "UHF", "MP2" or "DFT" on the page. `h34_bohr.xyz` with 6-31G (68 AO) is disabled with the reason and refused by the API. Double click on Submit leaves `raw jobs` count +1.
- [ ] Run; expect FAIL. Implement; stories `DS-DQ03/BasisMethodForm` (valid, over limit, server rejection), `DS-DQ08/DesignerView`. Run; expect PASS.
- [ ] Commit `feat(quantum): add basis and method designer from catalog data`

**Acceptance:** Q-D02; QFR-811; F7.

### Task 4: SCF monitor and energy results (DS-DQ04, DS-DQ07 energy), Q-D03, Q-D05

**Files:** Create `model/scfView.ts`, `ui/{SCFMonitor,EnergyResults}.tsx`, `{scf,energy}.spec.ts`; replace `ui/{ScfRunView,EnergyRunView}.tsx`, `pages/{ScfRun,EnergyRun}.tsx`; siblings.

**Interfaces:**
```ts
type ScfRow = { iter: number; eTotal: number; deltaE: number | null; deltaP: number; residual: number; diis: number }; // iteration 1: NaN in the trace, missing key in events -> null
function scfRowsFromSeries(s: readonly MetricsSample[]): (ScfRow | { gap: true })[];
function scfRowsFromTrace(columns: readonly string[], rows: Float64Array): ScfRow[];
function logPoints(values: readonly (number|null)[]): { values: (number|null)[]; dropped: number }; // log10; values <= 0 are gaps and counted
// units: energies "hartree", checks "1"; scf_trace.bsar is "mixed", so the trace columns e_total and delta_e are "hartree" and the rest "1"
function energyView(summary: ResultManifest["summary"]): { energies: { id: "e_elec"|"e_nuclear"|"e_total"; value: number; unit: string }[] /* [] when nonconverged */;
  checks: { id: "trace_error"|"idempotency_error"|"commutator_residual"|"orthogonality_error"; value: number; ok: boolean }[] };  // ok: value <= 1e-8
```
While running: state, "iteration N of at most M" (M from `ArtifactListResponse.config.scf.max_iterations`), an indeterminate progress bar, the rows received so far (no row is invented between events). Cancel is the shared shell's. After: trace table from `scf_trace.bsar`, chart "log10(residual)" with the dropped count stated, and in `EnergyView` `E_elec`, `E_nn`, `E_total` from the manifest summary, the four checks, the orbital table, "Run again" (Q6, `POST jobs` with the run's `recipeId` and `intentKey`, then navigate), CSV and PNG downloads, limits and manifest `limitations`. Nonconverged: trace only, badge "Not converged", no energy, no orbital table.

- [ ] Unit tests: iteration 1 delta is null from both sources (F5); a sample `{e_total: -1.5, delta_e: 0.2, delta_p: 0.03, residual: 0.004, diis_size: 5}` maps to those named fields, and a trace with shuffled columns maps by name; `logPoints([1e-2, 1, null, 0, -1])` is `{values: [-2, 0, null, null, null], dropped: 2}`; `energyView` gives each energy unit "hartree", `scfRowsFromTrace` columns carry the units above, and a summary with `trace_error: 1e-3` has only that check not ok; a series gap marker stays `{gap: true}`.
- [ ] e2e `T-Q-D03 T-Q-S05 scf`: H2 at z = 0 and 1.4 bohr, STO-3G: monitor shows rows and no `%` character in main content; after success the trace table equals `raw rows scf_trace.bsar`, row 1 ΔE "—"; `|E_total - e_total of fixtures/reference/quantum/pyscf (H2 STO-3G)| <= 1e-7`. `h32_lines_bohr.xyz` 6-31G with `provider: "direct"` and `maxIterations: "73"`: monitor shows "of at most 73" and at least one row while running, then is cancelled from the page and ends "Cancelled" with no energy element.
- [ ] e2e `T-Q-D05 T-Q-S17 T-Q-A19 energy`: the three energies equal `raw summary`; `|E_total - (E_elec + E_nn)| <= 1e-10`; `E_nn` equals `1/1.4` within 1e-15; final residual < 1e-8; orbital energies equal `raw rows orbital_energies.bsar`, indices 1-based; each of the four checks equals `raw summary`; `E_elec`, `E_nn`, `E_total` and every orbital energy show the unit "hartree". The downloaded SCF and orbital CSV rows equal `scf_trace.bsar` and `orbital_energies.bsar`, each PNG starts with the PNG signature, and the names are `<attemptId>-scf-trace.{csv,png}` and `<attemptId>-orbitals.{csv,png}`. "Run again" gives a new attempt with the same `config_sha256` and `e_total` within 1e-10. `max_iterations: 1` (F2): "Not converged", no `E_total` element, a `field` recipe on it is rejected (422), `POST /comparisons` with it is refused.
- [ ] Run; expect FAIL. Implement; stories `DS-DQ04/SCFMonitor` (running, converged, nonconverged, failed), `DS-DQ07/EnergyResults`, `DS-DQ08/ScfRunView`, `DS-DQ08/EnergyRunView`. Run; expect PASS.
- [ ] Commit `feat(quantum): add SCF monitor, energies and orbital table`

**Acceptance:** Q-D03, Q-D05, Q-A19; H4; F2, F5.

### Task 5: Orbital and density fields (DS-DQ05, DS-DQ06), Q-D04

**Files:** Create `model/{fieldRecipe,slices}.ts`, `ui/{OrbitalSelector,IsovalueField,ElectronicFieldViewport}.tsx`, `field.spec.ts`; replace `ui/FieldRunView.tsx`, `pages/FieldRun.tsx`; siblings.

**Interfaces:** Consumes `readRows` through `useArtifactClient`, `useMeshClient`, `isosurface`, `signedLobes`, `Viewport`, `orbitalColors`, `densityColor`.
```ts
function defaultGrid(nuclei: readonly Vec3[], spacing: number): Grid;              // Q5
function fieldRecipeInput(scfConfig: Record<string, unknown>, structureId: string, scfAttemptId: string,
  o: { quantity: "density"|"orbital"; orbital: number; grid: Grid }): RecipeInput; // config minus schema_version, edition, action, units, seed, structure; basis {name};
                                                    // orbital is the 1-based screen number; orbital_index = orbital-1, or 0 for density
function sliceValues(field: Float64Array, shape: [number,number,number], axis: 0|1|2, index: number): { width: number; height: number; values: Float64Array };
function sliceColors(values: Float64Array, signed: boolean, max: number, theme: "light"|"dark"): Uint8ClampedArray;
                                                    // RGB = legend colour of the sign (density colour if unsigned), alpha = round(255*|v|/max); [0,0,0,0] when v or max is 0
function sliceCsv(field: Float64Array, grid: Grid, axis: 0|1|2, index: number, units: string): string;
function clampView(q: { slice?: number; orbital?: number }, shape: [number,number,number], axis: 0|1|2, nOrbitals: number): { slice: number; orbital: number };
// ui/ElectronicFieldViewport.tsx (browser project)
function paintSlice(canvas: HTMLCanvasElement, width: number, height: number, rgba: Uint8ClampedArray): boolean;
// model/meshes.ts
function meshState(r: Result<Mesh, "shape"|"non_finite"|"too_large">): { kind: "ready"; mesh: Mesh } | { kind: "error"; code: string; message: string };
function lobeMeshes(m: { positive: Mesh; negative: Mesh }, theme: "light"|"dark"): { id: "+"|"-"; mesh: Mesh; color: string; label: string }[];
function meshBounds(m: Mesh): { min: Vec3; max: Vec3 };
```
`structureId` is the SCF recipe's structure (project detail). Submitting a field: quantity, orbital (from the table), grid; job `field` with input `scf`. The field attempt id goes to URL `field`, with `iso`, `axis`, `slice`. View: density one surface; orbital positive and negative lobes with legend "+" and "-" and the text "overall sign is arbitrary"; slices with a readout of the value at the cursor or arrow keys; table of grid metadata, integral, min, max; PNG and CSV of the slice. The viewport wrapper has `data-triangles` and `data-bounds` per mesh, computed from the mesh given to `Viewport`. Without WebGL there is no surface; slices and table remain.

- [ ] Unit tests: on a 2x3x4 ramp, `sliceValues` and `sliceCsv` give literal rows for each axis; `sliceColors([2,-2,0,-1], true, 2, "light")` is `[213,94,0,255, 0,114,178,255, 0,0,0,0, 0,114,178,128]` (dark: `#F08A3C`, `#56B4E9`), `max = 0` is all transparent, unsigned uses `densityColor`; `lobeMeshes` gives "+" the positive and "-" the negative legend colour and mesh; `meshBounds` of three literal points; `defaultGrid` for H2 and a 100 bohr molecule has `origin <= min-6`, `origin+(n-1)h >= max+6` and `n <= 128` on every axis; `fieldRecipeInput` gives `orbital_index` 0 for density and 1 for screen orbital 2, `inputs: [{name: "scf", attemptId}]`, `basis` with only `name` and no `inputs` inside `parameters`; `clampView({slice: 9999, orbital: 99}, [31,31,31], 2, 2)` is `{slice: 30, orbital: 2}`.
- [ ] Unit: a second call of `replacer()`'s function aborts the first signal and not the second.
- [ ] Component tests: the three bad arrays of the coverage table give `meshState` errors `shape`, `non_finite`, `too_large`, the view shows code and message and no mesh, and `client_mesh_failed` has exactly `code` and `attemptId`; `paintSlice` on a WebGL canvas is false and the view shows "Not available"; units are the manifest's strings (plan 03's table): density values `bohr^-3`, its integral `1`; orbital values `bohr^-3/2`, its integral `bohr^3/2`.
- [ ] e2e `T-Q-D04 T-Q-S06 T-Q-A17 field grid`: H2 1.4 bohr STO-3G, density and orbitals 1 and 2 on the grid of `fixtures/reference/quantum/pyscf/field-h2.json` (H2 1.4 bohr STO-3G; the test asserts its `case` name); `raw rows field.bsar` against the fixture has scaled max error <= 1e-6 (orbitals sign-aligned in the test with `s = sign(sum got*ref)`); the page shows units `bohr^-3` and `bohr^-3/2`, integral units `1` and `bohr^3/2`, origin, axes and shape. Box edge 12 bohr with spacing 0.4 then 0.2: the shown integral equals `sum*|det|` computed by the test from the raw values, the finer one is closer to 2 and within 1%.
- [ ] e2e `T-Q-A18 field surfaces`: orbital 2 shows two meshes, orbital 1 one; density one. For isovalue 0.02 then 0.05 on the density, triangle count changes, mesh bounds lie within one grid spacing of the Python bounding box of `field >= iso`, and `raw jobs` count is unchanged. For orbital 2 the centre of the "+" mesh's `data-bounds` lies on the same side of the molecular midpoint in z as the `psi`-weighted centre of the positive values in the raw file. Slice readout at three indices equals raw values exactly, and the downloaded slice CSV equals the raw slice for axis 0, 1 and 2. Screenshot PNG downloads. With `webglOff`, slices and table work. `raw corrupt field.bsar` (F1): HTTP 500 `integrity`, no surface, the error shown.
- [ ] Run; expect FAIL. Implement; stories `DS-DQ05/OrbitalSelector`, `DS-DQ05/IsovalueField`, `DS-DQ06/ElectronicFieldViewport` (density, lobes, slices, fallback, unconverged), `DS-DQ08/FieldRunView`. Run; expect PASS.
- [ ] Commit `feat(quantum): add orbital and density surfaces with slices`

**Acceptance:** Q-D04, Q-A17, Q-A18; H3; F1, F3.

### Task 6: H2 bond scan (DS-DQ07 scan), Q-D06

**Files:** Create `model/scan.ts`, `ui/BondScan.tsx`, `scan.spec.ts`; replace `ui/{ScanStartView,StudyView}.tsx`, `pages/{ScanStart,Study}.tsx`; siblings.

**Interfaces:**
```ts
function parseDistances(raw: string, unit: "bohr"|"angstrom"): Result<number[], readonly Issue[]>; // 1..64, > 0.1 bohr, unique, returns bohr
function scanSeries(study: StudyResponse, summaries: ReadonlyMap<string, ResultManifest["summary"]>, relativeTo: "none"|"minimum"): { table: SeriesTable; excluded: number };
```
`canScan(zs: readonly number[]): boolean` is true only for two Z = 1. `scanSeries` sorts points by distance, so the chart joins true neighbours; `x.unit` is "bohr", `y[0].unit` "hartree", and with `relativeTo: "minimum"` its label is `E - E(point k)` with `k` the 1-based study point of the minimum, or `no reference point` when none succeeded. `ScanStart` posts `{projectId, recipeId, kind: "bond_scan", distancesBohr}` with an `Idempotency-Key` and goes to the study. For anything but two H it is disabled with "Bond scan supports H2 only". `Study` polls `GET /studies/:sid` every 2 s while a point is not terminal and shows `ScientificStudyPanel` with `BondScan` as children: distance in both units, state, iterations, `E_total`; the chart connects only neighbouring successful points; relative energies name their reference point; a point opens its run; Retry posts `retry`.

- [ ] Unit tests: `("0.5, 0.6", "angstrom")` divides each by 0.529177210903 and `("0.5,1.4", "bohr")` is `[0.5, 1.4]`; `""`, `"0.1"`, `"0.05"` and a duplicate are rejected; 64 values pass and 65 fail; energies `[-1.0, failed, -1.2, -1.1]` relative to the minimum give `[0.2, null, 0, 0.1]` within 1e-12, label `E - E(point 3)`, units bohr and hartree; all failed gives all null and `no reference point`; unsorted distances give a sorted `x` with aligned `y`; `canScan` is true for `[1,1]` and false for `[8,1,1]`, `[2,1]`, `[1]`; a non-accepted point is `null`, still present in `x`, and counted (F4); `buildChartOption` of that table has `null` at the point and `connectNulls` not `true`.
- [ ] Spike Q1: with `bqchem energy`, record iteration counts of H2 6-31G with `diis: false`, `damping: 0.5`, `max_iterations: 100` at 0.5, 0.6, 0.74, 0.9 angstrom and at one stretched candidate from 1.5, 2.0, 2.5, 3.0, 4.0. Pick the first candidate whose count is strictly above the other four (and succeeds); if none, repeat with `damping: 0.9`; if still none, stop and report. Put the chosen five distances and damping in the spec file, and the counts in the commit message.
- [ ] e2e `T-Q-D06 scan H2 only`: the scan view of a water run and of a HeH+ run (charge 1) is disabled with "Bond scan supports H2 only".
- [ ] e2e `T-Q-D06 T-Q-A20 scan converged`: submit the five distances, unsorted, with the Q1 recipe through the page. Each table row's `shown` `E_total` and iterations equal that point's `raw summary`. `raw config` of point i has second-nucleus z equal to `d_i/0.529177210903` exactly; five distinct `config_sha256`. `pyscfEnergies` on those bohr values with 6-31G: each `E_total` within 1e-7.
- [ ] e2e `T-Q-A20 scan failed point`: read the five `iterations` from `raw summary` of the run above and assert the stretched count is strictly largest (this assertion fails the test, it never skips). Set `L` = the largest of the other four, submit the same recipe with `max_iterations: L`, and scan again. Exactly the stretched point ends "Not converged"; the other four `E_total` equal the earlier doubles exactly. Its table cell is "—", its cell in the downloaded CSV is empty, text "1 excluded"; no value between neighbours appears. Retry it: one new attempt, again not converged, still one gap, `raw jobs` count +0 and attempts +1. The limit is computed from the same binary in the same test, and plan 03 proves two runs are bitwise equal, so no iteration count is frozen.
- [ ] e2e `T-Q-D06 scan cancelled point`: with one slot, submit the `h32_lines_bohr.xyz` direct run as a blocker and wait for `running`; submit the five distances with the starter settings (all `queued`); cancel point 3 from its run page; assert the blocker is still `running`; cancel the blocker. Point 3: "—", "1 excluded". Retry it: the gap fills with one new attempt and the excluded count is 0.
- [ ] Run unit and `e2e scan`; expect FAIL. Implement; stories `DS-DQ07/BondScan` (running, gap, relative), `DS-DQ08/ScanStartView`, `DS-DQ08/StudyView`. Run; expect PASS.
- [ ] Commit `feat(quantum): add H2 bond scan with failed points as gaps`

**Acceptance:** Q-D06, Q-A20; H5; F4.

### Task 7: References file and reference page, Q-D07

**Files:** Create `support/references.ts`, `reference.spec.ts`, `architecture/adr/08-quantum-workflows.md`; replace `ui/ReferenceView.tsx`, `pages/Reference.tsx`; siblings.

**Interfaces:**
```ts
// model/reference.ts
function referenceEntries(rows: readonly ReferenceRow[], workerDigest: string): (ReferenceRow & { current: boolean })[];  // Q- gates only
// support/references.ts
function referenceRows(o: { alter?: string }): Promise<ReferenceRow[]>;   // alter: case whose expected e_total gets +1e-6
```
For `fixtures/analytic/quantum/{h2-sto3g,h2o-sto3g}.json` it runs `bqchem energy` through `engineExec`, reads the PySCF fixture of the same name (same geometry, tested by plan 03), and returns `{gate: "Q-G07", datasetVersion: "pyscf-<pyscf_version>/<name>", measured: |e_total - ref|, tolerance: 1e-7, status, inputSha256: the fixture's input_sha256, engineDigest: "sha256:<digest of dist/bin/linux-<arch>/bqchem>", citation}`. A missing fixture throws. The rows are written to a temp file for `setReferences`. The shipped file is plan 09's `release_references.py` alone (program C6).
The page lists this edition's `capabilities.references` (gates starting `Q-`): dataset, version, measured, tolerance, status in words, input hash, worker digest, citation; `current` is false when `engineDigest` differs from the running digest ("Not run for this worker"). `onStartTutorial` runs `h2Starter`. `replay` is `{href, label: "H2 sample config"}` importing `examples/quantum/h2-starter.config.json?url` once Task 8 has committed it; this task passes `null`.

- [ ] Unit: `referenceEntries` drops an `M-` row, marks a foreign digest `current: false`, keeps `not_run`.
- [ ] e2e `T-Q-D07 reference`, tagged `@dev-stack` (the Playwright config sets `grepInvert: /@dev-stack/` when `BSTUDIO_BASE_URL` is set, and `/@shipped/` otherwise; a second test tagged `@shipped` checks that the quantum rows built into the image are present, `pass` and current): with `referenceRows({})` loaded by `setReferences`, each row on the page equals the JSON file and all `Q-G07` are "Passed"; the tutorial button creates the H2 starter. Load `referenceRows({alter: "h2-sto3g"})` (F6): row "Failed", API submit 422 `unsupported`; load the good rows again in `finally`, API submit works, and end with `setReferences(null)`. A file whose `engineDigest` is edited shows "Not run for this worker". With no file the page says no results are loaded.
- [ ] Run; expect FAIL. Implement; story `DS-DQ08/ReferenceView` (pass, fail, not run). Run; expect PASS.
- [ ] Commit `feat(quantum): add reference results for the running worker`

**Acceptance:** Q-D07; QFR-810; H7; F6.

### Task 8: Compare, replay and repeat, interpretation, H2 starter, user docs, Q-D08

**Files:** Create `model/compare.ts`, `examples/quantum/h2-starter.{config,expected}.json`, `docs/user/quantum/{h2-starter,reference,limits}.md`, `{interpretation,replay,journey}.spec.ts`; replace `ui/CompareView.tsx`, `pages/CompareContent.tsx`; modify `pages/Reference.tsx` only for the `replay` prop; siblings.

**Interfaces:**
```ts
function compareRows(c: ComparisonResponse, configs: ReadonlyMap<string, Record<string, unknown>>):
  { attemptId: string; basis: string; basisVersion: string; method: string; eTotal: number | null; units: string }[];
function modelsDiffer(c: ComparisonResponse): boolean;   // any difference under /basis or /method
```
Compare shows energies with basis, version and method per run and the `differences` table; when `modelsDiffer`, the heading "Different models: not a numerical error"; no orbital is shown or compared by sign. Run and compare views carry `interpretation` (method, basis with version, units, finite basis, no electron correlation, arbitrary orbital sign) and the limits.
`docs/user/quantum/h2-starter.md` is a numbered list; each step names its control in bold exactly as on screen.

- [ ] Unit tests: `compareRows` of two literal runs (sto-3g, version 1, -1.1 hartree; 6-31g, version 2, -1.3 hartree) `toEqual` two literal rows with attempt ids, method "rhf" and units; `modelsDiffer` true for `/basis/sha256` and `/method`, false for `/seed`; a run without `e_total` gives `null`.
- [ ] e2e `T-Q-D08 interpretation`: run page text contains "RHF", "STO-3G" and each manifest limitation verbatim, and `E_total` shows the unit "hartree", positions "bohr"; `noText` finds no "UHF", "MP2", "DFT", "excitation", "band gap". two STO-3G runs compare with each energy equal to its `raw summary` and no "Different models" heading; STO-3G versus 6-31G is refused, then with "allow model differences" shows the heading and `/basis` rows; the nonconverged run is refused and has no value without "Not converged".
- [ ] e2e `T-Q-S07 T-Q-S08 replay`: export the H2 starter run; Python `zipfile` verifies every line of `checksums.sha256` and the ZIP SHA-256 equals the shown one. `engineExec(["sha256sum", "/opt/workers/bqchem"])` equals the attempt's worker digest. Feed the request line of `REPLAY.md` and the exported `config.json` to that binary through `engineExec`: `density.bsar`, `scf_trace.bsar` and `orbital_energies.bsar` bytes equal the exported ones and `e_total` equals the shown double exactly. Submitting the same parameters again gives the same `config_sha256` and `e_total` within 1e-10; a changed tolerance gives a different digest.
- [ ] Sample: save the starter run's `raw config` bytes as `h2-starter.config.json` and `{e_total, units, engineVersion}` from its summary as `h2-starter.expected.json`. Test in `replay.spec.ts`: running the committed config with the engine binary gives the expected `e_total` within 1e-10, and `pyscfEnergies` of its nuclei agrees within 1e-7. The reference page link downloads exactly these bytes.
- [ ] e2e `T-Q-S14 journey`: parse the bold labels of `h2-starter.md` and click them in order from `/`: starter, Submit, density field, Export; finishes in < 600 s with the ZIP downloaded. Change one label in a temp copy of the doc: the journey fails.
- [ ] Run; expect FAIL. Implement; story `DS-DQ08/CompareView`. Write `reference.md` (what is checked, against what, and what a failed row does) and `limits.md` (the Scope limits). Run all specs; expect PASS.
- [ ] Commit `feat(quantum): add comparison, replay sample, H2 starter docs`

**Acceptance:** Q-D08; QFR-812, QNFR-803; H6, H8.

### Task 9: Parity, accessibility, budget and gate report

**Files:** Create `{parity,cross,a11y}.spec.ts`, `support/{gateRows,gateReporter}.ts`, `support/gateRows.test.ts`, `specs/requirements/08.yaml`, `release/evidence/08/`; modify `tests/e2e/quantum/{ci.steps.json,test_steps.py}`; extend the ADR.

**Interfaces:**
```ts
type Row = { gate: string; status: "pass"|"fail"; tests: string[]; observed: Record<string, unknown>; target: string; commit: string;
  workerDigests: { bqchem: string }; arch: "arm64"|"amd64" };
function gateRows(results: readonly { title: string; status: "passed"|"failed"|"skipped"|"timedOut"|"interrupted"; observed: Record<string, unknown> }[],
  meta: { commit: string; digest: string; arch: "arm64"|"amd64" }): Row[];
```
Gates: Q-A17, Q-A18, Q-A19, Q-A20, Q-S03, Q-S05, Q-S06, Q-S07, Q-S08, Q-S17. A gate is the set of tests whose title contains `T-<gate>`; none, or any not `passed`, is `fail`. Scenarios attach their observed numbers with `test.info().attach("observed", …)`. The reporter writes the file named by `QUANTUM_GATES` from that run's results only; the CI steps do not set it.

Parity table, each sent through the form, `api()`, and the worker CLI through `engineExec` (`energy`, or `field` for grid rows; exit 1 and the code in its `qc.error` line). UI and API must agree on `path`. One valid input of each kind is accepted by all three.

| Input | CLI code |
|---|---|
| odd electrons; triplet | `invalid_electronic_state` |
| nuclei 0.099 bohr apart | `overlapping_atoms` |
| Z 11; unknown basis name | `unsupported_model` |
| non-finite number | `non_finite` |
| memory budget 1 MiB | `budget_exceeded` |
| `max_iterations` 1001; grid axis 129; singular grid axes | `invalid_shape` |

- [ ] `cross.spec.ts`, the assertions that need two groups' views: `T-Q-D05 cross`: on a `max_iterations: 1` run the fields view is disabled with the reason; `T-Q-D07 cross`, tagged `@dev-stack`: with `referenceRows({alter: "h2-sto3g"})` loaded, the designer's Submit is disabled with "Reference check failed for this worker", and after the good rows it submits; `setReferences(null)` in `finally`.
- [ ] `ci.steps.json` adds a `unit` step `pnpm vitest run --root tests/e2e/quantum/support`; `test_steps.py` now also checks that every name in a step is a file. `gateRows.test.ts`: a missing test gives `fail` (F8), `skipped` gives `fail`, all passed gives `pass`, ten rows. Write `parity.spec.ts`, and `a11y.spec.ts`: `expectAccessible` and `watchPage` on every quantum page and run view in both themes at 360, 768, 1024, 1440 and 200% zoom, including while a surface and a chart render.
- [ ] Run; expect FAIL where rules differ. A difference inside `editions/quantum` is fixed here with its own test; a difference in `domain-core`, the API or the engine stops the run with a report. Expect PASS.
- [ ] Mutation checks (commit first, mutate a scratch copy): F3, F4, F5, F7, F8 each make the named test fail; save the output under `release/evidence/08/`.
- [ ] Write `specs/requirements/08.yaml` (Part 2 table), copy the Q1 answer into the ADR. Full gate: `python3 tools/ci.py all --plan 08` (every `quantum-*` step; save each step's duration to `release/evidence/08/steps.json`, and split a step over 900 s); `check_bundle.py --limit 358400`; `a11y.spec.ts` also asserts that every quantum route and view shows content beyond its `<h1>`; then one run of all specs for the gate rows, `QUANTUM_GATES=release/evidence/08/gates.json python3 tools/heavy.py --timeout-s 7200 -- pnpm exec playwright test -c tests/e2e/quantum/quantum.config.ts --project=chromium`; every row is `pass`.
- [ ] `python3 tools/heavy.py -- python3 tools/mutate.py --critical <the coverage section's critical files> --paths <the other files> --out release/evidence/08/mutate.json` exits 0.
- [ ] `python3 tools/ci.py coverage --plan 08` exits 0; `python3 tools/check_tests.py --plan 08` exits 0.
- [ ] Final review of the whole branch by one reviewer (program rule 6).
- [ ] Commit `test(quantum): gate quantum workflows, rule parity and accessibility`

**Acceptance:** H1, H2; Q-A17 to Q-A20; QNFR-801; F8.

# Part 2: test specification

Tasks state the assertions. This part gives what each check must not share with the code under test, and the requirement map.

| Test file | Extra assertions |
|---|---|
| `model/*.test.ts` | every input deep frozen; unit conversion round trip within 1e-15; `aoCount` equals the length of `ao_labels` in each PySCF case |
| `ui/*.test.tsx`, `pages/*.test.tsx` | loading, empty, error, unavailable and partial states; no `fetch` call recorded from `ui/` |
| `ui/*`, `pages/*` with client events | each of the three events has its exact key set |

| Oracle | Independent of | Shared, and covered by |
|---|---|---|
| `bsim_read.py` decode (plan 06) | API, TypeScript reader | `.bsar` format; plan 04 and 05 format tests |
| PySCF fixtures and container runs | Blood integrals and SCF | pinned basis file; plan 03 basis tests |
| Python field bounds and integral | browser mesher and summary | grid order; checked against the PySCF grid fixture |
| Replay of the exported request | scheduler, store, API | the same binary, which is the claim |

`specs/requirements/08.yaml` marks these `proven`. The test name is the start of a Playwright title (one title may carry several).

| Requirement | Test name | File |
|---|---|---|
| Q-D01 | `T-Q-D01` | `molecule.spec.ts` |
| Q-D02 | `T-Q-D02` | `designer.spec.ts` |
| Q-D03 | `T-Q-D03` | `scf.spec.ts` |
| Q-D04 | `T-Q-D04` | `field.spec.ts` |
| Q-D05 | `T-Q-D05` | `energy.spec.ts` |
| Q-D06 | `T-Q-D06` | `scan.spec.ts` |
| Q-D07 | `T-Q-D07` | `reference.spec.ts` |
| Q-D08 | `T-Q-D08` | `interpretation.spec.ts` |
| Q-S03 | `T-Q-S03` | `designer.spec.ts` |
| Q-S05 | `T-Q-S05` | `scf.spec.ts` |
| Q-S06 | `T-Q-S06` | `field.spec.ts` |
| Q-S07 | `T-Q-S07` | `replay.spec.ts` |
| Q-S08 | `T-Q-S08` | `replay.spec.ts` |
| Q-S17 | `T-Q-S17` | `energy.spec.ts` |

Q-S02 is proven by plans 04 and 06; `T-Q-S02` adds browser evidence and is not claimed here. Q-S14 is plan 09's; `T-Q-S14` is its scripted input.
