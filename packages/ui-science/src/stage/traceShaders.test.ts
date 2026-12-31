import { expect, it } from "vitest";
import { Texture, type RawShaderMaterial, type WebGLRenderer } from "three";
import { MAX_PER_CELL, MAX_STEPS } from "./rtgrid.ts";
import { MAX_CAPSULES, Tracer } from "./tracer.ts";
import { TRACE_FRAGMENT } from "./traceShaders.ts";

const declared = (source: string) => [...source.matchAll(/^uniform \w+ (\w+)/gm)].map((m) => m[1]!).sort();
type Pass = { scene: { children: unknown[] } };

it("declares exactly the uniforms that the tracer sets, in all three passes", () => {
  // Building the passes needs no graphics; drawing them is pipeline.test.tsx.
  const tracer = new Tracer(null as unknown as WebGLRenderer, new Texture(), new Texture(), new Texture());
  const passes = tracer as unknown as Record<"trace" | "gather" | "denoise", Pass>;
  for (const name of ["trace", "gather", "denoise"] as const) {
    const material = (passes[name].scene.children[0] as { material: RawShaderMaterial }).material;
    expect(Object.keys(material.uniforms).sort(), name).toEqual(declared(material.fragmentShader));
  }
});

it("walks with the limits of the grid and holds the capsules it is sent", () => {
  expect(TRACE_FRAGMENT).toContain(`i < ${MAX_STEPS};`);
  expect(TRACE_FRAGMENT).toContain(`k < ${MAX_PER_CELL};`);
  expect(TRACE_FRAGMENT).toContain(`uCapA[${MAX_CAPSULES}]`);
});
