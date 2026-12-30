// The final geometry of a relaxation in the shared viewport, with its PNG.
import { useMemo, useRef } from "react";
import type { ViewScene } from "@bstudio/contracts";
import { Button } from "@bstudio/ui";
import { Viewport } from "@bstudio/ui-science";
import type { RelaxFrame } from "../model/vacancy.ts";
import type { Vec3 } from "../model/geometry.ts";

export function RelaxViewport({ label, frame, cell, onPng }: {
  readonly label: string; readonly frame: RelaxFrame; readonly cell: Vec3; onPng(png: Blob): void;
}) {
  const capture = useRef<(() => Promise<Blob>) | null>(null);
  const scene = useMemo<ViewScene>(() => ({
    atoms: Array.from(frame.ids, (id, row) => ({
      id, species: "A", colorIndex: 0, radius: 0.5,
      position: [frame.positions[3 * row]!, frame.positions[3 * row + 1]!, frame.positions[3 * row + 2]!],
    })),
    cell: [[cell.x, 0, 0], [0, cell.y, 0], [0, 0, cell.z]],
    unit: "sigma",
  }), [frame, cell]);
  return (
    <div>
      <Viewport label={label} scene={scene} selectedIds={[]} onSelect={() => {}} captureRef={capture} />
      <Button variant="secondary" onPress={() => void capture.current?.().then(onPng)}>Download PNG</Button>
    </div>
  );
}
