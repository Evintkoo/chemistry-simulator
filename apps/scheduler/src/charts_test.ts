import assert from "node:assert/strict";
import { renderSvg } from "./charts.ts";

const spec = {
  file: "thermo-energy",
  title: "energy against step",
  x: { name: "step", units: "" },
  y: { name: "energy", units: "epsilon" },
  log: false,
  artifact: "thermo.bsar",
  xColumn: 0,
  yColumn: 1,
};

/** Vertices of every path drawn in the series colour. */
function vertices(svg: string): [number, number][] {
  const paths = [...svg.matchAll(/<path\b[^>]*>/g)].map((m) => m[0]).filter((p) => p.includes('stroke="#1f77b4"'));
  assert.ok(paths.length > 0, "no line was drawn");
  return paths.flatMap((p) =>
    [...p.match(/ d="([^"]*)"/)![1].matchAll(/[ML]\s*(-?[\d.]+)[ ,](-?[\d.]+)/g)].map(
      (m): [number, number] => [Number(m[1]), Number(m[2])],
    )
  );
}

/** Each pixel coordinate must be the same straight-line function of its value, fixed by the two extremes. */
function assertAffine(values: number[], pixels: number[]) {
  const lo = values.indexOf(Math.min(...values));
  const hi = values.indexOf(Math.max(...values));
  const slope = (pixels[hi] - pixels[lo]) / (values[hi] - values[lo]);
  assert.notEqual(slope, 0);
  values.forEach((v, i) => assert.ok(Math.abs(pixels[lo] + slope * (v - values[lo]) - pixels[i]) <= 0.51));
}

const points: [number, number][] = [[0, -3], [1, 5], [2, -1], [5, 2], [9, 4]];

Deno.test("one vertex per finite point, placed in proportion to the values", () => {
  const drawn = vertices(renderSvg(spec, points));
  assert.equal(drawn.length, 5);
  assertAffine(points.map((p) => p[0]), drawn.map((p) => p[0]));
  assertAffine(points.map((p) => p[1]), drawn.map((p) => p[1]));
});

Deno.test("a gap is not a vertex", () => {
  assert.equal(vertices(renderSvg(spec, [...points.slice(0, 2), [3, null], ...points.slice(3)])).length, 4);
});

Deno.test("a log axis is proportional to log10", () => {
  const decades: [number, number][] = [[1, 1e-8], [2, 1e-3], [3, 3e-2], [4, 10]];
  const drawn = vertices(renderSvg({ ...spec, log: true }, decades));
  assert.equal(drawn.length, 4);
  assertAffine(decades.map((p) => Math.log10(p[1])), drawn.map((p) => p[1]));
});

Deno.test("title and axis names are in the picture", () => {
  const svg = renderSvg(spec, points);
  assert.ok(svg.startsWith("<svg"));
  for (const text of ["energy against step", "energy (epsilon)", ">step<"]) assert.ok(svg.includes(text), text);
});
