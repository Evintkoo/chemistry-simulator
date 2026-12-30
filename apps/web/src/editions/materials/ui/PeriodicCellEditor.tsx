import { useMemo, useState, type MutableRefObject } from "react";
import type { MaterialsStructure, RowEdit, SaveStateProps, ViewScene } from "@bstudio/contracts";
import { Button, FormField, NumericInput, Spinner } from "@bstudio/ui";
import { StructureEditor } from "@bstudio/ui-science";
import { toNumber } from "../model/latticeForm.ts";

export type PeriodicCellEditorProps = {
  readonly structure: MaterialsStructure | null;
  readonly loading?: boolean;
  readonly saveState: SaveStateProps["state"];
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** Why an atom cannot be deleted now, or null. */
  readonly deleteBlocked: string | null;
  readonly captureRef?: MutableRefObject<(() => Promise<Blob>) | null>;
  onChange(next: MaterialsStructure): void;
  /** Raw texts that are not numbers; the page refuses to commit while there are any. */
  onInvalid(count: number): void;
  onDelete(id: number): void;
  onUndo(): void;
  onRedo(): void;
  onSave(): void;
  onReload(): void;
};

const AXES = ["x", "y", "z"] as const;

/** A typed text stays on screen while it still means the stored number, or while it is no number yet. */
function shownRaw(typed: { raw: string; of: MaterialsStructure } | undefined, value: number, structure: MaterialsStructure): string {
  if (typed === undefined) return String(value);
  const parsed = toNumber(typed.raw);
  return (Number.isFinite(parsed) ? parsed === value : typed.of === structure) ? typed.raw : String(value);
}

export function PeriodicCellEditor(p: PeriodicCellEditorProps) {
  const [typed, setTyped] = useState<Readonly<Record<string, { raw: string; of: MaterialsStructure }>>>({});
  const [selected, setSelected] = useState<readonly number[]>([]);
  const s = p.structure;

  const scene = useMemo<ViewScene>(() => ({
    atoms: s ? s.atoms.ids.map((id, i) => ({ id, position: s.atoms.positions[i]!, species: s.species[0]!, colorIndex: 0, radius: 0.5 })) : [],
    cell: s ? [[s.cell[0], 0, 0], [0, s.cell[1], 0], [0, 0, s.cell[2]]] : null,
    unit: "sigma",
  }), [s]);

  if (p.loading) return <Spinner label="Loading" />;
  if (s === null) return <p>No structure yet. Generate a lattice or import a file.</p>;

  const errors: Record<string, string> = {};
  const rows = s.atoms.ids.map((id, i) => ({
    id,
    species: s.species[0]!,
    raw: AXES.map((axis, a) => {
      const key = `${id}.${axis}`;
      const raw = shownRaw(typed[key], s.atoms.positions[i]![a]!, s);
      if (!Number.isFinite(toNumber(raw))) errors[key] = "not a number";
      return raw;
    }) as [string, string, string],
  }));
  const cell = AXES.map((axis, a) => {
    const raw = shownRaw(typed[`cell.${axis}`], s.cell[a]!, s);
    return { axis, raw, error: toNumber(raw) > 0 ? undefined : "must be a positive number" };
  });
  const invalid = Object.keys(errors).length + cell.filter((c) => c.error !== undefined).length;

  // The count of bad fields follows the edit that causes or cures them.
  const note = (key: string, raw: string, bad: boolean, was: boolean) => {
    setTyped({ ...typed, [key]: { raw, of: s } });
    p.onInvalid(invalid + Number(bad) - Number(was));
  };

  const editCell = (a: number, raw: string) => {
    const value = toNumber(raw);
    const ok = value > 0 && Number.isFinite(value);
    note(`cell.${AXES[a]}`, raw, !ok, cell[a]!.error !== undefined);
    if (ok) p.onChange({ ...s, cell: s.cell.map((edge, i) => (i === a ? value : edge)) as MaterialsStructure["cell"] });
  };

  const editAtom = (e: RowEdit) => {
    if (e.field === "species") return; // one species only
    const a = AXES.indexOf(e.field);
    const value = toNumber(e.raw);
    const key = `${e.id}.${e.field}`;
    note(key, e.raw, !Number.isFinite(value), key in errors);
    if (!Number.isFinite(value)) return;
    const row = s.atoms.ids.indexOf(e.id);
    const positions = s.atoms.positions.map((position, i) =>
      (i === row ? position.map((x, k) => (k === a ? value : x)) as [number, number, number] : position));
    p.onChange({ ...s, atoms: { ...s.atoms, positions } });
  };

  const only = selected.length === 1 && s.atoms.ids.includes(selected[0]!) ? selected[0]! : null;
  const blocked = p.deleteBlocked ?? (only === null ? "Select one atom first" : null);

  return (
    <div className="ui-stack">
      <p data-testid="atom-count" data-value={s.atoms.ids.length}>{s.atoms.ids.length} atoms</p>
      <fieldset className="ui-row">
        <legend>Cell edges</legend>
        {cell.map((c, a) => (
          <FormField key={c.axis} id={`cell-${c.axis}`} label={`Cell ${c.axis} (sigma)`} {...(c.error ? { error: c.error } : {})}>
            {(field) => <NumericInput {...field} rawValue={c.raw} onChange={(raw) => editCell(a, raw)} />}
          </FormField>
        ))}
      </fieldset>
      <Button variant="danger" disabled={blocked !== null} {...(blocked === null ? {} : { disabledReason: blocked })}
        onPress={() => { if (only !== null) { setSelected([]); p.onDelete(only); } }}>
        Delete atom
      </Button>
      <StructureEditor
        label="Periodic cell"
        scene={scene}
        selectedIds={selected}
        onSelect={setSelected}
        {...(p.captureRef ? { captureRef: p.captureRef } : {})}
        rows={rows}
        unit="sigma"
        readOnly={false}
        errors={errors}
        onEdit={editAtom}
        saveState={p.saveState}
        canUndo={p.canUndo}
        canRedo={p.canRedo}
        onUndo={p.onUndo}
        onRedo={p.onRedo}
        onSave={p.onSave}
        onReload={p.onReload}
      />
    </div>
  );
}
