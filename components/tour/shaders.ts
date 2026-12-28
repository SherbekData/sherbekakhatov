// GLSL: surat to'rini chuqurlikka qarab suradigan va qor yog'diradigan dasturlar

export const SURFACE_VERTEX = `#version 300 es
precision highp float;
in vec2 aPosition;
uniform sampler2D uDepth;
uniform vec4 uChannel, uView;
uniform vec2 uSize, uRange;
uniform float uFocal, uMargin;
uniform mat3 uRotation;
uniform vec3 uCamera;
out vec2 vUv;
out float vDepth;
void main() {
  vec2 uv = aPosition * (1.0 + 2.0 * uMargin) - uMargin;
  float depth = dot(textureLod(uDepth, clamp(uv, 0.002, 0.998), 0.0), uChannel);
  float z = 1.0 / (uRange.x * depth + uRange.y);
  vec3 p = uRotation * (vec3((uv - 0.5) * uSize / uFocal, 1.0) * z - uCamera);
  vUv = uv;
  vDepth = depth;
  gl_Position = vec4(p.x * uView.x + uView.z * p.z, uView.w * p.z - p.y * uView.y, p.z - 0.3, p.z);
}`;

export const SURFACE_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUv;
in float vDepth;
uniform sampler2D uSummer, uWinter;
uniform float uSeason, uOpacity;
uniform bool uPhoto;
out vec4 color;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1, 0)), f.x),
    mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x),
    f.y
  );
}
void main() {
  vec4 summer = texture(uSummer, vUv);
  if (uPhoto) { color = vec4(summer.rgb, 1.0) * uOpacity; return; }
  if (uSeason <= 0.0) { color = summer; return; }
  vec4 winter = texture(uWinter, vUv);
  if (uSeason >= 1.0) { color = winter; return; }
  // Qor tog'dan pastga tushadi: avval osmon va cho'qqilar, oxirida hovli
  float order = clamp(vUv.y * 0.62 + vDepth * 0.75, 0.0, 1.0)
    + (noise(vUv * vec2(34, 22)) * 0.6 + noise(vUv * vec2(120, 78)) * 0.4 - 0.5) * 0.17;
  float snow = smoothstep(0.0, 1.0, (uSeason * 1.5 - 0.1 - order) / 0.3);
  color = mix(summer, winter, snow);
  color.rgb += vec3(0.75, 0.85, 1.0) * snow * (1.0 - snow) * 0.35 * color.a;
}`;

export const SNOW_VERTEX = `#version 300 es
precision highp float;
in float aPosition;
uniform float uTime, uSeason, uPan, uPixelRatio;
out float vAlpha;
float hash(float x) { return fract(sin(x * 91.17) * 47453.5); }
void main() {
  float id = aPosition;
  float near = mix(0.2, 1.0, pow(hash(id + 0.7), 2.2));
  float y = fract(hash(id + 3.1) + uTime * (0.028 + 0.075 * near));
  float drift = sin(uTime * 0.5 + hash(id + 5.0) * 6.3) * 0.012 * near;
  float x = fract(hash(id) + uPan * near * 0.22 + uTime * 0.008 * near + drift);
  gl_Position = vec4((x * 2.0 - 1.0) * 1.04, (1.0 - y * 2.0) * 1.04, 0, 1);
  gl_PointSize = (1.3 + 6.5 * near * near) * uPixelRatio;
  float start = hash(id + 9.0) * 0.55;
  vAlpha = (0.32 + 0.5 * near) * smoothstep(0.35 + start, 0.5 + start, uSeason);
}`;

export const SNOW_FRAGMENT = `#version 300 es
precision mediump float;
in float vAlpha;
out vec4 color;
void main() {
  color = vec4(1) * vAlpha * smoothstep(1.0, 0.25, length(gl_PointCoord - 0.5) * 2.0);
}`;
