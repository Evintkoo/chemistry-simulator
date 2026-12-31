import {
  AddEquation, CustomBlending, DoubleSide, GLSL3, Mesh, OneFactor, OneMinusSrcAlphaFactor, RawShaderMaterial, Vector3,
  type InstancedBufferGeometry, type IUniform, type Scene,
} from "three";
import { ribbonGeometry } from "./geometry.ts";
import { RIBBON_FRAGMENT, RIBBON_VERTEX } from "./shaders.ts";

export type Segment = { from: ArrayLike<number>; to: ArrayLike<number>; alpha: readonly [number, number] };

/** A set of lines of one color and width. */
export class Ribbons {
  private readonly mesh: Mesh<InstancedBufferGeometry, RawShaderMaterial>;
  private readonly scene: Scene;
  private capacity = 0;

  constructor(scene: Scene, shared: { size: IUniform; fog: IUniform }, o: { color: readonly [number, number, number]; depthTest: boolean; fade: number }) {
    this.scene = scene;
    const material = new RawShaderMaterial({
      glslVersion: GLSL3, vertexShader: RIBBON_VERTEX, fragmentShader: RIBBON_FRAGMENT, side: DoubleSide,
      uniforms: { uSize: shared.size, uFog: shared.fog, uColor: { value: new Vector3(...o.color) }, uWidth: { value: 1 }, uFade: { value: o.fade } },
      transparent: true, depthTest: o.depthTest, depthWrite: false,
      blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    });
    this.mesh = new Mesh(ribbonGeometry(1), material);
    this.mesh.frustumCulled = false;
    this.mesh.geometry.instanceCount = 0;
    this.capacity = 1;
    scene.add(this.mesh);
  }

  /** Width in picture pixels. */
  set width(pixels: number) {
    this.mesh.material.uniforms["uWidth"]!.value = pixels;
  }

  set(segments: readonly Segment[]): void {
    if (segments.length > this.capacity) {
      this.capacity = segments.length * 2;
      this.mesh.geometry.dispose();
      this.mesh.geometry = ribbonGeometry(this.capacity);
    }
    const geometry = this.mesh.geometry;
    const start = geometry.getAttribute("iStart");
    const end = geometry.getAttribute("iEnd");
    const alpha = geometry.getAttribute("iAlpha");
    segments.forEach((s, i) => {
      start.setXYZ(i, s.from[0]!, s.from[1]!, s.from[2]!);
      end.setXYZ(i, s.to[0]!, s.to[1]!, s.to[2]!);
      alpha.setXY(i, s.alpha[0], s.alpha[1]);
    });
    start.needsUpdate = end.needsUpdate = alpha.needsUpdate = true;
    geometry.instanceCount = segments.length;
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
