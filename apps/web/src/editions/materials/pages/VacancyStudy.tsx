// The study view of a vacancy study: both relaxations, what moved, and the formation energy.
import { StudyProgress } from "../../../features/live/ui/StudyProgress.tsx";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { RunConfig, StudyResponse } from "@bstudio/contracts";
import { isTerminal } from "@bstudio/domain-core/attempt";
import { Spinner } from "@bstudio/ui";
import { keys, sendOnce, type Api, type ApiError } from "@bstudio/web-client";
import { ActionError } from "../../../app/ActionError.tsx";
import { gateAction } from "../../../app/editionKit.ts";
import { keeping, perform, runFlow, type Flow } from "../../../app/flow.ts";
import { useApi, useArtifactClient, useCapabilities, useConnectivity } from "../../../app/providers.tsx";
import { unwrap } from "../../../app/query.ts";
import { useAction } from "../../../app/useAction.ts";
import { submitFlow } from "../model/ljForm.ts";
import { analyzeInput } from "../model/recipes.ts";
import { displacements, FORMATION_KEY, vacancyReady } from "../model/vacancy.ts";
import { MaterialsStudyView } from "../ui/MaterialsStudyView.tsx";
import { ViewError } from "../ui/ViewError.tsx";
import { VacancyCompare, type Formation } from "../ui/VacancyCompare.tsx";
import { analysisFlow, type Analysis } from "./formation.ts";
import { cellOf, relaxFlow, type RelaxData } from "./relax.ts";
import { exportsOf, relaxModel } from "./RelaxView.tsx";
import { useStudyPanel } from "./studyPanel.ts";

const ROUTE = "/materials/studies/:sid";

export function vacancyStudyActions(api: Api) {
  return {
    async compute(projectId: string, config: RunConfig, recipeId: string, inputs: { pristine: string; vacancy: string }, intentKey: string) {
      const project = await api.getProject(projectId);
      if (!project.ok) return project;
      const structureId = project.value.recipes.find((r) => r.id === recipeId)?.structureId ?? "";
      const input = analyzeInput(config, structureId, { kind: "vacancy_formation" }, [
        { name: "pristine", attemptId: inputs.pristine }, { name: "vacancy", attemptId: inputs.vacancy },
      ]);
      return runFlow(keeping(intentKey, (e) => perform(api, null, e)), submitFlow(projectId, input, intentKey));
    },
  };
}

/** What the page shows for the newest analysis of the pair; a number only from a succeeded, accepted run. */
export function formationOf(found: Analysis): Formation {
  if (!found) return { kind: "none" };
  const { state, validity } = found.attempt;
  if (!isTerminal(state)) return { kind: "pending", state };
  const summary = found.list.manifest?.summary as Record<string, { value: number } | undefined> | undefined;
  const energy = summary?.[FORMATION_KEY];
  if (state !== "succeeded" || validity !== "accepted" || !energy) return { kind: "failed", state };
  return { kind: "ready", energy: energy.value, maxDisplacement: summary?.max_displacement?.value ?? null };
}

export function VacancyStudy({ study }: { readonly study: StudyResponse }) {
  const api = useApi();
  const client = useArtifactClient();
  const action = useAction();
  const capabilities = useCapabilities();
  const connectivity = useConnectivity();
  const [intents] = useState(() => new Map<string, string>());

  const read = <T,>(flow: Flow<T>, signal: AbortSignal) => unwrap(runFlow((e) => perform(api, client, e, signal), flow));
  const points = [0, 1].map((flag) => study.points.find((p) => p.label.vacancy === flag));
  const runQuery = (at: number) => {
    const attempt = points[at]?.attempt;
    return {
      queryKey: keys.item("materials", "relax", attempt?.id ?? "", attempt?.state ?? ""),
      queryFn: ({ signal }: { signal: AbortSignal }) => read(relaxFlow(attempt!.id), signal),
      enabled: attempt !== undefined && isTerminal(attempt.state),
    };
  };
  const pristine = useQuery(runQuery(0));
  const vacancy = useQuery(runQuery(1));

  const manifestSha = (data: RelaxData | undefined) => data?.list.artifacts.find((a) => a.name === "manifest.json")?.sha256;
  const shas = [manifestSha(pristine.data), manifestSha(vacancy.data)] as const;
  const analysis = useQuery({
    queryKey: keys.item("materials", "formation", study.id, shas.join(",")),
    queryFn: ({ signal }) => read(analysisFlow(study.projectId, shas[0]!, shas[1]!), signal),
    enabled: shas[0] !== undefined && shas[1] !== undefined,
    refetchInterval: (query) => (query.state.data && !isTerminal(query.state.data.attempt.state) ? 2000 : false),
  });

  const panel = useStudyPanel(api, action, study, {
    title: "Vacancy study", excluded: study.points.filter((p) => p.attempt.validity !== "accepted").length,
  });
  const out = exportsOf(api, ROUTE);
  const formation = formationOf(analysis.data ?? null);
  const ready = vacancyReady(study);
  const gate = capabilities.data ? gateAction(capabilities.data, "materials", "analyze", connectivity) : null;
  const blocked = !ready.ready ? ready.reason
    : gate && !gate.enabled ? gate.reason
    : !pristine.data ? "Loading the relaxations"
    : formation.kind === "pending" ? "The analysis is already running"
    : null;

  const compute = () => {
    // Offered only while nothing blocks it: a ready pair with its relaxations read.
    const point = points[0]!;
    const inputs = ready as Extract<typeof ready, { ready: true }>;
    const config = pristine.data!.list.config as unknown as RunConfig;
    void action.run(() => sendOnce(intents, `formation:${inputs.pristine}:${inputs.vacancy}`, (key) =>
      vacancyStudyActions(api).compute(study.projectId, config, point.attempt.recipeId, inputs, key)));
  };

  const runs = [["Pristine", points[0], pristine.data], ["Vacancy", points[1], vacancy.data]] as const;
  const moved = pristine.data?.frame && vacancy.data?.frame
    ? displacements(pristine.data.frame, vacancy.data.frame, cellOf(pristine.data.list.config)) : [];
  const error = (pristine.error ?? vacancy.error ?? analysis.error) as ApiError | null;
  const loading = pristine.isLoading || vacancy.isLoading;

  return (
    <MaterialsStudyView panel={panel} notice={<><ActionError error={action.error} onReload={action.reload} /><StudyProgress points={study.points} /></>}>
      {error ? <ViewError error={error} /> : null}
      {loading ? <Spinner label="Loading" /> : null}
      <VacancyCompare
        runs={runs.flatMap(([title, point, data]) => (point && data
          ? [relaxModel(title, point.attempt.id, point.attempt.state === "nonconverged" ? "nonconverged" : point.attempt.validity ?? "unavailable", data, out)]
          : []))}
        displacements={moved}
        formation={formation}
        blocked={blocked}
        busy={action.busy}
        onCompute={compute}
        {...out}
      />
    </MaterialsStudyView>
  );
}
