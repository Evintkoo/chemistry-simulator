/** GLSL of the stage. Colors are written as they are meant to look: no tone mapping, no conversion. */

const LIGHT = /* glsl */ `
uniform vec3 uBackground;
uniform vec2 uFog;
vec3 shade(vec3 base, vec3 n, vec3 p) {
  vec3 v = normalize(-p);
  vec3 key = normalize(vec3(-0.45, 0.65, 0.6));
  float diffuse = max(dot(n, key), 0.0);
  float fill = max(dot(n, normalize(vec3(0.7, -0.2, 0.5))), 0.0);
  float sky = 0.5 + 0.5 * n.y;
  vec3 color = base * (0.22 + 0.2 * sky + 0.68 * diffuse + 0.16 * fill);
  color += vec3(1.0, 0.97, 0.92) * pow(max(dot(n, normalize(key + v)), 0.0), 56.0) * 0.45;
  color += vec3(0.45, 0.6, 1.0) * pow(1.0 - max(dot(n, v), 0.0), 4.0) * 0.07;
  float fade = smoothstep(uFog.x, uFog.y, -p.z);
  return mix(color, uBackground, fade * 0.62);
}
float depthOf(vec3 p, mat4 projection) {
  vec4 clip = projection * vec4(p, 1.0);
  return clip.z / clip.w * 0.5 + 0.5;
}
`;

export const SPHERE_VERTEX = /* glsl */ `
attribute vec3 iPosition;
attribute vec3 iColor;
attribute float iRadius;
attribute float iMark;
varying vec3 vView;
varying vec3 vCenter;
varying vec3 vColor;
varying float vRadius;
varying float vMark;
void main() {
  vCenter = (modelViewMatrix * vec4(iPosition, 1.0)).xyz;
  vColor = iColor;
  vRadius = iRadius;
  vMark = iMark;
  // A quad facing the eye, wide enough for the sphere's outline in perspective.
  float d = length(vCenter);
  float grow = iRadius * d / sqrt(max(d * d - iRadius * iRadius, 1e-4)) * 1.06;
  vec3 forward = vCenter / d;
  vec3 right = normalize(cross(forward, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, forward);
  vView = vCenter + (right * position.x + up * position.y) * grow;
  gl_Position = projectionMatrix * vec4(vView, 1.0);
}
`;

export const SPHERE_FRAGMENT = /* glsl */ `
uniform mat4 projectionMatrix;
varying vec3 vView;
varying vec3 vCenter;
varying vec3 vColor;
varying float vRadius;
varying float vMark;
${LIGHT}
void main() {
  vec3 ray = normalize(vView);
  float along = dot(ray, vCenter);
  float miss = sqrt(max(dot(vCenter, vCenter) - along * along, 0.0));
  float coverage = clamp((vRadius - miss) / max(fwidth(miss), 1e-6) + 0.5, 0.0, 1.0);
  if (coverage <= 0.0) discard;
  float t = along - sqrt(max(vRadius * vRadius - miss * miss, 0.0));
  vec3 p = ray * t;
  vec3 n = normalize(p - vCenter);
  vec3 color = shade(vColor, n, p);
  if (vMark > 0.5) {
    float rim = 1.0 - max(dot(n, -ray), 0.0);
    color = mix(color, vec3(1.0, 0.85, 0.3), smoothstep(0.25, 0.6, rim)) + vec3(0.12, 0.09, 0.0);
  }
  gl_FragColor = vec4(color, coverage);
  gl_FragDepth = depthOf(p, projectionMatrix);
}
`;

/** A cylinder built from its two ends; each half takes the color of its atom. */
export const BOND_VERTEX = /* glsl */ `
attribute vec3 iStart;
attribute vec3 iEnd;
attribute vec3 iStartColor;
attribute vec3 iEndColor;
uniform float uBondRadius;
varying vec3 vView;
varying vec3 vNormal;
varying vec3 vStartColor;
varying vec3 vEndColor;
varying float vAlong;
void main() {
  vec3 axis = iEnd - iStart;
  vec3 a = normalize(axis);
  vec3 side = normalize(cross(a, abs(a.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 other = cross(side, a);
  vec3 out_ = side * position.x + other * position.z;
  vAlong = position.y + 0.5;
  vec4 view = modelViewMatrix * vec4(iStart + axis * vAlong + out_ * uBondRadius, 1.0);
  vView = view.xyz;
  vNormal = normalize(mat3(modelViewMatrix) * out_);
  vStartColor = iStartColor;
  vEndColor = iEndColor;
  gl_Position = projectionMatrix * view;
}
`;

export const BOND_FRAGMENT = /* glsl */ `
varying vec3 vView;
varying vec3 vNormal;
varying vec3 vStartColor;
varying vec3 vEndColor;
varying float vAlong;
${LIGHT}
void main() {
  gl_FragColor = vec4(shade(vAlong < 0.5 ? vStartColor : vEndColor, normalize(vNormal), vView) * 0.92, 1.0);
}
`;

/** A glassy surface: clear where seen head on, bright at the rim. */
export const SURFACE_VERTEX = /* glsl */ `
varying vec3 vView;
varying vec3 vNormal;
void main() {
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  vView = view.xyz;
  vNormal = normalMatrix * normal;
  gl_Position = projectionMatrix * view;
}
`;

export const SURFACE_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
varying vec3 vView;
varying vec3 vNormal;
void main() {
  vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 v = normalize(-vView);
  float facing = abs(dot(n, v));
  float rim = pow(1.0 - facing, 2.2);
  vec3 key = normalize(vec3(-0.45, 0.65, 0.6));
  vec3 color = uColor * (0.5 + 0.5 * max(dot(n, key), 0.0)) + uColor * rim * 0.9;
  color += vec3(1.0) * pow(max(dot(n, normalize(key + v)), 0.0), 70.0) * 0.35;
  gl_FragColor = vec4(color, clamp(uOpacity * (0.35 + 2.4 * rim), 0.0, 0.92) * (gl_FrontFacing ? 1.0 : 0.6));
}
`;

export const SCREEN_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** Ambient occlusion at half size, from the depth of the neighbouring pixels. */
export const OCCLUSION_FRAGMENT = /* glsl */ `
uniform sampler2D uDepthMap;
uniform vec2 uSize;
uniform float uNear;
uniform float uFar;
uniform float uRadius;
uniform float uPixels;
varying vec2 vUv;

float viewZ(float d) { return uNear * uFar / (uFar - d * (uFar - uNear)); }

void main() {
  float depth = texture2D(uDepthMap, vUv).x;
  if (depth >= 1.0) {
    gl_FragColor = vec4(1.0);
    return;
  }
  float z = viewZ(depth);
  float radius = clamp(uRadius * uPixels / z, 3.0, 160.0);
  // A 4 x 4 pattern of turns: the composite blurs over exactly 4 x 4, so no grain is left.
  vec2 cell = mod(floor(gl_FragCoord.xy), 4.0);
  float phase = mod(cell.x * 5.0 + cell.y * 11.0, 16.0) / 16.0;
  float occlusion = 0.0;
  const int SAMPLES = 20;
  for (int i = 0; i < SAMPLES; i++) {
    float r = (float(i) + 0.5) / float(SAMPLES);
    float angle = phase * 6.2831853 + float(i) * 2.39996323;
    vec2 at = vUv + vec2(cos(angle), sin(angle)) * (0.2 + 2.2 * r) * radius / uSize;
    float closer = z - viewZ(texture2D(uDepthMap, at).x);
    occlusion += smoothstep(0.35 * uRadius, 1.4 * uRadius, closer) * (1.0 - smoothstep(4.0 * uRadius, 11.0 * uRadius, closer));
  }
  gl_FragColor = vec4(vec3(1.0 - min(1.7 * occlusion / float(SAMPLES), 1.0)), 1.0);
}
`;

/** Backdrop, and the atoms darkened where they are occluded. */
export const COMPOSITE_FRAGMENT = /* glsl */ `
uniform sampler2D uColorMap;
uniform sampler2D uDepthMap;
uniform sampler2D uOcclusionMap;
uniform vec3 uBackground;
uniform vec2 uSize;
uniform float uNear;
uniform float uFar;
uniform float uRadius;
varying vec2 vUv;

float viewZ(float d) { return uNear * uFar / (uFar - d * (uFar - uNear)); }

void main() {
  vec4 color = texture2D(uColorMap, vUv);
  float depth = texture2D(uDepthMap, vUv).x;
  // A soft studio backdrop: lighter behind the subject, deep blue towards the corners.
  vec2 q = (vUv - vec2(0.5, 0.58)) * vec2(uSize.x / uSize.y, 1.0);
  vec3 backdrop = mix(vec3(0.078, 0.106, 0.173), vec3(0.020, 0.027, 0.047), smoothstep(0.0, 1.05, length(q)));
  // Dither, so that the slow gradient shows no bands.
  backdrop += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  // An edge pixel mixes two surfaces but holds the depth of one. Light it with the darker of its own
  // occlusion and that of the nearest surface next to it, so that no bright seam appears.
  vec2 pixel = 1.0 / uSize;
  float nearest = min(depth, min(
    min(texture2D(uDepthMap, vUv + vec2(pixel.x, 0.0)).x, texture2D(uDepthMap, vUv - vec2(pixel.x, 0.0)).x),
    min(texture2D(uDepthMap, vUv + vec2(0.0, pixel.y)).x, texture2D(uDepthMap, vUv - vec2(0.0, pixel.y)).x)));
  if (nearest >= 1.0) {
    gl_FragColor = vec4(color.rgb + (backdrop - uBackground), 1.0);
    gl_FragDepth = 1.0;
    return;
  }
  float own = viewZ(min(depth, 0.999999));
  float front = viewZ(nearest);
  vec4 sum = vec4(0.0); // occlusion and weight, for own depth and for the nearest one
  for (int x = 0; x < 4; x++) {
    for (int y = 0; y < 4; y++) {
      vec2 at = vUv + (vec2(float(x), float(y)) - 1.5) * 2.0 * pixel;
      // Neighbours on another atom or the background do not count.
      float z = viewZ(texture2D(uDepthMap, at).x);
      float ao = texture2D(uOcclusionMap, at).x;
      float a = max(0.0, 1.0 - abs(z - own) / uRadius) + 1e-4;
      float b = max(0.0, 1.0 - abs(z - front) / uRadius) + 1e-4;
      sum += vec4(ao * a, a, ao * b, b);
    }
  }
  float ao = 0.22 + 0.78 * min(sum.x / sum.y, sum.z / sum.w);
  if (depth >= 1.0) {
    gl_FragColor = vec4(color.rgb * ao + (backdrop - uBackground), 1.0);
    gl_FragDepth = 1.0;
    return;
  }
  gl_FragColor = vec4(color.rgb * ao, 1.0);
  gl_FragDepth = depth;
}
`;

/** The edges of the periodic cell: thin rods, strong in front and faint behind. */
export const CELL_VERTEX = /* glsl */ `
attribute vec3 iStart;
attribute vec3 iEnd;
uniform float uRodRadius;
varying float vDepth;
void main() {
  vec3 axis = iEnd - iStart;
  vec3 a = normalize(axis);
  vec3 side = normalize(cross(a, abs(a.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 other = cross(side, a);
  vec3 p = iStart + axis * (position.y + 0.5) + (side * position.x + other * position.z) * uRodRadius;
  vec4 view = modelViewMatrix * vec4(p, 1.0);
  vDepth = -view.z;
  gl_Position = projectionMatrix * view;
}
`;

export const CELL_FRAGMENT = /* glsl */ `
uniform vec2 uFog;
varying float vDepth;
void main() {
  float back = smoothstep(uFog.x, uFog.y, vDepth);
  gl_FragColor = vec4(0.62, 0.72, 0.95, mix(0.72, 0.16, back));
}
`;
