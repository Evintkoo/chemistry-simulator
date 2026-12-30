// DS-DQ01: charge and spin multiplicity with the electron count they give.
import type { Issue } from "@bstudio/contracts";
import { FormField, NumericInput } from "@bstudio/ui";

export type ChargeSpinFieldProps = {
  readonly charge: string;
  readonly multiplicity: string;
  readonly electrons: number | null;
  readonly issues: readonly Issue[];
  onChange(v: { charge: string; multiplicity: string }): void;
};

export function ChargeSpinField(p: ChargeSpinFieldProps) {
  const message = (path: string) => p.issues.filter((i) => i.path === path).map((i) => i.message).join("; ");
  const field = (name: "charge" | "multiplicity", label: string) => {
    const error = message(`/${name}`);
    return (
      <FormField id={name} label={label} {...(error ? { error } : {})}>
        {(a) => (
          <NumericInput {...a} rawValue={p[name]}
            onChange={(raw) => p.onChange({ charge: p.charge, multiplicity: p.multiplicity, [name]: raw })} />
        )}
      </FormField>
    );
  };
  return (
    <div>
      {field("charge", "Charge")}
      {field("multiplicity", "Spin multiplicity")}
      <p>Electrons: {p.electrons ?? "—"}</p>
    </div>
  );
}
