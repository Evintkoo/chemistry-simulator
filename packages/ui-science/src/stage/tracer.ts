/** Feeds the ray tracer with the atoms and runs its passes on the G-buffer of the pipeline. */
import {
  DataTexture, FloatType, GLSL3, HalfFloatType, LinearFilter, Matrix4, Mesh, NearestFilter, OrthographicCamera,
  PlaneGeometry, RawShaderMaterial, RGBAFormat, Scene, Vector2, Vector3, Vector4, type Camera, type IUniform,
  type Texture, type WebGLRenderer, WebGLRenderTarget,
} from "three";
import { buildGrid } from "./rtgrid.ts";
import { SCREEN_VERTEX } from "./shaders.ts";
import { DENOISE_FRAGMENT, GATHER_FRAGMENT, TRACE_FRAGMENT } from "./traceShaders.ts";

/** More atoms than this are only rasterised. */
export const MAX_TRACED = 4096;
export const MAX_CAPSULES = 48;
const WIDTH = 1024;

export type Spheres = {
  positions: Float32Array;
  radius: Float32Array;
  /** [N,3] linear albedo, as drawn. */
  albedo: Float32Array;
  /** [N,4] as written by `openness`; only the fourth is used. */
  open: Float32Array | null;
  /** Bonds as capsules. */
  capsules: readonly { from: ArrayLike<number>; to: ArrayLike<number>; radius: number; color: ArrayLike<number> }[];
};

const u = <T>(value: T) => ({ value });

function data(values: Float32Array): DataTexture {
  const rows = Math.max(1, Math.ceil(values.length / 4 / WIDTH));
  const full = new Float32Array(4 * WIDTH * rows);
  full.set(values);
  const texture = new DataTexture(full, WIDTH, rows, RGBAFormat, FloatType);
  texture.needsUpdate = true;
  return texture;
}

export class Tracer {
  private readonly renderer: WebGLRenderer;
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad = new PlaneGeometry(2, 2);
  private textures: DataTexture[] = [];
  private frame = 0;
  private latest = 0;
  private readonly before = new Matrix4();
  private readonly raw: WebGLRenderTarget;
  private readonly history: [WebGLRenderTarget, WebGLRenderTarget];
  private readonly smooth: [WebGLRenderTarget, WebGLRenderTarget];
  private readonly trace;
  private readonly gather;
  private readonly denoise;

  constructor(renderer: WebGLRenderer, depth: Texture, normal: Texture) {
    this.renderer = renderer;
    const options = { depthBuffer: false, type: HalfFloatType, magFilter: NearestFilter, minFilter: NearestFilter } as const;
    this.raw = new WebGLRenderTarget(1, 1, options);
    const history = () => new WebGLRenderTarget(1, 1, { ...options, count: 2, magFilter: LinearFilter, minFilter: LinearFilter });
    this.history = [history(), history()];
    this.smooth = [new WebGLRenderTarget(1, 1, options), new WebGLRenderTarget(1, 1, options)];
    const list = <T>(make: () => T) => Array.from({ length: MAX_CAPSULES }, make);
    this.trace = this.pass(TRACE_FRAGMENT, {
      uDepth: u(depth), uNormal: u(normal), uProjection: u(new Matrix4()), uSpheres: u(null), uSurfaces: u(null), uCells: u(null),
      uItems: u(null), uGridOrigin: u(new Vector3()), uCell: u(1), uDims: u(new Vector3(1, 1, 1)), uCapsules: u(0),
      uCapA: u(list(() => new Vector4())), uCapB: u(list(() => new Vector4())), uCapColor: u(list(() => new Vector3())),
      uCameraWorld: u(new Matrix4()), uFrame: u(0),
    });
    this.gather = this.pass(GATHER_FRAGMENT, {
      uDepth: u(depth), uProjection: u(new Matrix4()), uInput: u(this.raw.texture), uHistory: u(null), uHistoryInfo: u(null),
      uCameraWorld: u(new Matrix4()), uBefore: u(new Matrix4()), uWeight: u(1), uRadius: u(1),
    });
    this.denoise = this.pass(DENOISE_FRAGMENT, {
      uDepth: u(depth), uNormal: u(normal), uProjection: u(new Matrix4()), uInput: u(null), uHistoryInfo: u(null),
      uStep: u(new Vector2()), uRadius: u(1),
    });
  }

  private pass(fragment: string, uniforms: Record<string, IUniform>): { scene: Scene; uniforms: Record<string, IUniform> } {
    const material = new RawShaderMaterial({
      glslVersion: GLSL3, vertexShader: SCREEN_VERTEX, fragmentShader: fragment, uniforms, depthTest: false, depthWrite: false,
    });
    const mesh = new Mesh(this.quad, material);
    mesh.frustumCulled = false;
    const scene = new Scene();
    scene.add(mesh);
    return { scene, uniforms };
  }

  /** The same frames again: a saved picture is the same every time. */
  restart(): void {
    this.frame = 0;
  }

  setSize(width: number, height: number): void {
    for (const t of [this.raw, ...this.history, ...this.smooth]) t.setSize(width, height);
  }

  /** The atoms as they are now. */
  setScene(s: Spheres): void {
    const count = s.radius.length;
    const spheres = new Float32Array(4 * count);
    const surfaces = new Float32Array(4 * count);
    for (let i = 0; i < count; i += 1) {
      for (let d = 0; d < 3; d += 1) {
        spheres[4 * i + d] = s.positions[3 * i + d]!;
        surfaces[4 * i + d] = s.albedo[3 * i + d]!;
      }
      spheres[4 * i + 3] = s.radius[i]!;
      surfaces[4 * i + 3] = s.open === null ? 1 : s.open[4 * i + 3]!;
    }
    const grid = buildGrid(s.positions, s.radius);
    for (const t of this.textures) t.dispose();
    this.textures = [data(spheres), data(surfaces), data(grid.cells), data(grid.items)];
    const to = this.trace.uniforms;
    ["uSpheres", "uSurfaces", "uCells", "uItems"].forEach((name, i) => (to[name]!.value = this.textures[i]));
    (to["uGridOrigin"]!.value as Vector3).set(...grid.origin);
    (to["uDims"]!.value as Vector3).set(...grid.dims);
    to["uCell"]!.value = grid.cell;
    const capsules = s.capsules.slice(0, MAX_CAPSULES);
    to["uCapsules"]!.value = capsules.length;
    capsules.forEach((c, i) => {
      (to["uCapA"]!.value as Vector4[])[i]!.set(c.from[0]!, c.from[1]!, c.from[2]!, c.radius);
      (to["uCapB"]!.value as Vector4[])[i]!.set(c.to[0]!, c.to[1]!, c.to[2]!, 0);
      (to["uCapColor"]!.value as Vector3[])[i]!.set(c.color[0]!, c.color[1]!, c.color[2]!);
    });
  }

  private draw(pass: { scene: Scene }, into: WebGLRenderTarget): void {
    this.renderer.setRenderTarget(into);
    this.renderer.render(pass.scene, this.camera);
  }

  /**
   * Traces one more frame and returns the light gathered so far: irradiance, and in alpha the share of
   * the key light that arrives. `weight` is the least share of the new frame: 1 forgets the past, 0
   * averages everything.
   */
  render(camera: Camera & { projectionMatrix: Matrix4 }, radius: number, weight: number, samples: number): Texture {
    this.frame = (this.frame + 1) % 4096;
    const t = this.trace.uniforms;
    for (const pass of [this.trace, this.gather, this.denoise]) (pass.uniforms["uProjection"]!.value as Matrix4).copy(camera.projectionMatrix);
    (t["uCameraWorld"]!.value as Matrix4).copy(camera.matrixWorld);
    t["uFrame"]!.value = this.frame;
    this.draw(this.trace, this.raw);

    const next = 1 - this.latest;
    const g = this.gather.uniforms;
    (g["uCameraWorld"]!.value as Matrix4).copy(camera.matrixWorld);
    (g["uBefore"]!.value as Matrix4).copy(this.before);
    g["uHistory"]!.value = this.history[this.latest]!.textures[0];
    g["uHistoryInfo"]!.value = this.history[this.latest]!.textures[1];
    g["uWeight"]!.value = weight;
    g["uRadius"]!.value = radius;
    this.draw(this.gather, this.history[next]!);
    this.latest = next;
    this.before.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

    const d = this.denoise.uniforms;
    d["uHistoryInfo"]!.value = this.history[next]!.textures[1];
    d["uRadius"]!.value = radius;
    let input = this.history[next]!.textures[0]!;
    const steps = samples > 48 ? [1] : [1, 2, 4];
    steps.forEach((step, i) => {
      d["uInput"]!.value = input;
      (d["uStep"]!.value as Vector2).set(step / this.raw.width, step / this.raw.height);
      this.draw(this.denoise, this.smooth[i % 2]!);
      input = this.smooth[i % 2]!.texture;
    });
    return input;
  }

  dispose(): void {
    for (const t of [this.raw, ...this.history, ...this.smooth, ...this.textures]) t.dispose();
    for (const pass of [this.trace, this.gather, this.denoise]) ((pass.scene.children[0] as Mesh).material as RawShaderMaterial).dispose();
    this.quad.dispose();
  }
}
