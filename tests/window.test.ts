import test from 'node:test';
import assert from 'node:assert/strict';
import { lookAt, project, wallHit } from '../src/measure/camera.ts';
test('window corners in a photo give its heights', () => {
  const cam = lookAt([30, 30, 150], [400, 160, 70], 1200, 1600, 1200);
  const a = wallHit(cam, project(cam, [400, 100, 90])!, { x: 400, y: 0 }, { x: 400, y: 300 })!;
  const b = wallHit(cam, project(cam, [400, 220, 210])!, { x: 400, y: 0 }, { x: 400, y: 300 })!;
  assert.ok(Math.abs(a.h - 90) < 1e-6 && Math.abs(b.h - 210) < 1e-6 && Math.abs(b.pt.y - a.pt.y - 120) < 1e-6, `${a.h} ${b.h}`);
});
