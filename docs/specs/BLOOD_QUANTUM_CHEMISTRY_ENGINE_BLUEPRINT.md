# B-QChem Studio — Web application product specification, technical blueprint and release plan

**Revision:** 3.0 | **Date:** 2026-12-30 | **Status:** implementation specification, not an implemented or deployed application  
**Target:** modern standards-based web browsers; native Linux Blood compute service; M4/24 GB development/reference machine  
**Companion:** BLOOD_MATERIALS_SIMULATION_ENGINE_BLUEPRINT.md

This revision supersedes the desktop architecture in revision 2. The entire product is a web application: users visit an HTTPS URL, not a Tauri/Electron/native executable or installer. A separately deployed backend and native Blood computational worker are deliberately permitted. No browser-side native installation, mandatory local daemon, desktop packaging, Apple Developer credentials, or runtime compiler for users. Local development may run the same web stack and native worker on the developer's M4. Offline numerical calculation via browser WASM is a future capability, not claimed in R1.

Four normative stages: (1) product/functional/scientific specification, (2) researched technology decision + technical architecture + Atomic Design and functional core, (3) X-driven structures and code-agent delivery, (4) requirement-to-blueprint acceptance, validation and web release. All original scientific mathematics, algorithms, validation gates and candidate research programs are retained. R1 is a deployable research-preview product with narrow validated scientific scope. Future methods must not be actionable until independent scientific gates pass.

## 1. Product, functional and scientific specifications

### 1.1 Product definition

**Goal:** a polished browser-based scientific workbench with hosted computation, authenticated private projects, real interactive scientific output and reproducible exports, accessible without installing software. Local development on M4 may run the backend and Blood worker natively; public users visit a URL.

**R1 scientific capability boundary:** Isolated, fixed-geometry nonrelativistic closed-shell RHF, supported H/He and fixture-tested first-row s/p Cartesian Gaussian basis data, charge/spin/unit validation, SCF core guess plus DIIS, single points, H2 bond-length scans, validated orbital/density grids and 3D surfaces. UHF/MP2/FCI/DFT, d+ shells, geometry optimization, excited states and periodic solids are future methods; not selectable in R1. Field view must pass its numerical grid tests or explicitly revise R1 scope before release.

**Primary journey:** Open bundled H2 geometry, choose RHF/STO-3G, validate charge/multiplicity/basis, run and inspect real SCF trace, electron density/orbitals, then configure bond scan, compare two calculations and export a reproducibility package.

Personas and jobs-to-be-done:
- Researcher: control model and numerical parameters, preserve data/metadata, compare compatible experiments, export research evidence and rerun old work.
- Student: use guided templates, understand method assumptions/units, complete real experiment, interpret its evidence.
- Validator/developer: access exact configuration, diagnostic trace, versioned scientific tests and native CLI.
- Lab operator: deploy or roll back the web service, manage project/storage/compute quotas, identity, backup and restore, optionally share a redacted diagnostic bundle.

R1 excludes public anonymous compute, arbitrary executable plugins, native desktop/mobile distribution, billing, open team collaboration and unsupported/automatic scientific conclusions. Authenticated private cloud/server projects and controlled invitation are in scope. No advertised unvalidated methods.

### 1.2 Stable requirements

Product requirements use prefix Q-. B01–B15 define technical components; FUNCTIONAL capability IDs F01–F14 describe user intentions and use cases; atomic DS IDs map into S19. Each MUST maps to one or more technical components and an executable acceptance scenario in Part IV. Every item in R1 is real data, not a demo of future functions.

| ID | Requirement | Normative behavior | Blueprint |
| --- | --- | --- | --- |
| Q-S01 | Project lifecycle | Create/open/rename/duplicate/archive/restore private workspace projects with durable server revisions/run links. | B06,B07,B10 |
| Q-S02 | Structure import/edit | Upload preview, show geometry/units, undo/redo 50 edits, commit canonical revision; malformed input rejected. | B02,B03,B04,B07,B12 |
| Q-S03 | Experiment designer | Templates, validated capable model, units, advanced form, resource preflight and immutable recipe. | B02,B03,B04,B12 |
| Q-S04 | Persistent job lifecycle | Queue monitor cancel/retry/compatible resume; durable server attempts and quotas; browser close does not cancel. | B04,B05,B06,B07 |
| Q-S05 | Live science status | Real phase/metrics/units, progress only known, warnings, status after reconnect. | B02,B04,B09 |
| Q-S06 | Scientific visualization | Real 3D or field viewport, charts/tables, stable selection and measurement, fallback. | B02,B08,B14 |
| Q-S07 | Results/compare/export | Partial vs accepted, model/units compatibility and actual raw data/figure download. | B02,B07,B08 |
| Q-S08 | Reproducibility | Immutable input/model/result digests, engine/platform/seed metadata, replay and private export. | B05,B07,B08 |
| Q-S09 | Durability | Revision autosave/server conflict, DB/object commit and fenced recovery, migration/backup. | B06,B07,B09 |
| Q-S10 | Accessibility | Keyboard/VoiceOver, focus, contrast, responsive, 200% zoom, scientific canvas alternatives. | B02,B08,B14 |
| Q-S11 | Privacy and network behavior | No optional telemetry by default; hosted storage disclosure, private artifact, stale state on disconnect. | B07,B09,B10 |
| Q-S12 | Security/budgets | Validate uploads, DTOs and worker envelopes, CPU/memory/storage/network sandbox, no arbitrary shell. | B04,B05,B06,B07,B10 |
| Q-S13 | Performance | Browser latency/graphics and measured Linux worker compute/RSS; declare M4 and network baseline. | B01,B05,B08,B09,B11 |
| Q-S14 | Onboarding and documentation | Actual guided starter, model/units/limitations, help, citation and privacy. | B02,B08,B11 |
| Q-S15 | Web deployment | HTTPS URL with SPA + API + isolated native worker; no client install, required supported browsers and docs. | B01,B10,B11 |
| Q-S16 | Migration and rollback | Versioned compatible schemas/workers, backup/recovery, staging canary and safe deployment rollback. | B06,B07,B11 |
| Q-S17 | Scientific integrity | Capability-limited controls, numerical status independent of model applicability, partial/failure marked. | B04,B08,B12 |
| Q-S18 | Support and observability | Structured redacted error/correlation logs, server status/alerts and user diagnostic export. | B05,B08,B10,B11 |
| Q-S19 | Atomic/component design | Five-tier design system tokens/atoms/molecules/organisms/templates/pages, typed component states, stories and accessibility. | B02,B14 |
| Q-S20 | Authentication/authorization | OIDC session, private workspaces, owner/editor/viewer role, server authz per entity/download/SSE. | B04,B06,B10 |
| Q-S21 | Reconnect and routing | Validated URLs, refresh/back/deep link, real SSE/cursor snapshot and duplicate/reorder recovery. | B02,B04,B09 |
| Q-S22 | Admission and compute quotas | Per-workspace rate/job/CPU/storage budgets and fair queue, enforced isolated worker and download constraints. | B05,B06,B07,B10 |
| Q-S23 | Hosted operations | Private service/config, TLS, health/readiness, structured telemetry, backup/restore and tested code/schema release switch. | B07,B10,B11 |
| Q-S24 | Functional architecture | Pure core and function-oriented UI, explicit effects/ports, deterministic reducers, Result/error contracts and boundary tests. | B03,B14,B15 |
| Q-D01 | Molecule laboratory | Build/edit molecule and XYZ import, charge/multiplicity/units, stable nuclei and distance/angle. | B02,B03,B04,B05,B06,B07,B08,B12,DQ1 |
| Q-D02 | Basis and method designer | RHF and verified basis subset, shell/AO count, source/digest, charge/spin, tolerances, DIIS, memory. | B02,B03,B04,B05,B06,B07,B08,B12,DQ1,DQ2 |
| Q-D03 | Electronic solver | Supported S/T/V/ERI, generalized eigensolver, RHF SCF including consistent final rebuild and convergence. | B02,B03,B04,B05,B06,B07,B08,B12,DQ2 |
| Q-D04 | Orbitals and density | Actual sampled orbital and electron-density fields, signed isosurfaces, orbital energy/occupancy, explicit grid/isovalue and export. | B02,B03,B04,B05,B06,B07,B08,B12,DQ3 |
| Q-D05 | SCF and energy results | Electronic/nuclear/total energy, convergence residuals and orbital table, validity and full traces. | B02,B03,B04,B05,B06,B07,B08,B12,DQ2,DQ4 |
| Q-D06 | Bond-length scan | Parameter sweep for H2 with explicit units, geometry per point, independent jobs and failure-aware curve. | B02,B03,B04,B05,B06,B07,B08,B12,DQ1,DQ4 |
| Q-D07 | Reference and replay | Matched PySCF/Psi4 references, basis/normalization, numerical gate and provenance, reproducible sample. | B02,B03,B04,B05,B06,B07,B08,B12,DQ5 |
| Q-D08 | Interpretation | HF and finite basis approximation, phase and electronic/total distinction, no unsupported excited/periodic methods. | B02,B03,B04,B05,B06,B07,B08,B12,DQ2,DQ3,DQ4 |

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
| /w/:wid/quantum/projects/:pid | ProjectTemplate | Input revisions, recipes, jobs, archive, duplicate and restore |
| /w/:wid/quantum/projects/:pid/structure | EditorTemplate | Import, coordinate/cell or nucleus editor, viewport, undo/redo, revision save |
| /w/:wid/quantum/projects/:pid/experiments/new | ExperimentTemplate | Template/model choice, validated forms, resource estimate, submit |
| /w/:wid/jobs | QueueTemplate | Cross-edition queue, filters, phase, cancel/retry, quotas |
| /w/:wid/quantum/runs/:aid | RunTemplate | Status, diagnostics, data, plot/viewport, provenance, export |
| /w/:wid/quantum/compare | CompareTemplate | Select compatible runs, charts/table and export |
| /w/:wid/quantum/studies/:sid | StudyTemplate | Domain-specific sweep/scan/defect research, per-attempt status and aggregate |
| /w/:wid/quantum/reference | ReferenceTemplate | Verified datasets/citations/fixtures, actual validation evidence |
| /w/:wid/settings | SettingsTemplate | Preferences, membership/quotas, privacy/retention, support |
| /docs, /about, /status | DocumentationLayout | Supported methods, tutorials, system status, version and credits |

Routes are proposal; generate type-safe TanStack Router manifest, handle route params/search schema; define auth route guards only for UX (server is actual authorization). Hiding unsupported model is not security. No external redirect from unvalidated returnTo.

| Domain workspace | Required UI | Interaction and state |
| --- | --- | --- |
| Molecule Lab | 3D nuclei, coordinates, charge/multiplicity, unit selector, distance/angle | Preview import, compute electron count, commit immutable revision, invalid spin/basis errors |
| Calculation Designer | Method/basis source, shell/AO/occupied count, SCF settings, estimate | Supported RHF options, unsupported basis/method rejected, explicit preview before submit |
| SCF Monitor | Actual iteration, energy/ΔE/density residual, warnings/phase and cancel | Indeterminate progress when unknown; terminal nonconverged distinct |
| Electronic Structure | 3D molecule, orbital energy/occupancy table, signed orbital surfaces, density and grid controls | Grid and isovalue visible, real data and phase legend; cancel/loading/fallback slices |
| Results | Electronic/nuclear/total energy, convergence and properties, reference validity | Exact source units and model/basis, comparable results only, partial trace separate |
| Bond Scan | Geometry at each requested distance, individual jobs, energy curve and table | Point selection opens real attempt; failed points gaps, no invented curve |

### 1.5 Design language

Professional scientific instrument rather than generic marketing/dashboard. Edition sapphire #285A9E (light), #86B4F4 (dark), neutral surfaces #F7F8FA and #171C24; data foreground prominent, restrained accent for primary action/selection. No unnecessary text/badges/ornaments. Semantic color always accompanied by label/icon; scientific legend independent from status. Actual contrast audited. Use native semantic HTML, system SF/Inter fallback, typography 12/14/16/20/28/36, tabular numeric values; spacing 4/8/12/16/24/32/48, radius 4/8/12, accessible focus ring. Tokens centralized. Mobile-responsive browser, no mobile native app.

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

Build **B-QChem**, a modular, CPU-first electronic-structure calculation engine written in Blood, with pure Blood reference kernels and carefully isolated native linear-algebra/integral backends. The initial scientific goal is to compute ground-state energies and orbitals for small molecules from the nonrelativistic Born–Oppenheimer electronic Hamiltonian, verify results against known analytical values and independent software, and conduct controlled quantum chemistry experiments.

This is computational quantum chemistry, not a quantum computer simulator: classical computers solve approximate electronic-structure equations. It is distinct from classical atomistic simulation; combining engines requires a well-defined model coupling, not simply passing classical potentials into an electronic solver.

#### 1.1 Research questions

| ID | Hypothesis or research question | Experiment |
|---|---|---|
| Q-H1 | Computed molecular energies and geometries depend systematically on the basis and electronic-correlation method. | H2, He, H2O, HF and small organic molecule validation; bond scans and basis convergence. |
| Q-H2 | Closed-shell Hartree–Fock misses important electron correlation, especially near bond dissociation. | H2 RHF vs UHF vs tiny-basis FCI; quantify error relative to same-basis FCI, not experimental binding alone. |
| Q-H3 | Numerical screening, direct integrals and alternative matrix backends trade accuracy against computational cost. | Sweep integral thresholds and basis sizes; measure energy residuals, memory and runtime. |
| Q-H4 | Enforced dimensions, charge/spin validation, deterministic state and explicit effects expose errors early. | Fault injection and matched Blood/reference implementations. |
| Q-H5 | Different optimization and convergence strategies affect cost and robustness of self-consistency. | Core guess vs damping/DIIS on curated molecular instances; report failure rate and final-state consistency. |

#### 1.2 Minimum viable scope

- Fixed nuclear geometry, isolated gas-phase systems, real Gaussian orbital basis.
- All-electron nonrelativistic restricted Hartree–Fock (RHF) for even-electron singlets; STO-3G and s/p Cartesian shells after reference validation.
- Nuclear repulsion, overlap, kinetic, nuclear attraction, electron-repulsion integrals (ERIs), generalized symmetric eigenproblem, SCF iteration and convergence diagnostics.
- Import molecular geometry and pinned basis data; return total/electronic/nuclear energy, density, orbitals, convergence history and reproducibility manifest.
- Analytical integral fixtures, PySCF and optional Psi4 differential verification, one complete energy scan.

**Post-MVP:** UHF, DIIS, larger basis and higher-angular-momentum integrals, MP2, finite-difference or analytical gradients, small FCI, electron-density grids, selected Kohn–Sham DFT, geometry optimization, periodic materials interfaces.

**Not in initial scope:** relativistic or spin–orbit Hamiltonians, effective-core potentials, excited-state spectra, transition-state searches, reaction kinetics, periodic solids, automated synthesis design, large-basis CCSD(T), real-time quantum dynamics, or production-scale biomolecular electronic structure. Add only with independent solver validation and explicit scientific scope.

---

### Original scientific reference: Quantum mechanical and mathematical specification (original §3)

#### 3.1 Domain and units

Structure has nuclei A with atomic numbers Z_A > 0 and positions R_A in bohr; electron count N_e = sum Z_A - charge. Reject coincident nuclei, unsupported elements, negative/impossible electron count, invalid multiplicity and nonfinite coordinates. RHF requires even N_e and multiplicity 1; a later UHF branch validates N_alpha=(N_e+M-1)/2 and N_beta=(N_e-M+1)/2 as nonnegative integers with enough orbitals. Exact spin eigenstate is not guaranteed by UHF.

Use atomic units throughout: electron mass, elementary charge and reduced Planck constant each unity in equations; energy hartree (E_h), length bohr (a0). Units and constants versions in provenance. Input Å conversion once at ingress; output eV/kJ mol^-1 only by explicit conversion. Nuclear positions fixed under the Born–Oppenheimer approximation. Born–Oppenheimer electronic total energy includes nuclear repulsion (but excludes nuclear kinetic and zero-point vibration unless separately calculated).

#### 3.2 Hamiltonian

For N electrons and fixed M nuclei in atomic units:

```text
H_e = -0.5 sum_i ∇_i^2
      - sum_i,A Z_A / |r_i - R_A|
      + sum_i<j 1 / |r_i-r_j|
E_nn = sum_A<B Z_A Z_B / |R_A-R_B|
E_total = E_electronic + E_nn
```

No empirical force field for this model. RHF approximates the ground state as a closed-shell determinant; electron correlation beyond exchange is absent. Exact solutions in a finite basis are different from complete-basis physical results.

#### 3.3 Basis functions and conventions

Represent primitive Cartesian Gaussian centered at A:

```text
g(r) = N (x-Ax)^l (y-Ay)^m (z-Az)^n exp[-alpha |r-A|^2]
chi_mu(r) = sum_p d_mu,p g_mu,p(r)
```

- Specify Cartesian shell ordering (for p: x,y,z) and whether representation is Cartesian or real spherical; d and higher shells differ between representations. Never compare dimensions without aligning order and normalization.
- Validate positive finite exponents, coefficients, angular momentum, element availability and shell-to-atom mapping.
- Normalize primitives then contractions consistently with imported coefficient convention. Test normalized self-overlap = 1. Use published basis data with exact source/version/hash and reference citation from Basis Set Exchange (BSE) [2]. Do not manually invent STO-3G coefficients.
- First support s shells to validate H/He and analytical formulas. Add p shells with a documented recurrence (e.g. Obara–Saika or McMurchie–Davidson) before water, first-row molecules. General contracted shells and angular momentum beyond p later.

#### 3.4 One-electron integrals

Define real AO matrices:
- S_mu,nu = integral chi_mu * chi_nu (overlap)
- T_mu,nu = integral chi_mu * (-0.5 ∇²) chi_nu (kinetic)
- V_mu,nu = integral chi_mu * (-sum_A Z_A / r_A) chi_nu (nuclear attraction)
- H_core = T + V.

For unnormalized two s primitives exponents a,b centers A,B, define p=a+b, mu=ab/p, P=(aA+bB)/p, K=exp[-mu |A-B|²]. Analytic reference:

```text
S_ab = (pi/p)^(3/2) K
T_ab = mu (3 - 2 mu |A-B|²) S_ab
V_ab,A_nuc = -Z_nuc (2 pi/p) K F0(p |P-A_nuc|²)
F0(t) = integral_0^1 exp(-t u²) du
F0(0)=1; for t>0, F0(t)=sqrt(pi) erf(sqrt(t))/(2sqrt(t))
```

Multiply primitive normalizations and contraction coefficients at the correct level. Test diagonal overlaps, translational/rotational invariance as appropriate, symmetry and limits. Implement stable Boys function near t=0 using series (F_m(t)=sum_k (-t)^k/[k!(2m+2k+1)]), intermediate and large t using validated routines/recurrences; test over logarithmic grid and compare high precision reference. No naive division at t=0.

#### 3.5 Two-electron repulsion integrals

Use chemists' ordering:

```text
(mu nu | lambda sigma) =
  integral integral chi_mu(r1) chi_nu(r1)
     [1/|r1-r2|] chi_lambda(r2) chi_sigma(r2) dr1 dr2
```

For four unnormalized s primitives a,b,c,d, p=a+b, q=c+d, centers P and Q from Gaussian products, prefactors K_ab and K_cd:

```text
(ab|cd) = 2 pi^(5/2) / (p q sqrt(p+q))
          * K_ab * K_cd * F0[(p q/(p+q)) |P-Q|²]
```

Extend to normalized contractions and p+ shells via recurrence. Real ERIs exhibit eightfold permutation symmetry. Baseline stores complete tensor only for very small N; add unique symmetric indexing, shell blocks and direct Fock accumulation. For packed pairs i>=j, ij=i(i+1)/2+j; use checked arithmetic; map pair-of-pairs similarly. Verify all permutations, identical results for dense/packed/direct provider, and Schwarz bound |(ij|kl)| <= sqrt((ij|ij)(kl|kl)). Screening threshold is explicit and measured against unscreened energies; default off during initial verification.

#### 3.6 RHF conventions and self-consistent field (SCF)

For spin-summed density P_mu,nu = 2 sum_i occupied C_mu,i C_nu,i (closed shell):

```text
J_mu,nu(P) = sum_lambda,sigma P_lambda,sigma (mu nu | lambda sigma)
K_mu,nu(P) = sum_lambda,sigma P_lambda,sigma (mu lambda | nu sigma)
F = H_core + J(P) - 0.5 K(P)
F C = S C epsilon
C^T S C = I
E_elec = 0.5 sum_mu,nu P_mu,nu (H_core_mu,nu + F_mu,nu)
E_total = E_elec + E_nn
```

Do not mix spin-summed P with per-spin coefficients. Count electrons by Tr(P S) = N_e, not Tr(P). For a converged pure RHF determinant P S P = 2P. Density damping may make intermediate density nonidempotent; apply strict determinant gate to final rebuilt density.

Orthogonalization: eigendecompose symmetric S=U diag(s) U^T. If s > tolerance, canonical rectangular X=U_kept diag(s_kept^-1/2); when full rank, symmetric S^-1/2 also possible. Reject significantly negative eigenvalues; discard near-dependent positive directions only under explicit tolerance and report rank loss; require remaining rank >= occupied count. Solve X^T F X = C' epsilon C'^T, then C=X C'. Check residuals in retained subspace and C^T S C. Do not explicitly invert matrices.

#### 3.7 SCF algorithm (language-neutral pseudocode)

```text
validate molecular geometry and basis
compute E_nn, S, T, V, H_core; build integral provider
X = canonical_orthogonalizer(S, overlap_threshold)
C0 = diagonalize_transformed(H_core, X)
P = occupied_density(C0, N_e/2)
E_previous = none

for iter in 1..max_iterations:
    F = build_fock(P)
    E = energy(P,F) + E_nn
    residual = F P S - S P F
    check finite values and symmetry
    F_trial = optional_DIIS_or_damping(F, residual, history)
    C_new = eigensolve(F_trial, X)
    P_raw = occupied_density(C_new, N_e/2)
    deltaP = RMS(P_raw - P)
    log(iter,E,deltaE,deltaP,residual_norm)
    if energy_change < e_tol and deltaP < p_tol and residual < r_tol:
        rebuild F_final from P_raw and recompute total energy
        confirm fixed-point residual + density + energy gates
        if all pass: return converged result with matched density/Fock/orbitals
    update P (optional damping)
    E_previous = E

return structured NonConverged with complete iteration trace
```

Iteration limit, tolerances, screening, level shifts and initial guess recorded. On final convergence diagonalize consistent F and recompute occupancy/density or verify mismatch within tolerances. DIIS uses residual inner products and constrained coefficient solve (sum c=1); cap history, reject singular/ill-conditioned system, restart or damp as documented. Convergence alone does not establish global minimum: compare multiple initial conditions and stability analysis where relevant; degeneracy means orbital vectors may differ by sign or rotations despite equivalent density.

#### 3.8 Later electronic methods

| Method | Implementation plan | Required validation and limits |
|---|---|---|
| UHF | Separate alpha/beta densities, F^alpha=H+J(Pa+Pb)-K(Pa), analogous beta. | H radical and controlled H2 dissociation; report <S²> and spin contamination, compare PySCF. |
| MP2 (closed shell) | Transform ERIs to canonical occupied-virtual MO blocks. E_corr=sum_ijab eri(ia,jb)[2 eri(ia,jb)-eri(ib,ja)]/(eps_i+eps_j-eps_a-eps_b). | Compare RMP2 same frozen core and basis; check small denominators/near degeneracy; not reliable for strong static correlation. |
| Tiny FCI | Enumerate fixed electron/spin-projection determinants, build Hamiltonian through Slater–Condon rules, diagonalize exact finite-basis problem. | H2/He tiny basis, independent same-basis FCI; budget combinatorial determinant dimension before allocation. |
| KS-DFT | Start with documented LDA, real-space atom-centered quadrature and XC energy/potential consistency, then GGA; optional audited libxc bridge. | Verify density integrates to N_e, quadrature/grid convergence, benchmark against identical functional/basis/grid. DFT is approximate; Kohn–Sham orbital energies are not generic excitation energies. |
| Geometry gradients | Central finite differences of converged total energies; then analytic gradients incl nuclear repulsion and Pulay terms for atom-centered basis. | Step sweep, translation invariance, independent analytical reference. |
| Geometry optimization | Trust region or line search, force convergence and energy convergence; reject nonconverged electronic points. | H2/H2O minima vs reference; finite-difference Hessian optional for minima confirmation. |
| Vibrations | Mass-weighted Hessian, translational/rotational modes, harmonic frequencies. | Compare methods/masses/geometry with reference, identify imaginary modes, no claim of exact observed spectra. |

Classical force fields and periodic DFT are not interchangeable. Carbon/oxide/etc. solids need periodic boundary conditions, basis/pseudopotentials, k-point sampling, reciprocal-space electrostatics and separate validation; use external established periodic engine initially. For gemstone absorption, electronic excited-state physics and appropriate impurity/spin/periodic treatment required.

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

**Quantum atomic composition:**
| Component ID | Level/name | Data and intent | Required states/check |
|---|---|---|---|
| DS-DQ01 | molecule ChargeSpinField | raw charge/multiplicity/electron count → onChange | odd RHF/invalid geometry/spin errors |
| DS-DQ02 | organism MoleculeEditor | nuclei/revision/units/selection → edit/import/measure | invalid, conflict, 2D/table keyboard fallback |
| DS-DQ03 | organism BasisMethodForm | verified shells, AO count/source/hash, thresholds → preflight | unsupported d or method rejects, no implicit basis replacement |
| DS-DQ04 | organism SCFMonitor | actual iter/E/ΔE/residual/outcome → cancel/retry | no fabricated completion percentage; failed/nonconverged traces |
| DS-DQ05 | molecule OrbitalSelector/IsovalueField | actual orbital index/energy/occupation/grid/unit → selection/isovalue | phase legend, no field during unconverged run, limits |
| DS-DQ06 | organism ElectronicFieldViewport | real sampled grid/mesh/geometry → view/select/slice | exact ref values, signed orbital vs density, WebGL fallback |
| DS-DQ07 | organism EnergyResults / BondScan | converged components, trace and geometry-point runs → compare/export | failed scan point gap, no inferred optical claims |
| DS-DQ08 | pages QuantumEditor/Designer/Run/Scan | edition route, actual query and intents | refresh/reconnect/roles, all real data and states |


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

### DQ1 — Molecule/basis domain adapter
MoleculeProject, MolecularGeometry (persistent nucleus IDs, atomic numbers, canonical bohr coordinates), ElectronicState (charge, multiplicity/electron count), BasisSnapshot (source/version/representation/ordered shells/digest), CalculationRecipe, ParameterScan. Draft may invalid; submit verified immutable revision. XYZ explicit units, preserve original. Validate coincident nuclei, species, electron count, RHF even-electron singlet and AO dimension, nonfinite data. Curated BSE subset with citations/license where redistributable; otherwise explicit authorized uploaded import and pinned hash. Capability manifest only tested elements/shells/methods; no automatic basis substitution or fetching, no silently omitted shells.

### DQ2 — Electronic structure worker and numerical protocol
Actions validate, estimate, run, verify, compute-field. Phase BasisBuild → Integrals → Orthogonalize → SCFIterate → FinalConsistency → Commit. Real current iteration/residual and optional max-iteration limit labeled, no fabricated percent to convergence. Poll cancellation between blocks/iterations and bounded backend calls. Follow original spin-summed density/chemist ERI equations and final consistent density/Fock rebuild. Use independent energy/RMS/commutator criteria; nonconverged structured terminal trace not accepted scientific energy. Memory preflight includes ERI storage, matrices, native scratch and DIIS; no allocation above budget, capped supported AO basis if direct provider not ready. Record rank reduction, DIIS restarts, basis representation, order and initial guess. R1 CPU baseline; optimized only after reference parity. Unsupported UHF/MP2/DFT disabled by engine, not just UI.

### DQ3 — Electronic field and visualization
Blood computes orbital ψ_i(r)=sum_mu C_mu,i χ_mu(r) and spin-summed density ρ(r)=sum_mu,nu P_mu,nu χ_mu(r)χ_nu(r) on explicit Cartesian bohr grid. Require converged density/coefficient snapshot and basis ordering. Field job inputs result digest, orbital ID or density, grid origin/axes/dimensions/spacing/precision; computed artifact metadata and cache key include all. Check size; validate grid samples against independent reference, orbital sign alignment and degenerate subspace treatment, density integration over refined grid/box vs electron count. Density units electrons/bohr³, orbital amplitude bohr^(-3/2). Explicit errors for negative density beyond tolerance, not unreported clipping. Render vetted isosurface/marching-cubes library off UI thread, real grid plus isovalue. Positive/negative orbital phase distinct labeled colors; density single nonnegative scale. Change isovalue rerenders view, not electronic energy. Distinguish display-inferred geometric bonds (not computed bond order). Selected atom and orbital IDs, phase, method/basis/grid metadata, axes, legends and screenshot with quantities. 2D slices and table on WebGL failure, all analysis still available.

### DQ4 — Results and scan orchestration
Engine returns E_elec/E_nn/E_total, density and occupation/electron-count/orthogonality/SCF diagnostics, orbital energies and supported properties with units. GUI no enthalpy/band-gap/excitation inference. SCF charts actual iterations, residual log axis zero policy and failure state. Relative energies specify reference. H2 scan creates immutable geometry per requested distance and unit, per-point capability/budget, queue/attempt, failure gaps. No interpolation treated as computed. Compare same-basis/same-model energies under matched geometry; distinct method labels on intentionally varied models, not mistaken “numerical error”. Orbital sign/rotation arbitrary, compare densities/subspaces where appropriate. Export exact raw matrices/order and metadata. R1 only verified RHF, no unimplemented arbitrary molecular optimization/spectra.

### DQ5 — Reference and scientific status
Analytical Gaussian primitive/integral/eigen fixtures and matched PySCF RHF H2/He/H2O/HF only after supports validated, secondary Psi4 where feasible. Verify AO order/normalization, charge/spin, geometry/basis version, ERI threshold and converged status. Grid probes independent. Reference harness dev-only, not installed solver. Cite BSE/published basis version, license and exact digest. Scope explicitly gas-phase, fixed nuclei, nonrelativistic, closed-shell HF lacks electron correlation, finite basis; no model-validity claim from engine exit.

### B13 — Optional browser WASM research lane (not R1)

Blood targets wasm32-unknown-unknown and wasm32-wasip1 with linking prerequisites [W1]. Freestanding code examples are not full interactive simulation proof. If a future local-first browser mode is desired, compile a minimal pure numerical slice to freestanding WASM and run inside dedicated Web Worker, explicit ABI typed buffers/version/allocator/dispose, chunk steps/cancel via messages, feature-test WebAssembly/SIMD and measured memory; no WASI filesystem/network assumption in browser. Compare forces/energies/SCF to native baseline and independent reference incl. Safari/Chromium/Firefox. Browser storage IndexedDB/OPFS only by explicit user consent, quota/error handling; no server sync assumption. Avoid SharedArrayBuffer/threading until cross-origin isolation/security validated, and no WebGPU assumption. Do not make fallback to JS physics. Do not enable WASM UI until scientific gates, performance, cancellation, memory and data integrity pass. Native Linux remains authoritative R1 path.

### B14 — Atomic component-driven quality and functional test tooling

Storybook stories for DS IDs with minimal/normal/max content, invalid/error/loading/disabled/readonly/partial/stale/offline, light/dark, narrow 360px and wide 1440px. Play interaction tests keyboard/blur/focus; component-level axe checks plus manual VoiceOver/keyboard (automated check not certification). Design token snapshot, test contrast; screenshot diff with declared tolerance, review scientific labels/units/data separately. Vitest pure selectors/reducer tests no global clock/network; property tests for immutability, result/error transitions and duplicate/out-of-order events; boundary lint imports and generated schema drift. API contract tests real PostgreSQL/object store + staged worker; mock only renderer isolated component tests. Playwright real Chromium/Firefox/WebKit with actual backend and compute image, browser refresh/deep link/Back/logout/disconnect/slow network, role isolation and downloads, phone/tablet/desktop responsive, WebGL failure. Actual Safari manual screen reader and graphics check on M4. Performance profiling with explicit network/server budgets. Tests prove valid output and failure, not just visible widgets. DS stories, fixture IDs and acceptance artifacts versioned.

### B15 — Requirements traceability and complete functional architecture governance

Requirements S/D → F capability → B technical module/atomic DS IDs → story → API/schema/route → unit/property/contract/integration/E2E → evidence tied to deployed commit, worker image and scientific reference. Require one source of truth for capability manifest; CI rejects orphan requirement, missing component test, stale schemas, unsupported GUI control and missing evidence. Feature update requires ADR and tests before production. Acceptance results JSON status pass/fail/not-run/not-applicable, actual observed vs target, trace_id, browser/server/engine versions, artifact digest. Data release not valid merely because HTTP 200 or screenshot. Product scope future additions validated before enable.

### Retained scientific technical contracts and computational design

> Historical scientific-engine sections: installation, CLI, native Mac and memory figures are developer/reference guidance, not end-user installation. The hosted Linux worker and web architecture above are normative for R1. Original package/tree names are logical engine internals, not the application repo.

### Original scientific reference: Platform, dependencies and shared architecture (original §2)

Blood was early pre-alpha as of the checked v0.0.26 release [1]; known compiler and ownership gaps apply. Pin compiler revision, verify actual release APIs, and benchmark on M4 rather than relying on performance claims. No GPU requirement; Apple Metal support is not assumed.

#### 2.1 Mac setup and capability spike

```sh
xcode-select --install
curl -fsSL https://blood-lang.org/install.sh -o /tmp/blood-install.sh
# Review official installer, then execute if satisfied.
sh /tmp/blood-install.sh
export PATH="$HOME/.blood/bin:$PATH"
blood --version
blood guide language
blood guide ownership
blood guide effects
blood guide testing
blood guide ffi
blood new bqchem
cd bqchem
blood check
blood test
blood lint
blood build --release
```

Create native ARM64 probes for f64, contiguous array storage, bounds/memory checks, exp/sqrt and erf or validated replacement, symmetric matrix eigenanalysis, file parser, deterministic sums and allocation errors. Compare floating-point results to independently computed fixtures. Verify compiler version, FFI availability, package-manifest syntax, local math facilities, and native linking on the actual machine. Fallback to pure Blood or isolated subprocess reference if C ABI support is blocked.

#### 2.2 Logical source tree

```text
molecular-science/
  workspace.blood
  core/
    units/ vector/ matrix/ random/ numerics/ stats/
    contracts/ errors/ provenance/ io/ testkit/
  materials/                  # companion engine
  quantum/
    domain/                   # nuclei, electrons, charge, spin, basis, geometry
    basis/                    # BSE parsing, Cartesian shells and normalization
    integrals/
      primitive/              # analytic s Gaussian baseline, Boys function
      one_electron/           # S, T, V
      two_electron/           # ERI engine and providers
      screening/              # thresholds and shell-pair bounds
    algebra/                  # eigensolver, orthogonalization, linear solves
    scf/                      # RHF, initial guesses, residuals, convergence
    correlation/              # later MP2 and tiny FCI
    dft/                      # later quadrature, XC, KS-SCF
    properties/               # dipoles, density, populations, grids
    gradients/                # finite difference, then analytical
    optimize/                 # geometry optimization
    jobs/                     # config, execution, provenance, checkpoint
    adapters/                 # optional C ABI libraries or reference backend
  apps/bqchem/
  reference/pyscf/
  reference/psi4/
  fixtures/                   # geometry, basis, integrals, reference values
  research/experiments/
  tools/                      # Python analysis, reference runners, validation
  docs/adr/
  runs/
```

Layout is logical, not asserting valid Blood manifest syntax. Use actual package conventions and pinned toolchain. Dependency rule: core <- domain/basis <- integrals/algebra <- SCF <- correlation/properties/gradients <- jobs/CLI. Reference Python runner is independent; the pure Blood path must never silently route science calculations through PySCF.

#### 2.3 Shared numerical core contract

Same core as B-Mat; do not fork implementations. Units convert at boundaries; internal f64, contiguous row-major matrices with shape/stride and explicit ownership; checked allocation sizes; norms/compensated sums; seeded explicit RNG for tests; tolerance helpers; error taxonomy; schema and provenance; deterministic serial baseline. Quantum tensor interfaces additionally define index convention, symmetry, block layout, memory cap and backend.

Define spec-level interfaces before language code:

```text
Geometry = nuclei[{atomic_number, position_bohr}], molecular_charge, multiplicity
BasisSet = source, version, hash, representation, ordered_shells
IntegralProvider: overlap(), kinetic(), attraction(), eri_block(i,j,k,l)
MatrixBackend: symmetric_eigh(A), matmul(A,B), solve(A,b)
ScfSolver: solve(domain, integral_provider, matrix_backend, options) -> ScfResult
EnergyModel: evaluate(geometry, model_options) -> EnergyResult
```

These are pseudocode contracts, not compiled Blood. Use typed errors for invalid shapes, singular overlap, unsupported shells, nonfinite arithmetic, invalid electron count/spin, nonconvergence, budget exceeded, FFI and I/O. Separate nonconverged diagnostic results from valid scientific result.

#### 2.4 Ownership and effects

- Geometry and normalized basis definitions immutable through a single-point job.
- Each integral provider owns reusable scratch buffers; no borrowed pointer escapes; thread-local scratch for parallelism.
- SCF workspace owns Fock, orthogonalizer, density matrices, orbitals and DIIS history; convergence snapshots immutable.
- External services (filesystem/clock/process output) injected at CLI/reference boundaries; inner numerical iteration has no hidden I/O.
- Canonical serial loops define reproducible accumulation order. Parallel blocks may use stable deterministic reduction or explicit fast-mode metadata.
- Foreign library adapter checks input layout, alignment, shape, integer ABI width, return status, real symmetry, lifecycle and output finiteness. If using Apple Accelerate, test C shim and BLAS/LAPACK row/column-major conversion via known matrices; avoid guessing symbol/ABI details.
- Native backends are opt-in and individually validated; keep baseline reference (small matrices, simple matrix multiplication and tested symmetric solver). If no suitable eigensolver exists, implement a small-scale symmetric Jacobi baseline with residual tests before optimizing.

#### 2.5 Pipeline

```mermaid
flowchart TD
  A[Geometry + charge + multiplicity] --> B[Validate domain]
  C[Versioned basis data] --> D[Build normalized basis]
  B --> D
  D --> E[One- and two-electron integrals]
  E --> F[Orthogonalize overlap]
  F --> G[Initial density]
  G --> H[Fock formation]
  H --> I[Diagonalize and occupy]
  I --> J[Update density and evaluate energy/residuals]
  J --> K{Converged?}
  K -->|No, budget remains| H
  K -->|Yes| L[Properties and result]
  K -->|No, limit reached| M[Nonconverged diagnostic]
  L --> N[Provenance and verification artifacts]
```

---

### Original scientific reference: Data, public interfaces and provenance (original §4)

#### 4.1 Proposed CLI (implementation target)

```sh
bqchem validate --config h2-rhf.json
bqchem energy --config h2-rhf.json --out runs/Q001/r01
bqchem scan --config h2-bond-scan.json --out runs/Q002
bqchem inspect --run runs/Q001/r01
bqchem verify --suite rhf-minimal
bqchem benchmark --suite integral-scaling --backend pure
# Later stages:
bqchem optimize --config water.json
bqchem export-density --run runs/Q001/r01
```

#### 4.2 Example config (initial H2 reference calculation)

```json
{
  "schema_version": "1.0",
  "run_id": "Q001-h2",
  "geometry": {
    "length_unit": "angstrom",
    "atoms": [{"element": "H", "xyz": [0,0,-0.37]}, {"element": "H", "xyz": [0,0,0.37]}],
    "charge": 0,
    "multiplicity": 1
  },
  "basis": {"name": "sto-3g", "representation": "cartesian", "source": "BSE", "version": "<pinned-version>", "sha256": "<actual-basis-file-digest>"},
  "method": "rhf",
  "scf": {"guess": "core", "energy_tol_hartree": 1e-10, "density_rms_tol": 1e-8, "residual_tol": 1e-8, "max_iterations": 100, "damping": 0.0, "diis": false},
  "integrals": {"provider": "blood_analytic", "screening_threshold": 0.0},
  "algebra": {"backend": "pure", "overlap_eigenvalue_threshold": 1e-8},
  "execution": {"reproducible": true, "threads": 1, "memory_budget_mib": 4096}
}
```

Placeholders deliberately require real basis artifact hash and version; validation rejects placeholders for actual research runs. Do not normalize input silently or change molecular charge/basis name after failure.

#### 4.3 Run artifacts

```text
runs/<run-id>/
  input.json
  geometry.xyz
  basis.json                 # normalized source artifact or hash + immutable location
  provenance.json            # compiler, git, backend, constants, units, hardware, hash
  status.json                # validated/running/converged/nonconverged/failed
  integrals.meta.json        # shapes, ordering, screening, convention
  scf_iterations.csv         # iter,E,deltaE,density_rms,residual,DIIS state
  energy.json                # E_nuc, E_elec, E_total; E_corr if applicable; units
  orbitals.bin               # ordered coefficients and energies + schema
  density.bin                # basis ordering and units
  properties.json            # only implemented and validated properties
  checkpoint.bin             # optional, explicit compatibility checks
  diagnostics.jsonl
  validation.json
  summary.md
```

Matrices/tensors must be self-describing (magic/schema, dtype, dimensions, layout, endianness, checksums). Export coefficients with basis definition; orbital phase arbitrary, degenerate subspace rotations acceptable. Comparison should use densities/occupied subspaces and energies, not raw coefficient element equality. For dipoles, declare origin (important for charged molecules), sign and conversion. For population schemes, name Mulliken/Löwdin and their basis dependence; don't interpret as uniquely physical atomic charges.

#### 4.4 Reference adapter and golden files

Use PySCF [3] as the primary external reference and Psi4 [4] as independent secondary checks where available. Python runner pins environment, symmetry settings, units, charge, spin (PySCF spin=N_alpha-N_beta), Cartesian/spherical choice, basis source, SCF tolerance, init guess, integral threshold, density fitting off for exact comparison. Run on identical geometries. Save raw reference energies, arrays and metadata separately; document AO reorder maps. Reference files are fixtures, not hardcoded expected values in solver. Record reference engine and integral provider; using same library in both engines limits independence.

For example, reference runner should construct molecule from the explicit saved geometry and basis, configure RHF convergence, check convergence flag, export matrices and energy components. Do not compare a converged Blood approximate model to a different basis or DFT method. BSE [2] supplies pinned basis data; verify license and cite source papers with published results.

---

### Original scientific reference: Computation and memory planning for M4 / 24 GB (original §7)

Start with 4 GiB per process memory cap, serial reference mode, 1–4 threads for profiling. Reserve memory for OS and reference processes; run large benchmarks sequentially. Exact size thresholds must be enforced by checked arithmetic.

Dense double-precision full ERI tensor costs 8*N^4 bytes (N = number of spatial AO basis functions):

| AO basis functions | Dense ERI alone (approx.) |
|---:|---:|
| 32 | 8 MiB |
| 64 | 128 MiB |
| 100 | 763 MiB |
| 128 | 2 GiB |
| 150 | 3.77 GiB |
| 200 | 11.92 GiB |

Actual memory includes matrices, scratch, reference outputs, eigensolver, DIIS history, tensor transforms and allocator overhead; these are not safe maximum basis counts. Packed eightfold symmetry reduces storage toward N^4/8 elements for large N, but indexing and scratch still cost memory. Standard dense Fock construction is O(N^4), diagonalization O(N^3), conventional MP2 transformation/cost up to O(N^5) with appropriate algorithm; small FCI determinant count grows combinatorially (choose(N_orb,N_alpha)*choose(N_orb,N_beta) for fixed spin projection). Never attempt unbounded dense FCI. Allocate only if conservative sum of all live buffers fits configured cap; if not, select explicit allowed block/direct method or reject request. Density fitting and direct SCF are later optimizations, not assumed available.

Use scalar f64 first. Fast-math, lowered precision, screened approximations and parallel reductions require separate accuracy studies. For Apple Accelerate or other native library, report backend version/thread config; test native ABI. Do not count GPU unified memory as independent extra capacity.

---

### Original scientific reference: Integration contract with materials engine (original §9)

Both engines share units, geometry serialization, numerical kernels, testkit and provenance. Keep classical force-field energy and electronic energy separate and tagged. Quantum computes an energy at a frozen molecular geometry; a later validated gradient adapter can deliver forces F_A = -dE/dR_A including nuclear and basis dependence. Only after gradient validation may quantum drive small-scale ab initio MD. Classical force field must not be added to electronic terms for the same interactions without an explicitly defined and validated hybrid scheme (e.g., QM/MM partition, boundary, electrostatics and double-counting correction).

Unified experiment manifest records engine, model, input structure hash, units, backend, reference data, state, sampling/numerical settings and result provenance. Use the same analysis/reporting conventions but different acceptance metrics.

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
id: Q-ST-001
requires: [Q-S03, Q-S04, Q-D02, Q-S20]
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

Each stable requirement links technical component, observable behavior and evidence. Status NOT RUN; actual deployed browser/service/worker required. Existing scientific acceptance gates preserved. All Q-S and Q-D requirements plus domain and cross-cutting blocks below must be passed for advertised R1. Component and feature gates mapped by ID. No relevant NOT RUN, and no mock-only substitute.

| Requirement | Subject | Blueprint | Acceptance | Test/evidence ID | Status |
| --- | --- | --- | --- | --- | --- |
| Q-S01 | Project lifecycle | B06,B07,B10 | In authorized browser create project, refresh and sign out/in, duplicate/archive/restore; distinct IDs and saved revisions/run links survive; other workspace denied. | Q-E2E/project_lifecycle | NOT RUN |
| Q-S02 | Structure import/edit | B02,B03,B04,B07,B12 | Upload valid fixture and malformed cases; preview geometry exact, invalid no revision; undo/redo and revision conflict verified. | Q-E2E/import_edit | NOT RUN |
| Q-S03 | Experiment designer | B02,B03,B04,B12 | Starter without CLI; invalid combination prevented server AND UI; corrected preview hash equals Blood config. | Q-E2E/configure | NOT RUN |
| Q-S04 | Persistent job lifecycle | B04,B05,B06,B07 | Queue two, close browser, reconnect; cancel one and induce worker failure, new retry attempt, reject incompatible resume and stale lease. | Q-E2E/job_lifecycle | NOT RUN |
| Q-S05 | Live science status | B02,B04,B09 | Real fixture, disconnect/reconnect and navigate; seq reconciled, no fabricated progress, actual terminal outcome. | Q-E2E/live_monitor | NOT RUN |
| Q-S06 | Scientific visualization | B02,B08,B14 | Known actual geometry and values match fixtures, labels/units correct, keyboard, WebGL lost and table/projection fallback. | Q-E2E/visual_truth | NOT RUN |
| Q-S07 | Results/compare/export | B02,B07,B08 | Two compatible plus incompatible; charts match raw artifact, invalid comparison block/explain, partial label and download checksums. | Q-E2E/compare_export | NOT RUN |
| Q-S08 | Reproducibility | B05,B07,B08 | Repeat starter on same validated engine, defined scientific tolerance; verify private downloaded bundle/replay seeds/config/hashes; altered config distinct. | Q-E2E/reproduce | NOT RUN |
| Q-S09 | Durability | B06,B07,B09 | Inject interruption at upload, finalize, DB commit and lease release; reconcile no false success; migrate and restore exact refs/hashes. | Q-E2E/crash_migrate | NOT RUN |
| Q-S10 | Accessibility | B02,B08,B14 | Primary create/import/run/export via keyboard, manual screen reader and responsive/zoom tests, fallback data and legend. | Q-QA/accessibility | NOT RUN |
| Q-S11 | Privacy and network behavior | B07,B09,B10 | Inspect network/logs: no unexpected tracking or credentials/data leak; offline shows honest stale state and cannot submit until reconnect; download remains local. | Q-QA/privacy_network | NOT RUN |
| Q-S12 | Security/budgets | B04,B05,B06,B07,B10 | Reject malicious archive/URI/frame/config and resource excess; test actual cgroup, no other tenant data or access. | Q-SEC/negative_suite | NOT RUN |
| Q-S13 | Performance | B01,B05,B08,B09,B11 | A01-A05/A15/A25 observed budgets and correctness, save raw repeats with browser, network and server hardware. | Q-PERF/baseline | NOT RUN |
| Q-S14 | Onboarding and documentation | B02,B08,B11 | At least 4/5 observed users complete authenticated web starter and export with docs only, identify model and unit limits. | Q-UX/usability | NOT RUN |
| Q-S15 | Web deployment | B01,B10,B11 | On fresh Chromium/Firefox/WebKit plus Safari M4, visit staging HTTPS, authorize and actual run/export without native client/compiler; verify deep link TLS. | Q-REL/web_deploy | NOT RUN |
| Q-S16 | Migration and rollback | B06,B07,B11 | Upgrade prior candidate keeping projects and pinned running attempts; test migration failure, restore and compatible rollback, no silent rewrite. | Q-REL/upgrade_rollback | NOT RUN |
| Q-S17 | Scientific integrity | B04,B08,B12 | Pass and deliberately failed scientific fixture: UI/export accurate units/validity; failed not accepted; unvalidated model forbidden API. | Q-SCI/validity | NOT RUN |
| Q-S18 | Support and observability | B05,B08,B10,B11 | Induce worker/API failure, support bundle contains build/run/error no private structure/path/session/URL default, recovery runbook tested. | Q-OPS/diagnostics | NOT RUN |
| Q-S19 | Atomic/component design | B02,B14 | Every DS ID has typed props, story and interaction/a11y/visual check at responsive sizes, no lower→higher dependency, all route pages real data. | Q-DS/component_catalog | NOT RUN |
| Q-S20 | Authentication/authorization | B04,B06,B10 | Two workspaces and three roles; IDOR/CSRF/token expiry/revocation checked across API, download, SSE, cache; no cross-tenant metadata or mutation. | Q-SEC/tenancy | NOT RUN |
| Q-S21 | Reconnect and routing | B02,B04,B09 | Live job browser reload/back/deep link, network cut and replay, stale visible until recovered; no duplicated submit or false completion. | Q-E2E/reconnect | NOT RUN |
| Q-S22 | Admission and compute quotas | B05,B06,B07,B10 | Concurrent submission above cap, rate 429 and actual CPU/RSS/disk enforcement; expired leases reclaim reservations, no orphan. | Q-OPS/quotas | NOT RUN |
| Q-S23 | Hosted operations | B07,B10,B11 | Stage exact images and TLS, service failure health/alert, restore actual DB/object referential integrity within target RPO/RTO, compatible rollback. | Q-REL/service_recovery | NOT RUN |
| Q-S24 | Functional architecture | B03,B14,B15 | Deep-freeze same input gives same output; generated property tests; no render effects, correct typed error branch and injected shell; lint dependency boundaries. | Q-ARCH/functional_core | NOT RUN |
| Q-D01 | Molecule laboratory | B02,B03,B04,B05,B06,B07,B08,B12,DQ1 | H2/water geometry canonical bohr, correct electron count, measurements and IDs; reject coincident nuclei and unsupported charge/spin. | Q-QC/geometry | NOT RUN |
| Q-D02 | Basis and method designer | B02,B03,B04,B05,B06,B07,B08,B12,DQ1,DQ2 | H2 RHF valid, odd electron RHF invalid, unsupported d shells and placeholder/poisoned basis rejected; count/hash match reference. | Q-QC/basis | NOT RUN |
| Q-D03 | Electronic solver | B02,B03,B04,B05,B06,B07,B08,B12,DQ2 | Q-G01–09 for R1 pass; force iteration limit -> nonconverged; no accepted energy. | Q-QC/rhf | NOT RUN |
| Q-D04 | Orbitals and density | B02,B03,B04,B05,B06,B07,B08,B12,DQ3 | Compare grid to reference/sign alignment, density integration and orbital view real; isovalue changes visual mesh not SCF result; fallback slices/table. | Q-QC/fields | NOT RUN |
| Q-D05 | SCF and energy results | B02,B03,B04,B05,B06,B07,B08,B12,DQ2,DQ4 | Actual SCF traces, energy decomposition and residual compared; failed/nonconverged output never accepted, trace inspectable. | Q-QC/diagnostics | NOT RUN |
| Q-D06 | Bond-length scan | B02,B03,B04,B05,B06,B07,B08,B12,DQ1,DQ4 | Run five points; geometry/digests match; deliberate failed point is gap, no fake interpolation; output each config and convergence. | Q-QC/scan | NOT RUN |
| Q-D07 | Reference and replay | B02,B03,B04,B05,B06,B07,B08,B12,DQ5 | H2/He/water as supported match Q-G07; incompatible basis detected, licensed exact input/basis data/hash, references and replay. | Q-QC/reference | NOT RUN |
| Q-D08 | Interpretation | B02,B03,B04,B05,B06,B07,B08,B12,DQ2,DQ3,DQ4 | User identifies method, basis, units, phase and convergence warning; unsupported method absent, failed point cannot claim valid result. | Q-QC/interpretation | NOT RUN |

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
| A15 | S13/domain | H2 and H2O RHF/STO-3G each proposed <=10s and <=1 GiB worker RSS; 5-point scan <=60s; 64³ field grid <=10s and <=512 MiB extra memory; use actual isolated Linux host and browser graphics baseline. |
| A16 | S15/S23 B11 | release image/lockfile/SDK digests, license and reference data rights, SBOM and secret scan, staging readiness, no leaked signing credentials |
| A21 | S19/B02/B14 | every shared DS-A/M/O/T/P and domain DS-D ID has component contract, Storybook tested variants + keyboard/a11y, visual review, mapped page and no forbidden layer imports |
| A22 | S24/B03/B15 | pure funcs reproducible repeated deep-frozen inputs, draft reducer semantics, injected ports, result/error branches, property/contract checks; no render-side mutation |
| A23 | S20/B06/B10 | two independent workspaces + owner/editor/viewer tests all API/object/export/SSE routes; no data/metadata leaks or altered cross-tenant run |
| A24 | S21/B04/B09 | refresh/back/deep link, 30s network loss, duplicate/reordered events and SSE replay through Caddy, stale badge, correct resumed status; no duplicate execution |
| A25 | S22/B05–B07 | load profile (proposed 10 authenticated users, queue cap 20, 2 worker slots sized by actual VPS); API metadata p95 <=300ms server-side, quota 429 graceful, no process escape; report CPU/RSS/queue wait |
| A26 | S23/B11 | disaster drill restores DB+objects within proposed RPO24h/RTO4h, rollback safe schema and attempt pins, alerts/health ready and no stale success |

| Gate | Trace | Pass criterion |
|---|---|---|
| Q-A17 | Q-D04 / DQ3 | H2 orbital/density grid reference at matched origin/spacing/order; sign-align orbital, scaled max error <=1e-6 on well-conditioned fixture, density tolerance 1e-6; integrated density within 1% of N_e after refinement study, actual bounds/units visible. |
| Q-A18 | Q-D04 / DQ3 | Actual selected orbital signed lobes and density isosurface match sampled array; changing isovalue recomputes mesh not SCF; slices/table fallback. |
| Q-A19 | Q-D05 / DQ2,DQ4 | E_total = E_elec + E_nn within 1e-10 hartree on fixture; accepted final residual, failed convergence not valid energy. |
| Q-A20 | Q-D06 / DQ4 | Five bond lengths exact unit-converted, per-point hashes, reference energies and convergence; failed point gap, no fabricated interpolation. |

**Applicable scientific gates:** Original Q-G01–Q-G10 and Q-G14 for supported R1; Q-G13 if resume exposed; Q-G11/12 deferred; E-Q01, RHF-only E-Q02, E-Q04/E-Q05 pilot, Q-A17–20 required. Future methods disabled.

### 4.3 Original verification and experimental research programs

### Original scientific reference: Verification and scientific acceptance (original §5)

#### 5.1 Initial gates

Thresholds are proposed engineering targets for well-conditioned small molecules in f64. Not measured; preregister and record any changes. Use absolute/relative tolerance with scale-aware residuals. For energy use hartree, not loose percent error near cancellation.

| Gate | Test fixture | Initial pass criterion |
|---|---|---|
| Q-G01 | Domain/units | Known conversion roundtrip; invalid charge/spin, positions, basis or shells rejected |
| Q-G02 | One primitive | Normalized overlap within 1e-12 of 1; analytical s-pair S,T,V match reference to 1e-10 absolute or 1e-9 relative |
| Q-G03 | Boys function | Known t=0, derivative relation dF_m/dt=-F_(m+1) and independent high precision samples; target 1e-10 relative where well-scaled |
| Q-G04 | ERI | Eightfold symmetry, Schwarz bound, analytical ssss agreement and reference blocks within 1e-9 absolute/relative scaled tolerance |
| Q-G05 | Matrix backend | Symmetric eigenpairs residual norm <=1e-10 scaled, orthogonality check <=1e-10 on small well-conditioned matrices |
| Q-G06 | SCF consistency | Tr(P S) error <=1e-8; final density idempotency and Fock commutator residual <=1e-8 scaled; converged energies recompute consistently |
| Q-G07 | RHF benchmark | H2/He then H2O/HF (after p shells supported) same-geometry same-basis total energy within 1e-7 E_h of independent converged PySCF reference |
| Q-G08 | Geometric invariance | Translation and atom-order permutation preserve total energy within acceptance tolerance; rigid rotation with complete angular shells |
| Q-G09 | Nonconvergence | Max-iteration and singular cases produce explicit nonconverged/error diagnostics, not scientific success |
| Q-G10 | Direct/screened parity | Dense vs direct unscreened within 1e-8 E_h on fixtures; screened energy error bounded by measured tolerance, not assumed |
| Q-G11 | UHF/MP2/FCI (later) | Same-basis independent benchmark; UHF spin/energy checks, MP2 error <=1e-6 E_h well-conditioned, FCI <=1e-7 E_h tiny basis |
| Q-G12 | Geometry gradients (later) | Reference force components and central-difference step convergence; proposed 1e-4 E_h/a0 absolute after matched config |
| Q-G13 | Restart/replay | Same scalar backend and build restart preserves numerical iteration state; cross-backend comparisons tolerance-based |
| Q-G14 | Memory/fault handling | Conservative preflight prevents oversized tensor; malformed basis/NaN/library failure caught without bogus converged output |

For numerical unit tests, use independently derived analytic s primitives, high-precision quadrature and simple symmetric matrices. For physical model validation, use reference data or benchmark molecules with methods clearly matched. Do not treat agreement with PySCF as experimental validation of the approximation.

#### 5.2 Test and verification strategy

- Unit: normalization, overlap/kinetic/attraction and ERI terms, index conversion, basis shell parsing, eigenvalue decomposition, occupation count and nuclear repulsion.
- Property tests: permutation symmetry, translation, basis-order covariance, matrices symmetric within numerical tolerance, finite outputs, conservation of electrons.
- Differential tests: pure Blood vs library integral blocks, dense vs packed/direct SCF, exact vs screened, PySCF final density/energy.
- Metamorphic tests: repeat same workflow, translate geometry, change atom order, replace basis ordering; compare observable equality.
- Model checking of finite job states: validation, allocation preflight, running, restart, converged/nonconverged, output commits and cancellation. This cannot certify continuous quantum equations.
- Mutation tests: wrong exchange factor, missing E_nn, wrong occupied count, swapped ERI index, incorrect normalization, omitted unit conversion, false converged status, incorrect basis ordering; tests must detect.
- Numerical convergence: basis size, integral threshold, SCF tolerance and grid size (DFT later); distinguish error due to approximation from implementation errors.

---

### Original scientific reference: Scientific experiment suite (original §6)

#### E-Q01 — Analytical-to-ab-initio validation ladder

Start with H atom integral fixtures (not RHF single-electron total energy); He closed-shell single-center s basis; H2 closed-shell two-center; then H2O and HF after p shells. Add CH4 and NH3 only as supported basis shells are validated. Use explicitly saved geometries and BSE versions. Compare each S/T/V/ERI matrix, E_nn, E_elec, E_total and density residual with independent reference. Record all failures and error distributions. Deliver analytical verification tables and same-basis reference residual figures.

#### E-Q02 — H2 dissociation and electron correlation

Calculate isolated H2 at separations 0.5–3.0 Å initially (e.g. 0.1 Å grid), add dense points around minimum; extend separation only with convergence and state tracking. Evaluate RHF in STO-3G, then larger compatible basis; UHF and tiny FCI after verified implementations, optional MP2 away from near-degeneracy. At each geometry store energy, convergence residual, occupation, spin contamination for UHF and method difference relative to same-basis FCI; compare with PySCF. Use spin-specific atomic fragment energies when estimating dissociation. Keep basis-set superposition and finite-basis errors distinct; optional counterpoise for applicable fragment calculations. HF may qualitatively fail stretched H2 and MP2 can diverge; these are scientific limitations, not automatically implementation defects.

Outputs: total energy vs bond length, method-difference curve, equilibrium distance estimate with grid/optimization uncertainty, dissociation behavior and solver-failure table. Do not call these electronic energy differences measured enthalpies; thermal and zero-point corrections absent.

#### E-Q03 — Basis-set convergence and molecular geometry

Small set: He, H2, H2O, HF and CH4 once angular momentum and basis support permit. Compare STO-3G -> compatible split-valence -> polarized basis (e.g. 6-31G and 6-31G(d), requiring d-shell support) -> selected correlation-consistent sequence only after support. Use same geometry and method when comparing energy, then optionally separately optimize. Record number of basis functions, electron count, total energy, dipole (validated), runtime and peak RSS. Compare reference values for each same basis. Larger basis is not guaranteed monotonic across nonnested families; distinguish numerical convergence from basis completeness and method accuracy.

#### E-Q04 — SCF method and convergence strategy

Curate molecules/geometries from supported domain and difficult-but-benign cases. Cross core guess, damping, DIIS (after implementation), overlap cutoff and convergence tolerances. Compare iterations, convergence/failure rate, wall time, final energy accuracy and electronic state. Multiple initial guesses may reach different self-consistent solutions; validate state identity, not only iteration count. Preregister benchmark list and limit; report failed runs rather than discard.

#### E-Q05 — Integral and memory scaling

Select molecular systems/basis sequences yielding N_basis ~8,16,32,64,100,128 where supported; synthetic positive data only for backend microbenchmarks, never for chemistry claims. Compare complete tensor, packed, shell blocks/direct (screening off), then screened direct. Separate one-/two-electron integrals, Fock build, eigensolve, SCF and total runtime; peak RSS tensor estimates, numerical errors and screening statistics. Benchmark ≥10 repeats after warmup with randomized/alternating order. Compare pure Blood and optional C/native linear algebra backend; independent equivalent Rust/C++ kernels where feasible. Record precision, BLAS threads, CPU and build settings. Do not interpret Python front-end overhead as numerical engine performance.

#### E-Q06 — Molecular charge distribution (later)

Compute electron density and dipole across validated H2O/HF/CH4 cases. Compare density grids and integrated electron counts against PySCF, report grid truncation/resolution and basis effects. Verify molecular symmetry and origin conventions, and report density differences between methods. Use this as a bridge toward molecular properties, not a claim of experimentally measured charge transfer.

#### E-Q07 — Interface to materials (advanced)

For a chosen stable crystalline material, begin with finite, documented clusters solely as toy models of local coordination. Compare cluster size, termination/charge/spin choices and basis/model sensitivity. Use a separate established periodic electronic-structure tool as the scientific reference for solids. If studying corundum or ruby/sapphire impurity centers, explicitly model charge balance, spin state, periodicity and electronic excitations before interpreting optical properties. Ground-state gas-phase RHF alone cannot predict gemstone color or bulk band gaps.

#### E-Q08 — Language and numerical reliability

Compare Blood and reference implementations using fixed kernel and state-machine specs. Inject shape mismatch, wrong charge/spin, mislabeled units, Fock-factor error, missing E_nn, NaN, near-linear dependency, premature convergence and external backend error. Record detection stage, test mutation kill fraction, reproducibility, diagnostics and overhead. Test incremental check/test timing separately from scientific runtime; no blanket conclusion on Blood safety from a small suite.

#### 6.1 Final research evidence

Publish methods, equations/conventions, geometry and basis source hashes, hardware, compiler/tool versions, numerical settings, raw integrals for small fixtures, CSV iteration traces, convergence figures, same-basis energy errors, timing/memory scaling and failures. Use confidence intervals for repeated performance benchmarks, convergence studies for deterministic numerical error, and literature/experimental comparison only when method and observables justify it. Do not report statistical confidence intervals on deterministic energies merely because runs were repeated.

---

### Original scientific reference: Development plan (original §8)

| Phase | Estimated time | Deliverable | Exit gate |
|---|---|---|---|
| Q0 | Week 1 | Shared core, Blood capability spike, units, geometry/basis schemas and Python reference harness | Native build, validated dimensions and version pin, Q-G01 |
| Q1 | Weeks 2–3 | Primitive s Gaussians, Boys function, normalized s contractions, one-electron integrals | Q-G02–03 |
| Q2 | Weeks 4–5 | ssss ERIs, tensor layout, symmetric eigensolver, orthogonalization | Q-G04–05 |
| Q3 | Weeks 6–7 | RHF SCF, CLI, He/H2 single-point, convergence and failure gates | Q-G06–07 (s-basis subset), Q-G09, E-Q01 initial |
| Q4 | Weeks 8–10 | p-shell recurrence, molecular basis import, H2O/HF validation, DIIS | Full Q-G07 for supported fixtures, Q-G08, E-Q04 pilot |
| Q5 | Weeks 11–12 | Direct/packed integrals, screening, memory budget, benchmark suite | Q-G10/14, E-Q05 preliminary |
| Q6 | Weeks 13–16 | UHF, tiny FCI; H2 dissociation | Q-G11 part, E-Q02 method study |
| Q7 | Later | d+ shells, RMP2, properties, gradients and geometry optimization | Q-G11–12 and E-Q03/06 |
| Q8 | Later research | Selected DFT, density fitting and validated periodic external interface | Independent method-specific V&V, no claim of bulk accuracy before validation |

Estimates assume experienced implementation and existing reference libraries. Pure angular-integral recurrence, numerical stabilization and pre-alpha compiler work may extend timelines substantially.

#### 8.1 Development principles for code agents

- [ ] Read pinned Blood official skill and guides; inspect available standard math and package APIs first.
- [ ] Use specification-driven and contract-driven tests for units, shapes, atomic basis conventions, tensor indices and SCF.
- [ ] Build smallest vertical slice first: H2 s basis and independently verified energy.
- [ ] Every algorithm starts with readable pure reference, then optimized path with differential tests.
- [ ] No fake converged results, placeholder integrals or hardcoded reference energy in solver.
- [ ] Record exact formulas and density convention near kernel. Use dimensioned quantities and explicit errors.
- [ ] Record ADRs for basis data, matrix layout, integral convention, orthogonalization, backend, convergence and screening.
- [ ] Execute official `blood test`, `blood check`, `blood lint`, `blood build --release` after confirming pinned CLI flags.
- [ ] Save reference comparisons, failures, configs, logs and performance data as versioned scientific artifacts.
- [ ] Never assume a method solves a target physically when the underlying approximation is inadequate.

#### 8.2 Risks and mitigations

| Risk | Mitigation |
|---|---|
| Compiler/stdlib instability | Version pin, capability smoke tests, minimal API use, isolate FFI |
| Integral normalization and ordering bugs | Analytic primitive cases, AO ordering metadata, reference matrices |
| Ill-conditioned overlap/eigensolver | Eigenvalue/rank diagnostics, validated orthogonalizer, residual gates |
| False SCF convergence/wrong electronic state | Multiple explicit residuals, consistent final rebuild, reference and stability checks |
| Tensor memory explosion | Checked estimates, direct/packed blocks, budget cap |
| Numerical screening error | Compare threshold sweep with unscreened path; include in metadata |
| Correlation/method failure | Use tiny FCI comparisons near degeneracy, report RHF/UHF/MP2 limitations |
| Overclaiming materials predictions | Distinguish isolated molecule/cluster from periodic bulk, ground state from excited state |
| Reference dependence | Use independent reference engine and analytical checks, avoid common-backend circular validation |

---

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

### Original scientific reference: Source and reference resources (original §10)

1. Blood repository and releases: https://github.com/anomalyco/blood ; https://github.com/anomalyco/blood/releases ; FFI: https://github.com/anomalyco/blood/blob/dev/docs/guide/ffi.md ; verification: https://github.com/anomalyco/blood/blob/dev/docs/guide/testing.md . Development-branch guide must be checked against pinned release.
2. Basis Set Exchange: https://www.basissetexchange.org/ ; BSE library/docs https://molssi-bse.github.io/basis_set_exchange/index.html .
3. PySCF SCF methods and implementation reference: https://pyscf.org/user/scf .
4. Psi4 Hartree–Fock documentation: https://psi4.github.io/psi4docs/master/scf.html .
5. PySCF MP2 and density-fitting reference: https://pyscf.org/user/mp.html .
6. Reference texts for derivation/implementation: Szabo & Ostlund, *Modern Quantum Chemistry*; Helgaker, Jørgensen & Olsen, *Molecular Electronic-Structure Theory*. Obtain and cite the edition actually used.
7. McMurchie & Davidson (1978), “One- and two-electron integrals over Cartesian Gaussian functions”; Obara & Saika (1986), “Efficient recursive computation of molecular integrals over Cartesian Gaussian functions.” Choose one recurrence and verify its equations against the original paper before coding.

**Design disclosure:** CPU-first scope, chosen names, numerical tolerances, memory caps, benchmark workloads, basis priority and delivery dates are proposed by the author. No code, compiler capability probe, quantum calculation or benchmark was executed. This specification does not establish correctness or accuracy until the validation gates pass.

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
