// The energy view of a run: energies, checks, orbitals and how to read them. Nothing is shown before the run ends.
import type { AttemptSnapshot, CapabilitiesResponse, QuantumStructure } from "@bstudio/contracts";
import { Button, Heading, Spinner, UnitText, ValidityBadge } from "@bstudio/ui";
import { ResultsTable, ScientificChart } from "@bstudio/ui-science";
import type { ClientLog, Connectivity } from "@bstudio/web-client";
import { ActionError } from "../../../app/ActionError.tsx";
import { gateAction, type Gate } from "../../../app/editionKit.ts";
import { RouteError } from "../../../app/errors.tsx";
import type { Action } from "../../../app/useAction.ts";
import type { FlowState } from "../../../app/useFlow.ts";
import { validityOf } from "../../../features/results/model/viewModels.ts";
import { interpretation, limits, uncovered } from "../content.ts";
import { symbolOf } from "../model/moleculeForm.ts";
import { orbitalRows } from "../model/orbitals.ts";
import type { ScfData } from "../model/scfPage.ts";
import { energyView, scalar } from "../model/scfView.ts";
import { EnergyResults } from "./EnergyResults.tsx";
import { isFinished, saveFigure } from "./ScfRunView.tsx";

export type EnergyRunViewProps = {
  readonly run: AttemptSnapshot;
  readonly data: FlowState<ScfData>;
  readonly log: ClientLog;
  readonly gate: Gate;
  readonly action: Action;
  onRunAgain(): void;
};

type BasisEntry = { name: string; version: string };

export function runGate(capabilities: CapabilitiesResponse | undefined, connectivity: Connectivity): Gate {
  return capabilities ? gateAction(capabilities, "quantum", "scf", connectivity) : { enabled: false, reason: "Loading" };
}

function Results({ run, data, log }: Pick<EnergyRunViewProps, "run" | "log"> & { readonly data: ScfData }) {
  const validity = validityOf(run);
  const { manifest, config } = data.list;
  // Only a succeeded run has energies and orbitals of a solution.
  const view = manifest && run.state === "succeeded" ? energyView(manifest.summary) : { energies: [], checks: [] };
  const solved = view.energies.length > 0;
  const orbitals = solved && data.orbitalEnergies
    ? orbitalRows(data.orbitalEnergies, scalar(manifest!.summary, "n_occupied")?.value ?? 0)
    : [];
  const table = {
    x: { id: "orbital", label: "orbital", unit: "1", values: orbitals.map((o) => o.index) },
    y: [{ id: "energy", label: "energy", unit: "hartree", values: orbitals.map((o) => o.energy) }],
  };
  const basis = config.basis as BasisEntry | undefined;
  const atoms = (config.structure as QuantumStructure | undefined)?.atoms ?? [];
  const extraLimits = uncovered(manifest?.limitations ?? []);
  return (
    <>
      {basis && <p>Method RHF, basis {basis.name.toUpperCase()}, version {basis.version}.</p>}
      <EnergyResults {...view} validity={validity} />
      {orbitals.length > 0 && (
        <>
          <ResultsTable caption="Orbital energies and occupancy" validity={validity}
            table={{ x: table.x, y: [...table.y, { id: "occupancy", label: "occupancy", unit: "1", values: orbitals.map((o) => o.occupancy) }] }}
            onDownloadCsv={(csv) => saveFigure(log, run.id, "orbitals", "csv", csv)} />
          <ScientificChart title="Orbital energies" table={table} validity={validity} limitations={[]}
            onDownloadCsv={(csv) => saveFigure(log, run.id, "orbitals", "csv", csv)}
            onDownloadPng={(png) => saveFigure(log, run.id, "orbitals", "png", png)} />
        </>
      )}
      {atoms.length > 0 && (
        <section aria-label="Nuclei">
          <h3>Nuclei</h3>
          <ValidityBadge status={validity} />
          <table>
            <thead><tr><th scope="col">Nucleus</th><th scope="col">x (bohr)</th><th scope="col">y (bohr)</th><th scope="col">z (bohr)</th></tr></thead>
            <tbody>
              {atoms.map((a) => (
                <tr key={a.id}>
                  <th scope="row">{symbolOf(a.z)}{a.id}</th>
                  {a.xyz_bohr.map((v, i) => <td key={i} data-value={String(v)} data-unit="bohr"><UnitText value={v} unit="bohr" /></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {extraLimits.length > 0 && (
        <section aria-label="Limitations of this run">
          <h3>Limitations of this run</h3>
          <ul>{extraLimits.map((l) => <li key={l}>{l}</li>)}</ul>
        </section>
      )}
    </>
  );
}

export function EnergyRunView(p: EnergyRunViewProps) {
  const { run, data, gate } = p;
  const finished = isFinished(run.state);
  return (
    <>
      <Heading level={2}>Energy</Heading>
      <ActionError error={p.action.error} onReload={p.action.reload} />
      {data.state === "error" && <RouteError error={data.error} />}
      {!finished && <p>Energies appear when the run has finished.</p>}
      {finished && data.state === "loading" && <Spinner label="Loading" />}
      {finished && data.state === "ready" && <Results run={run} data={data.value} log={p.log} />}
      {finished && (
        <Button variant="secondary" busy={p.action.busy} disabled={!gate.enabled}
          {...(gate.enabled ? {} : { disabledReason: gate.reason })} onPress={p.onRunAgain}>
          Run again
        </Button>
      )}
      <section aria-label="How to read this">
        <h3>How to read this</h3>
        <ul>{[...interpretation, ...limits].map((l) => <li key={l}>{l}</li>)}</ul>
      </section>
    </>
  );
}
