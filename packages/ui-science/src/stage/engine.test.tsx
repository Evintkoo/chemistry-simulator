import { afterEach, expect, it } from "vitest";
import { cdp } from "vitest/browser";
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
  // A picture this small gathers enough to be smoothed in a single pass.
  engine.setSize(8, 8, 1);
  engine.settle(64);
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

const calmly = (value: string) => (cdp() as unknown as { send(m: string, p: object): Promise<unknown> })
  .send("Emulation.setEmulatedMedia", { features: value ? [{ name: "prefers-reduced-motion", value }] : [] });

const ring = (count: number, shift = 0) => ({
  kind: "structure" as const, unit: "sigma", cell: [[20, 0, 0], [0, 20, 0], [0, 0, 20]] as [[number, number, number], [number, number, number], [number, number, number]],
  atoms: Array.from({ length: count }, (_, i) => ({ id: i + 1, species: "Ar", colorIndex: 0, radius: 0.4,
    position: [(i % 10) + shift, Math.floor(i / 10) % 10, Math.floor(i / 100)] as [number, number, number] })),
});

it("takes calls before it has a model, a size or a surface with a point", () => {
  const engine = start();
  engine.setSize(0, 10, 1);
  engine.paint("scalar");
  engine.mark([0], []);
  engine.draw();
  engine.fit();
  expect(engine.pick(1, 1)).toBe(-1);
  const empty = { mesh: { positions: new Float32Array(0), normals: new Float32Array(0), indices: new Uint32Array(0) }, color: "#ffffff", opacity: 1 };
  engine.setGivenSurfaces([empty]);
  engine.setGivenSurfaces([empty]);
  engine.setModel(toModel({ ...ring(0), atoms: [] }), "species");
  engine.draw();
  expect(engine.canvas.getContext("webgl2")!.getError()).toBe(0);
});

it("colors a value that is no number, marks an angle, and follows atoms that jump or crowd", () => {
  const engine = start();
  engine.setModel(toModel({ kind: "trajectory", positions: Float64Array.of(0, 0, 0, 1, 0, 0, 2, 1, 0), cell: null, scalar: Float64Array.of(Number.NaN, 1, 2), scalarName: "speed" }), "scalar");
  engine.mark([0, 1, 2], [0, 1, 2]);
  engine.draw();
  engine.setModel(toModel(ring(2100)), "species");
  engine.draw();
  engine.setModel(toModel(ring(2100, 0.5)), "species");
  engine.setModel(toModel(ring(2100, 3)), "species");
  engine.draw();
  expect(engine.canvas.getContext("webgl2")!.getError()).toBe(0);
}, 90_000);

it("traces a molecule in angstrom with its bonds and a box of atoms, and fewer atoms after more", async () => {
  const engine = start();
  engine.setSize(96, 64, 1);
  engine.setOptions({ ...DEFAULT_OPTIONS, quality: "high" });
  engine.setModel(toModel({ kind: "molecule", unit: "angstrom", atoms: [{ z: 8, position: [0, 0, 0] }, { z: 1, position: [0.96, 0, 0] }] }), "species");
  engine.settle(4);
  for (const count of [900, 8, 900]) {
    engine.setModel(toModel(ring(count)), "species");
    engine.settle(4);
  }
  // Graphics that cannot gather every picture in time show what they have.
  engine.settle(Number.MAX_SAFE_INTEGER);
  engine.canvas.toBlob = (done) => done(null);
  await expect(engine.capture()).rejects.toThrow("capture failed");
  expect(engine.canvas.getContext("webgl2")!.getError()).toBe(0);
}, 120_000);

it("glides at once for a reader who asks for less motion", async () => {
  await calmly("reduce");
  try {
    const engine = start();
    engine.setModel(toModel(liquidData(0)), "scalar", performance.now() - 200);
    engine.setModel(toModel(liquidData(1)), "scalar");
    expect(engine.positions[0]).toBeCloseTo(toModel(liquidData(1)).positions[0]!, 5);
  } finally {
    await calmly("");
  }
});

it("refuses graphics without float pictures", () => {
  const real = WebGL2RenderingContext.prototype.getExtension;
  WebGL2RenderingContext.prototype.getExtension = function (this: WebGL2RenderingContext, name: string) {
    return name === "EXT_color_buffer_float" ? null : (real as (this: WebGL2RenderingContext, n: string) => unknown).call(this, name);
  } as typeof real;
  try {
    expect(() => new StageEngine(document.createElement("canvas"))).toThrow("float render targets are not supported");
  } finally {
    WebGL2RenderingContext.prototype.getExtension = real;
  }
});

it("turns on its own on a graphics card after a rest, and lowers its quality when frames come slowly", async () => {
  // The headless browser draws by processor; a card is what its name says.
  const real = WebGL2RenderingContext.prototype.getParameter;
  WebGL2RenderingContext.prototype.getParameter = function (this: WebGL2RenderingContext, name: number) {
    return name === 0x9246 ? "Apple GPU" : real.call(this, name);
  } as typeof real;
  try {
    const canvas = document.body.appendChild(document.createElement("canvas"));
    const engine = new StageEngine(canvas);
    made.push({ engine, canvas });
    engine.setSize(64, 48, 1);
    engine.setModel(toModel(waterData), "species");
    expect(engine.level).not.toBe(undefined);
    const yaw = engine.camera.yaw;
    // Without rays nothing is gathered, so the drawing rests until the turn is due.
    engine.setOptions({ ...DEFAULT_OPTIONS, quality: "fast" });
    engine.touch();
    await expect.poll(() => engine.camera.yaw, { timeout: 30_000, interval: 200 }).toBeGreaterThan(yaw);
    engine.mark([0], [0]);
    engine.invalidate();
    // A new state on its way does not wait for the turn.
    engine.mark([], []);
    engine.setModel(toModel(liquidData(0)), "species");
    engine.touch();
    engine.setModel(toModel(liquidData(1)), "species");
    await new Promise((resolve) => setTimeout(resolve, 500));
    // Drawn by processor, turning frames take far longer than a card's: automatic quality steps down.
    engine.setOptions(DEFAULT_OPTIONS);
    engine.setSize(240, 180, 1);
    await expect.poll(() => engine.level, { timeout: 90_000, interval: 500 }).not.toBe("high");
  } finally {
    WebGL2RenderingContext.prototype.getParameter = real;
  }
}, 180_000);
