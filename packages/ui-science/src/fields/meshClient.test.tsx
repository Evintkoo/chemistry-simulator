import { afterEach, expect, it } from "vitest";
import { createMeshClient } from "./meshClient.ts";
import { cube, gaussian, sample } from "./testdata/grid.ts";

const grid = cube(8);
const field = sample(grid, gaussian);
const request = { kind: "isosurface" as const, field, grid, iso: 0.5 };
const signal = () => new AbortController().signal;

let client: ReturnType<typeof createMeshClient>;
const start = () => (client = createMeshClient(new Worker(new URL("./mesh.worker.ts", import.meta.url), { type: "module" })));
afterEach(() => client.dispose());

it("meshes both kinds and keeps the caller's field", async () => {
  start();
  const [one, both] = await Promise.all([client.mesh(request, signal()), client.mesh({ ...request, kind: "signed" }, signal())]);
  expect(one.ok && "indices" in one.value && one.value.indices.length > 0).toBe(true);
  expect(both.ok && "positive" in both.value).toBe(true);
  expect(field.length).toBe(512);
});

it("reports a NaN field", async () => {
  start();
  const bad = field.slice();
  bad[0] = Number.NaN;
  expect(await client.mesh({ ...request, field: bad }, signal())).toEqual({ ok: false, error: "non_finite" });
});

it("rejects only the aborted request", async () => {
  start();
  const controller = new AbortController();
  const first = client.mesh(request, controller.signal);
  const second = client.mesh(request, signal());
  controller.abort();
  await expect(first).rejects.toThrow();
  expect((await second).ok).toBe(true);
});

it("rejects what is pending on dispose", async () => {
  start();
  const pending = client.mesh(request, signal());
  client.dispose();
  await expect(pending).rejects.toThrow("disposed");
});

it("refuses an aborted or disposed call, and fails when its worker does", async () => {
  client = createMeshClient(new Worker("/no-such-worker.js", { type: "module" }));
  await expect(client.mesh(request, AbortSignal.abort(new Error("stopped")))).rejects.toThrow("stopped");
  await expect(client.mesh(request, signal())).rejects.toThrow("mesh worker failed");
  client.dispose();
  await expect(client.mesh(request, signal())).rejects.toThrow("mesh client disposed");
});
