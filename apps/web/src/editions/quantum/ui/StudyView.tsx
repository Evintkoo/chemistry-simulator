import { useState } from "react";
import type { AttemptState } from "@bstudio/contracts";
import { Heading, ScientificStudyPanel, Spinner } from "@bstudio/ui";
import type { ApiError } from "@bstudio/web-client";
import { ActionError } from "../../../app/ActionError.tsx";
import { RouteError } from "../../../app/errors.tsx";
import type { ViewState } from "../model/result.ts";
import { scanSeries, type RelativeTo } from "../model/scan.ts";
import { scanRows, type StudyData } from "../model/scanPage.ts";
import { studyTitle } from "../../../features/live/model/study.ts";
import { StudyProgress } from "../../../features/live/ui/StudyProgress.tsx";
import { BondScan } from "./BondScan.tsx";

export type StudyViewProps = {
  readonly data: ViewState<StudyData>;
  readonly actionError: ApiError | null;
  onRetry(attemptId: string): void;
  onDownload(data: Blob, ext: "csv" | "png"): void;
  onReload(): void;
};

function Study(p: StudyViewProps & StudyData) {
  const [filter, setFilter] = useState<AttemptState | "all">("all");
  const [relativeTo, setRelativeTo] = useState<RelativeTo>("none");
  const rows = scanRows(p);
  const { excluded } = scanSeries(p.study, p.summaries, "none");
  return (
    <>
      <StudyProgress points={p.study.points} />
      <BondScan study={p.study} summaries={p.summaries} relativeTo={relativeTo} onRelativeTo={setRelativeTo} onDownload={p.onDownload} />
      {/* Open when there is something to do: a point that is left out can be retried here. */}
      <details open={excluded > 0}>
        <summary>Runs of this study</summary>
        <ScientificStudyPanel title="H2 bond scan" excluded={excluded} filter={filter}
          onFilter={setFilter} canRetry onRetry={(index) => p.onRetry(rows.find((r) => r.index === index)!.attemptId)}
          points={rows.map((r) => ({
            index: r.index, label: `Point ${r.index + 1}: ${r.distanceBohr} bohr`, state: r.state, validity: r.validity, href: r.href,
          }))}>{null}</ScientificStudyPanel>
      </details>
    </>
  );
}

export function StudyView(p: StudyViewProps) {
  return (
    <div className="ui-stack">
      <Heading level={1}>{p.data.state === "ready" ? studyTitle(p.data.value.study) : "Bond scan study"}</Heading>
      <ActionError error={p.actionError} onReload={p.onReload} />
      {p.data.state === "loading" && <Spinner label="Loading" />}
      {p.data.state === "error" && <RouteError error={p.data.error} onRetry={p.onReload} />}
      {p.data.state === "ready" && <Study {...p} {...p.data.value} />}
    </div>
  );
}
