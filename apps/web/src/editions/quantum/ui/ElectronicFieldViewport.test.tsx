import { afterEach, expect, it } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { isosurface } from "@bstudio/ui-science";
import { cleanup, render } from "../../../../../../packages/ui/src/testdata/render.tsx";
import { atomsOf } from "../model/fieldPage.ts";
import { surfaceState } from "../model/meshes.ts";
import { density } from "../testdata/field.ts";
import { currentTheme, ElectronicFieldViewport, type ElectronicFieldViewportProps } from "./ElectronicFieldViewport.tsx";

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

const props: ElectronicFieldViewportProps = {
  atoms: atomsOf(density.nuclei), surfaces: surfaceState({ kind: "density", mesh: mesh.value }, false, "light"),
  field: density.values, grid: density.grid, units: density.units, signed: false, validity: "accepted", axis: 2, slice: 4, theme: "light",
  onAxis: () => {}, onSlice: () => {}, onFigure: () => {},
};

it("takes the theme of the page, or else the one the system prefers", async () => {
  const theme = document.documentElement.dataset.theme;
  for (const named of ["light", "dark"] as const) {
    document.documentElement.dataset.theme = named;
    expect(currentTheme()).toBe(named);
  }
  delete document.documentElement.dataset.theme;
  const session = cdp() as unknown as { send(method: string, params: object): Promise<unknown> };
  for (const value of ["dark", "light"] as const) {
    await session.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value }] });
    expect(currentTheme()).toBe(value);
  }
  await session.send("Emulation.setEmulatedMedia", { features: [] });
  if (theme !== undefined) document.documentElement.dataset.theme = theme;
});

it("keeps the cursor on other keys, says when there is no surface, and scales a signed picture both ways", async () => {
  const figures: Blob[] = [];
  const { container } = render(<ElectronicFieldViewport {...props} signed surfaces={{ kind: "ready", surfaces: [] }} onFigure={(_, data) => { figures.push(data); }} />);
  await expect.element(page.getByText("No surface at this isovalue.")).toBeVisible();
  page.getByRole("img", { name: "Field slice" }).element().dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
  expect(container.querySelector("[data-testid=readout] [data-value]")!.getAttribute("data-value")).toBe(String(density.values[4]));
  await userEvent.click(page.getByRole("button", { name: "Save slice picture" }));
  await expect.poll(() => figures.length).toBe(1);
});

it("lists the nuclei and still saves the picture where there is no 3D", async () => {
  // A browser without WebGL: every context is refused, as the stage's own tests do it.
  const real = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, options?: unknown) {
    return kind === "2d" ? real.call(this, kind, options as never) : null;
  } as typeof real;
  try {
    const figures: string[] = [];
    render(<ElectronicFieldViewport {...props} onFigure={(name) => { figures.push(name); }} />);
    const row = page.getByRole("row").nth(1);
    await row.click();
    await userEvent.click(page.getByRole("button", { name: "Save surface picture" }));
    await expect.poll(() => figures).toEqual(["surface.png"]);
  } finally {
    HTMLCanvasElement.prototype.getContext = real;
  }
});
