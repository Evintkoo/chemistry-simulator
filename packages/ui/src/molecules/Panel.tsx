import type { ReactNode } from "react";
import { Heading } from "../atoms/Heading.tsx";
import "./molecules.css";

export type PanelProps = { readonly title: string; readonly actions?: ReactNode; readonly children: ReactNode };

/** A titled box: a chart, a group of values, a group of settings. */
export function Panel(p: PanelProps) {
  return (
    <section className="ui-box" aria-label={p.title}>
      <div className="ui-box-head">
        <Heading level={2}>{p.title}</Heading>
        {p.actions}
      </div>
      {p.children}
    </section>
  );
}
