import { useState } from "react";
import type { Issue } from "@bstudio/contracts";
import { Button, ErrorText, Input, Label, Panel, Select, Text } from "@bstudio/ui";
import type { ApiError } from "@bstudio/web-client";
import { ActionError } from "../../../app/ActionError.tsx";
import type { Gate } from "../../../app/editionKit.ts";
import { RouteError } from "../../../app/errors.tsx";
import type { LengthUnit } from "../model/elements.ts";
import { parseDistances } from "../model/scan.ts";

export type ScanStartViewProps = {
  readonly error: ApiError | null;
  readonly actionError: ApiError | null;
  readonly gate: Gate;
  readonly busy: boolean;
  onSubmit(distancesBohr: number[]): void;
  onReload(): void;
};

export function ScanStartView(p: ScanStartViewProps) {
  const [raw, setRaw] = useState("0.5, 0.6, 0.74, 0.9, 1.5");
  const [unit, setUnit] = useState<LengthUnit>("angstrom");
  const [issues, setIssues] = useState<readonly Issue[]>([]);
  const submit = () => {
    const distances = parseDistances(raw, unit);
    setIssues(distances.ok ? [] : distances.error);
    if (distances.ok) p.onSubmit(distances.value);
  };
  return (
    <Panel title="Bond scan">
      <div className="ui-stack">
      {p.error && <RouteError error={p.error} onRetry={p.onReload} />}
      <Text>Pull the two hydrogen atoms apart and together: the same calculation runs once at each distance and draws the energy curve.</Text>
      <Label htmlFor="quantum-distances">Distances</Label>
      <Input id="quantum-distances" value={raw} onChange={setRaw} invalid={issues.length > 0} />
      <Label htmlFor="quantum-distance-unit">Distance unit</Label>
      <Select id="quantum-distance-unit" value={unit} onChange={(v) => setUnit(v as LengthUnit)}
        options={[{ value: "angstrom", label: "angstrom" }, { value: "bohr", label: "bohr" }]} />
      {issues.map((i) => <ErrorText key={i.path} id="quantum-distances-error">{i.message}</ErrorText>)}
      <ActionError error={p.actionError} onReload={p.onReload} />
      <Button variant="primary" busy={p.busy} disabled={!p.gate.enabled} disabledReason={p.gate.enabled ? undefined : p.gate.reason}
        onPress={submit}>
        Start bond scan
      </Button>
      </div>
    </Panel>
  );
}
