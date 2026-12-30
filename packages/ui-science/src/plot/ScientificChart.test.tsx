import * as echarts from "echarts/core";
import { afterEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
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
