# Materials Engine (LJ MD/MC) Implementation Plan

Part 1 is the plan and its tasks. Part 2 is the test specification.

> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:subagent-driven-development or superpowers:executing-plans. Steps use `- [ ]`. Read the program plan `2026-12-30-00-program.md` first; it wins over this file.

**Goal:** A `bmat` binary (CLI and worker) that runs Lennard-Jones MD, MC, relaxation and analysis in Blood, checked against analytic formulas, LAMMPS and NIST SRD 173, with E-M01 to E-M04 evidence saved.

**Architecture:** `packages/blood-core` (`core.*`, built and frozen by plan 01) holds what both engines share. `packages/materials-engine` (`mat.*`) holds pure kernels over a structure-of-arrays state, plus one orchestration layer that owns files, clock and cancellation. `apps/bmat-cli` is a thin argument and protocol adapter.

**Tech Stack:** Program "Stack and versions": Blood 0.0.27, built with `BLOOD_CPU=generic` (D25); developer-only reference harness in a Linux container with LAMMPS wheel 2025.7.22.4.0 and uv; Python 3.12 for tools.

**Spec:** `docs/specs/BLOOD_MATERIALS_SIMULATION_ENGINE_BLUEPRINT.md`: 1.6 (original §1, §3, §4), B05, B08, DM1, DM2, DM4, DM5, original §2, §5 to §9.

**Status:** 📋 PLANNED

## What the operator does

1. Finishes and merges plan 01 (toolchain, `core.*`, contracts, `tools/{heavy,build}.py`) with a `GO` verdict in its probe ADR. Docker must respond (LAMMPS container).
2. Hands this plan to agents in worktree `.claude/worktrees/plan-02` (branch `plan/02`), split as in "Parallel groups". It runs at the same time as plans 03, 04 and 05 and needs nothing from them.
3. Can run at any time: `bmat validate --config c.json`, `bmat run --config c.json --out runs/a`, `bmat analyze --run runs/a --config c.json --observables rdf,msd` (msd needs an MD run), `bmat verify --suite lj-nist --fixtures fixtures/reference/materials`. The binary comes from `BLOOD_CPU=generic python3 tools/heavy.py -- python3 tools/build.py`.
4. At the end reads `release/evidence/02/` (gate table, reference comparisons, E-M01 to E-M04 reports) and approves the merge.

Time targets: 256 atoms, 10,000 MD steps <= 120 s and <= 4 GiB (T_MD_WALL); cancel stops in <= 5 s (T_CANCEL). Experiment run time is unmeasured; the runner prints an estimate from its first case before continuing.

## Logging and debugging

The program plan's format and redaction rules apply. The engine's stdout carries only the C2 protocol (worker) or CLI results. Logs are JSON lines on stderr, and solver detail goes to the `diagnostics.jsonl` artifact.

| Event | Level | Where | Fields | Rate |
|---|---|---|---|---|
| `mat.run_start` | info | stderr | action, atoms, steps_or_moves, seed, config_sha256 prefix | 1 per run |
| `mat.run_end` | info | stderr | outcome, wall_ms, frames, rebuilds | 1 per run |
| `mat.error` | error | stderr | code, fingerprint, phase, step | at most 1 |
| `mat.nve_drift` | warn | stderr, protocol `warning`, diagnostics | step, rel_dev | at most 1 |
| `mat.mc_tuned` | info | diagnostics | move, step_size, acceptance | 1 |
| `mat.rebuilds` | info | diagnostics | count, mean_interval | 1 |
| `mat.relax_iter` | info | diagnostics | step, energy, max_force | every 10 |
| `mat.phase` | debug | stderr | literal step name, step | only with `--log-level debug` on the CLI; the scheduler never passes it |

Never logged: positions, velocities, paths, file names, raw error text. Runbook: `config_digest_mismatch` means the staged bytes differ from the hashed bytes, so restage; `non_finite` or `overlapping_atoms` means reduce `dt` or check the structure; `budget_exceeded` means run `bmat estimate`; `incompatible_checkpoint` means the config, engine version or checkpoint bytes differ from the original run. Alerts belong to the program plan. Every event has a test in `apps/bmat-cli/src/log_tests.blood`.

## Scope

In: everything in the task list. Standalone: `bmat` runs with no platform, database or network, so this plan starts no dev stack; `core` imports nothing from `mat`; `mat` never imports `qc`.

Out, with reason:
- Parallel kernels (D16), so M-G12 is not applicable.
- Triclinic cells, multi-species, long-range electrostatics, tail corrections, thermostats, NPT, HCP, structure factor, Steinhardt order, stress tensor: later extensions in MAT §3.6 and §4, not R1.
- Structure import (XYZ, extended XYZ) and trajectory export belong to plans 04 and 07. The engine reads only `structure.materials/1`.
- All of `packages/blood-core` is plan 01's and is used as it is (see "Consumes from plan 01"). A wrong signature there is a contract change (program rule 4), not an edit on this branch.
- E-M05, E-M06 (D15).

## Stack and versions

| Area | Pin |
|---|---|
| Blood | 0.0.27 (D2) |
| std used | `std.f64.{sqrt,ln,floor,round_ties_even,is_finite,to_bits,from_bits,PI}`, `std.rand`, `std.Json`, `std.sys.Fs` (`write` is atomic with fsync), `std.perf.now_ns`, `std.r#test.TempDir` |
| Build CPU | `BLOOD_CPU=generic` for every build, test and benchmark, so the tested code is the shipped code |
| Reference | python 3.12 image pinned by digest, `lammps==2025.7.22.4.0`, `numpy`, locked in `reference/lammps/uv.lock`; developers only (D5), never in a user image |

## Gaps this plan closes

- No Blood implementation of PBC, LJ, neighbor lists, integrators, MC or analysis.
- The blueprint leaves open: min-image tie rule, cell-list behavior in small cells, MC neighbor policy, minimizer, uncertainty rule, when diffusion is unavailable, checkpoint bytes. Each is decided below.

## Alternatives considered

| Question | Chosen | Rejected and why |
|---|---|---|
| Minimizer | FIRE | Conjugate gradient needs a line search on energy differences, which stalls near tolerance 1e-8 and adds a second algorithm to test |
| MC energy difference | Direct O(N) over all atoms | A cell list under trial moves adds update state and a second exactness proof; N <= 32768 is affordable |
| Layout | Structure of arrays of `f64` | `Vec<Vec3>` per atom: kernels, checkpoint and `.bsar` all want flat buffers |
| Trajectory memory | Buffer frames, `encode_*` then `write_atomic` once | A streaming writer (allowed by plan 01 P9) is more code; the estimate rejects runs that do not fit |
| Force compare | `atol + rtol * max_j |F_ref_j|` | Per-component relative error is meaningless for near-zero forces |

## Risks

| Risk | Pinned by |
|---|---|
| Wrong cutoff convention gives plausible numbers | `lammps_matches_all_modes`, F-M2 |
| Duplicate pairs when the box has < 3 cells per axis | `verlet_matches_direct_small_box` |
| Self-consistent bug shared by test and code | LAMMPS and NIST fixtures; analytic tests |
| RNG state lost on resume | `resume_is_bitwise_identical`, F-M6 |
| Overflow in size arithmetic | `estimate_rejects_huge`, plan 01's `checked_mul_rejects_overflow` |
| Pinned LAMMPS wheel lacks EXTRA-PAIR (`lj/smooth/linear`) | Task 8 first step asserts `installed_packages`; stop if absent |
| Diffusion reported from too little data | `diffusion_unavailable_reasons` |

## Coverage and hard-to-reach code

FR-6 and the program's "Coverage and test quality" apply. Files that count:

| Files | Measured by |
|---|---|
| `packages/materials-engine/src/*.blood` and `apps/bmat-cli/src/{cli,worker,log}.blood` (tests excluded) | `tools/bcov`, over `blood test` and over every `bmat` that a Python test starts |
| `tools/mat_{mutate,gates,harness}.py`, `tools/experiments/mat/*.py` | `coverage.py` with branches and subprocesses |
| `reference/lammps/{gen_fixtures,fetch_nist,time_snapshots}.py` | `coverage.py --branch` inside the harness container. `tools/mat_harness.py [--out DIR]` runs it with the repository mounted at `/repo` and writes the `coverage.py` JSON; `tools/experiments/mat/ci.steps.json` makes it the `coverage` step `lammps-harness` (`argv` `["python3","tools/mat_harness.py"]`, `heavy` true, `stack` false), whose `DIR` is `$BSTUDIO_COVERAGE_DIR/lammps-harness` |

Process behaviour (worker, `main`, memory cap, read-only directory) is tested from Python (`tools/tests/test_mat_{cli,worker}.py`), which starts the real binary.

| Hard to reach | How the test gets there |
|---|---|
| Manifest write failure after a finished run | `run.commit_manifest` called with a directory at `manifest.json` |
| MC energy recompute mismatch | corrupt `State.energy`, set `move_index` to `1000 N - 1`, move once |
| Step-size bounds and tuning direction | pure `mc.tune` |
| E-M01 production doubling and `unequilibrated` | a test plan file with `stationarity_k: 0` |
| E-M04 half-box exclusion, E-M01 to E-M03 drivers | tiny `--plan` files; their rows are `not_run` |
| RSS units, host `arch` names | pure functions given both platforms' values |
| Missing EXTRA-PAIR package | `require_package([])` |
| NIST download and hash mismatch | `fetch_nist.py` given `file://` URLs of the committed source pages and of an altered copy |

Critical files for the mutation check: `cell`, `lj`, `structure`, `config`, `estimate`, `forces`, `neighbors`, `velocity`, `observables`, `nve`, `mc`, `checkpoint`, `run`, `relax`, `rdf`, `msd`, `analyze` (all `.blood`), `apps/bmat-cli/src/worker.blood`, `tools/mat_gates.py`, and the verdict functions in `tools/experiments/mat/`. `tools/mat_mutate.py` keeps only the named mutants M1 to M7; general mutation is `tools/mutate.py`.

Expected rows in `specs/coverage/02.yaml`: none. `build_info.blood` holds constants only.

## Requirements

- FR-M01 The engine MUST reject every config in the malformed suite (Task 18) with its stated code and write no result artifact.
- FR-M02 Forces and energy MUST follow the named `cutoff_mode`; pairs with d >= cutoff contribute zero.
- FR-M03 Verlet and direct evaluation MUST agree within T_NEIGH (1e-10 relative) over 1000 seeded cases.
- FR-M04 MD MUST report energy, temperature, pressure and momentum; MC MUST report no physical time.
- FR-M05 Resume MUST produce artifacts byte-identical to an uninterrupted run of the same build and target.
- FR-M06 Diffusion MUST be reported only when every condition in Task 14 holds, else a reason string.
- FR-M07 A relaxation that misses either tolerance MUST end `nonconverged` and MUST NOT feed a formation energy.
- FR-M08 CLI and worker MUST run the same code path and produce identical artifacts for one config.
- NFR-M01 Cancel MUST be acknowledged in <= 1 s and stop in <= 5 s (T_CANCEL).
- NFR-M02 256 atoms x 10,000 steps MUST finish in <= 120 s within 4 GiB on the named host (T_MD_WALL).
- NFR-M03 A run whose estimate exceeds the memory budget or 32,768 atoms MUST fail before allocating.

## Acceptance: hypotheses and proofs

Comparison rule everywhere: `|a-b| <= atol + rtol*|b|`.

| Threshold | Value |
|---|---|
| T_PAIR_FD, T_NEIGH, T_LAMMPS, T_NVE, T_MD_WALL, T_CANCEL | program plan |
| T_PAIR_SYM | 1e-12 relative (M-G03) |
| T_ORDER | observed order in [1.8, 2.2] (M-G06) |
| T_EOS | `mean(d) ± t975(4)*sd(d)/sqrt(5)` inside ±0.05 in P*, ±0.02 in U*/N, d = ours - NIST (preregistered, M-G10) |
| T_DT_RATIO | rms energy error ratio >= 3 when dt halves |

| ID | Hypothesis | Experiment and observable | Falsified if |
|---|---|---|---|
| H1 | Units, wrap and cell validation are correct (M-G01) | round trips and invalid cells | any round trip above 1e-14 relative or an invalid cell accepted |
| H2 | LJ forces are the gradient of energy and antisymmetric (M-G02, M-G03) | finite difference, 3 modes | rtol T_PAIR_FD or T_PAIR_SYM exceeded |
| H3 | Neighbor list equals direct (M-G04) | 1000 seeded boxes | one missing or duplicate active pair, or T_NEIGH exceeded |
| H4 | Energy, force, virial match references (M-G05) | LAMMPS fixtures; NIST table | any case outside T_LAMMPS, or outside half a unit of NIST's last printed digit |
| H5 | Integrator is second order and reversible (M-G06) | free particle, oscillator, reversal | order outside T_ORDER, reversal error > 1e-10 |
| H6 | NVE is stable (M-G07) | 256-atom fixture at dt 0.002 and 0.001 | `max|E-E0| / max(|E0|, K0)` > T_NVE, ratio < T_DT_RATIO, or \|slope\|x window > rms fluctuation |
| H7 | MC samples Boltzmann (M-G08) | 3-state chain; two-atom radial histogram | any bin more than 5 sigma from exact |
| H8 | Resume is exact (M-G09) | stop at step k, resume, compare bytes | any differing byte; a tampered checkpoint accepted |
| H9 | Bad input never succeeds (M-G11) | malformed suite | any accepted case, or a manifest with `accepted` |
| H10 | Equilibrium agrees with NIST EOS (M-G10) | 5 seeds, two preregistered state points, N=864 | T_EOS not met |
| H11 | Neighbor lists lower cost without changing results (M-H4, E-M04) | scaling benchmark | log-log slope of force-evaluation time (not list build or full step) from N>=2048 outside [0.9, 1.2], or forces differ beyond T_NEIGH |

| Given | When | Then | Req / test |
|---|---|---|---|
| a valid NVE config | `bmat run` | manifest `succeeded`/`accepted` with C3 artifacts | FR-M04, `md_run_writes_artifacts` |
| an MC config | run finishes | thermo has moves and acceptance, no time column | FR-M04, `mc_has_no_time` |
| a run stopped at step k | `resume` | outputs equal the uninterrupted run | FR-M05, `resume_is_bitwise_identical` |
| `max_steps: 1` relax | run | `nonconverged`, `partial` | FR-M07, `relax_nonconverged` |
| 64 atoms, 10 frames | `analyze msd` | limitation `"diffusion_unavailable: too_few_frames"` | FR-M06, `diffusion_unavailable_reasons` |
| `/in/cancel` appears | worker polls | terminal `cancelled` within 5 s | NFR-M01, `test_worker_cancels` |

### Fault-injection matrix

| ID | One change | Expected |
|---|---|---|
| F-M1 | Flip LJ force sign (mutant) | `lj` and `lammps` tests fail |
| F-M2 | Use `energy_shift` where the fixture says `force_shift` | force comparison fails |
| F-M3 | Remove the `d < rc` check (mutant) | tests fail |
| F-M4 | Count each pair twice (mutant) | tests fail |
| F-M5 | Omit the minimum-image correction (mutant) | tests fail |
| F-M6 | Flip one checkpoint byte | `incompatible_checkpoint`, exit 0 with terminal `failed` in worker mode |
| F-M7 | `seed + 1` inside `stream_seed` (mutant) | plan 01's `stream_seed_formula` fails (the resume test cannot see it: both runs use the same mutant) |
| F-M8 | `dt: 0.1` on the NVE fixture | `non_finite` or `mat.nve_drift`; never `accepted` with drift > T_NVE |

## Execution contract: one shot, nothing left open

The program contract applies. Added:
- Evidence goes to `release/evidence/02/`, each file naming git commit, config SHA-256, host and date.
- E-M plan files (`tools/experiments/mat/*.plan.json`) are committed before the run they govern. Thresholds are not edited after results.
- A nonzero hypothesis failure in an experiment (H10, H11) stops the plan and is reported with raw data. Do not widen a margin.
- Run ends with `blood check`, `blood test`, `blood lint`, a release build and `tools/ci.py all` passing on branch `plan/02`.

## Preflight gate

| Needed | If missing |
|---|---|
| Plan 01 merged: workspace builds, every signature in "Consumes from plan 01" exists and its tests pass, argv reading proven by a probe | stop |
| Docker daemon answers | stop (Task 8 onward) |
| Network access to PyPI and nist.gov for the first harness build | stop |
| >= 20 GB free disk | stop |
| Load: `tools/heavy.py` waits by itself | none |

## Global Constraints

Program "Global Constraints" apply, and every task is closed by the program's "Review of every task". A pytest that starts `bmat`, Blood or Docker is marked `heavy`. Added: kernels take no `needs` rows; all atom loops are in ascending index order; reductions use `core.sums`; no `@overflow(wrap)` outside `core.random`; every size product goes through `core.matrix.checked_mul`. Builds, `blood test` with slow tests, `docker build`, the reference harness and gate runs go through `python3 tools/heavy.py --`; benchmarks and timings use `python3 tools/heavy.py --exclusive --`. Every config this plan generates sets `memory_budget_mib: 2048` (D26) unless the case tests the budget. The plan edits only its owned paths.

## Review Focus

1. The force-shifted force sign and its `rc/r` factor (Task 2).
2. Cell lists with 2 cells per axis, and unwrapped displacement in the rebuild rule.
3. Anything a resume needs that the checkpoint does not hold.
4. RDF normalization with `N(N-1)` and the MSD origin count `F-m`.
5. Experiment drivers: NIST convention (r_c 2.5, force shift, configurational pressure) matched exactly.

## Decisions (all settled)

| # | Decision |
|---|---|
| P1 | Min image `d - L*round_ties_even(d/L)`: a tie at ±L/2 keeps its sign, so `mi(-d) == -mi(d)`. Wrap: `k = floor(x/L)`; `w = x - L*k`; if `w < 0` then `w += L`, `k -= 1`; if `w >= L` then `w = 0`, `k += 1`; `image += k` |
| P2 | Require `cutoff + skin <= min(L)/2` (skin 0 for direct). Any axis with fewer than 3 bins: build the list by direct enumeration |
| P3 | `mc` requires `neighbors.kind = direct`, else `unsupported_model` |
| P4 | Minimizer FIRE (Bitzek 2006), fixed cell. `energy_tol` is per atom: `|E_n - E_{n-1}| / N`, because total energy at N = 2048 has float spacing near 2e-12 |
| P5 | Input structures with any pair closer than 0.5 sigma are `overlapping_atoms` |
| P6 | `config.json` follows plan 01's `config.schema.json`: sampler kinds `nve`, `mc_nvt`, `relax`; `analyze` has `definition` = `{"kind":"rdf",bins,r_max}`, `{"kind":"msd",max_lag_frames}` or `{"kind":"vacancy_formation"}` and `inputs:[{name,sha256}]` |
| P7 | MC strides and `warmup_steps` count moves. `tune_moves` is a boolean: when true the step is tuned during the warmup moves and then frozen |
| P8 | Resume: named input `previous` (manifest and `checkpoint.bin` of a cancelled run). The engine writes complete arrays. A crashed run is retried from the start (program C1) |
| P9 | NIST and LAMMPS tolerances are the program's T_LAMMPS |
| P10 | CLI `analyze` defaults: bins 200, `r_max = min(L)/2`, `max_lag_frames = floor(F/2)` |
| P11 | Manifest `summary` holds only `{"value","units"}` numbers, `thermo_columns` and `trace_columns` (plan 01 schema). Text such as an unavailable reason goes in `limitations` |
| P12 | Energy drift scale is `max(|E0|, K0)` (initial total and kinetic energy): `|E0|` alone can be near zero when kinetic and potential energy cancel, while `K0 > 0` sets the size of the energy being exchanged. Summary name `nve_max_energy_dev_over_max_e0_k0` |
| P13 | Confidence intervals from few blocks, segments or seeds use Student t, never a percentile bootstrap (with 5 values it covers about 84%, not 95%) |
| P14 | Evidence rows use program C6. `workerDigests.bmat` is `sha256:` plus the SHA-256 of the binary file that produced the row (D27); `arch` is `arm64` or `amd64` from that binary's `TARGET`. No placeholder digest exists |
| P15 | Experiments and gates run on one frozen build, made after the last commit that changes engine or CLI code. Later evidence commits do not rebuild it |

## Output units

The only statement of unit strings. They go into summary scalars, `.bsar` headers and manifest artifacts. Column units are not written to files; consumers take them from this table.

| Kind | Names | `units` |
|---|---|---|
| summary | `potential_mean`, `potential_stderr`, `energy_potential_final`, `lj_epsilon`, `vacancy_formation_energy`, `virial_pristine` | `epsilon` |
| summary | `temperature_mean`, `temperature_stderr` | `epsilon/k_B` |
| summary | `pressure_mean`, `pressure_stderr` | `epsilon/sigma^3` |
| summary | `cell_x`, `cell_y`, `cell_z`, `lj_sigma`, `lj_cutoff`, `max_displacement` | `sigma` |
| summary | `volume` | `sigma^3` |
| summary | `dt` | `tau` |
| summary | `diffusion`, `diffusion_stderr`, `diffusion_ci_low`, `diffusion_ci_high` | `sigma^2/tau` |
| summary | `<x>_tau_int`, `<x>_blocks`, `mc_acceptance`, `nve_max_energy_dev_over_max_e0_k0`, `lj_cutoff_mode` | `1` |
| column (`thermo`, `relax_trace`) | `step`, `acceptance` | `1` |
| column | `move` | `moves` |
| column | `time` | `tau` |
| column | `potential`, `kinetic`, `total`, `energy` | `epsilon` |
| column | `temperature` | `epsilon/k_B` |
| column | `pressure` | `epsilon/sigma^3` |
| column | `px`, `py`, `pz` | `m*sigma/tau` |
| column | `step_size` | `sigma` |
| column | `max_force` | `epsilon/sigma` |
| column (`rdf`) | `r`; `g` and its standard error | `sigma`; `1` |
| column (`msd`) | `lag_time`; `msd` | `tau`; `sigma^2` |
| artifact | `thermo.bsar`, `relax_trace.bsar`, `rdf.bsar`, `msd.bsar` (columns differ) | `mixed` |
| artifact | `positions.bsar` | `sigma` |
| artifact | `velocities_final.bsar` | `sigma/tau` |
| artifact | `images.bsar`, `ids.bsar`, `steps.bsar` of an md run | `1` |
| artifact | `steps.bsar` of an mc run | `moves` |
| artifact | `checkpoint.bin`, `diagnostics.jsonl` | empty |

An analyze summary holds only the diffusion scalars (`msd`), the four formation scalars (`vacancy_formation`) or nothing (`rdf`).

## File Structure

```text
packages/materials-engine/{package.blood, src/}
  cell lj structure config estimate forces neighbors velocity observables nve mc checkpoint
  outputs run relax rdf msd analyze bench           (each .blood has a _tests.blood sibling)
  lammps_ref_tests.blood  neighbors_property_tests.blood
apps/bmat-cli/{package.blood, src/}   cli worker log (+ tests), malformed_tests.blood, build_info.blood (generated)
reference/lammps/      Dockerfile pyproject.toml uv.lock gen_fixtures.py fetch_nist.py time_snapshots.py test_harness.py
fixtures/reference/materials/lammps/*.json
fixtures/reference/materials/nist/{cuboid.json,eos_lfs_2p5.json,configs/*.json,source/}
fixtures/analytic/materials/bad/*.json
tools/                 mat_mutate.py mat_gates.py mat_harness.py
tools/experiments/mat/ mat_common.py mat_em01.py mat_em02.py mat_em03.py mat_em04.py em0{1..4}.plan.json mg10.plan.json ci.steps.json
tools/tests/           test_mat_*.py, one for each script above, plus test_mat_cli.py and test_mat_worker.py
specs/requirements/02.yaml  specs/coverage/02.yaml
release/evidence/02/
```

Plan 01's `tools/check_mirror.py` enforces the one source, one test file rule; `build_info.blood` is generated and exempt. `main` lives in `cli.blood`, as in `apps/blood-probe`.

## Consumes from plan 01

Plan 01 builds and tests these; this plan calls them and changes none. `core.protocol` and `core.arrayio` are used as plan 01 defines them.

| Module | Signatures |
|---|---|
| `core.errors` | `@derive(std.Eq, std.Show) pub enum core.errors.SimError { InvalidShape{at:str}, InvalidUnits{at:str}, InvalidCell{at:str}, OverlappingAtoms{a:u64,b:u64}, NonFinite{at:str,step:u64}, BudgetExceeded{need:u64,limit:u64}, IncompatibleCheckpoint{at:str}, UnsupportedModel{at:str}, InvalidElectronicState{at:str}, SingularOverlap{at:str}, ConfigDigestMismatch, InputIntegrity{at:str}, Io{at:str} }` |
| `core.errors` | `pub fn core.errors.SimError.code(e: SimError) -> core.protocol.ErrorCode`; `pub fn core.errors.SimError.worker_error(e: SimError) -> core.protocol.WorkerError` (message is the variant's `at` field name, never raw error text); `pub fn core.errors.from_bsar(e: core.arrayio.BsarError) -> SimError`; `pub fn core.errors.from_io(e: std.sys.IoError) -> SimError` |
| `core.testkit` | `pub fn core.testkit.close(a: f64, b: f64, atol: f64, rtol: f64) -> bool`; `pub fn core.testkit.max_abs(xs: [f64]) -> f64`; `pub fn core.testkit.close_scaled(got: [f64], want: [f64], atol: f64, rtol: f64) -> bool` (rtol times `max_abs(want)`; false on length mismatch) |
| `core.units` | `pub enum core.units.UnitSystem { LjReduced, Atomic }`; `pub fn core.units.parse(s: str) -> UnitSystem fails { SimError }`; `pub struct core.units.LjScale { pub sigma_m: f64, pub epsilon_j: f64, pub mass_kg: f64 }`; `pub enum core.units.Quantity { Length, Energy, Time, Temperature, Pressure }`; `pub fn core.units.LjScale.to_si(s, q: Quantity, reduced: f64) -> f64`, `from_si(s, q, si: f64) -> f64`; `pub const core.units.BOLTZMANN_J_PER_K: f64 = 1.380649e-23` |
| `core.vec3` | `pub struct core.vec3.Vec3 { pub x: f64, pub y: f64, pub z: f64 }` (Copy) with `add, sub, scale(k), dot, norm2, norm, is_finite` |
| `core.matrix` | `pub fn core.matrix.checked_mul(a: u64, b: u64) -> u64 fails { SimError }`, `checked_add` likewise (`BudgetExceeded`); `pub struct core.matrix.Matrix { priv rows: u64, priv cols: u64, pub data: Vec<f64> }`; `Matrix.new(rows, cols, max_len: u64) -> Matrix fails {SimError}`, `Matrix.from_vec(rows, cols, move data: Vec<f64>) -> Matrix fails {SimError}`, `rows()`, `cols()`, `get(i,j)`, `set(mut m, i, j, v)`, `row(i) -> [f64]`, `transpose()`, `is_finite()` |
| `core.sums` | `pub struct core.sums.Sum { pub hi: f64, pub lo: f64 }` (Copy), `Sum.zero()`, `add(mut s, x: f64)`, `value(s) -> f64`, `pub fn core.sums.total(xs: [f64]) -> f64` (Neumaier) |
| `core.random` | `pub fn core.random.stream_seed(seed: u64, stream: u64) -> u64`; `pub struct core.random.Stream { priv rng: std.rand.Rng }`; `Stream.open(seed, stream)`, `Stream.from_state(state: u64)`, `state(s) -> u64`, `next(mut s) -> u64`, `below(mut s, n)`, `open_unit(mut s) -> f64`, `normal(mut s) -> f64`; `pub const core.random.VELOCITY: u64 = 1`, `MC: u64 = 2`, `BOOTSTRAP: u64 = 3`, `TEST: u64 = 100`. The source of `stream_seed` contains the literal `seed + stream * std.rand.SPLITMIX_GAMMA` once (mutant M5) |
| `core.stats` | `mean(xs) -> f64`, `variance(xs) -> f64`, `autocorr(xs, max_lag: u64) -> Vec<f64>`, `tau_int(xs) -> f64`; `pub struct core.stats.Estimate { pub mean: f64, pub stderr: Option<f64>, pub ci_low: Option<f64>, pub ci_high: Option<f64>, pub blocks: u64, pub block_len: u64, pub tau_int: f64, pub n: u64 }`; `block_estimate(xs: [f64]) -> Estimate` (no error bar below 5 blocks); `t975(df: u64) -> f64`; `bootstrap_ci(values, resamples: u64, mut rng) -> Option<(f64, f64)>` |
| `core.runconfig` | `pub fn core.runconfig.read_verified(path: str, expected_hex: Option<str>, max_bytes: u64) -> Vec<u8> needs { std.sys.Fs } fails { SimError }`; `pub struct core.runconfig.Header { pub schema_version: str, pub edition: str, pub action: str, pub units: str, pub seed: u64 }` and `header(bytes: [u8]) -> Header fails { SimError }` |
| `core.cancel` | `pub struct core.cancel.Poll { priv in_dir: Option<str>, priv interval_ns: u64, priv last_ns: u64, priv seen: bool }`; `Poll.new(in_dir: str, interval_ns: u64) -> Poll`, `Poll.never() -> Poll`, `requested(mut p) -> bool needs { std.sys.Fs }` (callers use 100 ms) |
| `core.manifest` | `pub struct core.manifest.Scalar { pub name: str, pub value: f64, pub units: str }`; `pub fn core.manifest.summary_json(scalars: [Scalar], thermo_columns: [str], trace_columns: [str]) -> str fails { SimError }`; `pub fn core.manifest.validity(o: core.protocol.Outcome) -> str`; `pub fn core.manifest.put_array(out_dir: str, file: str, kind: str, move bytes: Vec<u8>) -> core.protocol.Artifact needs { std.sys.Fs } fails { SimError }`; `pub fn core.manifest.put_file(out_dir: str, file: str, kind: str, move bytes: Vec<u8>) -> core.protocol.Artifact needs { std.sys.Fs } fails { SimError }`; `pub fn core.manifest.read_verified(dir: str, expected_sha256: str) -> core.protocol.Manifest needs { std.sys.Fs } fails { SimError }`; `pub fn core.manifest.read_artifact(dir: str, a: core.protocol.Artifact) -> Vec<u8> needs { std.sys.Fs } fails { SimError }` (length and digest checked; mismatch is `InputIntegrity`) |

Also from plan 01, outside `core.*`:

- `workspace.blood` and both `package.blood` files (`materials-engine`: caps `.Fs, .Stdio`, test dependency `verify`; `bmat-cli`: caps `.Fs, .Env, .Stdio, .Clock`, entry `app.bmat.cli.main`), plus the placeholder `cli.blood` and `cli_tests.blood` that Task 16 replaces. This plan edits no manifest.
- `python3 tools/build.py` builds `dist/bin/<target>/bmat` and writes `apps/bmat-cli/src/build_info.blood` (`namespace app.bmat.build`, `pub const GIT: str`, `pub const TARGET: str`), with `BLOOD_CPU=generic`.
- `tools/heavy.py`, `tools/check_mirror.py`, `tools/check_ownership.py`, `tools/trace.py`.
- `fixtures/analytic/student_t.json` (the table behind `t975`).
- `packages/contracts/fixtures/estimate/materials.json` and the config, manifest and protocol schemas.

## Parallel groups

A group starts when everything in "Waits for" is committed. Groups with satisfied waits run at the same time. Paths are relative to `packages/materials-engine/src/` unless they start with a top-level directory. Each agent commits only its own files.

| Group | Tasks | Files owned | Waits for |
|---|---|---|---|
| G1 cell | 1 | `cell*` | plan 01 |
| G2 potential | 2 | `lj*` | plan 01 |
| G3 kinetics | 7 | `velocity*`, `observables*` | plan 01 |
| G4 checkpoint | 11 | `checkpoint*` | plan 01 |
| G5 harness | 8, Python and fixtures | `reference/lammps/`, `fixtures/reference/materials/`, `tools/mat_harness.py`, its test, `ci.steps.json` | plan 01 |
| G6 geometry | 3, then 4 | `structure*`, `config*`, `estimate*` | G1; Task 4 also G2 |
| G7 forces | 5, then 6 | `forces*`, `neighbors*` | G1, G2 |
| G8 structure analysis | 14 | `rdf*`, `msd*` | G1 |
| G9 engine comparison | 8, Blood tests | `lammps_ref_tests.blood` | G5, Task 5 |
| G10 samplers (three agents) | 9; 10; 13 kernel | `nve*` (and `lammps_ref_tests.blood`); `mc*`; `relax*` | 9: G3, G6, G7, G9. 10: G6, Task 5. 13: Task 6 |
| G11 mutation | 19 | `tools/mat_mutate.py`, its test, `release/evidence/02/mutation.json` | G2, G7 |
| G12 orchestration | 12, then 13 wiring, then 15 | `outputs*`, `run*`, `relax*`, `analyze*`, one added assert in `nve_tests.blood` | G4, G8, G10 |
| G13 CLI | 16, then 17 | `apps/bmat-cli/src/`, `tools/experiments/mat/mat_common.py`, `tools/tests/test_mat_{common,cli,worker}.py` | G5, G12 |
| G14 robustness | 18 | `apps/bmat-cli/src/malformed_tests.blood`, `fixtures/analytic/materials/bad/`, validation fixes in `config*`, `estimate*`, `structure*`, `checkpoint*`, `worker*` | G13 |
| G15 benchmark | 20 | `bench*`, `apps/bmat-cli/src/cli*`, `mat_em04.py`, `em04.plan.json` | G13 |
| G16 convergence | 21 | `mat_em02.py`, `em02.plan.json` | G13 |
| G17 fluid | 22 | `mat_em01.py`, `em01.plan.json`, `mg10.plan.json` | G13 |
| G18 vacancy | 23 | `mat_em03.py`, `em03.plan.json` | G13 |
| G19 runs and gates | experiment runs of 20 to 23, then 24 | `release/evidence/02/`, `specs/requirements/02.yaml`, `tools/mat_gates.py` | G11, G14 to G18, then one frozen build (P15) |

Longest chain: Tasks 1, 5, 6, 9, 12, 13 wiring, 15, 16, 17, then 18, the coverage and mutation pass (last code change), the frozen build, the experiment runs and 24.

## Tasks

Paths in tasks are relative to each package's `src/`. Commands below: `blood test <source file>` runs its sibling tests. "Expect FAIL" means a compile error for a missing name or a failed assert. Every `blood` command runs with `BLOOD_CPU=generic`; heavy ones go through `python3 tools/heavy.py --` with `BLOOD_JOBS=4`.

### Task 1: Orthorhombic periodic cell and image counters

**Files:** Create `packages/materials-engine/src/{cell,cell_tests}.blood`. `package.blood` (dependency `blood-core`, test dependency `verify`, `caps: [.Fs, .Stdio]`) is plan 01's and frozen.
**Interfaces:** Produces `pub struct mat.cell.Cell { pub lx: f64, pub ly: f64, pub lz: f64 }`; `Cell.new(l: [f64]) -> Cell fails {SimError}` (3 finite positive values); `volume()`, `min_length()`, `min_image(c, d: Vec3) -> Vec3`, `wrap(c, x: Vec3, mut image: [i32]) -> Vec3`, `unwrapped(c, x: Vec3, image: [i32]) -> Vec3`, `check_cutoff(c, rc: f64, skin: f64) fails {SimError}` (P1, P2).

- [ ] Tests: `tie_rule` (L=10: `min_image((5,0,0)).x == 5.0`, `(-5,..) == -5.0`, `(6,..) == -4.0`), `antisymmetric` (10^4 random d, exact negation), `wrap_invariance` (`wrap(x + 3L)` within 1e-12 of `wrap(x)`, image differs by 3), `wrap_tiny_negative` (`x = -1e-17` gives `0 <= w < L`, and `unwrapped` within 1e-15 of x), `wrap_just_below_multiple` (L = 6.108086103022395, x = the next double below `-5L`, built with `std.f64.from_bits((-5.0*L).to_bits() + 1)`: `0 <= w < L`, image -6, `w + image*L` within 1e-14 of x), `wrap_smallest_negative` (same L, `x = -5e-324`: `w == 0.0`, image 0), `invalid_cells` (zero, negative, NaN, two values: `invalid_cell`), `cutoff_too_large` (L=5, rc=2.5, skin=0.3: `invalid_cell`), `non_cubic` (cell (10,8,4): volume 320; `check_cutoff(2.5, 0)` fails; `wrap((11,-1,5))` is (1,7,1) with images (1,-1,1); `min_image((6,5,3))` is (-4,-3,-1)).
- [ ] Run: FAIL. Implement. Run: PASS. Commit `feat(mat): add periodic orthorhombic cell`.

**Acceptance:** H1 (M-G01).

### Task 2: Lennard-Jones pair potential, three cutoff modes

**Files:** Create `lj.blood`, `lj_tests.blood`.
**Interfaces:** Produces `pub enum mat.lj.Cutoff { Truncate, EnergyShift, ForceShift }`; `pub struct mat.lj.Lj { pub sigma, epsilon, rc: f64, pub mode: Cutoff, priv u_rc: f64, priv du_rc: f64 }`; `Lj.new(sigma, epsilon, rc, mode) fails {SimError}`; `eval(p, r2: f64) -> (f64, f64)` returning `(energy, f_over_r)` so that the force on i is `f_over_r * r_ij`, `r_ij = r_i - r_j`; `(0,0)` when `r2 >= rc^2`.

The only statement of the formulas:

```text
s6 = (sigma^2/r^2)^3
u(r)  = 4 eps (s6^2 - s6)
g(r)  = 24 eps (2 s6^2 - s6) / r^2          (untruncated f_over_r)
u'(r) = -g(r) r
truncate:      U = u(r)                              f_over_r = g(r)
energy_shift:  U = u(r) - u(rc)                      f_over_r = g(r)
force_shift:   U = u(r) - u(rc) - (r - rc) u'(rc)    f_over_r = g(r) + u'(rc)/r
```

(`F(r) = -dU/dr = -u'(r) + u'(rc)`.) `r` needs `sqrt(r2)` only in `force_shift`.

The mutation checks (Task 19) edit literal source, so `lj.blood` contains these lines exactly: `if r2 >= p.rc * p.rc { return (0.0, 0.0) }`, `let f_over_r = g + p.du_rc / r` (force shift), and a single final expression `(energy, f_over_r)` after the mode `match`.

- [ ] Tests: `zero_at_sigma` (truncate, rc 10: `eval(1.0).0 == 0.0`), `minimum` (`r = std.f64.pow(2.0, 1.0/6.0)`: `close(u, -1.0, 1e-12, 0.0)`, `|g*r| < 1e-10`), `finite_difference_all_modes` (r from 0.9 to 2.4 step 0.01, h = 1e-6: `close(g*r, -(U(r+h)-U(r-h))/(2h), 1e-6, 1e-5)`), `force_shift_continuous` (at `rc - 1e-9`: `|U| < 1e-12`, `|g*rc| < 1e-7`), `energy_shift_continuous_force_not`, `beyond_cutoff_zero` (`eval(rc*rc) == (0.0, 0.0)`), `bad_params` (sigma 0, rc NaN: `unsupported_model`), `sigma_epsilon_scaling` (sigma 2, eps 3, truncate, rc 20: `U(2) == 0`, `f_over_r(2) == 18`, `U(2*2^(1/6)) == -3`, 1e-12). `finite_difference_all_modes` runs a second time with sigma 2, eps 3, rc 5 over r from 1.8 to 4.8.
- [ ] Run: FAIL. Implement. Run: PASS. Commit `feat(mat): add Lennard-Jones pair potential`.

**Acceptance:** H2 (M-G02), F-M1, F-M3.

### Task 3: Structure, SC/BCC/FCC builder, vacancy by ID

**Files:** Create `structure.blood` and tests.
**Interfaces:** Produces `pub struct mat.structure.Structure { pub cell: Cell, pub mass: f64, pub ids: Vec<u32>, pub pos: Vec<f64>, pub images: Vec<i32>, pub provenance: Provenance }` (pos, images are 3N flat); `pub enum mat.structure.Lattice { Sc, Bcc, Fcc }`; `build(lat, replicas: [u64], density: f64, mass: f64) -> Structure fails {SimError}`; `remove_atom(s, id: u32, parent_sha256: str) -> Structure fails {SimError}` (unknown id: `invalid_shape`; remaining ids unchanged); `validate(s, sigma: f64) fails {SimError}` (lengths, unique ids, finite, P5 overlap under the minimum image, N <= 32768); `n()`, `position(i) -> Vec3`.

Conventional cell `a = (basis/density)^(1/3)`, basis 1, 2, 4; `cell = replicas*a`; order ix, iy, iz, basis with basis innermost; ids 1..N.

- [ ] Tests: `fcc_256` (`build(.Fcc,[4,4,4],0.8,1.0)`: n 256, `close(n/volume, 0.8, 1e-14, 0.0)`), `counts` (sc 27 for 3^3, bcc 54), `fcc_neighbor_shell` (atom 0 has 12 neighbors at `a/sqrt(2)`), `vacancy_keeps_ids` (remove id 7: n 255, ids skip 7), `overlap` (sigma 2: a pair at 0.9 is `overlapping_atoms`, at 1.1 it is accepted; a pair 0.3 apart only across a periodic face is rejected), `bad_build_inputs` (a zero replica count, density 0: `invalid_shape`), `remove_unknown_id` (`invalid_shape`), `duplicate_id_rejected`, `too_many_atoms` (`budget_exceeded`).
- [ ] Run: FAIL. Implement. Run: PASS. Commit `feat(mat): add lattice builder and vacancy`.

**Acceptance:** M-D01, H9.

### Task 4: Config decoding, validation and resource estimate

**Files:** Create `config.blood`, `estimate.blood` and tests.
**Interfaces:** Consumes `core.runconfig`, `Structure`, `Lj`. Produces `pub struct mat.config.MatConfig` mirroring C1 (all blocks `@std.Json(deny_unknown_fields)`), `pub enum mat.config.Sampler { Nve{dt,steps}, McNvt{temperature,moves,initial_step: f64, tune_moves: bool}, Relax{force_tol,energy_tol,max_steps} }` (tagged by `kind`), `pub enum mat.config.Definition { Rdf{bins: u64, r_max: f64}, Msd{max_lag_frames: u64}, VacancyFormation }`, `decode(bytes: [u8]) -> MatConfig fails {SimError}`; `pub struct mat.estimate.Estimate { atoms, frames, memory_bytes, disk_bytes, pair_evals: u64 }`, `estimate(c: MatConfig, input_bytes: u64) -> Estimate fails {SimError}` (`input_bytes` is the total size of the verified inputs, 0 for md, mc, relax and for the CLI `estimate` command; fails `budget_exceeded` when memory exceeds `execution.memory_budget_mib`).

Estimate, all through `checked_mul`/`checked_add`: `nb = ceil((4 pi/3)(rc+skin)^3 * N/V / 2) + 1` pairs per atom; `frames = steps/trajectory_stride + 1`; `memory = 16 MiB + 256 N + 6 N nb + 36 N frames + 96 (steps/thermo_stride + 1)`; `disk` = the frame and thermo terms plus 128 N; `pair_evals` = `steps*N*nb` (md, relax) or `moves*(N-1)` (mc). `skin = 0` for `direct`; for `mc` read `moves` as `steps`; `relax` uses `frames = 1` and `max_steps` thermo rows; `analyze` reports 16 MiB plus `input_bytes`. Plan 04 implements the same formula, checked by the shared fixture `packages/contracts/fixtures/estimate/materials.json` (created by plan 01).

Presence follows program C1: `md`, `mc`, `relax` require `sampler` and reject `definition` and `inputs`; `analyze` requires `definition` and `inputs` and rejects `sampler` (so `MatConfig.sampler`, `definition`, `inputs` are `Option`). For `md` and `mc` only, `initial_temperature` must be positive. Validation also rejects: `threads != 1`, `backend != "scalar"`, `dt <= 0`, stride 0, `warmup_steps > steps`, P3, `species.len != 1`, `r_max` above half the box, `bins` outside 1..=10000, `max_lag_frames = 0`, `remove_com` with N < 2, MC `temperature <= 0`, `initial_step <= 0`, `moves = 0`, `steps = 0`, `force_tol <= 0`, `energy_tol < 0`, `max_steps = 0`, `skin < 0`, `mass <= 0`, a sampler kind that does not match the action, md without `sampler`, analyze without `definition` or without `inputs`. All of these are `invalid_shape` except `threads`, `backend`, P3 and `species.len`, which are `unsupported_model`.

- [ ] Tests: `decodes_program_example` (the C1 example with a valid 4-atom structure), `unknown_key_rejected`, `analyze_with_sampler_rejected`, `md_with_definition_rejected`, `md_with_inputs_rejected`, `rejections` (one table row per rejection above with its literal code, plus the accepted base config), `estimate_formula` (hand-computed in the test for N=256, rc 2.5, skin 0.3, 10000 steps), `estimate_matches_shared_fixture`, `estimate_rejects_huge` (`steps` 10^12: `budget_exceeded`, no allocation), `estimate_analyze` (`input_bytes` 1000: 16,778,216), `budget_boundary` (analyze, budget 17 MiB: `input_bytes` 1,048,576 passes, 1,048,577 is `budget_exceeded`), `too_many_atoms_estimate` (N = 32,769: `budget_exceeded`).
- [ ] Run: FAIL. Implement. Run: PASS. Commit `feat(mat): decode configs and estimate resources`.

**Acceptance:** H9, NFR-M03.

### Task 5: Direct forces

**Files:** Create `forces.blood` and tests.
**Interfaces:** Produces `pub struct mat.forces.ForceResult { pub f: Vec<f64>, pub potential: f64, pub virial: f64 }`; `direct(cell: Cell, lj: Lj, pos: [f64], mut out: ForceResult) fails {SimError}`; `add_pair(...)` shared with Task 6. Loop `i < j` once, `virial = sum r_ij . F_ij` (compensated); `add_pair` contains exactly `let d = cell.min_image(rij)` and `pe.add(u)` (mutants M3, M4); `r2 == 0` or non-finite is `overlapping_atoms` / `non_finite`.

- [ ] Tests: `two_atoms_analytic` (separation 1.5 along x: force and energy equal `eval`, `virial == g*r2`), `equal_and_opposite` (64 random non-overlapping atoms: `|sum F| <= 1e-12 * max|F|`), `translation_invariant`, `permutation_invariant`, `coincident_atoms` (code `overlapping_atoms`).
- [ ] Run: FAIL. Implement. Run: PASS. Commit `feat(mat): add direct force evaluation`.

**Acceptance:** H2 (M-G03), F-M4, F-M5.

### Task 6: Cell list and Verlet list

**Files:** Create `neighbors.blood`, `neighbors_tests.blood`, `neighbors_property_tests.blood`.
**Interfaces:** Produces `pub struct mat.neighbors.Verlet { pub start: Vec<u64>, pub j: Vec<u32>, pub ref_pos: Vec<f64>, pub rebuilds: u64 }` (half list, `i < j`, `j` ascending within `i`); `build(cell, rc, skin, pos, images) -> Verlet fails {SimError}`; `from_ref(cell, rc, skin, ref_pos: [f64], rebuilds: u64) -> Verlet fails {SimError}` (builds from the wrapped copy of `ref_pos` and keeps `ref_pos` bit for bit); `needs_rebuild(v, cell, pos, images, skin) -> bool` (the Euclidean norm of some atom's unwrapped displacement since build exceeds `skin/2`); `forces(cell, lj, pos, v, mut out) fails {SimError}`.

Algorithm: bins per axis `floor(L/(rc+skin))`; if any < 3 use all pairs, else visit the 27 neighboring bins with periodic wrap and keep `j > i`; keep `r2 <= (rc+skin)^2`; sort each row. `needs_rebuild` ends in the expression `moved > half_skin` (mutant M7). Ordering fixes the summation order, so a list rebuilt from `ref_pos` is identical.

- [ ] Tests: `verlet_matches_direct_small_box` (box with exactly 2 bins per axis: no duplicate pair, energy equal), `rebuild_threshold` (move one atom `0.49*skin` along x: false; `0.51*skin`: true; `0.3*skin` along each of x, y, z, norm `0.52*skin`: true), `rebuild_across_boundary` (crossing the face with image update does not trigger), and the property test:

```blood
test "verlet equals direct over 1000 cases" {
    verify.property(seed: 4, trials: 1000) { mut t => neighbor_case(mut t) }
}
```

`neighbor_case` draws N 2..200, edges `[2(rc+skin), 6(rc+skin)]` per axis, jittered grid positions, then displaces atoms by less than `skin/2` after the build and asserts the set of pairs with `r < rc` is covered exactly once and `close_scaled` of forces, energy, virial at 0, 1e-10.
- [ ] Run: FAIL. Implement. Run: PASS. Commit `feat(mat): add cell list and Verlet neighbor list`.

**Acceptance:** H3 (M-G04).

### Task 7: Velocity initialization and observables

**Files:** Create `velocity.blood`, `observables.blood` and tests.
**Interfaces:** Produces `initialize(n: u64, mass, temperature: f64, remove_com: bool, mut rng) -> Vec<f64> fails {SimError}`; `dof(n, remove_com) -> u64` (`3n-3` or `3n`); `kinetic(vel, mass) -> f64`; `temperature(kinetic, dof) -> f64` (`2K/dof`, k_B = 1); `momentum(vel, mass) -> Vec3`; `pressure_md(kinetic, virial, volume) -> f64` = `(2K+W)/(3V)`; `pressure_mc(n, temperature, virial, volume) -> f64` = `n T/V + W/(3V)`.

`initialize`: normals times `sqrt(T/m)`, atom order then x,y,z; subtract centre-of-mass velocity; scale so the estimator equals T exactly. Velocities are never rescaled afterwards.

- [ ] Tests: `exact_initial_temperature` (`close(T, 1.2, 1e-13, 0.0)` and `norm(momentum) < 1e-12`), `two_particle_kinetic` (mass 2, velocities (1,0,0), (-1,0,0): K = 2.0, momentum zero), `dof_values`, `pressure_formulas` (hand numbers), `same_seed_same_velocities`, `without_com_removal` (`remove_com = false`, N 8: T exact with 24 degrees of freedom, `norm(momentum) > 0`).
- [ ] Run: FAIL. Implement. Run: PASS. Commit `feat(mat): add velocity initialization and observables`.

**Acceptance:** M-D05, H6.

### Task 8: LAMMPS and NIST reference harness

**Files:** Create `reference/lammps/{Dockerfile,pyproject.toml,uv.lock,gen_fixtures.py,fetch_nist.py,time_snapshots.py,test_harness.py}`, `fixtures/reference/materials/nist/source/` (the two downloaded pages and the tarball), `tools/mat_harness.py`, `tools/tests/test_mat_harness.py`, `tools/experiments/mat/ci.steps.json`, `fixtures/reference/materials/{lammps,nist}/*.json`, `packages/materials-engine/src/lammps_ref_tests.blood`. The harness is developer-only; the last Blood step waits for Task 5.
**Interfaces:** Fixture JSON: `{"schema":"reference/1","engine":{"name":"lammps","version","wheel","image_digest"},"input_sha256","convention":{"cutoff_mode","cutoff","sigma","epsilon"},"cell":[3],"positions":[[3]],"energy_total","forces":[[3]],"virial"}`; short-run fixtures add `velocities`, `dt`, `steps`, `final_positions`, `final_energy_total`.

Mapping to LAMMPS (read at docs.lammps.org on 2026-12-30: `pair_lj`, `pair_modify`, `pair_lj_smooth_linear`, `compute_pressure`):

| Ours | LAMMPS |
|---|---|
| `truncate` | `pair_style lj/cut rc`, `pair_modify shift no tail no` |
| `energy_shift` | `pair_style lj/cut rc`, `pair_modify shift yes tail no` |
| `force_shift` | `pair_style lj/smooth/linear rc`: `E = phi(r) - phi(rc) - (r-rc) phi'(rc)`; package EXTRA-PAIR; no shift/tail options |
| virial W | `compute w all pressure NULL virial`, then `W = 3 V w` |

Both use `units lj`, `boundary p p p`, `neigh_modify delay 0 every 1 check yes`, forces read per atom and sorted by id. Cases (each in three modes): the four NIST configurations at rc 3.0 and 2.5; jittered FCC 256 at density 0.8; two atoms at r = 0.95, 1.2, 2.4; one NVE run of 100 steps, 256 atoms, dt 0.002, velocities stored in the fixture.

NIST source: page `https://www.nist.gov/mml/csd/chemical-informatics-group/lennard-jones-fluid-reference-calculations-cuboid-cell` (SRD 173) and tarball `https://www.nist.gov/document/ljsampleconfigurations-targz`, SHA-256 `3082426689d384196295709961056c7b833c6e525fd890b8eb3933cb1ea100ba` (downloaded 2026-12-30). Its convention column "LFS, rc*=3.0" equals our `force_shift`; "LRC" columns are `truncate` plus a tail term U_LRC listed separately (compare U_pair only). `W_pair = -sum r dV/dr` equals our W. Positions are centred on the origin, so wrap them. The EOS page `https://www.nist.gov/mml/csd-mml/informatics/lammps-md-equation-state-pressure-vs-density-linear-force-shifted-potential` (LFS at 2.5 sigma, N=10000, with standard errors) feeds Task 22. `fetch_nist.py [--cuboid-url U] [--eos-url U] [--tarball-url U]` (defaults are the NIST URLs) parses both tables into JSON, keeping each number's printed string so precision is known, and fails if the tarball hash differs. `time_snapshots.py` is the in-container half of Task 20's `--lammps-timing`. LAMMPS numbers are written with 17 significant digits. `test_mat_harness.py` (heavy, real container) runs `mat_harness.py --out <tmp>` and asserts the JSON lists the three harness scripts with their branches.

- [ ] Write `test_harness.py` (marked `heavy`, it uses Docker): asserts `"EXTRA-PAIR" in lmp.installed_packages` and that `require_package([])` raises; `fetch_nist.py` on `file://` copies of the source pages reproduces the committed JSON, and on an altered tarball exits non-zero; `time_snapshots.py` on one 256-atom snapshot reports positive "Pair" and "Loop" times; `lj/smooth/linear` two-atom energy equals the Task 2 formula evaluated in Python; fixtures have all keys; parsed NIST table has 4 configurations x 3 schemes. Run `python3 tools/heavy.py -- docker build reference/lammps`, then `docker run ... pytest` the same way: expect FAIL (no generator). If EXTRA-PAIR is absent, stop and report.
- [ ] Implement the two scripts; generate fixtures; commit them.
- [ ] Write `lammps_ref_tests.blood`: `lammps_matches_all_modes` (energy and virial `close(.., 1e-10, 1e-8)`, forces `close_scaled(.., 1e-10, 1e-8)`), `nist_table` (each value within half a unit of its last printed digit). Run: expect FAIL only if the engine disagrees; prove the test can fail by F-M2 once and record the output.
- [ ] Commit `test(mat): add LAMMPS and NIST reference fixtures`.

**Acceptance:** H4 (M-G05), M-D08, F-M2.

### Task 9: Velocity-Verlet NVE

**Files:** Create `nve.blood` and tests; extend `lammps_ref_tests.blood` with `lammps_short_nve`.
**Interfaces:** Produces `half_kick_drift(mut vel: [f64], mut pos: [f64], mut images: [i32], f: [f64], mass, dt, cell: Cell)` and `half_kick(mut vel, f_new, mass, dt)`; `pub struct mat.nve.State { pos, images, vel, force: ForceResult, list: Option<Verlet>, step: u64 }`; `step(mut s, cfg) fails {SimError}`.

Order: `v += dt/2 F/m`; `x += dt v`; wrap and count images; rebuild if needed; evaluate; `v += dt/2 F/m`; check finite; only then increment `step`.

- [ ] Tests: `half_kick_uses_mass` (m 4, F (8,0,0), dt 0.5, v 0: after `half_kick_drift`, `v.x == 0.5` and x moved 0.25; after `half_kick` with the same F, `v.x == 1.0`), `verlet_trajectory_matches_direct` (256 atoms, 200 steps, skin 0.3: `rebuilds >= 2`, positions within 1e-9 of the direct run), `lammps_short_nve` (in `lammps_ref_tests.blood`, Verlet list, 100 steps from the fixture: every position within 1e-8 sigma of `final_positions` under the minimum image; total energy `close(.., 1e-10, 1e-8)` to `final_energy_total`), `free_particle` (zero force, 1000 steps: unwrapped x within 1e-12 of `x0 + v t`), `harmonic_order` (test-side `F=-x`, dt 0.02 and 0.01 to t=10: `log2(err1/err2)` in [1.8, 2.2]), `time_reversal` (108 atoms, 100 steps, negate v, 100 steps: positions within 1e-10), `nve_fixture_stable` (`@tag("science")`, FCC 4x4x4, rho 0.8, T 1.2, force_shift 2.5, 10000 steps at dt 0.002 and 20000 at 0.001: `max|E-E0| / max(|E0|, K0) <= 1e-3` (computed in the test; Task 12 adds the assert that it equals summary `nve_max_energy_dev_over_max_e0_k0`); rms ratio >= 3; `|slope| * window <= rms`; `norm(momentum) < 1e-9`).
- [ ] Run: FAIL. Implement. Run: PASS (the slow test through `tools/heavy.py`). Commit `feat(mat): add velocity-Verlet NVE`.

**Acceptance:** H5 (M-G06), H6 (M-G07), H4.

### Task 10: Metropolis NVT

**Files:** Create `mc.blood` and tests.
**Interfaces:** Produces `accept(delta_u: f64, temperature: f64, u: f64) -> bool` (`ln u < min(0, -delta_u/T)`); `pub struct mat.mc.State { pos, images, step_size: f64, energy, virial: f64, attempted, accepted, window_accepted, move_index: u64, rng }`; `move_once(mut s, cfg) fails {SimError}`; `delta(cell, lj, pos, i, trial: Vec3) -> (f64, f64)` (dU, dW); `tune(step: f64, acceptance: f64, sigma: f64, lmin: f64) -> f64`; `energy_drifted(running: f64, full: f64) -> bool` (`|running - full| > 1e-8 * |full|`). `State` also has `recompute_warnings: u64`.

One move: pick `i = below(N)`, three uniforms give `(2u-1)*step_size`, then one `open_unit`; the draws happen in that order even when rejected. A rejected move is a sample. Tuning (only if `tune_moves`): while `move_index < warmup_steps`, every `10 N` moves set `step *= clamp(acceptance/0.4, 0.5, 1.5)`, bounded to `[1e-4 sigma, min(L)/2]`; frozen afterwards. Every `1000 N` moves recompute U and W; if `energy_drifted` for either, `recompute_warnings` grows by one (running values are kept). The count is the field `energy_recompute_warnings` of the `mat.mc_tuned` diagnostics line, which every mc run writes.

- [ ] Tests: `accept_ratio` (`accept(1.0, 1.0, 0.367)` true, `(1.0, 1.0, 0.368)` false, `(1.0, 2.0, 0.606)` true, `(1.0, 2.0, 0.607)` false, downhill always true), `three_state_boltzmann` (energies 0, 0.5, 1.5, T 1, symmetric proposal, 10^6 steps using `accept`: each frequency within 5 binomial sigma x sqrt(10) of `exp(-E)/Z`), `two_atom_radial_distribution` (L 6, rc 2.5, T 1.5: histogram of r in [0.9, 3.0), normalized over that range, against `r^2 exp(-U(r)/T)` integrated by 1000-point midpoint per bin, 2,000,000 moves after 10,000 discarded, 21 bins of width 0.1, 20 blocks; every bin has block sigma below 5% of its value and lies within 5 sigma), `delta_matches_full_energy` (1e-10), `step_frozen_after_tuning`, `untuned_step_unchanged` (`tune_moves: false`), `tune_values` (`tune(0.1, 0.8, 1, 8) == 0.15`, `tune(0.1, 0.04, 1, 8) == 0.05`, `tune(10, 0.8, 1, 8) == 4`, `tune(1e-4, 0.04, 1, 8) == 1e-4`), `drift_threshold` (`(1 + 2e-8, 1)` true, `(1 + 5e-9, 1)` false), `recompute_warns` (corrupted energy at move `1000 N`: count 1), `accepted_move_updates_state` (500 moves, at least 1 accepted: `energy` and `virial` equal the test's own pair sum, 1e-10), `rejected_move_keeps_state`.
- [ ] Run: FAIL. Implement. Run: PASS. Commit `feat(mat): add Metropolis NVT sampling`.

**Acceptance:** H7 (M-G08).

### Task 11: Checkpoint format

**Files:** Create `checkpoint.blood` and tests.
**Interfaces:** Produces `pub struct mat.checkpoint.Checkpoint { config_sha256: str, engine_version: str, target: str, action: u8, step: u64, rng_state: u64, n: u64, pos, images, vel, force, ref_pos, mc: McScalars, e0: f64, k0: f64, max_rel_dev: f64, drift_warned: bool, rebuilds: u64 }`; `encode(c) -> Vec<u8>`; `decode(bytes, expect_config, expect_version, expect_target) -> Checkpoint fails {SimError}`.

Stored with `put_file(out, "checkpoint.bin", "checkpoint", ..)`. Layout, little-endian: magic `BMCK`, `u16` version 1, `u16` 0, 32-byte config digest, `u16`+UTF-8 version, `u16`+UTF-8 target, `u8` action (0 md, 1 mc), `u64` step, `u64` rng state, `u64` N, pos 3N f64 bits, images 3N i32, vel 3N, force 3N, ref_pos 3N (every block is always 3N long; MC writes zeros for vel, force, ref_pos), MC scalars (step_size, energy, virial, attempted, accepted, window_accepted), `e0`, `k0`, `max_rel_dev` (f64), `drift_warned` (u8), `rebuilds` (u64), then SHA-256 of all preceding bytes. Decode checks length against N (checked arithmetic) before allocating. `ref_pos` is the unwrapped positions at the last list build and is restored verbatim through `from_ref`; a pair that differs at the list radius contributes zero, so sums stay bit identical. MD energy and virial are recomputed by evaluating forces at `pos` with that list. `max_rel_dev` covers every completed step, sampled or not; MC writes zeros for the five drift and rebuild fields.

- [ ] Tests: `round_trip_bits` (includes `-0.0` and a subnormal), `flipped_byte`, `truncated`, and `bad_fields` (each field edited and the trailing SHA-256 recomputed by the test, so the field check itself is reached: magic, format version, action 2, config digest, engine version, `wrong_target`, a `u16` string length past the end, huge N, a file cut before the trailer and rehashed). All give `incompatible_checkpoint`; the unedited rehashed file decodes.
- [ ] Run: FAIL. Implement. Run: PASS. Commit `feat(mat): add checkpoint format`.

**Acceptance:** H8, F-M6.

### Task 12: Run orchestration, artifacts and bitwise resume

**Files:** Create `outputs.blood`, `run.blood` and tests; extend `nve_tests.blood` with the summary-equality assert of Task 9.
**Interfaces:** Consumes `core.protocol.{Emitter, InputRef, EngineId, Outcome, Manifest, write_manifest}`, `core.arrayio.encode_{f64,u32,i32}`, the `core.manifest` helpers. Produces
- `pub struct mat.run.Request { pub config_bytes: Vec<u8>, pub config_sha256: str, pub inputs: Vec<core.protocol.InputRef>, pub inputs_dir: str, pub out_dir: str, pub engine: core.protocol.EngineId, pub stop_after: Option<u64> }`
- `pub struct mat.run.Result { pub outcome: core.protocol.Outcome, pub manifest_sha256: str }`
- `run(req, mut cancel: core.cancel.Poll, mut emit: Option<core.protocol.Emitter>) -> Result needs { std.sys.Fs, std.sys.Stdio } fails { SimError, core.protocol.ProtocolError }` (CLI passes `.None`)

Phases `validate, initialize, equilibrate, sample, commit` (relax: `minimize`). Cancel is polled after each complete step or move; when it turns true emit phase `cancelling`. Metrics go to `Emitter.metrics` as a `Map<str, f64>`, at most 5 per second. On cancel: write partial arrays, checkpoint, manifest `cancelled`/`partial`. On completion: the same, `accepted`. Errors write `diagnostics.jsonl` only and no `accepted` manifest. `IoError` from `write_manifest` is mapped with `from_io`; `Manifest.seed` is `.Some(seed)`. Refuse a non-empty `out_dir`. The manifest is written by `commit_manifest(out_dir: str, m: core.protocol.Manifest) -> str needs { std.sys.Fs } fails { SimError }`.

MD thermo columns `step,time,potential,kinetic,total,temperature,pressure,px,py,pz`; MC `move,potential,temperature,pressure,acceptance,step_size`; names go in `summary.thermo_columns` via `summary_json`. Frames and thermo rows are taken only at multiples of their stride that are greater than `warmup_steps`. `steps.bsar` u32, `positions.bsar` f64 [F,N,3] wrapped, `images.bsar` i32 [F,N,3]; `velocities_final.bsar` MD only. Summary: `<x>_mean`, `<x>_stderr` (omitted when unavailable), `<x>_tau_int`, `<x>_blocks` for potential, temperature, pressure via `block_estimate`; `nve_max_energy_dev_over_max_e0_k0` (P12, over every completed step); `mc_acceptance`; `cell_x`, `cell_y`, `cell_z`; `dt` (md); `lj_sigma`, `lj_epsilon`, `lj_cutoff`, `lj_cutoff_mode` (0 truncate, 1 energy_shift, 2 force_shift); `energy_potential_final`. When a series has no samples (cancel before the first one), all its statistics are omitted, arrays have zero rows, and the outcome stays `cancelled`. An md or mc run with `truncate` adds the limitation `"pressure omits the cutoff impulse term (2*pi/3) rho^2 rc^3 u(rc) g(rc)"`. Every manifest has the limitation `"generic reduced LJ model"`. A drift value above T_NVE adds a limitation, `mat.nve_drift` and sets validity `partial`.

Resume (P8): input `previous` (at `inputs/previous/`) holds the earlier manifest and artifacts; require outcome `cancelled`, verify every listed digest with `read_artifact`, decode the checkpoint, keep rows with `step <= checkpoint.step`, continue, write complete arrays.

- [ ] Tests: `md_run_writes_artifacts` (C3 names, shapes, digests), `mc_has_no_time` (also: no `velocities_final.bsar`), `resume_is_bitwise_identical` (md and mc, 256 atoms, `stop_after` 137: every array, checkpoint and summary byte-equal to the uninterrupted run), `resume_rejects_changed_config`, `resume_rejects_succeeded_run`, `cancel_writes_partial`, `refuses_existing_out`, `drift_is_not_accepted` (dt 0.02 on a dense fixture: outcome `succeeded`, validity `partial`, summary drift > 1e-3, the limitation, exactly one `mat.nve_drift`), `cancel_before_first_sample` (`cancelled`, no statistic keys in summary), `truncate_states_pressure_limitation` (mc and md manifests carry the string; a `force_shift` run does not), `run_summary_has_cell_and_dt` (literal values), `thermo_and_frames_match_state` (cell (10,8,6), mass 2, `thermo_stride == trajectory_stride`: every row has `total == potential + kinetic` and `T == 2K/(3N-3)`; for every frame the test's own pair sum gives U and W, the potential column matches and `P == (2K+W)/(3V)`; K and momentum of the last row match `velocities_final`; each `<x>_mean` equals the mean of its column), `mc_thermo_matches_state` (per frame U equals the test's pair sum, `P == N T/V + W/(3V)`, T equals the configured temperature, `0 < mc_acceptance < 1`), `midrun_nonfinite` (huge dt: `non_finite` or `overlapping_atoms`, only `diagnostics.jsonl`, no manifest), `out_dir_is_a_file` (`io_error`), `commit_write_failure` (`io_error`), `resume_rejects_relax_run` (`incompatible_checkpoint`).
- [ ] Run: FAIL. Implement. Run: PASS. Commit `feat(mat): run md and mc with artifacts and resume`.

**Acceptance:** H8 (M-G09), FR-M05, F-M8, M-D03.

### Task 13: FIRE energy minimization

**Files:** Create `relax.blood` and tests; modify `run.blood` (`relax` action).
**Order:** the kernel and its first four tests come first; `relax_writes_ids`, `relax_nonconverged` and the `run.blood` action follow Task 12.
**Interfaces:** Produces `pub struct mat.relax.Outcome { converged: bool, cancelled: bool, steps: u64, energy: f64, max_force: f64, last_delta_e: f64 }`; `minimize(mut pos, mut images, cell, lj, force_tol, energy_tol, max_steps, mut cancel: core.cancel.Poll, mut trace: Vec<f64>) -> Outcome needs { std.sys.Fs } fails {SimError}`; `converged(max_force, force_tol, e: f64, e_prev: f64, n: u64, energy_tol: f64) -> bool`. Cancel is polled after each step; a cancelled relaxation writes its partial trace and positions, ends `cancelled`/`partial`, and cannot be resumed.

FIRE with semi-implicit Euler, mass 1: `dt0 = 0.002`, `dt_max = 10 dt0`, `n_min = 5`, `f_inc = 1.1`, `f_dec = 0.5`, `alpha0 = 0.1`, `f_alpha = 0.99`. Each step: `P = F.v`; if `|F| > 0`, `v = (1-a) v + a |v| F/|F|` (at `|F| = 0` leave `v` unchanged); if `P > 0` for more than `n_min` steps grow `dt` and shrink `a`; if `P <= 0` set `v = 0`, shrink `dt`, reset `a`. Cap any atom's displacement per step at 0.1 sigma. Converged only when `max_i |F_i| <= force_tol` AND `|E_n - E_{n-1}| / N <= energy_tol`. `relax_trace.bsar` [K,3], named by `summary.trace_columns = ["step","energy","max_force"]`. It also writes `positions.bsar` [N,3] f64, wrapped, and `ids.bsar` [N] u32 in the same atom order. Relax summaries carry the cell, model and `energy_potential_final` scalars of Task 12.

- [ ] Tests: `dimer_reaches_minimum` (truncate rc 10: separation `close(.., 2^(1/6), 1e-8, 0.0)`), `perfect_fcc_converges_in_one_step` (no NaN when every force is exactly zero), `perturbed_fcc_recovers_energy` (1e-9), `both_tolerances_required` (huge `force_tol` with `energy_tol` 0, and huge `energy_tol` with `force_tol` 1e-30, on a moving system: not converged), `per_atom_energy` (`converged(0, 1, 10.0, 9.0, 100, 0.02)` true, with `energy_tol` 0.005 false), `fire_caps_displacement` (dimer at 0.5, truncate, `max_steps: 1`: each atom moves 0.1), `relax_cancel_writes_partial` (cancel file present: `cancelled`/`partial`), `relax_writes_ids` (a structure missing id 7: `ids.bsar` skips 7, `positions.bsar` shape [N,3] inside the cell), `relax_nonconverged` (`max_steps: 1`: manifest `nonconverged`/`partial`).
- [ ] Run: FAIL. Implement. Run: PASS. Commit `feat(mat): add FIRE relaxation`.

**Acceptance:** FR-M07, M-D06.

### Task 14: RDF, MSD and diffusion

**Files:** Create `rdf.blood`, `msd.blood` and tests.
**Interfaces:** Produces `rdf.histogram(cell, pos_frame, r_max, mut bins: [u64])`; `rdf.normalize(counts: [u64], frames, n, volume, r_max) -> Vec<f64>`; `msd.curve(unwrapped: [f64], frames, n, max_lag: u64, mut out: Vec<f64>)`; `pub enum mat.msd.Diffusion { Value { d: f64, stderr: f64, ci_low: f64, ci_high: f64, window_lo: f64, window_hi: f64 }, Unavailable(str) }`; `msd.diffusion(unwrapped, frames, n, frame_times, max_lag: u64, sigma) -> Diffusion` (MD input only).

RDF, unordered pairs `d < r_max <= min(L)/2`, `dr = r_max/bins`, bin `k = min(floor(d/dr), bins-1)` (rounding can give `bins` for d just below `r_max`):
`g[k] = 2 h[k] V / (F N (N-1) (4 pi/3) ((k+1)^3 - k^3) dr^3)`. Ideal gas gives 1 in expectation at finite N.

MSD, centre-of-mass displacement removed, lags `m = 0..=max_lag_frames` (must be < F), all origins:
`msd[m] = sum_{t0=0}^{F-m-1} sum_i |R_i(t0+m) - R_i(t0)|^2 / ((F-m) N)`.

Diffusion window, shared by the fits and the reason checks: `S = floor(F/5)`, `m_hi = min(max_lag_frames, floor(S/2))`, `t_hi = m_hi * frame_dt`, lags with time in `[0.1 t_hi, t_hi]`. Fit `msd = c + 6 D t` by least squares once on the whole trajectory (giving D) and once on each of 5 contiguous segments of S frames (remainder dropped). `stderr = sd(D_seg, divisor 4) / sqrt(5)`; CI = `D ± t975(4) * stderr`. Reasons, checked in this order: `too_few_frames` (F < 100 or `m_hi < 10`), `non_uniform_times`, `msd_below_sigma2` (msd at the window start < sigma^2), `not_diffusive` (log-log slope over the window outside [0.9, 1.1]).

- [ ] Tests: `ideal_gas_is_one` (200 frames, 500 uniform points: bins past 0.5 within 0.05 of 1), `two_atom_bin` (exact value from the formula), `pair_just_below_rmax` (L 10, atoms at x = 0 and the next double below 4.0, bins 3: counts `[0,0,1]`), `pair_at_rmax_excluded` (x = 4.0: all zero), `msd_all_origins` (two atoms at `x = ±t^2`, F 5: `msd[1] == 21`), `ballistic` (`msd[m] == (v*m*dt)^2`; with two atoms moving oppositely so COM is zero), `random_walk` (seeded, step variance s^2 per axis: `close(D, s^2/(2 dt), 0.0, 0.1)`), `com_drift_removed`, `segments_cover_window` (F = 100: m_hi is 10 and every segment fit uses it), `diffusion_stderr_value` (seeded walk: D and stderr, sd divisor 4 over sqrt(5), equal the test's own segment fits; half-width equals `t975(4) * stderr`), `diffusion_unavailable_reasons` (one input per reason).
- [ ] Run: FAIL. Implement. Run: PASS. Commit `feat(mat): add RDF, MSD and diffusion`.

**Acceptance:** M-D05, FR-M06.

### Task 15: Analyze action and vacancy formation energy

**Files:** Create `analyze.blood` and tests; modify `run.blood`.
**Interfaces:** Named inputs: `run` (rdf, msd) or `pristine` + `vacancy` (vacancy_formation), each at `inputs/<name>/manifest.json`, read with `read_verified` and `read_artifact`. The config's `inputs[]` names and digests MUST equal the request's. The cell and model come from the verified input manifest summaries (`cell_x..z`, `lj_*`), never from the analyze config alone; a config whose cell or model differs is `InvalidShape`. The config structure's atom count MUST equal the positions of `run`, or for `vacancy_formation` of `pristine` only (the config structure is the pristine one). `msd` alone needs `dt`: frame times are `steps.bsar * dt`, and an input without `dt` (an mc run) is `UnsupportedModel`, with no artifact written. `rdf` works on md and mc runs and never reads `dt`. Vacancy ids are read from each input's `ids.bsar`. Produces `analyze(req: mat.run.Request) -> mat.run.Result`, with the same effects as `run`. `rdf` needs F >= 1 and `msd` needs `max_lag_frames < F`, else `InvalidShape`. `rdf.bsar` [bins,2] `r, g`, or [bins,3] with block stderr when every bin has one. `msd.bsar` [max_lag+1,2] `lag_time, msd`. A diffusion result is scalars `diffusion`, `diffusion_stderr`, `diffusion_ci_low`, `diffusion_ci_high`; otherwise limitation `"diffusion_unavailable: <reason>"`.

Formation energy, both relaxed and `accepted`, same model block, same cell, `N_vac = N_bulk - 1`, vacancy ids a subset of pristine ids:
`E_f = E_vac(N-1) - ((N-1)/N) E_bulk(N)`; written as the summary scalar `vacancy_formation_energy` (units `epsilon`); summary also `max_displacement` (min-image, common ids against pristine), `virial_pristine`, `volume`. Any violated precondition is `InvalidShape` or, for a `partial` input, `UnsupportedModel`.

- [ ] Tests: `rdf_from_run_dir`, `msd_from_mc_rejected` (`UnsupportedModel`, no `msd.bsar`), `rdf_from_mc_run`, `vacancy_config_is_pristine` (an N-1 atom config structure is `InvalidShape`), `formation_formula` (two relaxations of FCC 256 and 255: summary equals the expression recomputed from both manifests), `rejects_partial_input`, `rejects_different_cutoff`, `rejects_tampered_artifact` (`InputIntegrity`), `rejects_wrong_input_name`, `rejects_cell_mismatch` (config cell scaled by 1.01: `InvalidShape`), `rejects_model_mismatch`, `msd_from_md_run` (input with boundary crossings, `dt` 0.002: `lag_time[1] == stride*dt`, `msd` equals the test's own computation from `positions + images*L`; a seeded walk of 200 frames gives the four diffusion scalars, a ballistic one gives the limitation), `max_lag_ge_frames` (F 10, lag 10) and `analyze_zero_frame_run` (both `invalid_shape`), `rdf_columns` (3 frames give [bins,2], 200 give [bins,3]), `vacancy_preconditions` (`N_vac != N-1`, ids not a subset, different pristine and vacancy cells: each `InvalidShape`), `formation_scalars` (`max_displacement`, `virial_pristine` and `volume` equal the test's own computation). Synthetic input runs are written by the test with the `core.manifest` helpers. `units_match_table` (md, mc, relax, rdf, a diffusive msd and vacancy_formation, each a real run or analysis): the summary name-to-units map, the artifact name-to-units map (read from both the manifest and each `.bsar` header) and the column name lists equal literal copies of "Output units", with nothing missing and nothing extra.
- [ ] Run: FAIL. Implement. Run: PASS. Commit `feat(mat): add analysis and vacancy formation energy`.

**Acceptance:** M-D05, M-D06.

### Task 16: CLI

**Files:** Create `apps/bmat-cli/{package.blood,src/cli.blood,src/log.blood}` and tests, `tools/experiments/mat/mat_common.py`, `tools/tests/{test_mat_common,test_mat_cli}.py`. `build_info.blood` comes from plan 01's `tools/build.py`.
**Interfaces:** `namespace app.bmat.cli`: `pub fn main() -> u8`; `pub fn app.bmat.run_cli(args: Vec<str>) -> u8 needs { std.sys.Fs, std.sys.Stdio }`; `app.bmat.cli.main` in `cli.blood` only reads argv (as `apps/blood-probe/src/cli.blood` does) and calls it. Package deps `blood-core`, `materials-engine`; `caps: [.Fs, .Env, .Stdio]`.

| Command | Behavior |
|---|---|
| `validate --config f` | decode and validate; prints `ok` or `{"code","at"}` |
| `estimate --config f` | prints the Estimate as JSON |
| `build --lattice fcc --replicas 4,4,4 --density 0.8 --mass 1 [--remove-id n] --out s.json` | writes `structure.materials/1` |
| `run --config f --out d [--stop-after n] [--log-level debug]` | run; digest computed from the file |
| `resume --checkpoint d/checkpoint.bin --config f --out d2` | P8 using `d` as `previous` |
| `inspect --run d` | verifies digests; prints manifest summary |
| `analyze --run d --config f --observables rdf,msd --out d2` | `sha256(f)` must equal the run manifest's `config_sha256` (else `ConfigDigestMismatch`); one analyze config per observable built from `f` without its `sampler` (P10 defaults, input `run`), writing `d2/rdf`, `d2/msd` |
| `verify --suite lj-nist --fixtures dir [--json --worker-digest sha256:hex]` | per case pass/fail/not-run; `--json` prints one evidence row per line (below) and requires `--worker-digest` (`sha256:` and 64 lowercase hex, else exit 2). A case whose configuration file is absent is `not_run`; any `fail`, any `not_run` or an empty suite exits 1; an unknown suite exits 2 |
| `version` | prints `{"version","git","target"}` |
| `benchmark --suite neighbor-scaling --atoms n --repeats r` | added by Task 20 |
| `worker --in dir --out dir` | Task 17 |

Evidence row, one shape for `verify --json`, the E-M runs and `gates.json` (program C6 keys plus the case keys as extras):

```json
{"gate":"M-G05","status":"pass|fail|not_run|not_applicable","tests":["<case or test>"],"observed":null,"target":null,
 "commit":"<git>","workerDigests":{"bmat":"sha256:<hex of the binary>"},"arch":"arm64|amd64",
 "case":"<case>","measured":null,"tolerance":null,"input_sha256":"<hex>","reference_version":"<v>"}
```

`verify` fills every key, with `observed = measured`, `target = tolerance`, `tests = [case]`, `commit` from `app.bmat.build.GIT` and `arch` from `app.bmat.build.TARGET`. Other rows omit the last five keys. A `not_applicable` row adds `reason`.

One `verify` row is one configuration under one cutoff mode and radius, with `case` = `<lammps|nist>/<configuration>/<cutoff_mode>/rc<cutoff>`. Its `input_sha256` is `sha256_hex` of the bytes of the file that supplies the configuration (the LAMMPS case fixture, or the NIST `configs/*.json` file) followed by `\n` and `case`, so it differs per case, mode and radius even where one configuration file serves several. It is not the fixture's own `input_sha256` field, which hashes the LAMMPS input.

`mat_common` provides `run_bmat(bin: Path, config: dict, out: Path, heavy: bool) -> Manifest` (writes canonical bytes, calls the binary, through `tools/heavy.py` when `heavy`, reads `.bsar`) and `evidence_row(gate: str, status: str, tests: list[str], observed, target, bin: Path) -> dict` (the row above; digest is the SHA-256 of `bin`, `commit` and `arch` from `bin version`).

Exit: 0 success (including `nonconverged`/`cancelled` manifests), 1 engine error, 2 bad arguments.

- [ ] `cli_tests.blood`, calling `run_cli` in process: one test per command on temp dirs; `usage_errors` (unknown command, missing option, bad value, unknown suite: exit 2); `unreadable_config` (`io_error`, exit 1); `inspect_rejects_tampered`; `build_removes_id` (255 atoms, id 7 absent); `analyze_defaults` (rdf has 200 rows with last `r = (min(L)/2)(1 - 1/400)`; msd has `floor(F/2) + 1` rows); `verify_json_lines` (each line parses, has all thirteen keys, `workerDigests.bmat` is the given value; without `--worker-digest`, or with `dev`, exit 2); `analyze_rejects_other_config`; `verify_rows_unique` (over the whole `lj-nist` suite: at least one row per LAMMPS and NIST case, no two rows share `(gate, case, input_sha256)`, no two share `input_sha256`, and one value equals the hash recomputed in the test); `verify_fails` (an edited energy, an edited force and an edited virial, each alone: `fail`, exit 1; a removed configuration file: `not_run`, exit 1).
- [ ] `log_tests.blood`: every event of the logging table renders its listed fields and contains no coordinate or path substring.
- [ ] `test_mat_cli.py`, on the built binary: `test_log_events` (exact counts: a verlet md run has one `run_start`, `run_end` and `rebuilds` and no `error`; mc has one `mc_tuned`; a 25-step unconverged relax has `relax_iter` at steps 10 and 20 only; a failing run has one `error`; a drifting run one `nve_drift`; `mat.phase` appears only with `--log-level debug`), `test_memory_cap` (the 1 MiB case peaks below 256 MiB by `os.wait4`), `test_readonly_out_dir` (`io_error`), `test_version`.
- [ ] `test_mat_common.py`: `.bsar` reader round trip against a real `bmat run`; canonical bytes stable; `evidence_row` digest equals `hashlib` over the binary and `arch_of` maps `macos-arm64`, `linux-arm64` to `arm64` and `linux-amd64` to `amd64`.
- [ ] Run: FAIL. Implement. Run: PASS. `BLOOD_CPU=generic python3 tools/heavy.py -- python3 tools/build.py` (host target) produces `dist/bin/<target>/bmat`. Commit `feat(bmat): add command line interface`.

**Acceptance:** FR-M08.

### Task 17: Worker mode

**Files:** Create `apps/bmat-cli/src/worker.blood`, `worker_tests.blood`, `tools/tests/test_mat_worker.py`; modify `cli.blood` (dispatch `worker`).
**Interfaces:** Consumes `core.protocol.{read_requests, parse_request, emit_capabilities, Emitter}`, `core.cancel.Poll`, `mat.run.{run, analyze}`, `app.bmat.build`. Produces `pub fn app.bmat.worker(in_dir: str, out_dir: str) -> u8 needs { std.sys.Fs, std.sys.Stdio }`. Action `run` plus `capabilities` (features `["md","mc","relax","analyze","resume"]`). `config_ref` outside `/in` is refused; each `InputRef` digest is verified before use; `memory_budget_mib` in the request caps the config's. Success and cancel end with `Emitter.terminal(outcome, .None, .Some(manifest_sha256))`; a `SimError` ends with `terminal(.Failed, .Some(e.worker_error()), .None)`. A second `run` is `failed` with `UnsupportedModel`; bad arguments exit 2. Two decisions are pure functions: `resolve_ref(in_dir: str, ref: str) -> Option<str>` and `budget_mib(request: u64, config: u64) -> u64` (the smaller).

- [ ] `worker_tests.blood`: `resolve_ref` (`config.json` accepted; `../x`, `/etc/x`, `a/../../x` refused), `budget_mib` (`(1024, 2048) == 1024`, `(4096, 2048) == 2048`).
- [ ] `test_mat_worker.py`, the built binary as a real process: `test_capabilities_then_run` (features `["md","mc","relax","analyze","resume"]`; lines parse, `seq` strictly increasing, last is terminal, manifest digest matches), `test_digest_mismatch` (`config_digest_mismatch`, exit 0), `test_worker_cancels` (create `/in/cancel` after the first metrics line: terminal `cancelled` in < 5 s, `cancelling` phase line in < 1 s), `test_metrics_rate` (at least 1 line, at most 5 per second), `test_same_artifacts_as_cli`, `test_line_limit` (every line <= 256 KiB), `test_refusals` (`config_ref` outside `/in`, second `run`, input digest mismatch `input_integrity`, request budget 1 MiB under the config's: `budget_exceeded`, bad arguments exit 2), `test_analyze_and_resume` (both succeed through the worker), `test_nonconverged_relax` (terminal `nonconverged`).
- [ ] Run: FAIL. Implement (emit phase `cancelling` when the poll turns true). Run: PASS. Commit `feat(bmat): add worker protocol mode`.

**Acceptance:** NFR-M01, FR-M08, program F8.

### Task 18: Malformed-input suite and layout guard

**Files:** Create `apps/bmat-cli/src/malformed_tests.blood`, `fixtures/analytic/materials/bad/*.json`.
**Interfaces:** Calls `app.bmat.run_cli` in process, so the suite is part of the `blood test` report; each case is a file plus its expected code.

Cases and codes: truncated JSON, unknown key, a bare `NaN` literal (`invalid_shape`); wrong schema version (`unsupported_model`); units `"si"` (`invalid_units`); negative cell, zero cell, cutoff over half box (`invalid_cell`); positions of length 2, ids duplicated, species index 1, zero atoms (`invalid_shape`); two atoms at the same point and at 0.3 sigma (`overlapping_atoms`); `1e400` coordinate (`non_finite`); 40,000 atoms, `memory_budget_mib: 1`, `steps: 10^12` (`budget_exceeded`); `threads: 4`, backend `"gpu"`, potential `"eam"`, mc with verlet (`unsupported_model`); changed digest (`config_digest_mismatch`); corrupt checkpoint (`incompatible_checkpoint`); one byte changed in a staged input artifact (`input_integrity`); `analyze` with a `sampler`, `md` with `definition` or `inputs` (`invalid_shape`).

- [ ] Write the table test `all_malformed_rejected`: for each case assert the code, that `manifest.json` is absent or not `accepted`, and no `.bsar` exists; the valid base config is accepted. Run: FAIL on any unhandled case.
- [ ] Fix validation until PASS. Run plan 01's `python3 tools/check_mirror.py`; it must pass. Commit `test(mat): add malformed input suite`.

**Acceptance:** H9 (M-G11), FR-M01.

### Task 19: Mutation checks

**Files:** Create `tools/mat_mutate.py`, `tools/tests/test_mat_mutate.py`, `release/evidence/02/mutation.json`.
**Interfaces:** `python3 tools/heavy.py -- python3 tools/mat_mutate.py --out report.json`: copies the committed tree to a temp dir, applies one literal replacement per mutant, runs `blood test`, records `caught` when the exit code is nonzero with a failed assert (a compile error is `invalid`, not caught). A replacement that matches zero or several places is an error.

Each mutant is one literal replacement:

| Mutant | File | Find | Replace with |
|---|---|---|---|
| M1 | `lj.blood` | `if r2 >= p.rc * p.rc { return (0.0, 0.0) }` | empty |
| M2 | `lj.blood` | `(energy, f_over_r)` | `(energy, -f_over_r)` |
| M3 | `forces.blood` | `pe.add(u)` | `pe.add(2.0 * u)` (pair counted twice) |
| M4 | `forces.blood` | `cell.min_image(rij)` | `rij` |
| M5 | `random.blood` | `seed + stream * std.rand.SPLITMIX_GAMMA` | `seed + 1 + stream * std.rand.SPLITMIX_GAMMA` |
| M6 | `lj.blood` | `g + p.du_rc / r` | `g + p.du_rc` |
| M7 | `neighbors.blood` | `moved > half_skin` | `false` |

The code that writes these files keeps each Find string unique in its file (plan 01's `core.random`; Tasks 2, 14, 15). M5 edits `packages/blood-core` only in the temporary copy. A mutant that fails to compile is `invalid` and fails the run.

- [ ] Test: the script exits nonzero if any mutant is `survived` or `invalid`; a dummy identity mutant is reported `survived`, a mutant that does not compile `invalid`, and a Find string matching zero or two places is an error. Run: FAIL (no script). Implement. Run all mutants: PASS means M1 to M7 caught, M5 by `stream_seed_formula`. Commit `test(mat): add mutation checks`.

**Acceptance:** F-M1, F-M3, F-M4, F-M5, F-M7.

### Task 20: Benchmarks and E-M04

**Files:** Create `packages/materials-engine/src/bench.blood`, `bench_tests.blood`, `tools/experiments/mat/{mat_em04.py,em04.plan.json}`, `tools/tests/test_mat_em04.py`; modify `apps/bmat-cli/src/cli.blood` (add `benchmark`). Scripts take `--bin PATH --out DIR`; every `mat_em0N.py` also takes `--plan FILE` (default: its committed plan; rows from any other plan are `not_run`), and `mat_em04.py` takes `--lammps-timing`.
**Interfaces:** `mat.bench.report(atoms: u64, repeats: u64) -> str fails {SimError}`, timed with `std.perf.now_ns`. `bmat benchmark` JSON: `{atoms, mode, samples_ns: {list_build, force, step}, energy, repeats}` after 3 warmup iterations.

E-M04: density 0.8, FCC N = 256, 864, 2048, 4000, 6912, 10976, 16384, 32000 (smaller N fail the half-box rule and are excluded with that reason); direct up to 4000; >= 10 repeats, alternating mode order; peak RSS from `os.wait4` rusage; median, IQR, bootstrap CI of the speedup ratio. The default run is the gate: it uses only `--bin`, needs no container or network, and so also runs inside the shipped image (plan 09). Its rows come from H11 alone.

Developer-host step, not a release gate: `mat_em04.py --lammps-timing` runs LAMMPS in the container on the same snapshots and writes `<out>/E-M04/lammps_timing.json`, reporting its "Pair" and "Loop" timers separately from process wall time (this is the C++ kernel comparison). It writes no evidence row.

- [ ] Test `benchmark_outputs_agree` (direct and Verlet energies equal within 1e-10, JSON has 10 samples per timer, all above 0). Run: FAIL. Implement. Run: PASS. `test_mat_em04.py` adds `gate_needs_no_container`: with no `docker` on `PATH`, `mat_em04.py --plan tiny.json` (N 108, 256, 2048; 108 is excluded by the half-box rule) exits 0, writes `rows.json` and no `lammps_timing.json`; `test_slope_verdict` (0.89 fail, 0.9 pass, 1.2 pass, 1.21 fail); `test_rss_bytes` (`ru_maxrss` is KiB on Linux, bytes on macOS); `test_lammps_timing` (tiny plan, real container, writes the JSON and no extra row).
- [ ] Commit the plan file, run `mat_em04.py` on the frozen build under `python3 tools/heavy.py --exclusive`, check H11 (slope of force time only), save report and raw samples; run the developer-host `--lammps-timing` step; run the 256-atom 10,000-step timing and record T_MD_WALL with peak RSS. Commit `test(mat): record neighbor scaling benchmark`.

**Acceptance:** H11, NFR-M02.

### Task 21: E-M02 numerical convergence

**Files:** Create `tools/experiments/mat/{mat_em02.py,em02.plan.json}`, `tools/tests/test_mat_em02.py`.
**Interfaces:** Consumes `mat_common.{run_bmat,evidence_row}` (Task 16). Every `mat_em0N.py` takes `--bin PATH --out DIR`, calls `run_bmat` with `heavy=True` (so the lock is free between cases; never wrap the script itself in `heavy.py`, except Task 20) and writes `<out>/E-M0N/rows.json`, a JSON array of evidence rows.

Grid (physical time 20): dt 0.001, 0.002, 0.004; N 256, 864, 2048 (FCC 4, 6, 8); cutoff 2.5, 3.0; skin 0.2, 0.3, 0.4; all cases from identical positions and velocities per N. One-factor sweeps around (0.002, 256, 2.5, 0.3), plus the full dt x N crossing. Report energy envelope and drift slope vs dt, force differences between cutoffs on one snapshot labelled as a model change, observables vs N with block errors, and invariance to skin within T_NEIGH.

- [ ] Test `test_mat_em02.py`: the dt-halving verdict function returns fail for a synthetic ratio of 2.9 and pass for 4; the skin verdict passes a relative difference of 0.5e-10 and fails 2e-10; the driver on a tiny `--plan` writes `rows.json`. Run: FAIL. Implement. PASS.
- [ ] Commit plan file, run, save `release/evidence/02/E-M02/`. Falsified if dt-halving ratio < 3 or skin changes results. Commit `research(mat): E-M02 convergence results`.

**Acceptance:** M-H2, H6.

### Task 22: E-M01 fluid study and M-G10

**Files:** Create `tools/experiments/mat/{mat_em01.py,em01.plan.json,mg10.plan.json}` and `tools/tests/test_mat_em01.py`.
**Interfaces:** Consumes `mat_common.run_bmat`, `fixtures/reference/materials/nist/eos_lfs_2p5.json`.

E-M01: T* 0.7, 1.0, 1.5 x rho* 0.3, 0.6, 0.8; N 256 and 864 (FCC 4, 6); 5 seeds; force_shift 2.5. MC: 20,000 sweeps after 5,000 warmup (`tune_moves: true`) gives pressure, and RDF through `analyze` on the mc run. NVE: starts from the final MC positions with velocities at T*, 40,000 steps at dt 0.002 after 4,000, frames every 40 steps, gives MSD and D with realized T reported. Stationarity rule: if the mean potential of the two production halves differs by more than 2 combined stderr, double production once; if it still differs, flag `unequilibrated`. The NIST table marks densities 0.3 and 0.6 unstable at T 0.75, so (0.7, 0.3) and (0.7, 0.6) are labelled two-phase or metastable and left out of the pressure-density curve.

M-G10 (preregistered in `mg10.plan.json` before running): state points (T 1.0, rho 0.8) and (T 1.5, rho 0.6), N 864, 5 new seeds each, MC. Observable per seed: configurational pressure and U/N. Pass: with `d` = ours - NIST value from the fixture for the 5 seeds, the whole interval `mean(d) ± t975(4) * sd(d)/sqrt(5)` lies within ±0.05 (P*) and ±0.02 (U*/N); `t975(4)` is read from `fixtures/analytic/student_t.json`.

- [ ] Test `test_mat_em01.py`: the decision function returns fail for a mean shifted by twice the margin, pass for zero shift, and fail for P* `d = [-0.1, 0.1, -0.1, 0.1, 0.08]` (mean inside 0.05, interval outside); `stationary_action(diff, stderr, k, doubled)` gives `double` for (2.1, 1, 2, false), `ok` for (1.9, 1, 2, false), `unequilibrated` for (2.1, 1, 2, true); `two_phase` is true for (0.7, 0.3) and (0.7, 0.6), false for (0.7, 0.8) and (1.0, 0.3); the driver on a tiny `--plan` with `stationarity_k: 0` doubles once and flags. Run: FAIL. Implement. PASS.
- [ ] Commit plan files, run M-G10, then E-M01; save per-seed raw values, failures and figures' data. H10 failing stops the plan. Commit `research(mat): E-M01 and NIST equation of state agreement`.

**Acceptance:** H10 (M-G10), M-H1.

### Task 23: E-M03 vacancy and crystal study

**Files:** Create `tools/experiments/mat/{mat_em03.py,em03.plan.json}`, `tools/tests/test_mat_em03.py`.
**Interfaces:** Consumes `bmat build --remove-id`, `bmat run` for relaxations, and `bmat worker` with staged `inputs/pristine` and `inputs/vacancy` for `vacancy_formation` (the CLI `analyze` command covers rdf and msd only).

Method: force_shift rc 2.5. Find rho0 as the FCC lattice density of minimum energy per atom (golden-section search on `bmat run` relaxations of the perfect crystal to 1e-6). At rho0 relax pristine and vacancy cells for replicas 4, 5, 6, 8 (256, 500, 864, 2048) with `force_tol 1e-8`, `energy_tol 1e-12` per atom (P4). Report E_f vs 1/N, displacement field by distance from the vacancy, virial and volume. Strain: scale x by 1±0.005 (cell and positions), relax, report energy curvature `(E+ + E- - 2 E0)/(V strain^2)` per size.

Hypothesis: all relaxations converge; `|E_f(2048) - E_f(864)| < 0.02`; curvature positive and within 5% between the two largest sizes. Report as generic LJ, no real-metal claim.

- [ ] Test `test_mat_em03.py`: golden-section finds the minimum of a known parabola; strain helper scales both cell and positions; the driver on a tiny `--plan` writes `rows.json`. Run: FAIL. Implement. PASS.
- [ ] Commit plan file, run, save `release/evidence/02/E-M03/`. Commit `research(mat): E-M03 vacancy study`.

**Acceptance:** M-H3, M-D06.

### Task 24: Gate report

**Files:** Create `tools/mat_gates.py`, `tools/tests/test_mat_gates.py`, `release/evidence/02/gates.json`, `specs/requirements/02.yaml`.
**Interfaces:** `gates.json` is a JSON array of Task 16 rows for M-G01 to M-G12 and E-M01 to E-M04: `tests` names the tests or cases, `observed` and `target` the deciding number and threshold (null for plain test gates). M-G01 cites plan 01's `si_round_trip` and `unknown_unit_rejected` with the cell tests. `python3 tools/mat_gates.py [--bin PATH] [--out DIR] [--test-report FILE]`: `--bin` defaults to `dist/bin/<target>/bmat`; `--out` defaults to `release/evidence/02`, and the script writes nowhere else; `--test-report` takes a saved `blood --json test` report from the same commit instead of running the tests. It computes the digest from `--bin`, passes it to `verify`, takes E-M rows from `<out>/E-M0N/rows.json` and fails a row whose `commit`, `workerDigests` or `arch` differ from its own run. No gate needs a container or network: M-G05 and M-G10 compare with the committed LAMMPS and NIST outputs under `fixtures/reference/materials`, so plan 09 can rerun every gate inside the shipped image. M-G12 is `not_applicable` with `"reason":"D16"`. A named test that does not exist is `fail`.

`specs/requirements/02.yaml` uses plan 01's requirement entry shape, one entry per ID with these tests (plan 07 adds the browser half):

| ID | Tests |
|---|---|
| M-D01 | `fcc_256`, `vacancy_keeps_ids` |
| M-D02 | `decodes_program_example`, `unknown_key_rejected`, `all_malformed_rejected` |
| M-D03 | `lammps_matches_all_modes`, `resume_is_bitwise_identical`, `three_state_boltzmann` |
| M-D04 | `wrap_invariance`, `md_run_writes_artifacts` |
| M-D05 | `rdf_from_run_dir`, `msd_from_mc_rejected`, `diffusion_unavailable_reasons` |
| M-D06 | `formation_formula`, `rejects_partial_input` |
| M-D07 | `same_seed_same_velocities`, `estimate_matches_shared_fixture` |
| M-D08 | `lammps_matches_all_modes`, `nist_table` |

- [ ] Test: a manifest naming a missing test yields `fail`; a missing E-M `rows.json` yields `fail` rows; a `--test-report` from another commit is refused; M-G12 is `not_applicable` with reason `D16`; every row has the eight program C6 keys and a `sha256:` digest equal to the hash of `--bin`; an E-M row from another commit or digest yields `fail`. Run: FAIL. Implement. PASS.
- [ ] Before the frozen build: `python3 tools/ci.py coverage --plan 02` exits 0, and `python3 tools/heavy.py -- python3 tools/mutate.py --critical <critical files> --out release/evidence/02/mutate.json`, then the seeded sample over the rest, meets the program targets (critical files: no unexplained survivor). Fix, then freeze.
- [ ] On the frozen build (P15): `blood check && blood test && blood lint`, `bmat verify --suite lj-nist`, `mat_gates.py`, `tools/ci.py all`, each through `tools/heavy.py`. All pass. Commit `docs(mat): record materials gate report`.
- [ ] `python3 tools/check_tests.py --plan 02` exits 0. Then one reviewer reads the whole branch (program "Review of every task", step 6) before the merge is asked for.

**Acceptance:** H1 to H11; M-G01 to M-G11.

# Part 2: test specification

Tasks above state test names and assertions. This part adds helpers and what each file must not share with the code under test.

| Test file | Helpers | Extra assertions |
|---|---|---|
| `lj_tests.blood` | `ref_u(r, rc, mode, sigma, epsilon)`: the formula re-typed with `std.f64.pow`, not calling `mat.lj` | `eval` matches `ref_u` at 50 radii for (sigma, eps) = (1,1) and (2,3), rtol 1e-13 |
| `neighbors_property_tests.blood` | `brute_pairs(cell, pos, rc) -> Vec<(u32,u32)>` with its own minimum image (loop over 27 images, take the shortest) | pair sets equal before comparing forces |
| `forces_tests.blood` | `random_cloud(seed, n, cell, min_sep) -> Vec<f64>` | finite-difference gradient of total energy for 10 atoms, rtol 1e-5 |
| `mc_tests.blood` | `quad(f, a, b, n) -> f64` midpoint rule | proposal symmetry: displacement histogram symmetric within 5 sigma |
| `rdf_tests.blood`, `msd_tests.blood` | `uniform_frames(seed, n, frames)`, `walk_frames(seed, n, frames, s)` | counts never exceed `N(N-1)/2` per frame |
| `run_tests.blood` | `small_md_config(seed) -> Vec<u8>`, `small_mc_config(seed)`, `read_array(dir, name)`, `dirs_equal(a, b)` comparing bytes of every artifact | manifest of a failed run is absent or `invalid` |
| `tools/tests/test_mat_worker.py` | `spawn_worker(in, out, lines) -> (stdout, exit)` starting `dist/bin/<target>/bmat`; fails if the binary is missing | stderr contains no `positions` payload |
| `lammps_ref_tests.blood` | `load_fixture(name) -> Fixture`; refuses a fixture without `engine.version` and `input_sha256` | at least 30 fixtures loaded (guards an empty directory passing) |
| `reference/lammps/test_harness.py` | real LAMMPS in the container | regenerating fixtures reproduces the committed numbers within 1e-12 |

Do not trust the instrument: `lammps_ref_tests`, the malformed suite and the gate report each have a deliberately broken input (F-M2, a valid config added to the bad list expecting failure, a missing test name) that must make them fail, run once and saved in `release/evidence/02/instrument_checks.txt`.
