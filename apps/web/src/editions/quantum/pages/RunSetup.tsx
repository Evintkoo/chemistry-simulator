// The setup beside a molecule run's stage, filled from the run's own config. Changing it offers an honest new run.
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { AttemptSnapshot, QuantumStructure } from "@bstudio/contracts";
import { sendOnce } from "@bstudio/web-client";
import { ActionError } from "../../../app/ActionError.tsx";
import { gateAction } from "../../../app/editionKit.ts";
import type { SetupProps } from "../../../app/editionRegistry.ts";
import { keeping, perform, runFlow } from "../../../app/flow.ts";
import { useApi, useCapabilities, useConnectivity } from "../../../app/providers.tsx";
import { useAction } from "../../../app/useAction.ts";
import { UnfinishedChanges } from "../../../features/live/ui/UnfinishedChanges.tsx";
import { rerunFlow } from "../../../features/live/model/rerunFlow.ts";
import { setupActions, type SetupAction } from "../../../features/live/model/setupActions.ts";
import { structureData } from "../../../features/projects/model/examples.ts";
import { artifactsQuery } from "../../../features/results/api/queries.ts";
import { recipeIssues, toRecipeInput } from "../model/basisForm.ts";
import type { LengthUnit } from "../model/elements.ts";
import { formIssues } from "../model/moleculeForm.ts";
import { molChanges, molSetupFromConfig, structureChanged, type MolSetup } from "../model/molSetup.ts";
import { renameForMolecule } from "../model/renameFlow.ts";
import { MoleculeSetup } from "../ui/MoleculeSetup.tsx";
import { MoleculeSheet } from "../ui/MoleculeSheet.tsx";

export function RunSetup({ run, onPreview, onRun }: SetupProps & { readonly run: AttemptSnapshot }) {
  const api = useApi();
  const action = useAction();
  const capabilities = useCapabilities();
  const connectivity = useConnectivity();
  const [intents] = useState(() => new Map<string, string>());
  const [edited, setEdited] = useState<MolSetup | null>(null);
  const [showRun, setShowRun] = useState(false);
  // Another run in the same panel: what was typed for the last one goes, the panel and the focus in it stay.
  const panel = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(run.id);
  if (shown !== run.id) {
    setShown(run.id);
    setEdited(null);
    setShowRun(false);
  }
  const [editing, setEditing] = useState<{ draft: QuantumStructure } | null>(null);
  const list = useQuery({ ...artifactsQuery(api, run.id, run.state), placeholderData: (was) => was });
  const config = list.data?.config as unknown as Parameters<typeof molSetupFromConfig>[0] | undefined;
  const base = useMemo(() => (config ? molSetupFromConfig(config) : null), [config]);
  const now = edited ?? base;
  const newStructure = base && now && structureChanged(base, now) ? now.structure : null;
  const drawn = editing?.draft ?? (showRun ? null : newStructure);
  const picture = useMemo(() => (drawn && drawn.atoms.length > 0 ? structureData(drawn) : null), [JSON.stringify(drawn)]);

  useEffect(() => {
    onPreview(picture);
  }, [picture]);

  if (!base || !now) return <p role="status">{list.error ? "The setup of this run could not be read." : "Reading the setup…"}</p>;

  const was = molChanges(base, now);
  const changed = Object.keys(was).length > 0;
  const worker = capabilities.data?.editions.find((e) => e.edition === "quantum");
  const sets = worker?.basisSets ?? [];
  const parsed = changed && worker ? toRecipeInput(now.raw, "new", sets, now.structure.atoms.map((a) => a.z)) : null;
  const issues = !changed ? [] : formIssues(now.structure).concat(
    parsed === null ? [] : !parsed.ok ? parsed.error
      : recipeIssues(now.structure, parsed.value, { actions: worker!.actions, basisSets: sets }));
  const problems = [...new Set(issues.map((i) => i.message))];
  const gate = capabilities.data ? gateAction(capabilities.data, "quantum", "scf", connectivity) : null;
  const blocked = list.isPlaceholderData ? "Reading the setup…" : gate === null ? "Loading the worker capabilities" : !gate.enabled ? gate.reason
    : problems.length > 0 ? "Fix the setting marked above" : null;

  const act = (chosen: SetupAction) => {
    if (chosen === "keep") return setEdited(null);
    // Only a changed setup is parsed, and the button is blocked unless it reads as a recipe.
    let input = null;
    if (parsed?.ok) {
      const { structureId: _, ...rest } = parsed.value;
      input = rest;
    }
    const intent = JSON.stringify([chosen, run.id, input, newStructure]);
    void action.run(
      () => sendOnce(intents, intent, (intentKey) => runFlow(keeping(intentKey, (e) => perform(api, null, e)), rerunFlow({
        projectId: run.projectId, recipeId: run.recipeId, runId: run.id, structure: newStructure,
        oldStructure: base.structure, input, stop: chosen === "stop" || chosen === "update", intentKey,
      }))),
      (job) => {
        // The pressed button goes with the changes: the focus stays in the panel.
        panel.current?.focus();
        setEdited(null);
        if (newStructure) void renameForMolecule(api, run.projectId, base.structure, newStructure as QuantumStructure).finally(() => onRun(job.id));
        else onRun(job.id);
      },
    );
  };

  const importFile = async (file: File, units: LengthUnit) => {
    const got = await api.importStructure(run.projectId, { file, options: { format: "molecule_xyz", units, charge: 0, multiplicity: 1 } });
    return got.ok ? got.value.structure as QuantumStructure : got.error.issues[0]?.message ?? got.error.message;
  };

  const { primary, secondary } = setupActions(run.state, changed);
  return (
    <div ref={panel} tabIndex={-1} className="setup-panel">
      <ActionError error={action.error} onReload={action.reload} />
      {!changed && <UnfinishedChanges projectId={run.projectId} settings={now.raw} onUse={(raw) => setEdited({ ...now, raw })} />}
      <MoleculeSetup setup={now} was={was} problems={problems} primary={primary}
        secondary={secondary} busy={action.busy} blocked={blocked}
        preview={newStructure ? { shown: !showRun, onToggle: () => setShowRun((s) => !s) } : null}
        running={run.state === "running" || run.state === "starting" || run.state === "queued"}
        onChange={(next) => { setShowRun(false); setEdited(next); }} onUndo={() => setEdited(null)} onAct={act}
        onEditMolecule={() => setEditing({ draft: now.structure })} />
      <MoleculeSheet open={editing !== null} start={now.structure} onImport={importFile}
        onEdit={(draft) => setEditing({ draft })} onClose={() => setEditing(null)}
        onUse={(structure) => { setEdited({ ...now, structure }); setShowRun(false); setEditing(null); }} />
    </div>
  );
}
