// Harder cases for the photo solver: odd rooms, hidden corners, tilted phones, wrong lens info, bad clicks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lookAt, project, floorAt, mulMM, rodrigues, type Camera, type P, type V3 } from '../src/measure/camera.ts';
import { solveRoom, type PhotoObs, type RefSpec } from '../src/measure/solve.ts';
import { orderCorners } from '../src/measure/plan.ts';

let seed = 5;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const d = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);

interface Scene {
  room: P[]; ceil: number; tape: [P, P]; views: [V3, V3][];
  w?: number; h?: number; f35?: number; tellLens?: number | false; roll?: number; noise?: number; ends?: 'both' | 'top' | 'floor'; edges?: V3[][];
}
function shoot(s: Scene): { photos: PhotoObs[]; cams: Camera[]; seen: Set<number> } {
  const seen = new Set<number>();
  const w = s.w ?? 3024, h = s.h ?? 4032, f35 = s.f35 ?? 26, f = f35 * Math.hypot(w, h) / 43.27, n = s.noise ?? 0;
  const j = (p: P): P => ({ x: p.x + n * gauss(), y: p.y + n * gauss() });
  const ok = (p: P | null): p is P => !!p && p.x > 0 && p.x < w && p.y > 0 && p.y < h;
  const photos: PhotoObs[] = [], cams: Camera[] = [];
  s.views.forEach(([C, T], id) => {
    let cam = lookAt(C, T, f, w, h);
    if (s.roll) cam = { ...cam, R: mulMM(rodrigues([0, 0, s.roll * (id % 2 ? -1 : 1)]), cam.R) };
    const ref = s.tape.map(p => project(cam, [p.x, p.y, 0]));
    if (!ref.every(ok)) return;
    const posts = s.room.flatMap((c, ci) => {
      const top = s.ends === 'floor' ? null : project(cam, [c.x, c.y, s.ceil]), fl = s.ends === 'top' ? null : project(cam, [c.x, c.y, 0]);
      const a = ok(top) ? j(top) : null, b = ok(fl) ? j(fl) : null;
      if (a || b) seen.add(ci);
      return a && b ? [{ a, b }] : a ? [{ a }] : b ? [{ a: b }] : [];
    });
    for (const [A, B] of s.edges ?? []) { const a = project(cam, A), b = project(cam, B); if (ok(a) && ok(b)) posts.push({ a: j(a), b: j(b), free: true } as never); }
    photos.push({ id, w, h, f35: s.tellLens === false ? undefined : (s.tellLens ?? f35), ref: (ref as P[]).map(j), posts });
    cams.push(cam);
  });
  return { photos, cams, seen };
}
const tapeSpec = (s: Scene): RefSpec => ({ kind: 'stick', long: d(s.tape[0], s.tape[1]), short: 0 });
/** Largest difference (cm) between the true wall lengths and the solved ones, walls matched in order round the room. */
function wallError(s: Scene, corners: P[]): number {
  if (corners.length !== s.room.length) return 999;
  const loop = (c: P[]) => c.map((p, i) => d(p, c[(i + 1) % c.length]));
  const want = loop(s.room), got = loop(orderCorners(corners)), n = want.length;
  let best = Infinity;
  for (const g of [got, [...got].reverse()]) for (let k = 0; k < n; k++) best = Math.min(best, Math.max(...want.map((e, i) => Math.abs(e - g[(i + k) % n]))));
  return best;
}
const rect = (w: number, dd: number): P[] => [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: dd }, { x: 0, y: dd }];
const cornersIn = (w: number, dd: number, hgt = 150, aim = 70): [V3, V3][] => [
  [[30, 30, hgt], [w, dd * 0.53, aim]], [[w - 30, 30, hgt], [0, dd * 0.53, aim]],
  [[w - 30, dd - 30, hgt], [0, dd * 0.47, aim]], [[30, dd - 30, hgt], [w, dd * 0.47, aim]],
];
const base = (over: Partial<Scene> = {}): Scene => ({ room: rect(400, 300), ceil: 250, tape: [{ x: 150, y: 150 }, { x: 250, y: 150 }], views: cornersIn(400, 300), ...over });

test('L-shaped room with six corners', () => {
  const room: P[] = [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 250 }, { x: 280, y: 250 }, { x: 280, y: 420 }, { x: 0, y: 420 }];
  const s: Scene = { room, ceil: 240, tape: [{ x: 150, y: 150 }, { x: 250, y: 150 }], f35: 13, w: 4032, h: 3024,
    views: [[[30, 30, 150], [300, 250, 80]], [[470, 30, 150], [150, 220, 80]], [[30, 390, 150], [250, 120, 80]], [[250, 390, 150], [120, 100, 80]], [[470, 220, 150], [100, 100, 80]]] };
  const { photos } = shoot(s);
  assert.ok(photos.length >= 4, `only ${photos.length} photos see the tape`);
  const fit = solveRoom(photos, tapeSpec(s));
  assert.ok(wallError(s, fit.corners) < 1, `wall error ${wallError(s, fit.corners)} with ${fit.corners.length} corners`);
  assert.ok(Math.abs(fit.H - 240) < 1);
});

const FRAMES: V3[][] = [[[400, 100, 90], [400, 100, 210]], [[400, 220, 90], [400, 220, 210]], [[0, 90, 0], [0, 90, 205]], [[0, 170, 0], [0, 170, 205]]];

test('only the ceiling ends of the corners are visible (floor hidden by furniture), door and window frames give the uprights', () => {
  const s = base({ ends: 'top', edges: FRAMES });
  const fit = solveRoom(shoot(s).photos, tapeSpec(s));
  // With no floor ends the ceiling height cannot be measured, so the room is right only as far as the assumed 250 cm is.
  assert.ok(wallError(s, fit.corners) < 1, `wall error ${wallError(s, fit.corners)}`);
});

test('ceiling-only corners with a ceiling that is not the usual height: one full corner anywhere fixes it', () => {
  const s = base({ ends: 'top', ceil: 290, edges: FRAMES });
  const { photos, cams } = shoot(s);
  const fl = project(cams[0], [400, 300, 0])!;
  const far = photos[0].posts.reduce((b, p) => (Math.abs(p.a.x - fl.x) < Math.abs(b.a.x - fl.x) ? p : b));
  far.b = fl;
  const fit = solveRoom(photos, tapeSpec(s));
  assert.ok(Math.abs(fit.H - 290) < 2, `ceiling ${fit.H}`);
  assert.ok(wallError(s, fit.corners) < 2, `wall error ${wallError(s, fit.corners)}`);
});

test('only the floor ends are clicked, with door and window frames', () => {
  const s = base({ ends: 'floor', edges: FRAMES });
  const fit = solveRoom(shoot(s).photos, tapeSpec(s));
  assert.ok(wallError(s, fit.corners) < 1, `wall error ${wallError(s, fit.corners)}`);
});

test('phone held crooked (6° roll) and low (125 cm)', () => {
  const s = base({ roll: 0.1, views: cornersIn(400, 300, 125, 65), tape: [{ x: 170, y: 150 }, { x: 230, y: 150 }], edges: FRAMES });
  const { photos } = shoot(s);
  assert.equal(photos.length, 4);
  const fit = solveRoom(photos, tapeSpec(s));
  if (process.env.DBG) console.log('crooked', photos.map(p => p.posts.map(q => (q.b ? 2 : 1)).join('')), fit.corners.map(c => [Math.round(c.x), Math.round(c.y)].join()), [...fit.photos.values()].map(p => p.rms.toFixed(1)));
  assert.ok(wallError(s, fit.corners) < 1, `wall error ${wallError(s, fit.corners)}`);
});

test('lens info in the photo is 10% wrong', () => {
  const s = base({ f35: 26, tellLens: 28.6 });
  const fit = solveRoom(shoot(s).photos, tapeSpec(s));
  assert.ok(wallError(s, fit.corners) < 2, `wall error ${wallError(s, fit.corners)}`);
});

test('ultra-wide lens, landscape, every corner in every photo', () => {
  const s = base({ f35: 13, w: 4032, h: 3024, views: cornersIn(400, 300, 150, 100).map(([C]) => [C, [200, 150, 100]] as [V3, V3]) });
  const { photos } = shoot(s);
  assert.ok(photos.every(p => p.posts.length >= 2), photos.map(p => p.posts.length).join());
  const fit = solveRoom(photos, tapeSpec(s));
  assert.ok(wallError(s, fit.corners) < 0.5, `wall error ${wallError(s, fit.corners)}`);
});

test('big room (7 × 5 m) with a 1 m tape, ±2 px clicks', () => {
  seed = 21;
  const errs: number[] = [];
  for (let r = 0; r < 25; r++) {
    const s: Scene = { room: rect(700, 500), ceil: 270, tape: [{ x: 300, y: 250 }, { x: 400, y: 250 }], views: cornersIn(700, 500), noise: 2 };
    const { photos } = shoot(s);
    errs.push(wallError(s, solveRoom(photos, tapeSpec(s)).corners));
  }
  errs.sort((a, b) => a - b);
  console.log('7x5 m room, 2 px: median', errs[12].toFixed(1), 'worst', errs[24].toFixed(1));
  assert.ok(errs[12] < 5 && errs[24] < 15, `median ${errs[12]} worst ${errs[24]}`);
});

test('a badly placed click is pointed out', () => {
  const s = base({ edges: FRAMES, f35: 9, w: 4032, h: 3024, views: cornersIn(400, 300, 150, 100).map(([C]) => [C, [200, 150, 100]] as [V3, V3]) });
  const { photos } = shoot(s);
  const k = photos[1].posts.findIndex(p => p.b), hit = photos[1].posts[k];
  hit.a = { x: hit.a.x + 90, y: hit.a.y - 60 };
  const fit = solveRoom(photos, tapeSpec(s));
  const out = fit.photos.get(1)!.outliers;
  if (process.env.DBG) console.log('posts', photos.map(p => p.posts.length), 'rms', [...fit.photos.values()].map(p => p.rms.toFixed(1)), 'corners', fit.corners.length);
  assert.ok(out.some(o => o.kind === 'post' && o.index === k), JSON.stringify(out));
  assert.equal(fit.photos.get(0)!.outliers.length, 0);
});

test('measuring a floor distance in one photo agrees with another photo', () => {
  seed = 9;
  const s = base({ noise: 1.5 });
  const { photos, cams } = shoot(s);
  const fit = solveRoom(photos, tapeSpec(s));
  // A 170 cm sofa front edge seen in photos 0 and 3.
  for (const id of [0, 3]) {
    const c = fit.photos.get(id)!.cam;
    const a = floorAt(c, project(cams[id], [210, 215, 0])!)!, b = floorAt(c, project(cams[id], [380, 215, 0])!)!;
    assert.ok(Math.abs(d(a, b) - 170) < 3, `photo ${id}: ${d(a, b)}`);
  }
});

test('never returns nonsense: 60 random rooms and camera spots', () => {
  seed = 77;
  let solved = 0, bad = 0, shots = 0, flagged = 0;
  const errs: number[] = [];
  for (let r = 0; r < 150; r++) {
    const w = 260 + rnd() * 380, dd = 240 + rnd() * 300, ceil = 230 + rnd() * 60, hgt = 120 + rnd() * 50;
    const tx = w * (0.35 + rnd() * 0.2), ty = dd * (0.4 + rnd() * 0.2), ang = rnd() * Math.PI, L = 60 + rnd() * 60;
    const s: Scene = { room: rect(w, dd), ceil, tape: [{ x: tx, y: ty }, { x: tx + L * Math.cos(ang), y: ty + L * Math.sin(ang) }],
      views: cornersIn(w, dd, hgt, 60 + rnd() * 40), noise: 2, roll: (rnd() - 0.5) * 0.1, tellLens: rnd() < 0.3 ? false : undefined };
    const { photos, seen } = shoot(s);
    if (photos.length < 3 || seen.size < 4 || photos.some(p => p.posts.filter(q => q.b).length < 2)) continue; // the screen would ask for more in these
    const fit = solveRoom(photos, tapeSpec(s));
    for (const c of fit.corners) assert.ok(isFinite(c.x) && isFinite(c.y), 'corner is not a number');
    assert.ok(isFinite(fit.H));
    const e = wallError(s, fit.corners);
    for (const p of fit.photos.values()) { shots++; if (p.outliers.length) flagged++; }
    solved++;
    if (e > 15) { bad++; if (process.env.DBG) console.log('bad', r, e.toFixed(0), 'corners', fit.corners.length, 'posts', photos.map(p => p.posts.map(q => (q.b ? 2 : 1)).join('')).join(' '), 'room', Math.round(w), Math.round(dd)); }
    errs.push(e);
  }
  errs.sort((a, b) => a - b);
  console.log(`random rooms: ${solved} solved, median ${errs[solved >> 1].toFixed(1)} cm, 90% ${errs[Math.floor(solved * 0.9)].toFixed(1)} cm, over 15 cm: ${bad}`);
  assert.ok(flagged <= shots * 0.05, `${flagged} of ${shots} good photos were wrongly flagged as having a bad click`);
  assert.ok(solved >= 25, `only ${solved} scenes were usable`);
  assert.ok(errs[solved >> 1] < 7, `median ${errs[solved >> 1]}`);
  assert.ok(bad <= solved * 0.1, `${bad} of ${solved} rooms off by more than 15 cm`);
});
