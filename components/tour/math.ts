// 3D manzara uchun kichik matematika. Matritsalar WebGL tartibida: 16 son, ustunma-ustun

export type Vec3 = [x: number, y: number, z: number];
type Point = readonly [x: number, y: number, z: number];

export const clamp = (min: number, max: number, value: number) => Math.min(max, Math.max(min, value));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export const subtract = (a: Point, b: Point): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Point, b: Point): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const normalize = (a: Point): Vec3 => {
  const length = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
};

export function multiply(a: Float32Array, b: Float32Array) {
  const out = new Float32Array(16);
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) {
      for (let i = 0; i < 4; i++) out[column * 4 + row] += a[i * 4 + row] * b[column * 4 + i];
    }
  }
  return out;
}

export function lookAt(eye: Point, target: Point, up: Point) {
  const z = normalize(subtract(eye, target));
  const x = normalize(cross(up, z));
  const y = cross(z, x);
  return new Float32Array([
    ...[x[0], y[0], z[0], 0],
    ...[x[1], y[1], z[1], 0],
    ...[x[2], y[2], z[2], 0],
    ...[-dot(x, eye), -dot(y, eye), -dot(z, eye), 1],
  ]);
}

/** shiftX, shiftY: tasvirni ekranda chapga va pastga suradi, yarim ekran ulushida */
export function perspective(fov: number, aspect: number, near: number, far: number, shiftX = 0, shiftY = 0) {
  const t = 1 / Math.tan(fov / 2);
  return new Float32Array([
    ...[t / aspect, 0, 0, 0],
    ...[0, t, 0, 0],
    ...[shiftX, shiftY, (far + near) / (near - far), -1],
    ...[0, 0, (2 * far * near) / (near - far), 0],
  ]);
}

export function invert(m: Float32Array) {
  const cofactors: number[] = [];
  for (let row = 0; row < 4; row++) {
    for (let column = 0; column < 4; column++) {
      const s: number[] = [];
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if (y !== row && x !== column) s.push(m[y * 4 + x]);
      const minor =
        s[0] * (s[4] * s[8] - s[5] * s[7]) - s[1] * (s[3] * s[8] - s[5] * s[6]) + s[2] * (s[3] * s[7] - s[4] * s[6]);
      cofactors.push((row + column) % 2 ? -minor : minor);
    }
  }
  const determinant = m[0] * cofactors[0] + m[1] * cofactors[1] + m[2] * cofactors[2] + m[3] * cofactors[3];
  const out = new Float32Array(16);
  for (let row = 0; row < 4; row++) {
    for (let column = 0; column < 4; column++) out[column * 4 + row] = cofactors[row * 4 + column] / determinant;
  }
  return out;
}
