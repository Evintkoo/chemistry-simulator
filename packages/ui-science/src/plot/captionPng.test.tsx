import { expect, it } from "vitest";
import { cdp } from "vitest/browser";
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

it("takes its colors from the chosen theme, and says when the picture is too large to make", async () => {
  const root = document.documentElement;
  const corner = async () => {
    const image = await createImageBitmap(await captionPng(tiny(), ["x"]));
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext("2d")!.drawImage(image, 0, 0);
    return canvas.getContext("2d")!.getImageData(1, image.height - 2, 1, 1).data[0]!;
  };
  root.dataset.theme = "light";
  const light = await corner();
  root.dataset.theme = "dark";
  const dark = await corner();
  delete root.dataset.theme;
  expect(light).toBeGreaterThan(dark);
  const send = (params: object) => (cdp() as unknown as { send(m: string, p: object): Promise<unknown> }).send("Emulation.setEmulatedMedia", params);
  await send({ features: [{ name: "prefers-color-scheme", value: "dark" }] });
  expect(await corner()).toBe(dark);
  await send({ features: [{ name: "prefers-color-scheme", value: "light" }] });
  expect(await corner()).toBe(light);
  await send({ features: [] });
  await expect(captionPng(tiny(), Array.from({ length: 200_000 }, () => "x"))).rejects.toThrow("capture failed");
});
