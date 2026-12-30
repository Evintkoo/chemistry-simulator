import type { ReactNode } from "react";
import type { ScientificStudyPanelProps } from "@bstudio/contracts";
import { ScientificStudyPanel } from "@bstudio/ui";
import { limits } from "../content.ts";

export type MaterialsStudyViewProps = { readonly panel: ScientificStudyPanelProps; readonly notice: ReactNode; readonly children: ReactNode };

export function MaterialsStudyView({ panel, notice, children }: MaterialsStudyViewProps) {
  return (
    <div className="ui-stack">
      {notice}
      {children}
      {/* Open when there is something to do: a point that is left out can be retried here. */}
      <details open={panel.excluded > 0}>
        <summary>Runs of this study</summary>
        <ScientificStudyPanel {...panel}>{null}</ScientificStudyPanel>
      </details>
      <details>
        <summary>About this model</summary>
        <ul className="ui-num-list" aria-label="Model limits">
          {limits.map((l) => <li key={l}>{l}</li>)}
        </ul>
      </details>
    </div>
  );
}
