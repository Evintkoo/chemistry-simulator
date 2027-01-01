// The molecule page without its data access: import, editing, draft and commit.
import { useReducer, useState } from "react";
import type { QuantumStructure, RowEdit } from "@bstudio/contracts";
import { Button, FileDropzone, FormField, Heading, NumericInput, Select, Spinner } from "@bstudio/ui";
import { ActionError } from "../../../app/ActionError.tsx";
import { RouteError } from "../../../app/errors.tsx";
import type { FlowState } from "../../../app/useFlow.ts";
import type { Action } from "../../../app/useAction.ts";
import type { ServerDraft } from "../../../features/drafts/application/useServerDraft.ts";
import { createDraft, draftReducer, type DraftAction } from "../../../features/structure/model/draftReducer.ts";
import type { LengthUnit } from "../model/elements.ts";
import {
  addAtom, editAtom, electrons, emptyMolecule, formIssues, nextAtomId, removeAtoms, symbolOf, type AtomField, type RawEdits,
} from "../model/moleculeForm.ts";
import { startingStructure, type ImportChoice, type MoleculeData, type Pending, type moleculeIntents } from "../model/moleculePage.ts";
import { MoleculeEditor } from "./MoleculeEditor.tsx";

export type MoleculeViewProps = {
  readonly data: FlowState<MoleculeData>;
  readonly draft: ServerDraft;
  readonly action: Action;
  readonly pending: Pending | null;
  readonly intents: ReturnType<typeof moleculeIntents>;
  setPending(p: Pending | null): void;
};

const without = (record: Readonly<Record<string, string>>, key: string) =>
  Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));

function ImportPanel({ pending, parentId, intents, setPending, blocked }: {
  readonly pending: Pending | null;
  readonly parentId: string | null;
  readonly intents: MoleculeViewProps["intents"];
  setPending(p: Pending | null): void;
  /** Why nothing may be committed now. */
  readonly blocked: { readonly busy: boolean; readonly conflict: boolean };
}) {
  const [units, setUnits] = useState("");
  const [charge, setCharge] = useState("");
  const [multiplicity, setMultiplicity] = useState("");
  const [rejected, setRejected] = useState<string | null>(null);
  const whole = (raw: string) => /^\s*-?\d+\s*$/.test(raw);
  const ready = units !== "" && whole(charge) && whole(multiplicity);
  const choice = (): ImportChoice => ({ units: units as ImportChoice["units"], charge: Number(charge), multiplicity: Number(multiplicity) });
  return (
    <section aria-label="Import">
      <h2>Import XYZ</h2>
      <FormField id="import-units" label="Units in the file">
        {(a) => (
          <Select {...a} value={units} onChange={setUnits}
            options={[{ value: "", label: "Choose units" }, { value: "angstrom", label: "angstrom" }, { value: "bohr", label: "bohr" }]} />
        )}
      </FormField>
      <FormField id="import-charge" label="Charge of the file">
        {(a) => <NumericInput {...a} rawValue={charge} onChange={setCharge} />}
      </FormField>
      <FormField id="import-multiplicity" label="Multiplicity of the file">
        {(a) => <NumericInput {...a} rawValue={multiplicity} onChange={setMultiplicity} />}
      </FormField>
      <FileDropzone accept={[".xyz"]} maxBytes={67108864} disabled={!ready}
        onFile={(file) => { setRejected(null); void intents.preview(file, choice()); }}
        onReject={setRejected} />
      {!ready && <p>Choose the units and give the charge and multiplicity first.</p>}
      {rejected && <p role="alert">File refused: {rejected}</p>}
      {pending && (
        <div aria-label="Import preview" role="group">
          <p>{pending.preview.atomCount} nuclei: {(pending.preview.structure as QuantumStructure).atoms.map((a) => symbolOf(a.z)).join(" ")}</p>
          {pending.preview.warnings.length > 0 && (
            <ul aria-label="Warnings">{pending.preview.warnings.map((w) => <li key={`${w.path} ${w.code}`}>{w.message}</li>)}</ul>
          )}
          <Button variant="primary" busy={blocked.busy} disabled={blocked.conflict}
            {...(blocked.conflict ? { disabledReason: "Resolve the draft conflict first" } : {})}
            onPress={() => void intents.useImport(pending, parentId)}>Use this structure</Button>
          <Button variant="secondary" onPress={() => setPending(null)}>Cancel</Button>
        </div>
      )}
    </section>
  );
}

function Editor({ data, draft, action, intents }: Omit<MoleculeViewProps, "data" | "pending" | "setPending"> & { readonly data: MoleculeData }) {
  const parentId = data.latest?.id ?? null;
  const [start] = useState(() => startingStructure(draft.state.structure as never, data.latest, emptyMolecule));
  const [history, dispatch] = useReducer(draftReducer<QuantumStructure>, start.value, (v) => createDraft(v, parentId));
  const structure = history.present;
  const [offered, setOffered] = useState(start.offered);
  const [unit, setUnit] = useState<LengthUnit>("bohr");
  const [selected, setSelected] = useState<readonly number[]>([]);
  const [rawEdits, setRawEdits] = useState<RawEdits>({});
  const [cellErrors, setCellErrors] = useState<Readonly<Record<string, string>>>({});
  const [chargeText, setChargeText] = useState<{ charge: string; multiplicity: string } | null>(null);
  const [addZ, setAddZ] = useState(1);

  const chargeSpin = chargeText ?? { charge: String(structure.charge), multiplicity: String(structure.multiplicity) };
  const count = electrons(structure.atoms.map((a) => a.z), chargeSpin.charge, chargeSpin.multiplicity);
  const textIssues = count.ok ? [] : count.error;
  // What is typed decides; the stored numbers may still be the last readable ones.
  const issues = [...formIssues(structure).filter((i) => i.path !== "/charge" && i.path !== "/multiplicity"), ...textIssues];

  const apply = (a: DraftAction<QuantumStructure>) => {
    // Undo and redo are offered only when there is a step to take, so each action changes the molecule.
    const next = draftReducer(history, a);
    dispatch(a);
    draft.edit("structure", { baseRevisionId: parentId, value: next.present });
  };
  const change = (next: QuantumStructure) => apply({ type: "edit", next });
  const clearText = () => {
    setRawEdits({});
    setCellErrors({});
    setChargeText(null);
  };
  const onEdit = (e: RowEdit) => {
    const key = `${e.id}.${e.field}`;
    const result = editAtom(structure, e.id, e.field as AtomField, e.raw, unit);
    // The typed text stays on screen as it is, readable or not.
    setRawEdits((r) => ({ ...r, [key]: e.raw }));
    setCellErrors((errors) => (result.ok ? without(errors, key) : { ...errors, [key]: result.error.message }));
    if (result.ok) change(result.value);
  };
  const onSelect = (ids: readonly number[]) => {
    const [id] = ids;
    if (ids.length !== 1 || id === undefined) return setSelected(ids.slice(0, 3));
    // Picking one nucleus at a time builds up a pair or a triple.
    setSelected((s) => (s.includes(id) ? s.filter((v) => v !== id) : [...s, id].slice(-3)));
  };

  return (
    <>
      {offered && (
        <div role="status">
          <p>A draft based on an older revision exists. It was not applied.</p>
          <Button variant="secondary" onPress={() => { change(offered); setOffered(null); clearText(); }}>Open older draft</Button>
        </div>
      )}
      <MoleculeEditor
        structure={structure}
        unit={unit}
        rawEdits={rawEdits}
        cellErrors={cellErrors}
        selectedIds={selected}
        issues={issues}
        chargeSpin={{
          ...chargeSpin,
          electrons: count.ok ? count.value.nElectrons : null,
          issues: textIssues,
          onChange(v) {
            setChargeText(v);
            const charge = Number(v.charge);
            const multiplicity = Number(v.multiplicity);
            if (v.charge.trim() !== "" && Number.isInteger(charge) && v.multiplicity.trim() !== "" && Number.isInteger(multiplicity)) {
              change({ ...structure, charge, multiplicity });
            }
          },
        }}
        saveState={draft.state.status}
        canUndo={history.past.length > 0}
        canRedo={history.future.length > 0}
        busy={action.busy}
        addZ={addZ}
        onAddZ={setAddZ}
        onUnit={(u) => { setUnit(u); setRawEdits({}); setCellErrors({}); }}
        onSelect={onSelect}
        onEdit={onEdit}
        onUndo={() => { clearText(); apply({ type: "undo" }); }}
        onRedo={() => { clearText(); apply({ type: "redo" }); }}
        onAdd={() => {
          const id = nextAtomId([
            structure, ...history.past, ...history.future, ...data.revisions.map((r) => r.structure as QuantumStructure),
          ]);
          const top = Math.max(-1.4, ...structure.atoms.map((a) => a.xyz_bohr[2]));
          change(addAtom(structure, id, addZ, [0, 0, top + 1.4]));
        }}
        onDelete={() => { change(removeAtoms(structure, selected)); setSelected([]); clearText(); }}
        onSave={draft.flush}
        onUseServer={() => {
          const server = draft.state.server?.structure as { value: QuantumStructure } | null | undefined;
          dispatch({ type: "load", value: server?.value ?? (data.latest?.structure as QuantumStructure | undefined) ?? emptyMolecule, revision: parentId });
          clearText();
          draft.useServer();
        }}
        onKeepMine={draft.keepMine}
        onCommit={() => void intents.commit(structure, parentId)}
      />
    </>
  );
}

export function MoleculeView(p: MoleculeViewProps) {
  const { data, draft } = p;
  return (
    <>
      <Heading level={1}>Molecule</Heading>
      <ActionError error={p.action.error} onReload={p.action.reload} />
      {data.state === "error" && <RouteError error={data.error} onRetry={p.action.reload} />}
      {(data.state === "loading" || (data.state === "ready" && draft.state.server === null)) && <Spinner label="Loading" />}
      {data.state === "ready" && draft.state.server !== null && (
        <>
          <p>{data.value.latest ? `Committed revision ${data.value.latest.id}` : "No committed revision yet."}</p>
          <ImportPanel pending={p.pending} parentId={data.value.latest?.id ?? null} intents={p.intents} setPending={p.setPending}
            blocked={{ busy: p.action.busy, conflict: draft.state.status === "conflict" }} />
          <Editor key={data.value.latest?.id ?? "new"} data={data.value} draft={draft} action={p.action} intents={p.intents} />
        </>
      )}
    </>
  );
}
