import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { isosurface } from "@bstudio/ui-science";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { atomsOf } from "../model/fieldPage.ts";
import { surfaceState } from "../model/meshes.ts";
import { density } from "../testdata/field.ts";
import { ElectronicFieldViewport } from "./ElectronicFieldViewport.tsx";

afterEach(cleanup);

const mesh = isosurface(density.values, density.grid, 0.05);
if (!mesh.ok) throw new Error(mesh.error);

const view = (onFigure: (figure: string, data: Blob) => void = () => {}) => render(
  <ElectronicFieldViewport atoms={atomsOf(density.nuclei)} surfaces={surfaceState({ kind: "density", mesh: mesh.value }, false, "light")}
    field={density.values} grid={density.grid} units={density.units} signed={false} validity="accepted" axis={2} slice={4} theme="light"
    onAxis={() => {}} onSlice={() => {}} onFigure={onFigure} />,
);

it("reports each mesh and reads the value under the arrow-key cursor", async () => {
  const { container } = view();
  expect(container.querySelector("[data-mesh=density]")!.getAttribute("data-triangles")).toBe(String(mesh.value.indices.length / 3));
  const readout = () => Number(container.querySelector("[data-testid=readout] [data-value]")!.getAttribute("data-value"));
  expect(readout()).toBe(density.values[4]);
  await userEvent.click(page.getByRole("img", { name: "Field slice" }), { position: { x: 1, y: 1 } });
  await userEvent.keyboard("{ArrowDown}{ArrowRight}");
  await expect.poll(readout).toBe(density.values[(1 * 9 + 1) * 9 + 4]);
});

it("hands the slice CSV to the caller", async () => {
  const figures: [string, Blob][] = [];
  view((figure, data) => { figures.push([figure, data]); });
  await userEvent.click(page.getByRole("button", { name: "Download slice values (CSV)" }));
  expect(figures).toEqual([["slice.csv", expect.any(Blob)]]);
});

it("hands out a slice picture with room for its scale, axes and validity", async () => {
  const figures: Blob[] = [];
  view((_, data: Blob) => { figures.push(data); });
  await userEvent.click(page.getByRole("button", { name: "Save slice picture" }));
  await expect.poll(() => figures.length).toBe(1);
  const image = await createImageBitmap(figures[0]!);
  expect(image.width).toBeGreaterThanOrEqual(480);
  expect(image.height).toBeGreaterThan(image.width);
});

it("shows its surfaces on the stage, in their colors, and hands out a picture of them", async () => {
  const figures: [string, Blob][] = [];
  const { container } = view((figure, data) => { figures.push([figure, data]); });
  await expect.poll(() => container.querySelector('[aria-label="Surface colors"]')?.textContent ?? "").not.toBe("");
  await userEvent.click(page.getByRole("button", { name: "Save surface picture" }));
  await expect.poll(() => figures.map(([name]) => name)).toEqual(["surface.png"]);
  expect(figures[0]![1].type).toBe("image/png");
}, 60_000);

it("shows the value under the cursor once, rounded, with its unit written out", async () => {
  const { container } = view();
  const line = container.querySelector("[data-testid=readout]")!;
  expect(line.textContent).toContain("per bohr³");
  expect(line.textContent).not.toContain("^");
  expect(line.querySelector("[data-value]")!.textContent!.length).toBeLessThanOrEqual(12);
  expect(line.querySelector("[data-value]")!.getAttribute("data-value")).toBe(String(density.values[4]));
});

it("gives the slice slider a track", async () => {
  view();
  await expect.poll(() => page.getByRole("slider", { name: "Slice" }).element().getBoundingClientRect().width).toBeGreaterThan(100);
});
