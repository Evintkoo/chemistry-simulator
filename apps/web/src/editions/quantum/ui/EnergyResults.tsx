// DS-DQ07: the energies of a converged run and the four checks on its density.
import type { ValidityState } from "@bstudio/contracts";
import { UnitText, ValidityBadge } from "@bstudio/ui";
import type { energyView } from "../model/scfView.ts";

export type EnergyResultsProps = ReturnType<typeof energyView> & { readonly validity: ValidityState };

const LABELS = { e_elec: "E_elec", e_nuclear: "E_nn", e_total: "E_total" } as const;

export function EnergyResults(p: EnergyResultsProps) {
  return (
    <>
      <section aria-label="Energies">
        <h2>Energies</h2>
        <ValidityBadge status={p.validity} />
        {p.energies.length === 0 ? <p>Not available: the run did not converge to a solution.</p> : (
          <table>
            <tbody>
              {p.energies.map((e) => (
                <tr key={e.id}>
                  <th scope="row">{LABELS[e.id]}</th>
                  <td data-testid={e.id} data-value={String(e.value)} data-unit={e.unit}><UnitText value={e.value} unit={e.unit} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {p.checks.length > 0 && (
        <section aria-label="Checks">
          <h2>Checks</h2>
          <ValidityBadge status={p.validity} />
          <table>
            <tbody>
              {p.checks.map((c) => (
                <tr key={c.id}>
                  <th scope="row">{c.id}</th>
                  <td data-testid={c.id} data-value={String(c.value)} data-unit="1"><UnitText value={c.value} unit="1" /></td>
                  <td>{c.ok ? "within 1e-8" : "above 1e-8"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
