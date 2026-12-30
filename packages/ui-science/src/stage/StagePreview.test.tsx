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
