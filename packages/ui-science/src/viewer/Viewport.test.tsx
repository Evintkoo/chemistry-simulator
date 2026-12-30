import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, renderThemed } from "../../../ui/src/testdata/render.tsx";
import { atom, scene } from "./testdata/atoms.ts";
import { Viewport } from "./Viewport.tsx";

const events: string[] = [];
const listen = (e: Event) => events.push((e as CustomEvent<{ code: string }>).detail.code);
addEventListener("bstudio:webgl", listen);
afterEach(() => {
  cleanup();
  events.length = 0;
});

const two = scene([atom(1, [1, 2, 0]), atom(2, [3, -1, 0])]);
const base = { label: "Structure", scene: two, selectedIds: [2], onSelect: () => {} };

async function pixels(blob: Blob) {
  const image = await createImageBitmap(blob);
  const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
  context.drawImage(image, 0, 0);
  return (x: number, y: number) => context.getImageData(x, y, 1, 1).data.join();
}

it("falls back without WebGL2 and can still be captured", async () => {
  const capture = { current: null as (() => Promise<Blob>) | null };
  const { container } = renderThemed(
    <Viewport {...base} scene={scene([atom(1)])} captureRef={capture} hasWebgl2={() => false} />,
  );
  expect(container.querySelector("table")).not.toBeNull();
  expect(container.querySelector("svg")).not.toBeNull();
  expect(container.querySelector("canvas")).toBeNull();
  expect(events).toEqual(["unavailable"]);
  const blob = await capture.current!();
  expect(blob.type).toBe("image/png");
  const at = await pixels(blob);
  expect(at(300, 300)).not.toBe(at(0, 0));
});

it("says how many atoms are shown", () => {
  const many = scene(Array.from({ length: 40_000 }, (_, i) => atom(i, [i % 40, Math.floor(i / 40) % 40, Math.floor(i / 1600)])));
  const { container } = renderThemed(<Viewport {...base} scene={many} />);
  expect(container.textContent).toContain("10,000 of 40,000 shown");
});

it("lists each surface in the legend", () => {
  const mesh = { positions: new Float32Array(9), normals: new Float32Array(9), indices: Uint32Array.of(0, 1, 2) };
  const { container } = renderThemed(
    <Viewport {...base} scene={{ ...two, meshes: [{ id: "p", mesh, color: "#D55E00", label: "positive phase" }] }} />,
  );
  expect(container.querySelector('[aria-label="Legend"]')?.textContent).toBe("positive phase");
});

it("survives a lost context and returns on retry", async () => {
  const picked: (readonly number[])[] = [];
  const capture = { current: null as (() => Promise<Blob>) | null };
  let frames = 0;
  const { container } = renderThemed(
    <Viewport {...base} captureRef={capture} onSelect={(ids) => picked.push(ids)} onRendered={() => (frames += 1)} />,
  );
  await expect.poll(() => frames).toBeGreaterThanOrEqual(1);
  const canvas = container.querySelector("canvas")!;
  const context = canvas.getContext("webgl2")!.getExtension("WEBGL_lose_context")!;
  context.loseContext();
  await expect.poll(() => container.querySelector("table")).not.toBeNull();
  expect(events).toEqual(["lost"]);
  expect(capture.current).toBeNull();
  expect(container.querySelectorAll("tbody tr[data-id]")).toHaveLength(2);
  expect(container.querySelector('tr[data-id="2"]')?.getAttribute("aria-selected")).toBe("true");
  const circles = [...container.querySelectorAll("circle")].map((c) => [c.getAttribute("cx"), c.getAttribute("cy")]);
  expect(circles).toEqual([["1", "-2"], ["3", "1"]]);
  await userEvent.click(container.querySelector('circle[data-id="1"]')!);
  expect(picked).toEqual([[1]]);

  context.restoreContext();
  await expect.poll(() => events).toEqual(["lost", "restored"]);
  await userEvent.click([...container.querySelectorAll("button")].find((b) => b.textContent === "Retry 3D")!);
  await expect.poll(() => container.querySelector("table")).toBeNull();
  expect(container.querySelector("canvas")).not.toBeNull();
});

it("takes its height from the window", async () => {
  const before = [window.innerWidth, window.innerHeight] as const;
  await page.viewport(1280, 1000);
  const { container } = renderThemed(<Viewport label="Atoms" scene={two} selectedIds={[]} onSelect={() => {}} />);
  await expect.poll(() => container.querySelector("canvas")?.getBoundingClientRect().height).toBeCloseTo(650, 0);
  await page.viewport(...before);
});
