import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lookAt, project, floorAt, type Camera, type P, type V3 } from '../src/measure/camera.ts';
import { solveRoom, type PhotoObs, type RefSpec } from '../src/measure/solve.ts';

// A 400 × 300 cm room, 250 cm ceiling, photographed with a phone (held upright, main lens: each photo sees the tape and two wall corners).
const W = 3024, Hh = 4032, F = 0.6 * Math.hypot(W, Hh), CEIL = 250;
const ROOM: P[] = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }];
const CAMS: [V3, V3][] = [
  [[30, 30, 150], [400, 160, 70]],
  [[370, 30, 150], [0, 160, 70]],
  [[370, 270, 150], [0, 140, 70]],
  [[30, 270, 150], [400, 140, 70]],
];

let seed = 1;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const inFrame = (p: P | null): p is P => !!p && p.x > 0 && p.x < W && p.y > 0 && p.y < Hh;

/** What a user would click in each photo, with `noise` px of click error. */
export function shoot(refPts: P[], noise: number, opts: { exif?: boolean; cams?: [V3, V3][]; fScale?: number } = {}): { photos: PhotoObs[]; cams: Camera[] } {
  const photos: PhotoObs[] = [], cams: Camera[] = [];
  const j = (p: P): P => ({ x: p.x + noise * gauss(), y: p.y + noise * gauss() });
  (opts.cams ?? CAMS).forEach(([C, T], id) => {
    const cam = lookAt(C, T, F * (opts.fScale ?? 1), W, Hh);
    const ref = refPts.map(p => project(cam, [p.x, p.y, 0]));
    if (!ref.every(inFrame)) return;
    const posts = ROOM.flatMap(c => {
      const top = project(cam, [c.x, c.y, CEIL]), floor = project(cam, [c.x, c.y, 0]);
      const a = inFrame(top) ? j(top) : null, b = inFrame(floor) ? j(floor) : null;
      return a && b ? [{ a, b }] : a ? [{ a }] : b ? [{ a: b }] : [];
    });
    photos.push({ id, w: W, h: Hh, f35: opts.exif === false ? undefined : 26, ref: (ref as P[]).map(j), posts });
    cams.push(cam);
  });
  return { photos, cams };
}

const STICK: P[] = [{ x: 150, y: 150 }, { x: 250, y: 150 }];
const stick: RefSpec = { kind: 'stick', long: 100, short: 0 };
const d = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);
/** Sorted distances between all found corners: for the true room 300,300,400,400,500,500. */
const spans = (c: P[]) => c.flatMap((a, i) => c.slice(i + 1).map(b => d(a, b))).sort((x, y) => x - y);
const TRUE = [300, 300, 400, 400, 500, 500];

test('exact clicks recover the room exactly', () => {
  const { photos, cams } = shoot(STICK, 0);
  assert.equal(photos.length, 4);
  const fit = solveRoom(photos, stick);
  assert.equal(fit.corners.length, 4);
  spans(fit.corners).forEach((s, i) => assert.ok(Math.abs(s - TRUE[i]) < 0.5, `span ${s} vs ${TRUE[i]}`));
  assert.ok(Math.abs(fit.H - CEIL) < 0.5, `ceiling ${fit.H}`);
  for (const [id, p] of fit.photos) {
    assert.ok(Math.abs(p.cam.f - F) / F < 0.005, `focal ${p.cam.f}`);
    assert.ok(Math.abs(p.cam.C[2] - cams[id].C[2]) < 1, `camera height ${p.cam.C[2]}`);
    assert.ok(p.rms < 0.5);
  }
});

test('works without lens info in the photo', () => {
  const fit = solveRoom(shoot(STICK, 0, { exif: false }).photos, stick);
  spans(fit.corners).forEach((s, i) => assert.ok(Math.abs(s - TRUE[i]) < 1, `span ${s} vs ${TRUE[i]}`));
});

test('works with a wide lens the EXIF does not mention', () => {
  const fit = solveRoom(shoot(STICK, 0, { exif: false, fScale: 0.6 }).photos, stick);
  spans(fit.corners).forEach((s, i) => assert.ok(Math.abs(s - TRUE[i]) < 1, `span ${s} vs ${TRUE[i]}`));
});

test('one photo alone still measures', () => {
  const { photos } = shoot(STICK, 0);
  const fit = solveRoom([photos[0]], stick);
  const c = fit.photos.get(0)!.cam;
  // Measure the 400 cm wall seen from this photo via the floor.
  const truth = lookAt(CAMS[0][0], CAMS[0][1], F, W, Hh);
  const a = floorAt(c, project(truth, [400, 300, 0])!)!, b = floorAt(c, project(truth, [400, 100, 0])!)!;
  assert.ok(Math.abs(d(a, b) - 200) < 1, `got ${d(a, b)}`);
});

test('a sheet of paper works as the reference too', () => {
  const sheet: P[] = [{ x: 180, y: 140 }, { x: 207.94, y: 140 }, { x: 207.94, y: 161.59 }, { x: 180, y: 161.59 }];
  const fit = solveRoom(shoot(sheet, 0).photos, { kind: 'rect', long: 27.94, short: 21.59 });
  spans(fit.corners).forEach((s, i) => assert.ok(Math.abs(s - TRUE[i]) < 1, `span ${s} vs ${TRUE[i]}`));
});

/** Worst and median wall-length error (cm) over many noisy sessions. */
function trial(refPts: P[], ref: RefSpec, noise: number, runs: number, opts = {}) {
  const errs: number[] = [];
  let claimed = 0;
  for (let r = 0; r < runs; r++) {
    const fit = solveRoom(shoot(refPts, noise, opts).photos, ref);
    if (fit.corners.length !== 4) { errs.push(999); continue; }
    const s = spans(fit.corners);
    errs.push(Math.max(...s.slice(0, 4).map((e, i) => Math.abs(e - TRUE[i]))));
    claimed += fit.sd;
  }
  errs.sort((a, b) => a - b);
  return { med: errs[runs >> 1], p95: errs[Math.floor(runs * 0.95)], max: errs[runs - 1], claimed: claimed / runs };
}

test('±2 px clicks, 1 m tape, 4 photos: walls within a few cm', () => {
  seed = 7;
  const r = trial(STICK, stick, 2, 40);
  console.log('tape 100 cm, 2 px:', r);
  assert.ok(r.med < 2.5, `median ${r.med}`);
  assert.ok(r.p95 < 6, `95% ${r.p95}`);
});

test('±4 px clicks (careless), 1 m tape: still within 10 cm', () => {
  seed = 11;
  const r = trial(STICK, stick, 4, 40);
  console.log('tape 100 cm, 4 px:', r);
  assert.ok(r.p95 < 10, `95% ${r.p95}`);
});

test('accuracy table for other references', { skip: !process.env.TABLE }, () => {
  seed = 3;
  const sheet: P[] = [{ x: 180, y: 140 }, { x: 207.94, y: 140 }, { x: 207.94, y: 161.59 }, { x: 180, y: 161.59 }];
  console.log('paper, 2 px:', trial(sheet, { kind: 'rect', long: 27.94, short: 21.59 }, 2, 40));
  console.log('30 cm ruler, 2 px:', trial([{ x: 185, y: 150 }, { x: 215, y: 150 }], { kind: 'stick', long: 30, short: 0 }, 2, 40));
  console.log('200 cm tape, 2 px:', trial([{ x: 100, y: 150 }, { x: 300, y: 150 }], { kind: 'stick', long: 200, short: 0 }, 2, 40));
  console.log('100 cm tape, no exif, 2 px:', trial(STICK, stick, 2, 40, { exif: false }));
});
