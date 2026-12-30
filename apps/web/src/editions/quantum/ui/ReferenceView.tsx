import type { ReferencePanelProps } from "@bstudio/contracts";
import { Heading, ReferencePanel, Spinner, Text } from "@bstudio/ui";
import type { ApiError } from "@bstudio/web-client";
import { ActionError } from "../../../app/ActionError.tsx";
import { RouteError } from "../../../app/errors.tsx";
import { limits } from "../content.ts";

export type ReferenceViewProps = {
  readonly error: ApiError | null;
  readonly actionError: ApiError | null;
  /** `null` while loading. */
  readonly entries: ReferencePanelProps["entries"] | null;
  readonly replay: ReferencePanelProps["replay"];
  onStartTutorial(): void;
  onReload(): void;
};

export function ReferenceView(p: ReferenceViewProps) {
  return (
    <div className="ui-stack">
      <Heading level={1}>Reference results</Heading>
      {p.error && <RouteError error={p.error} onRetry={p.onReload} />}
      <ActionError error={p.actionError} onReload={p.onReload} />
      {!p.error && p.entries === null && <Spinner label="Loading" />}
      {p.entries?.length === 0 && <Text>No reference results are loaded for this worker.</Text>}
      {p.entries && <ReferencePanel entries={p.entries} replay={p.replay} onStartTutorial={p.onStartTutorial} />}
      <Heading level={2}>Model limits</Heading>
      <ul className="ui-num-list">
        {limits.map((l) => <li key={l}>{l}</li>)}
      </ul>
    </div>
  );
}
