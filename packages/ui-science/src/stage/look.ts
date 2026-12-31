/**
 * The light of the stage, once, for both the shaders and the legend. Shading is done in linear light and
 * tone mapped with Khronos PBR Neutral: it rolls highlights off like film but leaves hues alone, so a
 * color can still be read as a value. (ACES misses the legend colors by up to 35 of 255.)
 */
import { hexRgb, type Rgb } from "./colormap.ts";

type V = readonly [number, number, number];
const unit = (v: V): V => {
  const n = Math.hypot(...v);
  return [v[0] / n, v[1] / n, v[2] / n];
};

/** All directions are relative to the camera: the studio turns with it. */
export const LIGHT = {
  key: unit([-0.5, 0.7, 0.5]),
  keyColor: [1.82, 1.66, 1.46] as V,
  wrap: 0.12,
  fill: unit([0.75, 0.05, 0.66]),
  fillColor: [0.05, 0.065, 0.1] as V,
  sky: [0.19, 0.245, 0.35] as V,
  ground: [0.05, 0.044, 0.042] as V,
  /** A weak cool light from behind that parts silhouettes from what lies behind them. */
  rim: unit([0.6, 0.45, -0.66]),
  rimColor: [0.2, 0.36, 0.7] as V,
};

/** A soft box of the studio, seen in reflections. */
type Box = { dir: V; half: readonly [number, number]; radiance: V };
export const BOXES: readonly Box[] = [
  { dir: LIGHT.key, half: [0.55, 0.42], radiance: [1.7, 1.62, 1.52] },
  { dir: unit([0.92, 0.05, 0.38]), half: [0.1, 0.55], radiance: [0.55, 0.65, 0.85] },
  { dir: unit([0.15, 0.82, -0.55]), half: [0.55, 0.2], radiance: [0.9, 1.0, 1.25] },
];

export type Material = { readonly roughness: number; readonly metalness: number };

const METALS = new Set([3, 4, 11, 12, 13]);

/** By atomic number; 0 is a particle of a model without chemistry. */
export function material(z: number): Material {
  if (METALS.has(z)) return { roughness: 0.4, metalness: 0.45 };
  if (z === 1) return { roughness: 0.54, metalness: 0 };
  if (z === 6) return { roughness: 0.58, metalness: 0 };
  // Noble gases and the particles that model them are a little smoother.
  if (z === 2 || z === 10 || z === 18) return { roughness: 0.46, metalness: 0 };
  return { roughness: 0.5, metalness: 0 };
}

const vec3 = (v: V) => `vec3(${v.map((x) => x.toFixed(5)).join(",")})`;

/** The same numbers as GLSL. */
export const LIGHT_GLSL = /* glsl */ `
const vec3 KEY = ${vec3(LIGHT.key)};
const vec3 KEY_COLOR = ${vec3(LIGHT.keyColor)};
const float WRAP = ${LIGHT.wrap.toFixed(5)};
const vec3 FILL = ${vec3(LIGHT.fill)};
const vec3 FILL_COLOR = ${vec3(LIGHT.fillColor)};
const vec3 SKY = ${vec3(LIGHT.sky)};
const vec3 GROUND = ${vec3(LIGHT.ground)};
const vec3 RIM = ${vec3(LIGHT.rim)};
const vec3 RIM_COLOR = ${vec3(LIGHT.rimColor)};

/* One soft box: a rectangle on the sky, blurred by the roughness. Its energy stays the same. */
float softbox(vec3 r, vec3 dir, vec2 half_, float roughness) {
  float towards = dot(r, dir);
  if (towards <= 0.05) return 0.0;
  vec3 u = normalize(cross(abs(dir.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0), dir));
  vec3 v = cross(dir, u);
  vec2 p = vec2(dot(r, u), dot(r, v)) / towards;
  float blur = 0.04 + roughness * roughness * 1.3;
  vec2 cover = smoothstep(-blur, blur, half_ - abs(p));
  vec2 spread = half_ / (half_ + blur * 0.6);
  return cover.x * cover.y * spread.x * spread.y;
}

vec3 studio(vec3 r, float roughness, float keyVisible) {
  vec3 color = mix(GROUND * 0.5, SKY * 0.75, smoothstep(-0.7, 0.8, r.y));
  // Behind the subject the studio is dark, so silhouettes get no bright outline.
  color *= mix(0.35, 1.0, smoothstep(-0.8, 0.3, r.z));
${BOXES.map((b, i) => `  color += ${vec3(b.radiance)} * softbox(r, ${vec3(b.dir)}, vec2(${b.half[0]}, ${b.half[1]}), roughness)${i === 0 ? " * keyVisible" : ""};`).join("\n")}
  return color;
}

/* Fit of the split-sum environment BRDF (Karis). */
vec3 environmentBrdf(vec3 f0, float roughness, float nv) {
  vec4 r = roughness * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
  vec2 ab = vec2(-1.04, 1.04) * a + r.zw;
  return f0 * ab.x + clamp(50.0 * f0.g, 0.0, 1.0) * ab.y;
}

/*
 * Linear radiance of a surface; n and v are in view space, as is the studio.
 * ao darkens the ambient light, shadow the key light.
 */
vec3 shade(vec3 albedo, float roughness, float metalness, vec3 n, vec3 v, vec3 irradiance, float ao, float shadow) {
  float nv = clamp(dot(n, v), 1e-3, 1.0);
  float nl = dot(n, KEY);
  vec3 f0 = mix(vec3(0.04), albedo, metalness);
  vec3 reflected = environmentBrdf(f0, roughness, nv);
  float wrapped = clamp((nl + WRAP) / (1.0 + WRAP), 0.0, 1.0);
  vec3 diffuse = albedo * (1.0 - metalness) * (1.0 - reflected);
  vec3 color = diffuse * (irradiance + KEY_COLOR * wrapped * shadow * mix(1.0, ao, 0.35));
  // A soft glow of the color across the terminator, as light does inside a waxy body.
  float terminator = smoothstep(-0.45, 0.0, nl) * (1.0 - smoothstep(0.0, 0.45, nl));
  color += diffuse * mix(albedo, vec3(1.0, 0.55, 0.35), 0.25) * terminator * 0.3 * mix(0.35, 1.0, shadow) * ao;
  float occluded = clamp(ao * ao + 0.15 * ao, 0.0, 1.0);
  color += studio(reflect(-v, n), roughness, shadow) * reflected * occluded;
  // A thin clear coat: a broad reflection of the window, faint head on and stronger at the edge.
  float coat = 0.035 + 0.5 * pow(1.0 - nv, 4.0);
  color += studio(reflect(-v, n), 0.34, shadow) * coat * occluded;
  float behind = smoothstep(-0.3, 0.7, dot(n, RIM));
  color += RIM_COLOR * pow(1.0 - nv, 3.0) * behind * mix(vec3(0.35), albedo, 0.65) * ao;
  return color;
}

vec3 surface(vec3 albedo, float roughness, float metalness, vec3 n, vec3 v, float ao, float shadow) {
  vec3 irradiance = mix(GROUND, SKY, n.y * 0.5 + 0.5) + FILL_COLOR * max(dot(n, FILL), 0.0);
  return shade(albedo, roughness, metalness, n, v, irradiance * ao, ao, shadow);
}

/* Khronos PBR Neutral. */
vec3 tonemap(vec3 color) {
  float low = min(color.r, min(color.g, color.b));
  color -= low < 0.08 ? low - 6.25 * low * low : 0.04;
  float peak = max(color.r, max(color.g, color.b));
  if (peak < 0.76) return color;
  float d = 0.24;
  float next = 1.0 - d * d / (peak + d - 0.76);
  color *= next / peak;
  float g = 1.0 - 1.0 / (0.15 * (peak - next) + 1.0);
  return mix(color, vec3(next), g);
}

vec3 toSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
`;

export const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const toSrgb = (c: number) => {
  const x = Math.min(Math.max(c, 0), 1);
  return x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055;
};

export function tonemap([r, g, b]: V): Rgb {
  const low = Math.min(r, g, b);
  const offset = low < 0.08 ? low - 6.25 * low * low : 0.04;
  let c: Rgb = [r - offset, g - offset, b - offset];
  const peak = Math.max(...c);
  if (peak < 0.76) return c;
  const next = 1 - 0.24 ** 2 / (peak + 0.24 - 0.76);
  c = c.map((x) => (x * next) / peak) as Rgb;
  const mix = 1 - 1 / (0.15 * (peak - next) + 1);
  return c.map((x) => x + (next - x) * mix) as Rgb;
}

const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/** What `surface` above gives where a ball faces the viewer, lit and unoccluded, as linear light. */
function facing(albedo: V, m: Material): Rgb {
  const n: V = [0, 0, 1];
  const nl = dot(n, LIGHT.key);
  const wrapped = Math.max(0, Math.min(1, (nl + LIGHT.wrap) / (1 + LIGHT.wrap)));
  const fill = Math.max(dot(n, LIGHT.fill), 0);
  const terminator = smooth(-0.45, 0, nl) * (1 - smooth(0, 0.45, nl));
  const r = [-m.roughness + 1, -0.0275 * m.roughness + 0.0425, -0.572 * m.roughness + 1.04, 0.022 * m.roughness - 0.04] as const;
  const a = Math.min(r[0] * r[0], 2 ** -9.28) * r[0] + r[1];
  const ab = [-1.04 * a + r[2], 1.04 * a + r[3]] as const;
  // Seen head on the ball mirrors straight back at the camera, where the studio has no box.
  const sky = smooth(-0.7, 0.8, 0);
  const f0 = albedo.map((c) => 0.04 + (c - 0.04) * m.metalness);
  return [0, 1, 2].map((d) => {
    const reflected = f0[d]! * ab[0] + Math.min(Math.max(50 * f0[1]!, 0), 1) * ab[1];
    const diffuse = albedo[d]! * (1 - m.metalness) * (1 - reflected);
    const irradiance = (LIGHT.ground[d]! + LIGHT.sky[d]!) / 2 + LIGHT.fillColor[d]! * fill;
    const env = LIGHT.ground[d]! * 0.5 * (1 - sky) + LIGHT.sky[d]! * 0.75 * sky;
    return diffuse * (irradiance + LIGHT.keyColor[d]! * wrapped) + diffuse * (albedo[d]! * 0.75 + [1, 0.55, 0.35][d]! * 0.25) * terminator * 0.3 + env * (reflected + 0.035);
  }) as Rgb;
}

/** The sRGB color on screen at the middle of a ball of this albedo. */
export function onScreen(albedo: V, m: Material): Rgb {
  return tonemap(facing(albedo, m)).map(toSrgb) as Rgb;
}

/**
 * The linear albedo that makes the middle of a ball show the sRGB color `target`. A color the light
 * cannot produce comes out as near as it can.
 */
export function albedoFor(target: V, m: Material): Rgb {
  const want = target.map(toLinear);
  const albedo = want.slice() as Rgb;
  for (let step = 0; step < 40; step += 1) {
    const got = tonemap(facing(albedo, m));
    for (let d = 0; d < 3; d += 1) albedo[d] = Math.min(Math.max(albedo[d]! + 0.7 * (want[d]! - got[d]!), 0), 1);
  }
  return albedo;
}

export const hexOf = (c: V) => `#${c.map((x) => Math.round(Math.min(Math.max(x, 0), 1) * 255).toString(16).padStart(2, "0")).join("")}`;

/** The color a ball of `color` really shows, for a legend swatch. */
export const shownHex = (color: V | string, m: Material) => hexOf(onScreen(albedoFor(typeof color === "string" ? hexRgb(color) : color, m), m));
