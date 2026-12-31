/** The render targets and the order of the passes. It knows nothing about atoms. */
import {
  AddEquation, type Camera, CustomBlending, DepthTexture, FloatType, HalfFloatType, LinearFilter, Matrix4, Mesh, NearestFilter,
  OneFactor, OneMinusSrcAlphaFactor, OrthographicCamera, PlaneGeometry, RawShaderMaterial, Scene, Vector2, Vector3,
  Vector4, GLSL3, type IUniform, type WebGLRenderer, WebGLRenderTarget,
} from "three";
import type { Level, Quality } from "./quality.ts";
import { QUALITY } from "./quality.ts";
import { type Spheres, Tracer } from "./tracer.ts";
import {
  BLUR_FRAGMENT, BRIGHT_FRAGMENT, CLOUD_FRAGMENT, COPY_FRAGMENT, FINAL_FRAGMENT, FOCUS_FRAGMENT, GLOW_FRAGMENT,
  LIGHT_FRAGMENT, SCREEN_VERTEX, SMOOTH_FRAGMENT, VISIBILITY_FRAGMENT,
} from "./shaders.ts";

type Uniforms = Record<string, IUniform>;
export const MAX_FLOOR_BALLS = 48;

const u = <T>(value: T) => ({ value });

/** A full screen pass. */
function pass(fragment: string, uniforms: Uniforms, over = false): { scene: Scene; material: RawShaderMaterial } {
  const material = new RawShaderMaterial({
    glslVersion: GLSL3, vertexShader: SCREEN_VERTEX, fragmentShader: fragment, uniforms, depthTest: false, depthWrite: false,
    ...(over
      ? { transparent: true, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor }
      : {}),
  });
  const mesh = new Mesh(new PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  const scene = new Scene();
  scene.add(mesh);
  return { scene, material };
}

const target = (options: ConstructorParameters<typeof WebGLRenderTarget>[2] = {}) =>
  new WebGLRenderTarget(1, 1, { depthBuffer: false, type: HalfFloatType, ...options });

export class Pipeline {
  /** Scenes the engine fills: solid things, their shadows, and see-through things in front. */
  readonly solid = new Scene();
  readonly shadowCasters = new Scene();
  readonly over = new Scene();
  readonly lightCamera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  level: Level = "high";

  /** Shared by the shaders of the engine's own objects. */
  readonly size = u(new Vector2(1, 1));
  readonly fog = u(new Vector2(0, 1));

  readonly cloud: Uniforms = {
    uDepth: u(null), uProjection: u(new Matrix4()), uFieldA: u(null), uFieldB: u(null), uMix: u(1),
    uCameraWorld: u(new Matrix4()), uWorldToField: u(new Matrix4()), uLightWorld: u(new Vector3()), uTexel: u(new Vector3()),
    uCell: u(0.2), uSteps: u(96), uSigned: u(false), uLevel: u(0.05),
  };
  readonly light: Uniforms = {
    uDepth: u(null), uProjection: u(new Matrix4()), uAlbedo: u(null), uMotion: u(null), uNormal: u(null), uVisibility: u(null), uShadow: u(null),
    uCameraWorld: u(new Matrix4()), uWorldToShadow: u(new Matrix4()), uVisibilitySize: u(new Vector2(1, 1)), uFog: this.fog,
    uRadius: u(1), uFogColor: u(new Vector3(0.006, 0.009, 0.018)), uFloor: u(0), uFloorY: u(0), uFloorCenter: u(new Vector3()),
    uTraced: u(false), uFloorExtent: u(1), uFootprint: u(new Vector2()), uBallCount: u(0), uBalls: u(Array.from({ length: MAX_FLOOR_BALLS }, () => new Vector4())),
    uBallColors: u(Array.from({ length: MAX_FLOOR_BALLS }, () => new Vector3())),
  };
  private readonly visibility: Uniforms = {
    uDepth: u(null), uProjection: u(new Matrix4()), uNormal: u(null), uShadow: u(null), uViewToShadow: u(new Matrix4()),
    uSize: u(new Vector2(1, 1)), uRadius: this.light["uRadius"]!, uShadowDepth: u(1), uShadowWidth: u(1), uAoSamples: u(12),
    uShadows: u(true),
  };
  private readonly focus: Uniforms = {
    uDepth: u(null), uProjection: u(new Matrix4()), uInput: u(null), uSize: u(new Vector2(1, 1)), uFocus: u(1), uRange: u(1),
    uAperture: u(0),
  };

  private tracer: Tracer | null = null;
  private readonly renderer: WebGLRenderer;
  private readonly flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly gbuffer = target({ count: 3, depthBuffer: true, depthTexture: new DepthTexture(1, 1), magFilter: NearestFilter, minFilter: NearestFilter });
  private readonly shadow = new WebGLRenderTarget(1, 1, { depthTexture: new DepthTexture(1, 1) });
  private readonly half = [target({ magFilter: NearestFilter, minFilter: NearestFilter }), target({ magFilter: NearestFilter, minFilter: NearestFilter })] as const;
  private readonly scene = target({ depthBuffer: true, magFilter: LinearFilter });
  private readonly cloudTarget = target({ magFilter: LinearFilter });
  private readonly glow = [target({ magFilter: LinearFilter }), target({ magFilter: LinearFilter })] as const;
  private readonly focused = target({ magFilter: LinearFilter });
  private readonly picture = new WebGLRenderTarget(1, 1, { depthBuffer: false, magFilter: LinearFilter });

  private readonly passes = {
    visibility: pass(VISIBILITY_FRAGMENT, this.visibility),
    blur: pass(BLUR_FRAGMENT, { uDepth: u(null), uProjection: u(new Matrix4()), uInput: u(null), uStep: u(new Vector2()), uRadius: this.light["uRadius"]! }),
    light: pass(LIGHT_FRAGMENT, this.light),
    cloud: pass(CLOUD_FRAGMENT, this.cloud),
    copy: pass(COPY_FRAGMENT, { uInput: u(null), uSpread: u(1) }, true),
    bright: pass(BRIGHT_FRAGMENT, { uInput: u(null), uStep: u(new Vector2()) }),
    spread: pass(GLOW_FRAGMENT, { uInput: u(null), uStep: u(new Vector2()) }),
    focus: pass(FOCUS_FRAGMENT, this.focus),
    final: pass(FINAL_FRAGMENT, { uInput: u(null), uGlow: u(null), uBloom: u(0), uCanvas: u(new Vector2(1, 1)) }),
    smooth: pass(SMOOTH_FRAGMENT, { uInput: u(null), uStep: u(new Vector2()) }),
  };

  constructor(renderer: WebGLRenderer) {
    this.renderer = renderer;
    // Atom numbers must come out exact.
    this.gbuffer.textures[2]!.type = FloatType;
    // The light pass writes the depth of the G-buffer, so later passes are hidden by the atoms.
    this.passes.light.material.depthTest = true;
    this.passes.light.material.depthWrite = true;
    this.passes.light.material.depthFunc = 1; // always
    this.light["uAlbedo"]!.value = this.gbuffer.textures[0];
    this.light["uMotion"]!.value = this.gbuffer.textures[2];
    for (const uniforms of [this.light, this.visibility]) {
      uniforms["uNormal"]!.value = this.gbuffer.textures[1];
      uniforms["uShadow"]!.value = this.shadow.depthTexture;
    }
    for (const uniforms of [this.light, this.visibility, this.cloud, this.focus, this.passes.blur.material.uniforms]) {
      uniforms["uDepth"]!.value = this.gbuffer.depthTexture;
    }
  }

  get quality(): Quality {
    return QUALITY[this.level];
  }

  /** Sizes of a picture `width` x `height` CSS pixels on a screen of `ratio`. */
  setSize(width: number, height: number, ratio: number): void {
    const scale = this.quality.scale(ratio);
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    this.size.value.set(w, h);
    for (const t of [this.gbuffer, this.scene, this.focused, this.picture]) t.setSize(w, h);
    const halfW = Math.ceil(w / 2);
    const halfH = Math.ceil(h / 2);
    for (const t of [...this.half, this.cloudTarget]) t.setSize(halfW, halfH);
    for (const t of this.glow) t.setSize(Math.ceil(w / 6), Math.ceil(h / 6));
    (this.visibility["uSize"]!.value as Vector2).set(halfW, halfH);
    (this.light["uVisibilitySize"]!.value as Vector2).set(halfW, halfH);
    this.tracer?.setSize(halfW, halfH);
    const shadow = this.quality.shadowSize || 4;
    if (this.shadow.width !== shadow) this.shadow.setSize(shadow, shadow);
  }

  private draw(scene: Scene, camera: Camera, into: WebGLRenderTarget | null, clear = true): void {
    this.renderer.setRenderTarget(into);
    if (clear) this.renderer.clear();
    this.renderer.render(scene, camera);
  }

  private full(name: keyof Pipeline["passes"], into: WebGLRenderTarget | null, set: Record<string, unknown> = {}, clear = true): void {
    const { scene, material } = this.passes[name];
    for (const [key, value] of Object.entries(set)) material.uniforms[key]!.value = value;
    this.draw(scene, this.flat, into, clear);
  }

  restart(): void {
    this.tracer?.restart();
  }

  /** What rays are traced against; the next pictures with `trace` set use it. */
  setSpheres(spheres: Spheres): void {
    if (this.tracer === null) {
      this.tracer = new Tracer(this.renderer, this.gbuffer.depthTexture!, this.gbuffer.textures[1]!, this.gbuffer.textures[2]!);
      this.tracer.setSize(this.half[0].width, this.half[0].height);
    }
    this.tracer.setScene(spheres);
  }

  /**
   * One picture. `light` is the key light's direction in the world; `radius` bounds the system around
   * `center`; `focus` is null when the whole picture must be sharp.
   */
  render(camera: Camera & { projectionMatrix: Matrix4; position: Vector3 }, o: {
    center: Vector3; radius: number; light: Vector3; cloud: boolean; focus: { distance: number; range: number } | null;
    /** Light by ray tracing: least share of the new frame, and frames gathered so far. */
    trace: { weight: number; samples: number } | null;
  }): void {
    const q = this.quality;
    const shadows = q.shadowSize > 0;
    const lc = this.lightCamera;
    const reach = o.radius * 1.5;
    lc.left = lc.bottom = -reach;
    lc.right = lc.top = reach;
    lc.near = reach * 0.1;
    lc.far = reach * 4;
    lc.position.copy(o.center).addScaledVector(o.light, reach * 2);
    lc.up.set(0, 1, 0);
    lc.lookAt(o.center);
    lc.updateProjectionMatrix();
    lc.updateMatrixWorld();
    const worldToShadow = (this.light["uWorldToShadow"]!.value as Matrix4).multiplyMatrices(lc.projectionMatrix, lc.matrixWorldInverse);
    (this.visibility["uViewToShadow"]!.value as Matrix4).multiplyMatrices(worldToShadow, camera.matrixWorld);
    this.visibility["uShadowDepth"]!.value = lc.far - lc.near;
    this.visibility["uShadowWidth"]!.value = reach * 2;
    this.visibility["uShadows"]!.value = shadows;
    this.visibility["uAoSamples"]!.value = q.aoSamples;
    for (const uniforms of [this.light, this.visibility, this.cloud, this.focus, this.passes.blur.material.uniforms]) {
      (uniforms["uProjection"]!.value as Matrix4).copy(camera.projectionMatrix);
    }
    (this.light["uCameraWorld"]!.value as Matrix4).copy(camera.matrixWorld);
    (this.cloud["uCameraWorld"]!.value as Matrix4).copy(camera.matrixWorld);
    (this.cloud["uLightWorld"]!.value as Vector3).copy(o.light);
    this.cloud["uSteps"]!.value = q.cloudSteps;

    this.renderer.setClearColor(0, 0);
    if (shadows) this.draw(this.shadowCasters, lc, this.shadow);
    this.draw(this.solid, camera, this.gbuffer);

    const blur = this.passes.blur.material.uniforms;
    const halfW = this.half[0].width;
    const halfH = this.half[0].height;
    const traced = o.trace !== null && this.tracer !== null;
    this.light["uTraced"]!.value = traced;
    if (traced) {
      const radius = this.light["uRadius"]!.value as number;
      this.light["uVisibility"]!.value = this.tracer!.render(camera, radius, o.trace!.weight, o.trace!.samples);
    } else {
      this.full("visibility", this.half[0]);
      (blur["uStep"]!.value as Vector2).set(1 / halfW, 0);
      this.full("blur", this.half[1], { uInput: this.half[0].texture });
      (blur["uStep"]!.value as Vector2).set(0, 1 / halfH);
      this.full("blur", this.half[0], { uInput: this.half[1].texture });
      this.light["uVisibility"]!.value = this.half[0].texture;
    }
    this.full("light", this.scene);

    if (o.cloud) {
      this.full("cloud", this.cloudTarget);
      const spread = this.cloud["uSigned"]!.value === true ? 0.5 : 1;
      this.full("copy", this.scene, { uInput: this.cloudTarget.texture, uSpread: spread }, false);
    }
    this.draw(this.over, camera, this.scene, false);

    const w = this.scene.width;
    const h = this.scene.height;
    if (q.bloom) {
      (this.passes.bright.material.uniforms["uStep"]!.value as Vector2).set(3 / w, 3 / h);
      this.full("bright", this.glow[0], { uInput: this.scene.texture });
      (this.passes.spread.material.uniforms["uStep"]!.value as Vector2).set(1.6 / this.glow[0].width, 1.6 / this.glow[0].height);
      this.full("spread", this.glow[1], { uInput: this.glow[0].texture });
    }
    let input = this.scene.texture;
    if (q.focus && o.focus !== null) {
      this.focus["uFocus"]!.value = o.focus.distance;
      this.focus["uRange"]!.value = o.focus.range;
      this.focus["uAperture"]!.value = h * 0.0065;
      (this.focus["uSize"]!.value as Vector2).set(w, h);
      this.full("focus", this.focused, { uInput: input });
      input = this.focused.texture;
    }
    const canvas = this.renderer.domElement;
    (this.passes.final.material.uniforms["uCanvas"]!.value as Vector2).set(canvas.width, canvas.height);
    this.full("final", this.picture, { uInput: input, uGlow: this.glow[1].texture, uBloom: q.bloom ? 0.12 : 0 });
    (this.passes.smooth.material.uniforms["uStep"]!.value as Vector2).set(1 / w, 1 / h);
    this.full("smooth", null, { uInput: this.picture.texture });
  }

  dispose(): void {
    this.tracer?.dispose();
    for (const t of [this.gbuffer, this.shadow, ...this.half, this.scene, this.cloudTarget, ...this.glow, this.focused, this.picture]) {
      t.depthTexture?.dispose();
      t.dispose();
    }
    for (const { scene, material } of Object.values(this.passes)) {
      (scene.children[0] as Mesh).geometry.dispose();
      material.dispose();
    }
  }
}
