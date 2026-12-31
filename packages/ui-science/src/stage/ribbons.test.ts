import { expect, it } from "vitest";
import { type InstancedBufferGeometry, type Mesh, type RawShaderMaterial, Scene } from "three";
import { Ribbons, type Segment } from "./ribbons.ts";

const shared = { size: { value: null }, fog: { value: null } };
const line = (x: number): Segment => ({ from: [x, 0, 0], to: [x, 1, 0], alpha: [0.25, 0.75] });

it("holds as many lines as it is given and leaves the scene when disposed", () => {
  const scene = new Scene();
  const ribbons = new Ribbons(scene, shared, { color: [1, 0, 0], depthTest: false, fade: 0.5 });
  const mesh = scene.children[0] as Mesh<InstancedBufferGeometry, RawShaderMaterial>;
  expect(mesh.geometry.instanceCount).toBe(0);
  ribbons.width = 3;
  expect(mesh.material.uniforms["uWidth"]!.value).toBe(3);
  ribbons.set([line(1), line(2), line(3)]);
  expect(mesh.geometry.instanceCount).toBe(3);
  expect(Array.from(mesh.geometry.getAttribute("iStart").array.slice(6, 9))).toEqual([3, 0, 0]);
  expect(Array.from(mesh.geometry.getAttribute("iEnd").array.slice(0, 3))).toEqual([1, 1, 0]);
  expect(Array.from(mesh.geometry.getAttribute("iAlpha").array.slice(0, 2))).toEqual([0.25, 0.75]);
  ribbons.set([line(4)]);
  expect(mesh.geometry.instanceCount).toBe(1);
  ribbons.dispose();
  expect(scene.children).toHaveLength(0);
});
