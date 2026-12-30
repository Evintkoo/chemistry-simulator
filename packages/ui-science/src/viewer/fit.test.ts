import { expect, it } from "vitest";
import { fitDistance } from "./fit.ts";

const half = (4 * Math.tan((45 * Math.PI) / 360));

it("puts the near face of the box just inside the view", () => {
  // A face of half height 4*tan(22.5 deg) fills a 45 degree view from 4 away; the box is 1 deep to each side.
  expect(fitDistance([half, half, 1], 45, 1)).toBeCloseTo(5, 10);
  // A wide view is limited by the height, a tall one by the width.
  expect(fitDistance([half, half, 1], 45, 3)).toBeCloseTo(5, 10);
  expect(fitDistance([half, half, 1], 45, 0.5)).toBeCloseTo(9, 10);
});
