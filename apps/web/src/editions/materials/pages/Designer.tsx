// Route /materials/projects/:pid/experiments/new: the recipe form, its preflight and the study panels.
import { Suspense, useContext, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import type { Issue, MaterialsStructure, RecipeInput } from "@bstudio/contracts";
import { estimateResources, validateRecipe } from "@bstudio/domain-core/recipe";
import { Spinner } from "@bstudio/ui";
import { sendOnce, type Api } from "@bstudio/web-client";
import { ActionError } from "../../../app/ActionError.tsx";
import { gateAction, gateIssues } from "../../../app/editionKit.ts";
import { PageError } from "../../../app/errors.tsx";
import { keeping, perform, runFlow } from "../../../app/flow.ts";
import { useApi, useCapabilities, useConnectivity } from "../../../app/providers.tsx";
import { useAction } from "../../../app/useAction.ts";
import { useFlow } from "../../../app/useFlow.ts";
import { useServerDraft } from "../../../features/drafts/application/useServerDraft.ts";
import { loadDraft } from "../../../features/drafts/model/draftSync.ts";
import { structureData } from "../../../features/projects/model/examples.ts";
import { DraftStatus } from "../../../features/drafts/ui/DraftStatus.tsx";
import { limits } from "../content.ts";
import { DesignerPanels } from "../feature.ts";
import { submitFlow, toRecipeInput, type LjRaw } from "../model/ljForm.ts";
import { starterNve, templates } from "../model/templates.ts";
import { LJRecipeForm } from "../ui/LJRecipeForm.tsx";
import { MaterialsDesignerView } from "../ui/MaterialsDesignerView.tsx";
import { structureFlow, type LoadedStructure } from "./projectFlow.ts";

const ROUTE = "/materials/projects/:pid/experiments/new";

export function designerActions(api: Api, navigate: (to: string) => void) {
  return {
    validate: (projectId: string, input: RecipeInput) => api.validateRecipe(projectId, input),
    async submit(projectId: string, input: RecipeInput, intentKey: string) {
      const r = await runFlow(keeping(intentKey, (e) => perform(api, null, e)), submitFlow(projectId, input, intentKey));
      if (r.ok) navigate(r.value.to);
      return r;
    },
  };
}

export function Designer({ projectId }: { readonly projectId: string }) {
  const navigate = useNavigate();
  return <DesignerPage projectId={projectId} navigate={(to) => void navigate({ to })} />;
}

export function DesignerPage({ projectId, navigate }: { readonly projectId: string; navigate(to: string): void }) {
  const flow = useMemo(() => structureFlow(projectId), [projectId]);
  const loaded = useFlow(flow);
  if (loaded.state === "error") return <PageError heading="New experiment" error={loaded.error} />;
  if (loaded.state === "loading") return <Spinner label="Loading" />;
  return <Editor projectId={projectId} loaded={loaded.value} navigate={navigate} />;
}

type Props = { readonly projectId: string; readonly loaded: LoadedStructure; navigate(to: string): void };

function Editor({ projectId, loaded, navigate }: Props) {
  const api = useApi();
  const action = useAction();
  const sync = useServerDraft(api, projectId);
  const capabilities = useCapabilities();
  const connectivity = useConnectivity();
  const panels = useContext(DesignerPanels);
  const structureId = loaded.base?.id ?? null;
  const structure = (loaded.base?.structure ?? null) as MaterialsStructure | null;
  const [saved] = useState(() => loadDraft(loaded.draft, { structure: null, recipe: structureId }));
  const [raw, setRaw] = useState<LjRaw>(() => (saved.apply.recipe as LjRaw | undefined) ?? starterNve);
  const [stale, setStale] = useState(() => (saved.offer.recipe as LjRaw | undefined) ?? null);
  const [server, setServer] = useState<{ issues: readonly Issue[]; validated: string | null }>({ issues: [], validated: null });
  const [intents] = useState(() => new Map<string, string>());
  const sending = useRef(false);

  const picture = useMemo(() => (structure ? structureData(structure) : null), [structure]);
  const change = (next: LjRaw) => {
    setRaw(next);
    setStale(null);
    setServer({ issues: [], validated: null });
    sync.edit("recipe", { baseRevisionId: structureId, value: next });
  };

  const takeServer = () => {
    const theirs = sync.state.server?.recipe as { value: LjRaw } | null | undefined;
    sync.useServer();
    setRaw(theirs?.value ?? starterNve);
    setStale(null);
    setServer({ issues: [], validated: null });
  };

  const parsed = toRecipeInput(raw, structureId ?? "");
  const input = parsed.ok ? parsed.value : null;
  const worker = capabilities.data?.editions.find((e) => e.edition === "materials");
  // The rules the API runs, on the same structure and the same request.
  const checked = useMemo(
    () => (input && structure && worker ? validateRecipe(structure, input, worker, []) : null),
    [structure, worker, JSON.stringify(input)],
  );
  const local = !parsed.ok ? parsed.error : checked ? gateIssues(checked) : [];
  const issues = local.length > 0 ? local : server.issues;

  const gate = capabilities.data ? gateAction(capabilities.data, "materials", input?.action ?? "md", connectivity) : null;
  const blockedReason = structure === null ? "Create a structure first"
    : gate === null ? "Loading the worker capabilities"
    : gate.enabled ? null : gate.reason;

  const estimate = checked?.ok ? estimateResources(checked.value) : null;
  const budget = input ? (input.parameters.execution as { memory_budget_mib: number }).memory_budget_mib : undefined;

  const actions = designerActions(api, navigate);

  const validate = () => {
    if (!input) return;
    void action.run(() => actions.validate(projectId, input), (r) => {
      setServer({ issues: r.issues, validated: r.ok ? "The server accepts these settings" : "The server refuses these settings" });
    });
  };

  const submit = () => {
    if (!input || sending.current) return;
    sending.current = true;
    void action.run(async () => {
      const r = await sendOnce(intents, JSON.stringify(input), (key) => actions.submit(projectId, input, key));
      sending.current = false;
      if (!r.ok) {
        setServer({ issues: r.error.issues, validated: null });
        api.log.debug("client_input_rejected", { code: r.error.code, route: ROUTE });
      }
      return r;
    });
  };

  return (
    <MaterialsDesignerView
      structure={picture}
      form={(
        <LJRecipeForm
          value={raw}
          issues={issues}
          estimate={{
            loading: capabilities.isPending,
            estimate: estimate ? [
              { label: "Memory", value: estimate.memoryMib, unit: "MiB", ...(budget === undefined ? {} : { limit: budget }) },
              { label: "Output", value: estimate.outputBytes, unit: "bytes" },
              { label: "Wall limit", value: estimate.wallLimitS, unit: "s" },
            ] : null,
            warnings: [],
          }}
          submitting={action.busy}
          blockedReason={blockedReason}
          validated={server.validated}
          onChange={change}
          onTemplate={(ensemble) => change(templates[ensemble])}
          onValidate={validate}
          onSubmit={submit}
        />
      )}
      panels={panels.map((Panel, i) => (
        <Suspense key={i} fallback={<Spinner label="Loading" />}>
          <Panel projectId={projectId} structureId={structureId} seed={input?.seed ?? 0}
            parameters={parsed.ok ? { ok: true, value: parsed.value.parameters } : parsed} />
        </Suspense>
      ))}
      inspector={{
        title: "Structure and model",
        limits,
        sections: structure ? [{
          id: "structure", title: "Structure", rows: [
            { label: "Atoms", value: String(structure.atoms.ids.length) },
            { label: "Cell", value: structure.cell.map(String).join(" x "), unit: "σ" },
          ],
        }] : [],
      }}
      notice={(
        <>
          <DraftStatus sync={sync} onUseServer={takeServer} />
          <ActionError error={action.error} onReload={action.reload} />
        </>
      )}
      staleDraft={stale !== null}
      onApplyDraft={() => { if (stale) change(stale); }}
    />
  );
}
