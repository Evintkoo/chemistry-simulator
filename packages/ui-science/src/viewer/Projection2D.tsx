import type { ViewportProps } from "@bstudio/contracts";
import { speciesColor } from "@bstudio/design-tokens";
import { useEffect, useMemo, useState } from "react";
import { decimate } from "./decimate.ts";
import { type Plane, project } from "./project2d.ts";
import { selectedIndices } from "./Scene3D.tsx";

export const BUDGET_2D = 2_000;
const PNG_SIZE = 600;

export function Projection2D(p: Pick<ViewportProps, "label" | "scene" | "selectedIds" | "onSelect" | "captureRef">) {
  const [plane, setPlane] = useState<Plane>("xy");
  const shown = useMemo(
    () => decimate(p.scene.atoms.length, BUDGET_2D, selectedIndices(p.scene.atoms, p.selectedIds)),
    [p.scene.atoms, p.selectedIds],
  );
  const circles = useMemo(
    () => Array.from(shown, (i) => {
      const a = p.scene.atoms[i]!;
      const [x, y] = project(a.position, plane);
      // SVG counts y downwards.
      return { id: a.id, x, y: 0 - y, r: a.radius, color: speciesColor(a.colorIndex) };
    }),
    [p.scene.atoms, shown, plane],
  );
  const box = useMemo(() => {
    if (circles.length === 0) return { x: -1, y: -1, width: 2, height: 2 };
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const c of circles) {
      left = Math.min(left, c.x - c.r);
      top = Math.min(top, c.y - c.r);
      right = Math.max(right, c.x + c.r);
      bottom = Math.max(bottom, c.y + c.r);
    }
    const pad = Math.max(right - left, bottom - top) * 0.25 || 1;
    return { x: left - pad, y: top - pad, width: right - left + 2 * pad, height: bottom - top + 2 * pad };
  }, [circles]);

  // Drawn on a 2D canvas: turning the SVG into an image would need a data: URL.
  useEffect(() => {
    const capture = p.captureRef;
    if (capture === undefined) return;
    capture.current = () => new Promise<Blob>((resolve, reject) => {
      const canvas = document.createElement("canvas");
      canvas.width = PNG_SIZE;
      canvas.height = PNG_SIZE;
      const context = canvas.getContext("2d");
      if (context === null) return reject(new Error("capture failed"));
      context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--raised") || "#FFFFFF";
      context.fillRect(0, 0, PNG_SIZE, PNG_SIZE);
      const scale = PNG_SIZE / Math.max(box.width, box.height);
      context.translate((PNG_SIZE - box.width * scale) / 2, (PNG_SIZE - box.height * scale) / 2);
      context.scale(scale, scale);
      context.translate(-box.x, -box.y);
      for (const c of circles) {
        context.beginPath();
        context.arc(c.x, c.y, c.r, 0, 2 * Math.PI);
        context.fillStyle = c.color;
        context.fill();
      }
      canvas.toBlob((blob) => (blob === null ? reject(new Error("capture failed")) : resolve(blob)), "image/png");
    });
    return () => {
      capture.current = null;
    };
  }, [p.captureRef, circles, box]);

  const selected = new Set(p.selectedIds);
  return (
    <div>
      <label>
        Plane{" "}
        <select value={plane} onChange={(e) => setPlane(e.target.value as Plane)}>
          <option value="xy">x-y</option>
          <option value="xz">x-z</option>
          <option value="yz">y-z</option>
        </select>
      </label>
      {/* The geometry table below is the keyboard way to select. */}
      <svg role="img" aria-label={p.label} viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`} style={{ display: "block", width: "100%", height: 320 }}>
        {circles.map((c) => (
          <circle
            key={c.id}
            data-id={c.id}
            cx={c.x}
            cy={c.y}
            r={c.r}
            fill={c.color}
            stroke={selected.has(c.id) ? "var(--accent)" : "none"}
            strokeWidth={c.r / 3}
            onClick={() => p.onSelect([c.id])}
          />
        ))}
      </svg>
    </div>
  );
}
