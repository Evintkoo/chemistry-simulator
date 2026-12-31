import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../../../ui/src/testdata/render.tsx";
import { SimulationStage } from "./SimulationStage.tsx";
import { densityData, liquidData, waterData } from "./testdata/data.ts";

afterEach(cleanup);

const sized = (el: React.ReactNode) => <div style={{ width: 640, height: 480 }}>{el}</div>;
const stage = (c: HTMLElement) => c.querySelector<HTMLElement>(".bsim-stage")!;
const readout = (c: HTMLElement) => c.querySelector("output")!.textContent;
const button = (c: HTMLElement, name: string) => [...c.querySelectorAll("button")].find((b) => b.textContent === name)!;

describe.each([["3D", false], ["flat", true]] as const)("SimulationStage (%s)", (_, flat) => {
  const mount = (data: Parameters<typeof SimulationStage>[0]["data"], extra: object = {}) => {
    const capture = { current: null as (() => Promise<Blob>) | null };
    const picked: (readonly number[])[] = [];
    const element = (d: typeof data) => (
      <SimulationStage label="Test system" data={d} flat={flat} captureRef={capture} onSelect={(ids) => picked.push(ids)} height={480} {...extra} />
    );
    const view = renderThemed(sized(element(data)));
    return { ...view, capture, picked, update: (d: typeof data) => view.rerender(sized(element(d))) };
  };
  const bytes = async (capture: { current: (() => Promise<Blob>) | null }) =>
    new Uint8Array(await (await capture.current!()).arrayBuffer()).join();

  it("names itself, shows a legend and draws a PNG that changes with the atoms", async () => {
    const { container, capture, update } = mount(liquidData(0));
    expect(stage(container).getAttribute("aria-label")).toContain("Test system");
    expect(container.querySelector("figure")?.getAttribute("aria-label")).toBe("Color shows speed");
    await expect.poll(() => capture.current).not.toBeNull();
    const first = await bytes(capture);
    update(liquidData(1));
    await expect.poll(() => bytes(capture)).not.toBe(first);
  });

  it("picks, measures and clears by keyboard", async () => {
    const { container, picked } = mount(liquidData(0));
    stage(container).focus();
    await userEvent.keyboard("]");
    expect(readout(container)).toContain("Atom 0");
    await userEvent.keyboard("]");
    expect(picked).toEqual([[0], [1]]);
    await userEvent.keyboard("{Escape}");
    expect(readout(container)).toBe("");
  });

  it("measures two atoms picked from outside", async () => {
    const { container } = mount(liquidData(0), { selectedIds: [0, 1] });
    await expect.poll(() => readout(container)).toMatch(/^Distance \d+\.\d{3} σ$/);
  });

  it("switches the color to species", async () => {
    const { container } = mount(liquidData(0));
    await userEvent.selectOptions(container.querySelector("select")!, "species");
    expect(container.querySelector("figure")).toBeNull();
  });

  it("offers bonds for a molecule and turns with the keys", async () => {
    const { container, capture } = mount(waterData);
    await expect.poll(() => capture.current).not.toBeNull();
    expect(button(container, "Bonds").getAttribute("aria-pressed")).toBe("true");
    const first = await bytes(capture);
    stage(container).focus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(await bytes(capture)).not.toBe(first);
    await userEvent.click(button(container, "Bonds"));
    expect(button(container, "Bonds").getAttribute("aria-pressed")).toBe("false");
  });

  it("says what to expect while there is no data", () => {
    const { container } = mount(null, { empty: "Waiting for the engine." });
    expect(container.textContent).toContain("Waiting for the engine.");
    expect(container.querySelector('[role="toolbar"]')).toBeNull();
  });
});

it("shows a density as a cloud, or as surfaces on request", async () => {
  const capture = { current: null as (() => Promise<Blob>) | null };
  const { container, rerender } = renderThemed(sized(<SimulationStage label="Cloud" data={waterData} captureRef={capture} height={480} />));
  await expect.poll(() => capture.current).not.toBeNull();
  const bare = new Uint8Array(await (await capture.current!()).arrayBuffer()).join();
  rerender(sized(<SimulationStage label="Cloud" data={densityData} captureRef={capture} height={480} />));
  expect(container.querySelector('[aria-label^="Electron density"]')?.textContent).toContain("per bohr³");
  await userEvent.click(container.querySelector<HTMLElement>("summary")!);
  await userEvent.selectOptions(container.querySelector<HTMLSelectElement>(".bsim-options select")!, "surfaces");
  expect(container.querySelector('[aria-label="Surfaces"]')?.textContent).toBe("Electron density 0.02 per bohr³Electron density 0.15 per bohr³");
  await expect.poll(async () => new Uint8Array(await (await capture.current!()).arrayBuffer()).join(), { timeout: 5000 }).not.toBe(bare);
});

it("falls back to the flat view when the context is lost", async () => {
  const { container } = renderThemed(sized(<SimulationStage label="Test system" data={liquidData(0)} height={480} />));
  await expect.poll(() => container.querySelector("canvas")).not.toBeNull();
  container.querySelector("canvas")!.getContext("webgl2")!.getExtension("WEBGL_lose_context")!.loseContext();
  await expect.poll(() => container.textContent).toContain("showing a flat view");
});

it("gives every WebGL context back, also after many mounts", async () => {
  const contexts: WebGL2RenderingContext[] = [];
  for (let i = 0; i < 30; i += 1) {
    const view = renderThemed(sized(<SimulationStage label="Test system" data={liquidData(0)} height={480} />));
    await expect.poll(() => view.container.querySelector("canvas")).not.toBeNull();
    contexts.push(view.container.querySelector("canvas")!.getContext("webgl2")!);
    view.unmount();
  }
  expect(contexts.every((c) => c.isContextLost())).toBe(true);
  const { container } = renderThemed(sized(<SimulationStage label="Test system" data={liquidData(0)} height={480} />));
  await expect.poll(() => container.querySelector("canvas")).not.toBeNull();
  expect(container.textContent).not.toContain("showing a flat view");
});

it("says how the atoms are drawn in a tooltip that the keyboard reaches", async () => {
  const { container } = renderThemed(sized(<SimulationStage label="Test system" data={liquidData(0)} height={480} />));
  const legend = container.querySelector<HTMLElement>('[aria-label="Legend"]')!;
  const tip = document.getElementById(legend.getAttribute("aria-describedby")!)!;
  expect(tip.textContent).toContain("Atoms drawn space filling (radius 0.55 σ)");
  expect(getComputedStyle(tip).visibility).toBe("hidden");
  legend.focus();
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}{Tab}");
  expect(getComputedStyle(tip).visibility).toBe("visible");
  expect(legend.getBoundingClientRect().width).toBeLessThanOrEqual(182);
});

it("puts legend and tools behind one button on a narrow stage", async () => {
  const { container } = renderThemed(
    <div style={{ width: 390, height: 480 }}><SimulationStage label="Test system" data={liquidData(0)} height={480} /></div>,
  );
  const open = button(container, "View");
  const toolbar = () => container.querySelector<HTMLElement>('[role="toolbar"]')!;
  expect(open.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  expect(open.getAttribute("aria-expanded")).toBe("false");
  expect(toolbar().checkVisibility()).toBe(false);
  await userEvent.click(open);
  expect(open.getAttribute("aria-expanded")).toBe("true");
  expect(toolbar().checkVisibility()).toBe(true);
  await userEvent.keyboard("{Escape}");
  expect(open.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(open);
});
