# ADR 07: materials workflows

Status: recorded on 2027-01-01 from the code. No measurement is claimed here.

- Monte Carlo recipes are sent with `neighbors.kind = "direct"` (`apps/web/src/editions/materials/model/ljForm.ts`).
- A displayed metric keeps its full value in `data-value` and may show fewer digits (`ui/Scalar.tsx`).
- Pages and wording follow `docs/specs/2026-12-31-ux-redesign.md`, which wins over plan 07 where they differ, and live runs
  follow `docs/specs/2026-12-30-live-simulation.md`.
- Gate rows M-A17 to M-A20 are produced only by `tests/e2e/materials/gates.py`, from the reports of its own run.
