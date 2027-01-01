import { expect, it } from "vitest";
import { FRAMES, loadPreview } from "./previews.ts";

it.each(Object.entries(FRAMES))("%s is a readable frame", async (_, url) => {
  expect((await loadPreview(url))?.kind).toBe("frame");
});

it("gives null for a missing file", async () => {
  expect(await loadPreview("http://127.0.0.1:1/x.bin")).toBeNull();
});

it("gives null for a file that is not a frame", async () => {
  expect(await loadPreview("data:application/octet-stream;base64,AAAAAA==")).toBeNull();
});
