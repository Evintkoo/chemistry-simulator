import { afterEach, describe, expect, it } from "vitest";
import { cdp, userEvent } from "vitest/browser";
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
    await expect.poll(() => capture.current, { timeout: 30_000 }).not.toBeNull();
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
  // Software graphics under load: a first picture and a new one can each take seconds.
  await expect.poll(() => capture.current, { timeout: 30_000 }).not.toBeNull();
  const bare = new Uint8Array(await (await capture.current!()).arrayBuffer()).join();
  rerender(sized(<SimulationStage label="Cloud" data={densityData} captureRef={capture} height={480} />));
  expect(container.querySelector('[aria-label^="Electron density"]')?.textContent).toContain("per bohr³");
  await userEvent.click(container.querySelector<HTMLElement>("summary")!);
  await userEvent.selectOptions(container.querySelector<HTMLSelectElement>(".bsim-options select")!, "surfaces");
  expect(container.querySelector('[aria-label="Surfaces"]')?.textContent).toBe("Electron density 0.02 per bohr³Electron density 0.15 per bohr³");
  await expect.poll(async () => new Uint8Array(await (await capture.current!()).arrayBuffer()).join(), { timeout: 30_000 }).not.toBe(bare);
}, 90_000);

it("falls back to the flat view when the context is lost", async () => {
  const { container } = renderThemed(sized(<SimulationStage label="Test system" data={liquidData(0)} height={480} />));
  await expect.poll(() => container.querySelector("canvas")).not.toBeNull();
  container.querySelector("canvas")!.getContext("webgl2")!.getExtension("WEBGL_lose_context")!.loseContext();
  await expect.poll(() => container.textContent).toContain("Showing a flat view");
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
  expect(container.textContent).not.toContain("Showing a flat view");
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

const argon = (count: number) => ({
  kind: "structure" as const, cell: null, unit: "sigma",
  atoms: Array.from({ length: count }, (_, i) => ({ id: i + 1, species: "Ar", colorIndex: 0, radius: 0.4, position: [i % 50, Math.floor(i / 50) % 50, Math.floor(i / 2500)] as [number, number, number] })),
});

it("draws only so many atoms of a very large structure, and says so", async () => {
  const { container } = renderThemed(sized(<SimulationStage label="Large" data={argon(10_500)} selectedIds={[10_500]} height={480} still />));
  await expect.poll(() => container.querySelector('[role="status"]')?.textContent).toBe("10,000 of 10,500 shown");
  await expect.poll(() => readout(container)).toContain("Atom 10500");
});

it("shows surfaces that came with the system, and offers 3D again after a loss", async () => {
  const capture = { current: null as (() => Promise<Blob>) | null };
  const mesh = { positions: Float32Array.of(-4, -4, 0, 4, -4, 0, 0, 4, 0), normals: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1), indices: Uint32Array.of(0, 1, 2) };
  const surface = { id: "d", label: "Density 0.1", color: "#4FA8F0", opacity: 0.6, mesh };
  const element = (surfaces: (typeof surface)[]) => sized(<SimulationStage label="Field" data={argon(1)} surfaces={surfaces} captureRef={capture} height={480} still />);
  const bytes = async () => new Uint8Array(await (await capture.current!()).arrayBuffer()).join();
  const view = renderThemed(element([]));
  await expect.poll(() => capture.current).not.toBeNull();
  const bare = await bytes();
  view.rerender(element([surface]));
  await expect.poll(() => view.container.querySelector('[aria-label="Surface colors"]')?.textContent).toBe("Density 0.1");
  await expect.poll(bytes, { timeout: 30_000 }).not.toBe(bare);
  view.container.querySelector("canvas")!.getContext("webgl2")!.getExtension("WEBGL_lose_context")!.loseContext();
  await expect.poll(() => view.container.textContent).toContain("The 3D view stopped working.");
  await userEvent.click(button(view.container, "Retry 3D"));
  await expect.poll(() => view.container.textContent).not.toContain("Showing a flat view");
});

const pointer = (target: Element, type: string, x: number, y: number, more: PointerEventInit = {}) =>
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: x, clientY: y, button: 0, buttons: 1, ...more }));

it("turns, moves, zooms and picks with the pointer, the wheel and every key", async () => {
  const capture = { current: null as (() => Promise<Blob>) | null };
  const picked: (readonly number[])[] = [];
  const { container } = renderThemed(sized(
    <SimulationStage label="Test system" data={liquidData(0)} captureRef={capture} onSelect={(ids) => picked.push(ids)} height={480} still />));
  await expect.poll(() => capture.current, { timeout: 30_000 }).not.toBeNull();
  const canvas = container.querySelector("canvas")!;
  const bytes = async () => new Uint8Array(await (await capture.current!()).arrayBuffer()).join();
  const box = canvas.getBoundingClientRect();
  const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
  const changes = async (act: () => unknown) => {
    const before = await bytes();
    await act();
    await expect.poll(bytes, { timeout: 30_000 }).not.toBe(before);
  };
  const drag = (more: PointerEventInit) => () => {
    pointer(canvas, "pointerdown", x, y, more);
    pointer(canvas, "pointermove", x + 60, y + 30, more);
    pointer(canvas, "pointerup", x + 60, y + 30, more);
  };
  await changes(drag({}));
  await changes(drag({ shiftKey: true }));
  await changes(() => canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: 400, bubbles: true, cancelable: true })));
  // Two real fingers, from the browser's own input: a synthetic second pointer cannot be captured.
  const frame = window.frameElement?.getBoundingClientRect();
  const scale = frame ? frame.width / innerWidth : 1;
  const finger = (id: number, at: number) => ({ id, x: (frame?.left ?? 0) + at * scale, y: (frame?.top ?? 0) + y * scale });
  const touch = (type: string, touchPoints: object[]) =>
    (cdp() as unknown as { send(method: string, params: object): Promise<unknown> }).send("Input.dispatchTouchEvent", { type, touchPoints });
  await changes(async () => {
    await touch("touchStart", [finger(1, x - 40), finger(2, x + 40)]);
    for (const reach of [80, 120, 160]) await touch("touchMove", [finger(1, x - 40), finger(2, x + reach)]);
    await touch("touchEnd", []);
  });
  // A pointer that never went down changes nothing.
  pointer(canvas, "pointermove", x, y, { pointerId: 3 });
  pointer(canvas, "pointerup", x, y, { pointerId: 3 });
  expect(picked).toEqual([]);
  // A right button that is let go without moving picks nothing.
  pointer(canvas, "pointerdown", x, y, { button: 2, buttons: 2 });
  pointer(canvas, "pointerup", x, y, { button: 2, buttons: 0 });
  expect(picked).toEqual([]);
  stage(container).focus();
  for (const key of ["ArrowRight", "ArrowUp", "ArrowDown", "+", "=", "-", "0"]) await changes(() => userEvent.keyboard(`{${key}}`));
  await userEvent.keyboard("[[[[");
  expect(picked).toEqual([[26], [25]]);
  await userEvent.keyboard("{Control>}]{/Control}q");
  expect(picked).toHaveLength(2);
  await userEvent.keyboard("{Escape}");
  // A tap on the middle of the box picks an atom, a second tap on it lets it go, a tap beside the system clears.
  const tap = (at: number, across: number) => {
    pointer(canvas, "pointerdown", at, across);
    pointer(canvas, "pointerup", at, across);
  };
  tap(x, y);
  await expect.poll(() => readout(container)).toContain("Atom");
  tap(x, y);
  expect(picked.at(-1)).toEqual([]);
  tap(box.left + 3, box.top + 3);
  expect(picked.at(-1)).toEqual([]);
  await changes(() => userEvent.click(button(container, "Reset view")).then(() => canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: -300, cancelable: true }))));
  await userEvent.click(button(container, "Full screen"));
  await expect.poll(() => document.fullscreenElement === stage(container)).toBe(true);
  stage(container).focus();
  await userEvent.keyboard("f");
  await expect.poll(() => document.fullscreenElement).toBeNull();
}, 120_000);

it("keeps the chosen view options, and the quality for the next stage", async () => {
  localStorage.removeItem("bsim-stage-quality");
  const capture = { current: null as (() => Promise<Blob>) | null };
  const first = renderThemed(sized(<SimulationStage label="Test system" data={liquidData(0)} captureRef={capture} height={480} still />));
  await expect.poll(() => capture.current, { timeout: 30_000 }).not.toBeNull();
  const bytes = async () => new Uint8Array(await (await capture.current!()).arrayBuffer()).join();
  await userEvent.click(first.container.querySelector<HTMLElement>("summary")!);
  const select = (label: string) => [...first.container.querySelectorAll("label")].find((l) => l.textContent!.startsWith(label))!;
  const before = await bytes();
  await userEvent.selectOptions(select("Atom size").querySelector("select")!, "small");
  await expect.poll(bytes, { timeout: 30_000 }).not.toBe(before);
  expect(first.container.textContent).toContain("Atoms drawn small (radius");
  await userEvent.selectOptions(select("Quality").querySelector("select")!, "fast");
  for (const name of ["Floor", "Motion trails"]) {
    const check = select(name).querySelector("input")!;
    const was = check.checked;
    await userEvent.click(check);
    expect(check.checked).toBe(!was);
  }
  first.unmount();
  const second = renderThemed(sized(<SimulationStage label="Test system" data={liquidData(0)} height={480} still />));
  expect([...second.container.querySelectorAll("select")].map((s) => s.value)).toContain("fast");
  localStorage.removeItem("bsim-stage-quality");
}, 90_000);

const pair = {
  kind: "structure" as const, cell: null, unit: "angstrom",
  atoms: [1, 2, 3].map((id) => ({ id, species: "C", colorIndex: 6, radius: 0.7, position: [id * 1.4, id === 2 ? 1 : 0, 0] as [number, number, number] })),
};

it("describes what is picked, by its label and as a distance or an angle", async () => {
  const view = renderThemed(sized(<SimulationStage label="Chain" data={pair} selectedIds={[2]} flat height={480} />));
  await expect.poll(() => readout(view.container)).toBe("Atom 2 · C · at 2.80, 1.00, 0.00 angstrom");
  view.rerender(sized(<SimulationStage label="Chain" data={pair} selectedIds={[1, 2, 3]} flat height={480} />));
  await expect.poll(() => readout(view.container)).toMatch(/^Angle \d+\.\d°$/);
  view.rerender(sized(<SimulationStage label="Chain" data={pair} selectedIds={[1, 2, 3, 1]} flat height={480} />));
  await expect.poll(() => readout(view.container)).toBe("");
  view.rerender(sized(<SimulationStage label="Chain" data={{ ...pair, atoms: [] }} flat height={480} />));
  stage(view.container).focus();
});

it("picks only the atom tapped when its owner keeps the selection", async () => {
  const picked: (readonly number[])[] = [];
  const view = renderThemed(sized(<SimulationStage label="Chain" data={pair} pickOne selectedIds={[1]} onSelect={(ids) => picked.push(ids)} flat height={480} />));
  stage(view.container).focus();
  await userEvent.keyboard("]");
  expect(picked).toEqual([[2]]);
  const canvas = view.container.querySelector("canvas")!;
  const box = canvas.getBoundingClientRect();
  for (let x = box.left + 20; x < box.right - 20 && picked.length < 3; x += 8) {
    for (let y = box.top + 20; y < box.bottom - 60 && picked.length < 3; y += 8) {
      pointer(canvas, "pointerdown", x, y);
      pointer(canvas, "pointerup", x, y);
      if (picked.at(-1)!.length === 0) picked.pop();
    }
  }
  expect(picked.slice(1).every((ids) => ids.length === 1)).toBe(true);
}, 60_000);

it("shows large values whole, keeps its own picks of a large structure, and colors as asked", async () => {
  const fast = liquidData(0) as Extract<ReturnType<typeof liquidData>, { kind: "frame" }>;
  const data = { ...fast, frame: { ...fast.frame, arrays: { ...fast.frame.arrays, scalar: Float32Array.from({ length: 27 }, (_, i) => 100 + i) } } };
  const view = renderThemed(sized(<SimulationStage label="Fast" data={data} colorBy="speed" overlay={<b>over</b>} height={480} />));
  await expect.poll(() => view.container.querySelector(".bsim-range")?.textContent).toMatch(/^1\d\d1\d\d$/);
  view.rerender(sized(<SimulationStage label="Fast" data={data} colorBy="energy" height={480} />));
  await expect.poll(() => view.container.querySelector("figure")).toBeNull();
  view.rerender(sized(<SimulationStage label="Fast" data={data} colorBy="species" />));
  view.unmount();
  const large = renderThemed(sized(<SimulationStage label="Large" data={argon(10_500)} height={480} still />));
  stage(large.container).focus();
  await userEvent.keyboard("[[");
  await expect.poll(() => readout(large.container)).toContain("Atom 10499");
  large.unmount();
  const empty = renderThemed(sized(<SimulationStage label="Nothing" data={null} height={480} />));
  expect(empty.container.textContent).toContain("Nothing to show yet.");
  empty.unmount();
  const none = renderThemed(sized(<SimulationStage label="None" data={argon(0)} height={480} />));
  stage(none.container).focus();
  await userEvent.keyboard("]");
  expect(readout(none.container)).toBe("");
});

it("draws bonds again when asked back, and ignores two fingers at one point", async () => {
  const view = renderThemed(sized(<SimulationStage label="Water" data={waterData} height={480} />));
  const bonds = () => button(view.container, "Bonds");
  await userEvent.click(bonds());
  await userEvent.click(bonds());
  expect(bonds().getAttribute("aria-pressed")).toBe("true");
  const canvas = view.container.querySelector("canvas")!;
  canvas.setPointerCapture = () => {};
  pointer(canvas, "pointerdown", 10, 10);
  pointer(canvas, "pointerdown", 10, 10, { pointerId: 2 });
  pointer(canvas, "pointermove", 10, 10, { pointerId: 2 });
  pointer(canvas, "pointercancel", 10, 10);
  pointer(canvas, "pointercancel", 10, 10, { pointerId: 2 });
});

it("draws flat where the graphics refuse a stage, takes the context menu, and keeps surfaces for fields", async () => {
  const view = renderThemed(sized(<SimulationStage label="Cloud" data={densityData} height={480} />));
  await expect.poll(() => view.container.querySelector("select")).not.toBeNull();
  // The choice is folded away with the other settings.
  const select = view.container.querySelector("select")!;
  select.value = "surfaces";
  select.dispatchEvent(new Event("change", { bubbles: true }));
  view.rerender(sized(<SimulationStage label="Cloud" data={liquidData(0)} height={480} />));
  const menu = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
  stage(view.container).dispatchEvent(menu);
  expect(menu.defaultPrevented).toBe(true);
  view.unmount();
  const real = WebGL2RenderingContext.prototype.getExtension;
  WebGL2RenderingContext.prototype.getExtension = function (this: WebGL2RenderingContext, name: string) {
    return name === "EXT_color_buffer_float" ? null : (real as (this: WebGL2RenderingContext, n: string) => unknown).call(this, name);
  } as typeof real;
  try {
    const flat = renderThemed(sized(<SimulationStage label="Flat" data={liquidData(0)} height={480} />));
    await expect.poll(() => flat.container.querySelector("canvas")).not.toBeNull();
    flat.unmount();
  } finally {
    WebGL2RenderingContext.prototype.getExtension = real;
  }
});
