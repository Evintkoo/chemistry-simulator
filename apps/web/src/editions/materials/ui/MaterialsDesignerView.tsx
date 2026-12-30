import type { ReactNode } from "react";
import type { DomainInspectorProps } from "@bstudio/contracts";
import { Button, DomainInspector, ExperimentTemplate } from "@bstudio/ui";

export type MaterialsDesignerViewProps = {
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
        <div className="ui-card ui-notice ui-row" role="status">
          <span>There are settings saved for an older structure.</span>
          <Button variant="secondary" onPress={p.onApplyDraft}>Apply the older settings</Button>
        </div>
      ) : null}
      {p.form}
      {p.panels}
      <DomainInspector {...p.inspector} />
    </ExperimentTemplate>
  );
}
