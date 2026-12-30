import { expect, it } from "vitest";

it("sets the message handler when loaded", async () => {
  self.onmessage = null;
  await import("./artifact.worker.ts");
  expect(typeof self.onmessage).toBe("function");
  self.onmessage = null;
});
