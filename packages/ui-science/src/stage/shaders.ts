/**
 * GLSL of the stage (GLSL 3, for three's RawShaderMaterial). Atoms and bonds write what they are into a
 * G-buffer, light is worked out once per pixel, and everything see-through is laid over the result.
 */
import { LIGHT_GLSL } from "./look.ts";

const HEAD = /* glsl */ `precision highp float;
precision highp int;
`;

/* ---------------------------------------------------------------- geometry into the G-buffer */

export const SPHERE_VERTEX = HEAD + /* glsl */ `
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
in vec3 position;
in vec3 iPosition;
in vec3 iColor;
in float iRadius;
in vec2 iMaterial;
in float iMark;
in vec4 iOpen;
in vec3 iMotion;     // world step since the picture before
out vec3 vView;
flat out vec4 vMotion;
flat out vec4 vOpen;
flat out vec3 vCenter;
flat out vec3 vColor;
flat out float vRadius;
flat out vec2 vMaterial;
flat out float vMark;
void main() {
  vCenter = (modelViewMatrix * vec4(iPosition, 1.0)).xyz;
  vColor = iColor;
  vRadius = iRadius;
  vMaterial = iMaterial;
  vMark = iMark;
  vOpen = vec4(mat3(modelViewMatrix) * iOpen.xyz, iOpen.w);
  // Which atom a pixel shows, so that its light can follow it.
  vMotion = vec4(iMotion, float(gl_InstanceID + 1));
  if (projectionMatrix[2][3] < -0.5) {
    // Perspective: a quad facing the eye, wide enough for the sphere's outline.
    float d = length(vCenter);
    float grow = iRadius * d / sqrt(max(d * d - iRadius * iRadius, 1e-4)) * 1.05;
    vec3 forward = vCenter / d;
    vec3 right = normalize(cross(forward, vec3(0.0, 1.0, 0.0)));
    vec3 up = cross(right, forward);
    vView = vCenter + (right * position.x + up * position.y) * grow;
  } else {
    // The light's parallel rays.
    vView = vCenter + vec3(position.xy * iRadius * 1.05, 0.0);
  }
  gl_Position = projectionMatrix * vec4(vView, 1.0);
}
`;

const HIT = /* glsl */ `
uniform mat4 projectionMatrix;
in vec3 vView;
flat in vec3 vCenter;
flat in float vRadius;
/* Where the ray of this pixel meets the sphere, or discards. */
vec3 hit() {
  bool perspective = projectionMatrix[2][3] < -0.5;
  vec3 origin = perspective ? vec3(0.0) : vec3(vView.xy, 0.0);
  vec3 ray = perspective ? normalize(vView) : vec3(0.0, 0.0, -1.0);
  vec3 to = vCenter - origin;
  float along = dot(ray, to);
  float h = vRadius * vRadius - (dot(to, to) - along * along);
  if (h < 0.0) discard;
  return origin + ray * (along - sqrt(h));
}
float depthOf(vec3 p) {
  vec4 clip = projectionMatrix * vec4(p, 1.0);
  return clip.z / clip.w * 0.5 + 0.5;
}
`;

export const SPHERE_FRAGMENT = HEAD + HIT + /* glsl */ `
flat in vec3 vColor;
flat in vec2 vMaterial;
flat in float vMark;
flat in vec4 vOpen;
flat in vec4 vMotion;
layout(location = 0) out vec4 gAlbedo;
layout(location = 1) out vec4 gNormal;
layout(location = 2) out vec4 gMotion;
void main() {
  vec3 p = hit();
  vec3 n = normalize(p - vCenter);
  // The length of the normal carries how open this side of the atom is to the light around the crowd.
  float open = clamp(vOpen.w * (1.0 + 1.8 * dot(n, vOpen.xyz)), 0.05, 1.0);
  gAlbedo = vec4(vColor, vMaterial.x);
  gNormal = vec4(n * open, vMaterial.y + (vMark > 0.5 ? 2.0 : 0.0));
  gMotion = vMotion;
  gl_FragDepth = depthOf(p);
}
`;

export const SPHERE_SHADOW_FRAGMENT = HEAD + HIT + /* glsl */ `
flat in vec3 vColor;
flat in vec2 vMaterial;
flat in float vMark;
out vec4 color;
void main() {
  color = vec4(1.0);
  gl_FragDepth = depthOf(hit());
}
`;

/**
 * A bond is turned on a lathe from two ends. Near each atom it swells into a fillet that meets the ball
 * along its tangent, so the joint is smooth.
 */
export const BOND_VERTEX = HEAD + /* glsl */ `
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
uniform float uBondRadius;
in vec3 position;
in vec3 iStart;
in vec3 iEnd;
in vec3 iStartColor;
in vec3 iEndColor;
in vec4 iStartBall; // radius, roughness, metalness, unused
in vec4 iEndBall;
out vec3 vNormal;
out float vAlong;
flat out vec3 vStartColor;
flat out vec3 vEndColor;
flat out vec4 vStartBall;
flat out vec4 vEndBall;

/* Radius and slope at distance x from the atom's center along the bond. */
vec2 profile(float x, float ball) {
  float rb = uBondRadius;
  float r0 = min(ball * 0.93, rb * 1.2);
  if (r0 <= rb) return vec2(rb, 0.0);
  float x0 = sqrt(ball * ball - r0 * r0);
  // The width that makes the fillet's slope equal the ball's where they meet.
  float w = min((r0 - rb) * r0 / max(x0, 1e-4), rb * 0.9);
  float extra = (r0 - rb) * exp(-max(x - x0, 0.0) / w);
  return vec2(rb + extra, -extra / w);
}

void main() {
  vec3 axis = iEnd - iStart;
  float length_ = length(axis);
  vec3 a = axis / length_;
  vec3 side = normalize(cross(a, abs(a.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 other = cross(side, a);
  vec3 around = side * position.x + other * position.z;

  // position.y runs 0..1; its cube packs rings near the two ends, where the radius changes.
  float t = position.y;
  float s = t < 0.5 ? 0.5 * pow(2.0 * t, 1.8) : 1.0 - 0.5 * pow(2.0 * (1.0 - t), 1.8);
  float startAt = sqrt(max(iStartBall.x * iStartBall.x - pow(min(iStartBall.x * 0.93, uBondRadius * 1.2), 2.0), 0.0));
  float endAt = sqrt(max(iEndBall.x * iEndBall.x - pow(min(iEndBall.x * 0.93, uBondRadius * 1.2), 2.0), 0.0));
  float x = mix(startAt * 0.96, length_ - endAt * 0.96, s);
  vec2 first = profile(x, iStartBall.x);
  vec2 last = profile(length_ - x, iEndBall.x);
  bool nearStart = first.x > last.x;
  float radius = nearStart ? first.x : last.x;
  float slope = nearStart ? first.y : -last.y;

  vAlong = x / length_;
  vec4 view = modelViewMatrix * vec4(iStart + a * x + around * radius, 1.0);
  vNormal = mat3(modelViewMatrix) * normalize(around - a * slope);
  vStartColor = iStartColor;
  vEndColor = iEndColor;
  vStartBall = iStartBall;
  vEndBall = iEndBall;
  gl_Position = projectionMatrix * view;
}
`;

export const BOND_FRAGMENT = HEAD + /* glsl */ `
in vec3 vNormal;
in float vAlong;
flat in vec3 vStartColor;
flat in vec3 vEndColor;
flat in vec4 vStartBall;
flat in vec4 vEndBall;
layout(location = 0) out vec4 gAlbedo;
layout(location = 1) out vec4 gNormal;
layout(location = 2) out vec4 gMotion;
void main() {
  float m = smoothstep(0.47, 0.53, vAlong);
  gAlbedo = vec4(mix(vStartColor, vEndColor, m), mix(vStartBall.y, vEndBall.y, m));
  gNormal = vec4(normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0), mix(vStartBall.z, vEndBall.z, m));
  gMotion = vec4(0.0);
}
`;

export const BOND_SHADOW_FRAGMENT = HEAD + /* glsl */ `
in vec3 vNormal;
in float vAlong;
flat in vec3 vStartColor;
flat in vec3 vEndColor;
flat in vec4 vStartBall;
flat in vec4 vEndBall;
out vec4 color;
void main() { color = vec4(1.0); }
`;

/* ---------------------------------------------------------------- full screen passes */

export const SCREEN_VERTEX = HEAD + /* glsl */ `
in vec3 position;
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const VIEW = /* glsl */ `
uniform sampler2D uDepth;
uniform mat4 uProjection;
float viewDistance(float d) {
  float z = d * 2.0 - 1.0;
  return uProjection[3][2] / (z + uProjection[2][2]);
}
vec3 viewPosition(vec2 uv, float depth) {
  float z = viewDistance(depth);
  return vec3((uv * 2.0 - 1.0 + uProjection[2].xy) * z / vec2(uProjection[0][0], uProjection[1][1]), -z);
}
float noise4(vec2 pixel) {
  vec2 c = mod(floor(pixel), 4.0);
  return mod(c.x * 5.0 + c.y * 11.0, 16.0) / 16.0;
}
`;

/** Half size: red is how open a point is to the ambient light, green how much of the key light reaches it. */
export const VISIBILITY_FRAGMENT = HEAD + LIGHT_GLSL + VIEW + /* glsl */ `
uniform sampler2D uNormal;
uniform sampler2D uShadow;
uniform mat4 uViewToShadow;
uniform vec2 uSize;
uniform float uRadius;      // a typical atom radius
uniform float uShadowDepth; // world length of the shadow camera's depth range
uniform float uShadowWidth; // world width of the shadow map
uniform int uAoSamples;
uniform bool uShadows;
in vec2 vUv;
out vec4 color;

float occlusion(vec3 p, vec3 n, float reach, float turn) {
  float screen = clamp(reach * uProjection[1][1] * uSize.y * 0.5 / -p.z, 3.0, 200.0);
  float sum = 0.0;
  for (int i = 0; i < uAoSamples; i++) {
    float r = (float(i) + 0.5) / float(uAoSamples);
    float angle = turn * 6.2831853 + float(i) * 2.39996323;
    vec2 at = vUv + vec2(cos(angle), sin(angle)) * sqrt(r) * screen / uSize;
    float depth = texture(uDepth, at).x;
    if (depth >= 1.0) continue;
    vec3 v = viewPosition(at, depth) - p;
    float d2 = dot(v, v);
    // How much of the sky above the point this neighbour covers, fading with its distance.
    float range = clamp(1.0 - d2 / (reach * reach * 2.5), 0.0, 1.0);
    sum += max(dot(n, v) * inversesqrt(d2 + 1e-5) - 0.08, 0.0) * range * range;
  }
  return sum / float(uAoSamples);
}

float shadowAt(vec3 p, vec3 n, float turn) {
  // Where the light only grazes, the map cannot tell a surface from its own shadow.
  float facing = smoothstep(0.02, 0.3, dot(n, KEY));
  if (facing <= 0.0) return 1.0;
  vec4 s = uViewToShadow * vec4(p + n * uRadius * 0.2, 1.0);
  vec3 at = s.xyz / s.w * 0.5 + 0.5;
  if (at.x <= 0.0 || at.x >= 1.0 || at.y <= 0.0 || at.y >= 1.0) return 1.0;
  float receiver = at.z - uRadius * 0.25 / uShadowDepth;
  // Far blockers give soft shadows, near ones sharp: first find how far they are.
  float search = uRadius * 2.2 / uShadowWidth;
  float blockers = 0.0;
  float count = 0.0;
  for (int i = 0; i < 8; i++) {
    float angle = turn * 6.2831853 + float(i) * 2.39996323;
    float d = texture(uShadow, at.xy + vec2(cos(angle), sin(angle)) * sqrt((float(i) + 0.5) / 8.0) * search).x;
    if (d < receiver) {
      blockers += d;
      count += 1.0;
    }
  }
  if (count == 0.0) return 1.0;
  float gap = (receiver - blockers / count) * uShadowDepth;
  float spread = clamp(gap * 0.13, uRadius * 0.14, uRadius * 1.2) / uShadowWidth;
  float lit = 0.0;
  for (int i = 0; i < 16; i++) {
    float angle = -turn * 6.2831853 + float(i) * 2.39996323;
    float d = texture(uShadow, at.xy + vec2(cos(angle), sin(angle)) * sqrt((float(i) + 0.5) / 16.0) * spread).x;
    lit += d < receiver ? 0.0 : 1.0;
  }
  return mix(1.0, lit / 16.0, facing);
}

void main() {
  float depth = texture(uDepth, vUv).x;
  if (depth >= 1.0) {
    color = vec4(1.0);
    return;
  }
  vec3 p = viewPosition(vUv, depth);
  vec3 n = normalize(texture(uNormal, vUv).xyz);
  float turn = noise4(gl_FragCoord.xy);
  // Contact darkening close by, and a wider one that lets a crowd read as a body.
  float near = occlusion(p, n, uRadius * 1.3, turn);
  float wide = occlusion(p, n, uRadius * 3.6, turn + 0.37);
  float ao = clamp(1.0 - 1.9 * near, 0.0, 1.0) * clamp(1.0 - 1.6 * wide, 0.3, 1.0);
  color = vec4(ao, uShadows ? mix(0.04, 1.0, shadowAt(p, n, turn)) : 1.0, 0.0, 1.0);
}
`;

/** Blurs the grain of the visibility away without crossing from one surface to another. */
export const BLUR_FRAGMENT = HEAD + VIEW + /* glsl */ `
uniform sampler2D uInput;
uniform vec2 uStep;
uniform float uRadius;
in vec2 vUv;
out vec4 color;
void main() {
  float z = viewDistance(texture(uDepth, vUv).x);
  vec2 sum = vec2(0.0);
  float weights = 0.0;
  for (int i = -3; i < 4; i++) {
    vec2 at = vUv + uStep * (float(i) + 0.5);
    float weight = max(0.0, 1.0 - abs(viewDistance(texture(uDepth, at).x) - z) / (uRadius * 1.2)) + 1e-4;
    sum += texture(uInput, at).xy * weight;
    weights += weight;
  }
  color = vec4(sum / weights, 0.0, 1.0);
}
`;

/** Light on the G-buffer, and the faint floor under a molecule. Output is linear, premultiplied by coverage. */
export const LIGHT_FRAGMENT = HEAD + LIGHT_GLSL + VIEW + /* glsl */ `
uniform sampler2D uAlbedo;
uniform sampler2D uNormal;
uniform sampler2D uVisibility;
uniform sampler2D uMotion;
uniform sampler2D uShadow;
uniform mat4 uCameraWorld;
uniform mat4 uWorldToShadow;
uniform vec2 uVisibilitySize;
uniform vec2 uFog;
uniform float uRadius;
uniform bool uTraced;       // uVisibility then holds traced irradiance and key light
uniform vec3 uFogColor;
uniform float uFloor;       // strength of the floor, 0 for none
uniform float uFloorY;
uniform vec3 uFloorCenter;
uniform float uFloorExtent;
uniform vec2 uFootprint;     // half sides of the box above, 0 for a molecule
uniform int uBallCount;
uniform vec4 uBalls[48];    // center and radius
uniform vec3 uBallColors[48];
in vec2 vUv;
out vec4 color;

/* The half size visibility, taken from the neighbours that lie on the same surface. */
vec4 visibility(float z, vec3 n) {
  vec2 at = vUv * uVisibilitySize - 0.5;
  vec2 base = floor(at);
  vec2 f = at - base;
  vec4 sum = vec4(0.0);
  float weights = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(float(i & 1), float(i >> 1));
    vec2 uv = (base + o + 0.5) / uVisibilitySize;
    // Light of one atom never goes to another.
    float other = texture(uMotion, uv).w == texture(uMotion, vUv).w ? 1.0 : 1e-3;
    float w = (o.x > 0.5 ? f.x : 1.0 - f.x) * (o.y > 0.5 ? f.y : 1.0 - f.y);
    w *= max(0.0, 1.0 - abs(viewDistance(texture(uDepth, uv).x) - z) / uRadius) + 1e-3;
    w *= pow(max(dot(n, normalize(texture(uNormal, uv).xyz)), 0.0), 16.0) + 1e-3;
    w *= other;
    sum += texture(uVisibility, uv) * w;
    weights += w;
  }
  return sum / weights;
}

vec4 floorColor() {
  vec3 eye = uCameraWorld[3].xyz;
  vec3 ray = normalize(mat3(uCameraWorld) * viewPosition(vUv, 0.5));
  if (ray.y >= -0.01) return vec4(0.0);
  vec3 p = eye + ray * ((uFloorY - eye.y) / ray.y);
  // A round pool of floor that dies away, with no edge to be seen.
  float away = length(p.xz - uFloorCenter.xz) / uFloorExtent;
  float edge = exp(-4.0 * away * away) * (1.0 - smoothstep(0.5, 1.0, away));
  if (edge <= 0.0) return vec4(0.0);
  float contact = 0.0;
  vec3 mirror = vec3(ray.x, -ray.y, ray.z);
  float nearest = 1e9;
  vec3 seen = vec3(0.0);
  for (int i = 0; i < 48; i++) {
    if (i >= uBallCount) break;
    vec3 to = uBalls[i].xyz - p;
    float r = uBalls[i].w;
    float d2 = dot(to, to);
    contact += max(to.y, 0.0) / sqrt(d2) * r * r / d2;
    float along = dot(mirror, to);
    float h = r * r - (d2 - along * along);
    if (h > 0.0 && along > 0.0 && along - sqrt(h) < nearest) {
      nearest = along - sqrt(h);
      vec3 n = normalize(p + mirror * nearest - uBalls[i].xyz);
      seen = uBallColors[i] * (0.25 + 0.75 * max(n.y * 0.5 + 0.5, 0.0));
    }
  }
  vec4 s = uWorldToShadow * vec4(p, 1.0);
  vec3 at = s.xyz / s.w * 0.5 + 0.5;
  float lit = 1.0;
  if (at.x > 0.0 && at.x < 1.0 && at.y > 0.0 && at.y < 1.0) {
    lit = 0.0;
    for (int i = 0; i < 16; i++) {
      float angle = float(i) * 2.39996323 + noise4(gl_FragCoord.xy) * 6.2831853;
      vec2 o = vec2(cos(angle), sin(angle)) * sqrt((float(i) + 0.5) / 16.0) * 0.022;
      lit += texture(uShadow, at.xy + o).x < at.z - 0.002 ? 0.0 : 1.0 / 16.0;
    }
  }
  if (uFootprint.x > 0.0) {
    vec2 outside = abs(p.xz - uFloorCenter.xz) - uFootprint * 0.8;
    contact = 0.62 * (1.0 - smoothstep(-0.2, 0.55, length(max(outside, 0.0)) / max(uFootprint.x, uFootprint.y)));
  }
  vec3 base = vec3(0.04, 0.05, 0.074) * mix(0.25, 1.0, lit) * (1.0 - min(contact * 1.3, 0.85));
  float reflectance = nearest < 1e8 ? 0.32 * exp(-nearest * 0.3) : 0.0;
  float alpha = 0.9 * edge * uFloor;
  return vec4((base + seen * reflectance) * alpha, alpha);
}

void main() {
  float depth = texture(uDepth, vUv).x;
  gl_FragDepth = depth;
  if (depth >= 1.0) {
    color = uFloor > 0.0 ? floorColor() : vec4(0.0);
    return;
  }
  vec4 albedo = texture(uAlbedo, vUv);
  vec4 g = texture(uNormal, vUv);
  vec3 p = viewPosition(vUv, depth);
  vec3 n = normalize(g.xyz);
  vec3 v = normalize(-p);
  vec4 seen = visibility(-p.z, n);
  bool marked = g.w > 1.5;
  float metalness = marked ? g.w - 2.0 : g.w;
  float open = clamp(length(g.xyz), 0.0, 1.0);
  vec3 lit;
  if (uTraced) {
    float reaching = clamp(dot(seen.rgb, vec3(0.333)) / 0.16, 0.0, 1.0);
    lit = shade(albedo.rgb, albedo.a, metalness, n, v, seen.rgb, reaching, seen.a);
  } else {
    lit = surface(albedo.rgb, albedo.a, metalness, n, v, seen.x * open, seen.y * mix(0.3, 1.0, open));
  }
  float fade = smoothstep(uFog.x, uFog.y, -p.z) * 0.6;
  lit = mix(lit, uFogColor, fade);
  if (marked) {
    float rim = 1.0 - max(dot(n, v), 0.0);
    lit = mix(lit, vec3(1.6, 1.0, 0.18), smoothstep(0.3, 0.7, rim));
  }
  color = vec4(lit, 1.0);
}
`;

/* ---------------------------------------------------------------- see-through things */

/** The electron cloud: rays march through the field, emitting, absorbing and shading. Premultiplied. */
export const CLOUD_FRAGMENT = HEAD + LIGHT_GLSL + VIEW + /* glsl */ `
precision highp sampler3D;
uniform sampler3D uFieldA;
uniform sampler3D uFieldB;
uniform float uMix;
uniform mat4 uCameraWorld;
uniform mat4 uWorldToField; // world to texture coordinates
uniform vec3 uLightWorld;
uniform vec3 uTexel;        // one grid step in texture coordinates
uniform float uCell;        // length of a grid step
uniform int uSteps;
uniform bool uSigned;
uniform float uLevel;       // the isovalue of an orbital
in vec2 vUv;
out vec4 color;

float field(vec3 t) {
  return mix(texture(uFieldA, t).r, texture(uFieldB, t).r, uMix);
}

vec3 slope(vec3 at) {
  return vec3(
    field(at + vec3(uTexel.x, 0.0, 0.0)) - field(at - vec3(uTexel.x, 0.0, 0.0)),
    field(at + vec3(0.0, uTexel.y, 0.0)) - field(at - vec3(0.0, uTexel.y, 0.0)),
    field(at + vec3(0.0, 0.0, uTexel.z)) - field(at - vec3(0.0, 0.0, uTexel.z)));
}

/* A soft shell around the value iso, a factor wide. */
float shell(float d, float iso, float width) {
  float x = log(max(d, 1e-5) / iso) / width;
  return exp(-x * x);
}

/* Extinction per length unit and the color there. */
vec4 matter(float value) {
  float d = abs(value);
  if (uSigned) {
    float sigma = 0.09 * smoothstep(uLevel * 0.5, uLevel * 2.5, d);
    return vec4(value > 0.0 ? vec3(1.0, 0.36, 0.035) : vec3(0.02, 0.3, 1.0), sigma);
  }
  float sigma = 0.012 * smoothstep(0.008, 0.03, d) + 0.05 * smoothstep(0.06, 0.25, d) + 0.14 * smoothstep(0.3, 1.2, d)
    + 0.3 * shell(d, 0.022, 0.095) + 0.42 * shell(d, 0.15, 0.095);
  vec3 tint = mix(vec3(0.04, 0.17, 0.75), vec3(0.06, 0.55, 0.6), smoothstep(0.04, 0.17, d));
  return vec4(mix(tint, vec3(0.8, 0.75, 0.7), smoothstep(0.3, 1.5, d)), sigma);
}

void main() {
  vec3 eye = uCameraWorld[3].xyz;
  vec3 toPixel = mat3(uCameraWorld) * viewPosition(vUv, 0.5);
  vec3 ray = normalize(toPixel);
  // The box of the field, as the unit cube of texture coordinates.
  vec3 o = (uWorldToField * vec4(eye, 1.0)).xyz;
  vec3 r = mat3(uWorldToField) * ray;
  vec3 a = -o / r;
  vec3 b = (1.0 - o) / r;
  float enter = max(max(max(min(a.x, b.x), min(a.y, b.y)), min(a.z, b.z)), 0.0);
  float leave = min(min(max(a.x, b.x), max(a.y, b.y)), max(a.z, b.z));
  // Stop at the atoms.
  float depth = texture(uDepth, vUv).x;
  if (depth < 1.0) leave = min(leave, length(viewPosition(vUv, depth)));
  if (leave <= enter) {
    color = vec4(0.0);
    return;
  }
  float ds = (leave - enter) / float(uSteps);
  float t = enter + ds * (0.2 + 0.6 * noise4(gl_FragCoord.xy));
  vec3 sum = vec3(0.0);
  float through = 1.0;
  float before = uSigned ? field(o + r * enter) : 0.0;
  for (int i = 0; i < 192; i++) {
    if (i >= uSteps || through < 0.02) break;
    vec3 at = o + r * t;
    t += ds;
    float here = field(at);
    if (uSigned) {
      if ((abs(here) > uLevel) != (abs(before) > uLevel)) {
        // An orbital has a skin at its isovalue: find it exactly, so its outline stays sharp.
        float near = t - 2.0 * ds;
        float far = t - ds;
        bool inside = abs(before) > uLevel;
        for (int k = 0; k < 6; k++) {
          float mid = 0.5 * (near + far);
          if ((abs(field(o + r * mid)) > uLevel) == inside) near = mid;
          else far = mid;
        }
        vec3 s = o + r * far;
        float sign_ = (inside ? before : here) > 0.0 ? 1.0 : -1.0;
        vec3 n = transpose(mat3(uWorldToField)) * slope(s) * -sign_;
        n = dot(n, n) > 0.0 ? normalize(n) : -ray;
        float facing = abs(dot(n, ray));
        float diffuse = clamp((dot(n, uLightWorld) + 0.4) / 1.4, 0.0, 1.0);
        float glint = pow(max(dot(n, normalize(uLightWorld - ray)), 0.0), 40.0);
        float cover = 0.2 + 0.7 * pow(1.0 - facing, 3.0);
        vec3 skin = matter(sign_ * uLevel).rgb * (0.12 + 1.1 * diffuse) + vec3(0.6) * glint;
        sum += through * skin * cover;
        through *= 1.0 - cover;
      }
      before = here;
    }
    vec4 m = matter(here);
    if (m.a < 0.004) continue;
    // From texture to world: the transpose of the linear part.
    vec3 n = transpose(mat3(uWorldToField)) * slope(at) * (uSigned && here < 0.0 ? 1.0 : -1.0);
    n = dot(n, n) > 0.0 ? normalize(n) : -ray;
    // Light that reaches this point through the cloud.
    float depthToLight = 0.0;
    vec3 toLight = mat3(uWorldToField) * uLightWorld;
    for (int j = 1; j <= 3; j++) depthToLight += matter(field(at + toLight * (uCell * 2.5 * float(j)))).a * uCell * 2.5;
    float reach = exp(-depthToLight * 0.8);
    float diffuse = clamp((dot(n, uLightWorld) + 0.6) / 1.6, 0.0, 1.0);
    float scatter = pow(max(dot(ray, uLightWorld), 0.0), 3.0);
    float rim = pow(1.0 - abs(dot(n, ray)), 2.0);
    // A glint where the cloud has a skin, so its shape reads as a form.
    float glint = pow(max(dot(n, normalize(uLightWorld - ray)), 0.0), 28.0) * reach;
    vec3 glow = m.rgb * (0.14 + 1.25 * diffuse * reach + 0.35 * scatter + 0.55 * rim) + vec3(0.55, 0.65, 0.75) * glint;
    float take = 1.0 - exp(-m.a * ds);
    sum += through * glow * take;
    through *= 1.0 - take;
  }
  color = vec4(sum, 1.0 - through);
}
`;

/** Lays a premultiplied picture over what is there. */
export const COPY_FRAGMENT = HEAD + /* glsl */ `
uniform sampler2D uInput;
uniform float uSpread;
in vec2 vUv;
out vec4 color;
void main() {
  // Four taps between texels average 4 x 4 of them: the grain of the marching cancels out.
  vec2 texel = uSpread / vec2(textureSize(uInput, 0));
  color = 0.25 * (texture(uInput, vUv + texel * vec2(-1.0, -1.0)) + texture(uInput, vUv + texel * vec2(1.0, -1.0))
    + texture(uInput, vUv + texel * vec2(-1.0, 1.0)) + texture(uInput, vUv + texel * vec2(1.0, 1.0)));
}
`;

/** A glassy surface: clear where seen head on, brighter at the rim. */
export const SURFACE_VERTEX = HEAD + /* glsl */ `
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
uniform mat3 normalMatrix;
in vec3 position;
in vec3 normal;
out vec3 vView;
out vec3 vNormal;
void main() {
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  vView = view.xyz;
  vNormal = normalMatrix * normal;
  gl_Position = projectionMatrix * view;
}
`;

export const SURFACE_FRAGMENT = HEAD + LIGHT_GLSL + /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
in vec3 vView;
in vec3 vNormal;
out vec4 color;
void main() {
  vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 v = normalize(-vView);
  float facing = abs(dot(n, v));
  float rim = pow(1.0 - facing, 2.5);
  float wrapped = clamp((dot(n, KEY) + 0.5) / 1.5, 0.0, 1.0);
  float alpha = clamp(uOpacity * (0.4 + 2.2 * rim), 0.0, 0.9) * (gl_FrontFacing ? 1.0 : 0.55);
  vec3 body = uColor * (0.25 + 0.9 * wrapped + 0.8 * rim);
  // A polished film: the studio's boxes show in it.
  vec3 mirrored = studio(reflect(-v, n), 0.18, 1.0) * (0.03 + 0.5 * rim) * (gl_FrontFacing ? 1.0 : 0.0);
  color = vec4(body * alpha + mirrored * 0.35, alpha);
}
`;

/** Straight lines of even width on screen with soft edges: the cell, trails and measures. */
export const RIBBON_VERTEX = HEAD + /* glsl */ `
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
uniform vec2 uSize;
uniform vec2 uFog;
uniform float uWidth;
uniform float uFade; // how much farther parts fade
in vec3 position;
in vec3 iStart;
in vec3 iEnd;
in vec2 iAlpha;
out float vAcross;
out float vAlpha;
void main() {
  vec4 a = modelViewMatrix * vec4(iStart, 1.0);
  vec4 b = modelViewMatrix * vec4(iEnd, 1.0);
  vec4 ca = projectionMatrix * a;
  vec4 cb = projectionMatrix * b;
  vec2 along = normalize((cb.xy / cb.w - ca.xy / ca.w) * uSize + 1e-6);
  vec2 normal = vec2(-along.y, along.x);
  float end = position.y;
  vec4 clip = end < 0.5 ? ca : cb;
  float half_ = uWidth * 0.5 + 1.0;
  clip.xy += (normal * position.x * half_ + along * (end * 2.0 - 1.0) * uWidth * 0.3) * 2.0 / uSize * clip.w;
  vAcross = position.x * half_;
  float depth = -(end < 0.5 ? a.z : b.z);
  vAlpha = (end < 0.5 ? iAlpha.x : iAlpha.y) * mix(1.0, 1.0 - uFade, smoothstep(uFog.x, uFog.y, depth));
  gl_Position = clip;
}
`;

export const RIBBON_FRAGMENT = HEAD + /* glsl */ `
uniform vec3 uColor;
uniform float uWidth;
in float vAcross;
in float vAlpha;
out vec4 color;
void main() {
  float alpha = vAlpha * clamp(uWidth * 0.5 + 0.5 - abs(vAcross), 0.0, 1.0);
  color = vec4(uColor * alpha, alpha);
}
`;

/* ---------------------------------------------------------------- camera */

/** Keeps only what is brighter than white, for the bloom. */
export const BRIGHT_FRAGMENT = HEAD + /* glsl */ `
uniform sampler2D uInput;
uniform vec2 uStep;
in vec2 vUv;
out vec4 color;
void main() {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec3 c = texture(uInput, vUv + uStep * (vec2(float(i & 1), float(i >> 1)) - 0.5)).rgb;
    sum += c * max(dot(c, vec3(0.2126, 0.7152, 0.0722)) - 1.1, 0.0) / (dot(c, vec3(0.333)) + 1e-3);
  }
  color = vec4(sum * 0.25, 1.0);
}
`;

export const GLOW_FRAGMENT = HEAD + /* glsl */ `
uniform sampler2D uInput;
uniform vec2 uStep;
in vec2 vUv;
out vec4 color;
void main() {
  vec3 sum = vec3(0.0);
  float weights = 0.0;
  for (int x = -3; x < 4; x++) {
    for (int y = -3; y < 4; y++) {
      float w = exp(-float(x * x + y * y) / 5.0);
      sum += texture(uInput, vUv + uStep * vec2(float(x), float(y))).rgb * w;
      weights += w;
    }
  }
  color = vec4(sum / weights, 1.0);
}
`;

/** A gentle depth of field: nearer and farther than the focus soften by a few pixels. */
export const FOCUS_FRAGMENT = HEAD + VIEW + /* glsl */ `
uniform sampler2D uInput;
uniform vec2 uSize;
uniform float uFocus;
uniform float uRange;    // depth on either side of the focus that stays sharp
uniform float uAperture; // largest blur in pixels
in vec2 vUv;
out vec4 color;

float blurAt(float depth) {
  if (depth >= 1.0) return 0.0;
  float behind = viewDistance(depth) - uFocus;
  float off = abs(behind) - uRange;
  // What is in front of the focus stays nearly sharp.
  return clamp(off / (uRange * 2.2), 0.0, 1.0) * uAperture * (behind < 0.0 ? 0.35 : 1.0);
}

void main() {
  float depth = texture(uDepth, vUv).x;
  float radius = blurAt(depth);
  vec4 centre = texture(uInput, vUv);
  if (radius < 0.5) {
    color = centre;
    return;
  }
  vec4 sum = centre;
  float weights = 1.0;
  for (int i = 0; i < 24; i++) {
    float r = sqrt((float(i) + 0.5) / 24.0) * radius;
    float angle = float(i) * 2.39996323;
    vec2 at = vUv + vec2(cos(angle), sin(angle)) * r / uSize;
    float d = texture(uDepth, at).x;
    // A sharp thing in front must not smear into the blur behind it.
    float w = d < depth ? clamp(blurAt(d) - r + 1.0, 0.0, 1.0) : 1.0;
    sum += texture(uInput, at) * w;
    weights += w;
  }
  color = sum / weights;
}
`;

/** Tone mapping, the bloom and the backdrop. Alpha carries the brightness for the edge smoothing. */
export const FINAL_FRAGMENT = HEAD + LIGHT_GLSL + /* glsl */ `
uniform sampler2D uInput;
uniform sampler2D uGlow;
uniform float uBloom;
uniform vec2 uCanvas;
in vec2 vUv;
out vec4 color;
void main() {
  vec4 scene = texture(uInput, vUv);
  vec3 light = scene.rgb + texture(uGlow, vUv).rgb * uBloom;
  // A soft studio sweep: lighter behind the subject, deep blue towards the corners.
  vec2 q = (vUv - vec2(0.5, 0.6)) * vec2(uCanvas.x / uCanvas.y, 1.15);
  vec3 backdrop = mix(vec3(0.15, 0.185, 0.262), vec3(0.028, 0.036, 0.062), smoothstep(0.0, 1.0, length(q)));
  vec3 mapped = toSrgb(tonemap(light));
  vec3 c = mapped + backdrop * (1.0 - clamp(scene.a, 0.0, 1.0));
  // Dither, so that the slow gradients show no bands.
  c += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  color = vec4(c, dot(c, vec3(0.299, 0.587, 0.114)));
}
`;

/** FXAA: blends along edges, found by brightness. */
export const SMOOTH_FRAGMENT = HEAD + /* glsl */ `
uniform sampler2D uInput;
uniform vec2 uStep; // one texel of the input
in vec2 vUv;
out vec4 color;
void main() {
  vec4 m = texture(uInput, vUv);
  float nw = texture(uInput, vUv + vec2(-1.0, -1.0) * uStep).a;
  float ne = texture(uInput, vUv + vec2(1.0, -1.0) * uStep).a;
  float sw = texture(uInput, vUv + vec2(-1.0, 1.0) * uStep).a;
  float se = texture(uInput, vUv + vec2(1.0, 1.0) * uStep).a;
  float low = min(m.a, min(min(nw, ne), min(sw, se)));
  float high = max(m.a, max(max(nw, ne), max(sw, se)));
  if (high - low < max(0.02, high * 0.1)) {
    color = vec4(m.rgb, 1.0);
    return;
  }
  vec2 dir = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se));
  float reduce = max((nw + ne + sw + se) / 32.0, 1.0 / 128.0);
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + reduce), -8.0, 8.0) * uStep;
  vec4 a = 0.5 * (texture(uInput, vUv - dir / 6.0) + texture(uInput, vUv + dir / 6.0));
  vec4 b = a * 0.5 + 0.25 * (texture(uInput, vUv - dir * 0.5) + texture(uInput, vUv + dir * 0.5));
  color = vec4(b.a < low || b.a > high ? a.rgb : b.rgb, 1.0);
}
`;
