import { useId, type ReactNode } from "react";
import "./inspector.css";

export type InspectorProps = {
  /** Accessible name of the panel. */
  readonly label: string;
  /** InspectorSection elements, top to bottom. */
  readonly children: ReactNode;
};

/** The one panel beside the stage: sections separated by dividers, no cards inside. */
export function Inspector(p: InspectorProps) {
  return (
    <div className="ui-inspector" role="group" aria-label={p.label}>
      {p.children}
    </div>
  );
}

export type InspectorSectionProps = {
  readonly title: string;
  /** Buttons beside the title. Not shown on a collapsible section. */
  readonly actions?: ReactNode;
  /** Folded behind its title. */
  readonly collapsible?: boolean;
  readonly open?: boolean;
  onToggle?(open: boolean): void;
  readonly children: ReactNode;
};

export function InspectorSection(p: InspectorSectionProps) {
  const titleId = useId();
  if (p.collapsible) {
    return (
      <details className="ui-inspector-section" open={p.open} onToggle={(e) => p.onToggle?.(e.currentTarget.open)}>
        <summary>{p.title}</summary>
        {p.children}
      </details>
    );
  }
  return (
    <section className="ui-inspector-section" aria-labelledby={titleId}>
      <div className="ui-inspector-head">
        <h2 id={titleId}>{p.title}</h2>
        {p.actions}
      </div>
      {p.children}
    </section>
  );
}
