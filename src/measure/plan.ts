// Turns what was measured in the photos (cm, in the tape's own frame) into walls and furniture for the editor.
import type { P } from './camera.ts';

/** Puts wall corners in order around the room: the shortest loop through all of them (right for
 *  rectangles, L-shapes and most other rooms). */
export function orderCorners<T extends P>(c: T[]): T[] {
  const n = c.length;
  if (n < 4) return c.slice();
  const d = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);
  if (n > 9) { // shortcut: too many loops to try them all, go round the middle instead; upgrade if rooms with 10+ corners come out tangled
    const mx = c.reduce((s, p) => s + p.x, 0) / n, my = c.reduce((s, p) => s + p.y, 0) / n;
    return c.slice().sort((a, b) => Math.atan2(a.y - my, a.x - mx) - Math.atan2(b.y - my, b.x - mx));
  }
  let best: number[] = [], bestLen = Infinity;
  const used = new Array(n).fill(false), path = [0];
  used[0] = true;
  const go = (len: number) => {
    if (len >= bestLen) return;
    if (path.length === n) { const t = len + d(c[path[n - 1]], c[0]); if (t < bestLen) { bestLen = t; best = path.slice(); } return; }
    for (let i = 1; i < n; i++) if (!used[i]) { used[i] = true; path.push(i); go(len + d(c[path[path.length - 2]], c[i])); path.pop(); used[i] = false; }
  };
  go(0);
  return best.map(i => c[i]);
}

/** Three corners of a rectangular room give the fourth. Returns the four in order round the room,
 *  or the input unchanged when it is not three corners with a roughly square one among them. */
export function completeRect(c: P[]): P[] {
  if (c.length !== 3) return c;
  let best = -1, off = 0.35; // cosine of the corner's angle: within about 20° of square
  for (let i = 0; i < 3; i++) {
    const b = c[i], a = c[(i + 1) % 3], d = c[(i + 2) % 3];
    const cos = Math.abs(((a.x - b.x) * (d.x - b.x) + (a.y - b.y) * (d.y - b.y)) / (Math.hypot(a.x - b.x, a.y - b.y) * Math.hypot(d.x - b.x, d.y - b.y) || 1));
    if (cos < off) { off = cos; best = i; }
  }
  if (best < 0) return c;
  const b = c[best], a = c[(best + 1) % 3], d = c[(best + 2) % 3];
  return [a, b, d, { x: a.x + d.x - b.x, y: a.y + d.y - b.y }];
}

export interface Marks {
  corners: P[]; // room corners in order around the room
  openings: { kind: 'door' | 'window'; a: P; b: P; sill?: number; top?: number }[]; // a door's `a` is its hinge side; sill/top are cm above the floor
  pieces: { name: string; a: P; b: P; depth: number }[]; // depth is signed, to the left of a→b
}
export interface PlanItem { path: string; name?: string; x: number; y: number; w: number; h: number; rot: number; zi: number; flip?: boolean; note?: string }

const DEG = 180 / Math.PI;
const r1d = (v: number) => Math.round(v * 10) / 10;

function nearestOnWalls(p: P, pts: P[], edges: number): P {
  let best = p, bd = Infinity;
  for (let i = 0; i < edges; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], ex = b.x - a.x, ey = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.y - a.y) * ey) / (ex * ex + ey * ey || 1)));
    const q = { x: a.x + t * ex, y: a.y + t * ey }, d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < bd) { bd = d; best = q; }
  }
  return best;
}

/** A door or window lying on wall line a–b, turned so it faces the point `inside` (doors swing that way, hinged at a). */
export function openingItem(kind: 'door' | 'window', a: P, b: P, inside: P): PlanItem | null {
  // The item's local "down" must point into the room.
  const swap = -(b.y - a.y) * (inside.x - a.x) + (b.x - a.x) * (inside.y - a.y) < 0;
  if (swap) [a, b] = [b, a];
  const w = Math.hypot(b.x - a.x, b.y - a.y);
  if (w < 1) return null;
  const nx = -(b.y - a.y) / w, ny = (b.x - a.x) / w;
  const off = kind === 'door' ? w * 12.5 / 133 : 7.5; // centre the sprite's wall strip on the wall line
  return { path: kind, x: a.x - nx * off, y: a.y - ny * off, w: r1d(w), h: kind === 'door' ? r1d(w) : 15, rot: Math.atan2(b.y - a.y, b.x - a.x) * DEG, zi: 100,
    ...(kind === 'door' && swap ? { flip: true } : {}) }; // the door picture is hinged at its left end
}

/** How high a window sits, in words, or nothing when only its width was marked. */
export function heightNote(sill?: number, top?: number): string | undefined {
  if (sill === undefined || top === undefined || top - sill < 10) return undefined;
  const both = (cm: number) => `${Math.round(cm)} cm (${Math.round(cm / 2.54)}″)`;
  return `${both(Math.max(0, sill))} off the floor · ${both(top - Math.max(0, sill))} tall`;
}

/** Marks → wall corners + editor furniture, rotated so the longest wall is level and centred on 0,0. */
export function buildPlan(m: Marks, closed: boolean, square: boolean): { pts: P[]; furniture: PlanItem[] } {
  const n = m.corners.length;
  closed = closed && n >= 3;
  const edges = closed ? n : Math.max(0, n - 1);
  let ang = 0, longest = 0;
  for (let i = 0; i < edges; i++) {
    const a = m.corners[i], b = m.corners[(i + 1) % n], len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > longest) { longest = len; ang = -Math.atan2(b.y - a.y, b.x - a.x); }
  }
  const cos = Math.cos(ang), sin = Math.sin(ang);
  const rot = (p: P): P => ({ x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos });
  const pts = m.corners.map(rot);

  if (square) for (let pass = 0; pass < 2; pass++) for (let i = 0; i < edges; i++) {
    const a = pts[i], b = pts[(i + 1) % n], len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    if (Math.abs(b.y - a.y) / len < 0.26) a.y = b.y = (a.y + b.y) / 2;      // within 15° of level
    else if (Math.abs(b.x - a.x) / len < 0.26) a.x = b.x = (a.x + b.x) / 2; // within 15° of upright
  }

  // Corners were clicked on the inside face of the walls, but the editor draws a 20 cm wall
  // centred on its line. Push the outline out by half a wall so the floor keeps its measured size.
  if (closed) {
    let area = 0;
    for (let i = 0; i < n; i++) area += pts[i].x * pts[(i + 1) % n].y - pts[(i + 1) % n].x * pts[i].y;
    const out = (a: P, b: P) => { const l = (Math.hypot(b.x - a.x, b.y - a.y) || 1) * Math.sign(area || 1); return { x: (b.y - a.y) / l, y: -(b.x - a.x) / l }; };
    const moved = pts.map((p, i) => {
      const n1 = out(pts[(i + n - 1) % n], p), n2 = out(p, pts[(i + 1) % n]);
      const k = 10 / Math.max(0.2, 1 + n1.x * n2.x + n1.y * n2.y);
      return { x: p.x + (n1.x + n2.x) * k, y: p.y + (n1.y + n2.y) * k };
    });
    moved.forEach((p, i) => { pts[i] = p; });
  }

  const mid = pts.reduce((s, p) => ({ x: s.x + p.x / n, y: s.y + p.y / n }), { x: 0, y: 0 });
  const furniture: PlanItem[] = [];

  const seen: { kind: string; x: number; y: number; w: number }[] = [];
  for (const o of m.openings) {
    let a = rot(o.a), b = rot(o.b);
    if (edges) { a = nearestOnWalls(a, pts, edges); b = nearestOnWalls(b, pts, edges); }
    // The same door or window marked in two photos is still one: keep the first.
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    if (seen.some(s => s.kind === o.kind && Math.hypot(s.x - mx, s.y - my) < Math.max(s.w, Math.hypot(b.x - a.x, b.y - a.y)) / 2)) continue;
    seen.push({ kind: o.kind, x: mx, y: my, w: Math.hypot(b.x - a.x, b.y - a.y) });
    const item = openingItem(o.kind, a, b, mid);
    const note = o.kind === 'window' ? heightNote(o.sill, o.top) : undefined;
    if (item) furniture.push(note ? { ...item, note } : item);
  }

  for (const pc of m.pieces) {
    let a = rot(pc.a), b = rot(pc.b);
    if (pc.depth < 0) [a, b] = [b, a];
    const w = Math.hypot(b.x - a.x, b.y - a.y);
    if (w < 1 || Math.abs(pc.depth) < 1) continue;
    let turn = Math.atan2(b.y - a.y, b.x - a.x) * DEG, at = a;
    if (Math.abs(turn) > 90) { // the same rectangle from its opposite corner, so its name reads the right way up
      const h = Math.abs(pc.depth);
      at = { x: b.x - (b.y - a.y) / w * h, y: b.y + (b.x - a.x) / w * h };
      turn += turn > 0 ? -180 : 180;
    }
    furniture.push({ path: 'generic-object', name: pc.name, x: at.x, y: at.y, w: r1d(w), h: r1d(Math.abs(pc.depth)), rot: turn, zi: 100 });
  }

  const all = [...pts, ...furniture];
  if (!all.length) return { pts, furniture };
  const cx = (Math.min(...all.map(p => p.x)) + Math.max(...all.map(p => p.x))) / 2;
  const cy = (Math.min(...all.map(p => p.y)) + Math.max(...all.map(p => p.y))) / 2;
  for (const p of all) { p.x -= cx; p.y -= cy; }
  return { pts, furniture };
}
