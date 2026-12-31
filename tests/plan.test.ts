import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan, orderCorners, completeRect, openingItem } from '../src/measure/plan.ts';
const near = (a: number, b: number, tol: number) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);

test('orders shuffled corners around the room, including an L-shaped one', () => {
  const L = [[0, 0], [400, 0], [400, 200], [200, 200], [200, 400], [0, 400]].map(([x, y]) => ({ x, y }));
  for (const room of [L, [L[0], L[1], { x: 400, y: 300 }, { x: 0, y: 300 }]]) {
    const got = orderCorners([room[2], room[0], ...room.slice(3), room[1]]);
    let len = 0;
    got.forEach((p, i) => { const q = got[(i + 1) % got.length]; len += Math.hypot(p.x - q.x, p.y - q.y); });
    let want = 0;
    room.forEach((p, i) => { const q = room[(i + 1) % room.length]; want += Math.hypot(p.x - q.x, p.y - q.y); });
    near(len, want, 1e-6);
  }
});

test('builds a squared-up plan with a door, a window and a sofa', () => {
  const t = (x: number, y: number) => { const c = Math.cos(0.5), s = Math.sin(0.5); return { x: x * c - y * s + 40, y: x * s + y * c - 70 }; };
  const plan = buildPlan({
    corners: [t(0, 0), t(402, 3), t(400, 300), t(0, 300)],
    openings: [{ kind: 'door', a: t(100, 0), b: t(180, 0) }, { kind: 'window', a: t(400, 100), b: t(400, 220) }],
    pieces: [{ name: 'Sofa', a: t(50, 290), b: t(250, 290), depth: -90 }],
  }, true, true);
  const xs = plan.pts.map(p => p.x), ys = plan.pts.map(p => p.y);
  near(Math.max(...xs) - Math.min(...xs), 421, 3);
  near(Math.max(...ys) - Math.min(...ys), 320, 3);
  assert.equal(new Set(xs.map(Math.round)).size, 2); // walls are exactly upright/level
  const [door, win, sofa] = plan.furniture;
  near(door.w, 80, 0.5); near(win.w, 120, 0.5);
  near(sofa.w, 200, 0.2); near(sofa.h, 90, 0.2);
  // every item's centre must land inside the room
  for (const f of plan.furniture) {
    const r = f.rot * Math.PI / 180, cx = f.x + (f.w / 2) * Math.cos(r) - (f.h / 2) * Math.sin(r), cy = f.y + (f.w / 2) * Math.sin(r) + (f.h / 2) * Math.cos(r);
    assert.ok(cx > Math.min(...xs) - 1 && cx < Math.max(...xs) + 1 && cy > Math.min(...ys) - 1 && cy < Math.max(...ys) + 1, `${f.path} outside room`);
  }
});

test('three corners of a rectangle give the fourth', () => {
  const r = completeRect([{ x: 400, y: 0 }, { x: 0, y: 0 }, { x: 398, y: 301 }]);
  assert.equal(r.length, 4);
  assert.deepEqual(r[3], { x: -2, y: 301 }); // opposite the square corner at 400,0
  assert.equal(completeRect([{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 800, y: 100 }]).length, 3); // no square corner: left alone
  assert.equal(completeRect([{ x: 0, y: 0 }, { x: 400, y: 0 }]).length, 2);
});

test('a piece marked right-to-left is not drawn upside down', () => {
  const { furniture: [f] } = buildPlan({ corners: [], openings: [], pieces: [{ name: 'Sofa', a: { x: 170, y: 0 }, b: { x: 0, y: 0 }, depth: 85 }] }, true, true);
  near(Math.abs(f.rot), 0, 0.01);
  near(f.w, 170, 0.1); near(f.h, 85, 0.1);
});

test('a door is hinged at the side tapped first, and a window keeps its heights', () => {
  const room = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }], mid = { x: 200, y: 150 };
  // The door picture's hinge is at its own left end; flip moves it to the other end.
  const hingeOf = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const d = openingItem('door', a, b, mid)!, r = d.rot * Math.PI / 180, along = d.flip ? d.w : 0;
    return { x: d.x + along * Math.cos(r) - d.w * 12.5 / 133 * Math.sin(r), y: d.y + along * Math.sin(r) + d.w * 12.5 / 133 * Math.cos(r) };
  };
  for (const [a, b] of [[{ x: 100, y: 0 }, { x: 180, y: 0 }], [{ x: 180, y: 0 }, { x: 100, y: 0 }], [{ x: 0, y: 100 }, { x: 0, y: 180 }], [{ x: 0, y: 180 }, { x: 0, y: 100 }]]) {
    const h = hingeOf(a, b);
    near(h.x, a.x, 1e-6); near(h.y, a.y, 1e-6);
  }
  const marks = (sill?: number, top?: number) => ({ corners: room, openings: [{ kind: 'window' as const, a: { x: 400, y: 100 }, b: { x: 400, y: 220 }, sill, top }], pieces: [] });
  assert.equal(buildPlan(marks(90, 210), true, true).furniture[0].note, '90 cm (35″) off the floor · 120 cm (47″) tall');
  assert.equal(buildPlan(marks(100, 103), true, true).furniture[0].note, undefined); // tapped side to side: width only
});
