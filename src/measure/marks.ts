// Turns the taps on doors, windows and furniture into room centimetres, once the photos are solved.
import { type Camera, type P, floorAt, wallHit } from './camera.ts';
import type { RoomFit } from './solve.ts';
import { orderCorners, completeRect, type Marks } from './plan.ts';

// Doors, windows and furniture are kept as the clicks themselves, so they sharpen as the room solve improves.
export interface Opening { kind: 'door' | 'window'; photo: number; a: P; b: P }
export interface Piece { name: string; photo: number; pts: P[] }
const len = (a: P, b: P) => Math.hypot(b.x - a.x, b.y - a.y);

export function wallsOf(c: P[], closed: boolean): [P, P][] {
  const n = c.length, out: [P, P][] = [];
  for (let i = 0; i + 1 < n || (closed && n >= 3 && i < n); i++) out.push([c[i], c[(i + 1) % n]]);
  return out;
}

export function windowAt(cam: Camera, o: Opening, walls: [P, P][], mid: P): { a: P; b: P; sill: number; top: number } | null {
  let best: { s: number; w: [P, P]; pt: P; h: number } | null = null;
  const side = (w: [P, P], x: number, y: number) => (w[1].x - w[0].x) * (y - w[0].y) - (w[1].y - w[0].y) * (x - w[0].x);
  for (const w of walls) {
    // Only walls seen from their room side: a photo taken through a doorway must not pick the wall behind the camera.
    if (walls.length > 2 && side(w, cam.C[0], cam.C[1]) * side(w, mid.x, mid.y) < 0) continue;
    const h = wallHit(cam, o.a, w[0], w[1]);
    if (h && h.t > -0.05 && h.t < 1.05 && (!best || h.s < best.s)) best = { s: h.s, w, pt: h.pt, h: h.h };
  }
  const h2 = best && wallHit(cam, o.b, best.w[0], best.w[1]);
  return best && h2 ? { a: best.pt, b: h2.pt, sill: Math.min(best.h, h2.h), top: Math.max(best.h, h2.h) } : null;
}

export function pieceAt(cam: Camera, pts: P[]): { a: P; b: P; depth: number } | null {
  const [a, b, c] = pts.map(p => floorAt(cam, p));
  if (!a || !b || !c) return null;
  const w = len(a, b) || 1;
  return { a, b, depth: ((c.x - a.x) * -(b.y - a.y) + (c.y - a.y) * (b.x - a.x)) / w };
}

/** Everything marked so far, in room centimetres. */
export function resolve(doc: { openings: Opening[]; pieces: Piece[] }, fit: RoomFit, closed: boolean, square: boolean): Marks {
  // Three corners of a square-cornered room are enough: the fourth is worked out.
  const corners = closed && square ? completeRect(orderCorners(fit.corners)) : orderCorners(fit.corners), walls = wallsOf(corners, closed), n = corners.length || 1;
  const mid = corners.reduce((s, p) => ({ x: s.x + p.x / n, y: s.y + p.y / n }), { x: 0, y: 0 });
  const marks: Marks = { corners, openings: [], pieces: [] };
  for (const o of doc.openings) {
    const cam = fit.photos.get(o.photo)?.cam;
    if (!cam) continue;
    if (o.kind === 'window') { const w = windowAt(cam, o, walls, mid); if (w) marks.openings.push({ kind: 'window', ...w }); continue; }
    const a = floorAt(cam, o.a), b = floorAt(cam, o.b);
    if (a && b) marks.openings.push({ kind: 'door', a, b });
  }
  for (const pc of doc.pieces) {
    const cam = fit.photos.get(pc.photo)?.cam, r = cam && pieceAt(cam, pc.pts);
    if (r) marks.pieces.push({ name: pc.name, ...r });
  }
  return marks;
}

/** How big the zoom circle draws the photo for a finger: screen px per photo px, where s is the same
 *  for the photo as it sits on screen. While a finger slides, the dot moves so the picture in the
 *  circle follows the finger exactly: one steady speed, about six times finer than the photo itself. */
export function loupeZoom(s: number): number { return Math.max(6 * s, 0.75); }
