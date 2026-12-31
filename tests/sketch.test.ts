// A person sketches the house with a fat finger, then types a few tape-measure numbers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { strokeRoom, nearestEdge, questions, sketchPlan, wallsSaved, type Sketch, type Answers } from '../src/measure/sketch.ts';
import { doorLine } from '../src/measure/rooms.ts';

type XY = { x: number; y: number };
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
/** A finger going round these corners: a point every few px, each a little off, corners cut. */
function finger(corners: XY[], wobble = 5, close = true): XY[] {
  const out: XY[] = [], n = corners.length;
  for (let i = 0; i < (close ? n : n - 1); i++) {
    const a = corners[i], b = corners[(i + 1) % n], steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 4);
    for (let k = 1; k < steps; k++) out.push({ x: a.x + (b.x - a.x) * k / steps + rnd() * wobble, y: a.y + (b.y - a.y) * k / steps + rnd() * wobble });
  }
  return out;
}
const box = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const square = (pts: XY[]) => pts.every((p, i) => { const q = pts[(i + 1) % pts.length]; return p.x === q.x || p.y === q.y; });
const near = (a: number, b: number, by: number, what = '') => assert.ok(Math.abs(a - b) <= by, `${what} ${a} should be about ${b}`);

test('a wobbly loop round a room becomes a clean rectangle', () => {
  const r = strokeRoom(finger(box(40, 60, 260, 200), 8), [])!;
  assert.equal(r.pts.length, 4);
  assert.ok(square(r.pts));
  near(Math.min(...r.pts.map(p => p.x)), 40, 6); near(Math.max(...r.pts.map(p => p.x)), 260, 6);
  near(Math.min(...r.pts.map(p => p.y)), 60, 6); near(Math.max(...r.pts.map(p => p.y)), 200, 6);
});

test('a drag from corner to corner is a rectangle too, and a stray tap is nothing', () => {
  const r = strokeRoom(finger([{ x: 30, y: 30 }, { x: 200, y: 150 }], 6, false), [])!;
  assert.equal(r.pts.length, 4);
  assert.ok(square(r.pts));
  assert.equal(strokeRoom([{ x: 50, y: 50 }, { x: 54, y: 52 }], []), null);
});

test('an L-shaped room keeps its shape, with straight walls and square corners', () => {
  const L = [{ x: 40, y: 40 }, { x: 240, y: 40 }, { x: 240, y: 120 }, { x: 140, y: 120 }, { x: 140, y: 220 }, { x: 40, y: 220 }];
  const r = strokeRoom(finger(L, 7), [])!;
  assert.equal(r.pts.length, 6);
  assert.ok(square(r.pts));
  for (const c of L) assert.ok(r.pts.some(p => Math.hypot(p.x - c.x, p.y - c.y) < 10), `corner near ${c.x},${c.y}`);
});

test('a room drawn sloppily beside another snaps flush against it', () => {
  const a = strokeRoom(finger(box(20, 20, 160, 140), 5), [])!;
  const b = strokeRoom(finger(box(168, 12, 300, 149), 5), [a])!; // a gap, and not lined up
  const right = Math.max(...a.pts.map(p => p.x)), top = Math.min(...a.pts.map(p => p.y)), bottom = Math.max(...a.pts.map(p => p.y));
  assert.equal(Math.min(...b.pts.map(p => p.x)), right);
  assert.equal(Math.min(...b.pts.map(p => p.y)), top);
  assert.equal(Math.max(...b.pts.map(p => p.y)), bottom);
  // Two rooms side by side: 3 numbers, not 8.
  assert.equal(questions({ rooms: [a, b], openings: [] }).length, 3);
});

// The real house, cm, measured inside: a hall 700 × 120 over two bedrooms 340 × 300, walls 20 thick.
function house(): Sketch {
  const rooms = [strokeRoom(finger(box(20, 20, 300, 70), 5), [])!];
  rooms.push(strokeRoom(finger(box(25, 76, 146, 205), 5), rooms)!);   // bedroom 1, drawn too small and off
  rooms.push(strokeRoom(finger(box(155, 64, 306, 198), 5), rooms)!);  // bedroom 2, sloppier still
  return { rooms, openings: [] };
}

/** The person reads a lit-up wall off the real house: long walls across are the hall, short ones a bedroom. */
const real = (q: { a: XY; b: XY }) => (q.a.y === q.b.y ? (Math.abs(q.b.x - q.a.x) > 200 ? 700 : 340) : (Math.abs(q.b.y - q.a.y) < 80 ? 120 : 300));

test('a hall and two bedrooms need four wall lengths; the other eight are worked out', () => {
  const sk = house(), qs = questions(sk);
  assert.equal(qs.length, 4);
  assert.equal(wallsSaved(sk), 8);
  // The person reads each lit-up wall off the real house.
  const ans: Answers = {};
  for (const q of qs) ans[q.key] = real(q);
  const plan = sketchPlan(sk, ans);
  const xs = [...new Set(plan.pts.map(p => Math.round(p.x)))].sort((a, b) => a - b), ys = [...new Set(plan.pts.map(p => Math.round(p.y)))].sort((a, b) => a - b);
  assert.deepEqual(xs.map(x => x - xs[0]), [0, 360, 720]); // wall middle lines: bedroom 2 comes out 340 inside without being measured
  assert.deepEqual(ys.map(y => y - ys[0]), [0, 140, 460]);
  assert.equal(plan.pts.length, 8);
  assert.equal(plan.edges.length, 10); // shared walls once, the hall's long wall split where the bedrooms meet
});

test('a door tapped near a wall lands where the tape says, and turning it flips hinge and swing', () => {
  const sk = house(), hit = nearestEdge(sk, { x: 62, y: 84 }, 40)!; // a fat finger 14 px off the hall / bedroom 1 wall
  assert.ok(hit);
  sk.openings.push({ id: 1, kind: 'door', ...hit, turn: 0 }, { id: 2, kind: 'window', ...nearestEdge(sk, { x: 240, y: 210 }, 40)!, turn: 0 });
  const qs = questions(sk);
  assert.equal(qs.length, 4 + 2 + 4);
  const ans: Answers = { o1w: 80, o1d: 50, o2w: 120, o2d: 100, o2s: 90, o2h: 110 };
  for (const q of qs) if (!q.key.startsWith('o')) ans[q.key] = real(q);
  const plan = sketchPlan(sk, ans), left = Math.min(...plan.pts.map(p => p.x)), top = Math.min(...plan.pts.map(p => p.y));
  const door = plan.furniture.find(f => f.path === 'door')!, d = doorLine(door);
  assert.equal(door.w, 80);
  near(d.x - left, 10 + 50 + 40, 0.5, 'door middle'); // 50 from the inside corner, which is 10 in from the wall's middle line
  near(d.y - top, 140, 0.5, 'door on the wall between hall and bedroom');
  const win = plan.furniture.find(f => f.path === 'window')!;
  assert.equal(win.w, 120);
  assert.match(win.note!, /90 cm.*110 cm/);
  // Each tap on the door turns it: four different ways, same place on the wall.
  const seen = new Set<string>();
  for (let turn = 0; turn < 4; turn++) {
    sk.openings[0].turn = turn;
    const f = sketchPlan(sk, ans).furniture.find(i => i.path === 'door')!, l = doorLine(f);
    near(l.x - left, 100, 0.5); near(l.y - top, 140, 0.5);
    seen.add(`${Math.round(l.nx)},${Math.round(l.ny)},${!!f.flip}`);
  }
  assert.equal(seen.size, 4);
});

test('a wall that could not be measured is taken from the drawing instead of breaking the plan', () => {
  const sk = house(), qs = questions(sk), ans: Answers = {};
  qs.forEach((q, i) => { ans[q.key] = i === 0 ? 700 : -1; });
  const plan = sketchPlan(sk, ans);
  assert.ok(plan.pts.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)));
  near(Math.max(...plan.pts.map(p => p.x)) - Math.min(...plan.pts.map(p => p.x)), 720, 0.5);
});

test('questions go one room at a time and say which wall', () => {
  const box = (x0: number, y0: number, x1: number, y1: number) => ({ pts: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }] });
  const sk = { rooms: [box(0, 0, 100, 80), box(100, 0, 220, 80)], openings: [
    { id: 1, kind: 'window' as const, room: 1, edge: 1, t: 0.5, turn: 0 }, { id: 2, kind: 'door' as const, room: 0, edge: 3, t: 0.3, turn: 0 }] };
  const qs = questions(sk);
  assert.deepEqual(qs.map(q => q.room), [...qs.map(q => q.room)].sort(), 'room 1 is finished before room 2 starts');
  assert.deepEqual(qs.map(q => q.text), [
    'How long is the top wall?', 'How long is the right wall?', 'How wide is the door on the left wall?', 'How far is that door from the corner?',
    'How long is the top wall?', 'How wide is the window on the right wall?', 'How far is that window from the corner?',
    'How high is the bottom of that window?', 'How tall is that window?']);
  assert.ok(qs.every(q => q.how.startsWith('Measure')));
});

test('an L-shaped room: four plainly named walls to measure, the inside-corner walls are worked out', () => {
  // Real room, cm inside: top 500, right 150, then in 250, down 250, bottom 250, left 400.
  const sk: Sketch = { rooms: [strokeRoom(finger([{ x: 40, y: 40 }, { x: 240, y: 40 }, { x: 240, y: 120 }, { x: 140, y: 120 }, { x: 140, y: 220 }, { x: 40, y: 220 }], 6), [])!], openings: [] };
  const qs = questions(sk), size: Record<string, number> = { top: 500, right: 150, bottom: 250, left: 400 }, ans: Answers = {};
  assert.equal(qs.length, 4);
  assert.equal(wallsSaved(sk), 2);
  for (const q of qs) ans[q.key] = size[/the (\w+) wall/.exec(q.text)![1]];
  const plan = sketchPlan(sk, ans);
  const xs = [...new Set(plan.pts.map(p => Math.round(p.x)))].sort((a, b) => a - b), ys = [...new Set(plan.pts.map(p => Math.round(p.y)))].sort((a, b) => a - b);
  assert.deepEqual(xs.map(x => x - xs[0]), [0, 270, 520]); // the inside wall across comes out 250, as in the real room
  assert.deepEqual(ys.map(y => y - ys[0]), [0, 170, 420]); // the inside wall down comes out 250
  assert.equal(plan.edges.length, 6);
  // A door on the inside wall going down, 30 from the inside corner: no single word fits that wall.
  const pts = sk.rooms[0].pts, px = pts.map(p => p.x), edge = pts.findIndex((p, k) => p.x === pts[(k + 1) % 6].x && p.x > Math.min(...px) && p.x < Math.max(...px));
  sk.openings.push({ id: 1, kind: 'door', room: 0, edge, t: pts[edge].y < pts[(edge + 1) % 6].y ? 0.2 : 0.8, turn: 0 });
  assert.ok(questions(sk).some(q => q.text === 'How wide is the orange door?'));
  const d = doorLine(sketchPlan(sk, { ...ans, o1w: 80, o1d: 30 }).furniture[0]);
  near(d.y - ys[0], 160 + 30 + 40, 0.5, 'door middle'); // the inside corner is at 160: the wall's middle line (170) less half its thickness
});
