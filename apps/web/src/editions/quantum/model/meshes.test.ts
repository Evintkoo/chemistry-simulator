import { orbitalColors } from "@bstudio/design-tokens";
import { expect, it } from "vitest";
import { lobeMeshes, meshBounds, meshState, replacer, surfaceState } from "./meshes.ts";
import { createClientLog } from "@bstudio/web-client";
import { computeMeshes } from "./meshes.ts";

const mesh = (positions: number[], indices: number[]) =>
  ({ positions: Float32Array.from(positions), normals: new Float32Array(positions.length), indices: Uint32Array.from(indices) });
const one = mesh([0, 1, 2, -1, 5, 0, 3, 0, 1], [0, 1, 2]);
const none = mesh([], []);

it("gives the positive and negative lobes their legend colour and mesh", () => {
  const [plus, minus] = lobeMeshes({ positive: one, negative: none }, "light");
  expect(plus).toEqual({ id: "+", label: "+", color: orbitalColors("light").positive, mesh: one });
  expect(minus).toEqual({ id: "-", label: "-", color: orbitalColors("light").negative, mesh: none });
});

it("bounds three points", () => {
  expect(meshBounds(one)).toEqual({ min: [-1, 0, 0], max: [3, 5, 2] });
});

it("keeps the refusal code and drops an empty surface", () => {
  expect(meshState({ ok: false, error: "too_large" })).toMatchObject({ kind: "error", code: "too_large" });
  expect(meshState({ ok: true, value: one })).toEqual({ kind: "ready", mesh: one });
  const shown = surfaceState({ kind: "lobes", positive: one, negative: none }, false, "light");
  expect(shown.kind === "ready" && shown.surfaces.map((s) => s.id)).toEqual(["+"]);
  expect(surfaceState(undefined, false, "light")).toEqual({ kind: "loading" });
  expect(surfaceState(undefined, true, "light")).toMatchObject({ kind: "error", code: "unavailable" });
});

it("aborts the previous signal and not the new one", () => {
  const replace = replacer();
  const first = replace();
  const second = replace();
  expect([first.aborted, second.aborted]).toEqual([true, false]);
});

it("returns the two lobes of a signed field and the one mesh of a density", async () => {
  const client = { mesh: async (r: { kind: string }) => ({ ok: true as const, value: r.kind === "signed" ? { positive: one, negative: none } : one }) };
  const log = createClientLog({ level: "info", now: () => 0 });
  const request = (kind: "signed" | "isosurface") => ({ kind, field: new Float64Array(8), grid: { origin: [0, 0, 0], axes: [], shape: [2, 2, 2] }, iso: 1 }) as never;
  const ask = (kind: "signed" | "isosurface") => computeMeshes(client as never, log, "a", request(kind), new AbortController().signal);
  expect((await ask("signed")).kind).toBe("lobes");
  expect((await ask("isosurface")).kind).toBe("density");
});
