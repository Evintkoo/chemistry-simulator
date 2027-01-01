import { expect, it } from "vitest";
import { cube } from "./testdata/grid.ts";

it("meshes a request it is sent and posts the surface back", async () => {
  self.onmessage = null;
  await import("./mesh.worker.ts");
  // The entry is loaded in the page, so that its lines are measured: the page is its own worker scope here, and the
  // handler is taken off again so that the reply is not read as a request.
  const handle = self.onmessage as unknown as (e: MessageEvent) => void;
  self.onmessage = null;
  const reply = new Promise<unknown>((resolve) => {
    const read = (e: MessageEvent) => {
      if ((e.data as { id?: number }).id !== 7) return;
      self.removeEventListener("message", read);
      resolve(e.data);
    };
    self.addEventListener("message", read);
  });
  const field = new Float64Array(64);
  field[(1 * 4 + 1) * 4 + 1] = 1;
  handle(new MessageEvent("message", { data: { id: 7, req: { kind: "isosurface", field, grid: cube(4), iso: 0.5 } } }));
  expect(await reply).toMatchObject({ id: 7, result: { ok: true } });
});
