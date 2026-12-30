import type { ReactNode } from "react";
import type { DomainInspectorProps } from "@bstudio/contracts";
import { Button, DomainInspector, ExperimentTemplate, StageLayout } from "@bstudio/ui";
import { SimulationStage, type StageData } from "@bstudio/ui-science";

export type MaterialsDesignerViewProps = {
  /** The starting structure, drawn on the stage; null without one. */
  readonly structure: StageData | null;
  readonly form: ReactNode;
  readonly panels: ReactNode;
  readonly inspector: DomainInspectorProps;
  readonly notice: ReactNode;
  /** A draft made for an older structure revision. */
  readonly staleDraft: boolean;
  onApplyDraft(): void;
};

export function MaterialsDesignerView(p: MaterialsDesignerViewProps) {
  return (
    <ExperimentTemplate heading="New experiment">
      {p.notice}
      {p.staleDraft ? (
        <div className="ui-card ui-row" role="status">
          <span>There are settings saved for an older structure.</span>
          <Button variant="secondary" onPress={p.onApplyDraft}>Apply the older settings</Button>
        </div>
      ) : null}
      <StageLayout
        label="Starting structure"
        stage={<SimulationStage label="Starting structure" data={p.structure} empty="Create a structure first." height="100%" />}
        panel={p.form}
        panelLabel="Settings"
      />
      <details>
        <summary>Studies: run many at once, or remove an atom</summary>
        <div className="ui-stack">{p.panels}</div>
      </details>
      <DomainInspector {...p.inspector} />
    </ExperimentTemplate>
  );
}
