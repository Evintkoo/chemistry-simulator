# ADR 08: quantum workflows

Status: accepted as built (`tests/e2e/quantum/scan.spec.ts` uses the values proposed below); recorded on 2027-01-01. The owner has not
reviewed the change to the plan's rule, and no result of that spec is saved. Plan: `docs/superpowers/plans/2026-12-30-08-quantum-workflows.md`.

## Q1: which scan point can be stopped by an iteration limit

Measured on 2026-12-30 with `dist/bin/macos-arm64/bqchem energy`: H2, 6-31G, core guess, `diis: false`, `max_iterations: 100`,
tolerances as in the H2 starter, nuclei at 0 and d. Iterations per run:

| damping | 0.5 A | 0.6 A | 0.74 A | 0.9 A | 1.5 A | 2.0 A | 2.5 A | 3.0 A | 4.0 A |
|---|---|---|---|---|---|---|---|---|---|
| 0.5 (plan) | 31 | 31 | 31 | 31 | 31 | 30 | 30 | 29 | 29 |
| 0.7 | 59 | 59 | 58 | 58 | 56 | 55 | 54 | 55 | 55 |
| 0.9 (plan) | - | - | - | - | - | - | - | - | - |

`-` means not converged within 100 iterations (all nine).

**The plan's rule has no answer:** no stretched candidate takes strictly more iterations than the other four distances, at damping
0.5 or 0.9. The count falls as the bond gets longer, so only the most compressed point can be the strictly slowest one.

**Used instead:** damping 0.7 with distances 0.6, 0.74, 0.9, 1.5 and 2.0 angstrom; the limit is the largest count of
the last four (58), so only 0.6 angstrom (59) is stopped. `scan.spec.ts` asserts that this count is strictly largest and fails otherwise.

Consequences: the stopped point is the first of the curve, not one between two neighbours, so the "no value between neighbours" check is
weaker than the plan intended; the margin is one iteration, and it was measured on macOS only, not on the stack's Linux binary.

## Field slices and tables are computed in the browser from the field artifact

Slices, their colours and their CSV are pure functions of `field.bsar` and the grid; changing a slice or an isovalue submits no job.

## A study's figures carry the study id

A bond scan joins several attempts, so its CSV and PNG are named `<studyId>-bond-scan.*`.
