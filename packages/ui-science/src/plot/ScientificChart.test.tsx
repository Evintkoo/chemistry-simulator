import * as echarts from "echarts/core";
import { afterEach, expect, it } from "vitest";
import { cdp, userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../../../ui/src/testdata/render.tsx";
import { ScientificChart } from "./ScientificChart.tsx";

afterEach(cleanup);

const table = {
  x: { id: "s", label: "step", unit: "1", values: [0, 1, 2, 3] },
  y: [{ id: "e", label: "E", unit: "epsilon", values: [-1, null, Number.NaN, 0.1 + 0.2] }],
};
const base = { title: "Energy", table, validity: "accepted" as const, limitations: ["Short run", "One seed"], onDownloadCsv: () => {} };

const option = (container: HTMLElement) =>
  echarts.getInstanceByDom(container.querySelector('[role="img"]') as HTMLElement)!.getOption() as {
    title: { text: string }[];
    series: { name: string }[];
  };
const button = (container: HTMLElement, name: string) =>
  [...container.querySelectorAll("button")].find((b) => b.textContent === name);

it.each([
  ["accepted", "Energy"], ["partial", "Energy (Partial)"], ["invalid", "Energy (Invalid)"],
  ["nonconverged", "Energy (Not converged)"], ["unavailable", "Energy (Not available)"],
] as const)("carries the %s label in the image title", async (validity, title) => {
  const { container } = renderThemed(<ScientificChart {...base} validity={validity} />);
  await expect.poll(() => option(container).title[0]?.text).toBe(title);
});

it("downloads the CSV, shows limitations and hides a series from the legend", async () => {
  const csv: string[] = [];
  const { container } = renderThemed(<ScientificChart {...base} onDownloadCsv={(c) => csv.push(c)} />);
  await userEvent.click(button(container, "Download CSV")!);
  expect(csv).toEqual(["step (1),E (epsilon)\r\n0,-1\r\n1,\r\n2,NaN\r\n3,0.30000000000000004\r\n"]);
  expect(container.textContent).toContain("Short run");
  expect(container.textContent).toContain("One seed");
  expect(button(container, "Download PNG")).toBeUndefined();
  await userEvent.click(container.querySelector("[aria-pressed]")!);
  await expect.poll(() => option(container).series.length).toBe(0);
});

it("hands out a PNG", async () => {
  const images: Blob[] = [];
  const { container } = renderThemed(<ScientificChart {...base} onDownloadPng={(png) => images.push(png)} />);
  await userEvent.click(button(container, "Download PNG")!);
  expect(images).toHaveLength(1);
  expect(images[0]?.type).toBe("image/png");
  const head = new Uint8Array(await images[0]!.arrayBuffer()).subarray(0, 8);
  expect([...head]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
});

it("makes the PNG taller than the chart on screen, for its legend and limits", async () => {
  const images: Blob[] = [];
  const { container } = renderThemed(<ScientificChart {...base} onDownloadPng={(png) => images.push(png)} />);
  await userEvent.click(button(container, "Download PNG")!);
  const image = await createImageBitmap(images[0]!);
  // Drawn at twice the pixels of the 320 px chart.
  expect(image.height).toBeGreaterThan(640);
});

it("takes the width of the stack it stands in", async () => {
  const { container } = renderThemed(<div className="ui-stack" style={{ width: 900 }}><ScientificChart {...base} /></div>);
  await expect.poll(() => container.querySelector("figure")!.getBoundingClientRect().width).toBe(900);
});

it("shows a long title whole on a narrow page and reads out the intervals", async () => {
  const name = "Potential energy per atom against temperature";
  const withIntervals = {
    x: { id: "t", label: "Temperature", unit: "", values: [1, 2] },
    y: [{ id: "e", label: "Energy", unit: "epsilon", values: [-5, -4], ci95: [[-6, -4.5], [-4.2, -3.8]] as const }],
  };
  const { container } = renderThemed(<div style={{ width: 340 }}><ScientificChart {...base} title={name} table={withIntervals} /></div>);
  await expect.poll(() => (option(container).title[0] as { textStyle?: { overflow?: string } }).textStyle?.overflow).toBe("break");
  expect(container.querySelector(`[aria-label="Intervals of ${name}"]`)?.textContent).toContain("95% interval -6 to -4.5 epsilon");
  const marks = (option(container).series[0] as { markLine?: { data: unknown[] } }).markLine;
  expect(marks?.data).toHaveLength(2);
});

it("shows a changed table at once, without animating from the old numbers", async () => {
  const { container, rerender } = renderThemed(<ScientificChart {...base} />);
  await expect.poll(() => option(container).series.length).toBe(1);
  rerender(<ScientificChart {...base} table={{ ...table, y: [{ ...table.y[0]!, values: [5, 6, 7, 8] }] }} />);
  const shown = () => option(container) as unknown as { animation: boolean; animationDurationUpdate: number };
  await expect.poll(() => [shown().animation, shown().animationDurationUpdate]).toEqual([false, 0]);
});

it("follows the theme and edition of the page, and shows a hidden curve again", async () => {
  const root = document.documentElement;
  const send = (params: object) => (cdp() as unknown as { send(m: string, p: object): Promise<unknown> }).send("Emulation.setEmulatedMedia", params);
  await send({ features: [{ name: "prefers-color-scheme", value: "dark" }] });
  const table = { x: { id: "x", label: "x", unit: "", values: [1, 2] }, y: [{ id: "y", label: "Curve", unit: "", values: [1, 2] }] };
  const saved: Blob[] = [];
  const view = renderThemed(<ScientificChart title="T" table={table} validity="accepted" limitations={[]} onDownloadCsv={() => {}} onDownloadPng={(b) => saved.push(b)} />);
  const press = (name: string) => [...view.container.querySelectorAll("button")].find((b) => b.textContent!.includes(name))!.click();
  await expect.poll(() => view.container.querySelector("canvas")).not.toBeNull();
  delete root.dataset.theme;
  root.dataset.edition = "quantum";
  await new Promise((resolve) => setTimeout(resolve, 100));
  press("Curve");
  await new Promise((resolve) => setTimeout(resolve, 100));
  press("Curve");
  await new Promise((resolve) => setTimeout(resolve, 100));
  press("Download PNG");
  await expect.poll(() => saved.length).toBe(1);
  delete root.dataset.edition;
  await send({ features: [] });
});
