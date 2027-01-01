import { afterEach, expect, it } from "vitest";
import { cleanup, renderThemed } from "../../../ui/src/testdata/render.tsx";
import { StagePreview } from "./StagePreview.tsx";
import { densityData, liquidData, waterData } from "./testdata/data.ts";

afterEach(cleanup);

/** True when the canvas holds more than its flat background. */
function painted(canvas: HTMLCanvasElement) {
  const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
  const seen = new Set<number>();
  for (let i = 0; i < data.length; i += 4 * 97) seen.add((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!);
  return seen.size > 20;
}

it("paints many cards with 2D canvases only", async () => {
  const data = [liquidData(0), waterData, densityData, ...Array.from({ length: 20 }, () => waterData)];
  const { container } = renderThemed(
    <div style={{ width: 320 }}>{data.map((d, i) => <StagePreview key={i} label={`Card ${i}`} data={d} />)}</div>,
  );
  const canvases = [...container.querySelectorAll("canvas")];
  expect(canvases).toHaveLength(23);
  expect(canvases[0]?.getAttribute("aria-label")).toBe("Card 0");
  await expect.poll(() => canvases.every(painted), { timeout: 10000 }).toBe(true);
});

it("paints an orbital, skips a card of no size, and goes on after a lost or a refused context", async () => {
  const orbital = { ...(densityData as Extract<typeof densityData, { kind: "density" }>), signed: true };
  // The shared renderer is the one context that draws for a canvas outside the page: it is kept as it draws.
  const held = new Set<WebGL2RenderingContext>();
  const draw = WebGL2RenderingContext.prototype.drawArraysInstanced;
  const drawElements = WebGL2RenderingContext.prototype.drawElementsInstanced;
  const seen = (gl: WebGL2RenderingContext) => { if (!(gl.canvas as HTMLCanvasElement).isConnected) held.add(gl); };
  WebGL2RenderingContext.prototype.drawArraysInstanced = function (this: WebGL2RenderingContext, ...args) { seen(this); draw.apply(this, args); };
  WebGL2RenderingContext.prototype.drawElementsInstanced = function (this: WebGL2RenderingContext, ...args) { seen(this); drawElements.apply(this, args); };
  const real = HTMLCanvasElement.prototype.getContext;
  try {
    const view = renderThemed(<div style={{ width: 320 }}><StagePreview label="Orbital" data={orbital} /><StagePreview label="Liquid" data={liquidData(0)} /></div>);
    renderThemed(<div style={{ display: "none" }}><StagePreview label="Hidden" data={waterData} /></div>);
    await expect.poll(() => held.size, { timeout: 30_000 }).toBeGreaterThan(0);
    expect(view.container.querySelectorAll("canvas")).toHaveLength(2);
    for (const gl of held) gl.getExtension("WEBGL_lose_context")!.loseContext();
    await new Promise((resolve) => setTimeout(resolve, 500));
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
      return args[0] === "webgl2" ? null : (real as (...a: unknown[]) => unknown).apply(this, args);
    } as typeof real;
    const flat = renderThemed(<div style={{ width: 320 }}><StagePreview label="Flat" data={liquidData(0)} /></div>);
    await expect.poll(() => painted(flat.container.querySelector("canvas")!), { timeout: 30_000 }).toBe(true);
  } finally {
    HTMLCanvasElement.prototype.getContext = real;
    WebGL2RenderingContext.prototype.drawArraysInstanced = draw;
    WebGL2RenderingContext.prototype.drawElementsInstanced = drawElements;
  }
}, 90_000);
