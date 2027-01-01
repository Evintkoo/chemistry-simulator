// Route /materials/projects/:pid/structure: lattice wizard, import, editing with a server draft, commit.
import { useEffect, useMemo, useRef, useState } from "react";
import type { ImportOptions, ImportPreview, Issue, MaterialsStructure } from "@bstudio/contracts";
import { ok } from "@bstudio/domain-core";
import { buildLattice, validateStructure } from "@bstudio/domain-core/structure";
import { Button, Spinner } from "@bstudio/ui";
import type { Api } from "@bstudio/web-client";
import { ActionError } from "../../../app/ActionError.tsx";
import { PageError } from "../../../app/errors.tsx";
import { perform, runFlow, type Flow } from "../../../app/flow.ts";
import { useApi } from "../../../app/providers.tsx";
import { useAction } from "../../../app/useAction.ts";
import { useFlow } from "../../../app/useFlow.ts";
import { useServerDraft } from "../../../features/drafts/application/useServerDraft.ts";
import { loadDraft } from "../../../features/drafts/model/draftSync.ts";
import { LeaveGuard } from "../../../features/drafts/ui/DraftStatus.tsx";
import { createDraft, draftReducer, type DraftAction } from "../../../features/structure/model/draftReducer.ts";
import { commitFlow, importFlow, parseLattice, removeAtom, toNumber, type LatticeRaw } from "../model/latticeForm.ts";
import { LatticeParameters } from "../ui/LatticeParameters.tsx";
import { MaterialsEditorView } from "../ui/MaterialsEditorView.tsx";
import { PeriodicCellEditor } from "../ui/PeriodicCellEditor.tsx";
import { saveFigure } from "./figures.ts";
import { structureFlow, type LoadedStructure } from "./projectFlow.ts";

type Stored = { baseRevisionId: string | null; value: MaterialsStructure | null };

/** The import options of a file: the cell is only sent when the user gave one. */
export function importOptions(fileName: string, cell: readonly [string, string, string]): { options: ImportOptions } | { error: string } {
  const format = fileName.toLowerCase().endsWith(".extxyz") ? "extxyz" as const : "xyz" as const;
  if (cell.every((c) => c.trim() === "")) return { options: { format, units: "lj_reduced" } };
  const edges = cell.map(toNumber) as [number, number, number];
  if (!edges.every((e) => e > 0 && Number.isFinite(e))) return { error: "give three positive cell edges, or none" };
  return { options: { format, units: "lj_reduced", cell: edges } };
}

export function structureActions(api: Api) {
  const run = <T,>(flow: Flow<T>) => runFlow((e) => perform(api, null, e), flow);
  return {
    preview: (projectId: string, file: Blob, options: ImportOptions) => api.importStructure(projectId, { file, options }),
    commit: (projectId: string, s: MaterialsStructure, parentId: string | null) => run(commitFlow(projectId, s, parentId)),
    commitImport: (projectId: string, importId: string, options: ImportOptions, parentId: string | null) =>
      run(importFlow(projectId, importId, options, parentId)),
  };
}

export function Structure({ projectId }: { readonly projectId: string }) {
  const [generation, setGeneration] = useState(0);
  const flow = useMemo(() => structureFlow(projectId), [projectId, generation]);
  const loaded = useFlow(flow);
  if (loaded.state === "error") return <PageError heading="Structure" error={loaded.error} onRetry={() => setGeneration((n) => n + 1)} />;
  if (loaded.state === "loading") return <Spinner label="Loading" />;
  // A commit makes a new base revision, so the editor and its draft sync start over.
  return <Editor key={generation} projectId={projectId} loaded={loaded.value} onCommitted={() => setGeneration((n) => n + 1)} />;
}

const ROUTE = "/materials/projects/:pid/structure";

function Editor({ projectId, loaded, onCommitted }: { readonly projectId: string; readonly loaded: LoadedStructure; onCommitted(): void }) {
  const api = useApi();
  const action = useAction();
  const sync = useServerDraft(api, projectId);
  const actions = structureActions(api);
  const baseId = loaded.base?.id ?? null;
  const [start] = useState(() => {
    const committed = (loaded.base?.structure ?? null) as MaterialsStructure | null;
    const offered = loadDraft(loaded.draft, { structure: baseId, recipe: null });
    const applied = offered.apply.structure as MaterialsStructure | null | undefined;
    const stale = offered.offer.structure as MaterialsStructure | null | undefined;
    const draft = createDraft<MaterialsStructure | null>(committed, baseId);
    return { draft: applied ? draftReducer(draft, { type: "edit", next: applied }) : draft, stale: stale ?? null };
  });
  const [draft, setDraft] = useState(start.draft);
  const [stale, setStale] = useState(start.stale);
  const [lattice, setLattice] = useState<LatticeRaw>({ kind: "fcc", cells: ["4", "4", "4"], density: "0.8" });
  const [latticeIssues, setLatticeIssues] = useState<readonly Issue[]>([]);
  const [issues, setIssues] = useState<readonly Issue[]>([]);
  const [invalid, setInvalid] = useState(0);
  const [requested, setRequested] = useState(false);
  const [cell, setCell] = useState<[string, string, string]>(["", "", ""]);
  const [preview, setPreview] = useState<{ result: ImportPreview; options: ImportOptions } | null>(null);
  const [cellError, setCellError] = useState<string | null>(null);
  const [rejected, setRejected] = useState<string | null>(null);
  const capture = useRef<(() => Promise<Blob>) | null>(null);
  const structure = draft.present;

  const apply = (step: DraftAction<MaterialsStructure | null>) => {
    const next = draftReducer(draft, step);
    setDraft(next);
    // Every step changes the structure: undo and redo are offered only where there is one.
    sync.edit("structure", { baseRevisionId: baseId, value: next.present });
    setIssues([]);
    setStale(null);
  };

  const refuse = (found: readonly Issue[], set: (i: readonly Issue[]) => void) => {
    set(found);
    api.log.debug("client_input_rejected", { code: found[0]!.code, route: ROUTE });
  };

  const generate = () => {
    const spec = parseLattice(lattice);
    if (!spec.ok) return refuse(spec.error, setLatticeIssues);
    // The form was read with the builder's own rules, so this builds.
    const built = buildLattice(spec.value) as Extract<ReturnType<typeof buildLattice>, { ok: true }>;
    setLatticeIssues([]);
    setInvalid(0);
    apply({ type: "edit", next: built.value });
  };

  const conflict = sync.state.status === "conflict";
  const commitBlocked = structure === null ? "There is no structure yet"
    : conflict ? "Resolve the draft conflict first"
    : invalid > 0 ? "Fix the fields that are not numbers"
    : null;
  // Held from the request to the reply, and for good once it succeeded: the editor then starts over.
  const committing = useRef(false);

  const send = (request: () => ReturnType<typeof actions.commit>) => void action.run(async () => {
    const r = await request();
    if (!r.ok) committing.current = false;
    return r;
  }, onCommitted);

  // The one way to a commit: the button, Save and Ctrl/Cmd+S all come here.
  const commit = () => {
    if (structure === null || commitBlocked !== null || committing.current) return;
    const found = validateStructure(structure);
    if (found.length > 0) return refuse(found, setIssues);
    committing.current = true;
    // An autosave still on its way would race the flow that clears the draft, so it is sent first.
    sync.flush();
    setRequested(true);
  };

  useEffect(() => {
    if (!requested || sync.state.status === "saving" || sync.state.status === "unsaved") return;
    setRequested(false);
    // Sending that last edit can end in a conflict or a failure: then nothing is committed.
    if (sync.state.status !== "saved" || commitBlocked !== null || structure === null) {
      committing.current = false;
      return;
    }
    send(() => actions.commit(projectId, structure, baseId));
  }, [requested, sync.state.status]);

  const importFile = async (file: File) => {
    setPreview(null);
    setRejected(null);
    const got = importOptions(file.name, cell);
    if ("error" in got) {
      setCellError(got.error);
      api.log.debug("client_input_rejected", { code: "invalid_cell", route: ROUTE });
      return;
    }
    setCellError(null);
    await action.run(async () => {
      const r = await actions.preview(projectId, file, got.options);
      if (!r.ok) {
        const atCell = r.error.issues.find((i) => i.path === "/cell");
        if (atCell) setCellError(atCell.message);
        return r;
      }
      return ok({ result: r.value, options: got.options });
    }, setPreview);
  };

  const acceptImport = () => {
    if (!preview || conflict || committing.current) return;
    committing.current = true;
    send(() => actions.commitImport(projectId, preview.result.importId, preview.options, baseId));
  };

  const takeServer = () => {
    const theirs = sync.state.server?.structure as Stored | null | undefined;
    sync.useServer();
    setDraft(createDraft(theirs ? theirs.value : (loaded.base?.structure ?? null) as MaterialsStructure | null, baseId));
    setInvalid(0);
  };

  const downloadPng = async () => {
    const png = await capture.current?.();
    if (png) saveFigure(api, loaded.base?.id ?? projectId, "structure", png, ROUTE);
  };

  return (
    <MaterialsEditorView
      editor={(
        <PeriodicCellEditor
          structure={structure}
          saveState={sync.state.status}
          canUndo={draft.past.length > 0}
          canRedo={draft.future.length > 0}
          deleteBlocked={loaded.base ? null : "Commit the structure first"}
          captureRef={capture}
          onChange={(next) => apply({ type: "edit", next })}
          onInvalid={setInvalid}
          // Offered only for an atom of a committed structure (`deleteBlocked`).
          onDelete={(id) => apply({ type: "edit", next: removeAtom(structure!, id, loaded.base!.sha256) })}
          onUndo={() => apply({ type: "undo" })}
          onRedo={() => apply({ type: "redo" })}
          onSave={commit}
          onReload={takeServer}
        />
      )}
      lattice={<LatticeParameters value={lattice} issues={latticeIssues} onChange={setLattice} onGenerate={generate} />}
      importing={{
        cell, preview: preview?.result ?? null, cellError, rejected, busy: action.busy,
        onCell: setCell, onFile: (file) => void importFile(file),
        onReject: (reason) => setRejected({ too_large: "The file is too large.", wrong_type: "Choose an .xyz or .extxyz file.", multiple: "Choose one file." }[reason]),
        onUse: acceptImport,
      }}
      issues={issues}
      notice={(
        <>
          <LeaveGuard sync={sync} />
          {sync.state.status === "failed" && (
            <div className="ui-card ui-notice ui-row" role="alert">
              <span>The draft could not be saved.</span>
              <Button variant="secondary" onPress={sync.flush}>Retry saving</Button>
            </div>
          )}
          <ActionError error={action.error} onReload={action.reload} />
        </>
      )}
      conflict={conflict}
      staleDraft={stale !== null}
      commitBlocked={commitBlocked}
      committing={action.busy || requested}
      onCommit={commit}
      onUseServer={takeServer}
      onKeepMine={sync.keepMine}
      onApplyDraft={() => apply({ type: "edit", next: stale! })}
      onDownloadPng={() => void downloadPng()}
    />
  );
}
