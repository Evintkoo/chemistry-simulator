# Quantum Engine Implementation Plan

Part 1: the plan for `packages/quantum-engine` (`qc.*`), `apps/bqchem-cli` (binary `bqchem`), the PySCF reference harness and the pilots E-Q01, E-Q02 (RHF only), E-Q04, E-Q05. Part 2: test specification.
Read [the program plan](2026-12-30-00-program.md) first. It wins over this file. This plan runs in wave 1, at the same time as plans 02, 04 and 05, and waits only for plan 01.

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development or superpowers:executing-plans to run this plan task by task. Steps use `- [ ]` checkboxes.

**Goal:** A native Blood closed-shell RHF engine for H to Ne in STO-3G and 6-31G whose integrals, energies and fields match analytic formulas and PySCF within the frozen thresholds.

**Architecture:** Numerical modules (basis, Boys, McMurchie-Davidson integrals, Jacobi, SCF, grid) whose only outside effects go through the run context. Cancellation, progress events and diagnostics go through one value passed down the call chain, `mut ctx: qc.job.Ctx` (the same pattern as `mat.run`: a `core.cancel.Poll` and an optional `core.protocol.Emitter`). The CLI and worker decode `config.json`, call the pure modules and write artifacts. A developer-only Python harness in a Linux container produces the Boys and PySCF reference numbers; users never run it.

**Tech Stack:** Blood 0.0.27, `pkg/blas` (`blas.Ref`), `blood-core`; harness Python 3.13 (plan 01's pinned `python:3.13-slim`), PySCF 2.15.1, mpmath, locked by `uv.lock` (versions as looked up 2026-12-30).

**Spec:** `docs/specs/BLOOD_QUANTUM_CHEMISTRY_ENGINE_BLUEPRINT.md`: 1.6 (original 1 and 3), B05, DQ1 to DQ5, original 2, 4, 5, 6, 7, 8; gates Q-G01 to Q-G10, Q-G14; engine side of Q-A17 and Q-A19.

**Status:** 📋 PLANNED

## What the operator does

1. Confirms the preflight gate below (about 5 minutes once plan 01 is merged).
2. Hands this plan to an agent.
3. At the end, reads `release/evidence/03/gates.json` (target: 15 minutes) and runs `bqchem energy --config fixtures/analytic/quantum/h2-sto3g.json --out /tmp/h2` (target: under 10 s).
4. Approves the merge of `plan/03`.

## Logging and debugging

The program plan's rules apply. As for `bmat`: worker stdout carries only C2, logs are JSON lines on stderr, solver detail goes to the `diagnostics.jsonl` artifact. Both carry `ts`, `level`, `event` and the fields below. No coordinates, paths, file names or raw error text; failures carry `code` and `fingerprint`.

| Event | Level | Where | Fields | Rate |
|---|---|---|---|---|
| `qc.run_start` | info | stderr | action, n_atoms, config_sha256 prefix | 1 |
| `qc.run_end` | info | stderr | outcome, iterations, wall_ms | 1 |
| `qc.error` | error | stderr | code, fingerprint, step | at most 1 |
| `qc.basis_built` | info | diagnostics | n_ao, n_occ | 1 (basis name and digest are in the config) |
| `qc.memory_preflight` | info | diagnostics | estimate_bytes, budget_bytes | 1 |
| `qc.integrals_done` | info | diagnostics | unique_quartets, skipped_quartets, threshold, wall_ms | 1 |
| `qc.overlap_rank` | info | diagnostics | n_ao, rank, smallest_eigenvalue | 1 |
| `qc.scf_iteration` | info | diagnostics | iter, e_total, delta_e, delta_p, residual, diis_size | 1 per iteration; `metrics` event at most 5/s |
| `qc.diis_drop` | warn | diagnostics, protocol `warning` | history_size, drops | per drop |
| `qc.final_check` | info | diagnostics | delta_e, delta_p, residual, trace_error, idempotency_error, passed | per attempt |
| `qc.phase` | debug | stderr | literal step name | only with `--log-level debug` on the CLI; the scheduler never passes it |

`step` is one of `validate, basis_build, integrals, orthogonalize, scf_iterate, final_consistency, compute_field, commit`; the same strings are the C2 `phase` values, plus `cancelling`. Size cap: at most 4 MiB of diagnostics per run (`max_iterations` <= 1000). There is no alerting (program). Runbook: read `qc.error.step` and `code`; for `nonconverged` read the last 10 `qc.scf_iteration` lines, then retry with `diis: true` or `damping: 0.3`; for `input_integrity` restage the scf artifacts. Every event has a test in `apps/bqchem-cli/src/log_tests.blood`.

## Scope

In: RHF single points; S, T, V, ERI (dense, packed, direct); Cartesian s and p shells; H to Ne; STO-3G and 6-31G; density and orbital fields; CLI and worker; reference harness; four pilots.
Out (program D15, D16): UHF, MP2, FCI, DFT, gradients, d shells, geometry optimization, resume (Q-G13), threads above 1, FFI backends. The worker rejects them with `unsupported_model`; the CLI lists no such option.
Standalone rule: `bqchem` needs only its config file and input directory. This plan starts no dev stack and uses no database.
Paths: this plan edits only what the program's ownership table gives plan 03. The basis catalog and BSE source files (D20), `tools/{build,heavy,check_mirror,trace}.py`, `workspace.blood` and `architecture/` belong to plan 01 and are read only.

## Stack and versions

Program table applies. Added here:

| Item | Pin |
|---|---|
| Harness image | `reference/pyscf/Dockerfile` (D5), developer-only, on the `python` image digest that plan 01 records in `architecture/versions.json` `images`. `--platform linux/amd64` |
| PySCF | 2.15.1 |
| mpmath, numpy | exact versions frozen in `reference/pyscf/uv.lock` at first lock |
| Basis data | plan 01's `packages/domain-core/data/bse/{sto-3g,6-31g}.json` and `data/basis-catalog.json` (D20), Z = 1..10 |
| Blood builds | `BLOOD_CPU=generic` (D25) |

## Gaps this plan closes

- No eigensolver, Boys function or Gaussian integral code exists in Blood 0.0.27 std or `pkg/`.
- The blueprint names a p-shell recurrence but does not write it out; it is written once in Tasks 5 to 7.
- The blueprint does not say how a worker detects altered basis data; plan 01's pinned files are compiled in (Task 3).
- The blueprint's "series near zero, other method for large t" is fixed to two branches with a stated switch point (Task 4).

## Consumes from blood-core

All of `core.*` comes from plan 01, including the bohr and hartree constants. All items are `pub`. This plan changes no core file.

| Module | Signatures |
|---|---|
| `core.errors` | `enum SimError { InvalidShape{at:str}, InvalidUnits{at:str}, InvalidCell{at:str}, OverlappingAtoms{a:u64,b:u64}, NonFinite{at:str,step:u64}, BudgetExceeded{need:u64,limit:u64}, IncompatibleCheckpoint{at:str}, UnsupportedModel{at:str}, InvalidElectronicState{at:str}, SingularOverlap{at:str}, ConfigDigestMismatch, InputIntegrity{at:str}, Io{at:str} }`; `SimError.code(e) -> core.protocol.ErrorCode`; `SimError.worker_error(e) -> core.protocol.WorkerError`; `from_bsar(e: core.arrayio.BsarError) -> SimError`; `from_io(e: std.sys.IoError) -> SimError` |
| `core.testkit` | `close(a: f64, b: f64, atol: f64, rtol: f64) -> bool`; `max_abs(xs: [f64]) -> f64`; `close_scaled(got: [f64], want: [f64], atol: f64, rtol: f64) -> bool` |
| `core.units` | `enum UnitSystem { LjReduced, Atomic }`; `parse(s: str) -> UnitSystem fails { SimError }`; `pub const BOHR_IN_ANGSTROM: f64 = 0.529177210903`; `pub const HARTREE_J: f64`; `angstrom_to_bohr(x: f64) -> f64`, `bohr_to_angstrom(x: f64) -> f64`. The constants are the only definitions (D18); `qc.*` works in bohr and hartree and converts nothing |
| `core.vec3` | `struct Vec3 { x, y, z: f64 }` (Copy) with `add, sub, scale(k), dot, norm2, norm, is_finite` |
| `core.matrix` | `checked_mul(a, b) -> u64 fails { SimError }`, `checked_add`; `struct Matrix { priv rows, priv cols, pub data: Vec<f64> }`; `Matrix.new(rows, cols, max_len: u64) -> Matrix fails { SimError }`; `Matrix.from_vec(rows, cols, move data) -> Matrix fails { SimError }`; `rows()`, `cols()`, `get(i,j)`, `set(mut m, i, j, v)`, `row(i) -> [f64]`, `transpose()`, `is_finite()` |
| `core.sums` | `struct Sum { hi, lo: f64 }`; `Sum.zero()`, `add(mut s, x)`, `value(s) -> f64`; `total(xs) -> f64` |
| `core.random` | `Stream.open(seed: u64, stream: u64)`, `open_unit(mut s) -> f64`, `TEST: u64 = 100` (tests only) |
| `core.runconfig` | `read_verified(path: str, expected_hex: Option<str>, max_bytes: u64) -> Vec<u8> needs { std.sys.Fs } fails { SimError }`; `header(bytes) -> Header { schema_version, edition, action, units, seed } fails { SimError }` |
| `core.cancel` | `struct Poll`; `Poll.new(in_dir: str, interval_ns: u64)`, `Poll.never()`, `requested(mut p) -> bool needs { std.sys.Fs }` |
| `core.manifest` | `struct Scalar { name: str, value: f64, units: str }`; `summary_json(scalars: [Scalar], thermo_columns: [str], trace_columns: [str]) -> str fails { SimError }`; `validity(o: core.protocol.Outcome) -> str`; `put_array(out_dir, file, kind, move bytes: Vec<u8>) -> core.protocol.Artifact needs { std.sys.Fs } fails { SimError }`; `put_file` (same shape); `read_verified(dir: str, expected_sha256: str) -> core.protocol.Manifest needs { std.sys.Fs } fails { SimError }`; `read_artifact(dir: str, a: core.protocol.Artifact) -> Vec<u8> needs { std.sys.Fs } fails { SimError }` (a digest or length mismatch in `read_verified` or `read_artifact` is `InputIntegrity`; a failed file operation is `Io`) |
| `core.protocol` types | `InputRef { name, path, sha256 }`, `Request`, `Outcome { Succeeded, Nonconverged, Failed, Cancelled }`, `ErrorCode`, `WorkerError`, `EngineId { name, version, git, blood_version, target }`, `Artifact { name, kind, path, sha256, bytes, dtype, shape, units }`, `Manifest { schema, engine, config_sha256, inputs, seed: Option<u64>, backend, threads, outcome, validity, artifacts, summary_json, limitations }` |
| `core.protocol` calls | `Emitter.new(job_id, attempt_id)`; `phase(mut e, phase: str, progress: Option<f64>)`, `metrics(mut e, step: u64, total: Option<u64>, values: Map<str, f64>)`, `warning(mut e, code: str, message: str)`, `terminal(mut e, outcome, error: Option<WorkerError>, manifest_sha256: Option<str>)`, each `needs { std.sys.Stdio } fails { ProtocolError, std.sys.IoError }`; `parse_request(line: [u8]) -> Request`; `read_requests() -> Vec<Request>`; `emit_capabilities(request_id: str, engine_version: str, features: Vec<str>)`; `write_manifest(out_dir, m: Manifest) -> str needs { std.sys.Fs } fails { std.sys.IoError }`; `sha256_hex(data: [u8]) -> str` |
| `core.arrayio` | `encode_f64(name, units, shape: [u64], data: [f64]) -> Vec<u8> fails { BsarError }`; `decode_f64(bytes) -> (Header, Vec<f64>) fails { BsarError }`; `read_header(bytes) -> (Header, u64) fails { BsarError }`; `write_atomic(dir, name, bytes: Vec<u8>) needs { std.sys.Fs } fails { std.sys.IoError }` |

## Alternatives considered

| Alternative | Why not |
|---|---|
| Obara-Saika or Rys quadrature | Program D12: one McMurchie-Davidson recurrence serves S, T, V and ERI and is simpler to verify |
| Boys by the alternating Taylor series `sum (-x)^k/(k!(2m+2k+1))` | Cancels badly beyond x of about 10; the positive-term series has no cancellation |
| Boys by a precomputed grid with interpolation | Needs a generated table and a second error budget; speed is not needed at 64 AOs |
| Symmetric `S^-1/2` orthogonalization | Fails for near-dependent bases; canonical handles rank loss and reports it |
| libcint through FFI | No FFI in engine code (program Global Constraints) |
| Packed Fock build with degeneracy factors | Easy to get wrong; packed storage is read by a plain four-index loop, direct scatters distinct permutations |

## Risks

| Risk | Handling | Pinned by test |
|---|---|---|
| Wrong recurrence sign or index in MD | p integrals checked against derivatives of the analytic s formulas, then PySCF | `p_integrals_match_s_derivatives`, `one_electron_matches_pyscf` |
| Boys loses accuracy near the switch | mpmath fixture brackets x = 35 | `boys_matches_mpmath` |
| Exchange factor or index convention | analytic H2 energy and PySCF energy | `h2_energy_closed_form`, `energies_match_pyscf` |
| AO order differs from PySCF, energy still agrees | compare matrices for tilted H2O, not only energy | `one_electron_matches_pyscf` |
| Unit constants differ (PySCF uses its own bohr) | harness passes bohr only | `reference_inputs_are_bohr` |
| Engine basis differs from what the platform embeds | `bqchem basis` rebuilt from the BSE files and compared with the catalog | `test_basis_output_equals_catalog` |
| False convergence | final rebuild gates on a fresh Fock matrix | `max_iterations_one_is_nonconverged` |
| Direct provider too slow at 64 AOs | primitive pair table built once; measured in E-Q05 | `e_q05_records_every_size` |
| DIIS near-singular B | drop oldest, record | `diis_identical_errors_is_singular` |

## Coverage and hard-to-reach code

Program "Coverage and test quality" applies. Counted: every `.blood` file under `packages/quantum-engine/src` and `apps/bqchem-cli/src` (generated `basis_data.blood` and `build_info.blood` hold constants only), `tools/qc_*.py`, and `reference/pyscf/{boys,cases,run}.py`.

| Files | Measured by |
|---|---|
| Blood | `tools/bcov` (plan 10 part A), over `blood test` and over `dist/bin/<target>/bqchem` as started by `worker_tests` and the Python tests |
| `tools/qc_*.py` | `coverage.py` with branches and subprocesses |
| `reference/pyscf` | `coverage run --branch` around `pytest` inside the harness container, then `coverage json` with paths relative to `/repo`, written to `$BSTUDIO_COVERAGE_DIR/pyscf/coverage.json` by a `coverage` step of that name in `reference/pyscf/ci.steps.json`; `tools/tests/test_qc_harness.py` (marked `heavy`) starts it, so `ci.py coverage --plan 03` includes it |

| Hard to reach | How the test gets there |
|---|---|
| Final-gate and convergence failures | pure `qc.scf.converged` and `final_gates`, each criterion failing alone |
| Non-finite value inside SCF | pure `qc.scf.finite_check` |
| DIIS drop warning (no fixture molecule drops at the normal limit) | pure `qc.scf.report_drops` with captured stdout, and `scf_reports_drops`: H2O with `diis_max_coefficient` 0.5 (an `Options` field, 1e4 in every real run, not in the config) ends converged with `diis_drops > 0` and as many `qc.diis_drop` warnings |
| Jacobi sweep limit, huge `theta` | `symmetric_limited(a, 0)`; pure `rotation` |
| Cancel checks inside loops | `Ctx.checks` counts the calls; tests assert the exact count per kernel |
| Budget exactly met | pure `qc.memory.fits` |
| Emitter failure in `Ctx` | emitter that already sent its terminal line; worker spawned with stdout closed |
| Read and write errors | artifact path that is a directory; `--out` that is a file |
| macOS and Linux RSS units | pure `rss_bytes(value, platform)` |
| Pilot, gate and mutation tool branches | pure verdict functions, plus runs on small case lists and a tiny temporary Blood package |

Critical files for the mutation check (`tools/mutate.py`): `boys, hermite, oneint, eri, eigen, orth, fock, diis, scf, grid, domain, basis, memory, job` (`.blood`), `apps/bqchem-cli/src/{config,artifacts,worker}.blood`, `tools/qc_gates.py`, `tools/qc_experiments.py`. Expected rows in `specs/coverage/03.yaml`: none, apart from mutants proven equivalent.

## Requirements

- **QFR-01** The engine MUST reject, with the C2 code shown: odd or non-positive electron count, multiplicity other than 1 (`invalid_electronic_state`); nuclei closer than 0.1 bohr (`overlapping_atoms`); non-finite numbers (`non_finite`); empty atom list or duplicate id (`invalid_shape`); `units` other than `atomic` (`invalid_units`); Z above 10, unknown basis, altered shell data, method other than `rhf` (`unsupported_model`); more than 64 AOs (`budget_exceeded`).
- **QFR-02** Basis data MUST come from the pinned BSE files; `basis.name`, `version`, `source` and `sha256` MUST equal the pinned ones, and every element in `basis.shells` MUST carry exactly its pinned shell list (same count, order, `l` and bits). `bqchem basis` output, written as RFC 8785 bytes, MUST equal the plan 01 catalog byte for byte (D20).
- **QFR-03** AO order MUST be: atoms in structure order; per atom shells stably sorted by l; p as x, y, z.
- **QFR-04** S, T, V, ERI MUST use chemists' order and satisfy the analytic s formulas to T_S_ANALYTIC (self-overlap 1e-12).
- **QFR-05** The engine MUST provide `dense`, `packed` and `direct` ERI providers that agree to T_DIRECT unscreened; screening MUST be off when the threshold is 0. A config MUST NOT ask for a screening threshold outside 0 to 1e-8, which keeps every accepted energy within 1e-7 Eh of the unscreened one.
- **QFR-06** A converged result MUST pass, on a Fock matrix rebuilt from the returned density: `|dE| < energy_tol`, `RMS(dP) < density_rms_tol`, residual `< residual_tol`, `|Tr(PS) - N_e| <= T_SCF`, `||PSP - 2P||_F / max(1, ||P||_F) <= T_SCF`.
- **QFR-07** A run that reaches `max_iterations` MUST end `nonconverged` with validity `partial` and no `e_total` or `e_electronic` in the summary.
- **QFR-08** Memory MUST be estimated with checked arithmetic and compared to `memory_budget_mib` before any integral or matrix allocation.
- **QFR-09** A field job MUST accept only an `accepted` scf manifest whose artifact digests, nuclei and overlap match its own config; a tampered or mismatched input MUST fail `input_integrity`.
- **QFR-10** `bqchem worker` MUST implement C2 and C3, verify the config digest before parsing, acknowledge cancel within 1 s and stop within 5 s (T_CANCEL).
- **QNFR-01** H2 and H2O STO-3G runs MUST finish in 10 s and 1 GiB; a 64^3 field in 10 s and 512 MiB extra (T_QC_WALL).
- **QNFR-02** Two runs of one config with one binary MUST give byte-identical `.bsar` files.

`specs/requirements/03.yaml` (written in Task 17, read by plan 01's `trace.py`) maps the program IDs this plan proves to tests; the workflow half of each Q-D row is plan 08's.

| ID | Tests |
|---|---|
| Q-D01 | `electron_count`, `coincident_rejected`, `odd_electron_rejected` |
| Q-D02 | `ao_counts`, `poisoned_basis_rejected`, `z11_rejected`, `test_basis_output_equals_catalog` |
| Q-D03 | `converged_gates_hold`, `energies_match_pyscf`, `max_iterations_one_is_nonconverged` |
| Q-D04 | `field_matches_pyscf`, `density_integral_refines` |
| Q-D05 | `manifest_energy_adds_up`, `iteration_records_match_trace`, `nonconverged_summary_has_no_energy` |
| Q-D06 | `test_e_q02_has_all_points` |
| Q-D07 | `energies_match_pyscf`, `two_runs_bitwise_equal`, `test_basis_output_equals_catalog` |
| Q-D08 | `decode_rejects`, `nonconverged_summary_has_no_energy` |

## Acceptance: hypotheses and proofs

Evidence before the run: On 2026-12-30 the Task 3 to 10 formulas were implemented verbatim in a throwaway numpy script: Boys values matched mpmath to 7e-16 relative for m = 0..8, H2 at 1.4 bohr gave -1.116714 Eh (published -1.1167), and H2O STO-3G matched a published value to 2.6e-8 Eh. This checks the formulas, not any Blood code.

Thresholds come from the program table (T_S_ANALYTIC, T_BOYS, T_ERI, T_EIG, T_SCF, T_PYSCF, T_DIRECT, T_FIELD, T_QC_WALL, T_CANCEL). "Scaled" means `|a-b| <= T * max(1, |b|)`. Added: **T_INV** = 1e-8 Eh (invariance). **T_SCREEN** = measured once: ten times the largest `|E(screen 1e-10) - E(0)|` over the E-Q05 cases, floor 1e-10 Eh, committed in `tools/experiments/qc/budgets.yaml`; it is then asserted only on cases outside the E-Q05 set: H2O, NH3, and a water dimer (two copies of the H2O case 12 bohr apart, 6-31G, 26 AOs). The dimer MUST report `skipped > 0`, because its oxygen cores have no overlap; without that the check proves nothing and fails.

| ID | Hypothesis | Experiment and observable | Falsified if | Independent of engine code |
|---|---|---|---|---|
| H1 | s integrals are correct | analytic S, T, V, ssss formulas written in the test | any case over T_S_ANALYTIC | yes, analytic |
| H2 | Boys values are correct | 50-digit mpmath fixture, m 0..8, x 0..200 | relative error over T_BOYS | yes, mpmath |
| H3 | p integrals are correct | finite-difference derivatives of the analytic s formulas; PySCF matrices | derivative check over 1e-8 scaled or PySCF over T_ERI | first yes, second relies on PySCF (libcint) |
| H4 | Eigensolver is correct | analytic tridiagonal spectrum, residual and orthogonality | over T_EIG | yes, analytic |
| H5 | SCF results are self-consistent | gates of QFR-06 recomputed by the test from the artifacts | any gate over T_SCF | yes, recomputed |
| H6 | Energies match PySCF | 12 fixtures of Task 2 | any `|dE| > T_PYSCF` | relies on PySCF |
| H7 | Energy is invariant | translate, rotate, permute atoms | change over T_INV | yes |
| H8 | Providers agree | dense, packed, direct, screened | over T_DIRECT, or screened H2O (6-31G), NH3 (STO-3G) or the water dimer (6-31G) over the T_SCREEN frozen from E-Q05, or the dimer skips no quartet | yes, differential |
| H9 | Failures never look like success | fault matrix below | any row gives another status | yes |
| H10 | Fields are correct | PySCF AO values on grid; grid integral | scaled max error over T_FIELD, or integral off by more than 1% | relies on PySCF for values; integral is analytic (N_e) |
| H11 | Budgets hold | timed runs, 10 repeats; cancel test | T_QC_WALL or T_CANCEL exceeded | yes |

| Given | When | Then | Req | Test |
|---|---|---|---|---|
| H2 STO-3G at 1.4 bohr | `bqchem energy` | `accepted`, `e_total = e_electronic + e_nuclear` within 1e-10 (Q-A19) | QFR-06 | `manifest_energy_adds_up` |
| H2 with charge 1 | run | `invalid_electronic_state`, no artifacts | QFR-01 | `odd_electron_rejected` |
| one exponent changed, or one shell dropped, in config | run | `unsupported_model` | QFR-02 | `poisoned_basis_rejected` |
| `max_iterations: 1` | worker run | outcome `nonconverged`, validity `partial` | QFR-07 | `worker_nonconverged_partial` |
| accepted H2 scf | field job | grid matches reference (Q-A17) | QFR-09 | `field_matches_pyscf` |
| scf of a translated H2 | field job with untranslated config | `input_integrity`, no field | QFR-09 | `field_rejects_foreign_scf` |
| dense 64 AO, 128 MiB budget | run | `budget_exceeded` before integrals | QFR-08 | `preflight_rejects_dense_64` |

### Fault-injection matrix

Each row edits exactly one input of a passing case. Worker exit code is 0 whenever a terminal line is written; CLI `energy` exit code is shown (as `bmat`: a `nonconverged` or `cancelled` manifest exits 0).

| ID | One change | Phase | Status / code | CLI exit |
|---|---|---|---|---|
| F1 | `scf.max_iterations: 1` (H2O) | scf_iterate | `nonconverged`, validity `partial` | 0 |
| F2 | `charge: 1` (H2) | validate | `failed` `invalid_electronic_state` | 1 |
| F3 | second H moved onto the first | validate | `failed` `overlapping_atoms` | 1 |
| F4 | one basis exponent times 1.000001 | validate | `failed` `unsupported_model` | 1 |
| F5 | `memory_budget_mib: 16` | validate | `failed` `budget_exceeded` | 1 |
| F6 | `overlap_eigenvalue_threshold: 0.5` (He2 at 0.5 bohr) | orthogonalize | `failed` `singular_overlap` | 1 |
| F7 | one config byte after hashing (program F8) | validate | `failed` `config_digest_mismatch` | n/a |
| F8 | `cancel` file present | scf_iterate or integrals | `cancelled` | n/a |
| F9 | one byte of input `density.bsar` flipped | validate | `failed` `input_integrity` | 1 |
| F10 | atom Z set to 11 | validate | `failed` `unsupported_model` | 1 |

## Execution contract: one shot, nothing left open

The program contract applies. Specific to this plan:
- By-design limits (reported as BLOCKED in evidence, ticketed by plan 09's release notes): 64 AO cap, so E-Q05 sizes 100 and 128 do not run; E-Q02 has RHF only, so no correlation-error curve; no independent C/Rust kernel comparison (no FFI); Psi4 secondary check not done (DQ5 "where feasible": not in the pinned container).
- T_SCREEN is frozen once from the first E-Q05 run and committed before `screen-check` runs. If that check fails, stop and report; the value is not changed.
- If `one_electron_matches_pyscf` fails and the analytic tests pass, stop and report both outputs; never adjust a tolerance or a reference.

## Preflight gate

Print each line with a result; stop on any failure.

| Needed | Check |
|---|---|
| Plan 01 merged | `blood --version` is 0.0.27; `blood test` green; `packages/blood-core/src` has errors, testkit, units, vec3, matrix, sums, random, runconfig, cancel, manifest, protocol, arrayio |
| Basis pins (D20) | `packages/domain-core/data/{basis-catalog.json,bse/sto-3g.json,bse/6-31g.json}` exist and `gen_basis_catalog.py --check` passes |
| Shared wiring (plan 01) | `workspace.blood` lists both members and `blood check` passes; `tools/{heavy,build,trace,check_mirror,check_ownership}.py` exist; `versions.json` `images.python` is set |
| Docker daemon responds | `docker info` returns within 30 s (it hung on 2026-12-30); needed for the harness only |
| 10 GB free disk, load below 10 | `df -h .`, `uptime` |
| Network access to PyPI for the image build | `docker build` of Task 1 |

A missing item of plan 01 is a contract change (program rule 4): stop and report it.

Execution approach: superpowers:subagent-driven-development, groups of "Parallel groups". From Evint: the preflight list and the merge approval.

## Global Constraints

Program list applies. Added: internal unit is bohr and hartree everywhere; no engine module except `qc.basis_data` holds a reference number; loops that build matrices run in fixed canonical order; `packages/quantum-engine/package.blood` has `caps: [.Fs, .Stdio, .Clock]`, used only by `qc.job.Ctx`. Every `blood` and `docker` command written in a task runs as `python3 tools/heavy.py --timeout-s 1200 -- env BLOOD_CPU=generic BLOOD_JOBS=4 <command>`; anything that records a time runs under `python3 tools/heavy.py --exclusive`. Every task is built and reviewed as program "Review of every task" says (records under `release/evidence/03/tasks/`).

## Review Focus

1. Task 5 to 7 recurrences, especially the sign `(-1)^(t'+u'+v')` on the ket in ERI and `-Z` in V.
2. `P` is spin-summed everywhere: `F = H + J - 0.5 K`, `E = 0.5 sum P (H + F)`, `Tr(PS) = N_e`, `PSP = 2P`.
3. The returned density, Fock, orbitals and energy must come from the same final rebuild.
4. Any test whose expected value was produced by `qc.*` itself.
5. Every failure path: no `e_total`, no `accepted`, no field.

## Decisions (all settled)

| # | Decision | Reason |
|---|---|---|
| Q1 | Elements Z 1..10, each covered by a PySCF fixture | Spec allows only fixture-tested elements |
| Q2 | Config `basis.shells` is a list `{z, l, exponents, coefficients}` in ascending z, per element stably sorted by l; SP shells are split; coefficients are the raw BSE values (for normalized primitives) | Matches PySCF order; normalization is engine code, visible to tests |
| Q3 | Config `units` is `"atomic"` | Single unit system; conversion happens before the engine |
| Q4 | Plan 01's pinned BSE files are embedded as generated Blood string constants; each element in the config shells must equal the pinned list exactly, bit for bit | Detects poisoned data without file access |
| Q5 | Boys: positive-term series plus downward recursion for x < 35; asymptotic F0 plus upward recursion for x >= 35 | No cancellation below; neglected `erfc(sqrt 35)` term is under 1e-15 relative above |
| Q6 | Convergence residual is the RMS of `X^T (FPS - SPF) X` | Independent of AO scaling; same vector DIIS uses |
| Q7 | DIIS history 8; extrapolate from 2 vectors; damping applies only on steps without extrapolation | Mixing both makes the density harder to reason about |
| Q8 | Eigenvector sign: largest-magnitude component positive, first index on ties | Deterministic output and replay |
| Q9 | CLI verbs: `validate`, `estimate`, `energy`, `field`, `inspect`, `basis`, `benchmark`, `worker`. No `scan` or `verify` | Scans are independent jobs (DQ4); verification is `blood test` |
| Q10 | No automatic provider switching; over budget means reject | DQ1: no silent substitution |
| Q11 | An scf manifest summary stores scalars `nucleus.<i>.charge/x/y/z` (`{"value","units"}`); a field job compares them and the overlap matrix | The engine does not canonicalize JSON (D6), and S alone is translation invariant |
| Q12 | The scf summary holds `trace_columns`, the array plan 04 (local backend) reads for charts, passed to `core.manifest.summary_json` | One writer for both editions |
| Q13 | The memory estimate is the one plan 04 uses at submit: `64 MiB + eri + 8 n^2 * 28` (field adds `8 nx ny nz`); fixtures and pilot configs budget 2048 MiB (D26) | The platform must not admit a job the engine then refuses |
| Q14 | There is no `qc.units`; the constants are plan 01's `core.*` | One definition (D18); the engine converts nothing |

## File Structure

```text
reference/pyscf/{Dockerfile,pyproject.toml,uv.lock,boys.py,cases.py,run.py,test_harness.py,ci.steps.json}
fixtures/analytic/quantum/*.json            # run configs
fixtures/reference/quantum/{boys.json,pyscf/*.json,e-q02-cases.json,e-q02.json}
tools/{qc_gen_basis_blood.py,qc_experiments.py,qc_mutate.py,qc_gates.py}
tools/tests/{test_qc_harness,test_qc_basis,test_qc_gen_basis_blood,test_qc_experiments,test_qc_mutate,test_qc_gates}.py
tools/experiments/qc/budgets.yaml
packages/quantum-engine/{package.blood, src/}
  job domain basis basis_data boys hermite oneint eri eigen orth fock diis memory scf grid
                                            (each .blood has a _tests.blood sibling)
  pyscf_ref_tests.blood  invariance_tests.blood
apps/bqchem-cli/{package.blood, src/}       cli config artifacts worker log (+ tests), build_info.blood (generated)
specs/requirements/03.yaml
specs/coverage/03.yaml                       # only mutants proven equivalent
release/evidence/03/
```

Plan 01's `tools/check_mirror.py` enforces the one source, one test file rule; `build_info.blood` is generated and exempt. `main` lives in `cli.blood`. `images/engine.Dockerfile` belongs to plan 09.

## Parallel groups

Each group of one wave works in its own worktree `.claude/worktrees/plan-03-<group>` branched from `plan/03`, so a half-written file cannot break a neighbour's compile; the group merges back into `plan/03` before the next wave. Builds are serialized by `heavy.py`.

| Group | Tasks, in order | Files owned | Waits for |
|---|---|---|---|
| S skeleton | 0 | `memory` (`MAX_LEN` only), `eri` (`Provider` only), with tests | plan 01 |
| H harness | 1, 2 | `reference/pyscf/**`, `fixtures/reference/quantum/**`, `tools/tests/test_qc_harness.py` | plan 01 |
| D domain | 3 | `job`, `domain`, `basis`, `basis_data`, `tools/qc_gen_basis_blood.py` and its test | S |
| E eigen | 8 | `eigen`, `orth` | S |
| M fock and memory | 9 | `fock`, `diis`, `memory` | S |
| T tooling | 16 | `tools/{qc_gates,qc_mutate}.py` and their tests | plan 01 |
| B Boys | 4 | `boys` | S, Task 1 |
| I integrals | 5, 6, 7 | `hermite`, `oneint`, `eri`, `pyscf_ref_tests.blood` | D, B, H, M (Task 7 fills `eri.blood` after M is merged) |
| C SCF | 10 | `scf` | I, E, M |
| R gates | 11 | `pyscf_ref_tests.blood`, `invariance_tests.blood` | C |
| G grid | 12 | `grid` | C, H |
| A app | 13, 14, 15 | `apps/bqchem-cli/**`, `fixtures/analytic/quantum/**`, `job` (Task 14), `tools/tests/test_qc_basis.py`, `tools/qc_experiments.py`, `tools/experiments/qc/**`, `fixtures/reference/quantum/e-q02*.json` (Task 15) | G, R |
| F evidence | 17 | `release/evidence/03/**`, `specs/{requirements,coverage}/03.yaml` | A, T |

Waves: S and H and T; then D, E, M (and B once Task 1 is done); then I; C; R and G; A; F. A defect that Task 11 finds in an earlier file is fixed in group R; group G edits only `grid`. Longest chain: Tasks 0, 3, 5, 6, 7, 10, 12, 13, 14, 15, 17.

## Tasks

Task numbers are names, not an order: the order is in "Parallel groups". Paths of `.blood` files are relative to the package's `src/`. `blood test <source file>` runs its sibling tests. In signatures, `needs JOB` means `needs { std.sys.Fs, std.sys.Stdio, std.sys.Clock }` and `fails JOB` means `fails { core.errors.SimError, qc.job.Cancelled }`.

### Task 0: Shared types and interface check

**Files:** Create `packages/quantum-engine/src/{memory,eri}.blood` with tests.
**Interfaces:** Produces `pub const qc.memory.MAX_LEN: u64 = 4096` and `pub enum qc.eri.Provider { Dense, Packed, Direct }`. Plan 01 already created `package.blood` (deps `blood-core`, `blas`; `test_deps` `verify`; caps `.Fs, .Stdio, .Clock`) and `src/doc.blood`; keep both.

- [ ] Read every row of "Consumes from blood-core" against the code; record differences in `release/evidence/03/core-interfaces.txt` and use the real names from here on. A missing item is a contract change: stop.
- [ ] Write tests `max_len_holds_64_ao` (`MAX_LEN == 64 * 64`) and `providers_are_distinct` (an exhaustive `match` maps the three variants to 0, 1, 2).
- [ ] Run `blood test packages/quantum-engine/src/{memory,eri}.blood`; expect FAIL. Implement. Run; expect PASS. Commit `feat(qc): memory limit and ERI provider types`.

**Acceptance:** supports H9.

### Task 1: Harness container and Boys reference

**Files:** Create `reference/pyscf/{Dockerfile,pyproject.toml,uv.lock,boys.py,test_harness.py}`, `reference/pyscf/ci.steps.json` (stage `coverage`, name `pyscf`, heavy: `docker run` of the harness image with the repository at `/repo` and `$BSTUDIO_COVERAGE_DIR/pyscf` at `/cov`, running `coverage run --branch -m pytest` and then `coverage json -o /cov/coverage.json`), `tools/tests/test_qc_harness.py`, `fixtures/reference/quantum/boys.json`. The harness lock includes `coverage`. Developer-only; nothing here ships.
**Interfaces:** Consumes plan 01's `packages/domain-core/data/bse/{sto-3g,6-31g}.json` and `data/basis-catalog.json`, mounted read only; this task downloads no basis data. Produces `boys.json` = `{"mpmath_version":str,"input_sha256":hex,"cases":[{"m":u,"x":f,"value":f}]}`.

- [ ] Write `test_harness.py`: `test_digests_match_catalog` (SHA-256 of each BSE source file equals the `sha256` of its catalog entry), `test_basis_has_z_1_to_10`, `test_boys_case_grid` (m 0..8 times x in {0, 1e-14, 1e-8, 1e-3, 0.1, 1, 5, 15, 30, 34.999, 35, 35.001, 40, 80, 200}, 135 cases). `test_qc_harness.py`: `test_container_tests_pass` (runs the harness `pytest` under `coverage` in the container, exit 0, and with `BSTUDIO_COVERAGE_DIR` set the JSON report present; fails, never skips, without Docker).
- [ ] Run `docker run --platform linux/amd64 ... pytest`; expect FAIL (no `boys.json`).
- [ ] Implement. `boys.py`: `mp.dps = 50`, value `hyp1f1(m+0.5, m+1.5, -x)/(2*m+1)`.
- [ ] Run again; expect PASS.
- [ ] Commit `test(qc): Boys reference in PySCF container`.

**Acceptance:** supports H2, Q-G03.

### Task 2: PySCF reference fixtures

**Files:** Create `reference/pyscf/{cases.py,run.py}`, `fixtures/reference/quantum/pyscf/*.json`; modify `test_harness.py`. `run.py` also takes `--cases FILE --out FILE` (a JSON list of name, basis, basis_sha256, charge, atoms in bohr) for E-Q02 and writes one curve file `{pyscf_version, input_sha256, points:[{name, basis, converged, e_total}]}`, where `input_sha256` is the SHA-256 of the cases file bytes.
**Interfaces:** Produces one JSON per case: `{name, pyscf_version, basis, basis_sha256, input_sha256, converged, atoms:[{z,xyz_bohr}], charge, ao_labels, ao_map, s, t, v, eri, eri_indices, e_nuc, e_elec, e_total, dm, mo_energy}`; matrices are flat row-major in engine AO order. `field-h2.json` (the H2 1.4 bohr STO-3G case) and `field-h2o.json` (the H2O STO-3G case, on a grid with non-orthogonal axes): `{case, grid:{origin,axes,shape}, rho, orbitals:[[..],..]}`, one row per orbital.

Case names: `h2-sto3g, h2-631g, he-sto3g, he-631g, h2o-sto3g, h2o-631g, hf-sto3g, hf-631g, lih-sto3g, beh2-sto3g, bh3-sto3g, nh3-sto3g, ch4-sto3g, ne-sto3g` (14).

Cases (bohr, written in `cases.py`): H2 (1.4) STO-3G and 6-31G; He both; H2O tilted out of every axis plane, STO-3G and 6-31G; HF, LiH, BeH2, BH3, NH3, CH4, Ne in STO-3G, with HF also 6-31G. That is at least 12 cases covering Z 1..10. Geometries are given as rotations of textbook angles and bond lengths; they are inputs, not reference values.

- [ ] Write tests `reference_inputs_are_bohr` (mol.unit is Bohr), `test_all_cases_converged` (the 14 names, no more, no less), `test_ao_map_is_permutation`, `test_outputs_reproducible` (second run gives the same energies to 1e-10), `test_cases_output_records_input_hash` (two-point cases file: `input_sha256` equals its SHA-256 and changes when one coordinate changes).
- [ ] Run; expect FAIL.
- [ ] Implement `run.py`: `gto.M(unit="Bohr", cart=True, symmetry=False, basis=<dict built from the pinned JSON>, spin=0)`; `scf.RHF(mol)` without density fitting, `conv_tol=1e-12`, `conv_tol_grad=1e-9`, `init_guess="hcore"`, `max_cycle=200`, `direct_scf_tol=0`; integrals `int1e_ovlp_cart`, `int1e_kin_cart`, `int1e_nuc_cart`, `int2e_cart`. `ao_map[i]` is the PySCF index of engine AO i, found by matching (atom, l, exponent list, component) and applied to all arrays. Store the full `eri` when n_ao <= 13, otherwise 500 indices drawn with `random.Random(n_ao)`. Field values use `dft.numint.eval_ao`.
- [ ] Run; expect PASS. Commit `test(qc): generate PySCF reference fixtures`.

**Acceptance:** supports H3, H6, H10, Q-G07.

### Task 3: Domain, basis and run context

**Files:** Create `src/{job,domain,basis,basis_data}.blood` with tests, `tools/qc_gen_basis_blood.py`, `tools/tests/test_qc_gen_basis_blood.py`.
**Interfaces:** Produces:
```blood
namespace qc.job
pub struct Cancelled {}
pub struct IterationRecord { iter: u64, e_total: f64, delta_e: f64, delta_p: f64, residual: f64, diis_size: u64 }
pub struct Ctx { cancel: core.cancel.Poll, emit: Option<core.protocol.Emitter>, diagnostics: Vec<str>, cancelling_sent: bool, last_metrics_ns: u64, checks: u64 }   // checks counts calls of check
pub fn Ctx.new(move cancel: core.cancel.Poll, move emit: Option<core.protocol.Emitter>) -> Ctx
pub fn Ctx.check(mut c: Ctx) needs JOB fails JOB                  // polls; emits phase "cancelling" once
pub fn Ctx.phase(mut c: Ctx, name: str) needs JOB fails { core.errors.SimError }
pub fn Ctx.iteration(mut c: Ctx, rec: IterationRecord) needs JOB fails { core.errors.SimError }
pub fn Ctx.diagnostic(mut c: Ctx, event: str, names: [str], values: [f64]) needs JOB
pub fn Ctx.warning(mut c: Ctx, code: str) needs JOB fails { core.errors.SimError }
namespace qc.domain
pub struct Atom { id: u64, z: u64, pos: core.vec3.Vec3 }
pub struct Molecule { atoms: Vec<Atom>, charge: i64, multiplicity: u64 }
pub struct Electrons { n_electrons: u64, n_occ: u64 }
pub fn validate(m: Molecule) -> Electrons fails { core.errors.SimError }
pub fn nuclear_repulsion(atoms: [Atom]) -> f64
namespace qc.basis
pub struct Shell { z: u64, l: u64, exponents: Vec<f64>, coefficients: Vec<f64> }
pub struct Snapshot { name: str, version: str, source: str, sha256: str, shells: Vec<Shell> }
pub struct Ao { atom: u64, center: core.vec3.Vec3, powers: [u64; 3], exps: Vec<f64>, coefs: Vec<f64> }
pub fn pinned(name: str) -> Snapshot fails { core.errors.SimError }
pub fn verify(s: Snapshot, zs: [u64]) fails { core.errors.SimError }
pub fn primitive_norm(alpha: f64, powers: [u64; 3]) -> f64
pub fn build(m: qc.domain.Molecule, s: Snapshot) -> Vec<Ao> fails { core.errors.SimError }
```
`Ctx` maps `ProtocolError` and `IoError` to `SimError.Io`. `iteration` appends the `qc.scf_iteration` line and, when the emitter is set and 200 ms have passed (`std.perf.now_ns`), sends the `metrics` event defined in Task 14.

`basis.sha256` is the digest of the pinned source file for the whole basis, not of the shells sent. `verify` requires `name`, `version`, `source` and `sha256` to equal the pinned ones; every element of the molecule to be present; and every element that appears in the supplied shells, used or not, to carry exactly its pinned shell list (same count, order, `l`, exponents and coefficients, bit for bit). Elements the molecule does not use may be absent or present, because the platform embeds the whole catalog entry (D20). Each mismatch is `UnsupportedModel`.

`Ao.coefs` are the final weights: raw coefficient times primitive norm times contraction norm. For s and p, `N = (2a/pi)^(3/4) * (4a)^(L/2)`. Contraction self-overlap is `sum_pq d_p d_q (pi/(a_p+a_q))^(3/2) * f`, with `f = 1` for s and `1/(2(a_p+a_q))` for p; divide every `d` by its square root.

- [ ] Write tests: `nuclear_repulsion_h2` (`== 1.0/1.4` within 1e-15), `electron_count` (H2O: 10, n_occ 5), `odd_electron_rejected`, `triplet_rejected`, `charge_removing_all_electrons_rejected`, `coincident_rejected` (0.099 bohr fails, 0.101 passes), `nan_rejected`, `duplicate_id_rejected`, `z11_rejected` (rows z = 0 and z = 11, both `UnsupportedModel`), `empty_atoms_rejected` (`InvalidShape`), `whole_catalog_entry_accepted` (H2 with all ten elements: 2 AOs), `ctx_cancel_sends_cancelling_once`, `ao_counts` (H2 STO-3G 2, H2O STO-3G 7, H2O 6-31G 13), `p_order_xyz`, `shells_sorted_by_l`, `pinned_digest_matches` (equals the `sha256` of the catalog entry), `poisoned_basis_rejected` (table, each row `UnsupportedModel`, after the unaltered H2O entry is accepted: one exponent times 1.000001; one coefficient times 1.000001; one `l` changed; oxygen's p shell dropped; a shell dropped from an unused element; a shell duplicated; two shells swapped; a used element missing; wrong `name`, `version`, `source`, `sha256`; `pinned("cc-pvdz")`), `contraction_renormalized` (two equal exponents, coefficients 1 and 1: self-overlap 1 within 1e-12).
- [ ] Run `blood test packages/quantum-engine/src/{job,domain,basis}.blood`; expect FAIL.
- [ ] Implement. `qc_gen_basis_blood.py` writes plan 01's two BSE source files as `r#"..."#` constants, plus the `name`, `version`, `source` and `sha256` strings of each catalog entry; it never copies shells from the catalog and fails when a source file's SHA-256 differs from the entry (`test_source_digest_mismatch_fails`, on a one-byte-edited temp copy). `pinned` parses the constants with `std.json`, splits `angular_momentum:[0,1]` shells using coefficient row k for l = k, and stably sorts by l per element.
- [ ] Run; expect PASS. Commit `feat(qc): domain validation and pinned basis import`.

**Acceptance:** Q-G01, F2, F3, F4, F10.

### Task 4: Boys function

**Files:** Create `boys.blood`, `boys_tests.blood`.
**Interfaces:** `pub fn qc.boys.fill(x: f64, mut out: [f64]) requires x >= 0.0 && out.len <= 9` sets `out[m] = F_m(x) = integral_0^1 t^(2m) exp(-x t^2) dt`.

For x < 35, with `M = out.len - 1`: `F_M = exp(-x) * sum_{k>=0} (2x)^k / ((2M+1)(2M+3)...(2M+2k+1))`, terms built as `term_0 = 1/(2M+1)`, `term_k = term_{k-1} * 2x/(2M+2k+1)`, stop when `term_k < 1e-17 * sum`. There is no iteration cap: for x < 35 the loop ends within 96 terms, and the precondition excludes NaN. Then downward: `F_{m} = (2x F_{m+1} + exp(-x)) / (2m+1)`. For x >= 35: `F_0 = 0.5 * sqrt(pi/x)`, upward `F_{m+1} = ((2m+1) F_m - exp(-x)) / (2x)`. Upward is stable here because `exp(-x)` is negligible against `(2m+1) F_m` for m <= 8; downward and the series add only positive terms. No separate x = 0 branch is needed.

- [ ] Write tests: `boys_at_zero` (`F_m(0) == 1/(2m+1)` within 1e-15), `boys_matches_mpmath` (all fixture cases, `close(got, ref, 0.0, 1e-10)`), `boys_f0_matches_erf` (`sqrt(pi)*erf(sqrt x)/(2 sqrt x)` at x = 0.01, 1, 20), `boys_derivative` (five-point stencil, h = 1e-3, equals `-F_{m+1}` to 1e-9 relative at x = 0.5, 10, 30, 34.99, 35.01), `boys_switch_continuous`.
- [ ] Run; expect FAIL. Implement as above. Run; expect PASS. Commit `feat(qc): Boys function`.

**Acceptance:** H2, Q-G03.

### Task 5: Hermite coefficients, overlap and kinetic

**Files:** Create `hermite.blood`, `oneint.blood` with tests.
**Interfaces:**
```blood
namespace qc.hermite
pub struct ETable { imax: u64, jmax: u64, data: Vec<f64> }
pub fn e_table(imax: u64, jmax: u64, a: f64, b: f64, ax: f64, bx: f64) -> ETable
pub fn ETable.get(e: ETable, i: u64, j: u64, t: u64) -> f64   // 0 when t > i + j
namespace qc.oneint
pub struct PrimPair { p: f64, center: core.vec3.Vec3, weight: f64, ex: qc.hermite.ETable, ey: qc.hermite.ETable, ez: qc.hermite.ETable, a: f64, b: f64 }   // E up to j = l_b
pub struct PairTable { n: u64, pairs: Vec<Vec<PrimPair>> }      // index i(i+1)/2+j, i >= j
pub fn pair_table(aos: [qc.basis.Ao]) -> PairTable
pub fn overlap(aos: [qc.basis.Ao], t: PairTable) -> core.matrix.Matrix fails { core.errors.SimError }
pub fn kinetic(aos: [qc.basis.Ao], t: PairTable) -> core.matrix.Matrix fails { core.errors.SimError }
```
McMurchie-Davidson (check against J. Comput. Phys. 26, 218, 1978 before coding, program D12). One dimension, exponents a on A and b on B, `p = a+b`, `mu = a b/p`, `P = (a A + b B)/p`, `X_PA = P - A`, `X_PB = P - B`. The product `(x-A)^i (x-B)^j exp(-a(x-A)^2 - b(x-B)^2) = sum_t E^{ij}_t Lambda_t`, where `Lambda_t = (d/dP)^t exp(-p(x-P)^2)`:

- `E^{00}_0 = exp(-mu (A-B)^2)`
- `E^{i+1,j}_t = E^{ij}_{t-1}/(2p) + X_PA E^{ij}_t + (t+1) E^{ij}_{t+1}`
- `E^{i,j+1}_t = E^{ij}_{t-1}/(2p) + X_PB E^{ij}_t + (t+1) E^{ij}_{t+1}`
- `E^{ij}_t = 0` for `t < 0` or `t > i+j`

`S1(i,j) = E^{ij}_0 sqrt(pi/p)`. `T1(i,j) = -2 b^2 S1(i,j+2) + b (2j+1) S1(i,j) - 0.5 j (j-1) S1(i,j-2)` (last term 0 for j < 2). 3D: `S = Sx Sy Sz`, `T = Tx Sy Sz + Sx Ty Sz + Sx Sy Tz`. The pair table stores E with `jmax = l_b` only; `kinetic` builds its own tables with `jmax = l_b + 2` and discards them, so the table stays under 32 MiB at 64 AOs. `weight = d_a d_b`. AO matrices are made with `Matrix.new(n, n, qc.memory.MAX_LEN)` (Task 0).

- [ ] Write tests: `e00_is_gaussian_prefactor`, `e_product_identity` (for i, j <= 1 evaluate both sides of the expansion at 5 points, `Lambda_t` written out for t <= 2, to 1e-12), `s_overlap_analytic` and `s_kinetic_analytic` (spec 3.4 formulas, 20 cases from `core.random.Stream.open(7, core.random.TEST)`, T_S_ANALYTIC), `self_overlap_is_one` (every AO of every fixture, 1e-12), `p_overlap_kinetic_match_s_derivatives` (see Part 2 helper `p_from_s`).
- [ ] Run; expect FAIL. Implement. Run; expect PASS.
- [ ] Commit `feat(qc): Hermite expansion, overlap and kinetic integrals`.

**Acceptance:** H1, H3, Q-G02.

### Task 6: Hermite Coulomb integrals and nuclear attraction

**Files:** Modify `hermite.blood`, `oneint.blood` and their tests.
**Interfaces:**
```blood
pub struct RTable { lmax: u64, data: Vec<f64> }
pub fn r_table(lmax: u64, alpha: f64, r: core.vec3.Vec3) -> RTable   // lmax <= 4
pub fn RTable.get(r: RTable, t: u64, u: u64, v: u64) -> f64          // R^0_{tuv}
pub fn qc.oneint.attraction(aos: [qc.basis.Ao], t: PairTable, atoms: [qc.domain.Atom]) -> core.matrix.Matrix fails { core.errors.SimError }
```
With `T = alpha |r|^2`, `r = (X, Y, Z)`:

- `R^n_{000} = (-2 alpha)^n F_n(T)`
- `R^n_{t+1,u,v} = t R^{n+1}_{t-1,u,v} + X R^{n+1}_{t,u,v}`
- `R^n_{t,u+1,v} = u R^{n+1}_{t,u-1,v} + Y R^{n+1}_{t,u,v}`
- `R^n_{t,u,v+1} = v R^{n+1}_{t,u,v-1} + Z R^{n+1}_{t,u,v}`

Fill n from lmax down to 0, entries with `t+u+v <= lmax - n`. Attraction, per primitive pair and nucleus C:
`V = -Z_C (2 pi / p) sum_{tuv} E^x_t E^y_u E^z_v R^0_{tuv}(alpha = p, r = P - C)`.

- [ ] Write tests: `r_first_derivatives` (`R_{100}`, `R_{010}`, `R_{001}`, `R_{200}`, `R_{110}` equal finite differences of `F_0(alpha |r|^2)` to 1e-8), `s_attraction_analytic` (spec formula, T_S_ANALYTIC, including a nucleus at P), `p_attraction_matches_s_derivatives`, `attraction_is_symmetric_negative_diagonal`.
- [ ] Run; expect FAIL. Implement. Run; expect PASS.
- [ ] Add to `pyscf_ref_tests.blood` `one_electron_matches_pyscf` (S, T, V of all fixtures, scaled T_ERI). Run; expect PASS; a failure here with the analytic tests green means AO order or normalization.
- [ ] Commit `feat(qc): nuclear attraction integrals`.

**Acceptance:** H1, H3, Q-G02.

### Task 7: Electron repulsion integrals and providers

**Files:** Modify `eri.blood`, `eri_tests.blood` (Task 0 declared `Provider`).
**Interfaces:**
```blood
namespace qc.eri
pub enum Provider { Dense, Packed, Direct }
pub struct Eri { provider: Provider, n: u64, values: Vec<f64>, bound: Vec<f64>, threshold: f64, unique: u64, skipped: u64 }
pub fn pair_index(i: u64, j: u64) -> u64                       // requires i >= j
pub fn integral(t: qc.oneint.PairTable, i: u64, j: u64, k: u64, l: u64) -> f64
pub fn build(t: qc.oneint.PairTable, provider: Provider, threshold: f64, mut ctx: qc.job.Ctx) -> Eri needs JOB fails JOB
pub fn jk(e: Eri, t: qc.oneint.PairTable, p: core.matrix.Matrix, mut j: core.matrix.Matrix, mut k: core.matrix.Matrix, mut ctx: qc.job.Ctx) needs JOB fails JOB
```
Primitive quartet, bra pair (p, P, E^ab) and ket pair (q, Q, E^cd), `alpha = p q/(p+q)`:
`(ab|cd) = 2 pi^(5/2) / (p q sqrt(p+q)) * sum_{tuv} E^ab_t E^ab_u E^ab_v sum_{t'u'v'} (-1)^(t'+u'+v') E^cd_t' E^cd_u' E^cd_v' R^0_{t+t',u+u',v+v'}(alpha, P - Q)`, times both `weight`s, summed over primitives.

Storage: dense `n^4` in row-major (ij k l). Packed: element `(ij, kl)` with `ij = pair_index`, `ij >= kl`, stored at `ij(ij+1)/2 + kl`. Direct stores no values. `bound[ij] = sqrt(|(ij|ij)|)`; a unique quartet is skipped when `bound[ij]*bound[kl] < threshold` (never at threshold 0).
`J[m,n] = sum P[l,s] (mn|ls)`, `K[m,n] = sum P[l,s] (ml|ns)`. Dense and packed loop over all n^4 index tuples. Direct visits unique quartets, lists the 8 permutations, removes duplicates, and for each distinct `(a,b,c,d)` does `J[a,b] += P[c,d] v` and `K[a,c] += P[b,d] v`. `ctx.check()` cadence: `build` before unique quartet 0, 256, 512, ...; `jk` once per `m` row (dense, packed) or before quartet 0, 256, ... (direct). `Poll` throttles the file check. `unique` is the number of unique quartets considered, `M(M+1)/2`; `skipped` of them were screened.

- [ ] Write tests: `ssss_analytic` (spec 3.5 formula, 20 seeded cases, T_S_ANALYTIC), `eightfold_symmetry` (all permutations of H2O STO-3G, 1e-12), `schwarz_bound` (`|v| <= bound[ij]*bound[kl]*(1+1e-12)+1e-15`), `pair_index_enumerates_without_gaps` (n = 9), `p_eri_matches_s_derivatives` (`(px s|s s)`, `(px py|s s)`, `(px s|py s)`), `jk_identical_across_providers` (seeded symmetric P on H2O, max abs difference 1e-11), `jk_symmetric`, `threshold_zero_skips_nothing`, `screened_dimer_skips` (water dimer 12 bohr apart, 6-31G, threshold 1e-10, direct: `unique == 61776`, `0 < skipped < unique`, J and K within 1e-8 of unscreened), `check_counts` (H2O STO-3G, 406 quartets: dense `build` adds 2 to `ctx.checks`, dense `jk` 7, direct `jk` 2; a pre-placed cancel file stops each).
- [ ] Run; expect FAIL. Implement. Run; expect PASS.
- [ ] Add `eri_matches_pyscf` to `pyscf_ref_tests.blood` (full or sampled, scaled T_ERI). Run; expect PASS. Commit `feat(qc): electron repulsion integrals with dense, packed and direct providers`.

**Acceptance:** H3, H8, Q-G04.

### Task 8: Jacobi eigensolver and canonical orthogonalization

**Files:** Create `eigen.blood`, `orth.blood` with tests. 
**Interfaces:**
```blood
pub struct qc.eigen.Eig { values: Vec<f64>, vectors: core.matrix.Matrix, sweeps: u64 }   // ascending, columns
pub fn qc.eigen.symmetric(a: core.matrix.Matrix) -> qc.eigen.Eig fails { core.errors.SimError }           // symmetric_limited(a, 100)
pub fn qc.eigen.symmetric_limited(a: core.matrix.Matrix, max_sweeps: u64) -> qc.eigen.Eig fails { core.errors.SimError }
pub fn qc.eigen.rotation(app: f64, aqq: f64, apq: f64) -> (f64, f64)                                    // (c, s); apq != 0
pub struct qc.orth.Orthogonalizer { x: core.matrix.Matrix, rank: u64, smallest: f64 }
pub fn qc.orth.canonical(s: core.matrix.Matrix, threshold: f64, n_occ: u64) -> qc.orth.Orthogonalizer fails { core.errors.SimError }
pub fn qc.orth.solve(f: core.matrix.Matrix, x: core.matrix.Matrix) -> qc.eigen.Eig fails { core.errors.SimError }  // C = X C'
```
Cyclic Jacobi over p < q: skip when `a_pq == 0`; `theta = (a_qq - a_pp)/(2 a_pq)`; `t = sign(theta)/(|theta| + sqrt(theta^2+1))` (`t = 1/(2 theta)` when `|theta| > 1e150`, sign(0) = 1); `c = 1/sqrt(t^2+1)`, `s = t c`; apply `J^T A J` and accumulate `V J`. Stop when the off-diagonal Frobenius norm is at most `1e-14 * ||A||_F`; needing more than `max_sweeps` sweeps or meeting a non-finite entry fails `NonFinite`. Sort, then fix signs (Q8). Canonical: `s_i < -threshold` fails `SingularOverlap`; keep `s_i > threshold`; `rank < n_occ` fails `SingularOverlap`; column k of X is `u_k / sqrt(s_k)`. Failures are `SimError.NonFinite{at:"jacobi"}` and `SimError.SingularOverlap{at}`. Matrix products use `blas.Blas.dgemm` under `provide { blas.Ref }`. No matrix inversion.

- [ ] Write tests: `eig_2x2` (`[[2,1],[1,2]]` gives 1 and 3), `eig_tridiagonal` (n = 64, `2 - 2 cos(k pi/65)`, T_EIG), `eig_residual_and_orthogonality` (seeded symmetric n = 64, `||Av - lv||/max(1,||A||)` and `||V^T V - I||` within 1e-10), `eig_degenerate_identity`, `eig_rejects_nan`, `eig_sign_convention` (`[[2,1],[1,2]]`: column 0 is `(1,-1)/sqrt 2`, column 1 `(1,1)/sqrt 2`), `rotation_huge_theta` (`rotation(1,2,1e-200)`: c = 1, s = 1e-200 to 1e-12 relative), `eig_sweep_limit` (`symmetric_limited([[2,1],[1,2]], 0)` is `NonFinite`; limit 100 gives 1 and 3), `orth_gives_identity` (`X^T S X = I` to 1e-10), `orth_drops_dependent` (2x2 S with off-diagonal `1 - 1e-12`, threshold 1e-8, rank 1), `orth_too_few_fails`, `orth_negative_fails`.
- [ ] Run; expect FAIL. Implement. Run; expect PASS. Commit `feat(qc): Jacobi eigensolver and canonical orthogonalization`.

**Acceptance:** H4, Q-G05, F6.

### Task 9: Density, Fock, DIIS and memory preflight

**Files:** Create `fock.blood`, `diis.blood` with tests; extend `memory.blood` and its test (Task 0).
**Interfaces:**
```blood
// all matrix-returning functions also fail { core.errors.SimError }
pub fn qc.fock.density(c: core.matrix.Matrix, n_occ: u64) -> core.matrix.Matrix            // P = 2 C_occ C_occ^T
pub fn qc.fock.fock(h: core.matrix.Matrix, j: core.matrix.Matrix, k: core.matrix.Matrix) -> core.matrix.Matrix   // h + j - 0.5 k
pub fn qc.fock.electronic_energy(p: core.matrix.Matrix, h: core.matrix.Matrix, f: core.matrix.Matrix) -> f64     // 0.5 sum P (h+f), compensated
pub fn qc.fock.error_vector(f: core.matrix.Matrix, p: core.matrix.Matrix, s: core.matrix.Matrix, x: core.matrix.Matrix) -> core.matrix.Matrix  // X^T (FPS - SPF) X
pub fn qc.fock.rms(a: core.matrix.Matrix) -> f64
pub struct qc.diis.Diis { cap: u64, focks: Vec<core.matrix.Matrix>, errors: Vec<core.matrix.Matrix>, drops: u64 }
pub fn qc.diis.coefficients(b: core.matrix.Matrix) -> Option<Vec<f64>>
pub fn qc.diis.Diis.push(mut d: qc.diis.Diis, move f: core.matrix.Matrix, move e: core.matrix.Matrix)
pub fn qc.diis.Diis.extrapolate(mut d: qc.diis.Diis) -> Option<core.matrix.Matrix>
pub fn qc.memory.estimate(n_ao: u64, provider: qc.eri.Provider) -> u64 fails { core.errors.SimError }
pub fn qc.memory.estimate_field(n_ao: u64, provider: qc.eri.Provider, shape: [u64; 3]) -> u64 fails { core.errors.SimError }
pub fn qc.memory.fits(need: u64, budget_bytes: u64) -> bool          // need <= budget_bytes
pub fn qc.memory.preflight(n_ao: u64, provider: qc.eri.Provider, budget_mib: u64) -> u64 fails { core.errors.SimError }
```
DIIS (Pulay): `B_ij = sum(e_i * e_j)`. Scale B by `1/max_i B_ii` (all zero: return None). Solve `[[B, -1], [-1^T, 0]] [c; lambda] = [0; -1]` by Gaussian elimination with partial pivoting; `F = sum c_i F_i`. A pivot below 1e-14 or any `|c_i| > diis_max_coefficient` (1e4) means drop the oldest pair, count it in `drops`, and retry (the SCF loop sees the count rise and calls `ctx.warning("diis_drop")`); with fewer than 2 pairs return None. `push` beyond cap 8 drops the oldest.

Memory estimate in bytes (Q13, plan 04's formula): `64 MiB + eri + 8*n*n*28`, with `eri` = `8 n^4` dense, `8 M(M+1)/2` packed (`M = n(n+1)/2`), 0 direct. All products use `core.matrix.checked_mul` and `checked_add`. `write_field` checks `estimate_field` (the same plus `8 nx ny nz`) against the budget before it allocates the grid. `n_ao > 64` or estimate above budget fails `SimError.BudgetExceeded{need, limit}`.

- [ ] Write tests: `density_trace_counts_electrons` (with S = I, `Tr P = 2 n_occ`), `fock_exchange_half` (hand 1x1: h=1, j=2, k=2 gives 2), `energy_one_orbital` (`0.5*P*(h+f)`), `diis_identity_b` (I gives 0.5, 0.5), `diis_extrapolates` (e = (2,0), (1,0) gives c = -1, 2), `diis_identical_errors_is_singular`, `diis_zero_errors_is_none`, `diis_caps_history`, `extrapolate_pairs_f_with_c` (1x1: (F=1, e=2), (F=3, e=1) gives 5), `large_coefficient_drops` (e = 1 then 1.00001: `None`, `drops == 1`), `error_vector_value` (F=[[1,1],[1,0]], P=[[2,0],[0,0]], S=I, X=diag(2,1) gives [[0,-4],[4,0]]; its `rms` is sqrt 8), `estimate_dense_64` (equals `64*1048576 + 8*64^4 + 8*64*64*28`), `preflight_rejects_dense_64` (budget 128), `preflight_accepts_packed_64` (budget 128; `estimate` is 85340288 packed and 68026368 direct), `fits_boundary` ((100,100) true, (101,100) false), `field_estimate` (n = 2, dense, shape 128^3: 83887104), `preflight_rejects_65`, `estimate_overflow_fails` (n = 1 << 40).
- [ ] Run; expect FAIL. Implement. Run; expect PASS. Commit `feat(qc): Fock build, DIIS and memory preflight`.

**Acceptance:** H9, Q-G14, F5.

### Task 10: SCF driver

**Files:** Create `scf.blood`, `scf_tests.blood`.
**Interfaces:**
```blood
namespace qc.scf
pub struct Options { energy_tol: f64, density_rms_tol: f64, residual_tol: f64, max_iterations: u64, damping: f64, diis: bool, diis_max_coefficient: f64, overlap_threshold: f64, provider: qc.eri.Provider, screening_threshold: f64 }
pub struct Checks { trace_error: f64, idempotency_error: f64, commutator_residual: f64, orthogonality_error: f64 }
pub struct Result { converged: bool, iterations: u64, trace: Vec<qc.job.IterationRecord>, e_nuc: f64, e_elec: f64, e_total: f64, overlap: core.matrix.Matrix, density: core.matrix.Matrix, coefficients: core.matrix.Matrix, orbital_energies: Vec<f64>, n_occ: u64, rank: u64, checks: Checks, diis_drops: u64 }
pub fn run(m: qc.domain.Molecule, basis: qc.basis.Snapshot, o: Options, budget_mib: u64, mut ctx: qc.job.Ctx) -> Result needs JOB fails JOB
pub fn mix(p_raw: core.matrix.Matrix, p: core.matrix.Matrix, d: f64) -> core.matrix.Matrix            // (1-d) p_raw + d p
pub fn converged(delta_e: f64, delta_p: f64, residual: f64, o: Options) -> bool                    // false when delta_e is NaN
pub fn final_gates(delta_e: f64, residual: f64, delta_p: f64, trace_error: f64, idempotency_error: f64, o: Options) -> bool
pub fn finite_check(iter: u64, e_total: f64, delta_p: f64, residual: f64) fails { core.errors.SimError }
pub fn report_drops(mut ctx: qc.job.Ctx, before: u64, after: u64, history: u64) needs JOB fails { core.errors.SimError }   // one warning and diagnostic per new drop
pub fn check_options(o: Options) fails { core.errors.SimError }   // damping in [0,1), else InvalidShape
```
Loop (spec 3.7, made exact):
1. validate, build AOs, preflight, pair table, S, T, V, `H = T+V`, ERI, X. Core guess: diagonalize H, `P = density(C, n_occ)`. No `E_prev`.
2. Each iteration: build J, K, F from P; `E = electronic + e_nuc`; `e = error_vector(F,P,S,X)`; `residual = rms(e)`. Fail `SimError.NonFinite{at:"scf", step: iter}` on any non-finite value.
3. `F_trial = F`; with `diis`, push, use the extrapolation if `Some`, and call `report_drops` with the drop count before and after. `diis_size` is the number of pairs the extrapolation used, 0 without one. Solve, `P_raw = density`; `delta_p = rms(P_raw - P)`; `delta_e = |E - E_prev|`. Iteration 1 has no `E_prev`: `delta_e = std.f64.NAN` in the record and in `scf_trace.bsar`, the key is left out of its `metrics` event and diagnostics line, and it cannot converge. No numeric sentinel is used.
4. If all three criteria hold: rebuild F_final from `P_raw`, recompute E_final and its residual; diagonalize F_final; `P_check = density`. Pass needs `|E_final - E| < energy_tol`, final residual `< residual_tol`, `rms(P_check - P_raw) < density_rms_tol`, and trace and idempotency errors `<= 1e-8`. Return `P_raw`, `E_final`, and the orbitals of F_final. If any gate fails, continue with `P = P_raw`.
5. Otherwise `P = (1-d) P_raw + d P` when no extrapolation was used this step, else `P_raw`. `damping` must be in [0, 1) (`check_options`, first thing in `run`). Steps 2, 4 and 5 use `finite_check`, `converged`, `final_gates` and `mix`.
6. Limit reached: return `converged: false` with the trace; energies hold the last iterate and are never written to a summary.

Call `ctx.check()` at the top of every iteration. Events and diagnostics of the Logging table go through `ctx`.

- [ ] Write tests: `scf_reports_drops` (coverage table), `he_energy_closed_form` (one AO: `E = 2 h11 + (11|11)` within 1e-10), `h2_energy_closed_form` (`c = 1/sqrt(2(1+S12))`, `E = 2 h_gg + (gg|gg) + 1/1.4`, computed in the test from the engine's integrals, 1e-10), `converged_gates_hold` (recompute all QFR-06 gates from the returned matrices for H2O), `max_iterations_one_is_nonconverged` (`iterations == 1`), `diis_and_plain_agree` (H2O, `|dE| < 1e-8`, DIIS takes strictly fewer iterations and some row has `diis_size >= 2`), `damping_reaches_same_energy`, `mix_weights` (1x1: `mix(2,4,0.25)` is 2.5), `damping_out_of_range` (1.0 and -0.1 are `InvalidShape`; 0.0 passes), `converged_each_criterion` (table: all pass, then `delta_e`, `delta_p`, `residual` over one at a time, and `delta_e` NaN), `final_gates_each` (table: all pass, then each of the five over alone), `finite_check_rejects` (NaN and infinity in each of the three values: `NonFinite{at:"scf", step}`), `report_drops_warns` (captured stdout: before 1, after 3 gives two `diis_drop` warnings and two `qc.diis_drop` lines; equal counts give none), `limit_three` (H2O without DIIS, `max_iterations` 3: `iterations == 3`, `trace.len == 3`, not converged), `check_counts_scf` (H2O dense: `ctx.checks == 9 + 8 * iterations`), `cancel_returns_cancelled` (TempDir with a `cancel` file and `Poll.new(dir, 0)`), `iteration_records_match_trace`, `two_runs_bitwise_equal` (both compare f64 bits, since NaN differs from itself), `first_delta_e_is_nan_only` (row 1 is NaN, every later row is finite and >= 0).
- [ ] Run; expect FAIL. Implement. Run; expect PASS. Commit `feat(qc): restricted Hartree-Fock driver`.

**Acceptance:** H5, H9, Q-G06, Q-G09, F1.

### Task 11: Reference and invariance gates

**Files:** Modify `pyscf_ref_tests.blood`; create `invariance_tests.blood`.
**Interfaces:** Consumes `qc.scf.run`, `fixtures/reference/pyscf/*.json`.

- [ ] In `pyscf_ref_tests.blood` declare the 14 case names of Task 2 as a literal list that every PySCF test loops over; assert its length is 14 and that each ERI test compared `n^4` or 500 values. Write `energies_match_pyscf` (every case: `e_nuc` 1e-10; `e_elec`, `e_total` `close(got, ref, 1e-7, 0.0)`; `density` max abs 1e-6; occupied orbital energies 1e-6), `providers_agree` (H2O 6-31G dense, packed, direct: 1e-8 Eh), `translation_invariant` (shift (1.3, -2.1, 0.7)), `rotation_invariant` (Euler angles 0.4, 1.1, 2.3), `permutation_invariant` (atom order H, O, H), all T_INV.
- [ ] Run `blood test packages/quantum-engine/src/pyscf_ref_tests.blood`; expect PASS. Any failure is a defect in Tasks 3 to 10: add the smallest failing unit test there, fix, rerun.
- [ ] Commit `test(qc): PySCF parity and geometric invariance gates`.

**Acceptance:** H6, H7, H8, Q-G07, Q-G08, Q-G10.

### Task 12: Density and orbital grids

**Files:** Create `grid.blood`, `grid_tests.blood`.
**Interfaces:**
```blood
namespace qc.grid
pub struct Grid { origin: core.vec3.Vec3, axes: [core.vec3.Vec3; 3], shape: [u64; 3] }   // axes are per-step vectors in bohr
pub fn validate(g: Grid) fails { core.errors.SimError }              // each shape 1..=128 and determinant != 0, else InvalidShape
pub fn density(aos: [qc.basis.Ao], p: core.matrix.Matrix, g: Grid, mut ctx: qc.job.Ctx) -> Vec<f64> needs JOB fails JOB
pub fn orbital(aos: [qc.basis.Ao], c: core.matrix.Matrix, index: u64, g: Grid, mut ctx: qc.job.Ctx) -> Vec<f64> needs JOB fails JOB
pub fn integral(values: [f64], g: Grid) -> f64                    // sum * |det(axes)|
pub fn aligned_error(got: [f64], reference: [f64]) -> f64         // max|s*got - ref| / max|ref|, s = sign(sum got*ref), sign(0) = 1
```
`orbital` with `index >= c.cols()` is `InvalidShape{at:"orbital_index"}`. Order is row-major `[nx, ny, nz]`; point `(i,j,k) = origin + i a0 + j a1 + k a2`. `chi(r) = dx^lx dy^ly dz^lz sum_p d_p exp(-a_p r^2)`. `rho = sum P chi chi`, `psi = sum_mu C_mu,i chi_mu`. Density below -1e-10 fails `SimError.NonFinite{at:"density_negative", step}`; no clipping. Call `ctx.check()` every 4096 points. Sign alignment is used only for comparisons; stored orbitals keep the Q8 sign. For orbitals with energies closer than 1e-6 Eh, comparisons use the summed `psi^2` of the set.

- [ ] Write tests: `p_primitive_on_skewed_grid` (one primitive, a = 0.5, weight 1, at the origin; axes (2,0,0), (1,1,0), (0,0,-1), shape 2x2x2; table over s, px, py, pz through `orbital`: value `x^lx y^ly z^lz exp(-r^2/2)` at `r = (2i+j, j, -k)`, so (1,1,1) gives `exp(-5.5)` times 1, 3, 1, -1; `integral` of eight ones is 16), `aligned_error_values` (got [1,2], reference [1,4] gives 0.5; got = -reference gives 0), `orbital_index_out_of_range` (index = rank), `zero_shape_rejected`, `field_h2o_matches_pyscf` (density from the fixture `dm`, all 7 orbitals from `qc.scf.run`), `check_counts_grid` (shape 128x64x1: `density` adds 2 to `ctx.checks`; a pre-placed cancel file stops it), `grid_row_major_order`, `shape_129_rejected`, `zero_determinant_rejected`, `negative_density_rejected` (P = -I), `field_matches_pyscf` (H2 fixture grid: density compared without sign alignment, `max|got - ref| <= 1e-6 max|ref|`; both orbitals by `aligned_error <= 1e-6`), `density_integral_refines` (H2, box edge 12 bohr, h = 0.4 then 0.2: error falls and the fine value is within 1% of 2).
- [ ] Run; expect FAIL. Implement. Run; expect PASS. Commit `feat(qc): density and orbital grid evaluation`.

**Acceptance:** H10, Q-A17 (engine side).

### Task 13: Config, artifacts and CLI

**Files:** Create `apps/bqchem-cli/src/{config,artifacts,log}.blood` with tests; replace plan 01's placeholder `src/cli.blood` and `cli_tests.blood`; create `tools/tests/test_qc_basis.py`; `fixtures/analytic/quantum/{h2-sto3g,h2o-sto3g,h2-field}.json`, whose geometries are byte-equal to the PySCF cases of the same name, and `h2-field.json` to `h2-sto3g` with the grid of `field-h2.json` (`test_analytic_geometries_match_pyscf_cases` in `test_qc_basis.py`). Plan 01's `tools/build.py` writes `src/build_info.blood` (`namespace app.bqchem.build`, `GIT`, `TARGET`) and builds `dist/bin/<target>/bqchem`. Plan 01's `package.blood` already has deps `blood-core`, `quantum-engine` and `caps: [.Fs, .Env, .Stdio, .Clock]`.
**Interfaces:**
```blood
namespace app.bqchem.config
pub enum Action { Scf, Field { quantity: str, orbital_index: u64, grid: qc.grid.Grid } }
pub struct RunConfig { seed: u64, molecule: qc.domain.Molecule, basis: qc.basis.Snapshot, options: qc.scf.Options, budget_mib: u64, action: Action }
pub fn decode(bytes: [u8]) -> RunConfig fails { core.errors.SimError }     // every block deny_unknown_fields
namespace app.bqchem.artifacts
pub struct Run { out_dir: str, config_sha256: str, inputs: Vec<core.protocol.InputRef>, engine: core.protocol.EngineId }
pub fn write_scf(run: Run, c: app.bqchem.config.RunConfig, r: qc.scf.Result, diagnostics: [str]) -> str needs { std.sys.Fs } fails { core.errors.SimError }    // manifest sha256
pub fn write_field(run: Run, c: app.bqchem.config.RunConfig, scf_dir: str, scf_manifest_sha256: str, mut ctx: qc.job.Ctx) -> str needs JOB fails JOB
namespace app.bqchem
pub fn run_cli(args: Vec<str>) -> u8 needs { std.sys.Fs, std.sys.Stdio, std.sys.Clock }
```
`app.bqchem.cli.main` only reads argv and calls `run_cli`. The CLI and worker read the config with `core.runconfig.read_verified(path, hex_or_none, 67108864)`, take the digest with `core.protocol.sha256_hex`, then `decode`. `units` goes through `core.units.parse` and must be `.Atomic`.

Config fields follow C1 and plan 01's `config.schema.json`: `structure` (`structure.quantum/1`), `basis {name, version, source, sha256, shells}`, `method`, `scf {guess: "core", energy_tol_hartree, density_rms_tol, residual_tol, max_iterations (1..1000), damping, diis}`, `integrals {provider, screening_threshold}`, `algebra {backend: "pure", overlap_eigenvalue_threshold}`, `execution {backend: "scalar", threads: 1, memory_budget_mib}` (any other key, including `reproducible`, is rejected), `units: "atomic"`.

Artifacts: arrays are `encode_f64` (errors through `from_bsar`) then `put_array(out_dir, file, kind, bytes)`; `diagnostics.jsonl` uses `put_file`; then `write_manifest` with `schema "manifest/1"`, `seed .Some(seed)`, `backend "scalar"`, `threads 1`, `validity: core.manifest.validity(outcome)`. Files: `scf_trace.bsar` [iters,6] (`trace_columns` = `iter, e_total, delta_e, delta_p, residual, diis_size`; `delta_e` of row 1 is NaN), `coefficients.bsar` [n_ao, rank], `orbital_energies.bsar` [rank] (hartree), `density.bsar` [n_ao,n_ao], `overlap.bsar`, `diagnostics.jsonl`. Summary through `core.manifest.summary_json(scalars, [], trace_columns)` with scalars `e_total, e_electronic, e_nuclear` (hartree), `n_electrons, n_occupied, n_ao, rank, iterations`, the four `Checks`, `nucleus.<i>.charge/x/y/z` (bohr). Nonconverged: only trace, overlap and diagnostics, no `e_total` or `e_electronic`. `field.bsar` [nx,ny,nz], units `bohr^-3` or `bohr^-3/2`, scalars `grid_integral`, `min`, `max`. `limitations` always lists: gas phase, fixed nuclei, nonrelativistic, restricted Hartree-Fock without correlation, finite basis.

Units strings (manifest scalars and artifact headers), complete:

| Name | `units` |
|---|---|
| `e_total`, `e_electronic`, `e_nuclear`; `orbital_energies.bsar` | `hartree` |
| `n_electrons`, `n_occupied`, `n_ao`, `rank`, `iterations`, `nucleus.<i>.charge` | `1` |
| `trace_error`, `idempotency_error`, `commutator_residual`, `orthogonality_error` | `1` |
| `nucleus.<i>.x`, `.y`, `.z` | `bohr` |
| `coefficients.bsar`, `density.bsar`, `overlap.bsar` | `1` |
| `scf_trace.bsar` (`iter`, `delta_p`, `residual`, `diis_size` are `1`; `e_total`, `delta_e` are hartree) | `mixed` |
| `diagnostics.jsonl` | empty |
| density job: `field.bsar`, `min`, `max`; `grid_integral` | `bohr^-3`; `1` |
| orbital job: `field.bsar`, `min`, `max`; `grid_integral` | `bohr^-3/2`; `bohr^3/2` |

`write_field` calls `core.manifest.read_verified(scf_dir, sha)` and `read_artifact` for every listed artifact, requires validity `accepted`, compares nuclei bit for bit and recomputed overlap to 1e-12 max abs. Those reads fail `InputIntegrity` on a digest mismatch; every other mismatch here also fails `SimError.InputIntegrity{at}`. A real read error stays `Io`.

`quantity` is `density` or `orbital` (else `UnsupportedModel`); `max_iterations` 0 or 1001, a grid axis of 0 or 129 and singular grid axes are all `invalid_shape` (`decode` calls `qc.grid.validate`); a scf run of another basis (matrix size differs) is `InputIntegrity`. A field or type that does not decode is `InvalidShape`; an unsupported value (`method`, `guess`, `provider`, `backend`, `threads`) is `UnsupportedModel`.

Verbs: `validate --config F`; `estimate --config F` (JSON with n_ao, n_occ, bytes per provider, admitted); `energy --config F --out D`; `field --config F --scf D --out D` (digest of `D/manifest.json` computed from the file); `inspect --run D`; `basis --name N --elements 1,8` (one JSON object `{name, version, source, sha256, shells:[{z,l,exponents,coefficients}]}`, SP-split and sorted, exactly the config `basis` field and the members of one catalog entry, D20). `--log-level debug` enables `qc.phase`. Exit 0 success including `nonconverged` (as `bmat`), 1 engine error, 2 bad arguments.

- [ ] Write tests: `decode_h2_fixture`; `decode_rejects` (table over the valid H2 config with one change, code asserted: unknown field, `reproducible` key, wrong `units`, `method` `uhf` and `mp2`, `guess`, `provider`, `backend`, `threads` 2, `max_iterations` 0 and 1001 (1 and 1000 accepted), each tolerance 0, screening threshold -1 and 1.01e-8 (1e-8 accepted), overlap threshold 0, `quantity` `foo`; grid axis 0 and 129 and axes (1,0,0), (2,0,0), (0,0,1), each `invalid_shape` like `max_iterations`, with axis 1 and 128 accepted); `decode_rejects_sha_mismatch`; `manifest_energy_adds_up` (TempDir), `nonconverged_summary_has_no_energy`, `summary_has_trace_columns`; `scf_artifacts_match_pyscf` (tilted H2O read back from the files: overlap to 1e-9, density and orbital energies to 1e-6, `n_electrons` 10, `n_occupied` 5, `n_ao` 7, `rank` 7, `C^T S C = I` and `2 C_occ C_occ^T` equal to the density to 1e-8); `field_rejects_foreign_scf`, `field_rejects_flipped_byte`, `field_rejects_partial_scf`, `field_rejects_overlap_mismatch` (same nuclei, one `overlap.bsar` element changed, manifest rehashed), `field_rejects_other_basis` (all `input_integrity`); `field_read_error_is_io` (an artifact path that is a directory); `field_orbital_cli` (H2 fixture grid: values equal PySCF up to sign, `grid_integral`, `min`, `max` recomputed by the test; index = rank exits 1 `invalid_shape`); `units_table` (the manifests of an scf, a density and an orbital job: the set of (name, `units`) pairs of all scalars and artifacts equals a literal copy of the table above, nothing missing or extra); `field_budget` (H2: budget 80 MiB with a 128^3 grid is `budget_exceeded` and writes no `field.bsar`, 81 succeeds); `field_cancel` (cancel file: `Cancelled`, no `field.bsar`); `energy_exit_codes` (F1 to F6, F10); `validate_accepts`; `estimate_h2_values` (n_ao 2, dense 67109888, packed 67109808, direct 67109760, admitted); `inspect_rejects_tampered`; `basis_rejects_unknown` (name `cc-pvdz`, element 11: exit 1); `bad_args_exit_2` (unknown verb, missing option); `unwritable_out_is_io_error`; `debug_log_has_phase` (`qc.phase` only with `--log-level debug`); `log_events_redacted` (runs with a success, a screened run and a failure: every event of the Logging table except `qc.diis_drop` appears with its fields, among them `skipped_quartets` and `qc.error.step`; no coordinate, path or raw error text).
- [ ] Run `blood test apps/bqchem-cli/src/{config,artifacts,cli,log}.blood`; expect FAIL. Implement, then write the three fixture configs with the `basis` object printed by `bqchem basis`. Run; expect PASS. All three fixture configs carry `"execution":{"backend":"scalar","threads":1,"memory_budget_mib":2048}`.
- [ ] `python3 tools/heavy.py -- env BLOOD_CPU=generic python3 tools/build.py`; run the H2 fixture with `dist/bin/<target>/bqchem`; expect exit 0 and `accepted`.
- [ ] In `test_qc_basis.py` (marked `heavy`, it runs the binary) write `test_basis_output_equals_catalog`: run `bqchem basis --elements 1,2,3,4,5,6,7,8,9,10` for `6-31g` and `sto-3g`, build `{"schema":"basis-catalog/1","bse_version":"0.12","entries":[..]}` from the two outputs in that order, and assert `rfc8785.dumps` of it equals the bytes of `packages/domain-core/data/basis-catalog.json`. The engine does not canonicalize (D6); the test does. The test fails, never skips, when `dist/bin/<target>/bqchem` is missing. Add `test_changed_exponent_differs` (one exponent times 1.000001 in the parsed output: bytes differ). Run `uv run pytest tools/tests/test_qc_basis.py`; expect PASS. A difference is a defect in `qc.basis` or in plan 01's catalog: stop and report which entry and field.
- [ ] Commit `feat(bqchem): run config, artifacts and CLI`.

**Acceptance:** H5, H9, H10, Q-A19, Q-A17.

### Task 14: Worker

**Files:** Create `apps/bqchem-cli/src/{worker.blood,worker_tests.blood}`; modify `apps/bqchem-cli/src/{cli.blood,cli_tests.blood}` (the `worker` verb) and `packages/quantum-engine/src/{job.blood,job_tests.blood}`.
**Interfaces:** Consumes `core.protocol.{read_requests, parse_request, emit_capabilities, Emitter}`, `core.cancel.Poll`, `core.runconfig`, `app.bqchem.{config, artifacts, build}`. Produces `pub fn app.bqchem.worker(in_dir: str, out_dir: str) -> u8 needs { std.sys.Fs, std.sys.Stdio, std.sys.Clock }`; `bqchem worker --in /in --out /out`.

Protocol behaviour: `capabilities` answers features `["scf","field"]`; `config_ref` outside `/in` is `failed` `InputIntegrity`; `read_verified(config, .Some(config_sha256), ..)`; each `InputRef` digest is verified before use (a mismatch is `input_integrity`); the request's `memory_budget_mib` caps the config's. The context is `Ctx.new(Poll.new(in_dir, 100000000), .Some(Emitter.new(job_id, attempt_id)))`; the terminal line is sent with that emitter. Success and nonconverged: `terminal(outcome, .None, .Some(manifest_sha256))`. `Cancelled`: write diagnostics and a `cancelled`/`partial` manifest, then terminal `cancelled`. `SimError`: `terminal(.Failed, .Some(e.worker_error()), .None)`. A second `run` is `failed` `UnsupportedModel`. A `field` job takes input `scf` at `inputs/scf/`.

SCF `metrics` events (plan 08 reads this shape): `step` = iteration (from 1), `total: null`, `values` = `e_total`, `delta_e` (both hartree), `delta_p`, `residual`, `diis_size` (as f64). Iteration 1 has no `delta_e` key, because the emitter refuses NaN and no sentinel may be plotted; the same row of `scf_trace.bsar` holds NaN there. At most 5 per second; iteration 1 is always sent.

- [ ] Write tests, spawning the built binary as a real process: `capabilities_features` (exactly `scf, field`), `config_ref_outside_in_refused` (`input_integrity`), `second_run_refused` (`unsupported_model`), `request_budget_caps_config` (request 16 MiB, config 2048: `budget_exceeded`), `closed_stdout_is_not_success` (exit code not 0, no manifest), `capabilities_then_run` (lines parse, `seq` strictly increasing, one terminal, manifest digest matches), `nonconverged_is_partial`, `config_digest_mismatch`, `worker_cancels` (H32 6-31G direct; create `in/cancel` after the first event: phase `cancelling` within 1 s, terminal `cancelled` within 5 s, manifest `cancelled` with validity `partial` and no `e_total`), `field_job`, `field_tampered_input_integrity`, `metrics_rate` (at least 1 line, at most 5 per second), `scf_metrics_shape` (H32 6-31G direct: the first event has `step` 1, `total` null and keys exactly `e_total, delta_p, residual, diis_size`; a later one adds `delta_e`; each value equals the `scf_trace.bsar` row for its step in a run allowed to finish), `bad_args_exit_2`, `no_coordinates_in_output` (no coordinate string from the config in stdout, stderr or diagnostics), `same_artifacts_as_cli`.
- [ ] Run `blood test apps/bqchem-cli/src/worker.blood`; expect FAIL. Implement. Build as in Task 13; run; expect PASS.
- [ ] Commit `feat(bqchem): add worker protocol mode`.

**Acceptance:** H9, H11, F7, F8, F9, Q-A19.

### Task 15: Benchmark and pilots

**Files:** Create `tools/qc_experiments.py`, `tools/tests/test_qc_experiments.py`, `tools/experiments/qc/budgets.yaml`; modify `cli.blood`, `cli_tests.blood`.
**Interfaces:** `bqchem benchmark --config F --repeats N` prints one JSON line per repeat `{n_ao, provider, t_one_ms, t_eri_ms, t_fock_ms, t_eigen_ms, t_total_ms, e_total, skipped}` after one discarded warm-up. `qc_experiments.py e-q02-cases --out FILE` writes the E-Q02 cases (the pilot converts angstrom to bohr). `qc_experiments.py {e-q01,e-q02,e-q04,e-q05,screen-check} --bin PATH --out DIR` writes `raw.csv`, `summary.json`, and configs with their SHA-256; peak RSS from `resource.getrusage(RUSAGE_CHILDREN)` (bytes on macOS, KiB on Linux, stored as bytes) with one child per measurement process.

| Pilot | Cases | Output and pass rule |
|---|---|---|
| E-Q01 | He, H2, H2O, HF, CH4, NH3 and the other Task 2 cases | residual table per matrix and energy against PySCF; every row within threshold, failures listed |
| E-Q02 (RHF) | H2, 0.5 to 3.0 angstrom step 0.1 plus 0.70 to 0.80 step 0.01; STO-3G and 6-31G; PySCF values from the committed `fixtures/reference/quantum/e-q02.json`; no container at run time | curve CSV, minimum on grid with half-step uncertainty, failure table; all points within T_PYSCF; no correlation claim |
| E-Q04 | core guess x damping {0, 0.3} x diis {off, on} x overlap threshold {1e-10, 1e-8} on H2 (0.74 and 3.0 angstrom), H2O, HF, NH3, H8 chain; `max_iterations` 100 | iterations, outcome, wall time, final energy spread; no run dropped; energies of converged runs agree to 1e-7 or are reported as distinct solutions |
| E-Q05 | lines of H2 molecules 4 bohr apart: H8 STO-3G (8), H8 6-31G (16), H16 6-31G (32), H32 6-31G (64); dense, packed, direct, direct screened 1e-10; 10 repeats in alternating order | phase times, peak RSS against estimate, skipped counts, `|dE|`; sizes 100 and 128 recorded BLOCKED (64 AO cap) |

- [ ] Write `test_qc_experiments.py`: `test_angstrom_conversion` (reads `packages/contracts/constants.json`), `test_e_q02_has_all_points`, `test_e_q02_changed_input_hash_fails` (one coordinate of a temporary cases file edited), `test_e_q02_missing_curve_fails`, `test_e_q04_is_full_factorial` (48 rows), `e_q05_records_every_size`, `screen_check_excludes_e_q05_cases`, `screen_check_fails_above_threshold` (temporary budgets file with `T_SCREEN: -1`), `screen_check_fails_when_nothing_skipped` (dimer run at threshold 0), `test_rss_units` (`rss_bytes(2, "linux")` is 2048, `(2, "darwin")` is 2), `test_e_q01_verdict` (one row over threshold is listed and fails; all within passes), `test_e_q04_verdict` (converged energies 1e-6 apart are reported as distinct solutions; 1e-8 apart agree; a dropped run fails), `test_pilots_on_small_cases` (each pilot's function on one or two cases against the real binary, marked `heavy`). In `cli_tests`: `benchmark_prints_repeats` (`--repeats 2` gives 2 JSON lines).
- [ ] Run; expect FAIL. Implement `benchmark` and the tool. Run; expect PASS. Commit `feat(bqchem): benchmark and research pilots`.
- [ ] Generate the E-Q02 reference once: `qc_experiments.py e-q02-cases --out fixtures/reference/quantum/e-q02-cases.json`, then `run.py --cases` on it in the harness container with `--out fixtures/reference/quantum/e-q02.json`. Commit both (`test(qc): commit E-Q02 PySCF curve`). The `e-q02` pilot rebuilds the cases in memory and fails unless their bytes and SHA-256 equal the committed cases file and the curve's `input_sha256`; a missing curve or point also fails. It never starts a container.

**Acceptance:** supports H8, H11, E-Q01, E-Q02 (RHF), E-Q04, E-Q05.

### Task 16: Mutation and gate tools

**Files:** Create `tools/{qc_mutate.py,qc_gates.py}`, `tools/tests/{test_qc_mutate,test_qc_gates}.py`. Their tests use temporary inputs, so this task needs no engine code.
**Interfaces:**
`qc_mutate.py --out FILE` copies the committed tree to a temp dir, applies one literal replacement per mutant, runs the named test and records `caught` only when it fails. It keeps only the named mutants below; general mutation is `tools/mutate.py` (plan 10). A replacement that matches nothing or more than once is an error.

| M | Edit | Must fail |
|---|---|---|
| M1 | exchange factor 0.5 to 1.0 | `h2_energy_closed_form`, `energies_match_pyscf` (program F3) |
| M2 | `e_nuc` dropped from total | `h2_energy_closed_form` |
| M3 | `n_occ + 1` in `density` | `converged_gates_hold` |
| M4 | K uses `P[c,d]` at `K[a,c]` | `jk_identical_across_providers` |
| M5 | primitive norm without `(4a)^(L/2)` | `one_electron_matches_pyscf` |
| M6 | contraction renormalization removed | `contraction_renormalized` |
| M7 | tool converts angstrom with factor 1 | `test_angstrom_conversion` |
| M8 | `converged: true` at iteration limit | `max_iterations_one_is_nonconverged` |
| M9 | p order x, z, y | `one_electron_matches_pyscf` |
| M10 | ket sign `(-1)^(...)` removed | `p_eri_matches_s_derivatives` |

`qc_gates.py --bin PATH --out DIR [--test-report FILE]` writes `DIR/gates.json`, a JSON array of program C6 evidence rows: `{"gate","status":"pass|fail|not_run|not_applicable","tests":[..],"observed","target","commit","workerDigests":{"bqchem":"sha256:<hex>"},"arch"}`, plus `run_id`, `artifacts:[{"path","sha256"}]` and, when `not_applicable`, `reason`. The digest is the SHA-256 of the file at `--bin` (D27); a missing file is an error. `arch` is `arm64` or `amd64`. Gates: Q-G01 to Q-G10, Q-G14, Q-A17, Q-A19, E-Q01, E-Q02, E-Q04, E-Q05, and Q-G11 to Q-G13 as `not_applicable` with reason `D15`. Pilots, `screen-check` and the CLI cases run the binary at `--bin`. No gate starts the PySCF container: every external reference is a committed file under `fixtures/reference/quantum`, so plan 09 can run this inside its image. A pilot that fails, including on a changed or missing reference, gives `fail`, never `not_run`. `blood test` rows run at the same `commit`, which must be a clean tree; `--test-report FILE` takes a saved `blood --json test` report from that commit instead of running the tests. All output goes under `--out`. Plan 09 reruns it on the final binaries.

- [ ] Write `test_qc_mutate.py`: `test_replacement_matching_nothing_is_error`, `test_replacement_matching_twice_is_error`, `test_passing_test_is_not_caught`; and `test_qc_gates.py`: `test_missing_test_is_fail`, `test_skipped_test_is_fail`, `test_row_has_every_key`, `test_worker_digest_is_binary_sha256`, `test_missing_bin_is_error`, `test_deferred_gates_are_not_applicable`, `test_changed_reference_is_fail_not_not_run`, `test_dirty_tree_refused`, `test_report_missing_named_test_is_fail`. Run; expect FAIL.
- [ ] Implement both tools. Run; expect PASS. Commit `test(qc): mutation and gate tools`.

**Acceptance:** supports H9, H11.

### Task 17: Evidence run

**Files:** Create `release/evidence/03/`, `specs/requirements/03.yaml`, `specs/coverage/03.yaml`; modify `tools/experiments/qc/budgets.yaml`.
**Interfaces:** Consumes Tasks 15 and 16. `specs/requirements/03.yaml` is `requirements: [{id, status: proven, tests: [..]}]` (plan 01's `trace.py` format) with the rows of the table under "Requirements".

- [ ] Build the release binary as in Task 13. Run the four pilots on it under `heavy.py --exclusive`; save under `release/evidence/03/`; set T_SCREEN in `budgets.yaml` from the E-Q05 results and commit it; then run `screen-check`, which compares direct 1e-10 with unscreened on H2O (6-31G), NH3 (STO-3G) and the water dimer (6-31G), records `skipped` and `|dE|`, and fails above T_SCREEN or when the dimer has `skipped` = 0. Time H2, H2O and a 64^3 field 10 times each, also `--exclusive`. Commit `test(qc): record pilot and budget evidence`.
- [ ] Commit first. `python3 tools/heavy.py -- env BLOOD_CPU=generic python3 tools/qc_mutate.py --out release/evidence/03/mutation.json`; every mutant `caught`.
- [ ] Write `specs/requirements/03.yaml`; run `python3 tools/trace.py`; it names no missing test of this plan.
- [ ] Run `blood check`, `blood lint`, `blood test`, then, from a clean tree, `python3 tools/heavy.py --exclusive -- env BLOOD_CPU=generic python3 tools/qc_gates.py --bin dist/bin/<target>/bqchem --out release/evidence/03`; every row `pass` or `not_applicable`.
- [ ] `python3 tools/ci.py coverage --plan 03` exits 0; every missed `file:line` gets a test in the task that owns it, never an exclusion.
- [ ] `python3 tools/heavy.py -- python3 tools/mutate.py --critical <the critical files> --out release/evidence/03/mutate.json` exits 0: every surviving change is killed by a new test or recorded as equivalent with its reason.
- [ ] `python3 tools/check_tests.py --plan 03` exits 0 (it also reads the review record of every task).
- [ ] Commit `test(qc): mutation checks and gate evidence`.
- [ ] Final branch review: one reviewer reads the whole of `plan/03` (program "Review of every task" 6); fix findings, rerun the two commands above, then ask Evint to merge.

**Acceptance:** H8, H11, Q-G10, Q-G14, E-Q01, E-Q02 (RHF), E-Q04, E-Q05.

# Part 2: test specification

Test names and assertions are in the tasks. This part adds file mapping, shared helpers and what each check depends on.

**Helpers** (declared `priv` in the test file that uses them; shared ones in `pyscf_ref_tests.blood` under `namespace qc.reference`):

- `analytic_s(a, A, b, B) -> f64`, `analytic_t`, `analytic_v(a, A, b, B, C, z)`, `analytic_eri(a,A,b,B,c,C,d,D)`: the spec 3.4 and 3.5 formulas with `F0` from `std.f64.erf` (value 1 when the argument is below 1e-12). They must not call `qc.*`.
- `p_from_s(f, exponent, center, axis) -> f64`: `(1/(2 exponent)) * (-f(c+2h) + 8 f(c+h) - 8 f(c-h) + f(c-2h)) / (12h)` along `axis`, h = 1e-3. It follows from `d/dA_x exp(-a|r-A|^2) = 2a (x-A_x) exp(...)`. Apply twice for two p functions. Compare to 1e-8 scaled.
- `load_case(name) -> Case needs { std.sys.Fs }`: decodes a fixture with `std.json`; fails the test if `converged` is false or `basis_sha256` differs from `qc.basis.pinned(basis).sha256`.
- `molecule(case) -> qc.domain.Molecule`, `max_abs_diff(m, flat) -> f64`.
- `quiet_ctx()`: `Ctx.new(Poll.never(), .None)`. Cancellation tests use a real `cancel` file in a `std.r#test.TempDir`.

| Test file | Covers | Reference source |
|---|---|---|
| `domain_tests`, `basis_tests` | QFR-01 to 03 | analytic, pinned digests |
| `boys_tests` | H2 | mpmath, analytic |
| `hermite_tests`, `oneint_tests`, `eri_tests` | H1, H3, H8 | analytic |
| `eigen_tests`, `orth_tests` | H4 | analytic |
| `fock_tests`, `diis_tests`, `memory_tests` | QFR-06, QFR-08 | hand values |
| `scf_tests` | H5, H9 | analytic, self-recomputation |
| `pyscf_ref_tests` | H3, H6 | **PySCF** |
| `invariance_tests` | H7 | metamorphic |
| `grid_tests` | H10 | analytic, **PySCF** |
| `config_tests`, `artifacts_tests`, `cli_tests`, `log_tests` | QFR-02, QFR-07, QFR-09 | analytic, plan 01 catalog |
| `job_tests` | cancel, events | real file |
| `basis_data_tests` | generated constants hash to the catalog `sha256` | plan 01 pins |
| `worker_tests` | QFR-10, H11 | real binary |
| `test_harness.py`, `tools/tests/test_*.py` | harness and pilot tooling | self |

`job_tests`: `ctx_cancel_sends_cancelling_once`, `ctx_metrics_rate_limited`. `cli_tests`: `estimate_h2_values`. `test_qc_basis.py`: `test_basis_output_equals_catalog`, `test_changed_exponent_differs`, `test_analytic_geometries_match_pyscf_cases`. `basis_data_tests`: `constants_hash_to_digests`. `tools/check_mirror.py` requires a test per source, not a source per test, so the two suite files are allowed.

**Differential and property tests:** `jk_identical_across_providers` and `providers_agree` compare independent code paths. Translation and permutation properties run through `pkg/verify`:

```blood
test "energy is translation invariant" {
    verify.property(seed: 494, trials: 20) { mut t => shifted_h2_energy_delta(t.draw<u64>()) <= 1.0e-8 }
}
```

(Plan 01 declares `verify` in `test_deps`.)

**What each external check relies on.** PySCF supplies matrices, ERIs, energies, densities and grid values, computed by libcint from the same pinned basis file: shared input, no shared code. A common error in reading that file would hide in both, so `ao_counts`, `shells_sorted_by_l` and `contraction_renormalized` check the reader on its own. mpmath supplies Boys values. Everything else is analytic or an invariance.
