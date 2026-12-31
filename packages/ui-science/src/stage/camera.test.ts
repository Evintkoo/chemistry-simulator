import { describe, expect, it } from "vitest";
import { basis, fitCamera, fitClear, project, ray, rotate, zoom } from "./camera.ts";

const corners = Array.from({ length: 8 }, (_, b) => [b & 1, (b >> 1) & 1, (b >> 2) & 1].map((v) => v * 10)).flat();
const pad = new Array<number>(8).fill(0.4);

describe("camera", () => {
  it.each([1440 / 900, 390 / 780])("keeps every corner in view at aspect %f, at any turn", (aspect) => {
    const camera = fitCamera([5, 5, 5], corners, pad, aspect);
    const height = 900;
    const width = height * aspect;
    for (let turn = 0; turn < 24; turn += 1) {
      const b = basis({ ...camera, yaw: camera.yaw + (turn * Math.PI) / 12 });
      for (let i = 0; i < 8; i += 1) {
        const p = project(b, width, height, corners[3 * i]!, corners[3 * i + 1]!, corners[3 * i + 2]!);
        expect(p.x).toBeGreaterThan(0);
        expect(p.x).toBeLessThan(width);
        expect(p.y).toBeGreaterThan(0);
        expect(p.y).toBeLessThan(height);
      }
    }
  });

  it("casts a ray back through the pixel a point lands on", () => {
    const b = basis(fitCamera([0, 0, 0], [1, 1, 1], [0.1], 1.5));
    const p = project(b, 600, 400, 1, 1, 1);
    const d = ray(b, 600, 400, p.x, p.y);
    const toward = [1 - b.eye[0], 1 - b.eye[1], 1 - b.eye[2]];
    const length = Math.hypot(...toward);
    d.forEach((v, i) => expect(v).toBeCloseTo(toward[i]! / length, 9));
  });

  it("limits tilt and zoom", () => {
    const camera = fitCamera([0, 0, 0], [1, 0, 0], [0.1], 1);
    rotate(camera, 0, 10);
    expect(camera.pitch).toBe(1.45);
    zoom(camera, 1000, camera.distance);
    const far = camera.distance;
    zoom(camera, 1000, far / 4);
    expect(camera.distance).toBe(far);
  });
});

it("keeps the subject above and between the panels", () => {
  const corners = Array.from({ length: 8 }, (_, b) => [(b & 1) * 10, ((b >> 1) & 1) * 10, ((b >> 2) & 1) * 10]).flat();
  const camera = fitClear([5, 5, 5], corners, new Array(8).fill(0), 800, 600, 1.08, { bottom: 80, side: 200 });
  for (let turn = 0; turn < 12; turn += 1) {
    const turned = { ...camera, yaw: camera.yaw + (turn * Math.PI) / 6 };
    for (let i = 0; i < 8; i += 1) {
      const p = project(basis(turned), 800, 600, corners[3 * i]!, corners[3 * i + 1]!, corners[3 * i + 2]!);
      expect(p.y).toBeLessThan(600 - 80);
      expect(p.x).toBeGreaterThan(200);
      expect(p.x).toBeLessThan(600);
    }
  }
});
