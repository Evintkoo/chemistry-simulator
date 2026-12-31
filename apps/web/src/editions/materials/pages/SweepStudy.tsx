// The study view of a sweep: the point list and the matrix of platform statistics.
import { useMemo, useState } from "react";
import type { StudyResponse } from "@bstudio/contracts";
import { Spinner } from "@bstudio/ui";
import { ActionError } from "../../../app/ActionError.tsx";
import { useApi } from "../../../app/providers.tsx";
import { useAction } from "../../../app/useAction.ts";
import { useFlow } from "../../../app/useFlow.ts";
import { counted, summariesFlow, sweepCells } from "../model/sweep.ts";
import { MaterialsStudyView } from "../ui/MaterialsStudyView.tsx";
import { ViewError } from "../ui/ViewError.tsx";
import { SweepMatrix } from "../ui/SweepMatrix.tsx";
import { StudyProgress } from "../../../features/live/ui/StudyProgress.tsx";
import { useStudyPanel } from "./studyPanel.ts";

const QUANTITIES = ["potential_mean", "temperature_mean", "pressure_mean"];
export const STATISTIC_NOTE = "Platform statistic over independent seeds; not an engine artifact. Each cell counts its accepted runs.";

export function SweepStudy({ study }: { readonly study: StudyResponse }) {
  const api = useApi();
  const action = useAction();
  const [quantity, setQuantity] = useState(QUANTITIES[0]!);
  // A new set of accepted attempts is a new read; a poll that changes nothing is not.
  const accepted = study.points.filter(counted).map((p) => p.attempt.id).join(",");
  const flow = useMemo(() => summariesFlow(accepted === "" ? [] : accepted.split(",")), [accepted]);
  const summaries = useFlow(flow);
  const cells = summaries.state === "ready" ? sweepCells(study, summaries.value, quantity) : null;
  // Molecular dynamics only starts at its temperature; Monte Carlo holds it.
  const settled = summaries.state === "ready" && study.points[0]?.attempt.action === "md"
    ? sweepCells(study, summaries.value, "temperature_mean") : null;
  const excluded = cells ? cells.reduce((n, c) => n + c.excluded.length, 0) : study.points.filter((p) => !counted(p)).length;
  const panel = useStudyPanel(api, action, study, { title: "Sweep", statisticNote: STATISTIC_NOTE, excluded });
  return (
    <MaterialsStudyView panel={panel} notice={<><ActionError error={action.error} onReload={action.reload} /><StudyProgress points={study.points} /></>}>
      {summaries.state === "error" ? <ViewError error={summaries.error} /> : null}
      {summaries.state === "loading" ? <Spinner label="Loading" /> : null}
      {cells ? (
        <SweepMatrix settled={settled} quantity={quantity} quantities={QUANTITIES} cells={cells} onQuantity={setQuantity}
          links={study.points.map((p) => ({
            index: p.index, temperature: p.label.temperature!, density: p.label.density!,
            label: `Open the run with seed ${p.label.seed}`, href: `/materials/runs/${p.attempt.id}`,
          }))} />
      ) : null}
    </MaterialsStudyView>
  );
}
