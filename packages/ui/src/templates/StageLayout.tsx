import { useSyncExternalStore, type ReactNode } from "react";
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
  /** Right under the stage, and before the panel where there is one column: the verdict and the numbers. */
  readonly summary?: ReactNode;
  readonly summaryLabel?: string;
  /** Last, as wide as the stage: the charts. */
  readonly below?: ReactNode;
  readonly belowLabel?: string;
};

const CORNERS = ["topLeft", "topRight", "bottomLeft", "bottomRight"] as const;

/** From here on the panel has a column of its own; templates.css uses the same width. */
const BESIDE = "(min-width: 1100px)";

function useBeside(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const media = matchMedia(BESIDE);
      media.addEventListener("change", changed);
      return () => media.removeEventListener("change", changed);
    },
    () => matchMedia(BESIDE).matches,
  );
}

/** A dark stage that is the largest thing on the screen, quiet panels around it. */
export function StageLayout(p: StageLayoutProps) {
  const beside = useBeside();
  const part = (key: string, content: ReactNode, label: string) =>
    content ? (
      <div key={key} className={`ui-stage-${key}`} role="group" aria-label={label}>
        {content}
      </div>
    ) : null;
  const side = part("panel", p.panel, p.panelLabel ?? "Details");
  const summary = part("summary", p.summary, p.summaryLabel ?? "Result");
  return (
    <div className="ui-stage-layout" data-panel={p.panel ? "" : undefined}>
      <section key="stage" className="ui-stage ui-dark" aria-label={p.label}>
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
      {/* The order in the page is the order on screen, so that reading and Tab follow the eye. */}
      {beside ? [side, summary] : [summary, side]}
      {part("below", p.below, p.belowLabel ?? "Charts")}
    </div>
  );
}
