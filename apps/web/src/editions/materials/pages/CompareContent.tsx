// The content the shared compare page shows for two or more materials runs.
import { useMemo, useState } from "react";
import type { ComparisonResponse, SeriesTable } from "@bstudio/contracts";
import { isTerminal } from "@bstudio/domain-core/attempt";
import { Spinner } from "@bstudio/ui";
import { sendOnce, type Api } from "@bstudio/web-client";
import { ActionError } from "../../../app/ActionError.tsx";
import { gateAction } from "../../../app/editionKit.ts";
import { keeping, perform, runFlow } from "../../../app/flow.ts";
import { useApi, useCapabilities, useConnectivity } from "../../../app/providers.tsx";
import { useAction } from "../../../app/useAction.ts";
import { useFlow } from "../../../app/useFlow.ts";
import { validityOf, worstValidity } from "../../../features/results/model/viewModels.ts";
import { compareModel } from "../model/compare.ts";
import { MaterialsCompareView } from "../ui/MaterialsCompareView.tsx";
import { ViewError } from "../ui/ViewError.tsx";
import { computeFlow } from "./analysisFlow.ts";
import { compareFlow } from "./compareFlow.ts";
import { saveFigure } from "./figures.ts";
import { useUrlSearch } from "./urlSearch.ts";

const ROUTE = "/materials/compare";
const POLL_MS = 1000;

/** The tables exist once the analyses have ended. */
async function ended(api: Api, attemptId: string) {
  for (;;) {
    const r = await api.getAttempt(attemptId);
    if (!r.ok || isTerminal(r.value.state)) return r;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

export function CompareContent({ comparison, names }: { readonly comparison: ComparisonResponse; readonly names: readonly string[] }) {
  const api = useApi();
  const action = useAction();
  const capabilities = useCapabilities();
  const connectivity = useConnectivity();
  const [search, setSearch] = useUrlSearch();
  const [intents] = useState(() => new Map<string, string>());
  const rdf = typeof search.rdf === "string" ? search.rdf : "";
  const pairs = useMemo(() => new Map(rdf === "" ? [] : rdf.split(",").map((pair) => pair.split(":") as [string, string])), [rdf]);
  const flow = useMemo(
    () => compareFlow(comparison.series.map((s) => s.attemptId), pairs),
    [comparison.id, rdf],
  );
  const read = useFlow(flow);
  if (read.state === "error") return <ViewError error={read.error} />;
  if (read.state === "loading") return <Spinner label="Loading" />;

  const { runs } = read.value;
  const thermo = new Map(runs.flatMap((r): [string, SeriesTable][] => (r.thermo ? [[r.attempt.id, r.thermo]] : [])));
  const gate = capabilities.data ? gateAction(capabilities.data, "materials", "analyze", connectivity) : { enabled: false as const, reason: "Loading" };
  const { validity } = worstValidity(runs.map((r, i) => ({ name: `Run ${names[i] ?? ""}`, validity: validityOf(r.attempt) })));

  const compute = () => void action.run(
    async () => {
      // Kept by run id, so the RDF of a run unticked now is still there when it is ticked again.
      const ids = new Map(pairs);
      for (const r of runs) {
        const one = await sendOnce(intents, `rdf:${r.attempt.id}`,
          (key) => runFlow(keeping(key, (e) => perform(api, null, e)), computeFlow(r.attempt, r.list, "rdf", key)));
        if (!one.ok) return one;
        ids.set(r.attempt.id, one.value);
      }
      for (const r of runs) {
        const last = await ended(api, ids.get(r.attempt.id)!);
        if (!last.ok) return last;
      }
      return { ok: true as const, value: [...ids].map((pair) => pair.join(":")).join(",") };
    },
    (ids) => setSearch({ rdf: ids }),
  );
  // A URL can name an analysis that is still running (or has failed): it has no table yet.
  const waiting = runs.some((r) => pairs.has(r.attempt.id) && !read.value.rdf.has(r.attempt.id));

  return (
    <>
      <ActionError error={action.error} onReload={action.reload} />
      {waiting && <p role="status">An RDF analysis has no result. Reload the page to read it again.</p>}
      <MaterialsCompareView {...compareModel(comparison, thermo, read.value.rdf, names)}
        validity={validity}
        limitations={runs.flatMap((r) => r.list.manifest?.limitations ?? [])}
        compute={{ disabledReason: gate.enabled ? null : gate.reason, busy: action.busy, onCompute: compute }}
        onExportCsv={(id, figure, csv) => saveFigure(api, id, figure, csv, ROUTE)}
        onExportPng={(id, figure, png) => saveFigure(api, id, figure, png, ROUTE)} />
    </>
  );
}
