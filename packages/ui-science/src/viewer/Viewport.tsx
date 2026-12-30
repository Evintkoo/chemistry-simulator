import type { ViewportProps } from "@bstudio/contracts";
import { Button } from "@bstudio/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import type { WebGLRenderer } from "three";
import { GeometryTable } from "../geometry/GeometryTable.tsx";
import { BUDGET_2D, Projection2D } from "./Projection2D.tsx";
import { BUDGET_3D, Scene3D } from "./Scene3D.tsx";

function probeWebgl2(): boolean {
  return document.createElement("canvas").getContext("webgl2") !== null;
}

const count = (n: number) => n.toLocaleString("en-US");

/** 3D while WebGL2 works; a 2D projection and the atom table otherwise. */
export function Viewport(p: ViewportProps & { hasWebgl2?(): boolean }) {
  const [available] = useState(() => (p.hasWebgl2 ?? probeWebgl2)());
  const [lost, setLost] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [gl, setGl] = useState<WebGLRenderer | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const flat = !available || lost;

  // app/providers.tsx logs this event as client_webgl_lost.
  const report = (code: "lost" | "restored" | "unavailable") =>
    root.current?.dispatchEvent(new CustomEvent("bstudio:webgl", { detail: { code }, bubbles: true }));

  useEffect(() => {
    if (!available) report("unavailable");
  }, [available]);

  useEffect(() => {
    if (gl === null) return;
    const canvas = gl.domElement;
    const onLost = (e: Event) => {
      // Without this the browser never restores the context.
      e.preventDefault();
      if (p.captureRef !== undefined) p.captureRef.current = null;
      setLost(true);
      report("lost");
    };
    const onRestored = () => report("restored");
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);
    return () => {
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
    };
  }, [gl, p.captureRef]);

  // Letting go of the old renderer first: unmounting it loses its context once more.
  const retry = () => {
    setGl(null);
    setLost(false);
    setGeneration(generation + 1);
  };

  const rows = useMemo(
    () => (flat
      ? p.scene.atoms.map((a) => ({ id: a.id, species: a.species, raw: a.position.map(String) as [string, string, string] }))
      : []),
    [flat, p.scene.atoms],
  );
  const total = p.scene.atoms.length;
  const budget = flat ? BUDGET_2D : BUDGET_3D;
  const meshes = p.scene.meshes ?? [];

  return (
    <div ref={root}>
      {total > budget && <p role="status">{`${count(budget)} of ${count(total)} shown`}</p>}
      {/* The lost canvas stays mounted, hidden, so that the restore can still be reported. */}
      {available && (
        <div style={{ height: "clamp(320px, 65vh, 720px)", display: lost ? "none" : "block" }}>
          <Scene3D
            key={generation}
            label={p.label}
            scene={p.scene}
            selectedIds={p.selectedIds}
            onSelect={p.onSelect}
            {...(p.onRendered === undefined ? {} : { onRendered: p.onRendered })}
            {...(p.captureRef === undefined || lost ? {} : { captureRef: p.captureRef })}
            onGl={setGl}
          />
        </div>
      )}
      {flat && (
        <>
          <p role="status">{available ? "The 3D view stopped working." : "3D view is not available in this browser."}</p>
          {available && (
            <Button variant="secondary" onPress={retry}>Retry 3D</Button>
          )}
          <Projection2D
            label={p.label}
            scene={p.scene}
            selectedIds={p.selectedIds}
            onSelect={p.onSelect}
            {...(p.captureRef === undefined || available ? {} : { captureRef: p.captureRef })}
          />
          <GeometryTable rows={rows} unit={p.scene.unit} readOnly errors={{}} selectedIds={p.selectedIds} onSelect={p.onSelect} onEdit={() => {}} />
        </>
      )}
      {meshes.length > 0 && (
        <ul aria-label="Legend">
          {meshes.map((entry) => (
            <li key={entry.id}>
              <span aria-hidden="true" style={{ display: "inline-block", width: 12, height: 12, marginRight: 4, background: entry.color }} />
              {entry.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
