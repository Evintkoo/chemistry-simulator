import { afterEach, expect, it } from "vitest";
import { StageEngine } from "./engine.ts";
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
