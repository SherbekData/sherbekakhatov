// GLSL: haqiqiy dron suratlari 3D shakl ustiga proyektor kabi tushiriladi

const HEADER = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;

// 0 va 1: kameraga eng yaqin ikki surat. Ularning rangi, olingan joydagi chuqurligi va matritsasi
const COMMON = `
uniform sampler2D uSurface0, uSurface1, uDepth0, uDepth1, uGrass;
uniform mat4 uStation0, uStation1;
uniform vec3 uEye0, uEye1, uCamera;
uniform vec3 uWeights; // birinchi surat, ikkinchi surat, tayyor tekstura
uniform float uTime;

float toMetres(float depth) { return 24000.0 / (12001.0 - (2.0 * depth - 1.0) * 11999.0); }

// p nuqtaning suratdagi rangi. Alfa: suratda ko'rinib turgan bo'lsa 1, to'silgan yoki juda qiya bo'lsa 0
vec4 fromPhoto(sampler2D surface, sampler2D depth, mat4 station, vec3 eye, vec3 p, vec3 n, float bias) {
  vec4 q = station * vec4(p, 1.0);
  if (q.w < 1.0) return vec4(0.0);
  vec2 u = q.xy / q.w;
  vec2 edge = 1.0 - abs(u);
  float inside = min(edge.x, edge.y);
  if (inside <= 0.0) return vec4(0.0);
  u = u * 0.5 + 0.5;
  vec3 v = eye - p;
  float facing = dot(n, v) / length(v);
  if (facing <= 0.02) return vec4(0.0);
  float slack = bias + (0.0022 + 0.0016 / max(facing, 0.12)) * q.w;
  vec2 h = 0.75 / vec2(textureSize(depth, 0));
  float seen = 0.0;
  seen += step(q.w, toMetres(texture(depth, u + h).r) + slack);
  seen += step(q.w, toMetres(texture(depth, u - h).r) + slack);
  seen += step(q.w, toMetres(texture(depth, u + vec2(h.x, -h.y)).r) + slack);
  seen += step(q.w, toMetres(texture(depth, u + vec2(-h.x, h.y)).r) + slack);
  u.y = 1.0 - u.y;
  return vec4(
    texture(surface, u).rgb,
    smoothstep(0.45, 1.0, seen * 0.25) * smoothstep(0.0, 0.05, inside) * smoothstep(0.02, 0.16, facing)
  );
}

vec3 blend(vec3 base, vec3 p, vec3 n, float bias) {
  vec4 a = uWeights.x > 0.0 ? fromPhoto(uSurface0, uDepth0, uStation0, uEye0, p, n, bias) : vec4(0.0);
  vec4 b = uWeights.y > 0.0 ? fromPhoto(uSurface1, uDepth1, uStation1, uEye1, p, n, bias) : vec4(0.0);
  float wa = a.w * uWeights.x;
  float wb = b.w * uWeights.y;
  return (a.rgb * wa + b.rgb * wb + base * uWeights.z) / (wa + wb + uWeights.z);
}

// Yaqindan qaralganda o't mayda ko'rinsin
float grass(vec2 p) {
  float a = texture(uGrass, p / vec2(14.6, -7.3)).r;
  float b = texture(uGrass, vec2(p.x * 0.81 - p.y * 0.59, p.x * 0.59 + p.y * 0.81) * vec2(0.031, 0.062) + 0.37).r;
  return (a - 0.5) * 1.15 + (b - 0.5) * 0.95;
}

// Rangni ozgina tiniqlashtirish va osmonda pog'ona chiqmasligi uchun mayda shovqin
vec3 dither(vec3 c) {
  vec2 q = fract(gl_FragCoord.xy * vec2(0.1031, 0.1030));
  float h = dot(q, q.yx + 33.33);
  return c + (fract((q.x + h + q.y + h) * (h + 0.71) * 13.7) - 0.5) / 255.0;
}
vec3 grade(vec3 c) {
  c = pow(clamp(c, 0.0, 1.0), vec3(0.93)) * 1.06;
  float light = dot(c, vec3(0.3, 0.6, 0.1));
  c = max(mix(vec3(light), c, 1.08), 0.0);
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.12);
  return dither(c);
}
`;

// Ekranni to'liq qoplaydigan bitta uchburchak
const FULLSCREEN = (depth: string) => `${HEADER}
out vec2 vPoint;
void main() {
  vPoint = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(vPoint, ${depth}, 1.0);
}`;

// Ekran nuqtasi stansiya suratining qayeriga to'g'ri keladi (-1..1, y yuqoriga)
const TO_PHOTO = `
uniform mat4 uInverse;
// Surat pastdan tugagach eng pastki yo'lagi (o't yoki qor) davom etadi: bino ko'zguda chiqib qolmaydi
float continueDown(float beyond, float strip) {
  float t = mod(beyond, 2.0 * strip);
  return t < strip ? t : 2.0 * strip - t;
}
vec4 toPhoto(vec2 point) {
  vec4 q = uInverse * vec4(point, 1.0, 1.0);
  vec3 direction = normalize(q.xyz / q.w - uCamera);
  return uStation0 * vec4(uEye0 + direction * 1000.0, 1.0);
}`;

export const shaders = {
  /** Bino, hovli va yaqin atrof */
  near: [
    `${HEADER}
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec2 aMaterial;
layout(location = 2) in vec3 aNormal;
layout(location = 3) in vec2 aUv;
uniform mat4 uView;
uniform float uScale;
out vec3 vPosition, vNormal;
out vec2 vUv;
flat out float vMaterial;
void main() {
  vPosition = aPosition / uScale;
  vNormal = aNormal;
  vUv = aUv;
  vMaterial = aMaterial.x;
  gl_Position = uView * vec4(vPosition, 1.0);
}`,
    `${HEADER}${COMMON}
in vec3 vPosition, vNormal;
in vec2 vUv;
flat in float vMaterial;
out vec4 color;
uniform sampler2D uPhoto;
uniform float uWater;
void main() {
  vec3 n = normalize(vNormal);
  vec3 p = vPosition;
  if (dot(n, uCamera - p) < 0.0) n = -n;
  if (uWater > 0.5 && abs(n.z) > 0.6) { // hovuz suvi jimirlaydi
    p.xy += 0.045 * vec2(
      sin(p.x * 2.1 + uTime * 1.3 + sin(p.y * 1.7 + uTime * 0.7)) + 0.6 * sin(p.y * 4.3 - uTime * 1.9 + p.x),
      cos(p.y * 2.3 - uTime * 1.1 + sin(p.x * 1.9 - uTime * 0.8)) + 0.6 * cos(p.x * 4.7 + uTime * 1.6 + p.y)
    );
  }
  vec3 base = texture(uPhoto, vUv).rgb;
  bool isLawn = abs(vMaterial - 9.5) < 0.7;
  bool isMeadow = abs(vMaterial - 17.5) < 0.7;
  if (isLawn || isMeadow) base *= max(0.0, 1.0 + (vMaterial < 9.5 ? 0.45 : 0.82) * grass(p.xy));
  color = vec4(grade(blend(base, p, n, 0.10)), 1.0);
}`,
  ],

  /** Uzoq tepaliklar va tog'lar */
  hills: [
    `${HEADER}
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec2 aUv;
uniform mat4 uView;
out vec3 vPosition;
out vec2 vUv;
void main() {
  vPosition = aPosition;
  vUv = aUv;
  gl_Position = uView * vec4(aPosition, 1.0);
}`,
    `${HEADER}${COMMON}
in vec3 vPosition;
in vec2 vUv;
out vec4 color;
uniform sampler2D uPhoto;
void main() {
  vec3 n = normalize(cross(dFdx(vPosition), dFdy(vPosition)));
  if (n.z < 0.0) n = -n;
  float isClose = 1.0 - smoothstep(160.0, 520.0, length(vPosition.xy));
  vec3 base = texture(uPhoto, vUv).rgb * max(0.0, 1.0 + 0.72 * grass(vPosition.xy) * isClose);
  color = vec4(grade(blend(base, vPosition, normalize(n + vec3(0.0, 0.0, 0.05)), 1.6)), 1.0);
}`,
  ],

  sky: [
    FULLSCREEN('0.999999'),
    `${HEADER}${COMMON}
in vec2 vPoint;
out vec4 color;
uniform mat4 uInverse;
uniform sampler2D uPhoto;
uniform vec4 uSky;
void main() {
  vec4 q = uInverse * vec4(vPoint, 1.0, 1.0);
  vec3 direction = normalize(q.xyz / q.w - uCamera);
  float azimuth = degrees(atan(direction.y, direction.x));
  float height = degrees(asin(clamp(direction.z, -1.0, 1.0)));
  float middle = (uSky.x + uSky.y) * 0.5;
  azimuth = middle + mod(azimuth - middle + 180.0, 360.0) - 180.0;
  vec2 u = vec2((azimuth - uSky.x) / (uSky.y - uSky.x), (uSky.w - height) / (uSky.w - uSky.z));
  color = vec4(grade(textureLod(uPhoto, clamp(u, vec2(0.002), vec2(0.998)), 0.0).rgb), 1.0);
}`,
  ],

  /** Daraxtlar: har biri kameraga qarab turadigan surat */
  trees: [
    `${HEADER}
layout(location = 0) in vec2 aCorner;
layout(location = 4) in vec4 aTree; // x, y, z, bo'yi
layout(location = 5) in vec4 aCrop; // teksturadagi bo'lagi
layout(location = 6) in vec2 aSize; // tanasining o'rni (0..1), eni
uniform mat4 uView;
uniform vec3 uCamera;
uniform float uTime;
out vec2 vUv;
out vec3 vPosition;
void main() {
  vec2 toCamera = normalize(uCamera.xy - aTree.xy);
  vec3 right = vec3(-toCamera.y, toCamera.x, 0.0);
  float height = aTree.w * aCorner.y;
  float side = aSize.y * (aCorner.x - aSize.x);
  side += sin(uTime * 1.1 + aTree.x * 0.7) * 0.012 * height * aCorner.y; // shabada
  vPosition = aTree.xyz + right * side + vec3(0.0, 0.0, height);
  vUv = vec2(mix(aCrop.x, aCrop.z, aCorner.x), mix(aCrop.w, aCrop.y, aCorner.y));
  gl_Position = uView * vec4(vPosition, 1.0);
}`,
    `${HEADER}${COMMON}
in vec2 vUv;
in vec3 vPosition;
out vec4 color;
uniform sampler2D uPhoto;
void main() {
  vec4 tree = texture(uPhoto, vUv);
  tree.a *= smoothstep(3.0, 9.0, length(uCamera - vPosition));
  if (tree.a < 0.02) discard;
  color = vec4(grade(tree.rgb) * tree.a, tree.a);
}`,
  ],

  /** Kamera surat olingan joyda to'xtaganda suratning o'zi, o'zgarishsiz */
  photo: [
    FULLSCREEN('0.0'),
    `${HEADER}${COMMON}${TO_PHOTO}
in vec2 vPoint;
out vec4 color;
uniform float uOpacity;
uniform float uSkyBlur; // 0: suratda osmon yo'q, chetlari oddiy so'nadi
uniform float uBottom; // surat pastda shu yerda tugaydi va 3D yerga o'tadi (-1: suratning o'z cheti)
uniform sampler2D uPhoto;
void main() {
  vec4 q = toPhoto(vPoint);
  if (q.w < 1.0) discard;
  vec2 u = q.xy / q.w;
  vec2 edge = 1.0 - abs(u);
  float sides = smoothstep(0.0, 0.10, edge.x);
  vec3 c;
  float a;
  if (uSkyBlur > 0.5 && u.y > 0.70) {
    // Suratdan balandda osmon tepadagi qatorlar rangida silliq davom etadi
    if (sides <= 0.0) discard;
    float x = u.x * 0.5 + 0.5;
    vec3 close = vec3(0.0);
    vec3 whole = vec3(0.0);
    for (int i = -3; i < 4; i++) {
      float f = float(i);
      close += textureLod(uPhoto, vec2(clamp(x + f * 0.022, 0.03, 0.97), 0.035), uSkyBlur).rgb;
      whole += textureLod(uPhoto, vec2(0.5 + f * 0.13, 0.04), uSkyBlur + 1.0).rgb;
    }
    vec3 sky = mix(close, whole, 0.85 * smoothstep(0.86, 1.75, u.y)) / 7.0;
    c = u.y < 1.0 ? texture(uPhoto, vec2(x, 0.5 - u.y * 0.5)).rgb : sky;
    c = mix(c, sky, smoothstep(0.72, 0.97, u.y));
    a = uOpacity * sides * (1.0 - smoothstep(1.2, 2.9, u.y));
  } else {
    float inside = u.y > 0.0 ? min(edge.x, edge.y) : edge.x;
    float y = u.y < -1.0 ? -1.0 + continueDown(-1.0 - u.y, 0.14) : u.y;
    if (inside <= 0.0 || u.y < uBottom) discard;
    c = texture(uPhoto, vec2(u.x * 0.5 + 0.5, 0.5 - y * 0.5)).rgb;
    a = uOpacity * smoothstep(0.0, 0.10, inside) * smoothstep(uBottom, uBottom + 0.12, u.y);
  }
  color = vec4(grade(c) * a, a);
}`,
  ],

  /** Suratning asl o'lchamdagi bo'lagi: yaqinlashtirilganda ustiga qo'yiladi */
  tile: [
    `${HEADER}
uniform mat4 uCorners;
uniform vec4 uTileArea, uPhotoArea;
out vec2 vTile, vPhoto;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vTile = mix(uTileArea.xy, uTileArea.zw, corner);
  vPhoto = mix(uPhotoArea.xy, uPhotoArea.zw, corner);
  gl_Position = uCorners[gl_VertexID];
}`,
    `${HEADER}${COMMON}
in vec2 vTile, vPhoto;
out vec4 color;
uniform float uOpacity, uHasSky;
uniform sampler2D uPhoto;
void main() {
  vec2 u = vPhoto * 2.0 - 1.0;
  vec2 edge = 1.0 - abs(u);
  float a = uHasSky > 0.5 && u.y < -0.70
    ? smoothstep(0.0, 0.10, edge.x) * (1.0 - smoothstep(0.70, 0.93, -u.y))
    : smoothstep(0.0, 0.10, min(edge.x, edge.y));
  a *= uOpacity;
  color = vec4(grade(texture(uPhoto, vTile).rgb) * a, a);
}`,
  ],

  /** Stansiyadan qaraganda har nuqtagacha masofa: nima to'silganini bilish uchun */
  depth: [
    `${HEADER}
layout(location = 0) in vec3 aPosition;
uniform mat4 uView;
uniform float uScale;
void main() { gl_Position = uView * vec4(aPosition / uScale, 1.0); }`,
    `${HEADER}
out vec4 color;
void main() { color = vec4(1.0); }`,
  ],

  /** Qishki surat. uSnow 0 dan 1 ga oshganda qor cho'qqidan hovliga tushib keladi */
  winter: [
    FULLSCREEN('0.0'),
    `${HEADER}${COMMON}${TO_PHOTO}
in vec2 vPoint;
out vec4 color;
uniform float uOpacity, uSnow;
uniform sampler2D uPhoto;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}
void main() {
  vec4 q = toPhoto(vPoint);
  if (q.w < 1.0) discard;
  vec2 u = q.xy / q.w;
  vec2 uv = vec2(1.0 - abs(mod(u.x * 0.5 + 0.5, 2.0) - 1.0), 0.5 - u.y * 0.5); // yon chetida ko'zgu
  if (uv.y > 0.965) uv.y = 0.965 - continueDown(uv.y - 0.965, 0.07);
  vec3 c = texture(uPhoto, uv).rgb;
  float above = smoothstep(0.66, 0.97, u.y);
  if (above > 0.0) {
    vec3 sky = vec3(0.0);
    for (int i = -3; i < 4; i++) {
      sky += textureLod(uPhoto, vec2(clamp(uv.x + float(i) * 0.03, 0.03, 0.97), 0.03), 6.0).rgb;
    }
    c = mix(c, sky / 7.0 * mix(1.0, 0.78, smoothstep(0.9, 2.8, u.y)), above);
  }
  float order = clamp(uv.y * 1.05, 0.0, 1.0)
    + (noise(uv * vec2(34.0, 22.0)) * 0.6 + noise(uv * vec2(120.0, 78.0)) * 0.4 - 0.5) * 0.17;
  float snow = smoothstep(0.0, 1.0, (uSnow * 1.5 - 0.1 - order) / 0.3);
  c += vec3(0.75, 0.85, 1.0) * snow * (1.0 - snow) * 0.35;
  float a = snow * uOpacity;
  color = vec4(dither(c) * a, a);
}`,
  ],

  /** Yog'ayotgan qor */
  flakes: [
    `${HEADER}
uniform float uTime, uSnow, uPixelRatio;
out float vAlpha;
float hash(float x) { return fract(sin(x * 91.17) * 47453.5); }
void main() {
  float id = float(gl_VertexID);
  float near = mix(0.2, 1.0, pow(hash(id + 0.7), 2.2));
  float y = fract(hash(id + 3.1) + uTime * (0.028 + 0.075 * near));
  float drift = sin(uTime * 0.5 + hash(id + 5.0) * 6.3) * 0.012 * near;
  float x = fract(hash(id) + uTime * 0.008 * near + drift);
  gl_Position = vec4((x * 2.0 - 1.0) * 1.04, (1.0 - y * 2.0) * 1.04, 0.0, 1.0);
  gl_PointSize = (1.3 + 6.5 * near * near) * uPixelRatio;
  float start = hash(id + 9.0) * 0.55;
  vAlpha = (0.32 + 0.5 * near) * smoothstep(0.35 + start, 0.5 + start, uSnow);
}`,
    `${HEADER}
in float vAlpha;
out vec4 color;
void main() {
  color = vec4(1.0) * vAlpha * (1.0 - smoothstep(0.25, 1.0, length(gl_PointCoord - 0.5) * 2.0));
}`,
  ],
} satisfies Record<string, [vertex: string, fragment: string]>;

export type ShaderName = keyof typeof shaders;
