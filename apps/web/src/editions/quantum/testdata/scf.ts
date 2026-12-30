import type { AttemptSnapshot, ResultManifest } from "@bstudio/contracts";
import { createClientLog } from "@bstudio/web-client";
import { artifactListMd, attemptSucceeded } from "../../../../../../tests/web/fixtures.ts";
import type { LiveRun } from "../../../app/editionRegistry.ts";
import { h2Structure } from "../model/starter.ts";
import type { ScfData } from "../model/scfPage.ts";
import type { EnergyRunViewProps } from "../ui/EnergyRunView.tsx";
import type { ScfRunViewProps } from "../ui/ScfRunView.tsx";

const nothing = () => {};
const s = (value: number, units = "1") => ({ value, units });

export const run: AttemptSnapshot = { ...attemptSucceeded, edition: "quantum", action: "scf" };
export const live: LiveRun = { series: [], warnings: [], connectivity: { status: "live", lastConfirmedAt: null } };

const manifest = {
  ...artifactListMd.manifest!,
  summary: {
    e_total: s(-1.11, "hartree"), e_electronic: s(-1.82, "hartree"), e_nuclear: s(0.71, "hartree"),
    n_occupied: s(1), trace_error: s(0), idempotency_error: s(0), commutator_residual: s(1e-9), orthogonality_error: s(0),
    trace_columns: ["iter", "e_total", "delta_e", "delta_p", "residual", "diis_size"],
  },
  limitations: ["gas phase", "finite basis"],
} as unknown as ResultManifest;

export const scfData: ScfData = {
  list: {
    manifest,
    artifacts: [],
    config: { structure: h2Structure, basis: { name: "sto-3g", version: "1" }, method: "rhf", scf: { max_iterations: 73 } },
  },
  trace: [
    { iter: 1, eTotal: -1.0, deltaE: null, deltaP: 0.5, residual: 0.1, diis: 0 },
    { iter: 2, eTotal: -1.11, deltaE: 0.11, deltaP: 1e-9, residual: 1e-9, diis: 0 },
  ],
  orbitalEnergies: new Float64Array([-0.58, 0.67]),
};

export const log = createClientLog({ level: "debug", now: () => 0 });

export const scfViewProps: ScfRunViewProps = { run, live, data: { state: "ready", value: scfData }, log };

export const energyViewProps: EnergyRunViewProps = {
  run,
  data: { state: "ready", value: scfData },
  log,
  gate: { enabled: true },
  action: { error: null, busy: false, run: async () => {}, reload: nothing },
  onRunAgain: nothing,
};
