// DS-DM08: verification results of the loaded references file, the tutorial and the example inputs.
import type { ReferencePanelProps } from "@bstudio/contracts";
import { Heading, Link, ReferencePanel, ReferenceTemplate } from "@bstudio/ui";
import { limits, tutorial } from "../content.ts";

export type MaterialsReferenceViewProps = {
  readonly entries: ReferencePanelProps["entries"];
  readonly downloads: readonly { readonly name: string; readonly href: string }[];
  readonly notice?: React.ReactNode;
  onStartTutorial(): void;
};

export function MaterialsReferenceView(p: MaterialsReferenceViewProps) {
  return (
    <ReferenceTemplate heading="Materials reference">
      {p.notice}
      {p.entries.length === 0 ? <p>No verification results are loaded.</p> : null}
      <ReferencePanel entries={p.entries} replay={null} onStartTutorial={p.onStartTutorial} />
      <section aria-label="Tutorial">
        <Heading level={2}>Tutorial</Heading>
        <ol>
          {tutorial.map((step) => (
            <li key={step.title}>
              <Heading level={3}>{step.title}</Heading>
              <p>{step.body}</p>
              {step.to === undefined ? null : <Link href={step.to}>Open</Link>}
            </li>
          ))}
        </ol>
      </section>
      <section aria-label="Model limits">
        <Heading level={2}>Model limits</Heading>
        <ul>{limits.map((l) => <li key={l}>{l}</li>)}</ul>
      </section>
      <section aria-label="Example inputs">
        <Heading level={2}>Example inputs</Heading>
        <ul>{p.downloads.map((d) => <li key={d.name}><a href={d.href} download={d.name}>{d.name}</a></li>)}</ul>
      </section>
    </ReferenceTemplate>
  );
}
