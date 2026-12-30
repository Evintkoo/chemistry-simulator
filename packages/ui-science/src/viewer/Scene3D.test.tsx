import { afterEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import type { WebGLRenderer } from "three";
import { cleanup, render } from "../../../ui/src/testdata/render.tsx";
import { Scene3D, selectedIndices } from "./Scene3D.tsx";
import { atom, scene } from "./testdata/atoms.ts";

afterEach(cleanup);

const sized = (el: React.ReactNode) => <div style={{ width: 400, height: 400 }}>{el}</div>;
const base = { label: "Structure", selectedIds: [] as number[], onSelect: () => {} };

async function mount(el: (props: { onRendered(): void; onGl(gl: WebGLRenderer): void }) => React.ReactNode) {
  const state = { frames: 0, gl: null as WebGLRenderer | null };
  const props = { onRendered: () => void (state.frames += 1), onGl: (gl: WebGLRenderer) => void (state.gl = gl) };
  const view = render(sized(el(props)));
  await expect.poll(() => state.frames).toBeGreaterThanOrEqual(1);
  return { state, props, view };
}

it("finds the selected source indices", () => {
  expect([...selectedIndices([atom(3), atom(5)], [5])]).toEqual([1]);
});

it("selects the clicked atom by its id", async () => {
  const picked: (readonly number[])[] = [];
  const { view } = await mount((props) => <Scene3D {...base} {...props} scene={scene([atom(17)])} onSelect={(ids) => picked.push(ids)} />);
  await userEvent.click(view.container.querySelector("canvas")!);
  await expect.poll(() => picked).toEqual([[17]]);
});

it("picks the right atom in a decimated scene", async () => {
  const atoms = Array.from({ length: 10_001 }, (_, i) => {
    const side = i % 2 === 0 ? -10 : 10;
    return atom(100 + i, [side + (i % 7) * 0.1, side + (i % 5) * 0.1, 0]);
  });
  atoms.push(atom(17, [0, 0, 0]));
  const picked: (readonly number[])[] = [];
  const { view } = await mount((props) => (
    <Scene3D {...base} {...props} scene={scene(atoms)} selectedIds={[17]} onSelect={(ids) => picked.push(ids)} />
  ));
  await userEvent.click(view.container.querySelector("canvas")!);
  await expect.poll(() => picked).toEqual([[17]]);
});

it("renders on demand only and frees its geometry", async () => {
  const first = scene([atom(1)]);
  const { state, props, view } = await mount((p) => <Scene3D {...base} {...p} scene={first} />);
  expect(state.gl!.info.memory.geometries).toBeGreaterThan(0);
  await new Promise((resolve) => setTimeout(resolve, 300));
  const idle = state.frames;
  await new Promise((resolve) => setTimeout(resolve, 2000));
  expect(state.frames).toBe(idle);
  view.rerender(sized(<Scene3D {...base} {...props} scene={scene([atom(1), atom(2, [1, 0, 0])])} />));
  await expect.poll(() => state.frames).toBeGreaterThan(idle);
  const gl = state.gl!;
  view.unmount();
  await expect.poll(() => gl.info.memory.geometries, { timeout: 3000 }).toBe(0);
});

it("steps through atoms, clears and moves the camera by keyboard", async () => {
  const picked: (readonly number[])[] = [];
  const capture = { current: null as (() => Promise<Blob>) | null };
  const atoms = scene([atom(3), atom(5, [1.5, 0, 0]), atom(9, [0, 1.5, 0.5])]);
  const element = (selectedIds: number[], props: object) => (
    <Scene3D {...base} {...props} scene={atoms} selectedIds={selectedIds} onSelect={(ids) => picked.push(ids)} captureRef={capture} />
  );
  const { view, props } = await mount((p) => element([], p));
  view.container.querySelector("canvas")!.focus();
  await userEvent.keyboard("]");
  view.rerender(sized(element([3], props)));
  await userEvent.keyboard("]");
  await userEvent.keyboard("[[");
  await userEvent.keyboard("{Escape}");
  expect(picked).toEqual([[3], [5], [9], []]);

  const png = async () => new Uint8Array(await (await capture.current!()).arrayBuffer()).join();
  const before = await png();
  await userEvent.keyboard("{ArrowLeft}");
  const turned = await png();
  expect(turned).not.toBe(before);
  await userEvent.keyboard("+");
  expect(await png()).not.toBe(turned);
  view.unmount();
  await expect.poll(() => capture.current).toBeNull();
});
