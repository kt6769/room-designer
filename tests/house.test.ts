// A whole house: three rooms measured one at a time, each in its own tape's frame, put together at their doors.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan, type Marks } from '../src/measure/plan.ts';
import { beside, doorLine, joinRooms, moveRoom, roomGrips } from '../src/measure/rooms.ts';
import type { FloorState } from '../src/types.ts';

type XY = { x: number; y: number };
type Door = { a: XY; b: XY }; // a is the hinge side
type Room = { box: [number, number, number, number]; doors: Door[]; sofa?: [XY, XY, number] };

// The real house, in cm. Walls between rooms are 20 thick.
const bedroom: Room = { box: [0, 0, 400, 300], doors: [{ a: { x: 400, y: 100 }, b: { x: 400, y: 180 } }] };
const hall: Room = { box: [420, -100, 540, 400], doors: [{ a: { x: 420, y: 100 }, b: { x: 420, y: 180 } }, { a: { x: 540, y: 200 }, b: { x: 540, y: 290 } }] };
const kitchen: Room = { box: [560, 0, 860, 350], doors: [{ a: { x: 560, y: 200 }, b: { x: 560, y: 290 } }], sofa: [{ x: 700, y: 340 }, { x: 850, y: 340 }, 80] };

/** What measuring a room gives: the room as seen from its own tape, which lies anywhere at any angle. */
function measured(r: Room, deg: number, tx: number, ty: number): Marks {
  const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180);
  const t = (p: XY) => ({ x: p.x * c - p.y * s + tx, y: p.x * s + p.y * c + ty });
  const [x0, y0, x1, y1] = r.box;
  return {
    corners: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }].map(t),
    openings: r.doors.map(d => ({ kind: 'door' as const, a: t(d.a), b: t(d.b) })),
    pieces: r.sofa ? [{ name: 'Sofa', a: t(r.sofa[0]), b: t(r.sofa[1]), depth: r.sofa[2] }] : [],
  };
}

let id = 1;
/** The same thing "Finish" does: the room lands on the floor plan beside the others. Returns its room number. */
function finish(f: FloorState, m: Marks): number {
  const plan = buildPlan(m, true, true), at = beside(f, plan.pts, { x: 2500, y: 2500 }), room = id++;
  f.nodes.push(...plan.pts.map(p => ({ id: id++, x: Math.round(p.x + at.x), y: Math.round(p.y + at.y), room })));
  f.furniture.push(...plan.furniture.map(i => ({ ...i, id: id++, x: i.x + at.x, y: i.y + at.y, room })));
  return room;
}
/** A person drags a room by its grip until door `mine` of it is roughly on door `theirs` of another room, and lets go. */
function drag(f: FloorState, room: number, mine: number, other: number, theirs: number, miss: XY): FloorState {
  const doors = (r: number) => f.furniture.filter(i => i.room === r && i.path === 'door').map(doorLine);
  const a = doors(room)[mine], b = doors(other)[theirs];
  return joinRooms(moveRoom(f, room, b.x - a.x + miss.x, b.y - a.y + miss.y), room);
}
const box = (f: FloorState, room: number) => {
  const p = f.nodes.filter(n => n.room === room), xs = p.map(q => q.x), ys = p.map(q => q.y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
/** The room's outline (wall middles, 10 cm outside the floor) must sit where the real house has it, seen from the bedroom. */
function sameAs(f: FloorState, room: number, real: Room, from: number[], tol: number) {
  const got = box(f, room).map((v, i) => v - from[i % 2] - 10); // the bedroom's top-left wall corner is at -10, -10
  const want = [real.box[0] - 10, real.box[1] - 10, real.box[2] + 10, real.box[3] + 10];
  got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) <= tol, `room ${room} edge ${i}: got ${v.toFixed(1)}, real ${want[i]}`));
}

test('three rooms measured apart come together into the real house', () => {
  let f: FloorState = { nodes: [], walls: [], furniture: [] };
  const bed = finish(f, measured(bedroom, 0, -50, 30));
  const hl = finish(f, measured(hall, 0, 300, -700));    // its longest wall gets laid level, so it lands turned
  const kit = finish(f, measured(kitchen, 200, 90, 10)); // tape at an odd angle, nearly upside down

  // New rooms land beside the others, not on top of them.
  const b1 = box(f, bed), b2 = box(f, hl), b3 = box(f, kit);
  assert.ok(b2[0] > b1[2] + 50 && b3[0] > b2[2] + 50, 'each new room starts clear of the last');
  assert.equal(roomGrips(f).length, 3);

  f = drag(f, hl, 0, bed, 0, { x: 25, y: -30 });
  f = drag(f, kit, 0, hl, 0, { x: -20, y: 35 });

  const o = box(f, bed);
  sameAs(f, bed, bedroom, o, 0.01);
  sameAs(f, hl, hall, o, 1.5);
  sameAs(f, kit, kitchen, o, 1.5);
  assert.equal(f.furniture.filter(i => i.path === 'door').length, 2, 'one door per doorway');

  // The sofa went along with the kitchen: 150 × 80, against its bottom wall.
  const sofa = f.furniture.find(i => i.name === 'Sofa')!;
  assert.ok(Math.abs(sofa.w - 150) < 1 && Math.abs(sofa.h - 80) < 1);
  const k = box(f, kit);
  assert.ok(sofa.x > k[0] && sofa.x < k[2] && sofa.y > k[1] && sofa.y < k[3], 'sofa is inside the kitchen');
});

test('a room dropped away from any door just stays where it was put', () => {
  const f: FloorState = { nodes: [], walls: [], furniture: [] };
  finish(f, measured(bedroom, 0, 0, 0));
  const hl = finish(f, measured(hall, 0, 0, 0));
  const moved = moveRoom(f, hl, 0, 500);
  assert.deepEqual(joinRooms(moved, hl), moved);
});

test('the DXF file holds every wall and piece at its true size', async () => {
  const { toDxf } = await import('../src/measure/dxf.ts');
  const dxf = toDxf({ nodes: [{ id: 1, x: 0, y: 0 }, { id: 2, x: 300, y: 0 }], walls: [{ id: 1, a: 1, b: 2, exterior: true }],
    furniture: [{ id: 3, path: 'sofa', x: 50, y: 40, w: 200, h: 90, rot: 90, zi: 1, name: 'Sofa' }] });
  const v = dxf.trim().split('\n');
  assert.equal(v.filter(x => x === 'LINE').length, 2 + 4);
  assert.deepEqual(v.slice(-4), ['0', 'ENDSEC', '0', 'EOF']);
  assert.equal(v.length % 2, 0, 'code and value always come in pairs');
  assert.ok(dxf.includes('WALLS\n10\n0\n20\n-10\n11\n300\n21\n-10'), 'one wall face, 10 cm off the middle line, y flipped');
  assert.ok(dxf.includes('FURNITURE\n10\n50\n20\n-40\n11\n50\n21\n-240'), 'the sofa turned 90°, still 200 long');
  assert.ok(dxf.includes('\n1\nSofa\n'));
});
