// DS-DM05: one stored frame on the stage (or a flat view), atom measurement and positions.
import { useEffect, useMemo, useState, type MutableRefObject, type ReactNode } from "react";
import type { SeriesTable, ValidityState, ViewScene } from "@bstudio/contracts";
import { Checkbox, Label, NumericInput, Panel, Select, StageLayout, Text, ValidityBadge } from "@bstudio/ui";
import { ResultsTable, SimulationStage, type StageData } from "@bstudio/ui-science";
import { Scalar } from "./Scalar.tsx";
import "../../../features/live/ui/live.css";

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
  /** Step and time, over the stage. */
  readonly readouts: ReactNode;
  /** The bar under the stage. */
  readonly transport: ReactNode;
  onSelect(ids: readonly number[]): void;
  onUnwrap(v: boolean): void;
  onMode(m: MeasureMode): void;
  onExportTable(csv: string): void;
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

  const [first, second] = p.selectedIds;
  return (
    <section aria-label="Frame" className="ui-stack">
      <StageLayout
        label="Trajectory frame"
        stage={<SimulationStage label="Trajectory frame" data={data} height="100%" selectedIds={p.selectedIds}
          onSelect={pick} pickOne still {...(p.captureRef ? { captureRef: p.captureRef } : {})} />}
        overlay={{ topLeft: p.readouts, topRight: <ValidityBadge status={p.validity} /> }}
        transport={p.transport}
        panelLabel="About this frame"
        panel={(
          <>
            <Panel title="Distance">
              <div role="status">
                {first === undefined && <Text>Click two atoms to measure their distance, or type their numbers.</Text>}
                {first !== undefined && second === undefined && <Text>Atom {first} is chosen. Click a second atom.</Text>}
                {p.distance !== null && (
                  <Scalar name="distance" label={`From atom ${first} to atom ${second}`} value={p.distance} unit="σ" status={p.validity} />
                )}
              </div>
              <div className="ui-row">
                {([0, 1] as const).map((at) => (
                  <span key={at} className="ui-field">
                    <Label htmlFor={`measure-atom-${at}`}>{at === 0 ? "First atom" : "Second atom"}</Label>
                    <NumericInput id={`measure-atom-${at}`} rawValue={raw[at]} onChange={(v) => type(at, v)} />
                  </span>
                ))}
              </div>
              <span className="ui-field">
                <Label htmlFor="measure-mode">Distance mode</Label>
                <Select id="measure-mode" value={p.mode}
                  options={[
                    { value: "euclidean", label: "Straight line" },
                    { value: "minimum_image", label: "Shortest way, across the walls" },
                  ]}
                  onChange={(v) => p.onMode(v as MeasureMode)} />
              </span>
              <Text muted>The box repeats on every side. These two are the Euclidean and the minimum image distance.</Text>
            </Panel>
            <Panel title="Atom positions">
              <Checkbox id="trajectory-unwrap" label="Show atoms leaving the box" checked={p.unwrapped} onChange={p.onUnwrap} />
              <Text muted>Unwrapped positions: an atom that crosses a wall keeps going instead of coming back in on the other side.</Text>
              <ResultsTable caption="Positions" table={p.positions} validity={p.validity} onDownloadCsv={p.onExportTable} />
            </Panel>
          </>
        )}
      />
    </section>
  );
}
