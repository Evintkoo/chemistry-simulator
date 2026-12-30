import type { Issue } from "@bstudio/contracts";
import { Button, FormField, NumericInput, Select } from "@bstudio/ui";
import type { LatticeRaw } from "../model/latticeForm.ts";

export type LatticeParametersProps = { value: LatticeRaw; issues: readonly Issue[]; onChange(v: LatticeRaw): void; onGenerate(): void };

const AXES = ["x", "y", "z"] as const;
const KINDS = [{ value: "sc", label: "Simple cubic" }, { value: "bcc", label: "Body-centred cubic" }, { value: "fcc", label: "Face-centred cubic" }];

export function LatticeParameters({ value, issues, onChange, onGenerate }: LatticeParametersProps) {
  const at = (path: string) => issues.filter((i) => i.path === path).map((i) => i.message).join("; ") || undefined;
  return (
    <div className="ui-stack" role="group" aria-label="Lattice parameters">
      <FormField id="lattice-kind" label="Lattice">
        {(field) => <Select {...field} value={value.kind} options={KINDS} onChange={(kind) => onChange({ ...value, kind: kind as LatticeRaw["kind"] })} />}
      </FormField>
      {AXES.map((axis, a) => (
        <FormField key={axis} id={`lattice-cells-${axis}`} label={`Replicas ${axis}`} {...(a === 0 && at("/cells") ? { error: at("/cells")! } : {})}>
          {(field) => (
            <NumericInput {...field} rawValue={value.cells[a]}
              onChange={(raw) => onChange({ ...value, cells: value.cells.map((c, i) => (i === a ? raw : c)) as LatticeRaw["cells"] })} />
          )}
        </FormField>
      ))}
      <FormField id="lattice-density" label="Density (atoms per sigma^3)" {...(at("/density") ? { error: at("/density")! } : {})}>
        {(field) => <NumericInput {...field} rawValue={value.density} onChange={(density) => onChange({ ...value, density })} />}
      </FormField>
      <Button variant="secondary" onPress={onGenerate}>Generate</Button>
    </div>
  );
}
