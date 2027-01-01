# Web Foundation Implementation Plan

Part 1: design system, science UI kit, web client, app shell, the edition plug-in point and the edition-neutral pages. Part 2: test specification.

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development or superpowers:executing-plans. Steps use `- [ ]` checkboxes. Read [00 program](2026-12-30-00-program.md) and MAT 1.4, 1.5, B02, B03, B08, B09, B14, QC 1.5 and DQ3 first.

**Goal:** A CSP-clean React workbench for one local user, where both editions share tokens, components, data access and pages, and where every value on screen is a value the server or an artifact supplied.

**Architecture:** Pure functions (tokens, parsers, reducers, meshing, decimation, chart options) sit under thin React components. `packages/ui` and `packages/ui-science` take typed view models and intent callbacks and never fetch. Only `packages/web-client` talks HTTP, and only `apps/web` binds it to routes. Decoding and meshing run in Web Workers. The built app is static files that the Deno API serves from its own origin. Each edition is a directory that the app discovers at build time.

**Tech Stack:** program table ("Stack and versions"), plus the web-only packages below, looked up 2026-12-30.

**Spec:** MAT 1.4, 1.5, B02, B03, B08, B09, B11, B14; QC 1.5, DQ3; program D21, D22, D23, D24, C6. Requirements M-S10, Q-S10, M-S19, Q-S19, M-S24, Q-S24. Gates: A21, the web parts of A22 and A24, and the bundle part of A01.

**Status:** 📋 PLANNED

This plan runs in wave 1 with no live backend. It starts no compose stack. Everything that needs the API is listed in "Handed to plan 06".

## What the operator does

1. Confirms the preflight gate (about 5 minutes once plan 01 is merged).
2. Hands this plan to an agent. No operator input during the run.
3. At the end, opens Storybook (`pnpm exec storybook dev -c apps/web/.storybook`, starts in under 2 minutes), reads the start page and run page stories in both themes, and switches to the forced WebGL fallback (under 10 minutes).
4. Approves the merge of `plan/05`.

## Logging and debugging

The program plan's rules apply to the server side. This plan adds no server log events. The browser sends no telemetry. It keeps a ring buffer of the last 200 client events in memory (`packages/web-client/src/clientLog.ts`, cap 64 KiB serialized), shown in Settings with a preview and downloadable by the user. Production builds record `info` and above and print nothing to the console; dev builds record `debug` and print. Fields allowed: `ts`, `level`, `event`, `code`, `traceId`, `attemptId`, `status`, `route` (pattern, not URL). Never recorded: structures, coordinates, names, filenames, raw error text. The logger accepts any event name and filters fields, so plans 07 and 08 add events without editing it.

| Event | Level | Emitter | Fields | Rate |
|---|---|---|---|---|
| `client_api_error` | info | http client | code, status, traceId, route | per failed request |
| `client_stream_state` | info | event stream | attemptId, status (`live`, `polling`, `stale`) | per change |
| `client_resync` | debug | event stream | attemptId, code (reason) | per resync |
| `client_artifact_rejected` | info | artifact reader | code (`shape`, `range`, `length`, `header`, `integrity`, `http`) | per failure |
| `client_webgl_lost` | info | viewport | code (`lost`, `restored`, `unavailable`) | per change |
| `client_draft_state` | info | draft sync | status (`conflict`, `failed`, `saved`) | per change to or from a failure |
| `client_update_available` | info | app shell | code (`version_mismatch`) | once per server version |

Each event has a test that triggers it and asserts the exact field set. Runbook: a user report starts with the `traceId` shown on every error notice; match it to `http_request` in `docker compose logs app`.

## Scope

In: `packages/design-tokens`, `packages/ui` (including `ReferencePanel`, `ScientificStudyPanel`, `DomainInspector`, which plans 07 and 08 use but may not edit), `packages/ui-science`, `packages/web-client`, `apps/web` except `src/editions`, `tests/web`; DS-A01, DS-A02, DS-M01 to M03, DS-O01 to O05, DS-T01, DS-P01 for the start page, project page, jobs queue, run shell, compare shell, settings, docs, about and not found; the edition plug-in point.

Out: every DS-DM* and DS-DQ* component, the structure, experiment, study and reference pages, starters and the `EditionModule` values (plans 07 and 08, under `apps/web/src/editions/<edition>/`). Every test against a live API (plan 06). Serving the files and setting response headers (plan 04). Timing, frame rate, load, manual VoiceOver and the usability study (plan 09).

## Stack and versions

Program pins apply (React 19.3.1, Vite 8.4.6, TypeScript 5.9.x, TanStack Router 1.172.1 / Query 5.109.0 / Table 9.3.8 / Virtual 3.15.5, three 0.188.0, R3F 9.8.2, drei 10.7.9, ECharts 6.1.0, radix-ui 1.10.1, Tailwind 4.3.5, Storybook 11.1.2, Vitest 5.1.2, Playwright 1.66.1, fast-check 5.0.1). Also used: `@storybook/react-vite`, `@storybook/addon-a11y`, `@storybook/addon-vitest` 11.1.2; `@vitest/browser-playwright` 5.1.2; `@axe-core/playwright` 4.14.1; `@vitejs/plugin-react` 6.4.0; `@tailwindcss/vite` 4.3.5. Plan 01 pins all of them in the manifests; a missing package is a contract change (program rule 4). Before writing code against a library, read its current docs (context7 or the installed type definitions).

## Gaps this plan closes

| Gap after plan 01 | Closed by |
|---|---|
| No shared components or tokens | Tasks 1 to 3, 11 to 13 |
| No typed client, reconnect logic, stale state or draft sync | Tasks 4, 5, 10 |
| No way to read `.bsar` rows in a browser or draw fields | Tasks 6 to 9 |
| No product shell, and no way for an edition to join it | Tasks 14 to 17 |
| No CSP, bundle budget or accessibility evidence | Tasks 18, 19 |

## Alternatives considered

| Choice | Alternative | Why this one |
|---|---|---|
| Read `.bsar` as row windows through `GET /artifacts/:id/data?offset&count` | HTTP `Range` on the raw file, parsing the header in the browser | The API serves verified rows and sends dtype in `X-Bsim-*` headers; a second header parser in the browser has no job |
| Type-only imports from `@bstudio/contracts` | AJV compile in the browser | Runtime compile needs `unsafe-eval` |
| Own marching tetrahedra (about 120 lines, pure) | three's `MarchingCubes` addon; npm `isosurface`; own marching cubes | The addon is a metaball renderer bound to a cubic grid and a GPU object, so it cannot take QC's `origin/axes/shape` grid or run in a Web Worker as data. `isosurface` is long unmaintained and untyped. Marching cubes needs 256-case tables and has ambiguous faces that can leave holes. Tetrahedra need no table, are watertight by construction and test cleanly; the cost is about 2 to 3 times more triangles, acceptable at 128^3 |
| `<input type="text" inputmode="decimal">` | `type="number"` | A number input rewrites or blanks the raw string |
| Native `<dialog>` and `<select>`; Radix only for Tabs and Tooltip | Radix Dialog and Select | Those inject `<style>` elements, which `style-src 'self'` blocks |
| `EventSource` plus a silence watchdog, driven by a pure step function | `fetch` streaming SSE | Native `Last-Event-ID`; heartbeat comments are invisible to it, so the watchdog polls the snapshot. The pure step is testable with no server |
| Canvas tooltips (`renderMode: "richText"`) | ECharts HTML tooltips | HTML tooltips use style attributes that CSP blocks |
| `import.meta.glob` over `editions/*/index.ts` | A registry file that imports both editions | Plans 07 and 08 would both edit that file |

## Risks

| Risk | Handling | Pinned by |
|---|---|---|
| Event gaps cause silent wrong charts | Pure reducer asks for resync; property test | `reconcileEvent.test.ts` |
| Hung connection looks live | 15 s silence watchdog, 5 s poll timeout | `eventStream.test.ts`; live in W06-03 |
| A draft edit is lost or overwrites another tab's | Pure sync step with a property test | `draftSync.test.ts`; live in W06-04 |
| Decimation hides data or the selection | Deterministic, keeps selection, shows shown/total | `decimate.test.ts` |
| A dependency breaks CSP | Built harness served with the policy; listener for `securitypolicyviolation` | `csp.spec.ts` |
| Initial bundle pulls in three or ECharts, also through an edition's `index.ts` | Manifest walk and byte budget | `test_check_bundle.py` |
| The edition glob matches nothing and nobody notices until plan 07 | A test builds a probe edition and loads the real registry file | `editions.test.ts` |
| Contract shapes differ from what the pages assume | Types are imported from plan 01, never re-declared; `consumes.ts` fails to compile on a missing name or field | `tsc` in Task 1 |

## Coverage and hard-to-reach code

Counted: every source file under `packages/{design-tokens,ui,ui-science,web-client}/src` and `apps/web/src` except `src/editions`, and `tests/web/check_bundle.py`. Also counted: `apps/web/.storybook`. Test and story files, `*.config.ts` and TypeScript under `tests/web` are not sources (plan 10).

TypeScript is measured with `@vitest/coverage-v8` over the `unit`, `browser`, `storybook-light` and `storybook-dark` projects together. `coverage.include` in `tests/web/vitest.config.ts` lists `packages/*/src/**`, `apps/web/src/**` and `apps/web/.storybook/**`, so a file no test loads counts as 0%. `check_bundle.py` is measured with `coverage.py` and branches. The gate is `python3 tools/ci.py coverage --plan 05`: lines, branches and functions at 100.

| Hard to reach | How the test gets there |
|---|---|
| Code inside a Web Worker | each `*.worker.ts` is one `self.onmessage = create…Handler(…)` line; the handler is a plain module tested directly; the worker test also imports the worker module in the page, which runs that line under measurement |
| `main.tsx` | `main.test.tsx` adds `#root` and imports it |
| `.storybook/main.ts`, `preview.tsx` | `main.test.ts` imports the config; the storybook projects load the preview |
| `location.reload` | `AppProviders` takes `onRefresh`; `main.tsx` passes `location.reload.bind(location)` |
| 4,000,000-triangle cap; 256 MiB read cap | `maxTriangles` is a parameter; the byte cap is reached through `planRows`, which allocates nothing |
| Missing WebGL2; lost and restored context | `hasWebgl2` prop on `Viewport`; `WEBGL_lose_context` |
| Color scheme, reduced motion, coarse pointer | Chromium media emulation through `cdp()` |
| Timeouts, backoff, heartbeat | `timers`, `now`, `rand`, `sleep` and `heartbeatMs` are arguments |
| Development-only console printing | `createClientLog` takes `print`; `logLevel(dev)` is a pure function |
| Production chunk contents | a fixture build with the real plugin (Task 18) |

Critical files for the mutation check (every surviving change is killed): `parseNumeric`, `formatNumber`, `contrast`, `request`, `problem`, `http`, `intent`, `reconcileEvent`, `connectivity`, `streamStep`, `csv`, `chartOption`, `rows`, `artifactHandler`, `marchingTetrahedra`, `decimate`, `picking`, `draftReducer`, `draftSync`, `connectivityMonitor`, `attemptActions`, `flow`, `editionKit`, `search`, `version`, the four `viewModels`, `check_bundle.py`.

Expected rows in `specs/coverage/05.yaml`: none.

## Requirements

- **FR-1** Tokens MUST use the MAT 1.5 / QC 1.5 colors, type sizes, spacing and radius, in light and dark, per edition.
- **FR-2** Text MUST reach contrast 4.5:1 and control boundaries and focus rings 3:1 on both surfaces.
- **FR-3** Numeric inputs MUST keep the raw string and MUST show NaN and Infinity as errors, never blank, clamp or round them.
- **FR-4** Every API error MUST be shown with its `code` and `traceId`; `not_found` MUST render the not-found page.
- **FR-5** Job submit, retry, resume, study and export MUST send `Idempotency-Key`, reused on retry of the same intent.
- **FR-6** Query keys MUST include edition and revision.
- **FR-7** The client MUST NOT invent state: progress is shown only when the server sends it; missing values are gaps.
- **FR-8** With the server unreachable the UI MUST show stale or offline with the last confirmed time within 20 s and MUST block submit.
- **FR-9** Every scientific view MUST have a table alternative; every primary action MUST work by keyboard and without WebGL.
- **FR-10** Chart, table and CSV MUST come from one data structure, with units.
- **FR-11** Draft undo and redo MUST keep 50 steps.
- **FR-12** Every URL search parameter MUST be validated.
- **FR-13** Every shared DS ID MUST have a story titled `<DS-ID>/<Component>` with interaction and axe checks.
- **FR-14** An edition MUST join the app by adding `apps/web/src/editions/<edition>/index.ts` and no change to any other existing file.
- **FR-15** A cancelled materials `md` or `mc` attempt MUST offer Resume on the run and queue pages; a refusal (422) MUST be shown with its code.
- **FR-16** A structure or recipe draft MUST be sent 2,000 ms after the last edit; a conflict MUST be shown and never merged; leaving with unsent edits MUST warn.
- **FR-17** Delete of a project MUST ask for confirmation and state the purge date; a deleted project MUST be restorable from the start page.
- **FR-18** When the server's version differs from the bundle's, the UI MUST show a refresh prompt and MUST NOT reload by itself.
- **FR-19** The start page `/` MUST show recent projects and the starters of every registered edition.
- **FR-20** Settings MUST show preferences, storage use, the retention text and the diagnostics export.
- **NFR-1** Initial JavaScript MUST be <= 350 KiB gzip and MUST NOT contain three or ECharts.
- **NFR-2** The production build MUST run under `default-src 'self'` with no `unsafe-inline` and no `unsafe-eval`, and MUST request nothing from another origin.
- **NFR-3** Pages MUST reflow at 360, 768, 1024, 1440 px and 200% zoom without horizontal page scroll; touch targets MUST be >= 44 px on coarse pointers.
- **NFR-4** An idle viewport MUST render no frames.
- **NFR-5** Lines, branches and functions of every counted file MUST be 100% covered (program FR-6).

**Superseded by `docs/specs/2026-12-31-ux-redesign.md`, which wins over this plan** (recorded 2027-01-01):

- **FR-15**, §2 Pages: there is no queue page; `/jobs` redirects to My simulations, where Continue is offered.
- **FR-17** (restore "from the start page"), §5: deleted simulations are restored on My simulations.
- **FR-19** (recent projects on `/`), §4: Home shows examples and the last three runs.
- Where this plan says Project, Job, Experiment or Recipe on screen, §2 "One word per idea" replaces the label. Names in the
  API, types and stored data do not change.

## Acceptance: hypotheses and proofs

| ID | Hypothesis | Experiment and observable | Falsified if |
|---|---|---|---|
| H1 | Tokens are legible | Contrast computed for every text/surface and control pair, both themes and editions | any text pair < 4.5 or control pair < 3 |
| H2 | Input never changes what was typed | Property: for any string, the rendered input value equals `rawValue` | one string differs, or `NaN` shows no error |
| H3 | Event order cannot corrupt a run view | 1,000 seeded sequences with duplicates, swaps and drops, resync served by replay | final snapshot differs from the in-order one |
| H4 | Silence and failure become visible | `streamStep` driven with a clock; a real `EventSource` and API client on a dead port | no `stale` by 20,000 ms after the last confirmation, or `canSubmit` true while stale |
| H5 | The mesher is accurate and closed | Analytic sphere field, 48^3 | radial error above the bound, area or volume off > 1%, or an edge not shared by 2 triangles |
| H6 | Row-window reading equals the stored bytes | Every frame of little-endian fixture bytes on disk read by window | any element differs, or one frame read requests more than one row |
| H7 | The viewport degrades honestly | Force `WEBGL_lose_context`; pick in a decimated scene | no fallback, lost selection, wrong ID, or idle frames > 0 |
| H8 | The build is CSP-clean and within budget | Built harness and built app served with the policy; violation listener; manifest walk | any violation, any request to another origin, or bytes > 358,400 |
| H9 | Shared components and page views are accessible | axe on every story in both themes and on every page view; keyboard journeys; 4 widths and 200% | any serious or critical violation, unreachable action, or overflow |
| H10 | An edition plugs in by adding files only | Probe edition directory, real registry file loaded by Vite | the probe is not in the registry, or a bad module is accepted |
| H11 | Picture, table and file agree | Compare chart option data, table cells, CSV for a series with a gap and a NaN | any mismatch |
| H12 | Draft edits are never silently lost or merged | Property over random edit, timer, reply and conflict sequences on `draftSyncStep` | two `put` in flight, a `put` during conflict, or the last edit missing after quiescence |
| H13 | No line of the web code goes unrun | `ci.py coverage --plan 05`, then once more with one untested function added | any miss on the real tree, or exit 0 with the added function |

Thresholds added here: `T_STALE` 20 s; `T_PUBLIC_JS` 358,400 bytes gzip level 6; `T_FRAMES_IDLE` 0 over 2 s; `T_MESH` area and volume 1%.

| Given | When | Then | Req | Test |
|---|---|---|---|---|
| dark theme, quantum edition | tokens resolve | accent is `#86B4F4` | FR-1 | `themeCss.test.ts` |
| field holding `1e999` | blur | text kept, "not a finite number" shown | FR-3 | `NumericInput.test.tsx` |
| live run at seq 10 | event seq 13 arrives | resync, then 11 to 13 applied once | FR-7 | `reconcileEvent.test.ts` |
| stale connection | 20 s of silence, snapshot fails | badge "Stale", submit disabled, last time shown | FR-8 | `streamStep.test.ts` |
| 40,000 atoms | viewport mounts | "10,000 of 40,000 shown" | FR-9 | `decimate.test.ts` |
| cancelled `relax` run | queue renders | no Resume control | FR-15 | `viewModels.test.ts` |
| draft conflict | timer fires | nothing is sent | FR-16 | `draftSync.test.ts` |
| project with `purgeAt` | delete confirm | dialog names the project and the restore days | FR-17 | `ProjectList.test.tsx` |
| bundle `a1`, header `b2` | first API reply | refresh prompt | FR-18 | `version.test.ts` |
| registry holds a probe edition | start page renders | its starter is listed | FR-19, FR-14 | `Home.test.tsx` |

### Fault-injection matrix

| ID | One change | Expected |
|---|---|---|
| F1 | Set light muted ink to `#9AA3B2` | `contrast.test.ts` fails |
| F2 | Remove the gap branch in `reconcileEvent` | H3 property test fails |
| F3 | Problem body with `code:"integrity"` on status 500, and the same status without it | `integrity` and `http` respectively, no data returned |
| F4 | Row source returns 8 bytes short | `length` error, no data returned |
| F5 | Lose the WebGL context | fallback table and projection, `client_webgl_lost` |
| F6 | Set the glob in `app/editions.ts` to `../edition/*/index.ts` | `editions.test.ts` fails |
| F7 | Import `three` statically from the start page route | bundle check exits 1 |
| F8 | Delete one story file | `web-guards.test.ts` fails |
| F9 | Import a feature from `packages/ui` | `depcruise` fails |
| F10 | Add `style="color:red"` in an HTML string set as `innerHTML` in the harness | `csp.spec.ts` fails |
| F11 | Set the autosave delay to 0 ms | `draftSync.test.ts` fails |
| F12 | Remove the `aria-label` from the `IconButton` story | the storybook axe run fails |
| F13 | Add an untested exported function to `packages/ui/src/atoms/parseNumeric.ts` | `ci.py coverage --plan 05` exits 1 and names the file and line |

## Execution contract: one shot, nothing left open

The program contract applies. Additions: no component ships without its story and test; no page shows a control that does nothing; if a type, field or fixture in "Consumes from plan 01" is missing or differs, stop and report the exact difference. Do not hand-write a substitute type or fixture. This plan edits only `packages/{design-tokens,ui,ui-science,web-client}`, `apps/web` except `src/editions`, `tests/web`, `specs/requirements/05.yaml`, `specs/coverage/05.yaml`, `release/evidence/05/` and this file. Proof logs go to `release/evidence/05/` (command, output, git SHA).

## Preflight gate

| Needed | Check |
|---|---|
| Plan 01 merged; worktree `.claude/worktrees/plan-05` on `plan/05` | `git log --oneline -1 main`; `pnpm install --frozen-lockfile` |
| Every name in "Consumes from plan 01" | `packages/contracts/src/{api,props}.ts` and the listed fixtures exist; Task 1 compiles `tests/web/consumes.ts` |
| Plan 10 part A merged; `@vitest/coverage-v8` 5.1.2 in the root manifest | `python3 tools/ci.py coverage --help`; `pnpm ls -w @vitest/coverage-v8` |
| Playwright browsers | `pnpm exec playwright install chromium firefox webkit` |
| Disk >= 5 GB free | `df -h .` |
| Heavy lock | `python3 tools/heavy.py -- true` exits 0 |

Print the rows with results; if one fails, stop. Docker is not needed.

## Global Constraints

The program's apply, and every task passes plan 00 "Review of every task" before the next one starts. Tests use no `vi.mock`, `vi.fn` or `vi.spyOn`: callbacks push to arrays and HTTP tests use the real server of Task 1. Also: components are function components with readonly props; no global store mirroring server state; no `!` non-null assertion; no `dangerouslySetInnerHTML`; no external URL or CDN asset; `ui` imports only `design-tokens`, `domain-core` and `contracts` types (`import type`); `ui-science` adds `ui`; neither imports `web-client` or `apps`; `web-client` imports only `contracts` and `domain-core`. Browser suites, Storybook tests, Playwright and Vite builds run through `python3 tools/heavy.py --`, one at a time. No file under `apps/web/src` outside `src/editions` imports from a named edition directory.

## Review Focus

1. `reconcileEvent` and `streamStep`: can any order leave a gap, a double count, an endless resync or a live badge on a dead connection?
2. `draftSyncStep`: any order of reply, timer and conflict that drops an edit or overwrites silently.
3. Any place a missing, NaN, partial or nonconverged value could look like an accepted number.
4. Workers and GPU resources after route changes: terminated, disposed, stale results ignored.
5. Tests that compare a function with its own output (mesher, CSV, tokens).

## Decisions (all settled)

| # | Decision |
|---|---|
| W1 | Packages `@bstudio/{design-tokens,ui,ui-science,web-client}` beside plan 01's `contracts` and `domain-core`; the app package is `web`; plan 01 owns their dependency lists |
| W2 | Routes are the C6 list; `$edition` is `materials` or `quantum`; no other route exists |
| W3 | Stream `seq` is contiguous per attempt; anything else arrives as `resync` |
| W4 | Viewport instance budget 10,000 in 3D, 2,000 in the 2D projection; the table is virtualised and complete |
| W5 | Organisms needing science rendering live in `ui-science`; the rest live in `ui` |
| W6 | `theme.css` is generated text checked against `tokens.json` by a test |
| W7 | Theme preference is stored server-side; until it loads, pages follow the system setting |
| W8 | The spec names no IDs for the shell organisms, so they are filed under the closest ones: `SettingsPanel` and `ModelCapabilityPicker` DS-O02; `DomainInspector` DS-O01; `ShellNav`, `RunQueue`, `DiagnosticsPanel` and `ScientificStudyPanel` DS-O03; `ProjectList` and `ReferencePanel` DS-O05 |
| W9 | Versions are compared for equality, not order, so a restore to an older build also prompts |
| W10 | A page is `XxxView` (props only, storied as DS-P01) plus `XxxRoute` (binds queries; takes params and search as props) in one route file; only `app/router.tsx` knows the router |
| W11 | The start page is also the project list: C6 has no `/projects` route |
| W12 | Health checks are shown on `/about`: C6 has no status route |
| W13 | The shell owns every route. An edition supplies components for them, not route objects |
| W14 | Storybook config is `apps/web/.storybook`; Vitest and Playwright configs are under `tests/web`, so no root file is edited |
| W15 | A test that needs a browser is named `*.test.tsx`; every `*.test.ts` runs in Node. Editions follow the same rule |
| W16 | `progress` is a fraction from 0 to 1 everywhere (`ProgressProps`, run status, monitor, queue) |
| W17 | Artifact and mesh requests are cancelled only by the caller's `AbortSignal`; one request never cancels another |
| W18 | The number format preference reaches components through `NumberFormatProvider` in `ui`; plan 01 props do not change |
| W19 | App-wide connectivity comes from one heartbeat on `GET /health/live` every 5 s with a 5 s timeout |
| W20 | The HTTP test server is a real local server that records requests and replays replies. Every success body is a file of `packages/contracts/fixtures/api/` (or one with named fields changed) and is checked against its schema before it is sent; a body that fails the check fails the test. It holds no state and no logic. Behaviour of the real API is proven in plan 06 |
| W21 | An action of several dependent calls is a pure `Flow` (literal replies in, next call out); only `perform` talks to the server. Editions use this, not their own copy |

## Consumes from plan 01

Import with `import type`; define none again. Where a field name in plan 01 differs from the one written here, plan 01's name wins and the pages follow it; a missing piece of information is a contract change (program rule 4).

### `packages/contracts/src/api.ts`

| Routes (program C6, prefix `/api/v1`) | Types used here |
|---|---|
| `GET /capabilities` | `CapabilitiesResponse`: `retentionDays`, `editions[]` (`edition`, `actions`, `features`, `basisSets`), `limits`, `queue {running, queued, slots, maxQueued}`, `storage {usedBytes, freeBytes}`, `references[]`; `BasisSet` |
| `GET, POST /projects` (`?deleted&archived&q&cursor`); `GET, PATCH, DELETE /projects/:pid` (`If-Match: rowVersion` on PATCH); `POST /projects/:pid/restore` | `ProjectListResponse`, `ProjectSummary` (`rowVersion`, `archivedAt`, `deletedAt`, `purgeAt`), `ProjectDetail`, `CreateProjectRequest` (`duplicateOf`), `UpdateProjectRequest` |
| `GET, PUT /projects/:pid/draft` (`If-Match`) | `ProjectDraft {projectId, rowVersion, updatedAt, structure, recipe}` (sections are objects or null; no draft yet is `rowVersion: 0`), `PutDraftRequest {structure, recipe}`; stale is 409 |
| `GET /jobs?projectId&studyId&state&edition&cursor`; `GET /attempts/:aid`; `POST /attempts/:aid/{cancel,retry,resume}` (retry and resume with `Idempotency-Key`) | `JobListResponse`, `JobResponse`, `AttemptSnapshot`; resume answers 422 `unsupported` when not resumable |
| `GET /attempts/:aid/events?after` | `StreamEvent` (SSE event name = `type`) |
| `GET /attempts/:aid/artifacts`; `GET /artifacts/:id/data?offset&count` | `ArtifactListResponse`, `ArtifactInfo`, `ResultManifest`; data returns rows of dim 0 for `.bsar`, bytes otherwise, headers `X-Bsim-Dtype`, `X-Bsim-Offset`, at most 8,388,608 bytes |
| `POST /comparisons`, `GET /comparisons/:id` | `ComparisonRequest`, `ComparisonResponse`; incompatibility is a `Problem` with `issues` |
| `POST /exports`; `GET /exports/:id[/download]` | `ExportRequest`, `ExportResponse` |
| `GET, PATCH /preferences` (`If-Match`) | `PreferencesResponse`, `UpdatePreferencesRequest` |
| `POST /diagnostics/export` | `DiagnosticsRequest`, `DiagnosticsBundle` |
| `GET /health/ready` | `HealthResponse` (also in the body of a 503) |
| imports, structures, recipes, job submit, studies (called only by plans 07 and 08) | their `api.ts` request and response types |
| all | `Problem`, `Edition`, `AttemptState`, `Validity`; header `x-app-version` |

### `packages/contracts/src/props.ts`

Every field is `readonly`.

| Types | Fields this plan relies on |
|---|---|
| `ButtonProps`, `IconButtonProps` | `variant`, `size`, `busy`, `disabled`, `disabledReason`, `type`, `onPress`, `children`; icon button: `label`, `icon` |
| `InputProps`, `NumericInputProps`, `Option`, `SelectProps` | `id`, `value`, `onChange`, `disabled`, `readOnly`, `invalid`, `describedBy`; numeric: `rawValue`, `min`, `max`, `step`; option: `value`, `label`, `disabled` |
| `CheckboxProps`, `RadioProps`, `SliderProps`, `BadgeProps`, `ProgressProps`, `UnitTextProps` | `tone` (`neutral,success,warning,danger,info`), `text`; progress `value: number \| null`; unit text `value`, `unit`, `precision` |
| `FormFieldProps`, `QuantityFieldProps`, `ParameterRowProps` | field render prop `{id, describedBy, invalid}`; quantity `raw`, `unit`, `allowedUnits`, `errors` |
| `ValidityState`, `MetricValueProps`, `ValidityBadgeProps`, `RunStatusProps` | `accepted,partial,invalid,nonconverged,unavailable`; `state`, `phase`, `progress` |
| `FileDropzoneProps`, `ResourceEstimateCardProps`, `NetworkStatusProps`, `SaveStateProps` | `maxBytes`, `onReject("too_large"\|"wrong_type"\|"multiple")`; status `live,polling,stale,offline`, `lastConfirmedAt`; save `saved,unsaved,saving,conflict,failed`, `onReload` |
| `EmptyStateProps`, `ErrorNoticeProps`, `ConfirmActionProps`, `PaginationProps`, `SearchFilterProps`, `ChartLegendProps`, `ViewportToolbarProps`, `SelectionMeasurementProps` | error: `title`, `code`, `traceId`, `issues`, `onRetry`; confirm: `label`, `title`, `body`, `disabledReason`, `onConfirm` |
| `Column`, `SeriesTable`, `ScientificChartProps`, `ResultsTableProps` | column `id`, `label`, `unit`, `values`; chart `title`, `table`, `validity`, `limitations`, `onDownloadCsv`, `onDownloadPng` |
| `Atom`, `Mesh`, `ViewScene`, `ViewportProps`, `GeometryTableProps`, `RowEdit`, `StructureEditorProps` | atom `id`, `position`, `species`, `colorIndex`, `radius`; scene `atoms`, `cell`, `unit`, `meshes`; viewport `selectedIds`, `onSelect`, `onRendered`, `captureRef` |
| `ExperimentFormProps`, `ModelCapabilityPickerProps`, `ExecutionMonitorProps`, `DiagnosticsPanelProps`, `ComparePanelProps`, `ProvenancePanelProps`, `ExportDialogProps` | monitor `lastMetrics`, `events`, `network`, `canCancel`, `canRetry`, `canResume`, `denyReason`, `onResume` |
| `ShellNavProps`, `ProjectListProps`, `RunQueueProps` | project rows `deletedAt`, `purgeAt`; `onDelete`, `onRestore`; queue rows `canResume`; `onResume(attemptId)` |
| `SettingsPanelProps` | `preferences`, `storage`, `retention`, `diagnostics` (all `ReactNode`) |
| `ReferencePanelProps` | `entries` (`CapabilitiesResponse["references"][number] & {current: boolean}`), `replay: {href,label} \| null`, `onStartTutorial` |
| `ScientificStudyPanelProps` | `title`, `statisticNote`, `excluded`, `filter: AttemptState \| "all"`, `canRetry`, `points[] {index,label,state,validity,href}`, `onFilter`, `onRetry` |
| `DomainInspectorProps` | `title`, `limits: string[]`, `sections[] {id,title,rows[] {label,value,unit?}}` |
| `WorkbenchShellProps`, `EditorTemplateProps`, `RunTemplateProps` | shell `edition`, `topBar {breadcrumb,queueState}`, `nav`, `inspector`, `bottom`, `children`; run `views[] {id,label,content}`, `view`, `onView` |

### Fixtures and tooling

| From plan 01 | Used for |
|---|---|
| `packages/contracts/fixtures/api/*.json`, each validated against its schema: capabilities; project list (live and deleted rows); project detail; job list; attempt snapshots (running, succeeded, nonconverged, cancelled `md`); a stream event sequence; artifact lists (succeeded `md`, nonconverged `relax`); comparison and a comparison `Problem`; draft; export (succeeded); preferences; diagnostics; health (one failed check) | view models and page views in wave 1 |
| `@bstudio/domain-core`: `Result`, `DomainError`, `ErrorCode`, `Issue` | client, parsers |
| `.dependency-cruiser.cjs` rules for the import limits in Global Constraints, atoms -> molecules -> organisms -> templates, and no edition importing another | F9 |
| `tools/heavy.py`; `tools/ci.py`, which runs `tests/web/vitest.config.ts`, `tests/web/playwright.config.ts` and `tests/web/test_check_bundle.py` when present; `tools/check_mirror.py`; `tools/trace.py` | gates |

## Edition plug-in point

Plan 07 creates `apps/web/src/editions/materials/index.ts` and plan 08 creates `apps/web/src/editions/quantum/index.ts`. Each default-exports one `EditionModule`. Neither edits any other existing file.

```ts
// apps/web/src/app/editions.ts  (the whole mechanism)
import { buildRegistry, type EditionModule } from "./editionRegistry.ts";
const found = import.meta.glob<{ default: EditionModule }>("../editions/*/index.ts", { eager: true });
export const editionModules = buildRegistry(found);
```

```ts
// apps/web/src/app/editionRegistry.ts
type LiveRun = { series: readonly MetricsSample[]; warnings: readonly string[]; connectivity: Connectivity };
type Starter = { id: string; title: string; summary: string; start(api: Api): Promise<Result<{ to: string }, ApiError>> };
type EditionModule = {
  edition: Edition; title: string; summary: string;
  navItems(): readonly { label: string; to: string }[];
  starters: readonly Starter[];
  pages: { structure: ComponentType<{ projectId: string }>; experiment: ComponentType<{ projectId: string }>;
    study: ComponentType<{ studyId: string }>; reference: ComponentType };
  views(run: AttemptSnapshot, live: LiveRun): RunTemplateProps["views"];
  compareContent(c: ComparisonResponse): ReactNode;
  parseRunExtras(q: Record<string, unknown>): Record<string, string | number | boolean>;
  parseCompareExtras(q: Record<string, unknown>): Record<string, string | number | boolean>;  // e.g. analysis attempt ids
};
function buildRegistry(found: Record<string, { default?: EditionModule }>): ReadonlyMap<Edition, EditionModule>;
```

`buildRegistry` takes the directory name from the path and throws, naming the path, when there is no default export, the directory is not `materials` or `quantum`, or `default.edition` differs from the directory. A directory without `index.ts` is ignored. The edition's `index.ts` is in the initial bundle, so it statically imports only types, `react` and its own plain text; every page and view goes through `React.lazy(() => import(...))`.

What an edition may use: `@bstudio/{ui,ui-science,web-client,contracts,domain-core}`; `useNavigate` and `Link` of `@tanstack/react-router`; `app/providers.tsx` (`useApi`, `useArtifactClient`, `useMeshClient`, `useCapabilities`, `useConnectivity`); `app/editionKit.ts`; `app/flow.ts` and `app/useFlow.ts`; `features/drafts/application/useServerDraft.ts` (`useServerDraft(useApi(), projectId)`); `features/structure/model/draftReducer.ts`. Its `ui/*.stories.tsx` and `*.test.ts(x)` are picked up by the Storybook, Vitest and guard globs with no config change.

## File Structure

Every `x.ts(x)` below has one sibling `x.test.ts(x)` (program mirror rule); component files also have `x.stories.tsx`. `index.ts`, `main.tsx`, `*.worker.ts` and stories are exempt.

```text
packages/design-tokens/  tokens.json theme.css  src/{themeCss,contrast,scientificColors}.ts
packages/ui/src/         atoms/  molecules/  organisms/  templates/   (atoms/ also formatNumber.ts, numberFormat.tsx)
packages/ui-science/src/ units/{quantity,csv}.ts  table/ResultsTable.tsx  plot/{chartOption.ts,dataUrl.ts,ScientificChart.tsx}
                         fields/{rows,artifactClient,artifactHandler,marchingTetrahedra,meshClient,meshHandler}.ts
                         fields/{artifact,mesh}.worker.ts
                         viewer/{decimate,project2d,picking}.ts  viewer/{Scene3D,Projection2D,Viewport}.tsx
                         geometry/{GeometryTable,StructureEditor}.tsx
packages/web-client/src/ api/{problem,request,http,endpoints,intent}.ts  queries/keys.ts
                         event-stream/{reconcileEvent,connectivity,streamStep,eventStream}.ts  clientLog.ts
apps/web/.storybook/     main.ts preview.tsx
apps/web/src/            main.tsx  build/chunkModules.ts
                         app/{router,search,providers,errors,version,editionKit,editionRegistry,editions}
                         app/{connectivityMonitor,attemptActions,rootAttributes,flow,useFlow}.ts
                         app/UpdateBanner.tsx  features/structure/model/draftReducer.ts
                         features/drafts/{model/draftSync.ts,application/useServerDraft.ts}
                         features/{projects,jobs,results,comparison,export,settings}/{model,api}/
                         routes/{public,projects,edition,jobs,settings}/
tests/web/               vitest.config.ts playwright.config.ts tsconfig.json consumes.ts fixtures.ts harness/
                         testServer.ts testServer.test.ts
                         web-guards.test.ts csp.spec.ts a11y.spec.ts app.spec.ts check_bundle.py test_check_bundle.py
                         accessibility-checklist.md
```

## Parallel groups

Tasks in one group touch different files and may go to different agents at once. A group starts when the groups it waits for are committed.

| Group | Tasks | Files each task owns | Waits for |
|---|---|---|---|
| G1 tokens and test setup | 1 | `packages/design-tokens/**`, the barrels `packages/{ui,ui-science}/src/index.ts` (written once: they re-export `./atoms`, `./molecules`, `./organisms`, `./templates`, and `./units`, `./table`, `./plot`, `./viewer`, `./geometry`, `./fields`) with an empty `index.ts` in each folder, which the group that owns the folder then fills, `tests/web/{vitest.config.ts,playwright.config.ts,tsconfig.json,consumes.ts,fixtures.ts,testServer*}` | plan 01, plan 10 part A |
| G2a atoms | 2 | `apps/web/.storybook/**`, `packages/ui/src/atoms/**` | G1 |
| G2b client | 4 | `packages/web-client/src/{api,queries}/**`, `clientLog.ts`, `index.ts` | G1 |
| G2c reader and meshing | 7, then 8 (or two agents) | 7: `ui-science/src/fields/{rows,artifactClient,artifactHandler,artifact.worker}*`; 8: `fields/{marchingTetrahedra,meshClient,meshHandler,mesh.worker}*` and `fields/index.ts` (exports of both tasks) | G1 |
| G3a molecules | 3 | `packages/ui/src/molecules/**` | 2 |
| G3b events | 5 | `web-client/src/event-stream/**`, `index.ts` | 4 |
| G3c charts | 6 | `ui-science/src/{units,table,plot}/**` | 2 |
| G3d viewport | 9 | `ui-science/src/viewer/**`, `geometry/GeometryTable*` | 2 |
| G3e drafts | 10 | `apps/web/src/features/{structure,drafts}/**` | 4 |
| G4a organisms | 11 | `packages/ui/src/organisms/**` | 3 |
| G4b templates | 12 | `packages/ui/src/templates/**` | 3 |
| G4c editor | 13 | `ui-science/src/geometry/{StructureEditor*,index.ts}` | 3, 9 |
| G5 shell and plug-in | 14 | `apps/web/src/app/{search,providers,errors,version,editionKit,editionRegistry,editions,UpdateBanner,connectivityMonitor,attemptActions,rootAttributes,flow,useFlow}*`, `routes/public/**` | 5, 7, 8, 10, 12 |
| G6a projects and jobs | 15 | `features/{projects,jobs}/**`, `routes/{projects,jobs}/**` | 11, 14 |
| G6b run, compare, settings | 16 | `features/{results,comparison,export,settings}/**`, `routes/{edition,settings}/**` | 6, 9, 11, 14 |
| G7 wiring | 17 | `apps/web/{index.html,vite.config.ts,src/main*,src/app/router*,src/build/**}`, `tests/web/{app.spec.ts,playwright.config.ts}` | 15, 16 |
| G8 gates | 18, then 19 | 18: `tests/web/{harness/**,csp.spec.ts,check_bundle.py,test_check_bundle.py}`; 19: `tests/web/{a11y.spec.ts,web-guards.test.ts,accessibility-checklist.md}`, `specs/requirements/05.yaml`, `release/evidence/05/` (Task 19 also adds missing tests in any path of this plan, as nothing else runs then) | 13, 17 |

Longest chain: 1 -> 2 -> 3 -> 12 -> 14 -> 15 -> 17 -> 18 -> 19 (nine tasks).

## Handed to plan 06

These need the live stack (`tools/devstack.py --plan 06`, engine container, real workers). Plan 06 writes them under `tests/integration/web/`. A failure that is a defect in a plan 05 path is fixed there.

| ID | Test name (file) | Assertions |
|---|---|---|
| W06-01 | `client submits once per intent` (`web-client.test.ts`) | create a project; submit one job twice with the same idempotency key: same `attempt.id` and job count +1; `GET` of an unknown project gives `code: "not_found"`; every reply carries `x-app-version` |
| W06-02 | `reader equals python decode of a stored artifact` (`artifact-reader.spec.ts`) | every frame of a real `positions.bsar` read through `createArtifactClient` equals a Python `struct` decode of the stored file; `X-Bsim-Dtype` and `X-Bsim-Offset` match; a request whose caller aborts is rejected and its result dropped; after one byte of the file is flipped the client returns `integrity` and no chart renders (program F1) |
| W06-03 | `stale and resume after the server stops` (`reconnect.spec.ts`, serial, restores the stack in `finally`) | during a running job stop the `app` service for 30 s: "Stale" within 20 s with last confirmed time and submit disabled; after start: live, contiguous event list without repeats, same job count. Repeat with `pause`/`unpause` (hung, not closed). Open the stream with `after=0` on a finished run: each `seq` rendered once. Refresh, Back and deep link restore the view; closing the tab and reopening shows the job still running or finished |
| W06-04 | `autosave against the server` (`draft-sync.test.ts`) | edit, 1,900 ms: `GET` shows `rowVersion` 0; 2,600 ms: stored structure equals `{a:1}`; two syncs on one project: the second ends `conflict` and `GET` still shows the first; `keepMine` stores the second; after reload an unsaved draft is offered |
| W06-05 | `resume a cancelled md run` (`jobs.spec.ts`) | cancel a running long `md` run, Resume: a new attempt and the run page navigates to it; cancel a still-queued run, Resume: 422 `unsupported` shown and the same job count; a quantum run has no Resume |
| W06-06 | `project lifecycle, delete and restore` (`projects.spec.ts`) | create, rename, duplicate, archive, restore; two tabs rename: the second shows a conflict and the first name survives; delete: confirm names the restore days, project URL gives not found; restore from "Deleted": same structures and recipes |
| W06-07 | `run page shows only stored values` (`run.spec.ts`) | succeeded `md` run: summary with units and artifact digests; `relax` with `max_steps: 1`: "Not converged" on every value; live metrics chart and table agree |
| W06-08 | `export and compare` (`compare.spec.ts`) | downloaded ZIP's SHA-256 equals the shown one; comparing two runs with different sigma lists the reasons and no result table; "allow model differences" then succeeds and lists `differences`; an edition search parameter survives reload (with a registered edition, else run by plans 07 and 08) |
| W06-09 | `preferences, storage and diagnostics` (`settings.spec.ts`) | theme persists across reload; a stale `If-Match` shows the conflict; storage numbers equal the `capabilities` reply; downloaded diagnostics parses with exactly the `DiagnosticsBundle` keys and contains no project name |
| W06-10 | `health and not found` (`about.spec.ts`) | with Postgres stopped `/about` lists the failed check within 10 s; unknown attempt URL renders not found |
| W06-11 | `policy and headers from the real server` (`csp.spec.ts`) | response `Content-Security-Policy` equals the string in Task 18 on `/`, a deep link and an asset; HTML `Cache-Control: no-cache`; hashed assets `immutable`; no violation and no request to another origin while visiting every route including a live viewport, chart and field worker |
| W06-12 | `refresh prompt` (`version.spec.ts`) | app built with `APP_VERSION=e2e-old` against the API at `dev`: prompt shown, no navigation for 5 s; same versions: none |
| W06-13 | `full pages are accessible` (`a11y.spec.ts`) | for each route, each theme, widths 360/768/1024/1440 and 720x450 at `deviceScaleFactor` 2: no serious or critical axe violation, no horizontal overflow, one `h1`, focus moves to `main` on navigation; keyboard-only journey (create project, open queue, open run, download CSV, export), and again with WebGL disabled; `firefox` and `webkit` run `run` and `a11y` |

## Tasks

Commands run from the repo root. `unit P` = `pnpm exec vitest run -c tests/web/vitest.config.ts --project unit P`. `browser P` and `storybook` = `python3 tools/heavy.py -- pnpm exec vitest run -c tests/web/vitest.config.ts --project browser P` (or `--project storybook-light --project storybook-dark`). `e2e S` = `python3 tools/heavy.py -- pnpm exec playwright test -c tests/web/playwright.config.ts S`.

### Task 1: Test setup, contract check and design tokens

**Files:** Create `tests/web/{vitest.config.ts,playwright.config.ts,tsconfig.json,consumes.ts,fixtures.ts}`, `packages/design-tokens/{tokens.json,theme.css,src/*}`. Also `tests/web/testServer.ts`. Test: `themeCss.test.ts`, `theme.test.tsx`, `contrast.test.ts`, `scientificColors.test.ts`, `testServer.test.ts`.

**Interfaces:** Produces `tokens` (typed JSON), `renderThemeCss(t: Tokens): string`, `contrastRatio(fg: string, bg: string): number`, `orbitalColors(theme): {positive: string; negative: string}`, `speciesColor(index: number): string`, `densityColor(theme): string`. `fixtures.ts` exports one typed constant per fixture file in "Consumes from plan 01" (`import x from ".../fixtures/api/x.json"` with `satisfies`). Vitest projects `unit` (node), `browser` (Chromium, clipboard permission), `storybook-light`, `storybook-dark`, all including `packages/**` and `apps/web/src/**`; `unit` takes `*.test.ts`, also under `tests/web`, and `browser` takes `*.test.tsx` (W15). The config sets `define.__APP_VERSION__` to `"test"` and coverage (`provider: "v8"`, `include` as in "Coverage and hard-to-reach code", tests and stories left out).

`startTestServer(routes): Promise<{url: string; requests: {method, path, query, headers, body}[]; openStreams(): number; close(): Promise<void>}>` is a real `node:http` server on a free port with CORS headers. A route is a list of replies used in order, the last one repeating: `{status, headers?, json?, bytes?, sse?: StreamEvent[], hang?: true}`. Browser tests reach it through Vitest browser commands defined in the config (`startServer`, `serverRequests`, `serverStreams`, `stopServer`).

CSS variables are `--canvas`, `--raised`, `--ink`, `--accent` and one per row of the table below.

`tokens.json` values (spec values are marked; the rest are decided here and checked by H1):

| Role | Light | Dark |
|---|---|---|
| canvas (spec) / raised | `#F7F8FA` / `#FFFFFF` | `#171C24` / `#1F2530` |
| ink / inkMuted | `#171C24` / `#4A5363` | `#F7F8FA` / `#B4BCC9` |
| border (decorative) / borderStrong (controls) | `#D5DAE1` / `#6B7484` | `#343C4A` / `#7C8799` |
| accent materials (spec) / quantum (spec) | `#A23A4B` / `#285A9E` | `#E7909D` / `#86B4F4` |
| onAccent | `#FFFFFF` | `#171C24` |
| success / warning / danger / info | `#1E6B43` `#7A5200` `#A4231A` `#1F5F8B` | `#6FCF97` `#E5B567` `#FF8A80` `#7CC4F0` |
| orbital positive / negative | `#D55E00` / `#0072B2` | `#F08A3C` / `#56B4E9` |

Font stack `-apple-system, BlinkMacSystemFont, "Inter", system-ui, sans-serif` (no downloaded fonts); type `[12,14,16,20,28,36]`; space `[4,8,12,16,24,32,48]`; radius `[4,8,12]`; focus ring 2 px accent, offset 2 px; breakpoints `tablet 768`, `desktop 1280`; nav 224 px; inspector 320 px; `font-variant-numeric: tabular-nums` on `.num`. Selectors: `:root`, `@media (prefers-color-scheme: dark)`, `[data-theme]`, `[data-edition]`.

- [ ] Write the two configs, `tsconfig.json`, `consumes.ts` (an `import type` of every name in both contract tables, and for `CapabilitiesResponse`, `ProjectSummary` and `ProjectDraft` a type-level read of each listed field) and `fixtures.ts`. Run `pnpm exec tsc --noEmit -p tests/web/tsconfig.json`: any error means stop and report the difference.
- [ ] Write failing tests:
```ts
expect(tokens.type).toEqual([12,14,16,20,28,36]); expect(tokens.space).toEqual([4,8,12,16,24,32,48]); expect(tokens.radius).toEqual([4,8,12]);
expect(tokens.accent).toEqual({materials:{light:"#A23A4B",dark:"#E7909D"}, quantum:{light:"#285A9E",dark:"#86B4F4"}}); expect(readFileSync(themeCssPath,"utf8")).toBe(renderThemeCss(tokens));
expect(contrastRatio("#000000","#FFFFFF")).toBeCloseTo(21, 5); expect(textPairs(tokens).map(p => p.name).sort()).toEqual(TEXT_PAIR_NAMES);       // literal list of 36 names, "ink on canvas (light)"
expect(controlPairs(tokens).map(p => p.name).sort()).toEqual(CONTROL_PAIR_NAMES); // literal list of 20 names
for (const p of textPairs(tokens)) expect(contrastRatio(p.fg,p.bg), p.name).toBeGreaterThanOrEqual(4.5);
for (const p of controlPairs(tokens)) expect(contrastRatio(p.fg,p.bg), p.name).toBeGreaterThanOrEqual(3);
expect(orbitalColors("light")).toEqual({positive:"#D55E00",negative:"#0072B2"}); expect(orbitalColors("dark")).toEqual({positive:"#F08A3C",negative:"#56B4E9"});
```
`theme.test.tsx` loads `theme.css` and reads computed accent, canvas, ink for (`data-theme`, `data-edition`): light materials `#A23A4B #F7F8FA #171C24`; dark materials `#E7909D #171C24 #F7F8FA`; light quantum `#285A9E #F7F8FA #171C24`; dark quantum `#86B4F4 #171C24 #F7F8FA`; no theme, quantum, system dark: the dark quantum row.

`textPairs` covers ink, inkMuted, the four semantic colors and both accents on canvas and raised, plus onAccent on each accent, in both themes; `controlPairs` covers borderStrong, both focus colors and both orbital colors on canvas and raised. `testServer.test.ts`: two scripted replies come in order and the second repeats; the request record holds the exact method, path, query and body; `openStreams()` goes 1 to 0 when the client closes.
- [ ] Run `unit packages/design-tokens`, expect FAIL. Implement. Run it, `browser packages/design-tokens` and `pnpm exec depcruise packages apps`, expect PASS. Run F1 once, record the failure, restore from the commit.
- [ ] Run unit and browser together with `--coverage`: the report MUST list `themeCss.ts` as covered by each project alone. If browser coverage is empty, stop and report.
- [ ] Commit: `feat(web): add web test setup and design tokens with contrast checks`

**Acceptance:** H1, F1.

### Task 2: Storybook and atoms (DS-A01, DS-A02)

**Files:** Create `apps/web/.storybook/{main.ts,preview.tsx}`, `packages/ui/src/atoms/*`, `atoms/{parseNumeric.ts,formatNumber.ts,numberFormat.tsx}`. Test: one per atom, `parseNumeric.test.ts`, `formatNumber.test.ts`, `numberFormat.test.tsx`, `apps/web/.storybook/main.test.ts` (literal `stories` globs).

**Interfaces:** Consumes the atom prop types from `props.ts`. Produces the components `Button, IconButton, Input, NumericInput, Select` (native `<select>`), `Checkbox, Radio, Slider, Badge, Progress, UnitText, Text, Heading(level 1..4), Label, Spinner(label), Divider, Tooltip(content, children), Link(href, children), Skeleton(label), Code, ErrorText(id, children)` and:
```ts
type NumericParse = { kind: "ok"; value: number } | { kind: "empty" } | { kind: "incomplete" } | { kind: "invalid" }
  | { kind: "non_finite" } | { kind: "out_of_range"; value: number };
function parseNumeric(raw: string, limits?: { min?: number; max?: number }): NumericParse;
type NumberFormat = "auto" | "scientific";
function formatNumber(value: number, o?: { precision?: number; format?: NumberFormat }): string; // precision = significant digits, default 6
const NumberFormatProvider: FC<{ value: NumberFormat; children: ReactNode }>;  function useNumberFormat(): NumberFormat; // default "auto"
```

`NumericInput` renders `type="text" inputMode="decimal"`, never formats `rawValue`; arrow keys add `step` only when the current parse is `ok`. `parseNumeric` accepts `^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$`; `-`, `1e`, `.` are `incomplete`; `NaN`, `Infinity`, `-Infinity` and overflow are `non_finite`; hex, spaces inside and commas are `invalid`. `formatNumber` gives `String(Number(v.toPrecision(p)))` for `auto` and `v.toExponential(p-1)` for `scientific`, keeps `-0`, and prints `NaN`, `Infinity`, `-Infinity`. `NumericInput` renders its own message under the field: "not a finite number", "not a number" or "out of range" at once, "incomplete number" after blur. `UnitText` formats with `useNumberFormat()` and shows `—` with accessible text "not available" for null. A `progress` of null gives `role="progressbar"` with no `aria-valuenow`.

- [ ] Write failing tests:
```ts
expect(parseNumeric("1e999")).toEqual({kind:"non_finite"}); expect(parseNumeric("NaN")).toEqual({kind:"non_finite"});
expect(parseNumeric("0x10").kind).toBe("invalid"); expect(parseNumeric("1e").kind).toBe("incomplete"); expect(parseNumeric("-0.0")).toEqual({kind:"ok",value:-0});
// table, raw with {min:1,max:4} -> result: "5" out_of_range 5; "0" out_of_range 0; "1" ok 1; "4" ok 4; "" empty; "1,5" invalid
// formatNumber table: 0.1+0.2 -> "0.3"; 1234567 -> "1234570"; 1e-9 -> "1e-9"; -0 -> "-0"; NaN -> "NaN"; -Infinity -> "-Infinity";;   scientific precision 3: 1234567 -> "1.23e+6"; 0.000123456 -> "1.23e-4"
// UnitText: (null,"eV") "—"; (NaN,"eV") "NaN eV"; (Infinity,"eV") "Infinity eV"; (2.5,"1") "2.5"; 1234567 under a scientific provider "1.23457e+6 eV"
// NumericInput: "1e999" shows "not a finite number"; rawValue "1.5", step 0.5: ArrowUp -> onChange("2"), ArrowDown -> "1"; rawValue "1e": no call
fc.assert(fc.property(fc.string(), s => { const r = render(<NumericInput id="n" rawValue={s} onChange={()=>{}}/>);
  const ok = r.container.querySelector("input")!.value === s.replace(/[\r\n]/g,""); r.unmount(); return ok; }));
// Button: busy -> aria-busy="true", click and Enter do not call onPress; disabledReason is linked by aria-describedby; Progress value=null -> role=progressbar without aria-valuenow
```
(Text inputs strip line breaks by HTML rule, so the property removes only those.)
- [ ] Run `browser packages/ui/src/atoms`, expect FAIL.
- [ ] Implement atoms and stories titled `DS-A01/<Component>` (Button, IconButton, inputs, Link) and `DS-A02/<Component>` (the rest). `main.ts` `stories` covers `packages/{ui,ui-science}/src/**`, `apps/web/src/editions/*/ui/**` (empty until plans 07 and 08) and `apps/web/src/routes/**`. `preview.tsx` sets `parameters.a11y.test = "error"`, theme and edition toolbars, `initialGlobals.theme` from `STORYBOOK_THEME`, and viewports 360 and 1440. Play functions use `storybook/test`; each interactive atom covers keyboard activation, focus visibility and disabled.
- [ ] Run unit, browser and storybook, expect PASS. Run F12 once. Run the storybook projects alone with `--coverage`: the atom files MUST appear; if not, stop and report.
- [ ] Commit: `feat(ui): add accessible atoms with raw-preserving numeric input and storybook checks`

**Acceptance:** H2, FR-3, FR-13, F12.

### Task 3: Molecules (DS-M01 to DS-M03)

**Files:** Create `packages/ui/src/molecules/*`. Test: one per molecule.

**Interfaces:** Consumes Task 2 atoms and the molecule prop types. Produces one component per type: `FormField, QuantityField, ParameterRow, MetricValue, ValidityBadge, RunStatus, FileDropzone, ResourceEstimateCard, NetworkStatus, SaveState, EmptyState, ErrorNotice, ConfirmAction` (native `<dialog>`), `Pagination, SearchFilter, ChartLegend, ViewportToolbar, SelectionMeasurement`.

- [ ] Write failing tests. `it.each` over the five states, `ValidityBadge` and `MetricValue` (value 2, unit `eV`): the badge words are "Accepted", "Partial", "Invalid", "Not converged", "Not available"; `MetricValue` shows `2 eV` with no badge when accepted, `2 eV` plus the word for partial, invalid and nonconverged, and `—` plus "Not available" (never `2`) when unavailable.

| Component | Input -> expected |
|---|---|
| `RunStatus` | `progress: null` indeterminate, no `%`; `0.25` shows "25%" |
| `FileDropzone` (`accept: [".xyz"]`) | `maxBytes + 1` -> `onReject("too_large")`; exactly `maxBytes` -> `onFile`; `a.txt` -> `wrong_type`; two files -> `multiple`; disabled -> no callback; Enter opens the picker |
| `NetworkStatus` | stale with a time shows "Stale" and that time; live, polling, offline show "Live", "Polling", "Offline" |
| `SaveState` | "Saved", "Unsaved changes", "Saving", "Changed elsewhere" with Reload calling `onReload` once, "Not saved" |
| `ResourceEstimateCard` | loading "Estimating"; null "No estimate"; value 9, limit 8 shows "Over limit"; value 8, limit 8 does not; each warning verbatim |
| `ErrorNotice` | shows title, `code`, `traceId`, each issue message; Retry calls `onRetry` once; `traceId: null` shows no trace line |
| `QuantityField` | errors have `role="alert"` and are linked; unit change calls `onUnitChange("bohr")` |
| `ConfirmAction` | focus returns to the trigger after Escape, `onConfirm` not called; confirm calls it once; disabled shows the reason |
| `Pagination`, `SearchFilter` | a button is disabled when its `has*` is false, else calls once; typing gives `onQuery("lj")`; a choice gives `onFilter("state","failed")` |
| `ChartLegend`, `ViewportToolbar` | click gives `onToggle("e")` / `onAction("reset")`; visible and pressed set `aria-pressed`; disabled action calls nothing |
| `SelectionMeasurement`, `EmptyState`, `ParameterRow` | no selection "No selection"; distance 1.4 bohr shows "1.4 bohr"; title, body, action; label and children |
- [ ] Run `browser packages/ui/src/molecules`, expect FAIL.
- [ ] Implement; stories `DS-M01/` (FormField, QuantityField, ParameterRow), `DS-M02/` (MetricValue, ValidityBadge, RunStatus), `DS-M03/` (the rest) with loading, invalid, read-only, conflict and offline variants at 360 and 1440.
- [ ] Run browser and storybook, expect PASS. Commit: `feat(ui): add molecules with explicit validity and network states`

**Acceptance:** FR-7; part of A21.

### Task 4: Typed API client and query keys

**Files:** Create `packages/web-client/src/{api/*,queries/keys.ts,clientLog.ts,index.ts}`. Test: siblings, using `tests/web/testServer.ts`.

**Interfaces:** Consumes `api.ts` types; `Result`, `DomainError`, `ErrorCode` from `@bstudio/domain-core`. Produces:
```ts
type ApiError = { code: ErrorCode | "network"; status: number | null; traceId: string | null; message: string; recoverable: boolean; issues: readonly Issue[] };
function buildRequest(r: { method: string; path: string; body?: unknown; idempotencyKey?: string; ifMatch?: number }): { url: string; init: RequestInit };
function parseResponse<T>(status: number, contentType: string | null, body: string): Result<T, ApiError>;
function createApi(o: { baseUrl: string; fetchImpl: typeof fetch; log: ClientLog; onServerVersion(v: string): void; sleep?(ms: number): Promise<void> }): Api;
const keys: { all(): readonly unknown[]; item(edition: Edition | "all", kind: string, id: string, revision: number | string): readonly unknown[] };
function intentKey(store: Map<string,string>, intent: string): string; // same intent -> same UUID until settled
function settleIntent(store: Map<string,string>, intent: string): void;
function sendOnce<T>(store: Map<string,string>, intent: string, send: (key: string) => Promise<Result<T, ApiError>>): Promise<Result<T, ApiError>>; // settles on ok or recoverable:false
function createClientLog(o: { level: "debug"|"info"; now(): number; print?(e: object): void }): ClientLog;
function logLevel(dev: boolean): "debug" | "info";
```
`Api` has `readonly log` and one method for every `ROUTES` row: `capabilities, listProjects, createProject, getProject, updateProject, deleteProject, restoreProject, getDraft, putDraft, importStructure, createStructure, getStructure, validateRecipe, createRecipe, submitJob, listJobs, getAttempt, cancelAttempt, retryAttempt, resumeAttempt, listArtifacts, createComparison, getComparison, createStudy, getStudy, createExport, getExport, getPreferences, updatePreferences, exportDiagnostics, healthLive, healthReady` (and any further row plan 01 declares), plus the URL builders `eventsUrl(aid, after)`, `artifactDataUrl(id, offset, count)`, `exportDownloadUrl(id)`. The two health methods return the `HealthResponse` for 200 and for 503.
Argument order is the same for every method: the path parameters in the order they stand in the route, then the query object if the row has a query, then the request body if it has one, then an optional `{ idempotencyKey?, ifMatch?, signal? }`; a header that plan 01's row requires is a required field there. Examples: `getDraft(pid, o?)`, `putDraft(pid, body, {ifMatch})`, `listJobs(query, o?)`, `submitJob(body, {idempotencyKey})`, `retryAttempt(aid, {idempotencyKey})`. The type test `api.types.test.ts` derives each parameter list from `ROUTES`.
`GET` retries at most twice on network or 503 with jittered backoff; mutations never retry automatically; requests take an `AbortSignal`; the base URL is same-origin and relative.

- [ ] Write failing tests:
```ts
const p = {type:"about:blank",title:"t",status:422,code:"scientific_validation",detail:"d",traceId:"tr1",recoverable:true,issues:[{path:"/a",code:"c",message:"m"}]};
expect(parseResponse(422,"application/problem+json",JSON.stringify(p))).toEqual({ok:false,error:{code:"scientific_validation",status:422,traceId:"tr1",message:"d",recoverable:true,issues:p.issues}});
expect(parseResponse(502,"text/html","<html>secret</html>")).toMatchObject({ok:false,error:{code:"unavailable",message:"unexpected response"}});
expect(parseResponse(200,"text/html","<html></html>")).toMatchObject({ok:false,error:{code:"unavailable"}}); expect(parseResponse(204,null,"")).toEqual({ok:true,value:undefined});
expect(parseResponse(202,"application/json",'{"jobId":"j"}')).toEqual({ok:true,value:{jobId:"j"}});
expect(buildRequest({method:"PUT",path:"/x",ifMatch:0}).init.headers).toMatchObject({"If-Match":"0"});
expect(buildRequest({method:"POST",path:"/x",idempotencyKey:"k"}).init.headers).toMatchObject({"Idempotency-Key":"k"});
expect(buildRequest({method:"PATCH",path:"/x",ifMatch:3}).init.headers).toMatchObject({"If-Match":"3"}); expect(keys.item("materials","project","p",3)).toEqual(["app","materials","project","p",3]);
// dead port http://127.0.0.1:1 -> {code:"network", status:null}, one client_api_error with exactly {ts,level,event,code,status,traceId,route}
// endpoints: one table row per Api method and URL builder with literal method, path, query, body and headers, checked against the
//   test server's record; the (method, path) pairs covered equal ROUTES; healthReady on a 503 body {status:"unavailable",...} is ok; intent: two calls of "submit:r1" give one UUID; "submit:r2" differs; after settleIntent a new one
//   sendOnce on replies 503 recoverable then 202 records one identical Idempotency-Key, and a third call a new key; 422 recoverable:false settles
// logLevel(true)="debug", logLevel(false)="info"; print receives each stored entry when given
```
- [ ] Run `unit packages/web-client`, expect FAIL.
- [ ] Implement. `If-Match` is written in the ETag form plan 01's `openapi.yaml` declares; the test follows it. Run `pnpm exec tsc -b`: a missing or renamed contract type stops the task. Run, expect PASS.
- [ ] Commit: `feat(web-client): add typed api client, query keys and client log`

**Acceptance:** FR-4, FR-5, FR-6.

### Task 5: Event reconciliation, stream, connectivity

**Files:** Create `packages/web-client/src/event-stream/{reconcileEvent,connectivity,streamStep,eventStream}.ts`; modify `index.ts`. Test: siblings; `eventStream.test.tsx`.

**Interfaces:**
```ts
type Reconciled = { kind: "next"; snapshot: AttemptSnapshot } | { kind: "duplicate" } | { kind: "resync"; reason: "gap"|"attempt_mismatch"|"after_terminal"|"server" };
function reconcileEvent(snapshot: AttemptSnapshot, event: StreamEvent): Reconciled;   // pure
type MetricsSample = { seq: number; step: number; values: Readonly<Record<string, number>> } | { seq: number; gap: true };
type Connectivity = { status: "live"|"polling"|"stale"|"offline"; lastConfirmedAt: number | null };
function reduceConnectivity(s: Connectivity, e: { type: "confirmed"; at: number } | { type: "failed" } | { type: "offline" } | { type: "online" } | { type: "polling" }): Connectivity;
function canSubmit(s: Connectivity): boolean;                                       // live or polling only
type StreamView = { snapshot: AttemptSnapshot; series: readonly MetricsSample[]; warnings: readonly string[]; connectivity: Connectivity };
type StreamInput = { at: number } & ({ type: "start"; hasEventSource: boolean } | { type: "event"; event: StreamEvent } | { type: "streamError" }
  | { type: "timer"; id: "silence"|"poll"|"retry" } | { type: "snapshot"; snapshot: AttemptSnapshot } | { type: "snapshotFailed"; rand: number }
  | { type: "online" } | { type: "offline" } | { type: "close" });
type StreamEffect = { type: "open"; after: number } | { type: "closeStream" } | { type: "get"; timeoutMs: number }
  | { type: "timer"; id: "silence"|"poll"|"retry"; ms: number } | { type: "clearTimers" };
function initialStream(initial: AttemptSnapshot): StreamState;
function streamView(s: StreamState): StreamView;
function streamStep(s: StreamState, i: StreamInput): { state: StreamState; effects: readonly StreamEffect[] };   // pure
function watchAttempt(o: { initial: AttemptSnapshot; api: Api; open(url: string): EventSource;
  timers: { set(fn: () => void, ms: number): number; clear(id: number): void }; now(): number; onState(v: StreamView): void }): { close(): void };
```
`next` updates `seq`; `phase` sets `phase` and `state`; `metrics` sets `progress = {step,total}`; `terminal` sets `state`, `validity`, `errorCode = code`; `warning` changes only `seq`. Checks run in this order: other attempt, `resync` event (`server`), `seq <= applied` (`duplicate`), terminal snapshot, gap. `eventStream.ts` listens to the named events `phase`, `metrics`, `warning`, `terminal` and `resync`.

Algorithm the tests do not fix: the snapshot lacks series and warnings, so the watcher replays from `after=0` into a cursor `{...initial, seq: 0, state: "queued", phase: null, progress: null, validity: null}` and shows whichever of cursor and last fetched snapshot has the higher `seq`. On `resync` reopen the stream once with `after=<applied seq>`; while a reopen is pending, drop further resync results. On reason `server` GET the snapshot, adopt it as the cursor, keep the older series with a gap marker, reopen after `snapshot.seq`. Silent for 15,000 ms: GET snapshot with a 5,000 ms timeout; failure means `stale`; a fetched `seq` above the cursor reopens the stream. Three consecutive stream errors, or no `EventSource`: poll every 2,000 ms; after the n-th failed poll wait `min(15000, base * (0.75 + rand/2))` with `base = 2000 * 2^n`, and retry the stream every 60 s. A timer with the id of a pending one replaces it. Stop everything on a terminal state or `close()`. `watchAttempt` only executes effects, feeds inputs back and logs `client_stream_state` and `client_resync` through `api.log`.

- [ ] Write failing tests:
```ts
// applies each event type: s = running fixture with seq 10; each result is {kind:"next", snapshot: toEqual literal};   phase sampling/running -> {...s,seq:11,phase:"sampling",state:"running"};  warning -> {...s,seq:11}
//   metrics step 25 total 100 -> {...s,seq:11,progress:{step:25,total:100}};   terminal nonconverged/partial/"x" -> {...s,seq:11,state:"nonconverged",validity:"partial",errorCode:"x"}
expect(reconcileEvent(snap(10), phase(10)).kind).toBe("duplicate"); expect(reconcileEvent(terminal(10), phase(10)).kind).toBe("duplicate");
expect(reconcileEvent(snap(10), phase(13))).toEqual({kind:"resync",reason:"gap"});
expect(reconcileEvent(snap(10), {...phase(11), attemptId:"other"})).toEqual({kind:"resync",reason:"attempt_mismatch"});
expect(reconcileEvent(snap(10), {...base(11), type:"resync"})).toEqual({kind:"resync",reason:"server"});
expect(reconcileEvent(terminal(10), phase(11))).toEqual({kind:"resync",reason:"after_terminal"});
fc.assert(fc.property(eventSeq(), mutations(), (evs, m) => equals(drive(m(evs), evs), inOrder(evs))), {numRuns:1000, seed:5});
```
`inOrder` is the test's own fold, sharing no code with `reconcileEvent`.

`reduceConnectivity`, every status by every event (`confirmed` at 9, previous time 1; result status,time). `canSubmit` is `true` for live and polling, `false` for stale and offline.

| from | confirmed | failed | offline | online | polling |
|---|---|---|---|---|---|
| live | live,9 | stale,1 | offline,1 | live,1 | polling,1 |
| polling | live,9 | stale,1 | offline,1 | polling,1 | polling,1 |
| stale | live,9 | stale,1 | offline,1 | stale,1 | stale,1 |
| offline | live,9 | offline,1 | offline,1 | stale,1 | offline,1 |

`streamStep`, one test per path, asserting the exact effects and `streamView` (`sil` = timer silence 15000):

| Inputs | Effects, then view |
|---|---|
| start at 0 (`hasEventSource`), event seq 1 | `[open 0, sil]`, `[sil]` |
| timer silence at 15000; `snapshotFailed` at 20000 | `[get 5000]`, `[sil]`; stale, `lastConfirmedAt: 0` |
| silence, then snapshot seq above / equal to the cursor | `[closeStream, open <applied>, sil]` / `[sil]` |
| initial seq 10, replayed event seq 1 | view snapshot stays the seq 10 one; a fetched seq 12 replaces it |
| metrics 1, 2; `resync`; snapshot seq 8; metrics 9 | `[closeStream, get 5000]`, `[open 8, sil]`; series `[m1, m2, {seq:8,gap:true}, m9]` |
| gap, then a second gap while reopening | `[closeStream, open <applied>]`, then `[]` |
| two `streamError`, one event, two `streamError` | only `[sil]` for the event; no poll |
| three `streamError` | `[]`, `[]`, `[closeStream, clearTimers, poll 2000, retry 60000]`; polling |
| then poll, snapshot / four `snapshotFailed` with `rand` 0.5 | `[get 5000]`, `[poll 2000]` / 4000, 8000, 15000, 15000 |
| first failed poll with `rand` 0 | `[poll 3000]` |
| retry timer, then an event | `[open <applied>]`, `[clearTimers, sil]`; live |
| start without `EventSource` | `[poll 2000]`, no retry timer |
| `offline`, `online` | `[closeStream, clearTimers]`, offline; `[open <applied>, sil]`, stale |
| terminal event; `close`; any later input | `[closeStream, clearTimers]`; then `[]` |

`eventStream.test.tsx`: (a) the test server serves the SSE route with a phase, a metrics and a terminal event: the view reaches `succeeded`, `serverStreams()` returns to 0, the log holds `client_stream_state` with keys `ts,level,event,attemptId,status`; a second script with a gap logs `client_resync` with keys `ts,level,event,attemptId,code`. (b) real `EventSource` and `Api` on `http://127.0.0.1:1` with timers that fire on demand: "polling", then "stale"; `close()` clears every timer.

`drive` answers each resync by replaying the true events after the applied seq. Also: deep-frozen inputs stay unchanged and two calls return equal output; that test is named `T-M-S24 T-Q-S24 pure reconcile`; a `metrics` event with `total: null` never yields a percentage.
- [ ] Run `unit packages/web-client/src/event-stream` and `browser packages/web-client/src/event-stream`, expect FAIL. Implement; run, expect PASS. Live replay is W06-03.
- [ ] Mutation check F2 (commit first, mutate a scratchpad copy). Commit: `feat(web-client): reconcile run events with resync, watchdog and polling fallback`

**Acceptance:** H3, H4, F2; part of A22 and A24.

### Task 6: Units, CSV, chart and results table (DS-O04)

**Files:** Create `packages/ui-science/src/{units,table,plot}/*`. Test: siblings.

**Interfaces:** Consumes `Column`, `SeriesTable`, `ScientificChartProps`, `ResultsTableProps`. Produces:
```ts
type QuantityFormat = { text: string; accessible: string };
function formatQuantity(value: number | null, unit: string, precision?: number, format?: NumberFormat): QuantityFormat;
function toCsv(t: SeriesTable): string;        // RFC 4180, header "label (unit)" ("label" if unit is ""), String(v), null -> empty
function buildChartOption(t: SeriesTable, o: { theme: "light"|"dark"; edition: Edition; hidden: ReadonlySet<string>; reducedMotion?: boolean }): EChartsOption;
function dataUrlToBlob(url: string): Blob;                               // plot/dataUrl.ts; decodes base64 in code, CSP blocks fetch of data:
```
- [ ] Write failing tests:
```ts
const t = {x:{id:"s",label:"step",unit:"1",values:[0,1,2,3]}, y:[{id:"e",label:"E",unit:"epsilon",values:[-1, null, NaN, 0.1+0.2]}]};
expect(toCsv(t)).toBe('step (1),E (epsilon)\r\n0,-1\r\n1,\r\n2,NaN\r\n3,0.30000000000000004\r\n');
const s = buildChartOption(t, opts).series[0]; expect(s.connectNulls).toBe(false); expect(s.data).toEqual([[0,-1],[1,null],[2,null],[3,0.30000000000000004]]);
expect(buildChartOption(t, opts).tooltip.renderMode).toBe("richText");
// table cells for rows 1..3: text "—", "NaN", "0.3"; title of row 3 "0.30000000000000004"; under a scientific provider "3.00000e-1"
// a label starting "=" is prefixed with ' in CSV; a label a,"b" with unit u gives the header "a,""b"" (u)"
// formatQuantity: (null,"eV") {text:"—",accessible:"not available"}; (-0,"eV") "-0 eV"; (NaN,"eV") "NaN eV"; (Infinity,"eV") "Infinity eV";;   (2.5,"1") "2.5"; (1234567,"eV",3,"scientific") "1.23e+6 eV"
// two y columns E (epsilon) [1,2] and T (K) [3,4] on x [0,1]: series names "E","T", data [[0,1],[1,2]] and [[0,3],[1,4]];
//   xAxis name "step (1)"; yAxis names ["epsilon","K"], T on index 1; hidden {"E"} leaves series ["T"]; reducedMotion -> animation false
// it.each over the five validity states: accepted shows no word in chart title or table caption; the others show the Task 3 badge words
// browser: CSV buttons of chart and table call onDownloadCsv once with the exact string above; every limitation is visible;
//   a legend click removes that series; 100,000 rows: aria-rowcount "100001" and fewer than 100 rows in the DOM
```
- [ ] Write the PNG tests (`dataUrl.test.ts`, `ScientificChart.test.tsx`):
```ts
expect([...new Uint8Array(await dataUrlToBlob("data:image/png;base64,iVBORw0KGgo=").arrayBuffer())]).toEqual([137,80,78,71,13,10,26,10]); expect(() => dataUrlToBlob("https://x/a.png")).toThrow();
// browser: clicking "Download PNG" calls onDownloadPng once with type "image/png" and the 8 signature bytes
// without onDownloadPng there is no PNG button; validity "partial" puts "Partial" in the chart option title, so the image carries the label
```
- [ ] Run `unit packages/ui-science/src/units packages/ui-science/src/plot` and `browser packages/ui-science/src/plot`, expect FAIL. Implement (PNG = `dataUrlToBlob(chart.getDataURL({type:"png",pixelRatio:2,backgroundColor}))`, background from the canvas token) with `echarts/core` tree-shaken imports (line, grid, tooltip, legend, canvas renderer), `ResizeObserver`, `dispose` on unmount, animation off under reduced motion; table with TanStack Table + Virtual, real `<table>` semantics and `aria-rowcount`.
- [ ] Stories `DS-O04/ScientificChart`, `DS-O04/ResultsTable` (gap, NaN, 100,000 rows, partial, empty). Run unit, browser, storybook, expect PASS.
- [ ] Commit: `feat(ui-science): add charts and tables that share data, units and csv export`

**Acceptance:** H11, FR-10.

### Task 7: `.bsar` artifact reader in a Web Worker

**Files:** Create `fields/{rows,artifactClient,artifactHandler}.ts`, `fields/artifact.worker.ts`. Test: `rows.test.ts`, `artifactHandler.test.ts`, `artifactClient.test.tsx`, `artifact.worker.test.tsx`.

**Interfaces:** Consumes `ArtifactInfo` (`dtype`, `shape`, `bytes`, `sha256`). Produces:
```ts
type TypedArray = Float64Array | Float32Array | Uint32Array | Int32Array;
type ReadErrorCode = "shape"|"range"|"length"|"header"|"integrity"|"http";
type RowSource = (offset: number, count: number, signal?: AbortSignal) => Promise<Result<Uint8Array, ReadErrorCode>>;
function rowBytes(a: ArtifactInfo): Result<number, "shape">;          // product(shape.slice(1)) * dtype size, safe integers, rank 1..4
function planRows(a: ArtifactInfo, offset: number, count: number): Result<{ offset: number; count: number }[], ReadErrorCode>; // each <= 8,388,608 bytes
function readRows(src: RowSource, a: ArtifactInfo, offset: number, count: number, signal?: AbortSignal): Promise<Result<TypedArray, ReadErrorCode>>;
function interpretRowResponse(a: ArtifactInfo, offset: number, r: { status: number; headers: Headers; body: Uint8Array }): Result<Uint8Array, ReadErrorCode>;
function httpRowSource(baseUrl: string, a: ArtifactInfo, fetchImpl: typeof fetch): RowSource; // fetch, then interpretRowResponse
function createArtifactClient(worker: Worker, onReject: (code: ReadErrorCode) => void): { rows(a, offset, count, signal): ReturnType<typeof readRows>; dispose(): void };
function createArtifactHandler(post: (m: unknown, transfer?: Transferable[]) => void, fetchImpl: typeof fetch): (e: MessageEvent) => void;
```
Payloads are little-endian. Total bytes per call are capped at 256 MiB (`range`); a negative offset or a range past `shape[0]` is `range`; `dtype` or `shape` null is `shape`. `readRows` copies every window into one aligned buffer at its own position. An aborted call rejects with the signal's reason and calls no `onReject`; calls are independent of each other (W17). A response whose length is not `count * rowBytes` gives `length`; API 500 `integrity` (matched on `code`, never on status alone) maps to `integrity`; a wrong `X-Bsim-Dtype` or `X-Bsim-Offset` gives `header`; every failure calls `onReject`, which `app/providers.tsx` logs as `client_artifact_rejected` (`ui-science` never imports `web-client`). Buffers are transferred, not copied.

- [ ] Write failing tests with a row source over real bytes on disk (36 doubles `i` written with `DataView.setFloat64(8*i, i, true)` to a temp file, `shape:[4,3,3]`): `rowBytes` is 72; frame 2 equals `18..26` and requests exactly one row; all four frames equal their slices; a shape of `[2_000_000,3]` f64 plans 6 windows that cover each row once; offset 4 gives `range`; a source 8 bytes short gives `length` (F4); a shape whose product exceeds `2^53` gives `shape`; `interpretRowResponse` with real `Headers` gives `header` for `X-Bsim-Dtype: f32` on an f64 artifact and for `X-Bsim-Offset: 1` when 0 was asked, and F3's `integrity` versus `http`. More cases:

| Input | Expected |
|---|---|
| f32 bytes of `[1.5,-2]`; u32 of `[0, 0xFFFFFFFF]`; i32 of `[-1, 7]` | `Float32Array`, `Uint32Array`, `Int32Array` with exactly those values |
| a source returning a subarray at byte offset 1 | the same f64 values |
| file of shape `[400000,3]` with value `i` | elements 1048574, 1048575 (window boundary) and 1199999 equal their index |
| shape `[11184810,3]` / `[11184811,3]` f64 in `planRows` | ok / `range` |
| rank 0, rank 5, `dtype: null`, `shape: null`; offset -1; offset 3 count 2 | `shape` ×4; `range` ×2 |
- [ ] Run `unit packages/ui-science/src/fields/rows.test.ts`, expect FAIL. Implement; run, expect PASS.
- [ ] `artifactHandler.test.ts` (Node, test server, `post` collects): frames 1 and 2 arrive with exact values, the request query is `offset=1&count=2`, the buffer is in the transfer list; a 500 problem `integrity` posts `integrity`; an abort message stops the fetch and posts no result.
- [ ] `artifactClient.test.tsx` and `artifact.worker.test.tsx` (real worker, test server): `rows()` returns the exact values; two artifacts read at once both resolve; a 500 `integrity` calls `onReject("integrity")` exactly once; an aborted call rejects and calls nothing; a dead port gives `http`; after `dispose()` a pending promise rejects. Importing `artifact.worker.ts` in the page sets `self.onmessage`. Run, expect FAIL; implement; expect PASS. The read of a stored artifact is W06-02.
- [ ] Commit: `feat(ui-science): read bsar artifacts by row window in a web worker`

**Acceptance:** H6, F3, F4.

### Task 8: Isosurface meshing

**Files:** Create `fields/{marchingTetrahedra,meshClient,meshHandler}.ts`, `fields/mesh.worker.ts`. Test: `marchingTetrahedra.test.ts`, `meshHandler.test.ts`, `meshClient.test.tsx`, `mesh.worker.test.tsx`.

**Interfaces:** Consumes `Mesh` from `props.ts`.
```ts
type Grid = { origin: [number,number,number]; axes: [[number,number,number],[number,number,number],[number,number,number]]; shape: [number,number,number] }; // axes = step vectors, bohr
function isosurface(field: Float64Array, grid: Grid, iso: number, maxTriangles?: number): Result<Mesh, "shape"|"non_finite"|"too_large">; // field[(i*ny+j)*nz+k]; default 4_000_000
function signedLobes(field: Float64Array, grid: Grid, iso: number, maxTriangles?: number): Result<{ positive: Mesh; negative: Mesh }, "shape"|"non_finite"|"too_large">; // iso > 0; negative = isosurface(-field)
type MeshRequest = { kind: "isosurface"|"signed"; field: Float64Array; grid: Grid; iso: number };
function createMeshClient(worker: Worker): { mesh(req: MeshRequest, signal: AbortSignal): Promise<ReturnType<typeof isosurface> | ReturnType<typeof signedLobes>>; dispose(): void }; // W17
function createMeshHandler(post: (m: unknown, transfer?: Transferable[]) => void): (e: MessageEvent) => void;
```
Algorithm: split each cell into the 6 tetrahedra sharing the diagonal from corner (0,0,0) to (1,1,1), the same split in every cell so faces match. A corner is inside when `v >= iso`. One or three inside corners give 1 triangle, two give 2. Each vertex lies on a grid edge at `t=(iso-v0)/(v1-v0)` and is welded by the key `min*N+max` of the two point indices. Orient triangles so the normal points from inside to outside, using the physical (affine) positions so left-handed axes also work. Normals are area-weighted vertex normals. More than `maxTriangles` triangles gives `too_large`.

- [ ] Write failing tests on `f(r)=exp(-|r|^2)` over `[-2,2]^3`, 48^3, `iso=exp(-1)` (analytic radius 1):
```ts
const h = 4/47; const bound = 3*h*h/(8*(1 - Math.sqrt(3)*h));
expect(vertices(m).length).toBeGreaterThan(1000);
for (const v of vertices(m)) expect(Math.abs(Math.hypot(...v) - 1)).toBeLessThanOrEqual(bound); // linear interpolation of exp(-r^2) at r=1: |Hessian|/|gradient| = 1, edge <= sqrt(3)h
expect(Math.abs(area(m)/(4*Math.PI) - 1)).toBeLessThan(0.01); expect(Math.abs(signedVolume(m)/(4*Math.PI/3) - 1)).toBeLessThan(0.01); expect(edgeUseCounts(m).every(c => c === 2)).toBe(true);
```
On the same sphere every normal has length 1 (1e-6) and `dot(normal, vertex) > 0`. Also:

| Case | Expected |
|---|---|
| shape `[17,23,31]`, steps 0.15, 0.09, 0.09, origin `(-0.9,-1.2,-0.9)`, ellipsoid `exp(-(((x-0.3)/0.8)^2+((y+0.2)/0.6)^2+(z-0.5)^2))` | vertex bounds x `[-0.5,1.1]`, y `[-0.8,0.4]`, z `[-0.5,1.5]`, each within that axis step |
| sphere grid with the x axis negated and its origin moved to +2 | `signedVolume > 0`, normals still outward |
| skewed axes | the same volume within 1% |
| odd field `x*exp(-r^2)` | every `positive` vertex has `x > 0`, every `negative` vertex `x < 0`; the sets mirror within 1e-6 |
| `maxTriangles` = the triangle count / one less | ok / `too_large` |
| `iso` above the maximum; a NaN; wrong length | 0 triangles; `non_finite`; `shape` |

If the measured radial error exceeds the bound, stop and report; do not widen it.
- [ ] Run `unit packages/ui-science/src/fields/marchingTetrahedra.test.ts`, expect FAIL. Implement; run, expect PASS.
- [ ] `meshHandler.test.ts`: both request kinds post what the direct call returns for a 4^3 field (the literal triangle count of one inside corner first), with the three arrays transferred. `meshClient.test.tsx` and `mesh.worker.test.tsx` (real worker): both kinds resolve; a NaN field gives `non_finite`; of two requests, aborting the first rejects it and only the second resolves; two unaborted requests both resolve; `dispose` rejects the pending one; importing the worker module sets `self.onmessage`. Run `browser packages/ui-science/src/fields`, expect FAIL; implement; PASS.
- [ ] Commit: `feat(ui-science): mesh isosurfaces with marching tetrahedra in a worker`

**Acceptance:** H5.

### Task 9: 3D viewport, 2D fallback and geometry table (DS-O01)

**Files:** Create `viewer/*`, `geometry/GeometryTable.tsx`. Test: siblings (`Scene3D`, `Viewport`, `GeometryTable` in browser).

**Interfaces:** Consumes `Atom`, `ViewScene`, `ViewportProps`, `GeometryTableProps`, `RowEdit`. Produces:
```ts
function decimate(total: number, budget: number, keep: ReadonlySet<number>): Uint32Array;  // keep and result are source indices; sorted
function project(position, plane: "xy"|"xz"|"yz"): [number, number];
function pickId(instanceId: number, shown: Uint32Array, atoms: readonly Atom[]): number | null;
const Viewport: FC<ViewportProps & { hasWebgl2?(): boolean }>;            // default probes a canvas
const Scene3D: FC<ViewportProps & { onGl?(gl: WebGLRenderer): void }>;
```
Decimation: if `total <= budget` all indices; else kept indices plus `floor(i*rest/slots)` over the remaining list. `Scene3D` uses one `InstancedMesh`, a line segment cell outline, `<Canvas frameloop="demand">` with `invalidate()` on prop or camera change, `dpr` capped at 2, geometry and materials disposed on unmount. `Viewport` shows "N of M shown" when decimated, switches to `Projection2D` (SVG) plus the geometry table when WebGL2 is absent or on `webglcontextlost`, offers "Retry 3D", and keeps selection. While 3D is live, `captureRef.current` renders one frame and then calls `canvas.toBlob` in the same task (no `preserveDrawingBuffer`); it is `null` in the fallback and after unmount. Canvas is focusable: arrows orbit, `+`/`-` zoom, `[`/`]` previous or next atom (wrapping), `Escape` clears. `Projection2D` draws one `<circle data-id>` per shown atom at `cx` = first and `cy` = minus the second projected coordinate. A restored context keeps the fallback until "Retry 3D". On loss, restore or missing WebGL2 the viewport dispatches a bubbling `CustomEvent("bstudio:webgl", {detail: {code}})`; `app/providers.tsx` logs it as `client_webgl_lost`.

- [ ] Write failing tests:
```ts
const s = decimate(40000, 10000, new Set([39999])); expect(s.length).toBe(10000); expect(s).toContain(39999); expect(decimate(40000,10000,new Set([39999]))).toEqual(s);
expect(decimate(3, 10, new Set())).toEqual(Uint32Array.of(0,1,2));
expect(pickId(0, Uint32Array.of(5), atomsWithIds)).toBe(atomsWithIds[5].id); expect(pickId(9, Uint32Array.of(5), atomsWithIds)).toBeNull();
expect(["xy","xz","yz"].map(p => project([1,2,3], p))).toEqual([[1,2],[1,3],[2,3]]);
// browser: a real click on the canvas centre of a one-atom scene calls onSelect([17]); 10,001 atoms in two opposite corner clusters plus atom id 17 (last index, selected) at the centre: a centre click gives onSelect([17])
// first onRendered count >= 1 and gl.info.memory.geometries > 0; then no change over 2000 ms idle; a new scene prop raises the count; after unmount gl.info.memory.geometries is 0
// keys on atoms [3,5,9]: "]" -> [3]; with [3] selected "]" -> [5], "[" -> [9]; Escape -> []; ArrowLeft and "+" each change the captured PNG; 40,000 atoms show "10,000 of 40,000 shown"; each mesh label appears in the legend
// hasWebgl2 = () => false: table and svg at mount, one "bstudio:webgl" {code:"unavailable"}; await ref.current() -> type "image/png"; decoded with createImageBitmap the centre pixel differs from the corner pixel
// ref.current === null after loseContext() and after unmount; gl.getExtension("WEBGL_lose_context").loseContext() -> role="table" with one row per atom and an svg with one circle per atom at the
//   literal cx, cy; selected row still aria-selected; clicking a circle calls onSelect([its id])
// forced loss dispatches one "bstudio:webgl" event {code:"lost"}; restoreContext() one {code:"restored"}; "Retry 3D" brings the canvas back
// GeometryTable: filling row id 2's y cell calls onEdit({id:2,field:"y",raw:"1.50e0"}); readOnly has no editable cell;
//   errors {"2.y":"bad"} shows "bad" in that cell; clicking a row calls onSelect([2]); selectedIds marks aria-selected
```
- [ ] Run `unit packages/ui-science/src/viewer` and `browser packages/ui-science/src/viewer packages/ui-science/src/geometry`, expect FAIL. Implement; stories `DS-O01/Viewport` (1, 10,000, 40,000 atoms, meshes with phase legend and text labels, forced fallback), `DS-O01/GeometryTable`. Run unit, browser and storybook, expect PASS.
- [ ] Commit: `feat(ui-science): add instanced viewport with stable picking and 2d fallback`

**Acceptance:** H7, F5, NFR-4.

### Task 10: Draft reducer and server autosave (pure)

**Files:** Create `apps/web/src/features/structure/model/draftReducer.ts`, `features/drafts/{model/draftSync.ts,application/useServerDraft.ts}`. Test: siblings.

**Interfaces:**
```ts
type Draft<T> = { present: T; past: readonly T[]; future: readonly T[]; base_revision: string | null; saved: T };
type DraftAction<T> = { type: "edit"; next: T } | { type: "undo" } | { type: "redo" } | { type: "saved"; revision: string } | { type: "load"; value: T; revision: string | null };
function createDraft<T>(value: T, revision: string | null): Draft<T>;
function draftReducer<T>(s: Draft<T>, a: DraftAction<T>): Draft<T>;    // past length <= 50
function isDirty<T>(s: Draft<T>): boolean;
```
Server autosave (D22). The structure and recipe editors (plans 07 and 08) share one draft document per project:
```ts
type SyncStatus = "saved"|"unsaved"|"saving"|"conflict"|"failed";                    // drives SaveState
type SyncState = { status: SyncStatus; rowVersion: number; structure: object | null; recipe: object | null; dirty: boolean; server: ProjectDraft | null };
// Each section is stored as { baseRevisionId: string | null; value: object }. After a successful commit the section is
// PUT as null. On load, a section whose baseRevisionId is not the project's latest revision is offered, never applied.
type SyncEvent = { type: "edit"; section: "structure"|"recipe"; value: object | null } | { type: "timer"|"flush"|"online"|"error"|"useServer"|"keepMine" }
  | { type: "ok"; draft: ProjectDraft } | { type: "conflict"; server: ProjectDraft };
type SyncEffect = { type: "schedule"; ms: number } | { type: "cancel" } | { type: "put"; body: PutDraftRequest; rowVersion: number } | { type: "get" };
function draftSyncStep(s: SyncState, e: SyncEvent): { state: SyncState; effects: SyncEffect[] };   // pure
// SyncEvent also has { type: "rejected" }: the put answered 409, the step emits {type:"get"} and the reply comes back as "conflict"
type Sections = { structure: object; recipe: object };
function loadDraft(d: ProjectDraft, latest: { structure: string | null; recipe: string | null }): { apply: Partial<Sections>; offer: Partial<Sections> };
function hasUnsent(s: SyncState): boolean;                                                         // dirty, saving, failed or conflict
function createDraftSync(o: { api: Api; projectId: string; target: EventTarget; timers; onState(s: SyncState): void }): { edit(section, value): void; flush(): void; useServer(): void; keepMine(): void; close(): void };
function useServerDraft(api: Api, projectId: string): { state: SyncState; edit; flush; useServer; keepMine };
```
The watcher and the sync log through `api.log`. `createDraftSync` lives in `draftSync.ts`; `useServerDraft` binds it to React. Each edit cancels and reschedules 2,000 ms. One `put` is in flight at a time; edits made meanwhile schedule another after `ok`. `failed` retries on `online`, the next edit or `flush` (Ctrl/Cmd+S). In `conflict` nothing is sent until the user picks "Use server draft" (discard mine, confirmed) or "Keep mine" (put with the server's `rowVersion`). While `hasUnsent`, the `beforeunload` listener calls `preventDefault`; `close()` removes it. Nothing is written to browser storage.

- [ ] Write failing tests:
```ts
// after 60 edits of an integer draft, 50 undos reach value 10 and a 51st returns the same object; edit after undo clears future;; edit with next === present adds nothing; inputs deep-frozen
// isDirty: false when created, true after an edit, false after undo back to `saved`; "saved" sets base_revision "r2" and clears dirty;;   "load" sets present and saved, empties past and future; redo restores the undone value
expect(draftSyncStep(saved, {type:"edit",section:"structure",value:{a:1}}).effects).toEqual([{type:"cancel"},{type:"schedule",ms:2000}]);
expect(puts(run(saved, [edit, timer, edit, timer]))).toHaveLength(1);             // second waits for ok
expect(puts(run(conflicted, [edit, timer, {type:"online"}]))).toHaveLength(0);
// property, 1,000 seeded runs: random edits, timers, keepMine, useServer, errors and outside writes against a model of the server rule
//   (a put whose rowVersion differs from the model's is rejected); never two puts in flight; no put while conflict; after the run;   resolves any conflict with keepMine and drains replies, the model holds the last edit
// edit structure, edit recipe, timer, ok v1, edit structure, timer -> the second put has rowVersion 1 and both sections; edit("structure", null) after commit -> the put body has structure null and the recipe unchanged
// from conflict (server rowVersion 4): keepMine -> [put rowVersion 4, my sections], saving; useServer -> [cancel], saved, server sections, no put
// flush when dirty -> [cancel, put]; when saved -> []; from failed: online and flush -> [put], edit -> [cancel, schedule]; rejected -> [get]; hasUnsent over saved,unsaved,saving,conflict,failed -> false,true,true,true,true
// loadDraft: matching baseRevisionId -> apply; stale -> offer only; null section -> in neither; createDraftSync with the Api on http://127.0.0.1:1: status "failed", one client_draft_state entry,
//   new Event("beforeunload",{cancelable:true}) on target is defaultPrevented; after close() it is not; useServerDraft (browser): unmount calls close()
```
- [ ] Run `unit apps/web/src/features`, expect FAIL (`useServerDraft.test.tsx` in the browser project). Implement; run, expect PASS. Run F11 once. The same against the real API is W06-04.
- [ ] Commit: `feat(web): autosave drafts with visible conflicts and leave warning`

**Acceptance:** FR-11, FR-16, H12, F11.

### Task 11: Organisms (DS-O01 to O05)

**Files:** Create `packages/ui/src/organisms/{ExperimentForm,ModelCapabilityPicker,ExecutionMonitor,DiagnosticsPanel,ComparePanel,ProvenancePanel,ExportDialog,ShellNav,ProjectList,RunQueue,SettingsPanel,ReferencePanel,ScientificStudyPanel,DomainInspector}.tsx`. Test: siblings.

**Interfaces:** Consumes the organism prop types from `props.ts`; produces one component per type. `ShellNav`, `ProjectList`, `RunQueue` take `{items|rows, ...intents}`.

- [ ] Write failing tests, each callback asserted with its exact arguments: `ModelCapabilityPicker` shows each option's `reason` and `onChange("uhf")`; `DiagnosticsPanel` shows each warning code and message, `errorCode` and each limitation; `ProvenancePanel` shows each entry, a "Copy" button only when `copyable` that puts the value on the clipboard, and per artifact name, bytes, sha256 and `href`; `ShellNav` sets `aria-current` on one item and calls `onEditionChange("quantum")`; `RunQueue` calls `onOpen/onCancel/onRetry/onResume("a1")` and hides each control whose `can*` is false; `ProjectList` calls `onOpen`, `onRename("p1","new")`, `onDuplicate`, `onArchive("p1",true)` and `onRestore`; `ExportDialog` calls `onToggle`, `onStart`, `onClose`; form `onSubmit` disabled only when `issues.length > 0`, `submitting` or `blockedReason`, and the reason is visible; clicking an issue focuses the field whose id matches `path`; `ExecutionMonitor` with `progress: null` never prints `%`, lists events in `seq` order once each; `ComparePanel` with `incompatible` renders reasons and no result table; a `partial` candidate shows its badge; `ExportDialog` offers the link only when `succeeded` and returns focus on close; `SettingsPanel` renders the four slots under headings; `ProjectList` delete opens a dialog that names the project and the restore days and calls `onDelete` only on confirm, and a row with `deletedAt` shows `purgeAt` and Restore only; `ReferencePanel` shows "Failed", "Not run" and, for `current:false`, "Not run for this worker"; `ScientificStudyPanel` lists all points under `all`, offers retry only on non-succeeded ones and shows the excluded count; `DomainInspector` renders every row with its unit and every limit verbatim.
- [ ] Run `browser packages/ui/src/organisms`, expect FAIL. Implement; stories `DS-O02/`, `DS-O03/`, `DS-O05/` (ComparePanel, ProvenancePanel, ExportDialog); the others under the IDs of decision W8. Resume buttons render only when `canResume`; delete goes through `ConfirmAction`.
- [ ] Run browser and storybook, expect PASS. Commit: `feat(ui): add experiment, execution, compare, export and study organisms`

**Acceptance:** FR-17; part of A21.

### Task 12: Templates (DS-T01)

**Files:** Create `packages/ui/src/templates/{DocumentationLayout,WorkbenchShell,HomeTemplate,ProjectTemplate,EditorTemplate,ExperimentTemplate,RunTemplate,QueueTemplate,CompareTemplate,StudyTemplate,ReferenceTemplate,SettingsTemplate}.tsx`. Test: siblings.

**Interfaces:** Consumes `WorkbenchShellProps`, `EditorTemplateProps`, `RunTemplateProps`. Other templates are `{ heading: string; actions?: ReactNode; children: ReactNode }` plus named slots matching their page. `PublicLayout` and `AuthLayout` of the B02 catalog are not built: there are no public or sign-in pages.

| Width | Navigation | Inspector | Bottom panel | Content |
|---|---|---|---|---|
| 360 | menu dialog | full-screen dialog | stacked below | one column; viewport 100% width with fullscreen button |
| 768, 1024 | collapsible drawer | drawer | resizable | full-width work pane |
| 1440 | 224 px fixed | 320 px fixed | resizable | fluid |

Landmarks: one `header`, `nav`, `main`, `aside`; skip link first; DOM order equals reading order. The resize handle is a `separator` with `aria-valuenow`, moved by arrows. Drawers close on Escape and restore focus. Sticky actions never cover the focused element (`scroll-padding-bottom`).

- [ ] Write failing tests at widths 360, 768, 1024, 1440: `document.documentElement.scrollWidth <= innerWidth`; nav width 224 and aside 320 at 1440; neither visible before opening at 1024; drawer focus returns to its button; controls >= 44 px with `pointer: coarse` emulation; transitions are `0s` under `prefers-reduced-motion`; at 360 the menu and inspector open as full-screen dialogs; one each of `header`, `nav`, `main`, `aside`; the first Tab lands on the skip link; Escape closes a drawer; the separator starts at `aria-valuenow` 240, ArrowUp gives 256, ArrowDown 240, it stays within 120 and 480 after 40 presses, and the panel height equals the value.
- [ ] Run `browser packages/ui/src/templates`, expect FAIL. Implement; stories `DS-T01/<Component>` with fixture slots at all four widths. Run browser and storybook, expect PASS.
- [ ] Commit: `feat(ui): add responsive page templates`

**Acceptance:** NFR-3.

### Task 13: Structure editor organism (DS-O01)

**Files:** Create `geometry/StructureEditor.tsx`. Test: sibling (browser).

**Interfaces:** Consumes `StructureEditorProps`, `Viewport`, `GeometryTable`, `SaveState`. Produces `StructureEditor`.

- [ ] Write failing tests: `Ctrl/Cmd+Z` calls `onUndo` when focus is in the editor but not when focus is in a text input (native undo wins there); `Ctrl/Cmd+S` calls `onSave` and prevents default; `Ctrl+F` is not intercepted; `conflict` shows reload and it calls `onReload` once; `canUndo: false` disables Undo; `Ctrl/Cmd+Shift+Z` and `Ctrl+Y` call `onRedo`, the button too; `canRedo: false` disables it and the keys call nothing.
- [ ] Run `browser packages/ui-science/src/geometry`, expect FAIL. Implement; story `DS-O01/StructureEditor`. Run, expect PASS.
- [ ] Commit: `feat(ui-science): add structure editor organism with keyboard undo and save`

**Acceptance:** FR-9, part of A21.

### Task 14: Edition plug-in point, app providers, docs, about and not found

**Files:** Create `apps/web/src/app/{search,providers,errors,version,editionKit,editionRegistry,editions,connectivityMonitor,attemptActions,rootAttributes,flow,useFlow}.ts(x)`, `app/UpdateBanner.tsx`, `routes/public/{Docs,About,NotFound}.tsx`. Test: siblings.

**Interfaces:** The plug-in types and `buildRegistry` of "Edition plug-in point". Also:
```ts
function parseRunSearch(q: Record<string,unknown>): { view: "status"|"data"|"provenance"|string; frame: number };
function parseJobsSearch(q): { state?: AttemptState; edition?: Edition; cursor?: string };
function parseProjectsSearch(q): { q: string; archived: boolean; deleted: boolean; cursor?: string };
function parseCompareSearch(q): { runs: string[] };                     // at most 16 distinct UUIDs
function parseRunRouteSearch(q: Record<string, unknown>, modules: typeof editionModules): ReturnType<typeof parseRunSearch> & Record<string, string | number | boolean>;
function parseCompareRouteSearch(q: Record<string, unknown>, modules: typeof editionModules): ReturnType<typeof parseCompareSearch> & Record<string, string | number | boolean>;
function isOutdated(bundleVersion: string, header: string | null): boolean;
function monitorStep(s: Connectivity, e: { type: "ok"|"fail"|"offline"|"online"|"tick"; at: number }): Connectivity; // W19; a tick 20,000 ms after the last ok gives stale
function allowedActions(state: AttemptState): { cancel: boolean; retry: boolean };    // cancel: queued|starting|running; retry: terminal
function canResume(a: AttemptSnapshot): boolean;                                       // materials, md or mc, cancelled
function rootAttributes(path: string, theme: "light"|"dark"|"system"|null): { edition: Edition | null; theme: "light"|"dark" | null };
// version.ts / UpdateBanner.tsx: UpdateBanner({ outdated: boolean; onRefresh(): void })
// providers.tsx: AppProviders({ baseUrl?, heartbeatMs? = 5000, onRefresh, children }), which disposes both workers on unmount; useApi(), useArtifactClient(), useMeshClient(), useCapabilities(), useConnectivity(); flow.ts
type ApiCall = Exclude<keyof Api, "log"|"eventsUrl"|"artifactDataUrl"|"exportDownloadUrl">;
type Effect = { call: ApiCall | "rows"; args: readonly unknown[] };
type Reply = Result<unknown, ApiError>;
type Flow<T> = (replies: readonly Reply[]) => { effect: Effect } | { done: T } | { error: ApiError };   // pure
function perform(api: Api, client: ReturnType<typeof createArtifactClient> | null, e: Effect, signal?: AbortSignal): Promise<Reply>;
//   "rows" calls client.rows; a ReadErrorCode becomes {code: "integrity" or "unavailable", status: null, traceId: null, message: it}; without a client (a Starter has none) "rows" is the ApiError "unavailable", tested
//   perform puts the signal into the last argument
function runFlow<T>(run: (e: Effect) => Promise<Reply>, flow: Flow<T>): Promise<Result<T, ApiError>>;
// useFlow.ts: runs the flow once per flow identity and aborts on unmount
function useFlow<T>(flow: Flow<T>): { state: "loading" } | { state: "error"; error: ApiError } | { state: "ready"; value: T };
// editionKit.ts
type Gate = { enabled: true } | { enabled: false; reason: string };
function gateAction(caps: CapabilitiesResponse, edition: Edition, action: string, net: Connectivity): Gate;
function gateIssues(r: Result<unknown, DomainError>): readonly Issue[];          // the same issues the API returns
function figureName(attemptId: string, figure: string, ext: "csv"|"png"): string; // `${attemptId}-${figure}.${ext}`
function download(blob: Blob, name: string): void;                                // object URL, revoked after click
```
Page content: docs (what each edition computes: Lennard-Jones MD/MC, closed-shell RHF; R1 limits from C1; methods, units, limitations, keyboard shortcuts, citations; privacy: everything stays on this computer and the app calls no other host); about (version and commit from the build, and live `/health/ready` checks by name, never cached, stale on failure). `errors`: every route has `RoutePending`, `RouteError`, `RouteNotFound` and `RouteEmpty`; `ApiError.code` `not_found` renders NotFound, `forbidden` renders its own notice. `AppProviders` reads preferences, sets the root attributes and `NumberFormatProvider` (W18).

Refresh prompt (MAT B11): `createApi` passes `x-app-version` to `onServerVersion`; when `isOutdated`, `UpdateBanner` (`role="status"`, "A new version is available", button "Refresh" calling `onRefresh`) stays until reload, and `client_update_available` is logged once.

- [ ] Write failing tests:
```ts
expect(parseRunSearch({frame:"-1",view:7})).toEqual({view:"status",frame:0});
const m = moduleWith({ parseRunExtras: q => q.iso === "0.02" ? {iso: 0.02, view: "x"} : {} });
expect(parseRunRouteSearch({view:"data",frame:"3",iso:"0.02",junk:"1"}, new Map([["quantum",m]]))).toEqual({view:"data",frame:3,iso:0.02}); // base keys win
const c = moduleWith({ parseCompareExtras: q => typeof q.analysis === "string" ? {analysis: q.analysis, runs: "x"} : {} });
expect(parseCompareRouteSearch({runs: ID_A, analysis: ID_B}, new Map([["materials",c]]))).toEqual({runs:[ID_A], analysis: ID_B}); // base keys win
expect(isOutdated("a1","b2")).toBe(true); expect(isOutdated("a1","a1")).toBe(false); expect(isOutdated("a1",null)).toBe(false);
expect(buildRegistry({"../editions/materials/index.ts": {default: materials}}).get("materials")).toBe(materials);
expect(() => buildRegistry({"../editions/materials/index.ts": {}})).toThrow(/materials/); expect(() => buildRegistry({"../editions/materials/index.ts": {default: quantum}})).toThrow(/materials/);
expect(() => buildRegistry({"../editions/physics/index.ts": {default: materials}})).toThrow(/physics/); expect(figureName("a1","rdf","png")).toBe("a1-rdf.png");
// gateAction: an action missing from `actions` -> "Not supported by this worker"; a failing reference -> "Reference check failed for this worker";
//   stale -> "Server not reachable"; UpdateBanner: outdated -> role="status" with the text; two new-version replies give zero onRefresh calls and one click one;
//   two replies log one client_update_available; the same version shows no banner; gateAction on a supported action with live or polling is {enabled:true}; offline is disabled
// gateIssues(err with issues) returns that same array; gateIssues(ok) is []; download(blob,"a.csv") clicks a link named "a.csv" whose;   object URL no longer fetches afterwards
// errors: forbidden shows its own notice and not_found the NotFound page; RoutePending, RouteError (code, traceId) and RouteEmpty render
// parseRunSearch, {view:"data",frame:"3"} -> itself; parseJobsSearch {state:"nope",edition:7,cursor:["a"]} -> {}; a valid triple is kept; parseProjectsSearch {q:5,archived:"yes",deleted:true} -> {q:"",archived:false,deleted:true}
// parseCompareSearch: 17 distinct UUIDs -> the first 16; duplicates removed; "x" dropped; one string -> an array of one
// monitorStep: ok@0 -> live,0; tick@19999 live; tick@20000 stale; fail -> stale keeping the time; offline; online -> stale
// allowedActions: literal row per AttemptState (all ten); canResume: cancelled md and mc true; relax, quantum, interrupted false
// rootAttributes: ("/materials/jobs","system") {edition:"materials",theme:null}; ("/quantum/reference","dark") {"quantum","dark"};;   ("/",null) {null,null}
// perform, table over every ApiCall and "rows" against the test server: the recorded method and path per row; 404 -> {ok:false};   not_found; rows with an integrity reply -> code "integrity", a dead port -> "unavailable"
// runFlow: a two-call flow with replies ok, ok -> done, calls in that order; first reply an error -> one call, that error; a flow
//   that returns done after a failed reply -> done; useFlow (browser): loading, ready, error, and unmount aborts the signal
// providers (browser, test server): preferences scientific makes a child UnitText show "1.23457e+6"; unmount rejects a pending rows()
// providers: a "bstudio:webgl" event and an artifact rejection each add one client log entry with the exact field set; About with health.fixture (one failed check) lists it by name; About on a dead port shows stale
```
- [ ] `editions.test.ts` (FR-14, no existing file edited by the probe): in a `mkdtemp` directory under `apps/web/`, copy `app/editions.ts` and `app/editionRegistry.ts` into `app/`, write `editions/materials/index.ts` (a minimal module) and `editions/shared/x.ts`; load the copied `editions.ts` with Vite `createServer().ssrLoadModule`; expect the registry keys `["materials"]`. Remove the directory in `finally`. No test asserts that the real registry is empty.
- [ ] Run `unit apps/web/src/app` and `browser apps/web/src/routes/public apps/web/src/app`, expect FAIL. Implement; stories `DS-P01/{Docs,About,NotFound}` with loading, failed check and stale. Run, expect PASS. Run F6 once.
- [ ] Commit: `feat(web): add edition plug-in point, app providers and information pages`

**Acceptance:** H10, FR-12, FR-14, FR-18, F6.

### Task 15: Start page, project page, jobs queue

**Files:** Create `routes/projects/{Home,Project}.tsx`, `routes/jobs/Jobs.tsx`, `features/{projects,jobs}/{model/viewModels.ts,api/queries.ts}`. Test: siblings.

**Interfaces:** Consumes `Api`, `ProjectList`, `RunQueue`, `editionModules`. Produces `toProjectRows(p: ProjectListResponse): ProjectListProps["items"]`, `toQueueRows(p: JobListResponse): RunQueueProps["rows"]`, (`allowedActions` and `canResume` come from Task 14), `starterCards(modules): { edition: Edition; starter: Starter }[]`, `projectsQuery(api, search)`, `jobsQuery(api, search)`.

Start page `/`: the starters of every registered edition (press calls `starter.start(api)` and navigates to `to`; disabled when `!canSubmit`; an error shows `ErrorNotice`), then projects, newest first as the server sends them: create, open, rename, duplicate, archive, delete, restore, with search, "Archived" and "Deleted" filters in the URL, and network status. `409` shows the conflict notice with reload and never overwrites. Project page: header actions, structures, recipes, studies and this project's jobs. Queue: both editions, state and edition filters in the URL, cursor paging, cancel, retry, resume, queue length from capabilities; refetch every 5 s while visible and on focus and reconnect.

Retry and resume go through `sendOnce`.
- [ ] Write failing tests with the fixtures: rows keep server order; `toQueueRows` of two literal jobs equals the literal rows (`progress` 25 of 100 is `0.25`; `total: null` is `null`); `jobsQuery` with `state`, `edition` and `cursor` records all three in the URL; `starterCards` lists a probe module's starter and is empty for an empty registry; `jobsQuery` has `refetchInterval: 5000` and `queryFn` on a dead port rejects with `network`. View tests (browser): `HomeView` with a probe starter and the project fixture shows both; a deleted row shows Restore; offline disables create and starters with the reason; `JobsView` shows Resume only on the cancelled `md` row and a 422 `ApiError` shows its code. `HomeRoute` with the API on a dead port shows the offline notice and no rows. Route tests on the test server, each asserting the exact recorded request: create, rename (`If-Match`), duplicate, archive, delete after confirm, restore (`ProjectRoute` header too); cancel, retry, resume in the queue, with resume answered 503 then 202 recording one identical key; a 409 on rename shows reload and no second PATCH is sent; a starter press navigates to its `to` and a failing starter shows `ErrorNotice`; after `stopServer` the start button is disabled within one heartbeat (`heartbeatMs: 100`) with the last confirmed time shown.
- [ ] Run `unit apps/web/src/features` and `browser apps/web/src/routes/projects apps/web/src/routes/jobs`, expect FAIL. Implement; stories `DS-P01/{Home,Project,Jobs}` with empty, conflict, deleted and offline states. Run, expect PASS. Live behaviour is W06-05 and W06-06.
- [ ] Commit: `feat(web): add start page, project page and job queue`

**Acceptance:** FR-4, FR-8, FR-15, FR-17, FR-19.

### Task 16: Run shell, compare shell, settings

**Files:** Create `routes/edition/{Run,Compare}.tsx`, `routes/settings/Settings.tsx`, `features/{results,comparison,export,settings}/{model,api}/*`. Test: siblings.

**Interfaces:** Consumes `watchAttempt`, `EditionModule`, Task 6, 7 and 9 components. Produces `toMonitorProps(view: StreamView): Omit<ExecutionMonitorProps,"onCancel"|"onRetry"|"onResume">`, `toggleRun(selected: readonly string[], id: string): string[]` (at most 16), `canCompare(selected): boolean` (2 to 16), `exportView(e: ExportResponse | null, href: string): { status: ExportDialogProps["status"]; sha256: string | null; href: string | null }`, `exportPollMs(status): 1000 | false` (while `queued` or `running`), `toMetricRows(snapshot, manifest: ResultManifest | null): MetricValueProps[]` (values from `manifest.summary`, skipping `thermo_columns` and `trace_columns`; status `nonconverged` when the state is nonconverged, else the snapshot validity, else `unavailable`), `seriesToTable(series): SeriesTable` (missing keys and resync markers become `null`; x is `step`; a `y` unit is `""` because events carry none).

Run shell, edition-neutral: status and monitor (Resume when `canResume`, then navigate to the new attempt), live metrics chart and table, summary values, diagnostics, provenance, artifacts, export; extra views come from `module.views(snapshot, live)`. Compare: select 2 to 16 runs of one edition (stored in URL), `POST /comparisons`; a `Problem` lists its `issues`, with an "allow model differences" checkbox that sets `allowModelDifference`; success shows summaries, `differences` and `module.compareContent`. Settings: theme and number format with `If-Match`; storage used and free from capabilities; retention text ("A deleted project can be restored for N days, then it and the exports and comparisons that include its runs are removed", N = `retentionDays`); client log preview and download; diagnostics download for chosen recent runs.

Export goes through `sendOnce`.
- [ ] Write failing tests:

| Call | Expected |
|---|---|
| `toMetricRows(nonconverged, manifest with summary {e_pot: {value:-5.5, units:"epsilon"}} and thermo_columns, trace_columns)` | exactly `[{label:"e_pot",value:-5.5,unit:"epsilon",status:"nonconverged"}]` |
| the same summary with validity `partial` / `accepted` / `null` | status `partial` / `accepted` / `unavailable` |
| `seriesToTable([s(1,step 10,{e:-1,k:2}), {seq:2,gap:true}, s(3,step 30,{e:-3})])` | x `[10,null,30]`; y `e` `[-1,null,-3]`, `k` `[2,null,null]` |
| `toMonitorProps`, progress `{step:25,total:100}` / `total:null` | `progress` 0.25 (rendered "25%") / `null` |
| `toMonitorProps` per state, connectivity live | `canCancel`, `canRetry`, `canResume` as Task 14, `denyReason: null` |
| `toMonitorProps`, connectivity stale | all three `false`, `denyReason` "Server not reachable" |
| `toggleRun`: add, remove, 17th; `canCompare` of 1, 2, 16, 17 | added, removed, unchanged; false, true, true, false |
| `exportView` per state queued, running, succeeded, failed, expired, null | that status (`idle` for null); `href` and `sha256` only when succeeded |

View tests on fixtures and the test server: `RunView` on the succeeded `md` fixture shows each summary value with its unit and each artifact digest; on the nonconverged `relax` fixture each of the literal summary rows shows "Not converged"; a probe module's view appears as a tab; unmounting `RunRoute` brings `serverStreams()` to 0; export goes queued, then succeeded with a link, and failed and expired show no link, with 503 then 202 recording one key; `CompareView` with the `Problem` fixture lists its issues and no result table, ticking the box posts `allowModelDifference: true`, and success lists `differences`; `SettingsView` shows the capabilities storage numbers, the retention sentence with its number, the log preview; a theme change and a number format change each PATCH with `If-Match`; a 409 shows the conflict notice; the diagnostics button posts the chosen ids and downloads the reply.
- [ ] Run `unit apps/web/src/features` and `browser apps/web/src/routes/edition apps/web/src/routes/settings`, expect FAIL. Implement; stories `DS-P01/{Run,Compare,Settings}` with partial, nonconverged, incompatible and stale. Run, expect PASS. Live behaviour is W06-07 to W06-09.
- [ ] Commit: `feat(web): add run and compare shells and settings`

**Acceptance:** H11, FR-2, FR-15, FR-20.

### Task 17: Router, entry point and build

**Files:** Create `apps/web/src/app/router.tsx`, `tests/web/app.spec.ts`, `apps/web/src/build/chunkModules.ts`; create or replace `apps/web/{index.html,vite.config.ts,src/main.tsx}`; modify `tests/web/playwright.config.ts`; and delete any other page file plan 01 left under `apps/web/src`. Test: `router.test.ts`, `main.test.tsx`, `build/chunkModules.test.ts`.

**Interfaces:** Consumes every `XxxRoute`, `editionModules`, the search parsers. Routes (C6): `/`, `/jobs`, `/settings`, `/docs`, `/about`; and `/$edition/{projects/$pid, projects/$pid/structure, projects/$pid/experiments/new, runs/$aid, compare, studies/$sid, reference}`; plus not-found. Edition pages use `lazyRouteComponent`. An `$edition` that is not `materials` or `quantum` renders NotFound; so do `structure`, `experiments/new`, `studies` and `reference` for an edition with no module. Navigation items come from the shell plus `module.navItems()`.

`vite.config.ts`: `build.manifest: true`, `assetsInlineLimit: 0`, `worker.format: "es"`, no production source maps, `define: { __APP_VERSION__: JSON.stringify(process.env.APP_VERSION ?? "dev") }`, `preview: { port: 8085, headers: { "Content-Security-Policy": CSP } }` with the string of Task 18. `main.tsx` applies `rootAttributes(location.pathname, null)` before first render (no inline script) and passes `location.reload.bind(location)` as `onRefresh`. `chunkModules(): Plugin` writes `.vite/chunk-modules.json` as `{ [chunkFileName]: moduleId[] }` from each output chunk's module list; `vite.config.ts` and the harness use it.

- [ ] Write failing tests: `router.test.ts` with a memory history: `/physics/runs/y` and `/quantum/reference` with an empty module map resolve to not found; the run route's `validateSearch` is `parseRunRouteSearch(q, editionModules)`; with a probe module, `/materials/reference` renders its page. `main.test.tsx` adds `#root`, sets the path `/quantum/reference`, imports `main.tsx` and finds `data-edition="quantum"` and content in `#root`. `chunkModules.test.ts` builds a two-file fixture with real Vite: the file lists both modules under the entry chunk. `app.spec.ts` on `vite preview` of the real build: `/docs` and `/about` render, a deep link and reload keep the page, Back returns, the skip link is first, an unknown path shows not found, no console error other than failed `/api` and `/health` requests.
- [ ] Run `unit apps/web/src/app/router.test.ts` and `e2e app.spec.ts` (the Playwright config's `webServer` runs `pnpm --filter web build && pnpm --filter web exec vite preview`), expect FAIL. Implement; run, expect PASS.
- [ ] Commit: `feat(web): wire routes and entry point`

**Acceptance:** FR-12, FR-14.

### Task 18: CSP and bundle budget

**Files:** Create `tests/web/{check_bundle.py,test_check_bundle.py,csp.spec.ts}`, `tests/web/harness/{index.html,main.tsx,vite.config.ts}`; modify `tests/web/playwright.config.ts` (second `webServer`: the harness preview on port 4185).

**Interfaces:** `check_bundle.py --dist DIR --limit BYTES`: walks `.vite/manifest.json` from the entry through static `imports` (not `dynamicImports`), sums gzip level 6 bytes of JavaScript, fails on the limit or on any chunk whose entry in `.vite/chunk-modules.json` holds a `node_modules` path of `three`, `echarts` or `zrender` (a missing file is exit 1), prints a per-chunk report, exit 0 or 1. The harness is a second Vite entry that mounts, chosen by `?view=`, every `XxxView` with the plan 01 fixtures plus a viewport, a chart, a tooltip, a dialog, the mesh worker on an analytic sphere and the artifact worker; its preview sends the same headers.

The policy, which plan 04 sends from the Deno API and W06-11 checks:
`default-src 'self'; script-src 'self'; style-src 'self'; worker-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`

- [ ] Write failing tests: the Python test writes a real manifest and real files to a temp dir (at the limit exits 0; one byte over exits 1; no module list exits 1). Marked heavy, it also builds real fixtures with `chunkModules()`: an entry that statically imports `three` exits 1, one that imports `echarts/core` exits 1, one that only `import()`s `three` exits 0. `csp.spec.ts` asserts the response header equals the string above, collects `securitypolicyviolation`, console errors and every request URL while visiting every app route and every harness view; expects no violation and no request outside its own origin.
- [ ] Run `uv run --project tools pytest tests/web/test_check_bundle.py` and `e2e csp.spec.ts`, expect FAIL. Implement.
- [ ] Run `python3 tools/heavy.py -- pnpm --filter web build && python3 tests/web/check_bundle.py --dist apps/web/dist --limit 358400` and the spec, expect PASS. Run F7 and F10 once each and record the failures.
- [ ] Commit: `build(web): enforce content security policy and initial bundle budget`

**Acceptance:** H8, NFR-1, NFR-2, F7, F10; bundle part of A01.

### Task 19: Accessibility, story coverage, code coverage and evidence

**Files:** Create `tests/web/{a11y.spec.ts,web-guards.test.ts,accessibility-checklist.md}`, `specs/requirements/05.yaml`, `release/evidence/05/{gates.json,*.log}`; add any test a miss calls for.

**Interfaces:** Guard test: `storyViolations(root: string, requiredIds: readonly string[]): string[]` (in the test file); the real run passes DS-A01, A02, M01 to M03, O01 to O05, T01, P01. Every component under `packages/{ui,ui-science}/src` and `apps/web/src/editions/*/ui`, and every `XxxView` under `apps/web/src/routes`, has a story whose title matches `^DS-([AMOTP]|D[MQ])\d\d/<Component>$`, and every shared DS ID in scope has at least one story.

- [ ] Write failing tests. `web-guards.test.ts`: on a temp tree with a real `apps/web/src/editions/materials/ui/LatticeParameters.tsx`, `storyViolations` reports it without a story, accepts title `DS-DM01/LatticeParameters`, and rejects `DM01/LatticeParameters`, accepts `DS-P01/Jobs` and reports a `JobsView` without a story; unstoried components under `packages/ui/src` and `packages/ui-science/src` are each reported, as is a required ID with no story; `apps/web/.storybook/main.ts` `stories` contains the `editions/*/ui` and `routes` globs; on the real tree the result is empty. `a11y.spec.ts` on the harness: for each view, each theme, widths 360/768/1024/1440 and a 200% zoom context (viewport 720x450, `deviceScaleFactor` 2): `AxeBuilder` reports no serious or critical violation, no horizontal overflow, one `h1`; keyboard-only journeys with `page.keyboard` only (create project on the start page, cancel in the queue, download CSV and open export on the run view), and again with WebGL disabled, each observed by the intent the harness records.
- [ ] Run `unit tests/web/web-guards.test.ts` and `e2e a11y.spec.ts`, expect FAIL on the first gaps.
- [ ] Fix every finding in the owning package. Write the manual checklist (VoiceOver rotor headings and landmarks, table reading, dialog focus, zoom, reduced motion) with expected results; plan 09 executes it.
- [ ] Write `specs/requirements/05.yaml`: M-S19, Q-S19 (`T-M-S19 T-Q-S19 every catalog component has a titled story`, `web-guards.test.ts`); M-S10, Q-S10 (`T-M-S10 T-Q-S10 shared components and views are accessible`, `a11y.spec.ts`); M-S24, Q-S24 (`T-M-S24 T-Q-S24 pure reconcile`, Task 5). No other requirement is marked proven here. `python3 tools/trace.py` passes.
- [ ] Run the full gate: `python3 tools/heavy.py -- python3 tools/ci.py all`, unit, browser, storybook, `e2e` (all four specs), then `e2e a11y.spec.ts --project=firefox --project=webkit`. Expect PASS. Run F8 and F9 once. Save logs and `gates.json` (program C6 evidence rows for A21 and the web parts of A22, A24 and A01, `workerDigests: {}`) to `release/evidence/05/`.
- [ ] Run `python3 tools/ci.py coverage --plan 05`, expect exit 0; fix every miss with a test or by removing the code. Run F13 once: exit 1 naming the added function. Run `python3 tools/check_tests.py --plan 05`, expect exit 0, and `python3 tools/heavy.py -- python3 tools/mutate.py --critical <the files listed in "Coverage and hard-to-reach code"> --out release/evidence/05/mutate.json`, expect exit 0.
- [ ] Commit: `test(web): gate accessibility and component coverage`
- [ ] Final branch review: one reviewer who built no task reads the whole `plan/05` diff (plan 00, "Review of every task", step 6); fix its findings and re-run the gate before asking Evint to merge.

**Acceptance:** M-S19, Q-S19, M-S10, Q-S10, H9, H13, F8, F9, F13; A21 (shared IDs).

# Part 2: test specification

Tasks state the assertions. This part gives helpers and the cases not listed there.

| Test file | Helpers and additional key assertions |
|---|---|
| `design-tokens/*.test.ts` | `textPairs(tokens)`, `controlPairs(tokens)`; `speciesColor` cycles deterministically and adjacent indices differ |
| `ui/atoms/*.test.tsx` | `renderThemed(el, {theme, edition})`; every interactive atom has a non-empty accessible name |
| `ui/molecules/*.test.tsx`, `organisms`, `templates` | `atWidth(px)`; rendering adds no `performance.getEntriesByType("resource")` entry of type `fetch` |
| `web-client/api/*.test.ts` | `deadUrl = "http://127.0.0.1:1"`; abort rejects without a log entry; GET retries exactly twice on 503 parse results, POST never |
| `web-client/clientLog.test.ts` | ring keeps 200 entries and <= 64 KiB; `info` level drops `debug`; unknown fields are not stored; an unknown event name is kept with allowed fields only; each of the seven events has its exact key set |
| `event-stream/*.test.ts` | `snap(seq)` and `terminal(seq)` start from the attempt fixtures; `base(seq)`, `phase(seq)`, `eventSeq()` and `mutations()` arbitraries, `drive`, `inOrder` |
| `ui-science/fields/rows.test.ts` | `fileRowSource(path, rowBytes)` (real file reads, records windows) |
| `ui-science/fields/marchingTetrahedra.test.ts` | `vertices`, `area`, `signedVolume`, `edgeUseCounts` written in the test from the mesh arrays, sharing no code with the mesher |
| `ui-science/viewer/*.test.ts(x)` | `cornerScene(n)` builds the two-cluster picking scene |
| `apps/web/**/*.test.ts(x)` | `frozen(x)` deep freeze used on every view-model input; `moduleWith(overrides)` builds a plain `EditionModule` value with empty pages, views and starters; `run(state, events)` and `puts(effects)` live in `draftSync.test.ts` |
| `tests/web/*.spec.ts` | `violations(page)` listener installed before navigation; harness intents read from `window.__intents` |
