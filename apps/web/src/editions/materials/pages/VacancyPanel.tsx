// The vacancy part of the designer, for relaxations (decision E6).
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import type { RecipeInput } from "@bstudio/contracts";
import { validateRecipe } from "@bstudio/domain-core/recipe";
import { planStudy } from "@bstudio/domain-core/study";
import { keys, sendOnce, type Api } from "@bstudio/web-client";
import { ActionError } from "../../../app/ActionError.tsx";
import { keeping, perform, runFlow } from "../../../app/flow.ts";
import { useApi, useCapabilities } from "../../../app/providers.tsx";
import { unwrap } from "../../../app/query.ts";
import { useAction } from "../../../app/useAction.ts";
import type { DesignerPanelProps } from "../feature.ts";
import { toNumber } from "../model/latticeForm.ts";
import { studyFlow } from "../model/sweep.ts";
import { VacancyForm } from "../ui/VacancyForm.tsx";

export function vacancyActions(api: Api, navigate: (to: string) => void) {
  return {
    async start(projectId: string, input: RecipeInput, atomId: number, intentKey: string) {
      const flow = studyFlow(projectId, input, { kind: "vacancy", atomId }, intentKey);
      const r = await runFlow(keeping(intentKey, (e) => perform(api, null, e)), flow);
      if (r.ok) navigate(r.value.to);
      return r;
    },
  };
}

export function VacancyPanel(p: DesignerPanelProps) {
  const navigate = useNavigate();
  return <VacancyPanelView {...p} navigate={(to) => void navigate({ to })} />;
}

export function VacancyPanelView(p: DesignerPanelProps & { navigate(to: string): void }) {
  if (!p.parameters.ok || p.structureId === null) return null;
  if ((p.parameters.value.sampler as { kind: string }).kind !== "relax") return null;
  const input: RecipeInput = { structureId: p.structureId, action: "relax", seed: p.seed, parameters: p.parameters.value, inputs: [] };
  return <Vacancy projectId={p.projectId} structureId={p.structureId} input={input} navigate={p.navigate} />;
}

type Props = { readonly projectId: string; readonly structureId: string; readonly input: RecipeInput; navigate(to: string): void };

function Vacancy({ projectId, structureId, input, navigate }: Props) {
  const api = useApi();
  const action = useAction();
  const capabilities = useCapabilities();
  const structure = useQuery({
    queryKey: keys.item("materials", "structure", structureId, 0),
    queryFn: ({ signal }) => unwrap(api.getStructure(structureId, { signal })),
  });
  const [atomId, setAtomId] = useState("1");
  const [intents] = useState(() => new Map<string, string>());

  const id = toNumber(atomId);
  const worker = capabilities.data?.editions.find((e) => e.edition === "materials");
  const solid = structure.data?.structure;
  const base = worker && solid ? validateRecipe(solid, input, worker, []) : null;
  // The rules the API runs on a vacancy study: the atom exists and both points pass.
  const planned = base?.ok && solid && Number.isSafeInteger(id)
    ? planStudy(base.value, solid, { projectId, recipeId: "", kind: "vacancy", atomId: id }) : null;
  const error = !Number.isSafeInteger(id) ? "give the id of one atom" : planned && !planned.ok ? planned.error.message : null;
  const blocked = base === null ? "Loading" : !base.ok ? base.error.message : error;

  const start = () => {
    void action.run(() => sendOnce(intents, JSON.stringify([input, id]),
      (key) => vacancyActions(api, navigate).start(projectId, input, id, key)));
  };

  return (
    <>
      <ActionError error={action.error} onReload={action.reload} />
      <VacancyForm atomId={atomId} error={error} blocked={blocked} busy={action.busy} onAtomId={setAtomId} onSubmit={start} />
    </>
  );
}
