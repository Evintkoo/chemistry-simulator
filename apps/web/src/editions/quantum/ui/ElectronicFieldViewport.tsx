// One field: its surfaces in 3D, its slices on a 2D canvas and the value under the cursor.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { Atom, ValidityState } from "@bstudio/contracts";
import { Button, ErrorNotice, formatNumber, Label, Select, Slider, Spinner, Text, useNumberFormat, VALIDITY_WORDS } from "@bstudio/ui";
import { unitText } from "../../../app/units.ts";
import { captionPng, GeometryTable, SimulationStage, type Grid, type StageData } from "@bstudio/ui-science";
import { meshBounds, type SurfaceState } from "../model/meshes.ts";
import {
  AXIS_NAMES, planeAxes, pointPosition, sliceColors, sliceCsv, sliceIndex, sliceValues, type Axis,
} from "../model/slices.ts";
import "./field.css";

/** `false` when the canvas gives no 2D context, for example because it already holds a WebGL one. */
export function paintSlice(canvas: HTMLCanvasElement, width: number, height: number, rgba: Uint8ClampedArray): boolean {
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (context === null) return false;
  context.putImageData(new ImageData(Uint8ClampedArray.from(rgba), width, height), 0, 0);
  return true;
}

/** The theme the page shows now; legend and slice colours follow it. */
export function currentTheme(): "light" | "dark" {
  const theme = document.documentElement.dataset.theme;
  if (theme === "light" || theme === "dark") return theme;
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** For a handler a control must have although it cannot change anything. */
export const ignore = () => {};

export type ElectronicFieldViewportProps = {
  readonly atoms: readonly Atom[];
  readonly surfaces: SurfaceState;
  readonly field: Float64Array;
  readonly grid: Grid;
  readonly units: string;
  readonly signed: boolean;
  readonly validity: ValidityState;
  readonly axis: Axis;
  readonly slice: number;
  readonly theme: "light" | "dark";
  onAxis(axis: Axis): void;
  onSlice(index: number): void;
  onFigure(figure: "slice.csv" | "slice.png" | "surface.png", data: Blob): void;
  readonly paint?: typeof paintSlice;
};

export function ElectronicFieldViewport(p: ElectronicFieldViewportProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const capture = useRef<(() => Promise<Blob>) | null>(null);
  const [painted, setPainted] = useState(true);
  const [cursor, setCursor] = useState<[number, number]>([0, 0]);
  const paint = p.paint ?? paintSlice;
  const format = useNumberFormat();
  const largest = useMemo(() => p.field.reduce((max, v) => Math.max(max, Math.abs(v)), 0), [p.field]);
  const plane = useMemo(() => sliceValues(p.field, p.grid.shape, p.axis, p.slice), [p.field, p.grid, p.axis, p.slice]);

  useEffect(() => {
    setPainted(paint(canvas.current!, plane.width, plane.height, sliceColors(plane.values, p.signed, largest, p.theme)));
  }, [plane, p.signed, p.theme, largest, paint]);

  const row = Math.min(cursor[0], plane.height - 1);
  const column = Math.min(cursor[1], plane.width - 1);
  const value = plane.values[row * plane.width + column]!;
  const at = sliceIndex(p.axis, p.slice, row, column);
  const [rows, columns] = planeAxes(p.axis);

  const move = (e: KeyboardEvent) => {
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    setCursor([
      Math.min(Math.max(row + step[0]!, 0), plane.height - 1),
      Math.min(Math.max(column + step[1]!, 0), plane.width - 1),
    ]);
  };
  const point = (e: PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const cell = (offset: number, size: number, count: number) => Math.min(Math.max(Math.floor((offset / size) * count), 0), count - 1);
    setCursor([cell(e.clientY - box.top, box.height, plane.height), cell(e.clientX - box.left, box.width, plane.width)]);
  };

  const meshes = p.surfaces.kind === "ready" ? p.surfaces.surfaces : [];
  // New objects redraw, so they change only with their content.
  const data = useMemo<StageData>(() => ({ kind: "structure", atoms: p.atoms, cell: null, unit: "bohr" }), [p.atoms]);
  const shown = useMemo(() => meshes.map((m) => ({ id: m.id, label: m.label, color: m.color, mesh: m.mesh, opacity: 0.45 })), [p.surfaces]);
  const [flat] = useState(() => document.createElement("canvas").getContext("webgl2") === null);
  // A picture leaves the page, so it says itself what it shows, on which axes and scale, and how far to trust it.
  const validity = `Validity: ${VALIDITY_WORDS[p.validity]}`;
  const extent = (axis: Axis) => [0, 1]
    .map((end) => pointPosition(p.grid, sliceIndex(p.axis, p.slice, end * (plane.height - 1), end * (plane.width - 1)))[axis].toFixed(3))
    .join(" to ");
  const slicePng = async () => {
    p.onFigure("slice.png", await captionPng(canvas.current!, [
      `Field slice normal to ${AXIS_NAMES[p.axis]}, ${p.slice + 1} of ${p.grid.shape[p.axis]}`,
      `Columns: ${AXIS_NAMES[columns]} from ${extent(columns)} bohr`,
      `Rows, from the top: ${AXIS_NAMES[rows]} from ${extent(rows)} bohr`,
      `Color scale: ${p.signed ? -largest : 0} to ${largest} ${p.units}`,
      validity,
    ]));
  };
  const surfacePng = async () => {
    // The button stands beside the stage, which has set the capture by the time anything can be pressed.
    p.onFigure("surface.png", await captionPng(await capture.current!(), [
      ...meshes.map((m) => `Surface: ${m.label} (${p.units})`), "Lengths in bohr", validity,
    ]));
  };

  return (
    <div className="ui-split-box"><div className="ui-split">
      <section className="ui-panel" aria-label="Surfaces">
        {p.surfaces.kind === "loading" && <Spinner label="Computing the surface" />}
        {p.surfaces.kind === "error" && (
          <ErrorNotice title={p.surfaces.message} code={p.surfaces.code} traceId={null} />
        )}
        {p.surfaces.kind === "ready" && (
          <>
            {meshes.length === 0 && <Text>No surface at this isovalue.</Text>}
            <SimulationStage label="Field surfaces" data={data} surfaces={shown} height="clamp(320px, 65vh, 720px)" still captureRef={capture} />
            {/* Without 3D the picture alone does not say where the nuclei are. */}
            {flat && (
              <GeometryTable rows={p.atoms.map((a) => ({ id: a.id, species: a.species, raw: a.position.map(String) as [string, string, string] }))}
                unit="bohr" readOnly errors={{}} selectedIds={[]} onSelect={ignore} onEdit={ignore} />
            )}
            {/* The text form of the surfaces; the picture and its legend show them. */}
            <ul className="sr-only" aria-label="Surface meshes">
              {meshes.map((m) => (
                <li key={m.id} data-mesh={m.id} data-triangles={m.mesh.indices.length / 3} data-bounds={JSON.stringify(meshBounds(m.mesh))}>
                  {m.label}: {m.mesh.indices.length / 3} triangles
                </li>
              ))}
            </ul>
            <Button variant="secondary" onPress={() => void surfacePng()}>
              Save surface picture
            </Button>
          </>
        )}
        {p.signed && <Text muted>The + and - lobes have opposite signs; the overall sign is arbitrary.</Text>}
      </section>
      <section className="ui-panel field-slice" aria-label="Slice">
        <Label htmlFor="quantum-axis">Cut across the axis</Label>
        <Select id="quantum-axis" value={String(p.axis)} onChange={(v) => p.onAxis(Number(v) as Axis)}
          options={AXIS_NAMES.map((name, i) => ({ value: String(i), label: name }))} />
        <Slider id="quantum-slice" label="Slice" value={p.slice} min={0} max={p.grid.shape[p.axis] - 1} step={1}
          valueText={`${p.slice + 1} of ${p.grid.shape[p.axis]}`} onChange={p.onSlice} />
        <Text muted>Point at the picture, or use the arrow keys, to read a value. Down is {AXIS_NAMES[rows]}, right is {AXIS_NAMES[columns]}.</Text>
        {!painted && <Text>Not available: this browser gives no 2D canvas for the slice picture.</Text>}
        <canvas ref={canvas} tabIndex={0} role="img" aria-label="Field slice" onKeyDown={move} onPointerMove={point}
          style={{ width: "min(100%, 400px)", aspectRatio: `${plane.width} / ${plane.height}`, imageRendering: "pixelated" }} />
        <p data-testid="readout">
          Value at ({pointPosition(p.grid, at).map((v) => v.toFixed(3)).join(", ")}) bohr:{" "}
          <span data-value={String(value)} data-unit={p.units} title={String(value)}>{formatNumber(value, { format })}</span> {unitText(p.units)}
        </p>
        <div className="ui-row">
          <Button variant="secondary"
            onPress={() => p.onFigure("slice.csv", new Blob([sliceCsv(p.field, p.grid, p.axis, p.slice, p.units)], { type: "text/csv" }))}>
            Download slice values (CSV)
          </Button>
          <Button variant="secondary" disabled={!painted} disabledReason="No slice picture" onPress={() => void slicePng()}>Save slice picture</Button>
        </div>
      </section>
    </div></div>
  );
}
