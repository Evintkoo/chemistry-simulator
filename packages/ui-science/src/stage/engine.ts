/** The 3D stage: it holds the state, the camera and the frame loop. React only hands it data. */
import type { Mesh as SurfaceMesh } from "@bstudio/contracts";
import {
  AddEquation, BufferAttribute, BufferGeometry, Color, CustomBlending, DoubleSide, GLSL3, type InstancedBufferAttribute,
  type InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor, PerspectiveCamera, RawShaderMaterial, Vector3,
  Vector2, Vector4, WebGLRenderer,
} from "three";
import { basis, type Camera, fitClear, FOV, type Insets, pan, rotate, zoom } from "./camera.ts";
import { Cloud } from "./cloud.ts";
import { easeRange, type Range, scalarRange, writeColor } from "./colormap.ts";
import { bondGeometry, sphereGeometry } from "./geometry.ts";
import { albedoFor, LIGHT, material, type Material } from "./look.ts";
import { pickAtom, separation } from "./measure.ts";
import { openness } from "./openness.ts";
import { extent, type Model, outline } from "./model.ts";
import { frameInterval, glideTime, moveAtoms, planMotion } from "./motion.ts";
import { MAX_FLOOR_BALLS, Pipeline } from "./pipeline.ts";
import { MAX_TRACED } from "./tracer.ts";
import { createGovernor, type Level, startLevel } from "./quality.ts";
import { Ribbons, type Segment } from "./ribbons.ts";
import {
  BOND_FRAGMENT, BOND_SHADOW_FRAGMENT, BOND_VERTEX, SPHERE_FRAGMENT, SPHERE_SHADOW_FRAGMENT, SPHERE_VERTEX,
  SURFACE_FRAGMENT, SURFACE_VERTEX,
} from "./shaders.ts";
import { fastAtoms, TRAIL_STATES, trailSegments } from "./trails.ts";

export type Surface = { readonly mesh: SurfaceMesh; readonly color: string; readonly opacity: number };
export type ColorMode = "species" | "scalar";
export type ViewOptions = {
  /** How the field of a molecule is shown. */
  cloud: "cloud" | "surfaces";
  /** Space filling atoms, or small ones to look inside. */
  atoms: "filled" | "small";
  floor: boolean;
  trails: boolean;
  quality: "auto" | Level;
};
export const DEFAULT_OPTIONS: ViewOptions = { cloud: "cloud", atoms: "filled", floor: true, trails: false, quality: "auto" };

const IDLE_AFTER_MS = 6000;
/** A picture that stands still is gathered from this many frames. */
const SAMPLES = 96;
/** A saved picture is not waited for longer than this. */
const SETTLE_MS = 1500;
const ORBIT_RADIANS_PER_MS = 0.00005;

export type EngineOptions = {
  /** Called after each drawn frame, to move labels. */
  onDraw?(): void;
  onLost?(): void;
  /** Slow turning while nobody touches the view. */
  idleOrbit?: boolean;
};

const albedos = new Map<string, readonly [number, number, number]>();
function albedo(r: number, g: number, b: number, m: Material): readonly [number, number, number] {
  const key = `${r},${g},${b},${m.roughness},${m.metalness}`;
  let found = albedos.get(key);
  if (found === undefined) albedos.set(key, (found = albedoFor([r, g, b], m)));
  return found;
}

/** The albedos of the colormap in 128 steps, so that thousands of atoms can be recolored each frame. */
let ramp: Float32Array | null = null;
function rampAlbedos(): Float32Array {
  if (ramp !== null) return ramp;
  const color = new Float32Array(3);
  ramp = new Float32Array(3 * 128);
  for (let i = 0; i < 128; i += 1) {
    writeColor(i / 127, color, 0);
    ramp.set(albedoFor([color[0]!, color[1]!, color[2]!], material(0)), 3 * i);
  }
  return ramp;
}

type Instanced = Mesh<InstancedBufferGeometry, RawShaderMaterial>;

/** The eight corners of the box around the surfaces. */
function surfaceCorners(surfaces: readonly Surface[]): number[] {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (const { mesh } of surfaces) {
    mesh.positions.forEach((v, i) => {
      low[i % 3] = Math.min(low[i % 3]!, v);
      high[i % 3] = Math.max(high[i % 3]!, v);
    });
  }
  if (low[0] === Infinity) return [];
  return Array.from({ length: 8 }, (_, bits) => [0, 1, 2].map((d) => ((bits >> d) & 1 ? high[d]! : low[d]!))).flat();
}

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
  private readonly pipeline: Pipeline;
  private readonly three = new PerspectiveCamera(FOV, 1, 0.1, 1000);
  private readonly governor = createGovernor("high");
  private readonly materials;
  private readonly cloud: Cloud;
  private readonly cell: Ribbons;
  private readonly trail: Ribbons;
  private readonly lines: Ribbons;
  private view: ViewOptions = DEFAULT_OPTIONS;
  private spheres: [Instanced, Instanced] | null = null;
  private bonds: [Instanced, Instanced] | null = null;
  private surfaces: Mesh<BufferGeometry, RawShaderMaterial>[] = [];
  private history: Float32Array[] = [];
  private fast: number[] = [];
  private from = new Float32Array(0);
  private delta = new Float32Array(0);
  private movedAt = 0;
  private shadedAt = 0;
  private mode: ColorMode = "species";
  /** Radii as drawn. */
  private radii = new Float32Array(0);
  private samples = 0;
  /** New atoms or colors: what was gathered is only partly right. */
  private changed = false;
  /** Where the atoms were in the last picture. */
  private drawn = new Float32Array(0);
  /** The atoms or their colors changed since the tracer saw them. */
  private stale = true;
  private seenView = "";
  private given: readonly Surface[] = [];
  private insets: Insets = { bottom: 0, side: 0 };
  private duration = 0;
  private interval = 0;
  private arrivedAt = 0;
  private fitted = 10;
  private radius = 1;
  private center = new Vector3();
  private size = { width: 1, height: 1, ratio: 1 };
  private selected = new Set<number>();
  private picked: readonly number[] = [];
  private request = 0;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private touchedAt = performance.now();
  private lastDraw = 0;
  private visible = true;
  private readonly calm = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  /** Graphics drawn by the processor, as in headless browsers: rays and a turning view cost too much there. */
  private readonly software: boolean;

  /** Throws when WebGL2 with float render targets is not available. */
  constructor(canvas: HTMLCanvasElement, options: EngineOptions = {}) {
    this.canvas = canvas;
    this.options = options;
    // Asked of a canvas of its own first: three.js writes errors to the console when it gets no context.
    const probe = document.createElement("canvas").getContext("webgl2");
    if (probe === null) throw new Error("WebGL2 is not available");
    probe.getExtension("WEBGL_lose_context")!.loseContext();
    this.renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, powerPreference: "high-performance" });
    this.renderer.autoClear = false;
    if (!this.renderer.extensions.has("EXT_color_buffer_float")) {
      this.renderer.dispose();
      throw new Error("float render targets are not supported");
    }
    const gl = this.renderer.getContext();
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    this.software = info !== null && /swiftshader|llvmpipe|softpipe|software/i.test(String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)));
    this.pipeline = new Pipeline(this.renderer);
    const raw = (vertexShader: string, fragmentShader: string, uniforms = {}) =>
      new RawShaderMaterial({ glslVersion: GLSL3, vertexShader, fragmentShader, uniforms });
    const bondRadius = { value: 0.2 };
    this.materials = {
      sphere: raw(SPHERE_VERTEX, SPHERE_FRAGMENT),
      sphereShadow: raw(SPHERE_VERTEX, SPHERE_SHADOW_FRAGMENT),
      bond: raw(BOND_VERTEX, BOND_FRAGMENT, { uBondRadius: bondRadius }),
      bondShadow: raw(BOND_VERTEX, BOND_SHADOW_FRAGMENT, { uBondRadius: bondRadius }),
    };
    const shared = { size: this.pipeline.size, fog: this.pipeline.fog };
    this.cloud = new Cloud(this.pipeline.cloud);
    this.cell = new Ribbons(this.pipeline.over, shared, { color: [0.2, 0.28, 0.52], depthTest: true, fade: 0.92 });
    this.trail = new Ribbons(this.pipeline.over, shared, { color: [0.75, 0.85, 1.0], depthTest: true, fade: 0.5 });
    this.lines = new Ribbons(this.pipeline.over, shared, { color: [1.2, 0.75, 0.08], depthTest: false, fade: 0 });
    canvas.addEventListener("webglcontextlost", this.lost);
  }

  private readonly lost = (e: Event) => {
    e.preventDefault();
    this.options.onLost?.();
  };

  /** The level of detail now in use. */
  get level(): Level {
    if (this.view.quality !== "auto") return this.view.quality;
    return this.software ? "fast" : this.governor.level;
  }

  setOptions(view: ViewOptions): void {
    const resized = view.atoms !== this.view.atoms;
    this.view = view;
    this.resize();
    if (resized && this.model !== null) {
      this.scaleRadii(this.model);
      this.buildAtoms(this.model);
      this.buildBonds(this.model);
      this.paint(this.mode);
      this.uploadMarks();
      this.shadeCrowd(this.model, performance.now(), true);
    }
    this.samples = 0;
    this.applyField();
    this.applyFloor();
    this.drawTrails();
    this.invalidate();
  }

  setSize(width: number, height: number, ratio: number): void {
    if (width < 1 || height < 1) return;
    this.size = { width, height, ratio };
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.three.aspect = width / height;
    this.resize();
    this.invalidate();
  }

  private resize(): void {
    const { width, height, ratio } = this.size;
    this.pipeline.level = this.level;
    // The processor draws a coarser picture, which is then stretched.
    this.pipeline.setSize(width, height, this.software && this.view.quality === "auto" ? 0.55 : ratio);
    const scale = this.pipeline.size.value.x / width;
    this.cell.width = 0.6 * scale;
    this.trail.width = 2.2 * scale;
    this.lines.width = 1.8 * scale;
  }

  private scaleRadii(model: Model): void {
    const scale = this.view.atoms === "filled" ? model.fill : 1;
    this.radii = model.radius.map((r) => r * scale);
  }

  /** Where panels lie over the view; the next fit keeps the subject clear of them. */
  setInsets(insets: Insets): void {
    if (insets.bottom === this.insets.bottom && insets.side === this.insets.side) return;
    this.insets = insets;
    this.fit();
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
      this.history = [];
      this.selected = new Set();
      this.picked = [];
      this.governor.reset(startLevel(model.count, this.size.width * this.size.height));
      this.resize();
      this.scaleRadii(model);
      this.fit();
      this.buildAtoms(model);
    } else if (model.radius.some((r, i) => r !== previous.radius[i])) {
      // An edit changed what an atom is: the same place, another size.
      this.scaleRadii(model);
      this.buildAtoms(model);
      this.uploadMarks();
      this.from = model.positions.slice();
      this.delta = new Float32Array(model.positions.length);
      this.positions = model.positions.slice();
      this.duration = 0;
    } else if (model.positions !== previous.positions) {
      this.history = [...this.history.slice(1 - TRAIL_STATES), previous.positions.slice()];
      this.from = this.positions.slice();
      const gap = now - this.arrivedAt;
      this.interval = frameInterval(this.interval, gap);
      planMotion(this.from, model.positions, this.delta, model.free ? null : model.box);
      this.duration = this.calm ? 0 : glideTime(this.interval, gap);
      this.movedAt = now;
      moveAtoms(this.from, this.delta, this.duration === 0 ? 1 : 0, this.positions, model.free ? null : model.box);
    }
    this.stale = true;
    this.arrivedAt = now;
    this.changed = true;
    this.fast = fastAtoms(model.count, model.scalarName === "speed" ? model.scalar : null);
    this.buildBonds(model);
    this.paint(mode);
    this.uploadPositions();
    this.shadeCrowd(model, now, !same);
    this.applyField(now);
    this.invalidate();
  }

  /** Puts the camera back to the view that shows everything. */
  fit(): void {
    if (this.model === null) return;
    const { center, radius } = extent(this.model);
    let { points, pad } = outline(this.model);
    if (this.model.box !== null) pad.fill(this.radii.reduce((a, b) => Math.max(a, b), 0) * 0.6);
    // Surfaces that came with the system must fit in the picture as well.
    if (this.given.length > 0) {
      const corners = surfaceCorners(this.given);
      points = Float32Array.of(...points, ...corners);
      pad = Float32Array.of(...pad, ...new Array<number>(corners.length / 3).fill(0));
    }
    this.radius = radius;
    this.center.set(...center);
    this.camera = fitClear(center, points, pad, this.size.width, this.size.height, this.model.box === null ? 1.12 : 1.08, this.insets);
    this.fitted = this.camera.distance;
    this.applyFloor();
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
    this.mode = mode;
    this.stale = true;
    this.samples = 0;
    const model = this.model;
    const attribute = this.spheres?.[0].geometry.getAttribute("iColor") as InstancedBufferAttribute | undefined;
    if (model === null || attribute === undefined) return;
    const colors = attribute.array as Float32Array;
    if (mode === "scalar" && model.scalar !== null) {
      this.range = model.scalarRange ?? easeRange(this.range, scalarRange(model.scalar));
      const [low, high] = this.range;
      const table = rampAlbedos();
      for (let i = 0; i < model.count; i += 1) {
        const t = (model.scalar[i]! - low) / (high - low);
        const at = 3 * Math.round(127 * Math.min(Math.max(Number.isFinite(t) ? t : 0, 0), 1));
        colors[3 * i] = table[at]!;
        colors[3 * i + 1] = table[at + 1]!;
        colors[3 * i + 2] = table[at + 2]!;
      }
    } else {
      const c = model.colors;
      for (let i = 0; i < model.count; i += 1) {
        const m = { roughness: model.material[2 * i]!, metalness: model.material[2 * i + 1]! };
        colors.set(albedo(c[3 * i]!, c[3 * i + 1]!, c[3 * i + 2]!, m), 3 * i);
      }
    }
    attribute.needsUpdate = true;
    this.buildBonds(model);
    this.invalidate();
  }

  /** `selected` are atom indices to light up; `picked` are joined by measuring lines. */
  mark(selected: Iterable<number>, picked: readonly number[]): void {
    this.selected = new Set(selected);
    this.picked = picked;
    this.uploadMarks();
    this.invalidate();
  }

  /** Surfaces computed elsewhere, shown with the atoms; the first ones frame the view anew. */
  setGivenSurfaces(surfaces: readonly Surface[]): void {
    const first = this.given.length === 0 && surfaces.length > 0;
    this.given = surfaces;
    this.setSurfaces(surfaces);
    if (first) this.fit();
  }

  setSurfaces(surfaces: readonly Surface[]): void {
    while (this.surfaces.length > surfaces.length) {
      const extra = this.surfaces.pop()!;
      this.pipeline.over.remove(extra);
      extra.geometry.dispose();
      extra.material.dispose();
    }
    surfaces.forEach(({ mesh, color, opacity }, i) => {
      let shown = this.surfaces[i];
      if (shown === undefined) {
        shown = new Mesh(new BufferGeometry(), new RawShaderMaterial({
          glslVersion: GLSL3, vertexShader: SURFACE_VERTEX, fragmentShader: SURFACE_FRAGMENT,
          uniforms: { uColor: { value: new Color() }, uOpacity: { value: 1 } },
          transparent: true, depthWrite: false, side: DoubleSide,
          blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
        }));
        shown.frustumCulled = false;
        this.surfaces.push(shown);
        this.pipeline.over.add(shown);
      }
      // The same object, new shape.
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new BufferAttribute(mesh.positions, 3));
      geometry.setAttribute("normal", new BufferAttribute(mesh.normals, 3));
      geometry.setIndex(new BufferAttribute(mesh.indices, 1));
      shown.geometry.dispose();
      shown.geometry = geometry;
      (shown.material.uniforms["uColor"]!.value as Color).setStyle(color);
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
    const direction = new Vector3((px / this.size.width) * 2 - 1, 1 - (py / this.size.height) * 2, 0.5)
      .unproject(this.three).sub(this.three.position).normalize();
    return pickAtom(b.eye, [direction.x, direction.y, direction.z], this.positions, this.radii);
  }

  invalidate(): void {
    if (this.request === 0 && this.visible) this.request = requestAnimationFrame(this.tick);
  }

  /** Moves the atoms to where they are at `now`; true while they are still on the way. */
  private advance(now: number): boolean {
    if (this.duration === 0 || this.model === null) return false;
    // Never before the start: a frame's timestamp can be older than the state it draws.
    const t = Math.min(Math.max((now - this.movedAt) / this.duration, 0), 1);
    moveAtoms(this.from, this.delta, t, this.positions, this.model.free ? null : this.model.box);
    this.uploadPositions();
    if (t === 1) this.duration = 0;
    return t < 1;
  }

  private readonly tick = () => {
    this.request = 0;
    if (this.model === null) return;
    // The same clock as `setModel`.
    const now = performance.now();
    const moving = this.advance(now);
    const fading = this.cloud.advance(now);
    let again = moving || fading;
    const orbiting = this.options.idleOrbit !== false && !this.software && !this.calm && this.selected.size === 0;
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
    // Only frames of one animation say something about speed.
    if (this.view.quality === "auto" && now - this.lastDraw < 250) {
      const before = this.governor.level;
      if (this.governor.frame(now - this.lastDraw) !== before) this.resize();
    }
    this.draw();
    this.lastDraw = now;
    // A traced picture that stands still gets better for a while.
    if (again || (this.traced && this.samples < SAMPLES)) this.invalidate();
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

  private get traced(): boolean {
    return this.model !== null && this.model.count <= MAX_TRACED && this.level !== "fast";
  }

  /** Hands the tracer the atoms and bonds as they are drawn. */
  private feed(model: Model): void {
    const attribute = (name: string) => this.spheres![0].geometry.getAttribute(name).array as Float32Array;
    const colors = attribute("iColor");
    const radius = model.bonds.length === 0 ? 0 : (this.materials.bond.uniforms["uBondRadius"]!.value as number);
    const capsules = Array.from({ length: model.bonds.length / 2 }, (_, b) => {
      const i = model.bonds[2 * b]!;
      return {
        from: this.positions.subarray(3 * i, 3 * i + 3),
        to: this.positions.subarray(3 * model.bonds[2 * b + 1]!, 3 * model.bonds[2 * b + 1]! + 3),
        radius, color: colors.subarray(3 * i, 3 * i + 3),
      };
    });
    this.pipeline.setSpheres({ positions: this.positions, radius: this.radii, albedo: colors, open: model.box === null ? null : attribute("iOpen"), capsules });
    this.stale = false;
  }

  /** Draws the current state now. */
  draw(frozen = false): void {
    if (this.model === null) return;
    this.aim();
    this.follow();
    const traced = this.traced && this.spheres !== null;
    if (traced && this.stale) this.feed(this.model);
    const view = `${this.three.matrixWorld.elements.join()}|${this.size.width}x${this.size.height}`;
    const turned = view !== this.seenView;
    this.seenView = view;
    const moving = !frozen && (turned || this.changed || this.duration !== 0);
    this.changed = false;
    // Moving pictures keep a little of the past; still ones average everything since they stopped.
    this.samples = moving ? 1 : Math.min(this.samples + 1, SAMPLES);
    const d = this.camera.distance;
    this.pipeline.fog.value.set(d - this.radius * 0.3, d + this.radius * 1.4);
    const light = new Vector3(...(LIGHT.key as [number, number, number])).applyQuaternion(this.three.quaternion);
    this.pipeline.render(this.three, {
      center: this.center,
      radius: this.radius + (this.model.box === null ? 1.5 : 0),
      light,
      cloud: this.cloud.shown,
      // Sharp everywhere while something is picked or measured.
      trace: traced ? { weight: moving ? 0.12 : this.samples === 1 ? 1 : 0, samples: this.samples } : null,
      focus: this.selected.size === 0 ? { distance: d - this.radius * 0.3, range: this.radius * 0.4 } : null,
    });
    this.frames += 1;
    this.options.onDraw?.();
  }

  /** Draws the picture and, where it is traced, gathers it until it is clean. */
  settle(frames = SAMPLES): void {
    this.draw();
    if (!this.traced) return;
    this.samples = 0;
    this.pipeline.restart();
    const gl = this.renderer.getContext();
    const pixel = new Uint8Array(4);
    const start = performance.now();
    for (let i = 0; i < frames; i += 1) {
      this.draw(true);
      // Reading a pixel waits for the graphics, so that slow ones are not asked for more than they can give.
      if (i % 4 === 3) {
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        if (performance.now() - start > SETTLE_MS) break;
      }
    }
  }

  /** A PNG of the current view. Drawn and read in one task, so no drawing buffer has to be kept. */
  capture(): Promise<Blob> {
    // A picture shows the state itself, not a point on the way to it; also while the loop rests.
    this.advance(this.movedAt + this.duration);
    this.settle(48);
    return new Promise((resolve, reject) => {
      this.canvas.toBlob((blob) => (blob === null ? reject(new Error("capture failed")) : resolve(blob)), "image/png");
    });
  }

  private pair(geometry: InstancedBufferGeometry, look: RawShaderMaterial, shadow: RawShaderMaterial): [Instanced, Instanced] {
    const meshes: [Instanced, Instanced] = [new Mesh(geometry, look), new Mesh(geometry, shadow)];
    for (const mesh of meshes) mesh.frustumCulled = false;
    this.pipeline.solid.add(meshes[0]);
    this.pipeline.shadowCasters.add(meshes[1]);
    return meshes;
  }

  private drop(pair: [Instanced, Instanced] | null): void {
    if (pair === null) return;
    this.pipeline.solid.remove(pair[0]);
    this.pipeline.shadowCasters.remove(pair[1]);
    pair[0].geometry.dispose();
  }

  private buildAtoms(model: Model): void {
    this.drop(this.spheres);
    const geometry = sphereGeometry(model.count, {
      positions: this.positions.slice(), colors: model.colors.slice(), radius: this.radii.slice(), material: model.material.slice(),
    });
    this.spheres = this.pair(geometry, this.materials.sphere, this.materials.sphereShadow);

    const segments: Segment[] = [];
    if (model.edges !== null) {
      const corner = (bits: number) => [0, 1, 2].map((d) =>
        (bits & 1) * model.edges![0][d]! + ((bits >> 1) & 1) * model.edges![1][d]! + ((bits >> 2) & 1) * model.edges![2][d]!);
      for (let bits = 0; bits < 8; bits += 1) {
        for (const axis of [1, 2, 4]) {
          if ((bits & axis) === 0) segments.push({ from: corner(bits), to: corner(bits | axis), alpha: [0.6, 0.6] });
        }
      }
    }
    this.cell.set(segments);
    let mean = 0;
    for (const r of this.radii) mean += r / Math.max(model.count, 1);
    this.pipeline.light["uRadius"]!.value = mean || 0.4;
  }

  private buildBonds(model: Model): void {
    this.drop(this.bonds);
    this.bonds = null;
    const pairs = model.bonds.length / 2;
    const colors = this.spheres?.[0].geometry.getAttribute("iColor")?.array as Float32Array | undefined;
    if (pairs === 0 || colors === undefined) return;
    const make = (size: number) => new Float32Array(size * pairs);
    const data = { iStart: make(3), iEnd: make(3), iStartColor: make(3), iEndColor: make(3), iStartBall: make(4), iEndBall: make(4) };
    for (let b = 0; b < pairs; b += 1) {
      for (const [end, i] of [["Start", model.bonds[2 * b]!], ["End", model.bonds[2 * b + 1]!]] as const) {
        data[`i${end}`].set(this.positions.subarray(3 * i, 3 * i + 3), 3 * b);
        data[`i${end}Color`].set(colors.subarray(3 * i, 3 * i + 3), 3 * b);
        data[`i${end}Ball`].set([this.radii[i]!, model.material[2 * i]!, model.material[2 * i + 1]!, 0], 4 * b);
      }
    }
    const sized = Object.fromEntries(Object.entries(data).map(([name, array]) => [name, [array, array.length / pairs]])) as
      Record<string, [Float32Array, number]>;
    this.materials.bond.uniforms["uBondRadius"]!.value = model.unit === "bohr" ? 0.11 : 0.058;
    this.bonds = this.pair(bondGeometry(pairs, sized), this.materials.bond, this.materials.bondShadow);
  }

  private applyField(now = performance.now()): void {
    const field = this.model?.field ?? null;
    this.cloud.set(this.view.cloud === "cloud" ? field : null, now, this.calm);
    if (this.given.length === 0 && (this.view.cloud === "cloud" || field === null)) this.setSurfaces([]);
  }

  /** A faint floor under a molecule, with its shadow and reflection. */
  private applyFloor(): void {
    const model = this.model;
    const light = this.pipeline.light;
    const molecule = model !== null && model.box === null && (model.unit === "bohr" || model.unit === "angstrom")
      && model.count > 0 && model.count <= MAX_FLOOR_BALLS;
    const footprint = light["uFootprint"]!.value as Vector2;
    footprint.set(0, 0);
    light["uFloor"]!.value = (molecule || model?.box != null) && this.view.floor ? 1 : 0;
    if (model?.box != null) {
      // The box stands a little above the floor.
      footprint.set(model.box[0] / 2, model.box[2] / 2);
      light["uBallCount"]!.value = 0;
      light["uFloorY"]!.value = -0.1 * model.box[1];
      (light["uFloorCenter"]!.value as Vector3).copy(this.center);
      light["uFloorExtent"]!.value = this.radius * 2;
      return;
    }
    if (!molecule) return;
    let lowest = Infinity;
    for (let i = 0; i < model.count; i += 1) {
      lowest = Math.min(lowest, this.positions[3 * i + 1]! - this.radii[i]!);
      (light["uBalls"]!.value as Vector4[])[i]!.set(this.positions[3 * i]!, this.positions[3 * i + 1]!, this.positions[3 * i + 2]!, this.radii[i]!);
      const [r, g, b] = [0, 1, 2].map((d) => model.colors[3 * i + d]! ** 2.2);
      (light["uBallColors"]!.value as Vector3[])[i]!.set(r!, g!, b!);
    }
    light["uBallCount"]!.value = model.count;
    // Below the electron cloud, which reaches about 2 bohr beyond the atoms.
    light["uFloorY"]!.value = lowest - (model.unit === "bohr" ? 2.2 : 1.2);
    (light["uFloorCenter"]!.value as Vector3).copy(this.center);
    light["uFloorExtent"]!.value = this.radius * 2.4;
  }

  /** Darkens the inside of a crowd. Large ones are looked at a few times a second, which is enough. */
  private shadeCrowd(model: Model, now: number, fresh: boolean): void {
    const attribute = this.spheres?.[0].geometry.getAttribute("iOpen") as InstancedBufferAttribute | undefined;
    if (attribute === undefined || model.box === null) return;
    if (!fresh && model.count > 2000 && now - this.shadedAt < 250) return;
    this.shadedAt = now;
    const open = attribute.array as Float32Array;
    const before = open.slice();
    openness(model.positions, this.radii, open);
    // Ease towards the new value: a jump from state to state would flicker.
    if (!fresh) for (let i = 0; i < open.length; i += 1) open[i] = before[i]! + (open[i]! - before[i]!) * 0.3;
    attribute.needsUpdate = true;
  }

  /** Tells the shaders how far each atom came since the last picture, so that its light can follow. */
  private follow(): void {
    // Drawn only with a model, whose atoms are built.
    const attribute = this.spheres![0].geometry.getAttribute("iMotion") as InstancedBufferAttribute;
    const motion = attribute.array as Float32Array;
    const known = this.drawn.length === this.positions.length;
    for (let i = 0; i < motion.length; i += 1) {
      const step = known ? this.positions[i]! - this.drawn[i]! : 0;
      // A jump across the cell is not a path to follow.
      motion[i] = Math.abs(step) > 1 ? 1e4 : step;
    }
    this.drawn = this.positions.slice();
    attribute.needsUpdate = true;
  }

  private uploadPositions(): void {
    // The rays must meet the atoms where they are drawn now.
    this.stale = true;
    // Positions move only once a model is set, and its atoms are built by then.
    const attribute = this.spheres![0].geometry.getAttribute("iPosition") as InstancedBufferAttribute;
    (attribute.array as Float32Array).set(this.positions);
    attribute.needsUpdate = true;
    this.drawTrails();
    this.drawMeasure();
  }

  private drawTrails(): void {
    this.trail.set(this.view.trails && this.model !== null ? trailSegments(this.history, this.positions, this.fast) : []);
  }

  private uploadMarks(): void {
    const attribute = this.spheres?.[0].geometry.getAttribute("iMark") as InstancedBufferAttribute | undefined;
    if (attribute !== undefined) {
      const marks = attribute.array as Float32Array;
      marks.fill(0);
      for (const i of this.selected) marks[i] = 1;
      attribute.needsUpdate = true;
    }
    this.drawMeasure();
  }

  private drawMeasure(): void {
    const segments: Segment[] = [];
    if (this.model !== null && this.picked.length >= 2) {
      // An angle is drawn from its middle atom.
      const [first, second, third] = this.picked;
      const pairs = third === undefined ? [[first!, second!]] : [[second!, first!], [second!, third]];
      for (const [a, b] of pairs) {
        // From both ends: across a periodic boundary each atom shows the way to the other's image.
        for (const [from, to] of [[a!, b!], [b!, a!]] as const) {
          const start = [0, 1, 2].map((d) => this.positions[3 * from + d]!);
          const step = separation(this.positions, from, to, this.model.straight ? null : this.model.box);
          segments.push({ from: start, to: start.map((v, d) => v + step[d]!), alpha: [1, 1] });
        }
      }
    }
    this.lines.set(segments);
  }

  dispose(): void {
    cancelAnimationFrame(this.request);
    this.request = -1;
    clearTimeout(this.idleTimer);
    this.canvas.removeEventListener("webglcontextlost", this.lost);
    this.setSurfaces([]);
    this.drop(this.spheres);
    this.drop(this.bonds);
    this.cell.dispose();
    this.trail.dispose();
    this.lines.dispose();
    this.cloud.dispose();
    for (const m of Object.values(this.materials)) m.dispose();
    this.pipeline.dispose();
    this.renderer.dispose();
    // Browsers allow only a few contexts and free a discarded one late: give it back now.
    this.renderer.forceContextLoss();
  }
}
