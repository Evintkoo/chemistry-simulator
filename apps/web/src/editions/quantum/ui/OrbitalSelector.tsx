import { Label, Select, formatNumber, useNumberFormat } from "@bstudio/ui";
import type { OrbitalRow } from "../model/fieldPage.ts";

/** Chooses an orbital of the finished SCF run; `value` is the 1-based number on screen. */
export function OrbitalSelector(p: { readonly orbitals: readonly OrbitalRow[]; readonly value: number; onChange(index: number): void }) {
  const format = useNumberFormat();
  return (
    <div className="ui-stack">
      <Label htmlFor="quantum-orbital">Orbital</Label>
      <Select id="quantum-orbital" value={String(p.value)} onChange={(v) => p.onChange(Number(v))}
        options={p.orbitals.map((o) => ({
          value: String(o.index),
          label: `${o.index}: ${formatNumber(o.energy, { format })} hartree, occupancy ${o.occupancy}`,
        }))} />
    </div>
  );
}
