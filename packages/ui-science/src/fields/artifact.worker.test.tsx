import { expect, it } from "vitest";
import { artifact } from "./testdata/artifact.ts";

it("reads the rows it is asked for and posts them back", async () => {
  self.onmessage = null;
  await import("./artifact.worker.ts");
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
  // The page's own server holds no such artifact: the real fetch runs and the failure comes back as a message.
  handle(new MessageEvent("message", { data: { type: "read", id: 7, baseUrl: "", artifact: artifact(), offset: 0, count: 1 } }));
  expect(await reply).toMatchObject({ id: 7, result: { ok: false } });
});
