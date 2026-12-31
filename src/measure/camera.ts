// A pinhole camera in a room. World units are cm; the floor is z = 0 and z points up.
// A world point X lands in the camera frame at R·(X − C): x right, y down, z forward.

export type P = { x: number; y: number };
export type V3 = [number, number, number];
export type M3 = [V3, V3, V3]; // rows
export interface Camera { f: number; cx: number; cy: number; R: M3; C: V3 }

export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const mulMV = (m: M3, v: V3): V3 => [dot(m[0], v), dot(m[1], v), dot(m[2], v)];
/** Rᵀ·v */
export const mulTV = (m: M3, v: V3): V3 => [
  m[0][0] * v[0] + m[1][0] * v[1] + m[2][0] * v[2],
  m[0][1] * v[0] + m[1][1] * v[1] + m[2][1] * v[2],
  m[0][2] * v[0] + m[1][2] * v[1] + m[2][2] * v[2],
];
export const mulMM = (a: M3, b: M3): M3 => a.map(r => [0, 1, 2].map(j => r[0] * b[0][j] + r[1] * b[1][j] + r[2] * b[2][j])) as M3;
export const dist = (a: P, b: P) => Math.hypot(b.x - a.x, b.y - a.y);

/** Rotation matrix for a rotation vector (axis × angle). */
export function rodrigues(w: V3): M3 {
  const th = Math.hypot(w[0], w[1], w[2]);
  if (th < 1e-12) return [[1, -w[2], w[1]], [w[2], 1, -w[0]], [-w[1], w[0], 1]];
  const [x, y, z] = [w[0] / th, w[1] / th, w[2] / th], c = Math.cos(th), s = Math.sin(th), t = 1 - c;
  return [
    [c + x * x * t, x * y * t - z * s, x * z * t + y * s],
    [y * x * t + z * s, c + y * y * t, y * z * t - x * s],
    [z * x * t - y * s, z * y * t + x * s, c + z * z * t],
  ];
}

/** World point → photo pixel, or null if it is behind the camera. */
export function project(cam: Camera, X: V3): P | null {
  const c = mulMV(cam.R, sub(X, cam.C));
  if (c[2] <= 1e-6) return null;
  return { x: cam.f * c[0] / c[2] + cam.cx, y: cam.f * c[1] / c[2] + cam.cy };
}

/** World direction a photo pixel looks along (not unit length). */
export function ray(cam: Camera, p: P): V3 {
  return mulTV(cam.R, [(p.x - cam.cx) / cam.f, (p.y - cam.cy) / cam.f, 1]);
}

/** Where a pixel's line of sight meets the level plane at height z (0 = floor); null if it never does. */
export function onPlane(cam: Camera, p: P, z: number): V3 | null {
  const d = ray(cam, p), s = (z - cam.C[2]) / d[2];
  if (!(s > 0) || !isFinite(s)) return null;
  return [cam.C[0] + s * d[0], cam.C[1] + s * d[1], z];
}

export function floorAt(cam: Camera, p: P): P | null {
  const q = onPlane(cam, p, 0);
  return q && { x: q[0], y: q[1] };
}

/** Height of whatever is at pixel p, assuming it is straight above floor point `at`. */
export function heightAbove(cam: Camera, at: P, p: P): number {
  const d = ray(cam, p);
  const s = ((at.x - cam.C[0]) * d[0] + (at.y - cam.C[1]) * d[1]) / (d[0] * d[0] + d[1] * d[1]);
  return cam.C[2] + s * d[2];
}

/** Where a pixel's line of sight meets the wall standing on floor segment a→b. t runs 0..1 along the wall. */
export function wallHit(cam: Camera, p: P, a: P, b: P): { t: number; s: number; pt: P; h: number } | null {
  const d = ray(cam, p), ex = b.x - a.x, ey = b.y - a.y, rx = a.x - cam.C[0], ry = a.y - cam.C[1];
  const det = ex * d[1] - d[0] * ey;
  if (Math.abs(det) < 1e-9) return null;
  const s = (ex * ry - rx * ey) / det, t = (d[0] * ry - d[1] * rx) / det;
  if (s <= 0) return null;
  return { t, s, pt: { x: a.x + t * ex, y: a.y + t * ey }, h: cam.C[2] + s * d[2] };
}

/** A camera at C looking at `target` with no sideways tilt (for the sample room and tests). */
export function lookAt(C: V3, target: V3, f: number, w: number, h: number): Camera {
  const fwd = unit(sub(target, C)), right = unit(cross(fwd, [0, 0, 1])), down = cross(fwd, right);
  return { f, cx: w / 2, cy: h / 2, R: [right, down, fwd], C };
}
