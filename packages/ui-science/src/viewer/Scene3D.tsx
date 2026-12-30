import type { Atom, ViewportProps, ViewScene } from "@bstudio/contracts";
import { speciesColor } from "@bstudio/design-tokens";
import { OrbitControls } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { type ComponentRef, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BufferAttribute, BufferGeometry, Color, DoubleSide, type InstancedMesh, Matrix4, Spherical, Vector3, type WebGLRenderer } from "three";
import { decimate } from "./decimate.ts";
import { fitDistance, viewOf } from "./fit.ts";
import { pickId } from "./picking.ts";

export const BUDGET_3D = 10_000;
const SELECTED = "#FFD700";
const TURN = 0.15;
const ZOOM = 1.15;

/** Indices of the selected atoms in the source array. */
export function selectedIndices(atoms: readonly Atom[], selectedIds: readonly number[]): Set<number> {
  const ids = new Set(selectedIds);
  const indices = new Set<number>();
  if (ids.size > 0) atoms.forEach((a, i) => ids.has(a.id) && indices.add(i));
  return indices;
}

const FOV = 45;
const MARGIN = 1.1;

/** Centre and half edge lengths of the box around the cell, the atoms and the surfaces. */
function bounds(scene: ViewScene): { center: [number, number, number]; half: [number, number, number] } {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  const include = (d: number, from: number, to: number) => {
    low[d] = Math.min(low[d]!, from);
    high[d] = Math.max(high[d]!, to);
  };
  for (const a of scene.atoms) {
    for (let d = 0; d < 3; d += 1) include(d, a.position[d]! - a.radius, a.position[d]! + a.radius);
  }
  for (const { mesh } of scene.meshes ?? []) {
    mesh.positions.forEach((v, i) => include(i % 3, v, v));
  }
  if (scene.cell !== null) {
    for (let d = 0; d < 3; d += 1) {
      const edges = scene.cell.map((vector) => vector[d]!);
      include(d, edges.reduce((sum, v) => sum + Math.min(v, 0), 0), edges.reduce((sum, v) => sum + Math.max(v, 0), 0));
    }
  }
  if (low[0] === Infinity) return { center: [0, 0, 0], half: [1, 1, 1] };
  const center = [0, 1, 2].map((d) => (low[d]! + high[d]!) / 2) as [number, number, number];
  return { center, half: [0, 1, 2].map((d) => Math.max((high[d]! - low[d]!) / 2, 0.5)) as [number, number, number] };
}

function Atoms(p: { atoms: readonly Atom[]; selectedIds: readonly number[]; onSelect(ids: readonly number[]): void }) {
  const ref = useRef<InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  const shown = useMemo(
    () => decimate(p.atoms.length, BUDGET_3D, selectedIndices(p.atoms, p.selectedIds)),
    [p.atoms, p.selectedIds],
  );

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (mesh === null) return;
    const selected = new Set(p.selectedIds);
    const matrix = new Matrix4();
    const color = new Color();
    shown.forEach((source, instance) => {
      const a = p.atoms[source]!;
      const size = selected.has(a.id) ? a.radius * 1.3 : a.radius;
      mesh.setMatrixAt(instance, matrix.makeScale(size, size, size).setPosition(...a.position));
      mesh.setColorAt(instance, color.set(selected.has(a.id) ? SELECTED : speciesColor(a.colorIndex)));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    invalidate();
  }, [p.atoms, p.selectedIds, shown, invalidate]);

  return (
    <instancedMesh
      key={shown.length}
      ref={ref}
      args={[undefined, undefined, shown.length]}
      onClick={(e) => {
        e.stopPropagation();
        // A drag that ends on an atom is not a click.
        if (e.delta > 2 || e.instanceId === undefined) return;
        const id = pickId(e.instanceId, shown, p.atoms);
        if (id !== null) p.onSelect([id]);
      }}
    >
      <sphereGeometry args={[1, 16, 12]} />
      <meshLambertMaterial />
    </instancedMesh>
  );
}

function Cell({ cell }: { cell: NonNullable<ViewScene["cell"]> }) {
  const geometry = useMemo(() => {
    const corner = (bits: number) => [0, 1, 2].map((d) => (bits & 1) * cell[0][d]! + ((bits >> 1) & 1) * cell[1][d]! + ((bits >> 2) & 1) * cell[2][d]!);
    const points: number[] = [];
    for (let bits = 0; bits < 8; bits += 1) {
      for (const axis of [1, 2, 4]) if ((bits & axis) === 0) points.push(...corner(bits), ...corner(bits | axis));
    }
    return new BufferGeometry().setAttribute("position", new BufferAttribute(Float32Array.from(points), 3));
  }, [cell]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <lineSegments geometry={geometry}>
      <lineBasicMaterial color="#8A8F99" />
    </lineSegments>
  );
}

function Surface({ entry }: { entry: NonNullable<ViewScene["meshes"]>[number] }) {
  const geometry = useMemo(() => {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(entry.mesh.positions, 3));
    g.setAttribute("normal", new BufferAttribute(entry.mesh.normals, 3));
    g.setIndex(new BufferAttribute(entry.mesh.indices, 1));
    return g;
  }, [entry.mesh]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry}>
      <meshLambertMaterial color={entry.color} transparent opacity={0.6} side={DoubleSide} />
    </mesh>
  );
}

/** Camera, mouse orbit, keyboard, capture and the rendered callback. */
function Rig(p: ViewportProps & { element: HTMLDivElement | null }) {
  const { gl, scene, camera, invalidate } = useThree();
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const [{ center, half }] = useState(() => bounds(p.scene));
  const aspect = useThree((s) => s.size.width / s.size.height);
  const latest = useRef(p);
  latest.current = p;

  useLayoutEffect(() => {
    const radius = Math.hypot(...half);
    const view = viewOf(half);
    const distance = fitDistance([view.half[0] * MARGIN, view.half[1] * MARGIN, view.half[2]], FOV, aspect);
    if (view.along === "x") camera.position.set(center[0] + distance, center[1], center[2]);
    else camera.position.set(center[0], center[1], center[2] + distance);
    camera.near = radius / 100;
    camera.far = distance + radius * 100;
    camera.lookAt(...center);
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, center, half, aspect, invalidate]);

  useEffect(() => {
    scene.onAfterRender = () => latest.current.onRendered?.();
    invalidate();
    return () => {
      scene.onAfterRender = () => {};
    };
  }, [scene, invalidate]);

  // Any new scene draws a frame, also one that changes nothing three can see.
  useEffect(() => invalidate(), [p.scene, invalidate]);

  useEffect(() => {
    const capture = p.captureRef;
    if (capture === undefined) return;
    // Rendering and reading in one task needs no preserveDrawingBuffer.
    capture.current = () => new Promise<Blob>((resolve, reject) => {
      gl.render(scene, camera);
      gl.domElement.toBlob((blob) => (blob === null ? reject(new Error("capture failed")) : resolve(blob)), "image/png");
    });
    return () => {
      capture.current = null;
    };
  }, [p.captureRef, gl, scene, camera]);

  useEffect(() => {
    const element = p.element;
    if (element === null) return;
    const orbit = (azimuth: number, polar: number, zoom: number) => {
      const target = controls.current?.target ?? new Vector3(...center);
      const at = new Spherical().setFromVector3(camera.position.clone().sub(target));
      at.theta += azimuth;
      at.phi += polar;
      at.radius *= zoom;
      at.makeSafe();
      camera.position.setFromSpherical(at).add(target);
      camera.lookAt(target);
      controls.current?.update();
      invalidate();
    };
    const step = (direction: 1 | -1) => {
      const { scene: view, selectedIds, onSelect } = latest.current;
      const count = view.atoms.length;
      if (count === 0) return;
      const current = view.atoms.findIndex((a) => a.id === selectedIds[0]);
      const next = current === -1 ? (direction === 1 ? 0 : count - 1) : (current + direction + count) % count;
      onSelect([view.atoms[next]!.id]);
    };
    const keys: Record<string, () => void> = {
      ArrowLeft: () => orbit(-TURN, 0, 1),
      ArrowRight: () => orbit(TURN, 0, 1),
      ArrowUp: () => orbit(0, -TURN, 1),
      ArrowDown: () => orbit(0, TURN, 1),
      "+": () => orbit(0, 0, 1 / ZOOM),
      "=": () => orbit(0, 0, 1 / ZOOM),
      "-": () => orbit(0, 0, ZOOM),
      "]": () => step(1),
      "[": () => step(-1),
      Escape: () => latest.current.onSelect([]),
    };
    const keyDown = (e: KeyboardEvent) => {
      const action = keys[e.key];
      if (action === undefined || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      action();
    };
    element.addEventListener("keydown", keyDown);
    return () => element.removeEventListener("keydown", keyDown);
  }, [p.element, camera, center, invalidate]);

  return <OrbitControls ref={controls} target={center} enableDamping={false} />;
}

export function Scene3D(p: ViewportProps & { onGl?(gl: WebGLRenderer): void }) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  return (
    <div ref={setElement} style={{ width: "100%", height: "100%" }}>
      <Canvas
        frameloop="demand"
        dpr={[1, 2]}
        camera={{ fov: FOV }}
        onPointerMissed={() => p.onSelect([])}
        onCreated={({ gl }) => {
          gl.domElement.tabIndex = 0;
          gl.domElement.setAttribute("aria-label", p.label);
          p.onGl?.(gl);
        }}
      >
        <ambientLight intensity={1.2} />
        <directionalLight position={[3, 5, 8]} intensity={1.8} />
        <Atoms atoms={p.scene.atoms} selectedIds={p.selectedIds} onSelect={p.onSelect} />
        {p.scene.cell !== null && <Cell cell={p.scene.cell} />}
        {p.scene.meshes?.map((entry) => <Surface key={entry.id} entry={entry} />)}
        <Rig {...p} element={element} />
      </Canvas>
    </div>
  );
}
