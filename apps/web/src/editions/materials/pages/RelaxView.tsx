// The relaxation view of a relax run.
import { useMemo } from "react";
import type { AttemptState, ValidityState } from "@bstudio/contracts";
import { isTerminal } from "@bstudio/domain-core/attempt";
import { Spinner } from "@bstudio/ui";
import type { Api } from "@bstudio/web-client";
import { RouteEmpty } from "../../../app/errors.tsx";
import { useApi } from "../../../app/providers.tsx";
import { useFlow } from "../../../app/useFlow.ts";
import { RelaxResult, type Exports, type RelaxViewModel } from "../ui/VacancyCompare.tsx";
import { saveFigure } from "./figures.ts";
import { cellOf, geometryTable, relaxFlow, type RelaxData } from "./relax.ts";
import { RelaxViewport } from "./RelaxViewport.tsx";
import { ViewError } from "../ui/ViewError.tsx";

export function exportsOf(api: Api, route: string): Exports {
  return {
    onCsv: (attemptId, figure, csv) => saveFigure(api, attemptId, figure, csv, route),
    onPng: (attemptId, figure, png) => saveFigure(api, attemptId, figure, png, route),
  };
}

export function relaxModel(title: string, attemptId: string, validity: ValidityState, data: RelaxData, out: Exports): RelaxViewModel {
  return {
    title, attemptId, validity,
    limitations: data.list.manifest?.limitations ?? [],
    trace: data.trace,
    geometry: data.frame ? geometryTable(data.frame) : null,
    viewport: data.frame ? (
      <RelaxViewport label={`${title} final geometry`} frame={data.frame} cell={cellOf(data.list.config)} validity={validity}
        onPng={(png) => out.onPng(attemptId, "geometry", png)} />
    ) : null,
  };
}

export type RelaxViewProps = { readonly attemptId: string; readonly state: AttemptState; readonly validity: ValidityState };

export function RelaxView({ attemptId, state, validity }: RelaxViewProps) {
  if (!isTerminal(state)) return <RouteEmpty title="Not available yet" body="The relaxation is shown when the run has finished." />;
  return <Finished attemptId={attemptId} validity={validity} />;
}

function Finished({ attemptId, validity }: { readonly attemptId: string; readonly validity: ValidityState }) {
  const api = useApi();
  const flow = useMemo(() => relaxFlow(attemptId), [attemptId]);
  const data = useFlow(flow);
  if (data.state === "error") return <ViewError error={data.error} />;
  if (data.state === "loading") return <Spinner label="Loading" />;
  const out = exportsOf(api, "/materials/runs/:aid");
  return <RelaxResult run={relaxModel("Relaxation", attemptId, validity, data.value, out)} {...out} />;
}
