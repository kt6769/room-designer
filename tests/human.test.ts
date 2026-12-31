// A person using the photo screen, start to finish: they take photos, tap the tape, the corners, the door,
// the window and the sofa, and get a floor plan. Fingers are not exact and people do things in their own order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lookAt, project, type Camera, type P, type V3 } from '../src/measure/camera.ts';
import { solveRoom, type PhotoObs, type RoomFit } from '../src/measure/solve.ts';
import { resolve, type Opening, type Piece } from '../src/measure/marks.ts';
import { buildPlan, type PlanItem } from '../src/measure/plan.ts';

let seed = 1;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const d = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);
const near = (got: number, want: number, tol: number, what: string) => assert.ok(Math.abs(got - want) <= tol, `${what}: got ${got.toFixed(1)}, should be ${want} (±${tol})`);

// The real room: 400 × 300 cm, 250 cm ceiling. Door on the left wall, window on the right wall, sofa against the far wall.
const ROOM: P[] = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }], CEIL = 250;
const TAPE: [P, P] = [{ x: 150, y: 150 }, { x: 250, y: 150 }];
const DOOR = { hinge: { x: 0, y: 100 }, latch: { x: 0, y: 180 } };
const WIN = { lo: [400, 100, 90] as V3, hi: [400, 220, 210] as V3 };
const SOFA = { a: { x: 210, y: 215 }, b: { x: 380, y: 215 }, back: { x: 380, y: 300 } }; // 170 × 85
// Where a person stands: in each corner of the room, phone at eye height, looking across.
const SPOTS: [V3, V3][] = [[[30, 30, 150], [400, 160, 70]], [[370, 30, 150], [0, 160, 70]], [[370, 270, 150], [0, 140, 70]], [[30, 270, 150], [400, 140, 70]]];

/** Someone with a phone. `shake` is how far off (photo pixels) a tap usually lands. */
class Person {
  photos: PhotoObs[] = []; cams: Camera[] = []; openings: Opening[] = []; pieces: Piece[] = [];
  shake: number; pw = 3024; ph = 4032;
  constructor(shake = 3) { this.shake = shake; }
  spot(cam: Camera, X: V3): P | null { const p = project(cam, X); return p && p.x > 0 && p.x < this.pw && p.y > 0 && p.y < this.ph ? p : null; }
  tap(i: number, X: V3): P { const p = this.spot(this.cams[i], X)!; return { x: p.x + this.shake * gauss(), y: p.y + this.shake * gauss() }; }
  /** The first photo that shows all of these spots. */
  shows(...pts: V3[]): number {
    const i = this.cams.findIndex(c => pts.every(X => this.spot(c, X)));
    assert.ok(i >= 0, `no photo shows ${JSON.stringify(pts)}`);
    return i;
  }
  /** Takes a photo and taps the two ends of the tape in it. Tilts the phone down a little if the tape is cut off. */
  shoot([from, at]: [V3, V3], tape: [P, P] = TAPE, how: { backwards?: boolean; lens?: number | false } = {}): number {
    const i = this.cams.length;
    for (let down = 0; ; down += 10) {
      const cam = lookAt(from, [at[0], at[1], at[2] - down], 26 * Math.hypot(this.pw, this.ph) / 43.27, this.pw, this.ph);
      if (tape.every(p => this.spot(cam, [p.x, p.y, 0])) || down > 60) { this.cams.push(cam); break; }
    }
    const ends = (how.backwards ? [tape[1], tape[0]] : tape).map(p => this.tap(i, [p.x, p.y, 0]));
    this.photos.push({ id: i, w: this.pw, h: this.ph, f35: how.lens === false ? undefined : (how.lens ?? 26), ref: ends, posts: [] });
    return i;
  }
  /** Taps a room corner: at the ceiling then the floor, or the other way round, in the photos given (or every photo that shows both ends). */
  corner(c: P, how: { floorFirst?: boolean; only?: number[] } = {}) {
    this.cams.forEach((cam, i) => {
      if (how.only ? !how.only.includes(i) : !(this.spot(cam, [c.x, c.y, CEIL]) && this.spot(cam, [c.x, c.y, 0]))) return;
      const top = this.tap(i, [c.x, c.y, CEIL]), floor = this.tap(i, [c.x, c.y, 0]);
      this.photos[i].posts.push(how.floorFirst ? { a: floor, b: top } : { a: top, b: floor });
    });
  }
  /** A corner is hidden, so they tap an upright door-frame edge instead (More → "use a door frame"). */
  frame(photo: number, top: V3, bottom: V3) { this.photos[photo].posts.push({ a: this.tap(photo, top), b: this.tap(photo, bottom), free: true }); }
  /** Taps the floor at the hinge side of a door, then the other side. */
  door(hinge: P, latch: P, photo = this.shows([hinge.x, hinge.y, 0], [latch.x, latch.y, 0])) {
    this.openings.push({ kind: 'door', photo, a: this.tap(photo, [hinge.x, hinge.y, 0]), b: this.tap(photo, [latch.x, latch.y, 0]) });
  }
  /** Taps two spots on a window, in the order given. */
  window(first: V3, second: V3) {
    const photo = this.shows(first, second);
    this.openings.push({ kind: 'window', photo, a: this.tap(photo, first), b: this.tap(photo, second) });
  }
  /** Taps three spots where a piece of furniture meets the floor. */
  furniture(name: string, a: P, b: P, back: P) {
    const at = (p: P): V3 => [p.x, p.y, 0], photo = this.shows(at(a), at(b), at(back));
    this.pieces.push({ name, photo, pts: [a, b, back].map(p => this.tap(photo, at(p))) });
  }
  /** What the screen shows for this person's taps. */
  result(tape = 100, closed = true, square = true) {
    const fit = solveRoom(this.photos, { kind: 'stick', long: tape, short: 0 });
    const marks = resolve(this, fit, closed, square);
    return { fit, marks, plan: buildPlan(marks, closed, square) };
  }
}

/** True when the screen would put a warning on this photo ("a dot looks off"). */
const warned = (fit: RoomFit, p: PhotoObs) => { const f = fit.photos.get(p.id); return !f || f.outliers.length > 0 || f.rms > 3 * Math.hypot(p.w, p.h) / 2500; };
/** Wall lengths going round the room, shortest first. */
const walls = (c: P[]) => c.map((p, i) => d(p, c[(i + 1) % c.length])).sort((a, b) => a - b);
/** How far a spot is from each corner of its room, nearest first: says where in the room it is, whichever way the plan is turned. */
const place = (p: P, corners: P[]) => corners.map(c => d(p, c)).sort((a, b) => a - b);
function samePlace(got: P, gotRoom: P[], want: P, tol: number, what: string) {
  const g = place(got, gotRoom), w = place(want, ROOM);
  w.forEach((e, i) => near(g[i], e, tol, `${what}, distance to corner ${i + 1}`));
}
/** The hinge of a door on the finished plan (the door picture is hinged at its left end unless flipped). */
function hingeOf(door: PlanItem): P {
  const r = door.rot * Math.PI / 180, along = door.flip ? door.w : 0, off = door.w * 12.5 / 133;
  return { x: door.x + along * Math.cos(r) - off * Math.sin(r), y: door.y + along * Math.sin(r) + off * Math.cos(r) };
}
const heights = (note?: string) => (note?.match(/(\d+) cm/g) ?? []).map(s => parseInt(s));
const sizeOf = (pts: P[]) => { const xs = pts.map(p => p.x), ys = pts.map(p => p.y); return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)]; };

/** Checks the whole plan against the real room. `tol` is the allowed error in cm for sizes. */
function checkEverything(r: ReturnType<Person['result']>, tol: number) {
  const { marks, plan, fit } = r;
  assert.equal(marks.corners.length, 4, 'four corners');
  walls(marks.corners).forEach((w, i) => near(w, [300, 300, 400, 400][i], tol, `wall ${i + 1}`));
  near(fit.H, CEIL, tol, 'ceiling');
  const [pw, pd] = sizeOf(plan.pts);
  near(pw, 420, tol, 'plan width (walls are 20 cm thick)'); near(pd, 320, tol, 'plan depth');

  const [door, win] = marks.openings, [sofa] = marks.pieces;
  assert.equal(marks.openings.length, 2, 'one door and one window');
  near(d(door.a, door.b), 80, tol, 'door width');
  samePlace(door.a, marks.corners, DOOR.hinge, tol * 1.5, 'door hinge');
  samePlace(door.b, marks.corners, DOOR.latch, tol * 1.5, 'door latch side');
  near(d(win.a, win.b), 120, tol, 'window width');
  near(win.sill!, 90, tol, 'window height off the floor'); near(win.top!, 210, tol, 'window top');
  near(d(sofa.a, sofa.b), 170, tol, 'sofa width'); near(Math.abs(sofa.depth), 85, tol, 'sofa depth');

  // On the finished plan the walls sit 10 cm outside the floor, so every corner is 10 cm further out.
  const [pDoor, pWin, pSofa] = plan.furniture, hinge = hingeOf(pDoor);
  const g = place(hinge, plan.pts), want = place({ x: -10, y: 100 }, ROOM.map(c => ({ x: c.x ? c.x + 10 : -10, y: c.y ? c.y + 10 : -10 })));
  want.forEach((e, i) => near(g[i], e, tol * 1.5, `hinge on the plan, distance to corner ${i + 1}`));
  near(pDoor.w, 80, tol, 'door on the plan'); near(pDoor.h, 80, tol, 'door swing space');
  const [off, tall] = heights(pWin.note);
  near(off, 90, tol, 'height written beside the window'); near(tall, 120, tol * 1.5, 'window tallness written beside it');
  near(pSofa.w, 170, tol, 'sofa on the plan'); near(pSofa.h, 85, tol, 'sofa depth on the plan');
  for (const f of plan.furniture) for (const v of [f.x, f.y, f.w, f.h, f.rot]) assert.ok(Number.isFinite(v), `${f.path} has a broken number`);
}

test('follows the steps: two photos from opposite corners, two room corners in each, a door, a window, a sofa', () => {
  seed = 21;
  const p = new Person(3);
  p.shoot(SPOTS[0]); p.shoot(SPOTS[2]);
  ROOM.forEach(c => p.corner(c));
  assert.deepEqual(p.photos.map(ph => ph.posts.length), [2, 2], 'each photo shows two corners');
  p.door(DOOR.hinge, DOOR.latch); p.window(WIN.lo, WIN.hi); p.furniture('Sofa', SOFA.a, SOFA.b, SOFA.back);
  const r = p.result();
  checkEverything(r, 6);
  for (const ph of p.photos) assert.ok(!warned(r.fit, ph), `photo ${ph.id + 1} got a warning for good taps`);
});

test('one corner is hidden behind a wardrobe: uses the door frame instead, and the fourth corner is worked out', () => {
  seed = 23;
  const p = new Person(3);
  const one = p.shoot(SPOTS[0]), two = p.shoot(SPOTS[2]);
  p.corner(ROOM[1], { only: [one] }); p.corner(ROOM[2], { only: [one] });
  p.corner(ROOM[3], { only: [two] }); p.frame(two, [0, 100, 205], [0, 100, 0]);
  p.door(DOOR.hinge, DOOR.latch); p.window(WIN.lo, WIN.hi); p.furniture('Sofa', SOFA.a, SOFA.b, SOFA.back);
  const r = p.result();
  assert.equal(r.fit.corners.length, 3, 'three corners tapped');
  checkEverything(r, 8);
});

test('does it all the other way round: floor before ceiling, window from the top, sofa right to left, four photos', () => {
  seed = 22;
  const p = new Person(3);
  SPOTS.forEach(s => p.shoot(s));
  [ROOM[2], ROOM[0], ROOM[3], ROOM[1]].forEach(c => p.corner(c, { floorFirst: true }));
  p.furniture('Sofa', SOFA.b, SOFA.a, { x: 210, y: 300 });
  p.window(WIN.hi, WIN.lo); p.door(DOOR.hinge, DOOR.latch);
  const r = p.result();
  assert.equal(r.fit.corners.length, 4, 'a corner seen in several photos is still one corner');
  r.marks.openings.reverse(); // checkEverything expects the door first
  r.plan.furniture.splice(0, 2, r.plan.furniture[1], r.plan.furniture[0]);
  checkEverything(r, 5);
});

test('shaky finger: taps land about a fingertip off', () => {
  for (seed = 30; seed < 36; seed++) {
    const p = new Person(8);
    SPOTS.forEach(s => p.shoot(s));
    ROOM.forEach(c => p.corner(c));
    p.door(DOOR.hinge, DOOR.latch); p.window(WIN.lo, WIN.hi); p.furniture('Sofa', SOFA.a, SOFA.b, SOFA.back);
    checkEverything(p.result(), 15);
  }
});

test('a window gives the same heights whichever two opposite corners are tapped, and width only when tapped side to side', () => {
  seed = 40;
  const [x, y0, lo] = WIN.lo, [, y1, hi] = WIN.hi;
  for (const [a, b] of [[WIN.lo, WIN.hi], [WIN.hi, WIN.lo], [[x, y0, hi], [x, y1, lo]], [[x, y1, lo], [x, y0, hi]]] as [V3, V3][]) {
    const p = new Person(2);
    SPOTS.forEach(s => p.shoot(s)); ROOM.forEach(c => p.corner(c));
    p.window(a, b);
    const { marks, plan } = p.result(), w = marks.openings[0];
    near(d(w.a, w.b), 120, 3, 'width'); near(w.sill!, 90, 3, 'off the floor'); near(w.top!, 210, 3, 'top');
    assert.match(plan.furniture[0].note ?? '', /off the floor/);
  }
  const p = new Person(2);
  SPOTS.forEach(s => p.shoot(s)); ROOM.forEach(c => p.corner(c));
  p.window([x, y0, 150], [x, y1, 150]);
  const { marks, plan } = p.result();
  near(d(marks.openings[0].a, marks.openings[0].b), 120, 3, 'width');
  assert.equal(plan.furniture[0].note, undefined);
});

test('taps a window on a wall whose corners are not marked yet: nothing is added, not a window on the wrong wall', () => {
  seed = 41;
  const p = new Person(2);
  const one = p.shoot(SPOTS[0]);
  p.corner(ROOM[1], { only: [one] }); p.corner(ROOM[2], { only: [one] }); // only the right wall is known
  p.window([320, 300, 100], [380, 300, 180]); // a window on the far wall
  const { marks, plan } = p.result();
  assert.equal(marks.openings.length, 0);
  assert.equal(plan.furniture.length, 0);
});

test('stops after one photo: one wall and the door in it, no broken numbers', () => {
  seed = 42;
  const p = new Person(3);
  const one = p.shoot(SPOTS[2]);
  p.corner(ROOM[3], { only: [one] }); p.corner(ROOM[0], { only: [one] });
  p.door(DOOR.hinge, DOOR.latch);
  const { marks, plan } = p.result();
  assert.equal(marks.corners.length, 2);
  near(d(marks.corners[0], marks.corners[1]), 300, 5, 'the one wall');
  near(plan.furniture[0].w, 80, 4, 'door');
  for (const v of [...plan.pts, ...plan.furniture].flatMap(q => [q.x, q.y])) assert.ok(Number.isFinite(v));
});

test('nothing tapped yet, or only the tape: an empty plan, no crash', () => {
  const p = new Person(0);
  assert.equal(p.result().plan.pts.length, 0);
  p.shoot(SPOTS[0]);
  assert.equal(p.result().plan.pts.length, 0);
  p.corner(ROOM[1]); // one corner is not enough for a photo with a tape
  assert.equal(p.result().plan.pts.length, 0);
});

test('tape dropped off-centre at an angle, only 60 cm pulled out', () => {
  seed = 43;
  const tape: [P, P] = [{ x: 185, y: 140 }, { x: 185 + 60 * Math.cos(0.5), y: 140 + 60 * Math.sin(0.5) }];
  const p = new Person(3);
  SPOTS.forEach(s => p.shoot(s, tape)); ROOM.forEach(c => p.corner(c));
  p.door(DOOR.hinge, DOOR.latch); p.window(WIN.lo, WIN.hi); p.furniture('Sofa', SOFA.a, SOFA.b, SOFA.back);
  checkEverything(p.result(60), 10);
});

test('phone does not say which lens it used', () => {
  seed = 44;
  const p = new Person(3);
  SPOTS.forEach(s => p.shoot(s, TAPE, { lens: false })); ROOM.forEach(c => p.corner(c));
  p.door(DOOR.hinge, DOOR.latch); p.window(WIN.lo, WIN.hi); p.furniture('Sofa', SOFA.a, SOFA.b, SOFA.back);
  checkEverything(p.result(), 8);
});

test('taps the tape ends the wrong way round in one photo', () => {
  seed = 45;
  const tape: [P, P] = [{ x: 160, y: 130 }, { x: 260, y: 130 }];
  const p = new Person(3);
  SPOTS.forEach((s, i) => p.shoot(s, tape, { backwards: i === 1 })); ROOM.forEach(c => p.corner(c));
  p.door(DOOR.hinge, DOOR.latch); p.window(WIN.lo, WIN.hi); p.furniture('Sofa', SOFA.a, SOFA.b, SOFA.back);
  const r = p.result();
  checkEverything(r, 6);
  for (const ph of p.photos) if (ph.posts.length >= 2) assert.ok(!warned(r.fit, ph), `photo ${ph.id + 1} got a warning`);
});

test('taps the tape ends the wrong way round in the second of two photos', () => {
  seed = 48;
  const tape: [P, P] = [{ x: 170, y: 165 }, { x: 230, y: 165 }]; // 60 cm pulled out
  const p = new Person(3);
  p.shoot(SPOTS[0], tape); p.shoot(SPOTS[2], tape, { backwards: true }); ROOM.forEach(c => p.corner(c));
  assert.deepEqual(p.photos.map(ph => ph.posts.length), [2, 2]);
  p.door(DOOR.hinge, DOOR.latch); p.window(WIN.lo, WIN.hi); p.furniture('Sofa', SOFA.a, SOFA.b, SOFA.back);
  checkEverything(p.result(60), 8);
});

test('one tap lands on the wrong thing', () => {
  seed = 46;
  const p = new Person(3);
  SPOTS.forEach(s => p.shoot(s)); ROOM.forEach(c => p.corner(c));
  const bad = p.photos[1].posts[0];
  bad.a = { x: bad.a.x + 160, y: bad.a.y + 120 };
  const r = p.result();
  assert.ok(warned(r.fit, p.photos[1]), 'the photo with the wrong tap gets a warning');
});

test('marks the same door in two photos', () => {
  seed = 47;
  const p = new Person(3);
  SPOTS.forEach(s => p.shoot(s)); ROOM.forEach(c => p.corner(c));
  p.door(DOOR.hinge, DOOR.latch, 2); p.door(DOOR.hinge, DOOR.latch, 1);
  const { plan } = p.result();
  assert.equal(plan.furniture.length, 1);
});

test('a sliding finger moves the dot at one steady, fine speed', async () => {
  const { loupeZoom } = await import('../src/measure/marks.ts');
  const s = 375 / 3024; // a whole phone photo fitted to a phone screen
  // 100 px of finger moves the dot 100 px in the zoom circle, which is 1/6 as far on the photo as shown.
  assert.ok(Math.abs(100 / loupeZoom(0.2) * 0.2 - 100 / 6) < 0.01);
  assert.ok(1 / loupeZoom(s) < 1.5, 'fine enough to hit a spot within a photo px or two');
  assert.equal(loupeZoom(0.01), 0.75, 'a huge photo still gets a usable zoom');
});
