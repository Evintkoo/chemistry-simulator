import { expect, it } from "vitest";
import { captionPng } from "./captionPng.ts";

const tiny = () => {
  const canvas = document.createElement("canvas");
  canvas.width = 9;
  canvas.height = 9;
  canvas.getContext("2d")!.fillRect(0, 0, 9, 9);
  return canvas;
};

it("enlarges a tiny picture to a readable width and writes its lines below", async () => {
  const one = await createImageBitmap(await captionPng(tiny(), ["Validity: Accepted"]));
  const two = await createImageBitmap(await captionPng(tiny(), ["Validity: Accepted", "word ".repeat(60)]));
  expect(one.width).toBeGreaterThanOrEqual(480);
  expect(one.height).toBeGreaterThan(one.width);
  // The long line is wrapped over several.
  expect(two.height - one.height).toBeGreaterThan(30);
});

it("takes a PNG as well as a canvas", async () => {
  const png = await captionPng(await captionPng(tiny(), []), ["again"]);
  expect(png.type).toBe("image/png");
});
