import { expect, it } from "vitest";
import { dataUrlToBlob } from "./dataUrl.ts";

it("decodes a PNG data URL and refuses anything else", async () => {
  const blob = dataUrlToBlob("data:image/png;base64,iVBORw0KGgo=");
  expect(blob.type).toBe("image/png");
  expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  expect(() => dataUrlToBlob("https://x/a.png")).toThrow();
});
