// The setup beside a run's stage, filled from the run's own config. Changing it offers an honest new run.
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { AttemptSnapshot, Issue, MaterialsStructure, RunConfig } from "@bstudio/contracts";
import { estimateResources, validateRecipe } from "@bstudio/domain-core/recipe";
import { sendOnce } from "@bstudio/web-client";
import { ActionError } from "../../../app/ActionError.tsx";
import { gateAction, gateIssues } from "../../../app/editionKit.ts";
import type { SetupProps } from "../../../app/editionRegistry.ts";
import { keeping, perform, runFlow } from "../../../app/flow.ts";
import { useApi, useCapabilities, useConnectivity } from "../../../app/providers.tsx";
import { useAction } from "../../../app/useAction.ts";
import { structureData } from "../../../features/projects/model/examples.ts";
import { artifactsQuery } from "../../../features/results/api/queries.ts";
import { PATHS, toRecipeInput, type LjRaw } from "../model/ljForm.ts";
import {
  changesOf, previewSeconds, previewWords, setupFromConfig, structureFor, type BoxSetup as Setup,
} from "../model/setup.ts";
import { UnfinishedChanges } from "../../../features/live/ui/UnfinishedChanges.tsx";
import { rerunFlow } from "../../../features/live/model/rerunFlow.ts";
import { setupActions, type SetupAction } from "../../../features/live/model/setupActions.ts";
import { BoxSetup } from "../ui/BoxSetup.tsx";

/** Where an issue of the run config belongs in the panel. */
export function problemsOf(issues: readonly Issue[], boxChanged: boolean): Record<string, string> {
  const found: Record<string, string> = {};
  for (const issue of issues) {
    const field = Object.entries(PATHS).find(([, path]) => path === issue.path)?.[0] as keyof LjRaw | undefined;
    if (issue.path === "/model/cutoff" && boxChanged) found.density = "The box is too small for the cutoff. Add atoms or lower the density.";
    else if (field === "steps" || field === "moves" || field === "maxSteps") found.length = issue.message;
    else if (issue.path === "/sampler/temperature") found.temperature = issue.message;
    else found[field ?? (issue.path.startsWith("/structure") ? "density" : "")] = issue.message;
  }
  return found;
}

export function RunSetup({ run, onPreview, onRun }: SetupProps & { readonly run: AttemptSnapshot }) {
  const api = useApi();
  const action = useAction();
  const capabilities = useCapabilities();
  const connectivity = useConnectivity();
  const [intents] = useState(() => new Map<string, string>());
  const [edited, setEdited] = useState<Setup | null>(null);
  const [showRun, setShowRun] = useState(false);
  // Another run in the same panel: what was typed for the last one goes, the panel and the focus in it stay.
  const panel = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(run.id);
  if (shown !== run.id) {
    setShown(run.id);
    setEdited(null);
    setShowRun(false);
  }
  // The list is read again when the state changes; the last one serves meanwhile, so the panel never blinks.
  const list = useQuery({ ...artifactsQuery(api, run.id, run.state), placeholderData: (was) => was });
  const config = list.data?.config as unknown as (RunConfig & { structure: MaterialsStructure }) | undefined;
  const base = useMemo(() => (config ? setupFromConfig(config as unknown as Parameters<typeof setupFromConfig>[0]) : null), [config]);
  const now = edited ?? base;
  const built = useMemo(() => (base && now ? structureFor(base, now) : null), [base, now?.atoms, now?.density, now?.hand]);

  useEffect(() => {
    onPreview(built?.ok && !showRun ? structureData(built.value) : null);
  }, [built, showRun]);

  if (!base || !now || !config) return <p role="status">{list.error ? "The setup of this run could not be read." : "Reading the setup…"}</p>;

  const was = changesOf(base, now);
  const changed = Object.keys(was).length > 0;
  const parsed = toRecipeInput(now.raw, "new");
  const structure = built?.ok ? built.value : config.structure;
  const worker = capabilities.data?.editions.find((e) => e.edition === "materials");
  const checked = changed && parsed.ok && worker ? validateRecipe(structure, parsed.value, worker, []) : null;
  const issues = !parsed.ok ? parsed.error : checked ? gateIssues(checked) : [];
  const problems = problemsOf(issues, built !== null);
  if (built && !built.ok) problems.density = built.error.message;
  const estimate = checked?.ok ? estimateResources(checked.value) : null;
  const gate = capabilities.data ? gateAction(capabilities.data, "materials", parsed.ok ? parsed.value.action : run.action as never, connectivity) : null;
  const blocked = list.isPlaceholderData ? "Reading the setup…" : gate === null ? "Loading the worker capabilities" : !gate.enabled ? gate.reason
    : changed && Object.keys(problems).length > 0 ? "Fix the setting marked above" : null;

  const act = (chosen: SetupAction) => {
    if (chosen === "keep") return setEdited(null);
    // Settings that do not parse are marked above and block both buttons, so a changed setup that gets here parses.
    let input = null;
    if (changed) {
      const { structureId: _, ...rest } = (parsed as Extract<typeof parsed, { ok: true }>).value;
      input = rest;
    }
    const intent = JSON.stringify([chosen, run.id, input, now.atoms, now.density]);
    void action.run(
      () => sendOnce(intents, intent, (intentKey) => runFlow(keeping(intentKey, (e) => perform(api, null, e)), rerunFlow({
        projectId: run.projectId, recipeId: run.recipeId, runId: run.id, structure: built?.ok ? built.value : null,
        oldStructure: config.structure, input, stop: chosen === "stop" || chosen === "update", intentKey,
      }))),
      // The pressed button goes with the changes: the focus stays in the panel.
      (job) => { panel.current?.focus(); setEdited(null); onRun(job.id); },
    );
  };

  const { primary, secondary } = setupActions(run.state, changed);
  const seconds = previewSeconds(now);
  return (
    <div ref={panel} tabIndex={-1} className="setup-panel">
      <ActionError error={action.error} onReload={action.reload} />
      {!changed && <UnfinishedChanges projectId={run.projectId} settings={now.raw} onUse={(raw) => setEdited({ ...now, raw })} />}
      <BoxSetup setup={now} was={was} problems={problems} primary={primary} secondary={secondary} busy={action.busy} blocked={blocked}
        note={now.raw.ensemble === "nve" && Number.isFinite(seconds) ? `About ${previewWords(seconds)} of preview at Normal speed.` : null}
        estimate={estimate && <p className="setup-note">{`Needs about ${estimate.memoryMib} MiB of memory and writes ${(estimate.outputBytes / 1e6).toFixed(1)} MB.`}</p>}
        atomsHref={`/materials/projects/${run.projectId}/structure`}
        preview={built?.ok ? { shown: !showRun, onToggle: () => setShowRun((was) => !was) } : null}
        running={run.state === "running" || run.state === "starting" || run.state === "queued"}
        onChange={setEdited} onUndo={() => setEdited(null)} onAct={act} />
    </div>
  );
}
