// DS-DQ02: the nuclei table and viewport with units, measurements, charge and spin, and the commit.
import type { Issue, QuantumStructure, RowEdit, SaveStateProps } from "@bstudio/contracts";
import { Button, Select, SelectionMeasurement } from "@bstudio/ui";
import { StructureEditor } from "@bstudio/ui-science";
import { elements, type LengthUnit } from "../model/elements.ts";
import { atomRows, bondLabels, measure, moleculeScene, selectionProps, type RawEdits } from "../model/moleculeForm.ts";
import { ChargeSpinField, type ChargeSpinFieldProps } from "./ChargeSpinField.tsx";

export type MoleculeEditorProps = {
  readonly structure: QuantumStructure;
  readonly unit: LengthUnit;
  readonly rawEdits: RawEdits;
  readonly cellErrors: Readonly<Record<string, string>>;
  readonly selectedIds: readonly number[];
  readonly issues: readonly Issue[];
  readonly chargeSpin: ChargeSpinFieldProps;
  readonly saveState: SaveStateProps["state"];
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly busy: boolean;
  readonly addZ: number;
  onAddZ(z: number): void;
  onUnit(unit: LengthUnit): void;
  onSelect(ids: readonly number[]): void;
  onEdit(e: RowEdit): void;
  onUndo(): void;
  onRedo(): void;
  onAdd(): void;
  onDelete(): void;
  onSave(): void;
  onUseServer(): void;
  onKeepMine(): void;
  onCommit(): void;
};

export function MoleculeEditor(p: MoleculeEditorProps) {
  const measured = measure(p.structure, p.selectedIds);
  const bonds = bondLabels(p.structure);
  const blocked = p.saveState === "conflict" ? "Resolve the draft conflict first"
    : p.issues[0]?.message ?? Object.values(p.cellErrors)[0];
  return (
    <div>
      <label htmlFor="display-unit">Display unit</label>{" "}
      <Select id="display-unit" value={p.unit} onChange={(v) => p.onUnit(v as LengthUnit)}
        options={[{ value: "bohr", label: "bohr" }, { value: "angstrom", label: "angstrom" }]} />
      {p.saveState === "conflict" && (
        <div role="alert">
          <p>This draft was changed elsewhere.</p>
          <Button variant="secondary" onPress={p.onUseServer}>Use server draft</Button>
          <Button variant="secondary" onPress={p.onKeepMine}>Keep mine</Button>
        </div>
      )}
      <StructureEditor
        label="Molecule"
        scene={moleculeScene(p.structure, p.unit)}
        rows={atomRows(p.structure, p.unit, p.rawEdits)}
        unit={p.unit}
        readOnly={false}
        errors={p.cellErrors}
        selectedIds={p.selectedIds}
        onSelect={p.onSelect}
        onEdit={p.onEdit}
        saveState={p.saveState}
        canUndo={p.canUndo}
        canRedo={p.canRedo}
        onUndo={p.onUndo}
        onRedo={p.onRedo}
        onSave={p.onSave}
        onReload={p.onUseServer}
      />
      <label htmlFor="add-element">Element</label>{" "}
      <Select id="add-element" value={String(p.addZ)} onChange={(v) => p.onAddZ(Number(v))}
        options={elements.map((e) => ({ value: String(e.z), label: e.symbol }))} />
      <Button variant="secondary" onPress={p.onAdd}>Add nucleus</Button>
      <Button variant="danger" disabled={p.selectedIds.length === 0} disabledReason="Select a nucleus first" onPress={p.onDelete}>
        Delete selected
      </Button>
      <SelectionMeasurement {...selectionProps(p.structure, p.selectedIds, p.unit)} />
      {measured?.kind === "distance" && (
        <p>
          Distance <span data-value={String(measured.bohr)} data-unit="bohr">{String(measured.bohr)} bohr</span>,{" "}
          <span data-value={String(measured.angstrom)} data-unit="angstrom">{String(measured.angstrom)} angstrom</span>
        </p>
      )}
      {measured?.kind === "angle" && (
        <p>Angle <span data-value={String(measured.degrees)} data-unit="degrees">{String(measured.degrees)} degrees</span></p>
      )}
      <p>Bonds (display guess): {bonds.length === 0 ? "none" : bonds.join(", ")}</p>
      <ChargeSpinField {...p.chargeSpin} />
      {p.issues.length > 0 && (
        <ul aria-label="Problems">{p.issues.map((i) => <li key={`${i.path} ${i.code}`}>{i.message}</li>)}</ul>
      )}
      <Button variant="primary" busy={p.busy} disabled={blocked !== undefined}
        {...(blocked === undefined ? {} : { disabledReason: blocked })} onPress={p.onCommit}>
        Commit revision
      </Button>
    </div>
  );
}
