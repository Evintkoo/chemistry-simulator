import { afterEach, expect, it } from "vitest";
import { FOV } from "./camera.ts";
import { hexRgb, STOPS } from "./colormap.ts";
import { DEFAULT_OPTIONS, StageEngine } from "./engine.ts";
import { toModel } from "./model.ts";
import { liquidData, waterData } from "./testdata/data.ts";

const made: { engine: StageEngine; canvas: HTMLCanvasElement }[] = [];
afterEach(() => {
  for (const { engine, canvas } of made.splice(0)) {
    engine.dispose();
    canvas.remove();
  }
});

function start() {
  const canvas = document.body.appendChild(document.createElement("canvas"));
  const engine = new StageEngine(canvas, { idleOrbit: false });
  engine.setSize(400, 300, 1);
  made.push({ engine, canvas });
  return engine;
}

it("compiles its shaders and picks the atom in the middle", () => {
  const engine = start();
  engine.setModel(toModel(waterData), "species");
  engine.draw();
  const gl = engine.canvas.getContext("webgl2")!;
  expect(gl.getError()).toBe(gl.NO_ERROR);
  const [x, y, z] = engine.positions;
  engine.camera.target = [x!, y!, z!];
  expect(engine.pick(200, 150)).toBe(0);
  expect(engine.pick(2, 2)).toBe(-1);
});

it("glides between states and draws only on demand", async () => {
  const engine = start();
  engine.setModel(toModel(liquidData(0)), "scalar", performance.now() - 200);
  engine.setModel(toModel(liquidData(1)), "scalar");
  const target = toModel(liquidData(1)).positions;
  // Frames come slowly on a loaded machine.
  await expect.poll(() => Math.abs(engine.positions[0]! - target[0]!), { timeout: 10_000 }).toBeLessThan(1e-6);
  // A traced picture is gathered over a number of frames first; then the drawing stops.
  let frames = 0;
  await expect.poll(async () => {
    frames = engine.frames;
    await new Promise((resolve) => setTimeout(resolve, 500));
    return engine.frames - frames;
  }, { timeout: 30_000 }).toBe(0);
});

// The legend must say what one sees: the middle of a lit, open atom shows its stop of the ramp.
it("draws each speed in the color the legend gives it", async () => {
  const engine = start();
  const spacing = 2.5;
  const positions = new Float32Array(3 * STOPS.length);
  STOPS.forEach((_, i) => positions.set([(i - 2) * spacing, 0, 0], 3 * i));
  engine.setModel(toModel({ kind: "trajectory", positions, cell: null, scalar: Float32Array.of(0, 1, 2, 3, 4), scalarName: "speed" }), "scalar");
  engine.range = [0, 4];
  engine.paint("scalar");
  engine.camera = { yaw: 0, pitch: 0, distance: 30, target: [0, 0, 0] };
  const picture = await createImageBitmap(await engine.capture());
  const context = new OffscreenCanvas(picture.width, picture.height).getContext("2d")!;
  context.drawImage(picture, 0, 0);
  const off = STOPS.map((stop, i) => {
    const x = 200 + ((((i - 2) * spacing) / 30 / Math.tan((FOV * Math.PI) / 360)) * 300) / 2;
    const pixel = context.getImageData(Math.round(x), 150, 1, 1).data;
    return Math.max(...hexRgb(stop).map((c, d) => Math.abs(c * 255 - pixel[d]!)));
  });
  expect(Math.max(...off), `off by ${off.map(Math.round).join(", ")} of 255`).toBeLessThanOrEqual(24);
});

// Automatic quality leaves software graphics with the rasteriser; chosen by hand the rays still run.
it("traces the light without GL errors when high quality is chosen", async () => {
  const engine = start();
  engine.setSize(96, 64, 1);
  engine.setModel(toModel(waterData), "species");
  engine.setOptions({ ...DEFAULT_OPTIONS, quality: "high" });
  expect(engine.level).toBe("high");
  const picture = await engine.capture();
  expect(picture.size).toBeGreaterThan(100);
  const gl = engine.canvas.getContext("webgl2")!;
  expect(gl.getError()).toBe(gl.NO_ERROR);
}, 90_000);

it("uses a given color range as it is, not the eased one", () => {
  const engine = start();
  const data = liquidData(0);
  if (data.kind !== "frame") throw new Error("expected a frame");
  const positions = data.frame.arrays["positions"]!;
  const trajectory = { kind: "trajectory" as const, positions, cell: null, scalar: data.frame.arrays["scalar"]!, scalarName: "speed" as const };
  engine.setModel(toModel({ ...trajectory, scalarRange: [0, 9] }), "scalar");
  expect(engine.range).toEqual([0, 9]);
  engine.setModel(toModel({ ...trajectory, scalarRange: [1, 2] }), "scalar");
  expect(engine.range).toEqual([1, 2]);
});

it("refuses a browser without WebGL2 before three.js is asked, which would write errors to the console", () => {
  const real = HTMLCanvasElement.prototype.getContext;
  const errors: unknown[] = [];
  const log = console.error;
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof real;
  console.error = (...args: unknown[]) => void errors.push(args);
  try {
    expect(() => new StageEngine(document.createElement("canvas"))).toThrow("WebGL2 is not available");
  } finally {
    HTMLCanvasElement.prototype.getContext = real;
    console.error = log;
  }
  expect(errors).toEqual([]);
});
