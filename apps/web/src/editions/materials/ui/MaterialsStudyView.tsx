import type { ReactNode } from "react";
import type { ScientificStudyPanelProps } from "@bstudio/contracts";
import { ScientificStudyPanel } from "@bstudio/ui";
import { limits } from "../content.ts";

export type MaterialsStudyViewProps = { readonly panel: ScientificStudyPanelProps; readonly notice: ReactNode; readonly children: ReactNode };

export function MaterialsStudyView({ panel, notice, children }: MaterialsStudyViewProps) {
  return (
    <div className="ui-stack">
      {notice}
      <ScientificStudyPanel {...panel}>{children}</ScientificStudyPanel>
      <ul className="ui-num-list" aria-label="Model limits">
        {limits.map((l) => <li key={l}>{l}</li>)}
      </ul>
    </div>
  );
}
