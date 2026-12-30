// The content the shared compare page shows for two or more materials runs.
import { useMemo, useState } from "react";
import type { ComparisonResponse, SeriesTable } from "@bstudio/contracts";
import { Spinner } from "@bstudio/ui";
import { sendOnce } from "@bstudio/web-client";
import { ActionError } from "../../../app/ActionError.tsx";
import { gateAction } from "../../../app/editionKit.ts";
import { RouteError } from "../../../app/errors.tsx";
import { perform, runFlow } from "../../../app/flow.ts";
import { useApi, useCapabilities, useConnectivity } from "../../../app/providers.tsx";
import { useAction } from "../../../app/useAction.ts";
import { useFlow } from "../../../app/useFlow.ts";
import { compareModel } from "../model/compare.ts";
import { MaterialsCompareView } from "../ui/MaterialsCompareView.tsx";
import { computeFlow } from "./analysisFlow.ts";
import { compareFlow } from "./compareFlow.ts";
import { saveFigure } from "./figures.ts";
import { useUrlSearch } from "./urlSearch.ts";

const ROUTE = "/materials/compare";

export function CompareContent({ comparison }: { readonly comparison: ComparisonResponse }) {
  const api = useApi();
  const action = useAction();
  const capabilities = useCapabilities();
  const connectivity = useConnectivity();
  const [search, setSearch] = useUrlSearch();
  const [intents] = useState(() => new Map<string, string>());
  const rdf = typeof search.rdf === "string" ? search.rdf : "";
  const flow = useMemo(
    () => compareFlow(comparison.series.map((s) => s.attemptId), rdf === "" ? [] : rdf.split(",")),
    [comparison.id, rdf],
  );
  const read = useFlow(flow);
  if (read.state === "error") return <RouteError error={read.error} />;
  if (read.state === "loading") return <Spinner label="Loading" />;

  const { runs } = read.value;
  const thermo = new Map(runs.flatMap((r): [string, SeriesTable][] => (r.thermo ? [[r.attempt.id, r.thermo]] : [])));
  const gate = capabilities.data ? gateAction(capabilities.data, "materials", "analyze", connectivity) : { enabled: false as const, reason: "Loading" };
  const accepted = runs.every((r) => r.attempt.validity === "accepted");

  const compute = () => void action.run(
    async () => {
      const ids: string[] = [];
      for (const r of runs) {
        const one = await sendOnce(intents, `rdf:${r.attempt.id}`,
          (key) => runFlow((e) => perform(api, null, e), computeFlow(r.attempt, r.list, "rdf", key)));
        if (!one.ok) return one;
        ids.push(one.value);
      }
      return { ok: true as const, value: ids.join(",") };
    },
    (ids) => setSearch({ rdf: ids }),
  );
  // An analysis that is still running has no table yet; reading again picks it up.
  const waiting = rdf !== "" && read.value.rdf.some((t) => t === null);

  return (
    <>
      <ActionError error={action.error} onReload={action.reload} />
      {waiting && <p role="status">RDF analyses are not finished. Reload the page to read them.</p>}
      <MaterialsCompareView {...compareModel(comparison, thermo, read.value.rdf)}
        validity={accepted ? "accepted" : "partial"}
        limitations={runs.flatMap((r) => r.list.manifest?.limitations ?? [])}
        compute={{ disabledReason: gate.enabled ? null : gate.reason, busy: action.busy, onCompute: compute }}
        onExportCsv={(id, figure, csv) => saveFigure(api, id, figure, csv, ROUTE)}
        onExportPng={(id, figure, png) => saveFigure(api, id, figure, png, ROUTE)} />
    </>
  );
}
