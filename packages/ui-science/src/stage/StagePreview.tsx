import { useEffect, useRef } from "react";
import { isosurface } from "../fields/marchingTetrahedra.ts";
import { StageEngine, type Surface } from "./engine.ts";
import { FlatView, type StageView } from "./flat.ts";
import { type Model, toModel } from "./model.ts";
import { gradientNormals, surfaceLevels } from "./surfaces.ts";
import type { StagePreviewProps } from "./types.ts";
import { useStable } from "./useStable.ts";
import "./stage.css";

// Browsers allow only a few WebGL contexts, so all previews draw with one and copy the picture.
let shared: StageView | null = null;

function renderer(): StageView {
  if (shared !== null) return shared;
  const canvas = document.createElement("canvas");
  try {
    shared = new StageEngine(canvas, {
      idleOrbit: false,
      onLost: () => {
        shared?.dispose();
        shared = null;
      },
    });
  } catch {
    shared = new FlatView(document.createElement("canvas"));
  }
  return shared;
}

function surfaces(field: NonNullable<Model["field"]>): Surface[] {
  const values = Float64Array.from(field.values);
  return surfaceLevels(field.signed, field.iso).flatMap((level) => {
    const result = isosurface(level.negate ? values.map((v) => -v) : values, field.grid, level.iso);
    return result.ok ? [{ mesh: gradientNormals(result.value, values, field.grid, level.negate), color: level.color, opacity: level.opacity }] : [];
  });
}

/** Draws `model` once with the shared renderer and copies the picture onto `target`, in one task. */
export function paintPreview(target: HTMLCanvasElement, model: Model, width: number, height: number, ratio: number): void {
  const view = renderer();
  view.setVisible(false);
  view.setSize(width, height, ratio);
  // A new key each time: every card is framed for itself.
  view.setModel({ ...model, key: `${model.key}:${Math.random()}` }, model.scalar === null ? "species" : "scalar");
  // A card has no panels over it and does not turn: go closer than the stage does.
  view.dolly(model.box === null ? 0.84 : 0.96);
  view.setSurfaces(model.field === null ? [] : surfaces(model.field));
  view.draw();
  target.width = view.canvas.width;
  target.height = view.canvas.height;
  target.getContext("2d")?.drawImage(view.canvas, 0, 0);
}

export function StagePreview(p: StagePreviewProps) {
  const ref = useRef<HTMLCanvasElement>(null);

  const data = useStable(p.data);

  useEffect(() => {
    const canvas = ref.current;
    if (canvas === null) return;
    const model = toModel(data);
    let size = "";
    const paint = () => {
      const { width, height } = canvas.getBoundingClientRect();
      if (width < 1 || height < 1 || size === `${width}x${height}`) return;
      size = `${width}x${height}`;
      paintPreview(canvas, model, width, height, Math.min(devicePixelRatio, 2));
    };
    const resized = new ResizeObserver(paint);
    resized.observe(canvas);
    paint();
    return () => resized.disconnect();
  }, [data]);

  return <canvas ref={ref} className="bsim-preview" role="img" aria-label={p.label} style={{ height: p.height ?? 180 }} />;
}
