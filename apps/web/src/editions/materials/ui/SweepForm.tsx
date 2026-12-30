import { Button, FormField, Input } from "@bstudio/ui";
import type { PreviewRow, SweepRaw } from "../model/sweep.ts";

export type SweepFormProps = {
  readonly value: SweepRaw;
  readonly errors: Readonly<Partial<Record<keyof SweepRaw, string>>>;
  readonly rows: readonly PreviewRow[];
  readonly blocked: string | null;
  readonly busy: boolean;
  onChange(v: SweepRaw): void;
  onSubmit(): void;
};

const FIELDS = [
  ["temperatures", "Temperatures (epsilon/k_B)"], ["densities", "Densities (atoms per sigma^3)"], ["seeds", "Seeds"],
] as const;

export function SweepForm(p: SweepFormProps) {
  return (
    <section className="ui-panel ui-stack" aria-label="Sweep">
      <h2>Sweep</h2>
      {FIELDS.map(([key, label]) => (
        <FormField key={key} id={`sweep-${key}`} label={label} help="Comma separated" {...(p.errors[key] ? { error: p.errors[key] } : {})}>
          {(field) => <Input {...field} value={p.value[key]} onChange={(text) => p.onChange({ ...p.value, [key]: text })} />}
        </FormField>
      ))}
      {p.rows.length > 0 ? (
        <table className="num" aria-label="Points of the sweep">
          <thead>
            <tr><th>Temperature</th><th>Density</th><th>Seed</th><th>Cell edges (sigma)</th><th>Cutoff check</th><th>Estimate</th></tr>
          </thead>
          <tbody>
            {p.rows.map((r) => (
              <tr key={`${r.temperature} ${r.density} ${r.seed}`} data-testid="sweep-point">
                <td>{r.temperature}</td>
                <td>{r.density}</td>
                <td>{r.seed}</td>
                <td>{r.edge.map((e) => e.toPrecision(6)).join(" x ")}</td>
                <td>{r.issue ?? "Passes"}</td>
                <td>{r.estimate ? `${r.estimate.memoryMib} MiB, ${r.estimate.outputBytes} bytes` : "none"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <Button variant="primary" busy={p.busy} disabled={p.blocked !== null} {...(p.blocked === null ? {} : { disabledReason: p.blocked })}
        onPress={p.onSubmit}>
        Submit sweep
      </Button>
    </section>
  );
}
