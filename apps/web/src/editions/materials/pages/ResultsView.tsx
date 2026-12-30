// Thermodynamics of an md or mc run, and the RDF and MSD analyses of it.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { ArtifactListResponse, AttemptSnapshot } from "@bstudio/contracts";
import { isTerminal } from "@bstudio/domain-core/attempt";
import { Spinner } from "@bstudio/ui";
import { sendOnce, type ApiError } from "@bstudio/web-client";
import { ActionError } from "../../../app/ActionError.tsx";
import { gateAction } from "../../../app/editionKit.ts";
import { RouteEmpty } from "../../../app/errors.tsx";
import { keeping, perform, runFlow, type Flow } from "../../../app/flow.ts";
import { useApi, useCapabilities, useConnectivity } from "../../../app/providers.tsx";
import { useAction } from "../../../app/useAction.ts";
import { useFlow } from "../../../app/useFlow.ts";
import { artifactsQuery, attemptQuery } from "../../../features/results/api/queries.ts";
import { validityOf } from "../../../features/results/model/viewModels.ts";
import { analysisState, diffusionText } from "../model/analysis.ts";
import { thermoTable } from "../model/thermo.ts";
import { AnalysisPanel, type AnalysisPanelProps } from "../ui/AnalysisPanel.tsx";
import { ThermoResultsPanel } from "../ui/ThermoResultsPanel.tsx";
import { ViewError } from "../ui/ViewError.tsx";
import { analysisFlow, computeFlow, type Analysis, type AnalysisKind } from "./analysisFlow.ts";
import { saveFigure } from "./figures.ts";
import { useUrlSearch } from "./urlSearch.ts";

const none: Flow<null> = () => ({ done: null });

function Section({ kind, attemptId, compute }: {
  readonly kind: AnalysisKind;
  readonly attemptId: string | null;
  readonly compute?: AnalysisPanelProps["compute"];
}) {
  const api = useApi();
  const attempt = useQuery({
    ...attemptQuery(api, attemptId ?? ""),
    enabled: attemptId !== null,
    refetchInterval: (query) => (query.state.data && isTerminal(query.state.data.state) ? false : 2000),
  });
  const snapshot = attemptId === null ? null : (attempt.data ?? null);
  const done = snapshot?.state === "succeeded" ? snapshot.id : null;
  const flow = useMemo<Flow<Analysis | null>>(() => (done === null ? none : analysisFlow(done, kind)), [done, kind]);
  const read = useFlow(flow);
  const analysis = read.state === "ready" ? read.value : null;
  const error = (attempt.error as ApiError | null) ?? (read.state === "error" ? read.error : null);
  const state = error
    ? { kind: "failed" as const, code: error.code }
    : analysis && !analysis.table
      ? { kind: "unavailable" as const, reason: "the analysis stored no rows" }
      : analysisState(snapshot, analysis?.table ?? null);
  const limitations = analysis?.list.manifest?.limitations ?? [];
  return (
    <AnalysisPanel kind={kind} state={attemptId !== null && !snapshot && !error ? { kind: "running", attemptId } : state}
      validity={snapshot ? validityOf(snapshot) : "unavailable"} limitations={limitations}
      {...(kind === "msd" && analysis?.list.manifest ? { diffusion: diffusionText(analysis.list.manifest.summary, limitations) } : {})}
      {...(compute ? { compute } : {})}
      onExportCsv={(csv) => saveFigure(api, attemptId!, kind, csv)} onExportPng={(png) => saveFigure(api, attemptId!, kind, png)} />
  );
}

function Results({ run, list }: { readonly run: AttemptSnapshot; readonly list: ArtifactListResponse }) {
  const api = useApi();
  const action = useAction();
  const capabilities = useCapabilities();
  const connectivity = useConnectivity();
  const [search, setSearch] = useUrlSearch();
  const [intents] = useState(() => new Map<string, string>());
  const thermo = list.artifacts.find((a) => a.name === "thermo.bsar");
  const flow = useMemo<Flow<Float64Array | null>>(() => (!thermo ? none : (replies) => {
    const [reply] = replies;
    if (!reply) return { effect: { call: "rows", args: [thermo, 0, thermo.shape![0]] } };
    return reply.ok ? { done: reply.value as Float64Array } : { error: reply.error };
  }), [thermo?.id]);
  const rows = useFlow(flow);
  const manifest = list.manifest;
  if (rows.state === "error") return <ViewError error={rows.error} />;
  if (rows.state === "loading") return <Spinner label="Loading" />;
  if (!manifest || !rows.value) return <RouteEmpty title="Not available" body="This run has no stored thermodynamic rows." />;

  const columns = (manifest.summary as unknown as { thermo_columns: string[] }).thermo_columns;
  const gate = capabilities.data ? gateAction(capabilities.data, "materials", "analyze", connectivity) : { enabled: false as const, reason: "Loading" };
  const reason = !gate.enabled ? gate.reason : validityOf(run) !== "accepted" ? "Only an accepted run can be analysed" : null;
  const compute = (kind: AnalysisKind) => ({
    disabledReason: reason,
    busy: action.busy,
    onCompute: () => void action.run(
      () => sendOnce(intents, `${kind}:${run.id}`, (key) => runFlow(keeping(key, (e) => perform(api, null, e)), computeFlow(run, list, kind, key))),
      (attemptId) => setSearch({ [kind]: attemptId }),
    ),
  });
  const id = (key: AnalysisKind) => (typeof search[key] === "string" ? (search[key] as string) : null);

  return (
    <div className="ui-stack">
      <ThermoResultsPanel table={thermoTable(columns, rows.value)} summary={manifest.summary} validity={validityOf(run)}
        limitations={manifest.limitations} onExportCsv={(figure, csv) => saveFigure(api, run.id, figure, csv)}
        onExportPng={(figure, png) => saveFigure(api, run.id, figure, png)} />
      <ActionError error={action.error} onReload={action.reload} />
      <Section kind="rdf" attemptId={id("rdf")} compute={compute("rdf")} />
      {run.action === "md" && <Section kind="msd" attemptId={id("msd")} compute={compute("msd")} />}
    </div>
  );
}

export function ResultsView({ run }: { readonly run: AttemptSnapshot }) {
  const api = useApi();
  const list = useQuery(artifactsQuery(api, run.id, run.state));
  if (list.error) return <ViewError error={list.error as unknown as ApiError} onRetry={() => void list.refetch()} />;
  if (!list.data) return <Spinner label="Loading" />;
  return <Results run={run} list={list.data} />;
}

/** The view of an analysis run itself: whichever of the two it stored. */
export function AnalysisRunView({ run }: { readonly run: AttemptSnapshot }) {
  const api = useApi();
  const list = useQuery(artifactsQuery(api, run.id, run.state));
  if (list.error) return <ViewError error={list.error as unknown as ApiError} onRetry={() => void list.refetch()} />;
  if (!list.data) return <Spinner label="Loading" />;
  const kind = (["rdf", "msd"] as const).find((name) => list.data.artifacts.some((a) => a.name === `${name}.bsar`));
  return kind ? <Section kind={kind} attemptId={run.id} />
    : <RouteEmpty title="Not available" body="This analysis stored no RDF or MSD." />;
}
