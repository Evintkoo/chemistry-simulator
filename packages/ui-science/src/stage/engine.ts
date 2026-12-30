/** The three.js renderer of the stage. It owns the frame loop; React only hands it data. */
import type { Mesh as SurfaceMesh } from "@bstudio/contracts";
import {
  AddEquation, BufferAttribute, BufferGeometry, Color, CustomBlending, CylinderGeometry, DepthTexture, DoubleSide,
  DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, LineBasicMaterial, LineSegments, Mesh,
  OneMinusSrcAlphaFactor, OrthographicCamera, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, SrcAlphaFactor,
  Vector2, WebGLRenderer, WebGLRenderTarget,
} from "three";
import { basis, type Camera, fitCamera, FOV, pan, rotate, zoom } from "./camera.ts";
import { easeRange, type Range, scalarRange, writeColor } from "./colormap.ts";
import { pickAtom, separation } from "./measure.ts";
import { extent, type Model, outline } from "./model.ts";
import { frameInterval, glideTime, moveAtoms, planMotion } from "./motion.ts";
import {
  BOND_FRAGMENT, BOND_VERTEX, CELL_FRAGMENT, CELL_VERTEX, COMPOSITE_FRAGMENT, OCCLUSION_FRAGMENT, SCREEN_VERTEX, SPHERE_FRAGMENT, SPHERE_VERTEX, SURFACE_FRAGMENT,
  SURFACE_VERTEX,
} from "./shaders.ts";

export type Surface = { readonly mesh: SurfaceMesh; readonly color: string; readonly opacity: number };
export type ColorMode = "species" | "scalar";

const BACKGROUND = [0.035, 0.047, 0.078] as const;
const IDLE_AFTER_MS = 6000;
const ORBIT_RADIANS_PER_MS = 0.00005;

export type EngineOptions = {
  /** Called after each drawn frame, to move labels. */
  onDraw?(): void;
  onLost?(): void;
  /** Slow turning while nobody touches the view. */
  idleOrbit?: boolean;
};

export class StageEngine {
  readonly canvas: HTMLCanvasElement;
  camera: Camera = { yaw: 0.6, pitch: 0.32, distance: 10, target: [0, 0, 0] };
  /** Displayed atom positions, between the last two states. */
  positions = new Float32Array(0);
  model: Model | null = null;
  /** Range of the scalar colors now shown. */
  range: Range | null = null;
  /** Number of pictures drawn. */
  frames = 0;

  private readonly options: EngineOptions;
  private readonly renderer: WebGLRenderer;
  private readonly three = new PerspectiveCamera(FOV, 1, 0.1, 1000);
  private readonly flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly opaque = new Scene();
  private readonly composite = new Scene();
  private readonly occlusion = new Scene();
  private readonly occlusionTarget = new WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly over = new Scene();
  private readonly target: WebGLRenderTarget;
  private readonly uniforms = { uBackground: { value: new Color().setRGB(...BACKGROUND) }, uFog: { value: new Vector2(0, 1) } };
  private readonly compositeUniforms;
  private readonly sphereMaterial: ShaderMaterial;
  private readonly bondMaterial: ShaderMaterial;
  private spheres: Mesh<InstancedBufferGeometry, ShaderMaterial> | null = null;
  private bonds: Mesh<InstancedBufferGeometry, ShaderMaterial> | null = null;
  private cell: Mesh<InstancedBufferGeometry, ShaderMaterial> | null = null;
  private readonly cellMaterial: ShaderMaterial;
  private lines: LineSegments | null = null;
  private surfaces: Mesh<BufferGeometry, ShaderMaterial>[] = [];
  private from = new Float32Array(0);
  private delta = new Float32Array(0);
  private movedAt = 0;
  private duration = 0;
  private interval = 0;
  private arrivedAt = 0;
  private fitted = 10;
  private radius = 1;
  private size = { width: 1, height: 1, ratio: 1 };
  private selected = new Set<number>();
  private picked: readonly number[] = [];
  private request = 0;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private touchedAt = performance.now();
  private lastDraw = 0;
  private visible = true;
  private readonly calm = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  /** Throws when WebGL2 is not available. */
  constructor(canvas: HTMLCanvasElement, options: EngineOptions = {}) {
    this.canvas = canvas;
    this.options = options;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
    this.renderer.autoClear = false;
    this.target = new WebGLRenderTarget(1, 1, { samples: 4, depthTexture: new DepthTexture(1, 1) });
    this.sphereMaterial = new ShaderMaterial({
      uniforms: this.uniforms, vertexShader: SPHERE_VERTEX, fragmentShader: SPHERE_FRAGMENT, alphaToCoverage: true,
    });
    this.bondMaterial = new ShaderMaterial({
      uniforms: { ...this.uniforms, uBondRadius: { value: 0.2 } }, vertexShader: BOND_VERTEX, fragmentShader: BOND_FRAGMENT,
    });
    this.cellMaterial = new ShaderMaterial({
      uniforms: { uFog: this.uniforms.uFog, uRodRadius: { value: 0.01 } },
      vertexShader: CELL_VERTEX, fragmentShader: CELL_FRAGMENT, transparent: true, depthWrite: false,
    });
    this.compositeUniforms = {
      uOcclusionMap: { value: this.occlusionTarget.texture },
      uColorMap: { value: this.target.texture },
      uDepthMap: { value: this.target.depthTexture },
      uBackground: this.uniforms.uBackground,
      uSize: { value: new Vector2(1, 1) },
      uNear: { value: 0.1 },
      uFar: { value: 1000 },
      uRadius: { value: 0.4 },
      uPixels: { value: 1 },
    };
    const screen = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      uniforms: this.compositeUniforms, vertexShader: SCREEN_VERTEX, fragmentShader: COMPOSITE_FRAGMENT, depthFunc: 1,
    }));
    screen.frustumCulled = false;
    this.composite.add(screen);
    const shade = new Mesh(screen.geometry, new ShaderMaterial({
      uniforms: this.compositeUniforms, vertexShader: SCREEN_VERTEX, fragmentShader: OCCLUSION_FRAGMENT,
      depthTest: false, depthWrite: false,
    }));
    shade.frustumCulled = false;
    this.occlusion.add(shade);
    canvas.addEventListener("webglcontextlost", this.lost);
  }

  private readonly lost = (e: Event) => {
    e.preventDefault();
    this.options.onLost?.();
  };

  setSize(width: number, height: number, ratio: number): void {
    if (width < 1 || height < 1) return;
    this.size = { width, height, ratio };
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.target.setSize(Math.round(width * ratio), Math.round(height * ratio));
    this.occlusionTarget.setSize(Math.ceil((width * ratio) / 2), Math.ceil((height * ratio) / 2));
    this.compositeUniforms.uSize.value.set(width * ratio, height * ratio);
    this.three.aspect = width / height;
    this.invalidate();
  }

  /** Stops the loop while the stage is off screen. */
  setVisible(visible: boolean): void {
    this.visible = visible;
    if (visible) this.invalidate();
  }

  /** The next state. A state of the same system glides from the shown one; another system is framed anew. */
  setModel(model: Model, mode: ColorMode, now = performance.now()): void {
    const previous = this.model;
    const same = previous !== null && previous.key === model.key && previous.count === model.count;
    this.model = model;

    if (!same) {
      this.from = model.positions.slice();
      this.delta = new Float32Array(model.positions.length);
      this.positions = model.positions.slice();
      this.duration = 0;
      this.interval = 0;
      this.range = null;
      this.selected = new Set();
      this.picked = [];
      this.fit();
      this.buildAtoms(model);
    } else if (model.positions !== previous.positions) {
      this.from = this.positions.slice();
      const gap = now - this.arrivedAt;
      this.interval = frameInterval(this.interval, gap);
      planMotion(this.from, model.positions, this.delta, model.box);
      this.duration = this.calm ? 0 : glideTime(this.interval, gap);
      this.movedAt = now;
      moveAtoms(this.from, this.delta, this.duration === 0 ? 1 : 0, this.positions, model.box);
    }
    this.arrivedAt = now;
    this.buildBonds(model);
    this.paint(mode);
    this.uploadPositions();
    this.invalidate();
  }

  /** Puts the camera back to the view that shows everything. */
  fit(): void {
    if (this.model === null) return;
    const { center, radius } = extent(this.model);
    const { points, pad } = outline(this.model);
    this.radius = radius;
    this.camera = fitCamera(center, points, pad, this.size.width / this.size.height, this.model.box === null ? 1.12 : 1);
    this.fitted = this.camera.distance;
    this.invalidate();
  }

  orbit(yaw: number, pitch: number): void {
    rotate(this.camera, yaw, pitch);
    this.touch();
  }

  dolly(factor: number): void {
    zoom(this.camera, factor, this.fitted);
    this.touch();
  }

  slide(dx: number, dy: number): void {
    pan(this.camera, dx, dy, this.size.height);
    this.touch();
  }

  /** Somebody is using the view: stop turning on its own for a while. */
  touch(): void {
    this.touchedAt = performance.now();
    this.invalidate();
  }

  /** Recolors by species or by the model's scalar. */
  paint(mode: ColorMode): void {
    const model = this.model;
    const attribute = this.spheres?.geometry.getAttribute("iColor") as InstancedBufferAttribute | undefined;
    if (model === null || attribute === undefined) return;
    const colors = attribute.array as Float32Array;
    if (mode === "scalar" && model.scalar !== null) {
      this.range = easeRange(this.range, scalarRange(model.scalar));
      const [low, high] = this.range;
      for (let i = 0; i < model.count; i += 1) writeColor((model.scalar[i]! - low) / (high - low), colors, 3 * i);
    } else {
      colors.set(model.colors);
    }
    attribute.needsUpdate = true;
    this.invalidate();
  }

  /** `selected` are atom indices to light up; `picked` are joined by measuring lines. */
  mark(selected: Iterable<number>, picked: readonly number[]): void {
    this.selected = new Set(selected);
    this.picked = picked;
    this.uploadMarks();
    this.invalidate();
  }

  setSurfaces(surfaces: readonly Surface[]): void {
    while (this.surfaces.length > surfaces.length) {
      const extra = this.surfaces.pop()!;
      this.over.remove(extra);
      extra.geometry.dispose();
      extra.material.dispose();
    }
    surfaces.forEach(({ mesh, color, opacity }, i) => {
      let shown = this.surfaces[i];
      if (shown === undefined) {
        shown = new Mesh(new BufferGeometry(), new ShaderMaterial({
          uniforms: { uColor: { value: new Color() }, uOpacity: { value: 1 } },
          vertexShader: SURFACE_VERTEX, fragmentShader: SURFACE_FRAGMENT,
          transparent: true, depthWrite: false, side: DoubleSide,
          blending: CustomBlending, blendEquation: AddEquation, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor,
        }));
        shown.frustumCulled = false;
        this.surfaces.push(shown);
        this.over.add(shown);
      }
      // The same object, new shape.
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(mesh.positions, 3));
      geometry.setAttribute("normal", new BufferAttribute(mesh.normals, 3));
      geometry.setIndex(new BufferAttribute(mesh.indices, 1));
      shown.geometry.dispose();
      shown.geometry = geometry;
      // Stored as shown: the shader writes these numbers straight to the screen.
      (shown.material.uniforms["uColor"]!.value as Color).setStyle(color, "");
      shown.material.uniforms["uOpacity"]!.value = opacity;
    });
    this.invalidate();
  }

  /** The atom index under a pixel of the canvas, or -1. */
  pick(px: number, py: number): number {
    const model = this.model;
    if (model === null) return -1;
    this.aim();
    const b = basis(this.camera);
    const direction = this.three.position.clone().set((px / this.size.width) * 2 - 1, 1 - (py / this.size.height) * 2, 0.5)
      .unproject(this.three).sub(this.three.position).normalize();
    return pickAtom(b.eye, [direction.x, direction.y, direction.z], this.positions, model.radius);
  }

  invalidate(): void {
    if (this.request === 0 && this.visible) this.request = requestAnimationFrame(this.tick);
  }

  /** Moves the atoms to where they are at `now`; true while they are still on the way. */
  private advance(now: number): boolean {
    if (this.duration === 0 || this.model === null) return false;
    // Never before the start: a frame's timestamp can be older than the state it draws.
    const t = Math.min(Math.max((now - this.movedAt) / this.duration, 0), 1);
    moveAtoms(this.from, this.delta, t, this.positions, this.model.box);
    this.uploadPositions();
    if (t === 1) this.duration = 0;
    return t < 1;
  }

  private readonly tick = () => {
    this.request = 0;
    if (this.model === null) return;
    // The same clock as `setModel`.
    const now = performance.now();
    let again = this.advance(now);
    const orbiting = this.options.idleOrbit !== false && !this.calm && this.selected.size === 0;
    if (orbiting) {
      const wait = this.touchedAt + IDLE_AFTER_MS - now;
      clearTimeout(this.idleTimer);
      if (wait <= 0) {
        this.camera.yaw += ORBIT_RADIANS_PER_MS * Math.min(now - this.lastDraw, 50);
        again = true;
      } else if (!again) {
        this.idleTimer = setTimeout(() => this.invalidate(), wait);
      }
    }
    this.draw();
    this.lastDraw = now;
    if (again) this.invalidate();
  };

  private aim(): void {
    const { eye } = basis(this.camera);
    const d = this.camera.distance;
    this.three.position.set(...(eye as [number, number, number]));
    this.three.near = Math.max(d - this.radius * 2.5, d * 0.02);
    this.three.far = d + this.radius * 4;
    this.three.lookAt(...this.camera.target);
    this.three.updateProjectionMatrix();
    this.three.updateMatrixWorld();
  }

  /** Draws the current state now. */
  draw(): void {
    if (this.model === null) return;
    this.aim();
    const d = this.camera.distance;
    this.uniforms.uFog.value.set(d - this.radius * 0.5, d + this.radius * 1.5);
    this.compositeUniforms.uNear.value = this.three.near;
    this.compositeUniforms.uFar.value = this.three.far;
    this.compositeUniforms.uPixels.value = (this.three.projectionMatrix.elements[5]! * this.size.height * this.size.ratio) / 2;

    this.renderer.setRenderTarget(this.target);
    this.renderer.setClearColor(0x090c14, 1);
    this.renderer.clear();
    this.renderer.render(this.opaque, this.three);
    this.renderer.setRenderTarget(this.occlusionTarget);
    this.renderer.render(this.occlusion, this.flat);
    this.renderer.setRenderTarget(null);
    this.renderer.clear();
    this.renderer.render(this.composite, this.flat);
    this.renderer.render(this.over, this.three);
    this.frames += 1;
    this.options.onDraw?.();
  }

  /** A PNG of the current view. Drawn and read in one task, so no drawing buffer has to be kept. */
  capture(): Promise<Blob> {
    // Also while the stage is off screen and the loop rests.
    this.advance(performance.now());
    this.draw();
    return new Promise((resolve, reject) => {
      this.canvas.toBlob((blob) => (blob === null ? reject(new Error("capture failed")) : resolve(blob)), "image/png");
    });
  }

  private instanced(name: string, size: number, array: Float32Array, geometry: InstancedBufferGeometry): void {
    geometry.setAttribute(name, new InstancedBufferAttribute(array, size).setUsage(DynamicDrawUsage));
  }

  private buildAtoms(model: Model): void {
    if (this.spheres !== null) {
      this.opaque.remove(this.spheres);
      this.spheres.geometry.dispose();
    }
    const quad = new PlaneGeometry(2, 2);
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute("position", quad.getAttribute("position"));
    geometry.setIndex(quad.getIndex());
    this.instanced("iPosition", 3, this.positions.slice(), geometry);
    this.instanced("iColor", 3, model.colors.slice(), geometry);
    this.instanced("iRadius", 1, model.radius.slice(), geometry);
    this.instanced("iMark", 1, new Float32Array(model.count), geometry);
    geometry.instanceCount = model.count;
    this.spheres = new Mesh(geometry, this.sphereMaterial);
    this.spheres.frustumCulled = false;
    this.opaque.add(this.spheres);

    this.drop(this.cell);
    this.cell = model.edges === null ? null : this.cellRods(model.edges);
    const mean = model.count === 0 ? 0.4 : model.radius.reduce((a, b) => a + b, 0) / model.count;
    this.compositeUniforms.uRadius.value = mean * 1.1;
  }

  private buildBonds(model: Model): void {
    if (this.bonds !== null) {
      this.opaque.remove(this.bonds);
      this.bonds.geometry.dispose();
      this.bonds = null;
    }
    const pairs = model.bonds.length / 2;
    if (pairs === 0) return;
    const tube = new CylinderGeometry(1, 1, 1, 14, 2, true);
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute("position", tube.getAttribute("position"));
    geometry.setIndex(tube.getIndex());
    const ends = [new Float32Array(3 * pairs), new Float32Array(3 * pairs), new Float32Array(3 * pairs), new Float32Array(3 * pairs)] as const;
    for (let b = 0; b < pairs; b += 1) {
      for (let end = 0; end < 2; end += 1) {
        const i = model.bonds[2 * b + end]!;
        ends[end]!.set(this.positions.subarray(3 * i, 3 * i + 3), 3 * b);
        ends[end + 2]!.set(model.colors.subarray(3 * i, 3 * i + 3), 3 * b);
      }
    }
    this.instanced("iStart", 3, ends[0], geometry);
    this.instanced("iEnd", 3, ends[1], geometry);
    this.instanced("iStartColor", 3, ends[2], geometry);
    this.instanced("iEndColor", 3, ends[3], geometry);
    geometry.instanceCount = pairs;
    this.bondMaterial.uniforms["uBondRadius"]!.value = model.unit === "bohr" ? 0.17 : 0.09;
    this.bonds = new Mesh(geometry, this.bondMaterial);
    this.bonds.frustumCulled = false;
    this.opaque.add(this.bonds);
  }

  private cellRods(edges: NonNullable<Model["edges"]>): Mesh<InstancedBufferGeometry, ShaderMaterial> {
    const corner = (bits: number) => [0, 1, 2].map((d) =>
      (bits & 1) * edges[0][d]! + ((bits >> 1) & 1) * edges[1][d]! + ((bits >> 2) & 1) * edges[2][d]!);
    const start: number[] = [];
    const end: number[] = [];
    for (let bits = 0; bits < 8; bits += 1) {
      for (const axis of [1, 2, 4]) {
        if ((bits & axis) !== 0) continue;
        start.push(...corner(bits));
        end.push(...corner(bits | axis));
      }
    }
    const rod = new CylinderGeometry(1, 1, 1, 6, 1, true);
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute("position", rod.getAttribute("position"));
    geometry.setIndex(rod.getIndex());
    this.instanced("iStart", 3, Float32Array.from(start), geometry);
    this.instanced("iEnd", 3, Float32Array.from(end), geometry);
    geometry.instanceCount = 12;
    this.cellMaterial.uniforms["uRodRadius"]!.value = this.radius * 0.0022;
    const mesh = new Mesh(geometry, this.cellMaterial);
    mesh.frustumCulled = false;
    this.over.add(mesh);
    return mesh;
  }

  private segments(points: number[], color: string, opacity: number): LineSegments {
    const geometry = new BufferGeometry().setAttribute("position", new BufferAttribute(Float32Array.from(points), 3));
    const material = new LineBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false });
    const lines = new LineSegments(geometry, material);
    lines.frustumCulled = false;
    this.over.add(lines);
    return lines;
  }

  private drop(object: LineSegments | Mesh<InstancedBufferGeometry, ShaderMaterial> | null): void {
    if (object === null) return;
    this.over.remove(object);
    object.geometry.dispose();
    // The rods share one material, which lives as long as the engine.
    if (object instanceof LineSegments) (object.material as LineBasicMaterial).dispose();
  }

  private uploadPositions(): void {
    const attribute = this.spheres?.geometry.getAttribute("iPosition") as InstancedBufferAttribute | undefined;
    if (attribute !== undefined) {
      (attribute.array as Float32Array).set(this.positions);
      attribute.needsUpdate = true;
    }
    this.drawMeasure();
  }

  private uploadMarks(): void {
    const attribute = this.spheres?.geometry.getAttribute("iMark") as InstancedBufferAttribute | undefined;
    if (attribute !== undefined) {
      const marks = attribute.array as Float32Array;
      marks.fill(0);
      for (const i of this.selected) marks[i] = 1;
      attribute.needsUpdate = true;
    }
    this.drawMeasure();
  }

  private drawMeasure(): void {
    this.drop(this.lines);
    this.lines = null;
    if (this.model === null || this.picked.length < 2) return;
    const points: number[] = [];
    // An angle is drawn from its middle atom.
    const pairs = this.picked.length === 2 ? [[this.picked[0]!, this.picked[1]!]] : [[this.picked[1]!, this.picked[0]!], [this.picked[1]!, this.picked[2]!]];
    for (const [a, b] of pairs) {
      // From both ends: across a periodic boundary each atom shows the way to the other's image.
      for (const [from, to] of [[a!, b!], [b!, a!]] as const) {
        const start = [0, 1, 2].map((d) => this.positions[3 * from + d]!);
        const step = separation(this.positions, from, to, this.model.box);
        points.push(...start, ...start.map((v, d) => v + step[d]!));
      }
    }
    this.lines = this.segments(points, "#FFD84D", 0.95);
  }

  dispose(): void {
    cancelAnimationFrame(this.request);
    this.request = -1;
    clearTimeout(this.idleTimer);
    this.canvas.removeEventListener("webglcontextlost", this.lost);
    this.setSurfaces([]);
    this.drop(this.cell);
    this.drop(this.lines);
    this.spheres?.geometry.dispose();
    this.bonds?.geometry.dispose();
    this.sphereMaterial.dispose();
    this.bondMaterial.dispose();
    this.cellMaterial.dispose();
    this.occlusionTarget.dispose();
    this.target.dispose();
    this.target.depthTexture?.dispose();
    this.renderer.dispose();
    // Browsers allow only a few contexts and free a discarded one late: give it back now.
    this.renderer.forceContextLoss();
  }
}
