/** The stage without WebGL: the same camera and picking, drawn on a 2D canvas, far atoms first. */
import { basis, type Camera, fitClear, type Insets, pan, project, ray, rotate, zoom } from "./camera.ts";
import { easeRange, type Range, scalarRange, writeColor } from "./colormap.ts";
import type { ColorMode, StageEngine } from "./engine.ts";
import { pickAtom, separation } from "./measure.ts";
import { extent, type Model, outline } from "./model.ts";

/** What the stage needs from a view; `StageEngine` and `FlatView` both offer it. */
export type StageView = Pick<
  StageEngine,
  | "canvas" | "camera" | "positions" | "model" | "range" | "frames" | "setSize" | "setVisible" | "setModel" | "fit" | "orbit"
  | "dolly" | "slide" | "touch" | "paint" | "mark" | "setSurfaces" | "setGivenSurfaces" | "setOptions" | "level" | "settle" | "setInsets" | "pick" | "invalidate" | "draw" | "capture" | "dispose"
>;

const css = (c: ArrayLike<number>, at: number, light: number) =>
  `rgb(${[0, 1, 2].map((d) => Math.round(Math.min(1, c[at + d]! * light) * 255)).join(",")})`;

export class FlatView implements StageView {
  readonly canvas: HTMLCanvasElement;
  camera: Camera = { yaw: 0.6, pitch: 0.32, distance: 10, target: [0, 0, 0] };
  positions = new Float32Array(0);
  model: Model | null = null;
  range: Range | null = null;
  private insets: Insets = { bottom: 0, side: 0 };
  frames = 0;
  private colors = new Float32Array(0);
  private selected = new Set<number>();
  private picked: readonly number[] = [];
  private size = { width: 1, height: 1, ratio: 1 };
  private fitted = 10;
  private request = 0;
  private visible = true;
  private readonly onDraw: () => void;

  constructor(canvas: HTMLCanvasElement, onDraw: () => void = () => {}) {
    this.canvas = canvas;
    this.onDraw = onDraw;
  }

  setSize(width: number, height: number, ratio: number): void {
    if (width < 1 || height < 1) return;
    this.size = { width, height, ratio };
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    this.draw();
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    if (visible) this.invalidate();
  }

  setModel(model: Model, mode: ColorMode): void {
    const same = this.model !== null && this.model.key === model.key;
    this.model = model;
    this.positions = model.positions.slice();
    if (!same) {
      this.range = null;
      this.selected = new Set();
      this.picked = [];
      this.fit();
    }
    this.paint(mode);
  }

  setInsets(insets: Insets): void {
    if (insets.bottom === this.insets.bottom && insets.side === this.insets.side) return;
    this.insets = insets;
    this.fit();
  }

  fit(): void {
    if (this.model === null) return;
    const { center } = extent(this.model);
    const { points, pad } = outline(this.model);
    this.camera = fitClear(center, points, pad, this.size.width, this.size.height, this.model.box === null ? 1.12 : 1, this.insets);
    this.fitted = this.camera.distance;
    this.invalidate();
  }

  orbit(yaw: number, pitch: number): void {
    rotate(this.camera, yaw, pitch);
    this.invalidate();
  }

  dolly(factor: number): void {
    zoom(this.camera, factor, this.fitted);
    this.invalidate();
  }

  slide(dx: number, dy: number): void {
    pan(this.camera, dx, dy, this.size.height);
    this.invalidate();
  }

  touch(): void {}

  paint(mode: ColorMode): void {
    const model = this.model;
    if (model === null) return;
    this.colors = model.colors.slice();
    if (mode === "scalar" && model.scalar !== null) {
      this.range = model.scalarRange ?? easeRange(this.range, scalarRange(model.scalar));
      const [low, high] = this.range;
      for (let i = 0; i < model.count; i += 1) writeColor((model.scalar[i]! - low) / (high - low), this.colors, 3 * i);
    }
    this.invalidate();
  }

  mark(selected: Iterable<number>, picked: readonly number[]): void {
    this.selected = new Set(selected);
    this.picked = picked;
    this.invalidate();
  }

  /** Surfaces, clouds and levels of detail need WebGL; the fallback shows the atoms and bonds. */
  setSurfaces(): void {}

  setGivenSurfaces(): void {}

  setOptions(): void {}

  settle(): void {
    this.draw();
  }

  readonly level = "fast";

  pick(px: number, py: number): number {
    if (this.model === null) return -1;
    const b = basis(this.camera);
    return pickAtom(b.eye, ray(b, this.size.width, this.size.height, px, py), this.positions, this.model.radius);
  }

  invalidate(): void {
    if (this.request !== 0 || !this.visible) return;
    this.request = requestAnimationFrame(() => {
      this.request = 0;
      this.draw();
    });
  }

  draw(): void {
    const model = this.model;
    const context = this.canvas.getContext("2d");
    if (model === null || context === null) return;
    const { width, height, ratio } = this.size;
    const b = basis(this.camera);
    const at = (i: number) => project(b, width, height, this.positions[3 * i]!, this.positions[3 * i + 1]!, this.positions[3 * i + 2]!);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.fillStyle = "#090c14";
    context.fillRect(0, 0, width, height);

    const line = (from: { x: number; y: number }, to: { x: number; y: number }, color: string, size: number) => {
      context.strokeStyle = color;
      context.lineWidth = size;
      context.beginPath();
      context.moveTo(from.x, from.y);
      context.lineTo(to.x, to.y);
      context.stroke();
    };
    if (model.edges !== null) {
      const corner = (bits: number) => {
        const p = [0, 1, 2].map((d) =>
          (bits & 1) * model.edges![0][d]! + ((bits >> 1) & 1) * model.edges![1][d]! + ((bits >> 2) & 1) * model.edges![2][d]!);
        return project(b, width, height, p[0]!, p[1]!, p[2]!);
      };
      for (let bits = 0; bits < 8; bits += 1) {
        for (const axis of [1, 2, 4]) if ((bits & axis) === 0) line(corner(bits), corner(bits | axis), "rgba(143,166,216,0.35)", 1);
      }
    }
    for (let k = 0; k < model.bonds.length; k += 2) {
      const i = model.bonds[k]!;
      const from = at(i);
      line(from, at(model.bonds[k + 1]!), "#7d869c", 0.18 * from.scale);
    }

    const spots = Array.from({ length: model.count }, (_, i) => ({ i, ...at(i) })).filter((s) => s.depth > 0);
    spots.sort((p, q) => q.depth - p.depth);
    for (const s of spots) {
      const r = model.radius[s.i]! * s.scale;
      const glow = context.createRadialGradient(s.x - r * 0.35, s.y - r * 0.4, r * 0.05, s.x, s.y, r);
      glow.addColorStop(0, css(this.colors, 3 * s.i, 1.45));
      glow.addColorStop(1, css(this.colors, 3 * s.i, 0.45));
      context.fillStyle = glow;
      context.beginPath();
      context.arc(s.x, s.y, r, 0, 2 * Math.PI);
      context.fill();
      if (this.selected.has(s.i)) {
        context.strokeStyle = "#FFD84D";
        context.lineWidth = 2;
        context.stroke();
      }
    }
    for (let k = 1; k < this.picked.length; k += 1) {
      const a = this.picked[this.picked.length === 3 ? 1 : 0]!;
      const to = this.picked[this.picked.length === 3 && k === 1 ? 0 : k]!;
      const step = separation(this.positions, a, to, model.straight ? null : model.box);
      const end = [0, 1, 2].map((d) => this.positions[3 * a + d]! + step[d]!);
      line(at(a), project(b, width, height, end[0]!, end[1]!, end[2]!), "#FFD84D", 1.5);
    }
    this.frames += 1;
    this.onDraw();
  }

  capture(): Promise<Blob> {
    this.draw();
    return new Promise((resolve, reject) => {
      this.canvas.toBlob((blob) => (blob === null ? reject(new Error("capture failed")) : resolve(blob)), "image/png");
    });
  }

  dispose(): void {
    cancelAnimationFrame(this.request);
    this.request = -1;
  }
}
