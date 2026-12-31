// DS-DM05: one stored frame in 3D (or projection and table), atom measurement and frame export.
import { useEffect, useMemo, useState, type MutableRefObject } from "react";
import type { SeriesTable, ValidityState, ViewScene } from "@bstudio/contracts";
import { Button, Checkbox, NumericInput, Label, SelectionMeasurement, Select, ValidityBadge } from "@bstudio/ui";
import { ResultsTable, SimulationStage, type StageData } from "@bstudio/ui-science";
import { Scalar } from "./Scalar.tsx";

export type MeasureMode = "euclidean" | "minimum_image";

export type TrajectoryViewportProps = {
  readonly scene: ViewScene;
  /** x is the atom id, y the three coordinates of the shown frame. */
  readonly positions: SeriesTable;
  readonly validity: ValidityState;
  readonly selectedIds: readonly number[];
  readonly unwrapped: boolean;
  readonly mode: MeasureMode;
  /** Null until two atoms are selected. */
  readonly distance: number | null;
  readonly captureRef?: MutableRefObject<(() => Promise<Blob>) | null>;
  onSelect(ids: readonly number[]): void;
  onUnwrap(v: boolean): void;
  onMode(m: MeasureMode): void;
  onExportCsv(): void;
  onExportTable(csv: string): void;
  onExportPng(): void;
};

const idsOf = (raw: readonly string[], known: readonly number[]) =>
  raw.map(Number).filter((id) => known.includes(id));

export function TrajectoryViewport(p: TrajectoryViewportProps) {
  const [raw, setRaw] = useState<[string, string]>(["", ""]);
  const known = p.scene.atoms.map((a) => a.id);
  // A selection made in the view or the table is written back into the two fields.
  useEffect(() => {
    setRaw((now) => (idsOf(now, known).join() === p.selectedIds.join() ? now : [String(p.selectedIds[0] ?? ""), String(p.selectedIds[1] ?? "")]));
  }, [p.selectedIds.join()]);
  const type = (at: 0 | 1, value: string) => {
    const next: [string, string] = at === 0 ? [value, raw[1]] : [raw[0], value];
    setRaw(next);
    p.onSelect([...new Set(idsOf(next, known))]);
  };
  // A click keeps the last two atoms, so that a pair can be picked.
  const pick = (ids: readonly number[]) =>
    p.onSelect(ids.length === 0 ? [] : [...p.selectedIds.filter((id) => id !== ids[0]), ids[0]!].slice(-2));

  const data = useMemo<StageData>(() => ({
    kind: "structure", atoms: p.scene.atoms, cell: p.scene.cell, unit: p.scene.unit,
    wrapped: !p.unwrapped, minimumImage: p.mode === "minimum_image",
  }), [p.scene, p.unwrapped, p.mode]);

  return (
    <section aria-label="Frame" className="ui-stack">
      <ValidityBadge status={p.validity} />
      <Checkbox id="trajectory-unwrap" label="Unwrap positions" checked={p.unwrapped} onChange={p.onUnwrap} />
      <div className="ui-split-box">
        <div className="ui-split">
          <div>
            <SimulationStage label="Trajectory frame" data={data} height="clamp(320px, 65vh, 720px)" selectedIds={p.selectedIds}
              onSelect={pick} pickOne still {...(p.captureRef ? { captureRef: p.captureRef } : {})} />
          </div>
          <div className="ui-stack">
            <div className="ui-row">
              {([0, 1] as const).map((at) => (
                <span key={at} className="ui-field">
                  <Label htmlFor={`measure-atom-${at}`}>{at === 0 ? "First atom" : "Second atom"}</Label>
                  <NumericInput id={`measure-atom-${at}`} rawValue={raw[at]} onChange={(v) => type(at, v)} />
                </span>
              ))}
              <span className="ui-field">
                <Label htmlFor="measure-mode">Distance mode</Label>
                <Select id="measure-mode" value={p.mode}
                  options={[{ value: "euclidean", label: "Euclidean" }, { value: "minimum_image", label: "Minimum image" }]}
                  onChange={(v) => p.onMode(v as MeasureMode)} />
              </span>
            </div>
            <SelectionMeasurement selectedIds={p.selectedIds} distance={p.distance === null ? null : { value: p.distance, unit: "σ" }} />
            {p.distance !== null && (
              <Scalar name="distance" label="Measured distance" value={p.distance} unit="σ" status={p.validity} />
            )}
            <ResultsTable caption="Positions" table={p.positions} validity={p.validity} onDownloadCsv={p.onExportTable} />
            <div className="ui-row">
              <Button variant="secondary" onPress={p.onExportCsv}>Export frame CSV</Button>
              <Button variant="secondary" onPress={p.onExportPng}>Export frame PNG</Button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
