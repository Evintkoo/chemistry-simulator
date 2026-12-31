import { expect, it } from "vitest";
import { GLSL3, Mesh, PerspectiveCamera, RawShaderMaterial, Vector3, WebGLRenderer } from "three";
import { sphereGeometry } from "./geometry.ts";
import { LIGHT } from "./look.ts";
import { Pipeline } from "./pipeline.ts";
import { SPHERE_FRAGMENT, SPHERE_SHADOW_FRAGMENT, SPHERE_VERTEX } from "./shaders.ts";

const SIZE = 96;

/** Brightness at the middle of an atom, with or without another one between it and the key light. */
function middle(blocked: boolean, traced: boolean): number {
  const canvas = document.createElement("canvas");
  const renderer = new WebGLRenderer({ canvas, antialias: false });
  renderer.autoClear = false;
  renderer.setSize(SIZE, SIZE, false);
  const pipeline = new Pipeline(renderer);
  pipeline.setSize(SIZE, SIZE, 1);

  const light = new Vector3(...LIGHT.key);
  const count = blocked ? 2 : 1;
  const positions = new Float32Array(3 * count);
  if (blocked) positions.set(light.clone().multiplyScalar(4).toArray(), 3);
  const radius = Float32Array.of(1.2, 2.2).slice(0, count);
  const colors = new Float32Array(3 * count).fill(0.5);
  const geometry = sphereGeometry(count, { positions, colors, radius, material: Float32Array.from({ length: 2 * count }, (_, i) => (i % 2 ? 0 : 0.5)) });
  const material = (fragmentShader: string) => new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: SPHERE_VERTEX, fragmentShader });
  const materials = [material(SPHERE_FRAGMENT), material(SPHERE_SHADOW_FRAGMENT)];
  const meshes = materials.map((m) => Object.assign(new Mesh(geometry, m), { frustumCulled: false }));
  pipeline.solid.add(meshes[0]!);
  pipeline.shadowCasters.add(meshes[1]!);
  pipeline.light["uRadius"]!.value = 1.2;

  const camera = new PerspectiveCamera(32, 1, 4, 20);
  camera.position.set(0, 0, 12);
  camera.updateMatrixWorld();
  if (traced) pipeline.setSpheres({ positions, radius, albedo: colors, open: null, capsules: [] });
  for (let frame = 1; frame <= (traced ? 24 : 1); frame += 1) {
    pipeline.render(camera, {
      center: new Vector3(), radius: 5, light, cloud: false, focus: null,
      trace: traced ? { weight: frame === 1 ? 1 : 0, samples: frame } : null,
    });
  }
  const gl = renderer.getContext();
  expect(gl.getError()).toBe(gl.NO_ERROR);
  const pixel = new Uint8Array(4);
  gl.readPixels(SIZE / 2, SIZE / 2, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);

  pipeline.dispose();
  geometry.dispose();
  for (const m of materials) m.dispose();
  // Everything the pipeline allocated on the graphics card is given back.
  expect(renderer.info.memory.textures).toBe(0);
  expect(renderer.info.memory.geometries).toBe(0);
  renderer.dispose();
  renderer.forceContextLoss();
  return (pixel[0]! + pixel[1]! + pixel[2]!) / 3;
}

it.each([["rasterised", false], ["ray traced", true]] as const)("darkens an atom that another shades, %s, and frees what it used", (_, traced) => {
  const lit = middle(false, traced);
  const shaded = middle(true, traced);
  expect(lit).toBeGreaterThan(60);
  expect(shaded).toBeLessThan(lit * 0.75);
}, 90_000);
