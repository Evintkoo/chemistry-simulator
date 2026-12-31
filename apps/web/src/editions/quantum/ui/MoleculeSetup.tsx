// The setup of a molecule run beside its stage: which molecule, how much detail, and what to do.
import { useState, type ReactNode } from "react";
import {
  Button, Checkbox, FormField, Inspector, InspectorSection, NumericInput, SegmentedControl, Select, SliderField,
} from "@bstudio/ui";
import type { SetupAction } from "../../../features/live/model/setupActions.ts";
import "../../../features/live/ui/setup.css";
import { BASIS_WORDS, type MolSetup } from "../model/molSetup.ts";
import { bondAngstrom, electronCount, MOLECULES, moleculeOf, presetOf, withBond } from "../model/molecules.ts";
import type { QcRaw } from "../model/starter.ts";

export type MoleculeSetupProps = {
  readonly setup: MolSetup;
  readonly was: Readonly<Record<string, string>>;
  readonly problems: readonly string[];
  readonly primary: SetupAction | null;
  readonly secondary: SetupAction | null;
  readonly busy: boolean;
  readonly blocked: string | null;
  /** Set when the stage can show a molecule that is not calculated. */
  readonly preview: { readonly shown: boolean; onToggle(): void } | null;
  readonly running: boolean;
  onChange(setup: MolSetup): void;
  onUndo(): void;
  onAct(action: SetupAction): void;
  onEditMolecule(): void;
  readonly extra?: ReactNode;
};

const ACTION_WORDS: Record<SetupAction, string> = {
  again: "Run again", changes: "Run with changes", stop: "Stop and run with changes", update: "Update queued run",
  after: "Run after this one", keep: "Keep",
};
type TextKey = { [K in keyof QcRaw]: QcRaw[K] extends string ? K : never }[keyof QcRaw];
const MORE: readonly (readonly [TextKey, string])[] = [
  ["energyTol", "Energy tolerance (hartree)"], ["rmsTol", "Density tolerance"], ["residualTol", "Residual tolerance"],
  ["maxIterations", "Most iterations"], ["damping", "Damping"], ["screening", "Screening threshold"],
  ["overlapThreshold", "Overlap eigenvalue threshold"], ["memoryMib", "Memory budget (MiB)"], ["seed", "Seed"],
];

type Field = "bond" | "charge" | "multiplicity";
/** What was typed in a field, and the molecule it stands beside: another molecule drops it. */
type Typed = Partial<Record<Field, { readonly text: string; readonly of: MolSetup["structure"] }>>;

const RULES: Record<Field, { readonly ok: (text: string) => boolean; readonly message: string }> = {
  bond: { ok: (t) => Number(t) > 0.1, message: "Give a length above 0.1 Å" },
  charge: { ok: (t) => /^\s*[+-]?\d+\s*$/.test(t), message: "Give a whole number, such as -1, 0 or 2" },
  multiplicity: { ok: (t) => /^\s*[1-9]\d*\s*$/.test(t), message: "Give a whole number of at least 1" },
};

export function MoleculeSetup(p: MoleculeSetupProps) {
  const [typed, setTyped] = useState<Typed>({});
  const { setup, was } = p;
  const { raw, structure } = setup;
  const preset = presetOf(structure);
  const bond = bondAngstrom(structure);
  const changed = Object.keys(was).length > 0;
  const set = <K extends keyof QcRaw>(key: K, value: QcRaw[K]) => p.onChange({ ...setup, raw: { ...raw, [key]: value } });
  const label = (key: string, text: string) => (was[key] === undefined ? text : `${text} · was ${was[key]}`);
  const kept = (field: Field) => (typed[field]?.of === structure ? typed[field].text : null);
  const wrong = (field: Field) => {
    const text = kept(field);
    return text === null || RULES[field].ok(text) ? undefined : RULES[field].message;
  };
  // The text stays as typed; the molecule changes only once it reads as a value.
  const type = (field: Field, text: string, apply: (value: number) => MolSetup["structure"]) => {
    const next = RULES[field].ok(text) ? apply(Number(text)) : structure;
    setTyped((was) => ({ ...was, [field]: { text, of: next } }));
    if (next !== structure) p.onChange({ ...setup, structure: next });
  };
  const unread = (["bond", "charge", "multiplicity"] as const).some((f) => wrong(f) !== undefined);
  const blocked = p.blocked ?? (unread ? "Fix the setting marked above" : null);

  return (
    <Inspector label="Setup of this run">
      <InspectorSection title="Setup">
        <div className="setup-fields">
          <div className="setup-group setup-picker">
            <span className="setup-label">{label("molecule", "Molecule")}</span>
            <SegmentedControl label="Molecule" value={preset ?? ""} options={MOLECULES.map((m) => ({ value: m.id, label: m.name }))}
              onChange={(id) => p.onChange({ ...setup, structure: moleculeOf(id as never) })} />
            <Button variant="secondary" onPress={p.onEditMolecule}>{preset ? "Build or import…" : "Edit molecule…"}</Button>
          </div>
          {bond !== null && (
            <SliderField label="Bond length" unit="Å" value={kept("bond") ?? String(Number(bond.toPrecision(4)))} min={0.3} max={3} step={0.01}
              {...(wrong("bond") ? { error: wrong("bond")! } : {})} onChange={(v) => type("bond", v, (n) => withBond(structure, n))} />
          )}
          <div className="setup-group">
            <span className="setup-label">{label("basis", "Detail")}</span>
            <SegmentedControl label="Detail" value={raw.basis}
              options={Object.entries(BASIS_WORDS).map(([value, text]) => ({ value, label: text }))} onChange={(v) => set("basis", v)} />
            <p className="setup-note">Better is slower and gives a lower energy.</p>
          </div>
          <p className="setup-note">{electronCount(structure)} electrons</p>
          <details>
            <summary>More settings</summary>
            <div>
              {(["charge", "multiplicity"] as const).map((key) => (
                <FormField key={key} id={`setup-${key}`} label={key === "charge" ? "Charge" : "Spin multiplicity"}
                  {...(wrong(key) ? { error: wrong(key)! } : {})}>
                  {(field) => <input id={field.id} aria-describedby={field.describedBy} aria-invalid={field.invalid || undefined}
                    className="ui-input num" inputMode="numeric" value={kept(key) ?? String(structure[key])}
                    onChange={(e) => type(key, e.target.value, (n) => ({ ...structure, [key]: n }))} />}
                </FormField>
              ))}
              {MORE.map(([key, text]) => (
                <FormField key={key} id={`setup-${key}`} label={label(key, text)}>
                  {(field) => <NumericInput {...field} rawValue={raw[key]} onChange={(v) => set(key, v)} />}
                </FormField>
              ))}
              <FormField id="setup-provider" label={label("provider", "Integral storage")}>
                {(field) => <Select {...field} value={raw.provider} onChange={(v) => set("provider", v as QcRaw["provider"])}
                  options={[{ value: "dense", label: "Dense" }, { value: "packed", label: "Packed" }, { value: "direct", label: "Direct" }]} />}
              </FormField>
              <Checkbox id="setup-diis" label="Speed up settling (DIIS)" checked={raw.diis} onChange={(v) => set("diis", v)} />
              {p.extra}
            </div>
          </details>
          {p.problems.map((m) => <p key={m} role="alert">{m}</p>)}
          {changed && (
            <p className="setup-changed">
              <span>
                {p.preview?.shown ? `The picture shows the new start.${p.running ? " The run goes on in the background." : ""}`
                  : "Changes apply to a new run. The picture still shows the run with the old values."}
              </span>
              {p.preview && <Button variant="secondary" onPress={p.preview.onToggle}>{p.preview.shown ? "Show the run" : "Show the new start"}</Button>}
              <Button variant="secondary" onPress={p.onUndo}>Undo changes</Button>
            </p>
          )}
          {(p.primary || p.secondary) && (
            <div className="setup-actions">
              {p.primary && (
                <Button variant="primary" busy={p.busy} disabled={blocked !== null} {...(blocked ? { disabledReason: blocked } : {})}
                  onPress={() => p.onAct(p.primary!)}>{ACTION_WORDS[p.primary]}</Button>
              )}
              {p.secondary && (
                <Button variant="secondary" disabled={p.secondary !== "keep" && (p.busy || blocked !== null)}
                  onPress={() => p.onAct(p.secondary!)}>{ACTION_WORDS[p.secondary]}</Button>
              )}
              {p.primary === "stop" && <p className="setup-note">The stopped run is kept as partial.</p>}
            </div>
          )}
        </div>
      </InspectorSection>
    </Inspector>
  );
}
