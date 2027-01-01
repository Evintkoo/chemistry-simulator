// The sweep part of the designer, for the ensembles that sample a temperature.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { RecipeInput } from "@bstudio/contracts";
import { validateRecipe } from "@bstudio/domain-core/recipe";
import { keys, sendOnce, type Api } from "@bstudio/web-client";
import { ActionError } from "../../../app/ActionError.tsx";
import { keeping, perform, runFlow } from "../../../app/flow.ts";
import { useApi, useCapabilities } from "../../../app/providers.tsx";
import { unwrap } from "../../../app/query.ts";
import { useAction } from "../../../app/useAction.ts";
import type { DesignerPanelProps } from "../feature.ts";
import { parseSweep, studyFlow, sweepBlocked, sweepPreview, type StudySpec, type SweepRaw } from "../model/sweep.ts";
import { SweepForm } from "../ui/SweepForm.tsx";

export function sweepActions(api: Api, navigate: (to: string) => void) {
  return {
    async submit(projectId: string, input: RecipeInput, spec: StudySpec, intentKey: string) {
      const r = await runFlow(keeping(intentKey, (e) => perform(api, null, e)), studyFlow(projectId, input, spec, intentKey));
      if (r.ok) navigate(r.value.to);
      return r;
    },
  };
}

export function SweepPanel(p: DesignerPanelProps) {
  const navigate = useNavigate();
  return <SweepPanelView {...p} navigate={(to) => void navigate({ to })} />;
}

const ACTIONS: Readonly<Record<string, "md" | "mc">> = { nve: "md", mc_nvt: "mc" };

export function SweepPanelView(p: DesignerPanelProps & { navigate(to: string): void }) {
  const kind = p.parameters.ok ? (p.parameters.value.sampler as { kind: string }).kind : "";
  const action = ACTIONS[kind];
  if (!p.parameters.ok || !action || p.structureId === null) return null;
  const input: RecipeInput = { structureId: p.structureId, action, seed: p.seed, parameters: p.parameters.value, inputs: [] };
  return <Sweep projectId={p.projectId} structureId={p.structureId} input={input} navigate={p.navigate} />;
}

type Props = { readonly projectId: string; readonly structureId: string; readonly input: RecipeInput; navigate(to: string): void };

function Sweep({ projectId, structureId, input, navigate }: Props) {
  const api = useApi();
  const run = useAction();
  const capabilities = useCapabilities();
  const structure = useQuery({
    queryKey: keys.item("materials", "structure", structureId, 0),
    queryFn: ({ signal }) => unwrap(api.getStructure(structureId, { signal })),
  });
  const [raw, setRaw] = useState<SweepRaw>({ temperatures: "1.2", densities: "0.8", seeds: "1, 2" });
  const [intents] = useState(() => new Map<string, string>());

  const parsed = parseSweep(raw);
  const errors = parsed.ok ? {} : Object.fromEntries(parsed.error.map((i) => [i.path.slice(1), i.message]));
  const worker = capabilities.data?.editions.find((e) => e.edition === "materials");
  const solid = structure.data?.structure;
  const base = worker && solid ? validateRecipe(solid, input, worker, []) : null;
  const count = parsed.ok ? parsed.value.temperatures.length * parsed.value.densities.length * parsed.value.seeds.length : 0;
  const limit = capabilities.data ? sweepBlocked(count, capabilities.data.queue, capabilities.data.limits.maxStudyPoints) : null;
  const rows = parsed.ok && base?.ok && solid && count <= capabilities.data!.limits.maxStudyPoints
    ? sweepPreview(base.value, solid, parsed.value, projectId) : [];

  const blocked = !parsed.ok ? "Fix the sweep values"
    : base === null ? "Loading"
    : !base.ok ? base.error.message
    : limit ?? (rows.some((r) => r.issue !== null) ? "Some points are refused" : null);

  const submit = () => {
    // The form is blocked while the values do not parse.
    const spec: StudySpec = { kind: "sweep", ...(parsed as Extract<typeof parsed, { ok: true }>).value };
    const intent = JSON.stringify([input, spec]);
    void run.run(() => sendOnce(intents, intent, (key) => sweepActions(api, navigate).submit(projectId, input, spec, key)));
  };

  return (
    <>
      <ActionError error={run.error} onReload={run.reload} />
      <SweepForm value={raw} errors={errors} rows={rows} blocked={blocked} busy={run.busy} onChange={setRaw} onSubmit={submit} />
    </>
  );
}
