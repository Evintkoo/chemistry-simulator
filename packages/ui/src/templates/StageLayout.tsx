import type { ReactNode } from "react";
import "./templates.css";

export type StageLayoutProps = {
  /** Accessible name of the stage, for example "Simulation of 108 argon atoms". */
  readonly label: string;
  /** Fills the stage: make it 100% wide and high. */
  readonly stage: ReactNode;
  /** Laid over the corners of the stage. Keep them small. */
  readonly overlay?: { readonly topLeft?: ReactNode; readonly topRight?: ReactNode; readonly bottomLeft?: ReactNode; readonly bottomRight?: ReactNode };
  /** Under the stage, usually a TransportBar. */
  readonly transport?: ReactNode;
  /** Beside the stage on wide screens, under it on narrow ones: Panels and StatTiles. */
  readonly panel?: ReactNode;
  readonly panelLabel?: string;
};

const CORNERS = ["topLeft", "topRight", "bottomLeft", "bottomRight"] as const;

/** A dark stage that is the largest thing on the screen, quiet panels beside it. */
export function StageLayout(p: StageLayoutProps) {
  return (
    <div className="ui-stage-layout" data-panel={p.panel ? "" : undefined}>
      <section className="ui-stage ui-dark" aria-label={p.label}>
        <div className="ui-stage-view">
          <div className="ui-stage-fill">{p.stage}</div>
          {CORNERS.map((corner) => p.overlay?.[corner] && (
            <div key={corner} className="ui-overlay" data-corner={corner}>
              {p.overlay[corner]}
            </div>
          ))}
        </div>
        {p.transport}
      </section>
      {p.panel && (
        <div className="ui-stage-panel" role="group" aria-label={p.panelLabel ?? "Details"}>
          {p.panel}
        </div>
      )}
    </div>
  );
}
