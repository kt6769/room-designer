// A house drawn roughly by finger, straightened, then given its real size from a few typed numbers.
import type { P } from './camera.ts';
import { openingItem, heightNote, type PlanItem } from './plan.ts';

export interface SRoom { pts: P[] } // square-cornered loop in sketch px; rooms that touch share the very same x or y number
export interface SOpening { id: number; kind: 'door' | 'window'; room: number; edge: number; t: number; turn: number } // turn: bit 0 = hinge at the far end, bit 1 = opens outward
export interface Sketch { rooms: SRoom[]; openings: SOpening[] }
export type Answers = Record<string, number>; // cm, keyed by question; -1 = could not be measured, go by the drawing

const WALL = 20; // cm, wall thickness: lengths are typed as measured inside the room, walls are drawn on their middle lines
const len = (a: P, b: P) => Math.hypot(b.x - a.x, b.y - a.y);

// ── Drawing ──────────────────────────────────────────────────────────────────────────────────

/** A finger's wobbly loop → straight walls with square corners. Null when it is not a clear loop. */
function squareUp(stroke: P[], tiny: number): P[] | null {
  type Run = { h: boolean; len: number; sum: number }; // sum: the run's own line (its y when level, its x when upright) × length
  const runs: Run[] = [], loop = [...stroke, stroke[0]];
  for (let i = 0; i + 1 < loop.length; i++) {
    const a = loop[i], b = loop[i + 1], l = len(a, b), h = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
    if (l) runs.push({ h, len: l, sum: (h ? (a.y + b.y) / 2 : (a.x + b.x) / 2) * l });
  }
  const tidy = () => { // neighbours going the same way are one wall, round the end of the loop too
    for (let i = 0; i < runs.length && runs.length > 1;) {
      const j = (i + 1) % runs.length;
      if (runs[i].h !== runs[j].h) { i++; continue; }
      runs[i].len += runs[j].len; runs[i].sum += runs[j].sum; runs.splice(j, 1);
      if (j < i) i--;
    }
  };
  tidy();
  while (runs.length > 4) { // wobbles and rounded corners are the shortest runs: take them out one at a time
    let k = 0;
    runs.forEach((r, i) => { if (r.len < runs[k].len) k = i; });
    if (runs[k].len >= tiny) break;
    runs.splice(k, 1); tidy();
  }
  if (runs.length < 4 || runs.length % 2) return null;
  return runs.map((r, i) => { const n = runs[(i + 1) % runs.length], v = r.sum / r.len, u = n.sum / n.len; return r.h ? { x: u, y: v } : { x: v, y: u }; });
}

/** Walls of the new room that are close to a wall already drawn move onto it, so rooms sit flush. */
function snapRoom(pts: P[], rooms: SRoom[], tol: number): SRoom | null {
  const n = pts.length;
  pts = pts.map(p => ({ ...p }));
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n], ax = a.x === b.x ? 'x' : 'y', along = ax === 'x' ? 'y' : 'x';
    const lo = Math.min(a[along], b[along]) - tol, hi = Math.max(a[along], b[along]) + tol;
    let best = a[ax], gap = tol;
    for (const r of rooms) r.pts.forEach((c, j) => {
      const d = r.pts[(j + 1) % r.pts.length];
      if (c[ax] !== d[ax] || Math.max(c[along], d[along]) < lo || Math.min(c[along], d[along]) > hi) return;
      if (Math.abs(c[ax] - a[ax]) < gap) { gap = Math.abs(c[ax] - a[ax]); best = c[ax]; }
    });
    a[ax] = b[ax] = best;
  }
  return pts.every((p, i) => len(p, pts[(i + 1) % n]) >= 12) ? { pts } : null;
}

/** One finger stroke → a room. A drag from corner to corner (or any open scribble) gives a rectangle;
 *  a loop drawn round the room keeps its shape, with every wall made straight and every corner square.
 *  `tol` is how close, in sketch px, counts as "meant to touch". Null for a stroke too small to be a room. */
export function strokeRoom(raw: P[], rooms: SRoom[], tol = 18): SRoom | null {
  const stroke: P[] = [];
  for (const p of raw) if (!stroke.length || len(stroke[stroke.length - 1], p) >= tol / 3) stroke.push(p); // drop finger jitter
  if (raw.length) stroke.push(raw[raw.length - 1]);
  const xs = raw.map(p => p.x), ys = raw.map(p => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), small = Math.min(x1 - x0, y1 - y0);
  if (!(small >= tol * 2)) return null;
  const box = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  const closed = len(stroke[0], stroke[stroke.length - 1]) < small / 2;
  return snapRoom((closed && squareUp(stroke, Math.max(tol, small * 0.15))) || box, rooms, tol);
}

/** The wall nearest to a fat finger, and how far along it (0–1). */
export function nearestEdge(sk: Sketch, p: P, reach: number): { room: number; edge: number; t: number } | null {
  let best: { room: number; edge: number; t: number } | null = null, bd = reach;
  sk.rooms.forEach((r, room) => r.pts.forEach((a, edge) => {
    const b = r.pts[(edge + 1) % r.pts.length], l = len(a, b);
    const t = Math.max(0.12, Math.min(0.88, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (l * l)));
    const d = Math.hypot(a.x + (b.x - a.x) * t - p.x, a.y + (b.y - a.y) * t - p.y);
    if (d < bd) { bd = d; best = { room, edge, t }; }
  }));
  return best;
}

// ── Doors and windows ────────────────────────────────────────────────────────────────────────

/** Where an opening sits on wall a→b: it starts `start` from the corner it is nearer to and is `width` long.
 *  Used for the drawing (px) and the finished plan (cm), so both turn the door the same way. */
function place(a: P, b: P, into: P, o: SOpening, start: number, width: number) {
  const [c, d] = o.t < 0.5 ? [a, b] : [b, a], l = len(c, d) || 1, ux = (d.x - c.x) / l, uy = (d.y - c.y) / l;
  const s = Math.max(0, Math.min(start, l - width)), k = o.turn & 2 ? -1 : 1;
  const p1 = { x: c.x + ux * s, y: c.y + uy * s }, p2 = { x: c.x + ux * (s + width), y: c.y + uy * (s + width) };
  const [hinge, other] = o.turn & 1 ? [p2, p1] : [p1, p2];
  return { corner: c, p1, p2, hinge, other, inside: { x: (p1.x + p2.x) / 2 + into.x * k * width, y: (p1.y + p2.y) / 2 + into.y * k * width } };
}

/** Which way round the room was drawn: 1 or -1. */
const spin = (r: SRoom) => Math.sign(r.pts.reduce((s, p, i) => { const q = r.pts[(i + 1) % r.pts.length]; return s + p.x * q.y - q.x * p.y; }, 0)) || 1;

/** 1 for an ordinary corner, -1 for one that pokes into the room (the inside corner of an L). */
function bend(r: SRoom, i: number): number {
  const n = r.pts.length, p = r.pts[(i + n - 1) % n], c = r.pts[i % n], q = r.pts[(i + 1) % n];
  return Math.sign(((c.x - p.x) * (q.y - c.y) - (c.y - p.y) * (q.x - c.x)) * spin(r)) || 1;
}

/** Unit direction from wall `edge` into its room. */
function into(r: SRoom, edge: number): P {
  const a = r.pts[edge], b = r.pts[(edge + 1) % r.pts.length], l = (len(a, b) || 1) * spin(r);
  return { x: -(b.y - a.y) / l, y: (b.x - a.x) / l };
}

/** An opening as drawn on the sketch: `half` is half its drawn length in sketch px. */
export function openingShape(sk: Sketch, o: SOpening, half: number) {
  const r = sk.rooms[o.room], a = r.pts[o.edge], b = r.pts[(o.edge + 1) % r.pts.length];
  const at = (o.t < 0.5 ? o.t : 1 - o.t) * len(a, b);
  return place(a, b, into(r, o.edge), o, at - half, half * 2);
}

// ── Questions ────────────────────────────────────────────────────────────────────────────────

interface Seg { ax: 'x' | 'y'; from: number; to: number; at: number; whole: boolean; room: number; add: number } // a stretch of wall running along `ax`; add: cm from the length taped inside the room to the wall's middle line
const segKey = (s: Seg) => `${s.ax}|${s.from}|${s.to}|${s.at}`;

/** The stretches of wall that need a tape measure. Everything else follows from them: the wall
 *  opposite, a wall shared with the next room, the last wall of an odd-shaped room. */
function neededWalls(sk: Sketch): Seg[] {
  const whole: Seg[] = [], parts: Seg[] = [], corners = sk.rooms.flatMap(r => r.pts);
  sk.rooms.forEach((r, room) => r.pts.forEach((a, i) => {
    const b = r.pts[(i + 1) % r.pts.length], ax = a.y === b.y ? 'x' : 'y', fix = ax === 'x' ? 'y' : 'x';
    const lo = Math.min(a[ax], b[ax]), hi = Math.max(a[ax], b[ax]);
    whole.push({ ax, from: lo, to: hi, at: a[fix], whole: true, room, add: WALL * (bend(r, i) + bend(r, i + 1)) / 2 }); // a wall ending at a poking-in corner is not hidden behind the next wall there
    // Another room's corner on this wall cuts it into parts, which tie the two rooms together.
    const cuts = [...new Set(corners.filter(c => c[fix] === a[fix] && c[ax] > lo && c[ax] < hi).map(c => c[ax]))].sort((p, q) => p - q);
    if (cuts.length) [lo, ...cuts].forEach((v, k) => parts.push({ ax, from: v, to: cuts[k] ?? hi, at: a[fix], whole: false, room, add: 0 }));
  }));
  // Walls with a plain name (top, left…) go first in each room, so the odd inside walls of an L are the ones worked out.
  const named = (s: Seg) => (side(sk.rooms[s.room], s.ax === 'x', s.at) ? 0 : 1);
  whole.sort((p, q) => p.room - q.room || named(p) - named(q));
  // Whole walls first, room by room; a wall is asked for only if what is known so far does not already give it.
  const head = new Map<string, string>();
  const find = (k: string): string => { const p = head.get(k); return p === undefined ? k : find(p); };
  return [...whole, ...parts].filter(s => {
    const a = find(s.ax + s.from), b = find(s.ax + s.to);
    if (a !== b) head.set(a, b);
    return a !== b;
  });
}

export interface Question { key: string; room: number; text: string; how: string; a: P; b: P; optional?: boolean } // a–b: the part of the sketch to light up

/** Which wall of its room this is, as it looks on the drawing. Empty for a wall no single word fits, like the inside walls of an L. */
function side(r: SRoom, level: boolean, at: number): string {
  const v = r.pts.map(p => (level ? p.y : p.x));
  if (r.pts.filter((p, i) => { const q = r.pts[(i + 1) % r.pts.length]; return (p.y === q.y) === level && (level ? p.y : p.x) === at; }).length !== 1) return '';
  return at === Math.min(...v) ? (level ? 'top' : 'left') : at === Math.max(...v) ? (level ? 'bottom' : 'right') : '';
}

/** Every number the app needs, in the order it asks for them: one room at a time, its walls, then its doors and windows. */
export function questions(sk: Sketch): Question[] {
  const out: Question[] = neededWalls(sk).map(s => {
    const wall = side(sk.rooms[s.room], s.ax === 'x', s.at);
    return {
      key: segKey(s), room: s.room,
      text: s.whole ? (wall ? `How long is the ${wall} wall?` : 'How long is the orange wall?') : `How long is the orange part of ${wall ? `the ${wall}` : 'this'} wall?`,
      how: s.whole ? 'Measure along the floor, inside the room, from one corner to the other.' : 'Measure along the floor between the two orange dots. Each dot is a corner, or the spot where another wall meets this one.',
      a: s.ax === 'x' ? { x: s.from, y: s.at } : { x: s.at, y: s.from }, b: s.ax === 'x' ? { x: s.to, y: s.at } : { x: s.at, y: s.to },
    };
  });
  for (const o of sk.openings) {
    const g = openingShape(sk, o, 14), k = `o${o.id}`, r = sk.rooms[o.room], p = r.pts[o.edge], n = r.pts[(o.edge + 1) % r.pts.length];
    const wall = side(r, p.y === n.y, p.y === n.y ? p.y : p.x), room = o.room;
    out.push({ key: k + 'w', room, text: wall ? `How wide is the ${o.kind} on the ${wall} wall?` : `How wide is the orange ${o.kind}?`, how: o.kind === 'door' ? 'Measure the gap you walk through, from one side of the frame to the other.' : 'Measure the glass, from its left edge to its right edge.', a: g.p1, b: g.p2 });
    out.push({ key: k + 'd', room, text: `How far is that ${o.kind} from the corner?`, how: `Measure along the wall, from the orange corner to the near edge of the ${o.kind}.`, a: g.corner, b: g.p1 });
    if (o.kind === 'window') out.push(
      { key: k + 's', room, text: 'How high is the bottom of that window?', how: 'Measure straight up from the floor to the bottom of the glass.', a: g.p1, b: g.p2, optional: true },
      { key: k + 'h', room, text: 'How tall is that window?', how: 'Measure from the bottom of the glass to the top of the glass.', a: g.p1, b: g.p2, optional: true });
  }
  return out.map((q, i) => ({ q, i })).sort((x, y) => x.q.room - y.q.room || x.i - y.i).map(x => x.q); // keeps each room's own order
}

/** How many walls the app works out by itself. */
export function wallsSaved(sk: Sketch): number {
  return sk.rooms.reduce((n, r) => n + r.pts.length, 0) - neededWalls(sk).filter(s => s.whole).length;
}

// ── From numbers to the plan ─────────────────────────────────────────────────────────────────

/** Sketch x and y values → real cm. A length not given yet (or marked "can't measure") is taken from the drawing. */
function solve(sk: Sketch, ans: Answers) {
  const walls = neededWalls(sk);
  let cm = 0, px = 0;
  // shortcut: a wall between rooms is taken as 20 cm thick, and a part of a wall is used as typed;
  // ask for the wall thickness if whole houses come out too long or short.
  const real = (s: Seg) => (ans[segKey(s)] > 0 ? Math.max(1, ans[segKey(s)] + s.add) : 0);
  for (const s of walls) if (real(s)) { cm += real(s); px += s.to - s.from; }
  const scale = px ? cm / px : 3;
  const pos = { x: new Map<number, number>(), y: new Map<number, number>() };
  for (const ax of ['x', 'y'] as const) {
    const at = pos[ax], links = walls.filter(s => s.ax === ax);
    for (const v of [...new Set(sk.rooms.flatMap(r => r.pts.map(p => p[ax])))].sort((a, b) => a - b)) {
      if (at.has(v)) continue;
      at.set(v, v * scale); // rooms that touch nothing stay about where they were drawn
      for (const todo = [v]; todo.length;) {
        const c = todo.pop()!;
        for (const s of links) {
          const l = real(s) || (s.to - s.from) * scale;
          if (s.from === c && !at.has(s.to)) { at.set(s.to, at.get(c)! + l); todo.push(s.to); }
          if (s.to === c && !at.has(s.from)) { at.set(s.from, at.get(c)! - l); todo.push(s.from); }
        }
      }
    }
  }
  return (p: P): P => ({ x: pos.x.get(p.x)!, y: pos.y.get(p.y)! });
}

/** The finished house: wall corners, walls as pairs of corner indexes, and doors and windows. Centred on 0,0. */
export function sketchPlan(sk: Sketch, ans: Answers): { pts: P[]; edges: [number, number][]; furniture: PlanItem[] } {
  const cm = solve(sk, ans), corners = sk.rooms.flatMap(r => r.pts);
  const pts: P[] = [], index = new Map<string, number>(), edges = new Map<string, [number, number]>();
  const node = (p: P) => { const k = `${p.x}|${p.y}`; if (!index.has(k)) { index.set(k, pts.length); pts.push(cm(p)); } return index.get(k)!; };
  for (const r of sk.rooms) r.pts.forEach((a, i) => {
    const b = r.pts[(i + 1) % r.pts.length], ax = a.y === b.y ? 'x' : 'y', fix = ax === 'x' ? 'y' : 'x';
    // A shared wall is drawn once, and a wall another room's corner sits on is split there.
    const on = [a, b, ...corners.filter(c => c[fix] === a[fix] && c[ax] > Math.min(a[ax], b[ax]) && c[ax] < Math.max(a[ax], b[ax]))]
      .map(node).filter((v, k, all) => all.indexOf(v) === k).sort((p, q) => pts[p][ax] - pts[q][ax]);
    for (let k = 0; k + 1 < on.length; k++) edges.set(`${on[k]}-${on[k + 1]}`, [on[k], on[k + 1]]);
  });

  const furniture: PlanItem[] = [];
  for (const o of sk.openings) {
    const r = sk.rooms[o.room], a = cm(r.pts[o.edge]), b = cm(r.pts[(o.edge + 1) % r.pts.length]), l = len(a, b), k = `o${o.id}`;
    const w = Math.min(ans[k + 'w'] > 0 ? ans[k + 'w'] : o.kind === 'door' ? 80 : 100, l - WALL);
    const half = bend(r, o.t < 0.5 ? o.edge : o.edge + 1) * WALL / 2; // typed from the inside corner, which sits before the wall's end, or past it at a poking-in corner
    const from = ans[k + 'd'] >= 0 ? ans[k + 'd'] + half : (o.t < 0.5 ? o.t : 1 - o.t) * l - w / 2;
    const g = place(a, b, into(r, o.edge), o, Math.max(half, 0, from), w);
    const item = openingItem(o.kind, g.hinge, g.other, g.inside);
    const note = o.kind === 'window' && ans[k + 's'] >= 0 && ans[k + 'h'] > 0 ? heightNote(ans[k + 's'], ans[k + 's'] + ans[k + 'h']) : undefined;
    if (item) furniture.push(note ? { ...item, note } : item);
  }

  if (!pts.length) return { pts, edges: [], furniture };
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y), cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  for (const p of [...pts, ...furniture]) { p.x -= cx; p.y -= cy; }
  return { pts, edges: [...edges.values()], furniture };
}
