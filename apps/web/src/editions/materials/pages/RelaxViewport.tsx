// The final geometry of a relaxation in the shared viewport, with its PNG.
import { useMemo, useRef } from "react";
import type { ValidityState } from "@bstudio/contracts";
import { Button, StageLayout, VALIDITY_WORDS } from "@bstudio/ui";
import { captionPng, SimulationStage, type StageData } from "@bstudio/ui-science";
import type { RelaxFrame } from "../model/vacancy.ts";
import type { Vec3 } from "../model/geometry.ts";

export function RelaxViewport({ label, frame, cell, validity, onPng }: {
  readonly label: string; readonly frame: RelaxFrame; readonly cell: Vec3; readonly validity: ValidityState; onPng(png: Blob): void;
}) {
  const capture = useRef<(() => Promise<Blob>) | null>(null);
  const data = useMemo<StageData>(() => ({
    kind: "structure",
    atoms: Array.from(frame.ids, (id, row) => ({
      id, species: "Atom", colorIndex: 0, radius: 0.42,
      position: [frame.positions[3 * row]!, frame.positions[3 * row + 1]!, frame.positions[3 * row + 2]!],
    })),
    cell: [[cell.x, 0, 0], [0, cell.y, 0], [0, 0, cell.z]],
    unit: "σ",
  }), [frame, cell]);
  const download = async () => {
    const view = await capture.current?.();
    if (view) {
      onPng(await captionPng(view, [label, `Cell ${[cell.x, cell.y, cell.z].map((edge) => Number(edge.toPrecision(6))).join(" × ")} σ`, `Validity: ${VALIDITY_WORDS[validity]}`]));
    }
  };
  return (
    <div>
      <StageLayout label={label} stage={<SimulationStage label={label} data={data} captureRef={capture} height="100%" />} />
      <Button variant="secondary" onPress={() => void download()}>Download PNG</Button>
    </div>
  );
}
