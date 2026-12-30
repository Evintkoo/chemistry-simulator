import { expect, it } from "vitest";
import { FlatView } from "./flat.ts";
import { toModel } from "./model.ts";
import { waterData } from "./testdata/data.ts";

it("draws on a 2D canvas and picks with the same camera", () => {
  const canvas = document.createElement("canvas");
  const view = new FlatView(canvas);
  view.setSize(400, 300, 1);
  view.setModel(toModel(waterData), "species");
  view.draw();
  const [x, y, z] = view.positions;
  view.camera.target = [x!, y!, z!];
  view.draw();
  const middle = canvas.getContext("2d")!.getImageData(200, 150, 1, 1).data;
  expect(middle[0]).toBeGreaterThan(middle[2]!);
  expect(view.pick(200, 150)).toBe(0);
  view.dispose();
});
