# B-Mat Studio — Web application product specification, technical blueprint and release plan

**Revision:** 3.0 | **Date:** 2026-12-30 | **Status:** implementation specification, not an implemented or deployed application  
**Target:** modern standards-based web browsers; native Linux Blood compute service; M4/24 GB development/reference machine  
**Companion:** BLOOD_QUANTUM_CHEMISTRY_ENGINE_BLUEPRINT.md

This revision supersedes the desktop architecture in revision 2. The entire product is a web application: users visit an HTTPS URL, not a Tauri/Electron/native executable or installer. A separately deployed backend and native Blood computational worker are deliberately permitted. No browser-side native installation, mandatory local daemon, desktop packaging, Apple Developer credentials, or runtime compiler for users. Local development may run the same web stack and native worker on the developer's M4. Offline numerical calculation via browser WASM is a future capability, not claimed in R1.

Four normative stages: (1) product/functional/scientific specification, (2) researched technology decision + technical architecture + Atomic Design and functional core, (3) X-driven structures and code-agent delivery, (4) requirement-to-blueprint acceptance, validation and web release. All original scientific mathematics, algorithms, validation gates and candidate research programs are retained. R1 is a deployable research-preview product with narrow validated scientific scope. Future methods must not be actionable until independent scientific gates pass.

## 1. Product, functional and scientific specifications

### 1.1 Product definition

**Goal:** a polished browser-based scientific workbench with hosted computation, authenticated private projects, real interactive scientific output and reproducible exports, accessible without installing software. Local development on M4 may run the backend and Blood worker natively; public users visit a URL.

**R1 scientific capability boundary:** Single-species reduced-unit Lennard-Jones, orthorhombic periodic cells, velocity-Verlet NVE and Metropolis NVT, direct/Verlet force paths, RDF/MSD/transport where valid, lattice construction and validated zero-temperature vacancy comparison. Real-material potentials, long-range electrostatics, reactive dynamics, general NPT, and automated phase diagrams are future work. The R1 generic model is not a quantitative corundum/metal model.

**Primary journey:** Generate a 256-atom FCC reduced LJ configuration; select bundled stable NVE template, validate and run; inspect energy, cell trajectory, selection and scientific status. Run canonical MC example separately for equilibrium structure; compare compatible results and export a reproducibility package.

Personas and jobs-to-be-done:
- Researcher: control model and numerical parameters, preserve data/metadata, compare compatible experiments, export research evidence and rerun old work.
- Student: use guided templates, understand method assumptions/units, complete real experiment, interpret its evidence.
- Validator/developer: access exact configuration, diagnostic trace, versioned scientific tests and native CLI.
- Lab operator: deploy or roll back the web service, manage project/storage/compute quotas, identity, backup and restore, optionally share a redacted diagnostic bundle.

R1 excludes public anonymous compute, arbitrary executable plugins, native desktop/mobile distribution, billing, open team collaboration and unsupported/automatic scientific conclusions. Authenticated private cloud/server projects and controlled invitation are in scope. No advertised unvalidated methods.

### 1.2 Stable requirements

Product requirements use prefix M-. B01–B15 define technical components; FUNCTIONAL capability IDs F01–F14 describe user intentions and use cases; atomic DS IDs map into S19. Each MUST maps to one or more technical components and an executable acceptance scenario in Part IV. Every item in R1 is real data, not a demo of future functions.

| ID | Requirement | Normative behavior | Blueprint |
| --- | --- | --- | --- |
| M-S01 | Project lifecycle | Create/open/rename/duplicate/archive/restore private workspace projects with durable server revisions/run links. | B06,B07,B10 |
| M-S02 | Structure import/edit | Upload preview, show geometry/units, undo/redo 50 edits, commit canonical revision; malformed input rejected. | B02,B03,B04,B07,B12 |
| M-S03 | Experiment designer | Templates, validated capable model, units, advanced form, resource preflight and immutable recipe. | B02,B03,B04,B12 |
| M-S04 | Persistent job lifecycle | Queue monitor cancel/retry/compatible resume; durable server attempts and quotas; browser close does not cancel. | B04,B05,B06,B07 |
| M-S05 | Live science status | Real phase/metrics/units, progress only known, warnings, status after reconnect. | B02,B04,B09 |
| M-S06 | Scientific visualization | Real 3D or field viewport, charts/tables, stable selection and measurement, fallback. | B02,B08,B14 |
| M-S07 | Results/compare/export | Partial vs accepted, model/units compatibility and actual raw data/figure download. | B02,B07,B08 |
| M-S08 | Reproducibility | Immutable input/model/result digests, engine/platform/seed metadata, replay and private export. | B05,B07,B08 |
| M-S09 | Durability | Revision autosave/server conflict, DB/object commit and fenced recovery, migration/backup. | B06,B07,B09 |
| M-S10 | Accessibility | Keyboard/VoiceOver, focus, contrast, responsive, 200% zoom, scientific canvas alternatives. | B02,B08,B14 |
| M-S11 | Privacy and network behavior | No optional telemetry by default; hosted storage disclosure, private artifact, stale state on disconnect. | B07,B09,B10 |
| M-S12 | Security/budgets | Validate uploads, DTOs and worker envelopes, CPU/memory/storage/network sandbox, no arbitrary shell. | B04,B05,B06,B07,B10 |
| M-S13 | Performance | Browser latency/graphics and measured Linux worker compute/RSS; declare M4 and network baseline. | B01,B05,B08,B09,B11 |
| M-S14 | Onboarding and documentation | Actual guided starter, model/units/limitations, help, citation and privacy. | B02,B08,B11 |
| M-S15 | Web deployment | HTTPS URL with SPA + API + isolated native worker; no client install, required supported browsers and docs. | B01,B10,B11 |
| M-S16 | Migration and rollback | Versioned compatible schemas/workers, backup/recovery, staging canary and safe deployment rollback. | B06,B07,B11 |
| M-S17 | Scientific integrity | Capability-limited controls, numerical status independent of model applicability, partial/failure marked. | B04,B08,B12 |
| M-S18 | Support and observability | Structured redacted error/correlation logs, server status/alerts and user diagnostic export. | B05,B08,B10,B11 |
| M-S19 | Atomic/component design | Five-tier design system tokens/atoms/molecules/organisms/templates/pages, typed component states, stories and accessibility. | B02,B14 |
| M-S20 | Authentication/authorization | OIDC session, private workspaces, owner/editor/viewer role, server authz per entity/download/SSE. | B04,B06,B10 |
| M-S21 | Reconnect and routing | Validated URLs, refresh/back/deep link, real SSE/cursor snapshot and duplicate/reorder recovery. | B02,B04,B09 |
| M-S22 | Admission and compute quotas | Per-workspace rate/job/CPU/storage budgets and fair queue, enforced isolated worker and download constraints. | B05,B06,B07,B10 |
| M-S23 | Hosted operations | Private service/config, TLS, health/readiness, structured telemetry, backup/restore and tested code/schema release switch. | B07,B10,B11 |
| M-S24 | Functional architecture | Pure core and function-oriented UI, explicit effects/ports, deterministic reducers, Result/error contracts and boundary tests. | B03,B14,B15 |
| M-D01 | Structure laboratory | Generate SC/BCC/FCC, edit species/positions/cell, import supported XYZ/extended XYZ; stable atoms and defect revisions. | B02,B03,B04,B05,B06,B07,B08,B12,DM1 |
| M-D02 | Simulation designer | LJ parameters/cutoff, NVE vs MC, steps, sampling, seed, initial T and neighbor scheme. No unsupported force fields. | B02,B03,B04,B05,B06,B07,B08,B12,DM2 |
| M-D03 | Numerical simulations | Direct/Verlet LJ, velocity-Verlet NVE, Metropolis NVT with diagnostics and checkpoints when supported. | B02,B03,B04,B05,B06,B07,B08,B12,DM2 |
| M-D04 | Trajectory viewer | Frame scrub, play/pause, select atom/cell, wrapped/unwrapped, unit-labeled distance, export frame. | B02,B03,B04,B05,B06,B07,B08,B12,DM3 |
| M-D05 | Thermodynamic analysis | Energy, pressure, T, momentum, RDF, valid MD MSD/diffusion, MC acceptance and uncertainty. | B02,B03,B04,B05,B06,B07,B08,B12,DM4 |
| M-D06 | Crystal and vacancy study | Pristine vs single-vacancy relaxation and matched formation-energy/displacement comparison, generic LJ only. | B02,B03,B04,B05,B06,B07,B08,B12,DM1,DM2,DM4 |
| M-D07 | Experiment matrix | Temperature/density/seed sweep with resource estimation, replicas, failure-aware aggregation and CIs. | B02,B03,B04,B05,B06,B07,B08,B12,DM4 |
| M-D08 | Materials reference | NIST/LAMMPS matching conventions, reference fixture, verification and reproducible tutorial. | B02,B03,B04,B05,B06,B07,B08,B12,DM5 |

### 1.3 Functional architecture — capabilities and boundaries

User-facing capabilities are independent of implementation technology. Each operation has explicit actor, trigger, prerequisites, allowed effects, outcome and failure behavior. Privileged backend authorization is mandatory for all workspace resources. Public example/help pages are read-only; interactive run submission requires authenticated invited workspace membership. R1 individual private workspace by default; team sharing, anonymous public compute and billing are excluded. Owner can manage membership during controlled invitations; viewer cannot mutate or launch; editor can work within workspace subject to quota. Site admin access not implicit access to scientific data; audited limited support escalation only by policy.

| ID | Capability / functional unit | Input → output | Fail/alternate path | Trace |
|---|---|---|---|---|
| F01 | Authenticate + open workspace | OIDC session + authorized workspace → workbench | expired/revoked session → re-auth preserving safe server-side draft; no cross-tenant disclosure | S20 |
| F02 | Manage projects | authorized actor + name/revision → project/revisions | validation/conflict or archived; no unintended overwrite | S01,S09 |
| F03 | Import/edit/validate structure | upload + units/options + edit operations → preview/canonical immutable revision | malformed, unsupported, collision; field errors, preserve original | S02,D01 |
| F04 | Design calculation | structure revision + supported model/method + options → validated recipe & estimate | invalid combination, insufficient resource or quota, show remedy | S03,D02 |
| F05 | Submit/queue/execute | recipe digest, idempotency key → job and attempt | expired session/quota, worker fail; durable retry explicit | S04,D03 |
| F06 | Monitor and manage run | attempt ID/sequence → true phase/events/results status | disconnected → stale indicator, reconnect snapshot/replay; cancel or retry authorized | S04,S05,S21 |
| F07 | Inspect model | stored structure/revision or actual computed frame/field → viewport/selection/table | WebGL unavailable → 2D/table; oversized display decimates transparently | S06,D04 |
| F08 | Analyze and compare | valid result IDs/definition → metric/chart/table | unit/model mismatch or partial/nonconverged → labeled unavailable, no fabricated number | S07,D05 |
| F09 | Multi-run experiment | sweep/study recipe + seeds/grid → validated unique jobs and result aggregate | per-point failure visible, quota/limit preflight, no silent removal | D06,D07 |
| F10 | Verify and reproduce | run/fixture/model metadata → numerical validity and replay manifest | mismatch, unverifiable reference → failed/not-run with reason | S08,S17,D08 |
| F11 | Export/import research package | authorized artifact selection + format → checksummed ZIP/data/report | expired URL or quota, integrity mismatch; reauthorize without rerunning science | S07,S08 |
| F12 | Preferences/support | typed settings + diagnostics toggles → updated preference / sanitized bundle | permission/revision conflict; explicit safe error | S11,S18 |
| F13 | Deploy and maintain web service | approved artifact + migrations + checks → healthy release/rollback | failed migration, health, tenancy or scientific test → halt or rollback | S15,S16,S23 |
| F14 | Design quality & capacity | component states, accessibility and measurement → evidence | not-run/fail blocks release, no placeholder functionality | S10,S13,S14,S19,S22,S24 |

### 1.4 Information architecture, routing and responsive UX

Single-origin web workbench with two route namespaces (/materials and /quantum); shared app shell, identity, API and design system; logical products remain independently navigable, scoped capability catalogs and lazy chunks. One deployment may serve both or edition feature flags; no separate native apps. Public home, supported capabilities, docs and read-only examples do not expose user data. Private routes always server-authorized. Route address includes workspace/project/attempt IDs (opaque and never trusted for permission). Validated search state for tabs, filters and selected frame, not raw secrets/files. Browser back/forward/refresh/deep links restore from URL and server. Every route has pending, empty, forbidden/not-found, error, stale/reconnect, partial and success states where relevant.

| Route | Template | Main purpose |
|---|---|---|
| / | PublicLayout | Product description, release scope, example docs, Sign in |
| /login, /auth/callback | AuthLayout | OIDC redirect and callback handled by backend; progress/failure/help |
| /w/:wid | HomeTemplate | Recent projects, examples, create/open, status |
| /w/:wid/materials/projects/:pid | ProjectTemplate | Input revisions, recipes, jobs, archive, duplicate and restore |
| /w/:wid/materials/projects/:pid/structure | EditorTemplate | Import, coordinate/cell or nucleus editor, viewport, undo/redo, revision save |
| /w/:wid/materials/projects/:pid/experiments/new | ExperimentTemplate | Template/model choice, validated forms, resource estimate, submit |
| /w/:wid/jobs | QueueTemplate | Cross-edition queue, filters, phase, cancel/retry, quotas |
| /w/:wid/materials/runs/:aid | RunTemplate | Status, diagnostics, data, plot/viewport, provenance, export |
| /w/:wid/materials/compare | CompareTemplate | Select compatible runs, charts/table and export |
| /w/:wid/materials/studies/:sid | StudyTemplate | Domain-specific sweep/scan/defect research, per-attempt status and aggregate |
| /w/:wid/materials/reference | ReferenceTemplate | Verified datasets/citations/fixtures, actual validation evidence |
| /w/:wid/settings | SettingsTemplate | Preferences, membership/quotas, privacy/retention, support |
| /docs, /about, /status | DocumentationLayout | Supported methods, tutorials, system status, version and credits |

Routes are proposal; generate type-safe TanStack Router manifest, handle route params/search schema; define auth route guards only for UX (server is actual authorization). Hiding unsupported model is not security. No external redirect from unvalidated returnTo.

| Domain workspace | Required UI | Interaction and state |
| --- | --- | --- |
| Structure Lab | 3D periodic cell, lattice wizard, atom/coordinate table, units, defect tools | Import preview and validate, edit revision, reject impossible density / overlap / invalid cell |
| Simulation Designer | Ensemble tabs, LJ parameters, integrator/step or MC proposal, seeds, resource card | MC labels move count; MD labels physically meaningful time; unsupported actions absent |
| Trajectory | 3D viewport, timeline scrubber, frame metadata, unit scale, atom measurements | Seek indexed frame, play/pause, wrap/unwrap using saved image counters, loading/partial |
| Results | Energy/K/U, T/P/momentum, RDF, valid MSD, MC acceptance, uncertainty and warnings | Chart/table aligned, fit window and sampling sufficiency gate, export source data |
| Experiment Matrix | Variable grid, independent seeds, jobs, filter status, aggregate plots | Validate every config, budget and queue; failure excluded transparently from aggregate |
| Crystal Study | Side-by-side pristine/vacancy geometry, relaxation trace, displacement, formation energy | Require matched model/relaxation convention and converged runs; no result on failure |

### 1.5 Design language

Professional scientific instrument rather than generic marketing/dashboard. Edition ruby #A23A4B (light), #E7909D (dark), neutral surfaces #F7F8FA and #171C24; data foreground prominent, restrained accent for primary action/selection. No unnecessary text/badges/ornaments. Semantic color always accompanied by label/icon; scientific legend independent from status. Actual contrast audited. Use native semantic HTML, system SF/Inter fallback, typography 12/14/16/20/28/36, tabular numeric values; spacing 4/8/12/16/24/32/48, radius 4/8/12, accessible focus ring. Tokens centralized. Mobile-responsive browser, no mobile native app.

~~~text
Top bar: suite + workspace / project breadcrumb | queue state | help / profile
Desktop (>=1280): 224px nav | fluid scientific canvas/chart/table | 320px inspector
Tablet (~768–1279): collapsible navigation, inspector drawer, full-width work pane
Phone (360–767): single-column project/jobs/results and accessible structure/table editor;
                 viewer fits width, advanced parameters grouped, drawer/fullscreen viewer;
                 CPU-heavy 3D fallback table; no horizontal page overflow
Bottom panel: resizable timeline / data / logs; contextual status only
~~~

Screen-reader headings/landmarks, proper form labels/descriptions, sticky primary action only if does not obscure content, semantic errors with link to field, keyboard focus restore, reduced motion, zoom to 200% reflow except scientifically necessary canvas/table local scroll with alternative. Use Ctrl/Cmd+S for explicit draft save when page focused, Ctrl/Cmd+Z editor undo, avoid intercepting native browser open/close/find; expose shortcut help, keyboard controls for canvas. Responsive breakpoints validated 360, 768, 1024, 1440, both themes and 200% zoom, touch targets >=44px where appropriate. All primary operations (including run/export) work without mouse or 3D graphics; offline network outage shows honest stale state and unsent draft warning; no scientific results invented. Use real computed geometry/plots; no unrelated decorative science image passed as output.

### 1.6 Scientific model specification (retained original science)

> All original scientific formulas, model conventions and experiment hypotheses retained. Original future-method roadmap does not imply availability in the R1 web app.

### Original scientific reference: Executive definition (original §1)

Build **B-Mat**, a modular, CPU-first atomistic computational materials science engine in Blood. It shall simulate classical atomistic systems, quantify uncertainty, validate physical invariants, and export reproducible research artifacts. It is a research instrument and testbed for Blood, not a production replacement for LAMMPS or a general electronic-structure solver.

#### 1.1 Scientific research questions

| ID | Hypothesis to test | Discriminating experiment |
|---|---|---|
| M-H1 | Temperature and density systematically alter microscopic structure and transport in a model fluid. | Lennard-Jones fluid; RDF, diffusion, equation of state with replicated temperature/density sweep. |
| M-H2 | Finite-size, cutoff and timestep choices explain measurable numerical and sampling differences. | Crossed convergence study with identical potential convention and reference geometry. |
| M-H3 | Defects modify local relaxation and energy in a validated crystalline model. | Perfect versus single-vacancy crystal, multiple supercell sizes. |
| M-H4 | Spatial neighbor indexing lowers computational cost while preserving force accuracy. | Direct all-pairs versus cell-linked/Verlet lists. |
| M-H5 | Explicit services, ownership and property testing improve failure visibility without unacceptable overhead. | Seeded replay, mutation/fault injection and matched Blood/Rust kernels. |

M-H1–H3 are **materials-science** questions; M-H4–H5 are **software engineering** questions. Report them separately. Do not claim discovery or language superiority from a single benchmark.

#### 1.2 Deliverables and exclusions

**MVP:** three-dimensional single-species Lennard-Jones particles, orthorhombic periodic cells, velocity-Verlet NVE, Metropolis NVT, direct and neighbor-list forces, observables, checkpoint/restart and reference-validation suite.

**Expanded scope:** multi-species classical force fields, thermostats/barostats, crystalline configurations, vacancy/interstitial studies, mechanical response, RDF/MSD, finite-size scaling, coarse-grained self-assembly and a documented force-field interface.

**Explicitly excluded from MVP:** reactive chemistry, bond breaking, quantum tunneling, first-principles band structures, real gemstone coloration prediction, production multi-GPU/MPI, and long-range electrostatics. Later additions require their own validation. Classical potentials cannot predict electronic absorption spectra by themselves.

---

### Original scientific reference: Scientific model specification (original §3)

#### 3.1 Units and initial systems

Use reduced Lennard-Jones units internally for initial model: length sigma, energy epsilon, mass m, time tau = sigma*sqrt(m/epsilon), temperature epsilon/k_B, pressure epsilon/sigma^3. Store conversions and definitions in metadata; use SI only at export or explicit input conversion. Never label a generic reduced model as experimental argon without documenting a calibrated parameterization and its limits.

For an orthorhombic cell L=(Lx,Ly,Lz), require positive lengths and for single-image cutoff require rc + skin <= min(L)/2. Wrap coordinates into [0,L). Define minimum-image displacement as d - L*round(d/L) componentwise with a documented tie convention. General triclinic geometry is a later module; componentwise fractional rounding is not generally sufficient for arbitrary skew cells.

#### 3.2 Lennard-Jones model

Pair displacement r_ij = r_i - r_j, d = norm(r_ij). Potential and force for an untruncated 12-6 model:

```text
U(d) = 4 epsilon [(sigma/d)^12 - (sigma/d)^6]
F_ij = 24 epsilon [2(sigma/d)^12 - (sigma/d)^6] r_ij / d^2
F_ji = -F_ij
U_total = sum_(i<j) U(d_ij)
```

Evaluate using squared distances and powers of sigma^2/d^2; reject d=0 or nonfinite, rather than inventing a capped force. Pair enumeration is once per unordered pair. Support a named cutoff convention: raw truncation, energy shifted U(d)-U(rc), and **linear-force shifted** U(d)-U(rc)-(d-rc)U'(rc) with correspondingly modified force. Outside cutoff use zero. Default experiments use force shift to avoid cutoff force discontinuity; reference configurations must match convention exactly. Long-range tail corrections are separate optional analysis; never mix shifted and unshifted reference data.

#### 3.3 Velocity-Verlet NVE

```text
initialize F(x0), U0
repeat:
  v_half = v + 0.5*dt*F/m
  x_new = x + dt*v_half
  wrap positions and update image counters
  rebuild neighbor list if necessary
  F_new, U_new, virial = evaluate(x_new)
  v_new = v_half + 0.5*dt*F_new/m
  validate finite values; publish completed state
```

Initial velocities via documented Gaussian sampling, optional center-of-mass momentum removal, optional rescale during initialization only. Evolve NVE with no velocity rescaling. Temperature estimator uses the correct degrees of freedom, subtracting removed constraints/COM. Keep timestep fixed during convergence tests. Start with reduced dt 0.001–0.005 and experimentally verify stability rather than guarantee it. Validate against LAMMPS velocity-Verlet [3].

#### 3.4 Neighbor search

Direct O(N^2) implementation is the correctness oracle. Cell list bins with width at least rc+skin, enumerate neighboring bins without duplicate pair creation (including periodic small-cell corner cases), then filter by list radius. Verlet list stores pairs within rc+skin; rebuild when any atom displacement since build exceeds skin/2, or after cell deformation. For fixed bounded density, expected near-linear neighbor construction/work per step; not a worst-case promise. Differential test exact pair coverage against direct enumeration on randomized small cells. Parallel evaluation: thread-local force buffers plus deterministic reduction or race-free ownership scheme; budget buffers before allocation.

#### 3.5 Monte Carlo NVT

Metropolis displacement of one uniformly selected particle with symmetric trial proposal. Evaluate energy difference exactly under same potential. Accept when log(u) < min(0,-beta*deltaU), u drawn in (0,1). Record rejection as a valid Markov step. During burn-in tune proposal width; freeze for sampling. Confirm detailed balance by small-state tests and equilibrium comparisons with independent MD NVT method once validated. Do not use MC transitions as physical time or infer diffusion from Metropolis steps.

#### 3.6 Later ensembles and force fields

| Extension | Scientific requirement / acceptance |
|---|---|
| Langevin NVT | Document integration splitting and fluctuation-dissipation; sample canonical temperature distribution; verify with known harmonic oscillator. |
| Nosé–Hoover chains | Specify integration algorithm, masses and DOF; check canonical distributions, not merely mean temperature. |
| NPT | Independently implement and validate volume/cell moves or barostat, ensemble measure and pressure statistics. |
| Multi-species LJ | Explicit parameter matrix and mixing rule; no implicit mixing rule without metadata. |
| Harmonic bonds/angles | Correct force derivatives; test rigid-motion invariance and finite-difference gradients. |
| Coulomb/Ewald/PME | Separate precision/convergence study, neutrality and boundary convention, compare reference engine. Not simple cutoff Coulomb by default. |
| EAM/MEAM | Curated potential files, units, interpolation derivatives, lattice/vacancy/elastic validation for named metal. |
| Ionic/crystal potentials | Use published calibrated force fields with license and applicability. Validate oxide structure independently. |

---

### Original scientific reference: Observables, crystallography and analysis (original §4)

| Observable | Definition/convention | Validation |
|---|---|---|
| Kinetic energy | K=0.5*sum m_i*norm(v_i)^2 | Manual two-particle fixture |
| Total energy | E=K+U | NVE bounded error/drift scaling |
| Temperature | T=2K/(f k_B) with correct f | Known distribution for canonical ensemble |
| Momentum | sum m_i v_i | Conservation in isolated pairwise system |
| Pressure | P=(2K+W)/(3V), W=sum_(i<j) r_ij dot F_ij | Reference virial, same cutoff |
| RDF g(r) | Shell counts divided by ideal-gas shell expectation; normalize pair convention and finite N | Ideal gas ~1 within uncertainty, reference histogram |
| MSD | Mean squared unwrapped displacement, multiple time origins | Single ballistic particle analytic; known synthetic random walk |
| Diffusion | Long-time 3D slope MSD/(6t) via fit; report chosen diffusive window | Replicated fit and uncertainty; no MC-time conversion |
| Structure factor | S(k)=mean abs(sum_j exp(i k dot r_j))^2/N | Perfect lattice peaks vs synthetic disordered structure |
| Local order | Coordination and optional Steinhardt Q_l | FCC/BCC fixtures with explicit neighbors |
| Stress | Virial tensor sign convention, kinetic and potential contributions | Compare reference tensor |
| Defect formation energy | E_def(N-1) - (N-1)/N*E_bulk(N) for isolated vacancy under matched zero-temperature conventions | Cell-size relaxation convergence |
| Elastic properties | Energy/stress derivative around relaxed cell, small strains | Symmetry and strain convergence |

Generate SC, BCC, FCC and later HCP with explicit primitive/conventional cell basis, species, replication and periodic vectors. Import XYZ (positions only), extended XYZ (cell and metadata), and selected CIF via an audited parser; do not silently ignore disorder or occupancy. Defect operation must preserve persistent IDs and provenance. For strain energy, record volume and strain definition; distinguish elastic tensor from instantaneous virial stress.

**Ruby/sapphire track (later):** import alpha-Al2O3 structure with citations, validate classical model lattice constants and defects, use the quantum engine or a validated periodic DFT tool for electronic properties. Treat substitutional Cr in ruby and relevant impurity/charge states in sapphire as separate materials-science questions, not infer color from a Lennard-Jones lattice.

---

## 2. Technical blueprint and researched architecture

### B01 — Stack decision (research as of 2026-12-30)

Web-only is not necessarily client-side-only. Native Blood workers on Linux are R1 because the pre-alpha project explicitly documents Linux native and freestanding/WASI targets; browser WASM support alone does not establish complete scientific I/O, threads, libraries, memory, numerical parity or interruption handling. Keep numerical core in Blood and HTTP/session/scheduler separate. Use M4 native for development, Linux for deployment; benchmark actual host. See sources [W1–W25] in Part V. Pick stable compatible versions, pin exact releases and hashes in lockfiles after the R0 integration spike; documentation does not establish tested interoperability.

| Layer / decision | Selected candidate | Alternatives and why not R1 | Evidence / required probe |
|---|---|---|---|
| Web frontend/build | React 19 + TypeScript strict + Vite stable, pnpm workspace, Node LTS build only | Astro excellent for content pages but workbench needs app-wide shared interactive state; Next.js adds SSR/server concerns for authenticated compute workspace | [W2,W3]; Vite production bundle, Safari/WebKit |
| Routing + server state | TanStack Router + Query | React Router adequate; choose typed URL/search and cache/invalidation; no duplicated Redux server state | [W4,W5]; reload/mutation/reconnect |
| Draft/forms | React Hook Form + generated contract types; AJV validation shared with API; reducer for geometry undo | Formik or custom; Zod good for TS-only but canonical JSON Schema needed across Blood/TS | [W6,W7]; strict validator parity/field error |
| Atomic UI | React function components, Radix Primitives, CSS custom properties + Tailwind CSS 4-compatible tokens, Storybook | Full UI library accelerates but less custom instrument layout; use Radix for focus/ARIA not automatic compliance | [W8–W10]; keyboard/visual stories |
| Scientific 3D | Three.js + React Three Fiber (R3F), instanced geometry, on-demand render, dedicated Web Worker for actual grid meshing | Mol* provides sophisticated molecular/trajectory/density tools; useful later adapter but custom periodic LJ cell, stable IDs and field protocol favor one adaptable renderer; 3Dmol.js candidate; do not ship duplicate graphics engines unnecessarily | [W11,W12]; atoms, trajectory and quantum grid oracle + WebGL fallback; no GPU compute promise |
| Scientific plots/tables | Apache ECharts (tree-shaken), TanStack Table + Virtual for large data, actual arrays and semantic tables | Plotly excellent scientific plotting but heavier; uPlot fast timeseries but needs more chart tooling; compare if ECharts misses budget | [W13]; chart truth/ARIA/CSV |
| HTTP API | Deno 2 + Hono; REST OpenAPI 3.1 + AJV 2020-12 schema validation | Node/Fastify valid; preserve user's Deno/VPS workflow. Blood HTTP libs pre-alpha and crypto/TLS unaudited; not primary web security layer | [W1,W14,W15]; Deno/Hono server + schema + subprocess integration |
| Real-time status | Server-Sent Events (SSE) over same origin, REST for commands, cursor polling fallback | WebSockets useful for bidirectional collaboration not needed for one-way job state; don't add STDB/Redis solely for live updates | [W16,W17]; reconnect + Last-Event-ID + proxy |
| Metadata/queue | PostgreSQL supported stable major (recommend 18, pin latest compatible patched release), postgres.js driver, plain SQL migrations + transactional lease queue | SQLite fine local single-process, unsuitable for multi-user durable distributed claims; Redis/BullMQ, STDB or Kafka optional later; one PostgreSQL truth initially | [W18,W19]; SKIP LOCKED/lease/fencing and recovery test |
| Large artifacts | S3-compatible private object store (AWS S3 reference production adapter, vendor swappable); local mounted volume adapter for dev | PostgreSQL BLOBs and DB replication expensive for trajectories/grids; no public buckets | [W20]; multipart/range integrity, lease staging, authorize |
| Auth | OIDC Authorization Code + PKCE via openid-client, hosted or self-managed Keycloak-compatible IdP; secure server session PostgreSQL | Don't implement passwords/crypto/OIDC manually; no browser JWT localStorage | [W21,W22]; callback, CSRF, revocation, tenancy |
| Compute | Blood native pinned toolchain → Linux x86_64 worker image (ARM64 dev and later prod if validated); supervisor Deno adapter with constrained rootless OCI runtime | WASM for small offline sandbox optional later; serverless functions usually poor for long-lived batch, subprocess and streaming; no computation in UI | [W1,W23,W24]; same fixture Linux and M4, wall/RSS, worker cancellation and limits |
| Deployment | Caddy HTTPS + static Vite assets + reverse-proxied /api and /auth, Deno API + scheduler on persistent Linux VPS, separate dedicated compute host/VM; PostgreSQL + private object storage | User's existing Vercel static frontend can be adopted only with same-origin secure proxy and SSE/timeout validation; simplest first deployment single origin Caddy. No desktop bundling | [W17,W24]; TLS, deep links, isolation and streaming |
| Testing/observability | Vitest, Storybook interaction/a11y, Testing Library, Playwright Chromium/Firefox/WebKit, axe, deno test, Blood test and PySCF/LAMMPS reference; structured JSON logs + OpenTelemetry-compatible instrumentation later | Do not rely on screenshots or mocked engines for acceptance | [W9,W25]; live deployment end-to-end |

**Dependency decision record ADR-001:** prefer boring browser infrastructure around experimental science. Stack has verified documented building blocks, not a tested integration or claim of performance. Do not force all layers into Blood or assume latest version compatibility. Pin compiler release/commit and checksum, Deno exact patch and deno.lock, pnpm lockfile and Node LTS toolchain for build, exact React/R3F compatibility, Caddy/DB/runtime image digests; issue SBOM and license review. No external CDN assets. R0 spike must demonstrate real Linux worker, schema roundtrip with browser/API, Postgres queue, live SSE through proxy, graphics and OIDC on target browsers before final version freeze. If a probe fails, use alternative row via ADR and rerun tests.

~~~mermaid
flowchart LR
  B[Browser React SPA] -->|HTTPS same origin| C[Caddy edge and static hosting]
  C -->|REST and SSE| A[Deno Hono API]
  A --> I[OIDC provider]
  A --> DB[(PostgreSQL catalog, queue, events)]
  A --> S[(Private object storage)]
  DB --> Q[Deno scheduler and worker supervisor]
  Q --> S
  Q -->|Isolated per-attempt stdin/stdout| W[Native Blood Linux compute]
  W --> L[Job-local staged artifacts]
  L --> Q
  A --> B
~~~

### B02 — Atomic Design, component composition and frontend structure

Atomic Design [W8] is a concurrent five-level UI composition model, not file naming for science domain entities. Keep design tokens separate from atoms. Atoms cannot import higher layers; molecules compose atoms, organisms compose molecules/atoms and domain-free view models, templates arrange organisms, pages bind actual authorized routes/state. Feature modules/selectors/hooks/use cases own orchestration; no API access inside reusable UI atoms/molecules. Shared packages cannot import edition features. Domain-specific organisms live in feature's ui, not universal atoms. All components are function components with typed readonly props and explicit event callbacks. No single global store mirroring backend. Storybook required for variants, interaction, keyboard, error, responsive, a11y and visual regression. Actual page integrates real data and all states; no screenshot-only implementation.

| Level | Component catalog / props | Responsibility + acceptance |
|---|---|---|
| Foundations | Token roles surface/ink/accent/semantic; font/spacing/radius/motion/elevation, layout/grid, element and orbital palettes, CSS variables | Theme overrides via semantic tokens, never hardcode per screen. Contrast and element legend verified. |
| A atoms | Button(variant,size,busy,disabled,onPress), IconButton(label), Text, Heading, Label, Input, NumericInput(rawValue,min,max,step,onChange), Select, Checkbox, Slider, Radio, Badge(status with text), Spinner, Progress(value? or indeterminate), Divider, Tooltip, Link, Skeleton, Code, UnitText, ErrorText | Each interactive atom has accessible name, focus, disabled/busy semantics; numeric input keeps raw editing string, validates at boundary; never hides NaN/Infinity. |
| M molecules | FormField(label,help,error,input), QuantityField(raw,unit,allowedUnits,errors), SearchFilter, ParameterRow, MetricValue(value,unit,precision,status), ValidityBadge, RunStatus, FileDropzone, EmptyState, ErrorNotice, ConfirmAction, Pagination, ChartLegend, ViewportToolbar, SelectionMeasurement, SaveState, ResourceEstimateCard, NetworkStatus | Single task composition; controlled props, events; loading/invalid/readonly/conflict, quantity precision + accessible unit labels, no fetch. |
| O organisms | ShellNav, ProjectList, StructureEditor, GeometryTable, ViewportPanel, ExperimentForm, ModelCapabilityPicker, RunQueue, ExecutionMonitor, DiagnosticsPanel, ScientificChartPanel, ResultsTable, ComparePanel, ReferencePanel, ProvenancePanel, ExportDialog, SettingsPanel, ScientificStudyPanel, DomainInspector | Complex section but receives typed view model + intents only; compose validated science adapters, actual render/selection and fallback; no direct DB/HTTP. |
| T templates | PublicLayout, AuthLayout, WorkbenchShell, ProjectTemplate, EditorTemplate, ExperimentTemplate, RunTemplate, QueueTemplate, CompareTemplate, StudyTemplate, ReferenceTemplate, SettingsTemplate | Slots and responsive layouts; route-independent dummy fixture for stories only; correct content order, resizing and drawer behavior. |
| P pages | Home, Projects, Structure, Experiment, Jobs, Run, Compare, Study, Reference, Settings, Documentation, Auth, NotFound | Route + loader + query + authorization context + feature intent; real server result, skeleton/error/403/partial/disconnected/empty variants. |

**Stable component IDs and specifications:** DS-A01 Buttons/inputs (state × keyboard, form ARIA); DS-A02 Quantity and status primitives (units and indeterminate progress); DS-M01 FormField/QuantityField (invalid/error/help and exact decimal input); DS-M02 MetricValue/Validity/RunStatus (partial and nonconverged distinctions); DS-M03 FileDropzone/ResourceEstimate/NetworkStatus (size, errors, offline/reconnect); DS-O01 StructureEditor/Viewport (stable IDs, keyboard/table, real data); DS-O02 ExperimentForm (capability validation/submit disabled only when invalid); DS-O03 ExecutionMonitor (replayed event sequence, no invented progress); DS-O04 ScientificChart/Results (axes/units, gap, raw value table, export); DS-O05 Compare/Provenance/Export (compatibility and checksums); DS-T01 templates (breakpoints/zoom/theme); DS-P01 pages (actual router reload, roles, complete workflows). Domain component IDs below. Each ID maps to Storybook stories, unit/action/a11y specs, Playwright integration and requirement S19/appropriate D requirement. Prohibit inert controls. Accept visual snapshots only after scientific truth via fixture comparison.

**Materials atomic composition:**
| Component ID | Level/name | Data and intent | Required states/check |
|---|---|---|---|
| DS-DM01 | molecule LatticeParameters | kind, replicas, density, cell, units → onChange | bad density/cutoff/cell and explicit validation |
| DS-DM02 | organism PeriodicCellEditor | canonical draft, selected atom, validation → edit/undo/commit | loading, invalid, conflict, keyboard table |
| DS-DM03 | organism LJRecipeForm | verified potential/ensemble options, seed/dt/steps/skin → preflight | NVE vs MC controls and model cutoff; server rejection |
| DS-DM04 | molecule TrajectoryScrubber | frame count/index/step/time, state → seek/play/pause | exact first/mid/last, streaming and missing frames |
| DS-DM05 | organism TrajectoryViewport | actual frame arrays, cell/images/selection → measure/change view | PBC/wrap/unwrap oracle, 2D/table fallback |
| DS-DM06 | organism ThermoResultsPanel | energy/pressure/RDF/MSD and MC acceptance/uncertainty → plot/table/export | no MC physical time/diffusion, insufficient sample flag |
| DS-DM07 | organism SweepMatrix / VacancyCompare | configs/replicate states/converged pairs → submit/compare | quota, failure count, exact formation formula |
| DS-DM08 | pages MaterialsEditor/Designer/Trajectory/Study | edition route, query model, intents | all reference actual runs, reload/stale/auth |


Frontend physical structure:
~~~text
packages/design-tokens/{tokens.json,theme.css,scientific-colors.ts}
packages/ui/{atoms,molecules,organisms,templates,stories}
packages/ui-science/{geometry,viewer,plot,table,units,measurement,fields}
packages/contracts/{schemas,fixtures,generated}
packages/web-client/{api,auth,queries,event-stream}
apps/web/src/
  app/{router,providers,shell,errors}
  routes/{public,auth,workspace,materials,quantum}
  features/{projects,structure,recipes,jobs,results,comparison,studies,reference,export,settings}
    model/{types,schemas,selectors,reducer,tests}
    application/{use-cases,use-intents}
    ui/{organisms,templates,stories}
    api/{query-keys,queries,mutations}
  editions/{materials,quantum}/{features,capabilities}
~~~
ESLint boundary checks (shared → no features; atoms → tokens/util only; feature model → pure/contracts, no React/network; application hooks call injected clients; route pages own layout+data). Avoid barrel circular imports. Loader prefetch Query cache; URL stores validated filters/selected frame; server state in Query only; draft edits bounded immutable reducer, no duplicate store. Refetch on mutation and reconnection; SSE event reconciles server state with seq. Abort on stale route requests; disable duplicate submission by idempotency key, not only button. Avoid unnecessary React renders; WebGL separate lifecycle and background meshing. Explicit offline/stale UI, no launch if server unreachable; keep unsaved drafts in memory or optional opt-in local draft cache with data privacy and conflict checks, never authoritative or credentials.

### B03 — Functional architecture and pure functional core

Use functional programming **and functional decomposition**. Domain logic and scientific functions are deterministic where intended; side effects isolated, not scattered through components. TypeScript uses immutable/read-only DTOs, discriminated unions Result/Option, explicit branded identifiers/units, no non-null assertion to bypass validity. React function components and hooks; pure render, reducer/selector, no mutation/global singleton with user data; side effects at controlled adapters/event handlers, never render. Blood uses pure computational kernels and explicit needs/effect services, ownership/move for large buffers; private mutable scratch permitted only inside kernel with observationally pure output, not copy every scientific array. Randomness passed seed/stream/state, clocks injected, IO and process/network at adapters.

| Functional unit | Pure input/output contract | Shell/effects and failure |
|---|---|---|
| parse/normalizeStructure | Raw bytes + explicit units/options → Result<CanonicalStructure,DomainError> | bounded uploaded stream, original stored, invalid no revision |
| validateRecipe | canonical structure + capability + config → Result<ValidatedRecipe,Issues> | authorization/metadata fetched separately; no silent substitutions |
| estimateResources | validated recipe + algorithm/size/budget policy → estimate + warnings | fetch capacity/quota in use case, revalidate at submit |
| reduceDraft | immutable state + edit intent → next state | undo stack bounded, autosave explicit effect with revision check |
| planStudy | valid recipe + sweep points + seed stream → plan with unique digests | queue commits atomically, quota reservation, failed case states |
| executeStep/SCF iteration | state + config + RNG/backend → next state/observables/error | Blood owner buffers; logging/checkpoint/cancel services at boundary |
| reconcileEvent | snapshot + event envelope → next snapshot or gap/duplicate outcome | reconnect GET snapshot/replay; no client-side fabricated job state |
| analyze/compare | finalized compatible data + definition → values/units/validity | retrieve artifact with auth/hash; worker computes science, no UI solver |
| createManifest | config/version/result descriptors → canonical manifest | hash via trusted library, persist/verify/upload |
| viewProjection | typed scientific DTO + UI preferences → components/labels | figure export uses raw data; no rounding in solver |

Pseudocode (contract-level, not compiled):
~~~text
validate_recipe(input, capability, limits) -> Result<ValidatedRecipe, Issues>
plan_experiment(validated, seeds) -> Result<ImmutableJobPlan, Issues>
reduce_run(snapshot, event) -> Result<RunProjection, ResyncRequired>
execute_job(plan, ports) -> Outcome
  ports: AuthorizedArtifactStore, Clock, Cancellation, Metrics,
         WorkerRunner, TransactionalQueue
~~~
Architecture: functional core (domain/units/science/reducers) inside imperative shell (Hono handlers, DB/object store, WorkerSupervisor, clock, session, UI fetch). Ports declared as function interfaces, DI at composition root; no service locator or hidden effects. Error union includes validation, authorization, conflict, quota, interrupted, nonconverged, integrity, unsupported, unavailable; map HTTP codes centrally. UTC wall clock for logs, monotonic server time for elapsed and DB server clock for leases; don't call time/random inside pure domain. Tests: repeat same pure input produces identical canonical output, deep-freeze fixtures, property-based invariants, effects injected stubs, exact reference parity. Validate precision at serialization; JSON numeric controls not authority for science kernel precision. Parallel optimized kernels validated vs deterministic reference.

### B04 — HTTPS REST API, versioned contracts and SSE

Same origin /api/v1 and /auth only; typed OpenAPI 3.1 plus canonical JSON Schema 2020-12 and generated TS models; strict mode AJV, no silently coercing science units/defaults. Blood parser/validator independently verifies canonical config + hash. Schema additionalProperties false for strict domain envelopes, size/ranges/depth/finite checks, discriminated units/method/state, explicit backward compatibility. Headers content-type, correlation ID, auth session, mutation CSRF, idempotency key, If-Match revision where editing; authorization server on every entity and artifact. Return structured RFC 9457-style problem details (type, title, status, code, safe detail/field path, traceId, recoverable), never stack traces/private path. 400 invalid, 401 auth, 403/404 authorized-resource semantics, 409 conflict, 413 too large, 422 scientific validation, 429 quota/rate, 503 temporarily unavailable. GET paginated cursor bounded; explicit cancellation action 202 and retry returns a new attempt. No user-supplied executable, path, external URL or arbitrary queries.

| Method / endpoint | Input → output | Important checks |
|---|---|---|
| GET /auth/login; GET /auth/callback; POST /auth/logout | OIDC flow → session | PKCE/state/nonce/issuer; revocation and CSRF |
| GET /api/v1/me; GET /workspaces/:wid/capabilities | actor → scope/features/versions/quotas | membership and edition isolation |
| GET,POST /workspaces/:wid/projects; GET,PATCH /projects/:pid | scoped projects; create/update with revision | role, tenant, archive/restore intent |
| POST /projects/:pid/imports | bounded multipart upload/preview | file magic/size/units/parser; authorized staged object |
| POST /projects/:pid/structures; GET /structures/:rid | candidate → immutable revision | geometry, digest, no stale overwrite |
| POST /projects/:pid/recipes/validate | candidate → issues + estimate | capability and hard limits; no allocation |
| POST /projects/:pid/recipes | validated input → immutable revision | hash, auth, revalidate |
| POST /projects/:pid/jobs | recipe ID, idempotency key → 202 job/attempt | reserve quota transaction; duplicate same body same result, different conflict |
| GET /jobs; GET /attempts/:aid | scoped page/snapshot, seq, progress and validity | tenant at DB query |
| POST /attempts/:aid/cancel; POST /attempts/:aid/retry; POST /attempts/:aid/resume | authorized intent → accepted/new attempt | immutable terminal; compatible checkpoint only |
| GET /attempts/:aid/events?after=seq | SSE phase/metrics/outcome | authorized, reconnect/replay + gap fallback |
| GET /attempts/:aid/artifacts; GET /artifacts/:id/data | manifest + bounded frame/series/range/grid chunks | validate content type/dtype/range and tenant, no arbitrary key |
| POST /comparisons; POST /studies | validated run IDs or study plan → compatible comparison or queued plan | quota, model/unit parity, per-case state |
| POST /exports; GET /exports/:id; GET /exports/:id/download | selected authorized artifacts → asynchronous ZIP/manifest/download | bounded sizes, private download, expiry and reauthorization |
| GET,PATCH /preferences; POST /diagnostics/export | preferences and redacted support export | scoped actor, revisions and safe data |
| GET /health/live; GET /health/ready | service operational status | non-sensitive payload; readiness checks DB/schema/capability |

SSE only status/metrics, not binary data. Cookie authenticated same origin EventSource; event id = attempt sequence, named event types phase/metrics/warning/terminal and heartbeat comment ~15s; no credentials in URL. Store durable phase/terminal and bounded coalesced telemetry <=5Hz per attempt. Resume with Last-Event-ID or explicit cursor, detect gaps/expired retention, fetch authoritative GET snapshot + replay (race-free cursor), reject reordered/mismatched attempt, dedupe. Reauthorize on reconnect and periodic policy checks; revoke session/membership ends stream. Backoff with jitter & bounded active connections, poll snapshot when streams unsupported. Reverse proxy stream no cache/buffer, tested connection lifetime; closing browser does not cancel server job. Large trajectory/grid binary range/chunk endpoints authorized separately. Browser never receives DB/S3 credentials. Idempotent mutations reconcile 409/unknown outcomes by GET existing key result, not blindly resubmit.

### B05 — Worker contract and integration

Deno scheduler claims job, fetches validated canonical config + expected digest, invokes pinned native Blood in dedicated isolated job sandbox with fixed argv, stdout protocol and stderr bounded diagnostic stream. Worker has zero network and no credentials, DB access or other tenant files. Local permitted workdir input read-only + unique staging output, read-only image root, nonroot/cap-drop/no-new-privileges/seccomp, cgroup CPU/memory/pids wall/disk caps; rootless OCI on dedicated Linux compute host verify limits actually enforceable. API never has container daemon socket; supervisor only privileged into rootless isolated service. For public multi-user untrusted workloads assess stronger VM isolation before opening access; R1 invite-only, never allow arbitrary code/plugins. Deno permissions are defense-in-depth, not child sandbox [W23]; resource limit tests mandatory. No shell interpolation, no user command, compiler/runtime version pinned.

Worker protocol v1 NDJSON max 256 KiB/line, explicit request_id/job_id/attempt_id and seq, handshake capabilities/schema/model/backend, schema strict, asynchronously drain both pipes, coalesce metrics but preserve state/outcome, safe relative artifact names, final manifest digest; no success by exit code alone. Worker sends progress only genuine known total; cancellation message/ack safe transition or bounded block, grace then termination, record interrupted/cancelled not success. Protocol unexpected/out-of-order/malformed/timeout fails with bounded logs; host checks artifact length/hash/schema before commit. Checkpoint validates exact config/model/engine version/state, input digest and compatibility. No resume if not implemented. Worker adapter can be pure subprocess locally on M4 development only; hosted deployment uses isolated Linux runtime; scientific code remains identical reference, parity tests actual targets.

~~~json
{"protocol":"1.0","type":"request","request_id":"r1","action":"capabilities"}
{"protocol":"1.0","type":"capabilities","request_id":"r1","engine_version":"0.1.0","features":["validated_fixture"],"schema_versions":["1.0"]}
{"protocol":"1.0","type":"request","request_id":"r2","action":"run","job_id":"job-1","attempt_id":"a1","config_ref":"input.json","config_sha256":"<actual digest>","memory_budget_mib":4096}
{"protocol":"1.0","type":"event","job_id":"job-1","attempt_id":"a1","seq":1,"kind":"phase","phase":"validate","progress":null}
{"protocol":"1.0","type":"terminal","job_id":"job-1","attempt_id":"a1","seq":2,"outcome":"succeeded","manifest_ref":"manifest.json","manifest_sha256":"<actual digest>"}
~~~
Illustrative envelopes only; actual schema/fixtures required. Worker emits internal job messages; public SSE envelopes sanitized, no raw process paths or logs that expose other workloads.

### B06 — PostgreSQL catalog, immutable revisions and transactional scheduling

Postgres is sole authoritative metadata, queue and event source. Use SQL migrations + postgres.js parameterized queries. Tenant scope explicit workspace_id on all project/run/artifact relations; composite foreign keys ensure no cross-workspace relation; RLS defense in depth with request-local identity/transaction and separate constrained service roles; check actual policies and avoid pool session leakage. API authorization always applied, worker service only claim/commit scoped attempt, no unrestricted user access. Owner/editor/viewer memberships, no public data sharing by default.

| Table | Core fields / constraints |
|---|---|
| users/sessions/memberships | (issuer,subject) unique; opaque session digest/expiry/revocation; workspace_id + user_id unique, role |
| projects | id, workspace_id, edition, name, row_version, created, archive |
| structure_revisions | id, project/workspace, parent, original/canonical object key + sha256, units, immutable |
| recipe_revisions | id, structure, config hash, model/capability version, immutable |
| jobs | id, workspace/project/recipe, queue state, priority, idempotency token unique per workspace + request digest |
| attempts | id, job/workspace, attempt_no unique, lease_owner, lease_until, fencing_token, state, seq, timestamps, worker/version, error, resume_origin |
| events | (attempt_id,seq) PK, workspace, kind/phase/timestamp, bounded safe body |
| artifacts | id, attempt/workspace, kind, private key/digest/size, units/dtype/schema, finalized/validity |
| references/verifications | reference artifact/version and gate, measured error/tolerance/pass/fail/not-run |
| studies/comparisons | id, workspace/project, immutable plan/run refs, recipe/model compatibility, expected points |
| quotas/reservations | workspace, active job count, reserved CPU/storage, expiry/idempotency |
| exports/audit | id, workspace, status/key/hash/expiry, bounded actor/event/correlation without science content |
| preferences/migrations | scoped typed value/revision; schema history, migration/backups |

Index queue eligible status+priority+created and projects/workspace; cursor pagination; retain immutable attempts and input revisions. Create job + reservation + attempt/event in one transaction with idempotency request digest (same key+same body returns same attempt, different body 409). Claim using short transaction SELECT FOR UPDATE SKIP LOCKED eligible row, atomic token/lease deadline (DB time), commit before compute. Heartbeat fenced on attempt ID + owner/token; expired attempt becomes interrupted, not silently reused scientific result. Retries new attempts; bounded policy, quotas reclaimed transactionally. Worker terminal condition updated only if lease/token current; stale worker result never publish. Cancel queued transactional; running cancellation flag checked by supervisor and worker; race terminal transaction compare-and-set. At-least-once scheduling not exactly-once promise; idempotent submission/manifest commit plus fencing prevents duplicate visible success. Durable event seq assigned transactionally, SSE polls/outbox, optional NOTIFY only wake-up (not source). Quota active jobs, CPU seconds, storage reserved before claim. Document retention, backup and restore.

~~~mermaid
stateDiagram-v2
  [*] --> Draft
  Draft --> Validated
  Draft --> Invalid
  Validated --> Queued
  Queued --> Starting
  Queued --> Cancelled
  Starting --> Running
  Starting --> Failed
  Running --> Cancelling
  Cancelling --> Cancelled
  Running --> Finalizing
  Running --> Nonconverged
  Running --> Failed
  Running --> Interrupted
  Finalizing --> Succeeded
  Finalizing --> Failed
  Finalizing --> Interrupted
~~~
Reconcile lease expiry, missing staging, restart/server deploy and orphaned outputs; never trust PID or browser connection. Kill stale job via supervisor sandbox identity. Immutable state after terminal; retry new attempt. State model tests include competing workers, timeout/cancel/commit race, duplicate requests, DB failover and browser close. No false success.

### B07 — Object storage, data integrity, import, quotas and exports

Private S3-compatible store for immutable input and results; local mounted volume adapter only dev. Object prefix workspace/project/attempt/random opaque key decided server, never user path. Separate staging prefix fenced token; object store and DB do not share transaction: upload staged blobs with length/sha256, verify/checksum, promote/copy immutable content-addressed artifacts, transaction link manifest only after all expected exist and lease valid. Orphan collector via journal/TTL, never delete finalized referenced blob; object missing/hash mismatch -> integrity error and quarantine. Object versioning, encrypted transport, provider-side encryption config and backup retention documented; verify restore referential integrity across DB and object snapshots. Don't rely on ETag as SHA-256; explicit digest. Large array manifest magic/schema/endian/dtype/rank/dimensions/stride/units/hash and bounded frame/chunk index. Use signed short-lived GET for authorized one object (bearer URL, avoid logs/forwarding, reauth expiry); sensitive or range endpoints same-origin authorized streaming; no public bucket, no tenant-supplied object key. R1 upload server-streamed to bounded staging; multipart direct upload later only with scoped limits and verification.

Input upload preview and normalize after user confirms units; check content/magic, length, counts, parser failures, zip path traversal, symlink escape, expansion, duplicate/case collisions, malformed UTF-8, integer overflow. Reject before allocation; staging TTL and rate limit. Start caps input <=64 MiB and domain atom/AO smaller limits; exports <=2 GiB or configured stricter quota; archive expanded <=2 GiB and 10k entries; frame <=256 KiB IPC; chunk response <=8 MiB and paging. Conservative resource estimate based on all live buffers, initial worker cap 4 GiB and 1–4 threads/attempt, one active job/workspace by default, global slots by server capacity. Explicit CPU/wall and storage byte budgets, quota plan and fair queue; reserve capacity before admission, hard cgroup enforcement and reclaim. VPS actual RAM/CPU sizes based on measured workloads; 24GB M4 reference only, not production server guarantee. Compute worker no permanent data credentials.

Export background job creates private ZIP and checksum: canonical config/original-input or licensed data hash, model/version/units, artifact status, numeric arrays, MATLAB/CSV or documented formats as implemented, chart SVG/PNG, Markdown report, citations, metadata, replay instructions. Expiring authorized download; user chooses browser downloads. No native file dialog/OS path, absolute home paths/secrets. Retention configurable by workspace; explicit archive/delete confirmation and restoration window; separate operator backup drills. Privacy statement includes server storage, retention and deletion; never claim data stays only on device for hosted mode.

### B08 — Scientific numerical service, visualization and provenance

Blood pure models/units/geometry, reference kernels, algorithms, optimized alternatives, result/observable writer, contract adapter. Mathematical truth in Blood, not TS/Rust/JS. Original scientific specification below. Validate domain/units before allocation and execution; capabilities exact per build/model/backend; reference testing dev and release pipeline plain independent established engines, not user runtime. Compare Linux and M4 deterministic reference by same-method tolerance, not bitwise cross-platform promise; backend/dtype/threads/seed in manifest. Numeric failures/nonconvergence preserve partial diagnostic only, never masquerade as accepted.

WebGL2 renderer via R3F, instanced spheres and stable picking/scene IDs; chart ECharts + accessible data table. Actual artifacts from range/frame/grid API via typed arrays; stream bounded slices, cancel outdated request. Workers for decoding/meshing, bounded GPU buffer and page memory; render on demand, stop hidden panes, dispose GPU resources; handle context loss/restore and 2D/table fallback. Deterministic display decimation explicitly count rendered/total, raw export source unchanged. Plots and tables exact same data, unit labels, model/definition, curve gaps for missing values, appropriate scale, uncertainty where defined. Scientific values computed by engine, UI only validated unit formatting and projection/measurement using scientific geometry contracts. Never render example stock image as computed result.

Manifests: app/API/engine/compiler/host OS&CPU/backend/thread count/precision, immutable input/config/model/basis/potential hashes, units/conventions, seeds/thresholds/reference dataset version, artifacts (dtype, count, length, digest), exact status, numerical validity and limitations. Reference catalog licensed and versioned. Server-generated report uses actual computed data/title/axes/caption/method/uncertainty/limits, no invented conclusions. Export raw arrays/replay. SHA-256 from established trusted host library; not unaudited Blood crypto. Distinguish mathematical correctness, model applicability and statistical confidence. Domain-specific technical details follow.

### B09 — Browser networking and state quality

Use typed API client, TanStack Query caching keys scoped by workspace+edition+revision; clear cache on logout/workspace role change; no private service-worker cache or shared edge cache. API private responses no-store as appropriate and SSE no-store; ETag for immutable authorized artifacts (revalidation still authorized), CDN hashed static assets public immutable, HTML app shell no-cache. Retry transient GET with bounded backoff; abort fetch on navigation, no unsanctioned mutation retry. Optimistic draft edit only; server authoritative saved revision/version, show conflict and safe compare/reload. On connection outage show last confirmed time and stale/no-submit, no promise offline compute. Reconnect refetch snapshot/jobs then reconcile sequence; preserve unsent edits in currently open tab and warn before loss. Browser close jobs continue hosted; no page unload as cancellation. Multi-tab changes on focus/revalidation; revision conflicts handled, no duplicate jobs. Optional local WASM and offline storage separate future ticket with explicit privacy/quota design.

### B10 — Security, identity, privacy and service resilience

OIDC Authorization Code + PKCE server callback, issuer/audience/state/nonce checks by maintained library; Keycloak-compatible identity provider, invite-only initial release and private workspace; provider credentials not in browser. Opaque session cookie __Host- prefix, Secure,HttpOnly,SameSite=Lax appropriate OIDC, path /, no Domain; store only digest/expiry in DB, rotate on login/privilege, revoke on logout/expiry and streams, absolute/idle lifetimes configured. POST/PUT/PATCH/DELETE CSRF token + Origin/Referer validation where supported; no GET mutation, no token in URL/localStorage; safe redirect allowlist. Same-origin /api no blanket CORS, strict CSP (local assets; test WebGL and Workers), no eval or arbitrary external scripts, sanitize user text/Markdown (no raw HTML), clickjacking protection/frame-ancestors, HTTPS/HSTS configured. AuthN separate from authZ per entity/workspace/artifact/SSE/cache, row-level policies defense in depth. Test IDOR across role/tenant, CSRF/login callback replay, revoked own session, XSS/import malicious names, zip bombs, proxy limits and unexpected worker message. Secrets stored server-side and rotated, least privilege DB/service/object credentials. No API Docker socket or untrusted native code; use rootless dedicated compute worker with kernel limits, no credentials network; verify rather than assume isolation. Block anonymous compute and unbounded queue to control cost/abuse. Rate-limit login, requests, uploads, SSE and job submissions per actor/IP with proxy trusted headers. Logs redacted: no raw molecule, token, signed URL, user path; bounded structured error/correlation. Opt-in diagnostics with preview. Hosted result data visible only to authorized users, documented transport/storage/retention, not “local privacy” claim. User download/delete policy; review security/accessibility, dependency SBOM/LICENSE scan and disclosure. Critical/high unresolved security, science or data loss blocks release.

### B11 — Web deployment, operations and release engineering

R1 topology: one HTTPS origin, Caddy serving static built Vite chunks and reverse proxy /api/v1 and /auth to persistent Deno Hono API; private DB + object store, separate Deno scheduler and isolated compute host/VM via trusted queue/storage permissions. Local developer web app via localhost binding, local Postgres/volume and M4 native worker; never expose dev server publicly. Hosted staging behind auth; prod invite-only access; no app install. Choose persistent VPS/managed DB/object store rather than ephemeral serverless native solver. Use TLS via edge and private encrypted DB/object storage transport, health/readiness/metrics, firewall only edge public; never expose Postgres/worker internals, credentials outside git, least privilege. Operator sets DNS/domain/TLS, OIDC, object bucket/DB backups, compute capacity and limits. These prerequisites external to blueprint.

Build/ship immutable static web assets + API/scheduler OCI images + versioned Blood worker image pinned by digest, migration bundle and SBOM; build native Linux, cross-check ARM64 manager dev and x86 prod; release science compute exact build validated. Pin version, deploy staging migrations and health. Expand-contract DB migrations compatible old/new API and workers, backup/verify restore before destructive change, drain old workers or allow pinned existing attempt exit; never swap engine binary mid-job; release capability/version negotiation; stop new unsupported jobs during rollback. Deploy blue/green/router switch or rolling reverse proxy with readiness. Existing attempts preserve original worker digest. Roll back app/API only if schema compatibility assured; otherwise explicit recovery with backup, no silent data overwrite. Versioned releases linked by git+image digest, artifact hashes, public release notes/known scientific limits, status page; reproducible deployment runbook. Browser refresh update notification for incompatible client; no desktop updater or app signing workflow.

CI/CD:
~~~text
PR -> specs/trace/schema + lint/typecheck -> design atom stories, a11y
 -> Blood test/check/lint/release + Deno unit/contract -> independent science fixture
 -> API tenancy/queue/object-store integration -> Playwright browser tests
nightly -> actual Linux Blood image, cross-platform fixture parity, fault injection
 -> performance/resource limits, screenshot/field truth, auth/reconnect, backup/restore
RC -> clean production-like stack with TLS and IdP
 -> schema migrations, signed/pinned build attestations and SBOM, staging deploy
 -> full real-browser flows, load, roles, security, failover, scientific gate
 -> smoke/canary, exact deployed release approved, publish docs, monitor/rollback
~~~
Single origin prevents complicated browser auth/CORS; if using Vercel frontend separately, prove proxy/rewrite/SSE/request lifetime and cookie behavior; avoid waiting for long calculation per HTTP request. Long compute asynchronous API 202. Record actual image and release build; no claim availability SLA before measuring. Logs/metrics: queue delay, active jobs, wall/RSS/CPU, fenced failures, DB pool, object storage bytes, SSE connections/replay lag, API p95/5xx, scientific verification failures; alert on stale leases, storage pressure, repeated failures and unauthorized requests, not raw science. R1 proposed backup daily RPO24h, RTO4h tested. Support docs: workflows, methods/formulas, limits, validation/source, privacy, data retention, export/replay, errors, admin setup and recovery. Incident response prioritizes data corruption/incorrect science/security; suspend affected capability (clear UI), preserve evidence, withdraw results, corrective release after reference validation.

### B12 — Functional decomposition of domain, data and components

### DM1 — Materials domain/structure adapter
MaterialProject, AtomisticStructure (atom IDs/species, periodic cell, coordinates and units), PotentialDefinition, SimulationRecipe, DefectStudy and EnsembleStudy. Immutable validated config enters Blood. Lattice builder constructs explicit conventional basis with replicas and density→volume, stable IDs and provenance. Plain XYZ has no cell; require explicit supported cell, not guess. Extended XYZ accepts only validated fields (warn on unsupported), preview and bound atom count. Defect operation new input revision with removed atom ID/parent digest. Relaxation and vacancy comparison share explicit reference model/volume.

### DM2 — Materials compute adapter
Worker actions validate, estimate, run, verify, inspect-checkpoint, analyze. Phases Initialize → ForceEvaluation → Integrate/Sample → Observe → Commit. NVE steps/physical time, MC moves/acceptance and no physical time. Cancel after complete transition or bounded long kernel. Input exactly previewed canonical config. Preserve force convention, cutoff/skin, dt/seed/RNG state, units and force-provider identity. Both direct and Verlet share ForceResult (forces/energy/virial same coordinates); rebuild thresholds and parity as in scientific spec. Checkpoint full state at safe boundary. Zero-temperature relaxation logs energy/force norm/max steps/termination; nonconverged result not eligible for vacancy formula. For generic LJ only, no quantitative real-material claim.

### DM3 — Molecular graphics and trajectory
Instanced sphere rendering with stable picking IDs, species legend and periodic cell outline, optional vector direction markers only for real fields. No covalent bonds by default. Axis triad and unit scale, selected atom ID/position/measurement, Euclidean vs minimum-image toggle. Indexed offsets and frame chunk retrieval; verify count/schema/digest, no whole trajectory over JSON. Wrap coordinates from real cell and unwrapped display only if saved image data. Deterministic sampling for large systems, legend shown/total, frame/step/time actual. Timeline first/last exact, hidden tab paused; no invented intermediate scientific data. Canvas fallback projection, table, measurements and raw frame export. Save camera/selection, never mutate run.

### DM4 — Materials analytics and study orchestration
Energy, T, virial pressure, momentum, RDF, MSD from Blood, including estimator, model, ensemble, units, sample range/count, uncertainty. Web UI displays raw values and documents normalization; MC acceptance is not transport. Diffusion only if validated MD and preregistered fit window with adequate independent statistics; unsupported or insufficient sampling explicitly unavailable. Aggregate independent seed replicas with documented block/CI method. Sweep explicit config list preview, per-case cutoff/cell/estimate, seed stream, unique attempt IDs and failure count, retry only failed entries. Compare same/compatible definitions and units; annotate intentional model changes. Vacancy formula only matched pristine/defective relaxed states and model. Report generic reduced model, no argon or ruby scientific claims without validated model.

### DM5 — Fixtures and validation
Bundle licensed analytical two-particle example, 256-atom starter and independent reference snapshot/metadata with citations. Reference tests compare same potential shift/cutoff and force/virial convention; NIST/LAMMPS dev harness external to web user runtime. Reference panel states pass/fail/not-run, tolerance, input hash and reference version. Crystal study requires independent relaxation/energy comparison. A simulation's physical model scope and numerical verification separate. No result available if reference fixture fails.

### B13 — Optional browser WASM research lane (not R1)

Blood targets wasm32-unknown-unknown and wasm32-wasip1 with linking prerequisites [W1]. Freestanding code examples are not full interactive simulation proof. If a future local-first browser mode is desired, compile a minimal pure numerical slice to freestanding WASM and run inside dedicated Web Worker, explicit ABI typed buffers/version/allocator/dispose, chunk steps/cancel via messages, feature-test WebAssembly/SIMD and measured memory; no WASI filesystem/network assumption in browser. Compare forces/energies/SCF to native baseline and independent reference incl. Safari/Chromium/Firefox. Browser storage IndexedDB/OPFS only by explicit user consent, quota/error handling; no server sync assumption. Avoid SharedArrayBuffer/threading until cross-origin isolation/security validated, and no WebGPU assumption. Do not make fallback to JS physics. Do not enable WASM UI until scientific gates, performance, cancellation, memory and data integrity pass. Native Linux remains authoritative R1 path.

### B14 — Atomic component-driven quality and functional test tooling

Storybook stories for DS IDs with minimal/normal/max content, invalid/error/loading/disabled/readonly/partial/stale/offline, light/dark, narrow 360px and wide 1440px. Play interaction tests keyboard/blur/focus; component-level axe checks plus manual VoiceOver/keyboard (automated check not certification). Design token snapshot, test contrast; screenshot diff with declared tolerance, review scientific labels/units/data separately. Vitest pure selectors/reducer tests no global clock/network; property tests for immutability, result/error transitions and duplicate/out-of-order events; boundary lint imports and generated schema drift. API contract tests real PostgreSQL/object store + staged worker; mock only renderer isolated component tests. Playwright real Chromium/Firefox/WebKit with actual backend and compute image, browser refresh/deep link/Back/logout/disconnect/slow network, role isolation and downloads, phone/tablet/desktop responsive, WebGL failure. Actual Safari manual screen reader and graphics check on M4. Performance profiling with explicit network/server budgets. Tests prove valid output and failure, not just visible widgets. DS stories, fixture IDs and acceptance artifacts versioned.

### B15 — Requirements traceability and complete functional architecture governance

Requirements S/D → F capability → B technical module/atomic DS IDs → story → API/schema/route → unit/property/contract/integration/E2E → evidence tied to deployed commit, worker image and scientific reference. Require one source of truth for capability manifest; CI rejects orphan requirement, missing component test, stale schemas, unsupported GUI control and missing evidence. Feature update requires ADR and tests before production. Acceptance results JSON status pass/fail/not-run/not-applicable, actual observed vs target, trace_id, browser/server/engine versions, artifact digest. Data release not valid merely because HTTP 200 or screenshot. Product scope future additions validated before enable.

### Retained scientific technical contracts and computational design

> Historical scientific-engine sections: installation, CLI, native Mac and memory figures are developer/reference guidance, not end-user installation. The hosted Linux worker and web architecture above are normative for R1. Original package/tree names are logical engine internals, not the application repo.

### Original scientific reference: Implementation environment and architecture decisions (original §2)

Blood is pre-alpha. The upstream release listing showed v0.0.26 on 2026-12-30 [1]. Pin the exact compiler and repository revision; confirm support for CPU math, arrays, FFI and test semantics using the installed release documentation. Do not infer APIs from Rust or from the upstream development branch. The compiler's ownership checks are still incomplete; all foreign interfaces need runtime validation.

#### 2.1 Local setup (verify on actual Mac)

```sh
xcode-select --install
# Review the official installer before executing it.
curl -fsSL https://blood-lang.org/install.sh -o /tmp/blood-install.sh
less /tmp/blood-install.sh
sh /tmp/blood-install.sh
export PATH="$HOME/.blood/bin:$PATH"
blood --version
blood guide language
blood guide ownership
blood guide effects
blood guide testing
blood guide concurrency
blood guide ffi
blood new bmat
cd bmat
blood check
blood test
blood lint
blood build --release
```

Record the installer/compiler hash, OS/architecture and version. Follow current release instructions for project pinning, dependencies, and exact build flags. No GPU dependency; test native ARM64 first. CPU vectorization and Apple Accelerate via a C ABI bridge are optional measured optimizations, not prerequisites. Do not assume Metal support.

#### 2.2 Proposed workspace (logical layout, adapt to actual Blood manifests)

```text
molecular-science/
  workspace.blood                     # confirm syntax using pinned compiler
  core/
    units/ vector/ matrix/ random/ numerics/ stats/
    contracts/ errors/ provenance/ io/ testkit/
  materials/
    domain/                           # atoms, species, cells, configurations
    geometry/                         # periodic boundaries, crystal generation
    potentials/                       # LJ, harmonic, later validated models
    neighbors/                        # direct, cells, Verlet list
    integrators/                      # velocity-Verlet, later thermostats
    monte_carlo/                      # canonical sampling
    observables/                      # energy, RDF, MSD, pressure, structure
    crystals/                         # lattice, defects, strain
    optimize/                         # minimization
    jobs/                             # configuration, orchestration, checkpoint
  quantum/                            # companion engine; no dependency from MD core
  apps/bmat/                          # CLI
  reference/lammps/                   # scripts and golden outputs
  fixtures/                           # immutable + provenance manifests
  research/experiments/
  tests/                              # package-local tests plus integration suites
  tools/                              # Python-only analysis and reference harness
  docs/adr/
  runs/                               # generated, immutable result directories
```

**Dependency rule:** core <- domain/geometry <- potentials/neighbors <- integrators/samplers <- jobs/CLI. Observables may consume immutable snapshots; they may not mutate simulation state. Reference harness is external and must not enter production kernels.

#### 2.3 Shared numerical core contract (both engines)

| Package | Contract |
|---|---|
| units | Explicit quantity types/unit conversion at boundaries; no silent conversions; dimensionless reduced units tagged separately. |
| vector/matrix | f64 scalar baseline; contiguous row-major matrices with explicit strides; checked shapes and overflow-safe sizes; views distinct from owned data. |
| numerics | Norms, compensated/pairwise sums, finite checks, convergence criteria, diagnostics; deterministic serial implementations. |
| random | Named PRNG algorithm/version, explicit seed and stream, state serializable; seeded independent replicas; no implicit clock seed in reproducible mode. |
| stats | mean/variance, autocorrelation, block/bootstrap confidence intervals; distinguish independent samples from correlated frames. |
| contracts | input/result schema versions, metadata, backend identity, errors and invariants; explicit limits. |
| provenance/io | pure encoders, file-system service adapters, atomic checkpoints and input/output digests. |
| testkit | analytical fixtures, absolute/relative tolerance rules, differential checks, injected failures, deterministic replay. |

Use a stable C ABI only through a boundary adapter with explicit ownership/lifetime, sizes, alignment, errors, and ABI tests. Never let foreign pointers leak to scientific code. Maintain a pure Blood baseline. For shared symbols and signature design, use the actual pinned Blood guide. All pseudocode below is language-neutral, not tested Blood syntax.

#### 2.4 Execution model

```mermaid
flowchart TD
  A[Run config + input structure] --> B[Validate dimensions and model]
  B --> C[Initialize state + PRNG]
  C --> D[Compute forces]
  D --> E[Integrator or MC transition]
  E --> F[Invariant and finite checks]
  F --> G[Observables and sampling]
  G --> H{More steps?}
  H -->|Yes| D
  H -->|No| I[Finalize results and provenance]
  G --> J[Checkpoint and trajectory writer]
```

Run compute modules as pure calculations over domain state wherever possible. Inject filesystem, clock, logging and cancellation at orchestration boundaries; RNG is an explicit stream. Parallel tasks must have scoped lifetimes and disjoint owned workspaces. Default reproducible execution uses fixed partitioning and reduction order; optimized modes may change roundoff and must report it.

#### 2.5 Ownership and domain invariants

- SimulationState owns position, velocity, force and image-index arrays (structure-of-arrays preferred).
- Positions are wrapped for forces and unwrapped (or image-count tracked) for transport; atom identities remain stable.
- Topology and potential parameters are immutable after initialization; invalidation is explicit.
- NeighborList owns pair indices and reference positions; build metadata matches geometry, cutoff and skin.
- A ForceResult carries forces, potential energy and virial from the same evaluated coordinates.
- Checkpoint only at a completed transition; writer receives stable data or copies, never a moving mutable view.
- Domain errors: InvalidShape, InvalidUnits, InvalidCell, OverlappingAtoms, NonFinite, BudgetExceeded, IncompatibleCheckpoint, UnsupportedModel and IO errors; no silent clipping or substitute values.

---

### Original scientific reference: Public interfaces, data contracts and reproducibility (original §5)

#### 5.1 Proposed CLI (to implement, not existing commands)

```sh
bmat validate --config experiment.json
bmat run --config experiment.json --out runs/M001/replica-01
bmat resume --checkpoint runs/M001/replica-01/checkpoint.bin
bmat inspect --run runs/M001/replica-01
bmat analyze --run runs/M001/replica-01 --observables rdf,msd
bmat verify --suite lj-nist
bmat benchmark --suite neighbor-scaling --backend scalar
```

#### 5.2 Versioned config example

```json
{
  "schema_version": "1.0",
  "run_id": "M001-r01",
  "units": "lj_reduced",
  "seed": 123456,
  "system": {"lattice": "fcc", "replicas": [4,4,4], "density": 0.8, "mass": 1.0},
  "model": {"kind": "lj_12_6", "sigma": 1.0, "epsilon": 1.0, "cutoff": 2.5, "cutoff_mode": "force_shift"},
  "neighbors": {"kind": "verlet", "skin": 0.3},
  "initial_temperature": 1.2,
  "sampler": {"kind": "nve", "dt": 0.002, "steps": 10000},
  "sampling": {"warmup_steps": 2000, "thermo_stride": 10, "trajectory_stride": 100},
  "execution": {"backend": "scalar", "threads": 1, "reproducible": true, "memory_budget_mib": 4096}
}
```

This is an illustrative NVE numerical test with an initial temperature, not a guarantee of equilibrium or a thermodynamic phase boundary. A 4x4x4 FCC cell has 256 atoms; at reduced density 0.8 the cell side is about 6.84 sigma, so rc+skin=2.8 fits half the side. For temperature-controlled equilibrium sweeps use validated NVT equilibration and sampling, or canonical MC.

#### 5.3 Output structure

```text
runs/<run-id>/
  input.json                 # canonical config, immutable
  provenance.json            # compiler/build/git/OS/CPU/model/basis data hashes, seed, backend
  status.json                # validated, running, completed, failed, cancelled
  thermo.csv                 # step,time,K,U,E,T,P,px,py,pz
  trajectory.extxyz          # units, IDs, positions, optional velocities/images
  checkpoint.bin             # magic/schema/endianness/sizes/digest; atomic replacement
  checkpoint.meta.json
  observables.json           # definitions, values, uncertainty, sample sizes
  diagnostics.jsonl          # machine-readable errors/rebuild/convergence
  tests.json                 # validation summary and reference provenance
  summary.md                 # scientific interpretation / limitations
```

Reject unknown schema versions, invalid sizes, incompatible potential hashes and malformed checkpoints before allocating. Record numerical settings and PRNG state including stream counters. Exact restart equality is required for the same serial build and backend; compare with tolerance across architectures. Use immutable inputs and deterministic run IDs or collision-resistant generated identifiers; no overwrite of completed runs.

---

### Original scientific reference: Resource budgets, scalability and failure controls (original §8)

M4 24 GB unified memory is shared by OS and apps. Start with one 4 GiB process budget, conservative 1–4 worker threads and serial baseline; allow user-configurable budget and threads. No assumption that all 24 GB are available.

For N particles, 3 f64 components each for position/velocity/force = 72N bytes (plus image indices, species, list and buffers). At N=100,000 this base is ~6.87 MiB; full memory is much higher. A single all-pairs index list with two u32 per pair at N=100,000 would exceed 37 GiB: never allocate without preflight. Neighbor lists for bounded density grow ~N times average neighbors; output trajectories can dominate disk. For 1000 particles and 10,000 frames, raw xyz f64 alone is ~229 MiB before format or metadata overhead. Limit frame count, stream, chunk and estimate disk. Benchmark max practical size, not promise it. On cancellation finish current safe transition or exit with an explicitly incomplete run.

---

## 3. X-driven engineering structure

### 3.1 Development disciplines and deliverables

| X-driven methodology | Source of truth | Gate / actual implementation |
|---|---|---|
| SDD specification-driven | specs/product, specs/science, specs/nfr, scope.yaml | stable measurable requirement before code |
| Functional-driven design | specs/capabilities.yaml, use-cases, function signatures and I/O | F01–F14, user intents and pure functional core, failure effects |
| Functional programming | domain/model, pure reducer/selectors, typed Result/Option, ports | immutability, deterministic results, DI, side effects isolated |
| DDD | domain/context-map, glossary, aggregates/invariants | domain owns rules; workspace/project/structure/recipe/attempt/result/provenance boundaries |
| Atomic/Component-Driven Design | design/tokens, ui/{atoms,molecules,organisms,templates}, routes/pages, stories | DS IDs, prop contracts/variants/states/tests; reuse and no lower→higher dependencies |
| Design-driven | design/flows, screen states, responsive/a11y fixtures | interaction, visual truth, hierarchy before implementation |
| Architecture-driven | architecture/ADR, diagrams, failure model | boundary decisions, trade-offs and verified stack spike |
| CDD contract-driven | OpenAPI, JSON Schema, worker protocol, generated types and golden fixtures | schema/compatibility versioned, producer/consumer tests, fail closed |
| BDD behavior-driven | features/*.feature | Given/When/Then actual user and scientific outcomes |
| TDD test-driven | Blood/Deno/Vitest/Storybook/Playwright tests | red/green/refactor, analytic and error tests first |
| EDD evaluation-driven | evaluations/protocols, dataset refs, metrics, raw results | preregister scientific and usability benchmarks, uncertainty/failures |
| Property/invariant-driven | specs/invariants, property/mutation/finite models | unit/shape/physics/state/lease invariants, explicit finite scope |
| Data/provenance-driven | manifests, source, hashes, migrations | immutable scientific revisions and valid result replay |
| Security/privacy-driven | threat model, role matrix, negative suite, SBOM | auth/authz/CSRF/tenant/quota/OCI and import limits |
| Performance-driven | benchmarks/budgets.yaml, raw traces | controlled Linux/M4 and browser/network workloads, correctness parity first |
| Release/operations-driven | deploy/runbook/checklist/evidence | staging TLS real service, migrations, rollback, scientific/UX approval |

For every increment: spec → capability and domain invariant → researched ADR → contract → atomic states and page design → failing tests → functional model and effect adapters → library and feature implementation → actual scientific and web acceptance → release evidence. Do not treat atomic design as numerical decomposition; functional design concerns user task/data, physics kernels concern scientific domain.

### 3.2 Monorepo / module and dependency structure

~~~text
molecular-science-web/
  README.md AGENTS.md SECURITY.md LICENSE CHANGELOG.md
  specs/{product,science,capabilities,requirements.yaml,scope.yaml,invariants.md,nfr.md}
  architecture/{blueprint.md,context-map.md,adr}
  design/{tokens.json,component-contracts,workflows,states,visual-baselines}
  domain/{glossary.md,context-map.md}
  contracts/{openapi.yaml,schemas,fixtures,generated}
  packages/
    blood-core/{units,vector,matrix,random,numerics,stats,contracts,io,testkit}
    materials-engine/
    quantum-engine/
    design-tokens/ ui/{atoms,molecules,organisms,templates,stories}
    ui-science/ web-client/
    domain-core/{entities,value-objects,validation,results,policies}
  apps/
    web/src/{app,routes,features,editions}
    api/{routes,middleware,application,repositories,adapters,auth,tests}
    scheduler/{claim,lease,supervisor,worker-adapter,artifact-commit,tests}
    bmat-cli/ bqchem-cli/
  database/{migrations,seeds,policies}
  worker-images/{blood-base,bmat,bqchem}/
  infrastructure/{compose,caddy,linux-worker,storage,oidc,backup,deploy}
  features/{common,materials,quantum}
  tests/{contract,integration,e2e,properties,mutation,accessibility,security,tenancy,load,recovery}
  reference/{lammps,nist,pyscf,psi4}
  fixtures/ examples/ data/catalog/
  evaluations/{protocols,datasets,results,analysis}
  research/{experiments,reproducibility,papers}
  benchmarks/{budgets.yaml,harness,raw,reports}
  security/{threat-model,policies,sbom}
  docs/{user,developer,science,api,operator,troubleshooting}
  scripts/{build,validate,migrate,deploy,smoke,rollback}
  release/{checklist,runbook,evidence,notes}
  .github/workflows/
~~~
Actual Blood workspace manifest follows pinned release, deno.json/deno.lock for API/scheduler, pnpm-workspace.yaml/package.json/pnpm-lock for UI build, exact SDK/runtime/image digests. Domain-core pure TS for orchestration/policies, science core exclusively Blood; contracts only shared source. Dependency graph: domain ← application/use cases ← infrastructure/HTTP/React hooks; UI atoms ← molecules ← organisms ← templates ← pages; domain has no React/Hono/DB; shared code has no edition dependency; infrastructure can depend inward, not reverse. Repo CI enforce import graph. Each feature owns model/application/UI route and adapters; no bloated central utils. Private results excluded from Git; only licensed consented fixtures.

### 3.3 Example story, functional contract and release trace

~~~yaml
id: M-ST-001
requires: [M-S03, M-S04, M-D02, M-S20]
capabilities: [F04, F05]
technical: [B03, B04, B05, B06, B15]
design: [DS-M01, DS-O02, DS-P01]
given: authenticated editor and immutable validated structure
when: complete recipe form, preflight, submit with idempotency key
then: one authorized job and immutable config hash, queue status on page
errors: invalid recipe, quota, stale revision, unauthorized, network retry
tests: [validator_property, api_idempotency, story_recipe_invalid, browser_real_worker]
evidence: [contract.json, worker-log.json, playwright-trace.zip, scientific-reference.json]
~~~
Every PR includes linked requirement/story/ADR, contract change/schema migration, scientific impact, red-green logs, UI state screenshots, test impact, security and release note. Code agents read pinned Blood official skill and runtime API first, check existing libraries, implement one thin vertical slice, run Blood test/check/lint/build and Deno check/test, frontend lint/typecheck/stories/Playwright; no fake data or claimed validation until artifacts exist. No weakening test targets after observed failure without recorded specs/ADR and independent revalidation.

### 3.4 Delivery milestones

| Phase | Deliverable | Gate |
|---|---|---|
| R0 researched integration spike | Linux and M4 Blood fixture, Deno/Hono/Postgres, auth and SSE proxy, SPA and WebGL/atomic story | actual versions pin; real worker output & failure; both host architectures parity; deployment and tenancy feasibility |
| R1-A platform/atomic | Workspace auth, projects/revisions, UI kit, structure and import, basic responsive shell | role scoped, schema, accessible component, refresh/deep link, persistence |
| R1-B vertical slice | Designer → submit → queue/isolated worker → real SSE → result and export | fixture scientific gates; actual browser and recover/close/reconnect/cancel |
| R1-C complete domain | all D workflows, scientific 3D/plots/study/compare, docs and packaged evidence | actual computations/complete states no mock outputs, all feature tests |
| R1-D hardening | quotas, isolation, storage, migration/backup, accessibility/performance/UX and security | actual Linux bounds, browser tests, reference validation and recovery |
| RC/staging | HTTPS release candidate deployed, actual data migration and artifact digest | Part IV all must-pass on staging exact release, role/auth and support, readiness/canary/rollback |
| R1 production | gated public URL invite-only and docs; observable healthy runtime | human approval only after acceptance, monitor and rollback |
| R2+ | advanced science / optional WASM / collaboration | new scoped spec and independent validation, no unsupported availability |

Original scientific-engine schedules below are retained as research track estimates only; full web platform, accessible UI and security/deployment add substantial work. Do not promise time to complete. One vertical edition first, reuse shared suite; acceptance quality not date.

## 4. Acceptance criteria from specification and technical blueprint

### 4.1 Requirements traceability

Each stable requirement links technical component, observable behavior and evidence. Status NOT RUN; actual deployed browser/service/worker required. Existing scientific acceptance gates preserved. All M-S and M-D requirements plus domain and cross-cutting blocks below must be passed for advertised R1. Component and feature gates mapped by ID. No relevant NOT RUN, and no mock-only substitute.

| Requirement | Subject | Blueprint | Acceptance | Test/evidence ID | Status |
| --- | --- | --- | --- | --- | --- |
| M-S01 | Project lifecycle | B06,B07,B10 | In authorized browser create project, refresh and sign out/in, duplicate/archive/restore; distinct IDs and saved revisions/run links survive; other workspace denied. | M-E2E/project_lifecycle | NOT RUN |
| M-S02 | Structure import/edit | B02,B03,B04,B07,B12 | Upload valid fixture and malformed cases; preview geometry exact, invalid no revision; undo/redo and revision conflict verified. | M-E2E/import_edit | NOT RUN |
| M-S03 | Experiment designer | B02,B03,B04,B12 | Starter without CLI; invalid combination prevented server AND UI; corrected preview hash equals Blood config. | M-E2E/configure | NOT RUN |
| M-S04 | Persistent job lifecycle | B04,B05,B06,B07 | Queue two, close browser, reconnect; cancel one and induce worker failure, new retry attempt, reject incompatible resume and stale lease. | M-E2E/job_lifecycle | NOT RUN |
| M-S05 | Live science status | B02,B04,B09 | Real fixture, disconnect/reconnect and navigate; seq reconciled, no fabricated progress, actual terminal outcome. | M-E2E/live_monitor | NOT RUN |
| M-S06 | Scientific visualization | B02,B08,B14 | Known actual geometry and values match fixtures, labels/units correct, keyboard, WebGL lost and table/projection fallback. | M-E2E/visual_truth | NOT RUN |
| M-S07 | Results/compare/export | B02,B07,B08 | Two compatible plus incompatible; charts match raw artifact, invalid comparison block/explain, partial label and download checksums. | M-E2E/compare_export | NOT RUN |
| M-S08 | Reproducibility | B05,B07,B08 | Repeat starter on same validated engine, defined scientific tolerance; verify private downloaded bundle/replay seeds/config/hashes; altered config distinct. | M-E2E/reproduce | NOT RUN |
| M-S09 | Durability | B06,B07,B09 | Inject interruption at upload, finalize, DB commit and lease release; reconcile no false success; migrate and restore exact refs/hashes. | M-E2E/crash_migrate | NOT RUN |
| M-S10 | Accessibility | B02,B08,B14 | Primary create/import/run/export via keyboard, manual screen reader and responsive/zoom tests, fallback data and legend. | M-QA/accessibility | NOT RUN |
| M-S11 | Privacy and network behavior | B07,B09,B10 | Inspect network/logs: no unexpected tracking or credentials/data leak; offline shows honest stale state and cannot submit until reconnect; download remains local. | M-QA/privacy_network | NOT RUN |
| M-S12 | Security/budgets | B04,B05,B06,B07,B10 | Reject malicious archive/URI/frame/config and resource excess; test actual cgroup, no other tenant data or access. | M-SEC/negative_suite | NOT RUN |
| M-S13 | Performance | B01,B05,B08,B09,B11 | A01-A05/A15/A25 observed budgets and correctness, save raw repeats with browser, network and server hardware. | M-PERF/baseline | NOT RUN |
| M-S14 | Onboarding and documentation | B02,B08,B11 | At least 4/5 observed users complete authenticated web starter and export with docs only, identify model and unit limits. | M-UX/usability | NOT RUN |
| M-S15 | Web deployment | B01,B10,B11 | On fresh Chromium/Firefox/WebKit plus Safari M4, visit staging HTTPS, authorize and actual run/export without native client/compiler; verify deep link TLS. | M-REL/web_deploy | NOT RUN |
| M-S16 | Migration and rollback | B06,B07,B11 | Upgrade prior candidate keeping projects and pinned running attempts; test migration failure, restore and compatible rollback, no silent rewrite. | M-REL/upgrade_rollback | NOT RUN |
| M-S17 | Scientific integrity | B04,B08,B12 | Pass and deliberately failed scientific fixture: UI/export accurate units/validity; failed not accepted; unvalidated model forbidden API. | M-SCI/validity | NOT RUN |
| M-S18 | Support and observability | B05,B08,B10,B11 | Induce worker/API failure, support bundle contains build/run/error no private structure/path/session/URL default, recovery runbook tested. | M-OPS/diagnostics | NOT RUN |
| M-S19 | Atomic/component design | B02,B14 | Every DS ID has typed props, story and interaction/a11y/visual check at responsive sizes, no lower→higher dependency, all route pages real data. | M-DS/component_catalog | NOT RUN |
| M-S20 | Authentication/authorization | B04,B06,B10 | Two workspaces and three roles; IDOR/CSRF/token expiry/revocation checked across API, download, SSE, cache; no cross-tenant metadata or mutation. | M-SEC/tenancy | NOT RUN |
| M-S21 | Reconnect and routing | B02,B04,B09 | Live job browser reload/back/deep link, network cut and replay, stale visible until recovered; no duplicated submit or false completion. | M-E2E/reconnect | NOT RUN |
| M-S22 | Admission and compute quotas | B05,B06,B07,B10 | Concurrent submission above cap, rate 429 and actual CPU/RSS/disk enforcement; expired leases reclaim reservations, no orphan. | M-OPS/quotas | NOT RUN |
| M-S23 | Hosted operations | B07,B10,B11 | Stage exact images and TLS, service failure health/alert, restore actual DB/object referential integrity within target RPO/RTO, compatible rollback. | M-REL/service_recovery | NOT RUN |
| M-S24 | Functional architecture | B03,B14,B15 | Deep-freeze same input gives same output; generated property tests; no render effects, correct typed error branch and injected shell; lint dependency boundaries. | M-ARCH/functional_core | NOT RUN |
| M-D01 | Structure laboratory | B02,B03,B04,B05,B06,B07,B08,B12,DM1 | Generate 4×4×4 FCC 256 atoms at rho*=0.8, verify cell/IDs/geometry; reject overlaps/cutoff incompatibility. | M-MAT/lattice | NOT RUN |
| M-D02 | Simulation designer | B02,B03,B04,B05,B06,B07,B08,B12,DM2 | NVE and MC presets valid; MC cannot select physical time/MSD; cutoff and unit constraints reject incorrect form/IPC. | M-MAT/config | NOT RUN |
| M-D03 | Numerical simulations | B02,B03,B04,B05,B06,B07,B08,B12,DM2 | M-G01–08 relevant tests pass; fixture forces/energy preserved, MC acceptance real, numerical failure explicit. | M-MAT/kernels | NOT RUN |
| M-D04 | Trajectory viewer | B02,B03,B04,B05,B06,B07,B08,B12,DM3 | Known first/mid/last frames and atom IDs exact; wrap/unwrap image counter and minimum-image distance match oracle, no fabricated interpolations. | M-MAT/trajectory | NOT RUN |
| M-D05 | Thermodynamic analysis | B02,B03,B04,B05,B06,B07,B08,B12,DM4 | Reference observables match; MC no physical time/diffusion; insufficient samples disclose unavailable; raw data and definitions export. | M-MAT/observables | NOT RUN |
| M-D06 | Crystal and vacancy study | B02,B03,B04,B05,B06,B07,B08,B12,DM1,DM2,DM4 | Remove stable ID, both relaxed structures converged, matched model/volume and energy formula; unfinished relaxation disables valid formation result. | M-MAT/defects | NOT RUN |
| M-D07 | Experiment matrix | B02,B03,B04,B05,B06,B07,B08,B12,DM4 | 2×2 sweep ×2 seeds gives 8 independent immutable attempts; failed case visible, valid count and statistics match independent analysis. | M-MAT/sweep | NOT RUN |
| M-D08 | Materials reference | B02,B03,B04,B05,B06,B07,B08,B12,DM5 | Starter actual calculation; matched snapshot meets gate; mismatched cutoff rejected; cited reference and replay bundle accessible in browser. | M-MAT/reference | NOT RUN |

### 4.2 Atomic design / functional / web cross-cutting release gates

Test exact staging deployment (TLS, auth, queue/DB/object store, Linux isolated Blood worker, browser UI); separate M4 test machine browser and native development parity. Raw browser timings p50/p95 over >=20 runs, compute >=10 repeats after warm-up with actual server CPU/RAM, network profile defined (suggest 50 Mbps, 100ms RTT baseline), warn on load. Targets proposed, unmeasured. Any revision via ADR and repeat evidence before signoff. No production claims before gates pass.

| Gate | Trace | Testable target / evidence |
|---|---|---|
| A01 | S13/S24 B01/B11 | Cold workbench interactive p95 <=3s on reference browser/network after authenticated session; public shell initial compressed JS target <=350 KiB excluding lazy 3D; report chunks |
| A02 | S05/S13/S21 B04/B09 | Interaction feedback p95 <=100ms, small query/route p95 <=500ms under declared network/load, server→browser event p95 <=1s; event gap recovery real proxy |
| A03 | S06 B08 | Actual reference 3D orbit median >=30 fps on M4 Safari/Chrome; no hidden rendering loop, unsupported WebGL fallback works |
| A04 | S04 B05/B06 | Cancel ack <=1s expected healthy server; interruptible fixture stops <=5s, forced termination safely recorded; browser close does not cancel |
| A05 | S12/S22 B05–B07 | Invalid memory/CPU/disk estimate rejected, actual cgroup quota enforced with controlled fault, no rogue process or cross-tenant access, browser large data bounded |
| A06 | S09 B06/B07 | 100 seeded injected crashes, canceled/expired leases and two competing worker cases no duplicate visible success or silent loss; exact backup/hash restore |
| A07 | S10/S19 B02/B14 | stories + keyboard/VoiceOver/manual and axe, no critical accessibility failures; screens at 360/768/1024/1440 and 200% zoom, light/dark; no inaccessible scientific data |
| A08 | S11/S12/S20 B10 | role/IDOR/CSRF/auth expiry, XSS/path/archive/protocol tests, no unauthorized network/credential/log data; no open high/critical issues |
| A09 | S14 B02/B11 | >=4/5 observed users complete starter in browser without CLI, identify units/model and export, major blockers corrected |
| A10 | S15/S16/S23 B11 | staging HTTPS clean browsers and real worker; migrate from older candidate, release switch/rollback with retained projects/attempts, no native installer |
| A11 | S17 B08/B12 | all relevant scientific numerical/reference gates, model scope and real artifact validity, unsupported features inaccessible |
| A12 | S18 B10/B11 | redacted support logs/report, known status, diagnostic recovery/alerts tested |
| A13 | S01–S24,D01–D08 | complete trace with tests on RC, no P0/P1/dummy/dead controls; no failed or relevant not-run |
| A14 | S07/S08 B07/B08 | exported private bundle verifies checksums and exact raw units/settings; replay actual engine with tolerance and provenance |
| A15 | S13/domain | M001 256 particles 10,000 NVE steps: proposed <=120s worker and <=4 GiB RSS isolated Linux, direct/Verlet parity; 10k atom browser viewport >=30fps with declared decimation; measure and specify actual CPU/RAM. |
| A16 | S15/S23 B11 | release image/lockfile/SDK digests, license and reference data rights, SBOM and secret scan, staging readiness, no leaked signing credentials |
| A21 | S19/B02/B14 | every shared DS-A/M/O/T/P and domain DS-D ID has component contract, Storybook tested variants + keyboard/a11y, visual review, mapped page and no forbidden layer imports |
| A22 | S24/B03/B15 | pure funcs reproducible repeated deep-frozen inputs, draft reducer semantics, injected ports, result/error branches, property/contract checks; no render-side mutation |
| A23 | S20/B06/B10 | two independent workspaces + owner/editor/viewer tests all API/object/export/SSE routes; no data/metadata leaks or altered cross-tenant run |
| A24 | S21/B04/B09 | refresh/back/deep link, 30s network loss, duplicate/reordered events and SSE replay through Caddy, stale badge, correct resumed status; no duplicate execution |
| A25 | S22/B05–B07 | load profile (proposed 10 authenticated users, queue cap 20, 2 worker slots sized by actual VPS); API metadata p95 <=300ms server-side, quota 429 graceful, no process escape; report CPU/RSS/queue wait |
| A26 | S23/B11 | disaster drill restores DB+objects within proposed RPO24h/RTO4h, rollback safe schema and attempt pins, alerts/health ready and no stale success |

| Gate | Trace | Pass criterion |
|---|---|---|
| M-A17 | M-D04 / DM3 | First/middle/last actual frame values and atom IDs match fixture; wrap/unwrap and minimum-image measurement correct; projection/table fallback complete. |
| M-A18 | M-D05 / DM4 | RDF reference histogram/normalization, energy/pressure match convention; MC no physical time/MSD; invalid samples counted, full raw values exported. |
| M-A19 | M-D06 / DM1–DM4 | Matched converged pristine and vacancy outputs satisfy energy expression and independent reference; reject mismatched/unconverged states. |
| M-A20 | M-D07 / DM4 | 2×2×2 matrix creates eight individual immutable attempts; duplicate submit idempotent; visible failed count, aggregate recomputed independently. |

**Applicable scientific gates:** Original M-G01–M-G09 and M-G11 mandatory, M-G10 required for equilibrium claim, M-G12 only if parallel enabled, E-M01/E-M02/E-M03/E-M04 evidence plus M-A17–20. M-G and experiment definitions below unchanged.

### 4.3 Original verification and experimental research programs

### Original scientific reference: Verification and validation (original §6)

Distinguish **code verification** (solve chosen equations correctly), **model validation** (model describes the material), and **statistical convergence** (uncertainty small enough). Blood's property/model checking can test finite state logic, not prove the physical correctness of all floating-point dynamics. [1,4]

#### 6.1 Acceptance gates (initial proposed targets)

All thresholds are engineering acceptance targets, not measured results. Define error test |a-b| <= atol + rtol*|b|; use norm-based checks and appropriate scale for forces. Update targets through a recorded ADR, never after viewing results without disclosure.

| Gate | Workload | Initial pass criteria |
|---|---|---|
| M-G01 | Units and geometry | Reference conversion round-trip; wrap invariance; invalid cell rejected |
| M-G02 | Pair potential | U(sigma)=0 for raw LJ, minimum U(2^(1/6)sigma)=-epsilon, F approximately zero there; analytical vs finite-difference forces (rtol 1e-5 away from singularities) |
| M-G03 | Pair symmetry | Equal/opposite forces to ~1e-12 relative scale for well-conditioned cases |
| M-G04 | Neighbor list | No missing/duplicate active pairs vs direct oracle in 1000 seeded cases; forces/energy within 1e-10 relative scale |
| M-G05 | Reference snapshot | Energies, forces and virial match NIST/LAMMPS for identical convention; target rtol 1e-8, atol 1e-10 reduced units on well-conditioned fixtures |
| M-G06 | Integrator | Free particle exact to roundoff; harmonic oscillator convergence order near 2; time-reversal within tolerance for short trajectories |
| M-G07 | NVE | Relative energy fluctuation <=1e-3 on specified stable short fixture; halving dt reduces integrator error; no unacceptable secular drift over declared window |
| M-G08 | MC | Small discrete Boltzmann distribution agrees within sampling uncertainty; detailed-balance transition ratio tests |
| M-G09 | Reproducibility | Uninterrupted vs resumed same scalar build bitwise-identical state, RNG and observables; replay fails safely on mismatch |
| M-G10 | Statistical agreement | 95% CI or preregistered equivalence margin versus matched NIST EOS; enough independent samples; no cherry-picking |
| M-G11 | Invalid input | All listed malformed cases reject; memory cap honored; no bogus success |
| M-G12 | Parallel parity | Tolerance-level force and observables agreement; explicitly report deterministic vs fast mode |

Use numerical reference snapshots from NIST SRD 173 [5–7] and LAMMPS [2,3]. Do not compare a truncated force with a force-shifted potential, an NVE trajectory with thermostat-altered trajectory, or raw virial versus tail-corrected pressure. Long trajectories can diverge chaotically even if both engines are valid: compare matched initial forces/short integration, then ensemble statistics.

#### 6.2 Test pyramid

- Unit: vector algebra, units, shape errors, minimum image, kinetic/virial expressions, RNG snapshots.
- Properties: translation by integer cell vectors, particle permutation, equal opposite forces, zero external net force, deterministic replay, no out-of-range indices.
- Differential: optimized vs scalar, Blood vs LAMMPS fixed configurations, finite difference vs analytic forces.
- Integration: CLI -> run -> checkpoint -> resume -> analysis; corrupt checkpoints and cancellation.
- Model checking (small finite abstraction): job lifecycle, checkpoint commit protocol, ownership of asynchronous work buffers, cancellation states.
- Mutation: remove cutoff check, swap force sign, double-count pair, omit boundary correction, change seed; tests must fail.
- Scientific validation: NIST EOS and reference uncertainties; publish raw statistics, not only pass/fail.

---

### Original scientific reference: Experimental program and evaluation (original §7)

#### E-M01 — Model fluid: structure, transport and thermodynamics

**Question:** How do temperature and density alter RDF, pressure and diffusion in a Lennard-Jones fluid? Establish calibrated model first; no generalization to real materials without further data.

- Independent variables: reduced temperature T* (0.7, 1.0, 1.5), reduced density rho* (0.3, 0.6, 0.8), initial lattice/seed.
- Hold potential shift, cutoff, dt, ensemble and numerical backend fixed; choose N so minimum-image condition holds.
- Start with 256 and 864 particles; equilibrate until predeclared stationarity/autocorrelation criteria; pilot then set production lengths. NVT Monte Carlo gives equilibrium structure/pressure; validated MD gives transport only with justified ensemble/thermostat.
- At least five independent seeds per selected condition, extend based on confidence intervals; take autocorrelation-aware block estimates. Near coexistence metastability/hysteresis and finite size matter; this is not a full phase diagram.
- Results: RDF curves with uncertainty, pressure-vs-density by temperature, MSD curves and fitted diffusion with confidence intervals.

#### E-M02 — Numerical convergence

Factor timestep (0.001,0.002,0.004), particle count (256,864,2048 where geometry allows), cutoff and neighbor skin (each geometry valid). Fix equivalent initial states. Measure energy error envelope/drift, force differences, ensemble observables. For cutoff tests compare each matched reference model; changing cutoff changes the model. Separate timestep error from sampling and finite-size error.

#### E-M03 — Vacancy and crystal mechanics

Begin LJ FCC at low temperature or energy-minimized zero-temperature configuration. Compare pristine and vacancy supercells across sizes. Optimize until force norm and energy change thresholds both met, retain virial and volume convention. Quantify relaxed energy, atomic displacement field, vacancy formation energy vs inverse cell size, elastic response under small positive/negative strain. Later replace LJ with a validated material-specific potential; LJ is a generic model, not a quantitative real metal or corundum prediction.

#### E-M04 — Neighbor search and computational performance

Benchmark 128–32768 particles as hardware permits at fixed density (filter geometry/cutoff constraints); direct oracle only up to practical sizes. Fixed snapshot seeds, identical math, precision and output checks. Separate list-build time, force-kernel time, full-step time, peak RSS, allocations if measurable. Compare scalar, optimized and parallel Blood, then equivalent Rust/C++ kernels and LAMMPS end-to-end separately; do not compare warm-cache kernel time with full process startup. Alternate run order; ≥10 timed repeats after warmup; report median, IQR and ratio confidence intervals.

#### E-M05 — Reliability and Blood architecture

Implement identical state-machine/simulation contract with matched tests in Blood and Rust; inject invalid units, missing effect service, malformed files, nonfinite output, pair omissions and checkpoint interruption. Measure detection boundary (compile/check/test/run), mutation kill fraction, defect escape rate on held-out faults, time-to-reproduce, clean/incremental check+test latency and overhead. Can only attribute effects to language features under controlled matched implementations; report confounders and compiler bugs.

#### E-M06 — Advanced materials (after model validation)

Choose one tractable scientific target: crystal thermal expansion, surface adsorption, nucleation or polymer assembly. Use reference potential/dataset, preregister model and controls, conduct independent replication and size/convergence study. Publish uncertainty and model limitations. For nucleation, finite sampling and rare-event barriers may require enhanced sampling; don't infer equilibrium barriers from a few trajectories.

#### 7.1 Publication-ready results

Use raw CSV/JSON plus analysis scripts, versioned plotting environment, seeds, configurations, raw trajectory subsets and README reproduction commands. Produce: (1) verification error tables; (2) RDF, EOS, MSD and convergence figures with units and uncertainty; (3) timing/RSS scaling curves; (4) corner-case and mutation detection table. Report unsuccessful runs and model systematic errors separately from numerical error and statistical uncertainty.

---

### Original scientific reference: Delivery plan and acceptance criteria (original §9)

| Phase | Deliverable | Exit gate |
|---|---|---|
| M0 · Week 1 | Compiler capability spike, pinned workspace, test runner, vectors/units/RNG/run schema | Native macOS build; scalar math tests; recorded versions |
| M1 · Weeks 2–3 | Two-particle LJ, direct forces, PBC, velocity-Verlet | M-G01–03, M-G06 and basic NVE |
| M2 · Weeks 4–5 | Verlet/cells, telemetry, checkpoints, CLI | M-G04, M-G07, M-G09, M-G11 |
| M3 · Weeks 6–7 | MC NVT, RDF, MSD, pressure, reference harness | M-G05, M-G08; reproducible NIST fixture |
| M4 · Weeks 8–9 | Seeded fluid study and performance harness | E-M01 pilot, E-M02/E-M04 baseline |
| M5 · Weeks 10–12 | Crystal generator, energy minimization, vacancy study | E-M03 matched validation and report |
| M6 · Later | Material-specific potentials, NVT/NPT, parallel/FFI, advanced materials | Each extension independently validated; M-G10/12 where applicable |

Dates are planning estimates for one experienced developer, not commitments. Scientific equilibration and debugging a pre-alpha compiler may dominate the schedule.

#### 9.1 Agent implementation checklist

- [ ] Read upstream Blood skill, guides and pinned build instructions; implement minimal smoke tests before architecture-wide changes.
- [ ] Search standard library and packages for existing numeric tools before implementing helpers; use verified API names.
- [ ] Write specification fixtures and failing tests, then implement one small vertical slice at a time.
- [ ] Every optimized kernel has scalar reference and differential test; no unchecked size conversions.
- [ ] Record ADR for data layout, unit system, cutoff, RNG and integrator choices.
- [ ] Implement CLI with schema validation and machine-readable errors; no partial success masquerading as converged.
- [ ] Run `blood test`, `blood check`, `blood lint`, and release build at finish; verify exact command flags with current toolchain.
- [ ] Clean checkout reproduces at least one analytical and NIST/LAMMPS benchmark; track confidence intervals and reference versions.
- [ ] Never claim an experiment ran until saved logs establish it.

#### 9.2 Risks and mitigations

| Risk | Mitigation |
|---|---|
| Compiler/API churn | Pin release, keep small capability probes, isolate adapters, record bugs and workarounds |
| Incorrect force signs/cutoffs | Analytic, finite-difference and independent snapshot comparisons |
| Simulation instability | Finite checks, timestep study, reject bad initial geometry; report failures |
| False reproducibility | Record seeds/PRNG state/backend/reduction order; differentiate exact restart from cross-platform tolerance |
| Sampling bias | Equilibration, independent seeds, block intervals and predefined criteria |
| Overstated real-world claims | Distinguish reduced model from parameterized real material; compare measured properties only when applicable |
| Foreign library safety | C ABI wrappers, shape/lifetime checks, separate process option and differential tests |

### 4.4 Full web release checklist

- [ ] R0 documented actual versions + compatible verified stack, scientific Linux/native reference smoke and browser/graphics/auth/SSE capability report. All versions pinned.
- [ ] Every S/D/F, DS and relevant numerical gate traced to real deployed candidate tests; supported capability catalog accurately drives both UI and API, no dummy results or dead actions, validity and limitations visible.
- [ ] Independent scientific reviewer approves exact model/conventions/units/reference check and replay evidence. Numerical and model validation not waived; same tested worker digest in production.
- [ ] Complete browser workflows through actual staging backend and Blood worker. Chromium/Firefox/WebKit and real Safari, mobile/tablet responsiveness, keyboard/VoiceOver, 3D failure fallback, empty/error/loading/forbidden/conflict/partial/disconnection and recovery.
- [ ] Authorization, session/CSRF and tenant tests, private artifact/download, bounded imports, rootless worker limits and no network/credential escape, quota/fair queue, no P0/P1 or high/critical unresolved security. No public anonymous runs.
- [ ] DB/object migration and backup/restore/retention, lease fencing/cancel/retry/SSE reconnect, multi-actor and browser refresh tests, real performance and load traces, scientific plot/data truth.
- [ ] Production candidate built and deployed to HTTPS staging with actual configuration/secrets separation. Pin web assets, API/scheduler/worker image digests, SBOM, security/licenses/citations, health/readiness. Verify correct static fallback/route behavior, CSP and cache, edge SSE/timeout and OIDC. Domain/TLS, OIDC and private storage/DB/compute credentials/capacity supplied by operator.
- [ ] Documentation: browser quickstart, full guides, supported models and math, references, numerical evidence, export/replay, errors, privacy/retention, operator deployment/backup/rollback/incident, version/known issues. No installer required.
- [ ] Deployment rollback tested (expand-contract migrations, drain or keep pinned attempts, revert compatible app/API release). DNS/HTTPS URL smoke test end-to-end; release date/commit/image digests/checksums and evidence. Controlled canary/invite-only rollout, monitoring and support owner.
- [ ] Actual scientific reviewer, QA/release and operator sign off. Solo project separate review passes and independent scientific confirmation. Only noncritical P2/P3 limitations may be documented/accepted explicitly; mandatory scientific integrity, privacy/security, data durability and primary workflow gates not waivable.

~~~text
release/evidence/<version>/<deployment-digest>/
  stack-spike.json requirements-trace.json atomic-component-report.json
  contracts/ unit/ properties/ science/ browser/ screenshots/ a11y/
  performance/ load/ auth-tenancy/ isolation/ recovery/ migrations/
  sbom.json licenses.txt image-digests.json build-manifest.json
  staging-smoke.json deployment-log.json rollback-drill.json
  backup-restore.json release-signoff.md release-notes.md
~~~
No report status fabricated. R1 deployment is not performed by writing a specification. Actual source code, configuration, tests, compute infrastructure and domain/credentials are required.

## 5. References and decision record

### Original scientific reference: Sources and reference resources (original §10)

1. Blood official repository and release notes: https://github.com/anomalyco/blood ; https://github.com/anomalyco/blood/releases . FFI guide: https://github.com/anomalyco/blood/blob/dev/docs/guide/ffi.md (development branch; verify against pin).
2. LAMMPS Lennard-Jones potential: https://docs.lammps.org/latest/pair_lj.html
3. LAMMPS velocity-Verlet NVE: https://docs.lammps.org/fix_nve.html
4. Blood verification/testing guide: https://github.com/anomalyco/blood/blob/dev/docs/guide/testing.md
5. NIST Standard Reference Simulation Website, SRD 173: https://www.nist.gov/programs-projects/nist-standard-reference-simulation-website ; DOI https://doi.org/10.18434/T4M88Q
6. NIST LJ force-shifted EOS example: https://www.nist.gov/mml/csd-mml/informatics/lammps-md-equation-state-pressure-vs-density-linear-force-shifted-potential
7. NIST LJ non-cuboid reference calculations (for later generalized cell validation): https://www.nist.gov/mml/csd/chemical-informatics-group/lennard-jones-fluid-reference-calculations-non-cuboid-cell

**Design disclosure:** chosen workspace name, CPU-first strategy, proposed tolerance targets, experimental grid, and schedule are recommendations made without explicit user constraints. No implementation, compiler run, numerical calculation or benchmark has been performed. This blueprint is a starting specification, not validated scientific software.

### Researched web stack references

Primary documentation consulted 2026-12-30, selected integration probes remain unrun. Verify exact stable package versions with dependency lock during R0.
- [W1] Blood official repository and target documentation: https://github.com/anomalyco/blood ; https://github.com/anomalyco/blood/blob/dev/docs/targets.md (native/WASM target and pre-alpha limitations, verify pinned release).
- [W2] Vite production build and static SPA: https://vite.dev/guide/
- [W3] React purity: https://react.dev/learn/keeping-components-pure
- [W4] TanStack Router validated routing/search: https://tanstack.com/router/latest/docs/overview
- [W5] TanStack Query: https://tanstack.com/query/latest/docs/framework/react/overview
- [W6] React Hook Form: https://react-hook-form.com/
- [W7] AJV JSON Schema: https://ajv.js.org/json-schema.html ; OpenAPI: https://openapis.org/what-is-openapi/
- [W8] Brad Frost, Atomic Design five levels: https://atomicdesign.bradfrost.com/chapter-2/ ; Radix accessibility: https://www.radix-ui.com/primitives/docs/overview/accessibility
- [W9] Storybook a11y testing: https://storybook.js.org/docs/writing-tests/accessibility-testing
- [W10] Tailwind theme variables: https://tailwindcss.com/docs/theme
- [W11] React Three Fiber performance: https://r3f.docs.pmnd.rs/advanced/scaling-performance
- [W12] Mol* molecular visualization alternative: https://molstar.org/
- [W13] ECharts accessibility: https://echarts.apache.org/handbook/en/best-practices/aria/
- [W14] Hono on Deno: https://hono.dev/docs/getting-started/deno ; Deno HTTP example: https://docs.deno.com/examples/hono/
- [W15] Deno subprocess: https://docs.deno.com/examples/subprocesses_spawn/
- [W16] SSE: https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events ; Hono streaming: https://hono.dev/docs/helpers/streaming
- [W17] Caddy proxy streaming: https://caddyserver.com/docs/caddyfile/directives/reverse_proxy
- [W18] PostgreSQL SELECT FOR UPDATE / SKIP LOCKED: https://www.postgresql.org/docs/current/sql-select.html
- [W19] Deno postgres.js example: https://docs.deno.com/examples/postgres/
- [W20] S3 time-limited presigned access: https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html
- [W21] OpenID client: https://github.com/panva/openid-client
- [W22] Keycloak OIDC endpoints: https://www.keycloak.org/securing-apps/oidc-layers
- [W23] Deno permissions and subprocess privilege: https://docs.deno.com/runtime/reference/permissions/
- [W24] Docker rootless and resource constraints: https://docs.docker.com/engine/security/rootless/ ; https://docs.docker.com/engine/containers/resource_constraints
- [W25] Playwright browsers: https://playwright.dev/docs/browsers ; WCAG 2.2: https://www.w3.org/TR/WCAG22/ ; Web Workers: https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API

**Revision 3 disclosure:** Browser-only UI with persistent backend is an interpreted web-only requirement; a strictly client-only/offline application would require the separately validated WASM architecture. Stack selections, hosted invite-only access, single-origin two-edition suite, resource/latency targets, identity/storage provider and initial release scope are proposed decisions. No web app code, stack compatibility probe, scientific experiment, measured benchmark, deployment, security certification, or release test has been performed. Documented capabilities are evidence for candidate selection, not end-to-end compatibility. Verify actual versions, hosting costs/resources, credentials and release gates before publishing.
