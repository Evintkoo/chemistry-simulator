// The one stage of a run page: the picture, its readouts, the transport under it and the panel beside it.
import type { MutableRefObject, ReactNode } from "react";
import { StageLayout } from "@bstudio/ui";
import { SimulationStage, type SimulationStageProps } from "@bstudio/ui-science";
import "./live.css";

export type StageParts = {
  readonly data: SimulationStageProps["data"];
  /** What the stage says while there is no picture. */
  readonly empty: string;
  readonly readouts?: ReactNode;
  readonly badge?: ReactNode;
  readonly transport?: ReactNode;
  /** Right under the stage: the verdict and the numbers, or what stands for them while the run goes on. */
  readonly results?: ReactNode;
  /** Under those, as wide as the stage: the charts, what you are seeing and the units. */
  readonly panel?: ReactNode;
  /** The settings of the run, above the panels whatever the run is doing. */
  readonly setup?: ReactNode;
  readonly captureRef?: MutableRefObject<(() => Promise<Blob>) | null>;
  /** The run was watched and has just ended. */
  readonly arrived?: boolean;
};

export function RunStage({ label, parts }: { readonly label: string; readonly parts: StageParts }) {
  return (
    <StageLayout
      label={label}
      stage={<SimulationStage label={label} data={parts.data} empty={parts.empty} height="100%"
        {...(parts.captureRef ? { captureRef: parts.captureRef } : {})} />}
      overlay={{
        ...(parts.readouts ? { topLeft: parts.readouts } : {}),
        ...(parts.badge ? { topRight: parts.badge } : {}),
      }}
      transport={parts.transport}
      panel={parts.setup}
      panelLabel="Setup of this run"
      summary={parts.results && (
        <div className="live-summary" {...(parts.arrived ? { "data-arrived": "" } : {})}>{parts.results}</div>
      )}
      summaryLabel="Result and numbers"
      below={parts.panel}
      belowLabel="Charts and notes"
    />
  );
}
