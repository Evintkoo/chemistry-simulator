// The molecule editor as a drawer: each edit shows on the stage at once; nothing is kept until "Use this molecule".
import { useState } from "react";
import { Button, FormField, NumericInput, Select, Sheet } from "@bstudio/ui";
import type { QuantumStructure } from "@bstudio/contracts";
import { BOHR_IN_ANGSTROM, elements, toDisplay, type LengthUnit } from "../model/elements.ts";
import { addAtom, editAtom, formIssues, nextAtomId, removeAtoms, type AtomField } from "../model/moleculeForm.ts";

export type MoleculeSheetProps = {
  readonly open: boolean;
  readonly start: QuantumStructure;
  /** The molecule as it is being edited, for the stage. */
  onEdit(structure: QuantumStructure): void;
  onUse(structure: QuantumStructure): void;
  onClose(): void;
  /** Reads an XYZ file; absent where files cannot be read. */
  /** The molecule of the file, or why it could not be read. */
  readonly onImport?: ((file: File, units: LengthUnit) => Promise<QuantumStructure | string>) | undefined;
};

const ELEMENTS = elements.map((e) => ({ value: e.symbol, label: e.symbol }));

function Editor(p: MoleculeSheetProps) {
  const [past, setPast] = useState<readonly QuantumStructure[]>([p.start]);
  const [at, setAt] = useState(0);
  const [unit, setUnit] = useState<LengthUnit>("angstrom");
  // What is typed and is not yet a number, by "<atom>.<field>".
  const [typed, setTyped] = useState<Readonly<Record<string, string>>>({});
  const structure = past[at]!;
  const [failed, setFailed] = useState("");

  const show = (next: number, list: readonly QuantumStructure[]) => {
    setPast(list);
    setAt(next);
    p.onEdit(list[next]!);
  };
  const change = (next: QuantumStructure) => show(at + 1, [...past.slice(0, at + 1), next]);
  const type = (id: number, field: AtomField, raw: string) => {
    const got = editAtom(structure, id, field, raw, unit);
    setTyped((was) => ({ ...was, [`${id}.${field}`]: raw }));
    if (got.ok) change(got.value);
  };
  const add = () => {
    const near = structure.atoms.at(-1)?.xyz_bohr ?? [0, 0, 0];
    change(addAtom(structure, nextAtomId(past), 1, [near[0]! + 1 / BOHR_IN_ANGSTROM, near[1]!, near[2]!]));
  };
  const shown = (id: number, field: "x" | "y" | "z", bohr: number) =>
    typed[`${id}.${field}`] ?? String(Number(toDisplay(bohr, unit).toPrecision(6)));
  const issues = formIssues(structure);
  // A field that reads as no number still shows its text, so the molecule must not be used with the old value.
  const unread = structure.atoms.flatMap((a, row) => (["x", "y", "z"] as const).flatMap((axis) => {
    const text = typed[`${a.id}.${axis}`];
    return text === undefined || (text.trim() !== "" && Number.isFinite(Number(text))) ? [] : [{ id: a.id, axis, row: row + 1 }];
  }));

  return (
    <div className="setup-fields">
      <p className="setup-note">Elements hydrogen to neon (H to Ne).</p>
      <FormField id="molecule-unit" label="Unit">
        {(field) => (
          <Select {...field} value={unit} options={[{ value: "angstrom", label: "Å (angstrom)" }, { value: "bohr", label: "bohr" }]}
            onChange={(v) => { setTyped({}); setUnit(v as LengthUnit); }} />
        )}
      </FormField>
      <table className="molecule-rows">
        <thead><tr><th>Element</th><th>x</th><th>y</th><th>z</th><th><span className="sr-only">Delete</span></th></tr></thead>
        <tbody>
          {structure.atoms.map((a, row) => (
            <tr key={a.id}>
              <td>
                <label className="sr-only" htmlFor={`atom-${a.id}-element`}>Element of atom {row + 1}</label>
                <Select id={`atom-${a.id}-element`}
                  value={elements.find((e) => e.z === a.z)?.symbol ?? "H"} options={ELEMENTS} onChange={(v) => type(a.id, "species", v)} />
              </td>
              {(["x", "y", "z"] as const).map((axis, i) => (
                <td key={axis}>
                  <input className="ui-input num" inputMode="decimal" aria-label={`${axis} of atom ${row + 1}`}
                    aria-invalid={unread.some((u) => u.id === a.id && u.axis === axis) || undefined}
                    value={shown(a.id, axis, a.xyz_bohr[i]!)} onChange={(e) => type(a.id, axis, e.target.value)} />
                </td>
              ))}
              <td>
                <Button variant="secondary" onPress={() => change(removeAtoms(structure, [a.id]))}>
                  <span aria-hidden="true">✕</span><span className="sr-only">Delete atom {row + 1}</span>
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="ui-row">
        <Button variant="secondary" onPress={add}>Add atom</Button>
        <Button variant="secondary" disabled={at === 0} onPress={() => { setTyped({}); show(at - 1, past); }}>Undo</Button>
        <Button variant="secondary" disabled={at === past.length - 1} onPress={() => { setTyped({}); show(at + 1, past); }}>Redo</Button>
      </div>
      {p.onImport && (
        <label className="setup-note">
          Import XYZ (read in {unit === "bohr" ? "bohr" : "Å"}, charge 0, multiplicity 1)
          <input type="file" accept=".xyz" onChange={(e) => {
            const file = e.target.files?.[0];
            // Cleared, so that choosing the same file again (after mending it) reads it again.
            e.target.value = "";
            setFailed("");
            if (file) void p.onImport!(file, unit).then((got) => {
              if (typeof got === "string") setFailed(got);
              else { setTyped({}); change(got); }
            });
          }} />
        </label>
      )}
      {failed && <p className="ui-error" role="alert">The file could not be read: {failed}</p>}
      {unread.map((u) => <p key={`${u.id}.${u.axis}`} className="ui-error" role="alert">{u.axis} of atom {u.row} is not a number</p>)}
      {issues.map((i) => <p key={`${i.path} ${i.message}`} role="alert">{i.message}</p>)}
      <Button variant="primary" disabled={issues.length > 0 || unread.length > 0} onPress={() => p.onUse(structure)}>Use this molecule</Button>
    </div>
  );
}

export function MoleculeSheet(p: MoleculeSheetProps) {
  return (
    <Sheet open={p.open} title="Edit molecule" onClose={p.onClose}>
      <Editor {...p} />
    </Sheet>
  );
}
