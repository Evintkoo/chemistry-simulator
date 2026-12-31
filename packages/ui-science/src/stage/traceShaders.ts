/**
 * The ray tracer. Which atom a pixel sees comes from the G-buffer, exact and free of noise; rays then find
 * out how light gets there: a shadow ray to an area light, and one bounce that picks up the sky or the
 * color of the neighbor it hits. Frames are gathered over time and smoothed where they are still grainy.
 */
import { LIGHT_GLSL } from "./look.ts";
import { MAX_PER_CELL, MAX_STEPS } from "./rtgrid.ts";

const HEAD = `precision highp float;
precision highp int;
`;

const VIEW = /* glsl */ `
uniform sampler2D uDepth;
uniform mat4 uProjection;
float viewDistance(float d) {
  return uProjection[3][2] / (d * 2.0 - 1.0 + uProjection[2][2]);
}
vec3 viewPosition(vec2 uv, float depth) {
  float z = viewDistance(depth);
  return vec3((uv * 2.0 - 1.0 + uProjection[2].xy) * z / vec2(uProjection[0][0], uProjection[1][1]), -z);
}
`;

export const TRACE_FRAGMENT = HEAD + LIGHT_GLSL + VIEW + /* glsl */ `
uniform sampler2D uNormal;
uniform sampler2D uSpheres;   // center and radius
uniform sampler2D uSurfaces;  // albedo and openness
uniform sampler2D uCells;
uniform sampler2D uItems;
uniform vec3 uGridOrigin;
uniform float uCell;
uniform ivec3 uDims;
uniform int uCapsules;
uniform vec4 uCapA[48];       // start and radius
uniform vec4 uCapB[48];       // end
uniform vec3 uCapColor[48];
uniform mat4 uCameraWorld;
uniform float uFrame;
uniform int uShadowRays;
in vec2 vUv;
out vec4 color;

ivec2 texel(int i) { return ivec2(i & 1023, i >> 10); }

struct Hit { float t; vec3 normal; vec3 albedo; float open; };

/* The nearest thing along the ray within reach; any = stop at the first. */
bool trace(vec3 o, vec3 d, float reach, bool any_, out Hit hit) {
  hit.t = reach;
  bool found = false;
  for (int i = 0; i < 48; i++) {
    if (i >= uCapsules) break;
    vec3 a = uCapA[i].xyz;
    vec3 ba = uCapB[i].xyz - a;
    vec3 oa = o - a;
    float r = uCapA[i].w;
    float baba = dot(ba, ba), bard = dot(ba, d), baoa = dot(ba, oa);
    float k2 = baba - bard * bard;
    float k1 = baba * dot(oa, d) - baoa * bard;
    float k0 = baba * dot(oa, oa) - baoa * baoa - r * r * baba;
    float h = k1 * k1 - k2 * k0;
    if (h < 0.0) continue;
    float t = (-k1 - sqrt(h)) / k2;
    float y = baoa + t * bard;
    if (t > 0.0 && t < hit.t && y > 0.0 && y < baba) {
      hit.t = t;
      hit.normal = (oa + d * t - ba * (y / baba)) / r;
      hit.albedo = uCapColor[i];
      hit.open = 1.0;
      found = true;
    }
  }
  vec3 inv = 1.0 / (d + vec3(equal(d, vec3(0.0))) * 1e-6);
  vec3 size = vec3(uDims) * uCell;
  vec3 t0 = (uGridOrigin - o) * inv;
  vec3 t1 = (uGridOrigin + size - o) * inv;
  float enter = max(max(max(min(t0.x, t1.x), min(t0.y, t1.y)), min(t0.z, t1.z)), 0.0);
  float leave = min(min(min(max(t0.x, t1.x), max(t0.y, t1.y)), max(t0.z, t1.z)), reach);
  if (leave <= enter) return found;
  ivec3 cell = clamp(ivec3((o + d * (enter + 1e-4) - uGridOrigin) / uCell), ivec3(0), uDims - 1);
  ivec3 step_ = ivec3(sign(inv));
  vec3 delta = abs(uCell * inv);
  vec3 next = (uGridOrigin + (vec3(cell) + max(vec3(step_), 0.0)) * uCell - o) * inv;
  for (int i = 0; i < ${MAX_STEPS}; i++) {
    int index = (cell.z * uDims.y + cell.y) * uDims.x + cell.x;
    vec2 range = texelFetch(uCells, texel(index), 0).xy;
    int start = int(range.x);
    int count = int(range.y);
    for (int k = 0; k < ${MAX_PER_CELL}; k++) {
      if (k >= count) break;
      int id = int(texelFetch(uItems, texel(start + k), 0).x);
      vec4 s = texelFetch(uSpheres, texel(id), 0);
      vec3 to = s.xyz - o;
      float along = dot(to, d);
      float h = s.w * s.w - (dot(to, to) - along * along);
      if (h < 0.0) continue;
      h = sqrt(h);
      if (along + h <= 0.0) continue;
      float t = max(along - h, 0.0);
      if (t < hit.t) {
        hit.t = t;
        hit.normal = normalize(o + d * t - s.xyz);
        vec4 surface_ = texelFetch(uSurfaces, texel(id), 0);
        hit.albedo = surface_.rgb;
        hit.open = surface_.a;
        found = true;
        if (any_) return true;
      }
    }
    float border = min(min(next.x, next.y), next.z);
    if (found && hit.t <= border) break;
    if (border >= leave) break;
    if (next.x <= border) { cell.x += step_.x; next.x += delta.x; }
    else if (next.y <= border) { cell.y += step_.y; next.y += delta.y; }
    else { cell.z += step_.z; next.z += delta.z; }
    if (any(lessThan(cell, ivec3(0))) || any(greaterThanEqual(cell, uDims))) break;
  }
  return found;
}

vec3 around(vec3 n, float r, float angle) {
  vec3 side = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  return (side * cos(angle) + cross(n, side) * sin(angle)) * r + n * sqrt(max(1.0 - r * r, 0.0));
}

/* What the studio sends from a direction given in view space. */
vec3 sky(vec3 v) {
  return mix(GROUND, SKY, v.y * 0.5 + 0.5) + 1.5 * FILL_COLOR * max(dot(v, FILL), 0.0);
}

/* Four numbers per pixel and frame, spread evenly over space and time. */
vec4 noise() {
  float a = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float b = fract(52.9829189 * fract(dot(gl_FragCoord.yx + 31.7, vec2(0.06711056, 0.00583715))));
  return fract(vec4(a, b, fract(a * 7.31 + b), fract(b * 5.17 + a)) + uFrame * vec4(0.7548777, 0.5698403, 0.618034, 0.414214));
}

void main() {
  float depth = texture(uDepth, vUv).x;
  if (depth >= 1.0) {
    color = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  mat3 toWorld = mat3(uCameraWorld);
  vec3 p = (uCameraWorld * vec4(viewPosition(vUv, depth), 1.0)).xyz;
  vec3 n = normalize(toWorld * texture(uNormal, vUv).xyz);
  vec4 random = noise();
  vec3 from = p + n * 0.012;
  Hit hit;

  // The area light: a disc around the key direction, which makes shadows soft with distance.
  vec3 key = toWorld * KEY;
  float lit = 0.0;
  for (int i = 0; i < 4; i++) {
    if (i >= uShadowRays) break;
    // Spread over the disc: each ray takes its own share of it.
    float r = fract(random.x + float(i) / float(uShadowRays));
    vec3 toLight = around(key, sqrt(r) * 0.2, (random.y + float(i) * 0.618034) * 6.2831853);
    if (dot(n, toLight) > -0.1 && !trace(from, toLight, 1e4, true, hit)) lit += 1.0 / float(uShadowRays);
  }

  // One bounce, cosine weighted.
  vec3 d = around(n, sqrt(random.z), random.w * 6.2831853);
  vec3 light;
  if (trace(from, d, 1e4, false, hit)) {
    vec3 q = from + d * hit.t;
    vec3 m = hit.normal;
    float open = hit.open;
    vec3 albedo = hit.albedo;
    float facing = max((dot(m, key) + WRAP) / (1.0 + WRAP), 0.0);
    Hit other;
    float seen = facing > 0.0 && !trace(q + m * 0.012, key, 1e4, true, other) ? 1.0 : 0.0;
    // Light that bounced more often is estimated from how open the neighbor is.
    light = albedo * (sky(transpose(toWorld) * m) * open + KEY_COLOR * facing * seen);
  } else {
    light = sky(transpose(toWorld) * d);
  }
  color = vec4(light, lit);
}
`;

/** Adds the new frame to what earlier frames saw of the same spot of the same atom. */
export const GATHER_FRAGMENT = HEAD + VIEW + /* glsl */ `
uniform sampler2D uInput;
uniform sampler2D uMotion;      // the atom's step, and which atom
uniform sampler2D uHistory;
uniform sampler2D uHistoryInfo; // view distance, frames gathered, atom
uniform mat4 uCameraWorld;
uniform mat4 uBefore;      // world to the previous clip space
uniform float uWeight;     // least share of the new frame
uniform float uRadius;
in vec2 vUv;
layout(location = 0) out vec4 color;
layout(location = 1) out vec4 info;
void main() {
  float depth = texture(uDepth, vUv).x;
  vec4 now = texture(uInput, vUv);
  if (depth >= 1.0) {
    color = now;
    info = vec4(1e6, 0.0, -1.0, 1.0);
    return;
  }
  vec4 moved = texture(uMotion, vUv);
  vec4 world = uCameraWorld * vec4(viewPosition(vUv, depth), 1.0);
  // Where this spot of the atom was in the picture before.
  vec4 clip = uBefore * vec4(world.xyz - moved.xyz, 1.0);
  float frames = 0.0;
  vec4 old = now;
  if (uWeight < 1.0 && clip.w > 0.0) {
    vec2 size = vec2(textureSize(uHistory, 0));
    vec2 at = (clip.xy / clip.w * 0.5 + 0.5) * size - 0.5;
    ivec2 base = ivec2(floor(at));
    vec2 f = at - vec2(base);
    vec4 sum = vec4(0.0);
    float weights = 0.0;
    float count = 0.0;
    for (int i = 0; i < 4; i++) {
      ivec2 o = ivec2(i & 1, i >> 1);
      ivec2 texel = base + o;
      if (any(lessThan(texel, ivec2(0))) || any(greaterThanEqual(texel, ivec2(size)))) continue;
      vec4 seen = texelFetch(uHistoryInfo, texel, 0);
      bool same = seen.z == moved.w && (moved.w > 0.5 || abs(seen.x - clip.w) < uRadius * 0.8);
      if (!same) continue;
      float w = (o.x == 1 ? f.x : 1.0 - f.x) * (o.y == 1 ? f.y : 1.0 - f.y) + 1e-4;
      sum += texelFetch(uHistory, texel, 0) * w;
      count += seen.y * w;
      weights += w;
    }
    if (weights > 0.0) {
      old = sum / weights;
      frames = count / weights;
    }
  }
  float share = max(1.0 / (frames + 1.0), min(uWeight, 1.0));
  color = mix(old, now, share);
  // A moving picture counts only as much as it really kept, so that it settles quickly afterwards.
  info = vec4(viewDistance(depth), min(1.0 / share, 255.0), moved.w, 1.0);
}
`;

/** One step of an edge aware blur (à-trous). It does less the more frames there are. */
export const DENOISE_FRAGMENT = HEAD + VIEW + /* glsl */ `
uniform sampler2D uInput;
uniform sampler2D uNormal;
uniform sampler2D uHistoryInfo;
uniform sampler2D uMotion;
uniform vec2 uStep;
uniform float uRadius;
in vec2 vUv;
out vec4 color;
void main() {
  float depth = texture(uDepth, vUv).x;
  vec4 centre = texture(uInput, vUv);
  float frames = texture(uHistoryInfo, vUv).y;
  if (depth >= 1.0) {
    color = centre;
    return;
  }
  float z = viewDistance(depth);
  vec3 n = normalize(texture(uNormal, vUv).xyz);
  vec4 sum = centre;
  float weights = 1.0;
  float strength = clamp(12.0 / max(frames, 1.0), 0.06, 1.0);
  for (int x = -1; x <= 1; x++) {
    for (int y = -1; y <= 1; y++) {
      if (x == 0 && y == 0) continue;
      vec2 at = vUv + vec2(x, y) * uStep;
      float d = texture(uDepth, at).x;
      if (d >= 1.0) continue;
      float w = (x == 0 || y == 0 ? 0.7 : 0.5) * strength;
      w *= max(0.0, 1.0 - abs(viewDistance(d) - z) / uRadius);
      w *= pow(max(dot(n, normalize(texture(uNormal, at).xyz)), 0.0), 12.0);
      if (texture(uMotion, at).w != texture(uMotion, vUv).w) continue;
      sum += texture(uInput, at) * w;
      weights += w;
    }
  }
  color = sum / weights;
}
`;
