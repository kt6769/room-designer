// The floor plan as a DXF drawing (plain R12 lines and text, in cm), the file most plan and CAD apps can open.
import type { FloorState } from '../types.ts';
import { outline } from './shape.ts';

const WALL = 20, RAD = Math.PI / 180;

export function toDxf(f: FloorState): string {
  const out: (string | number)[] = [0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, 5, 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES'];
  const n = (v: number) => Math.round(v * 100) / 100 || 0;
  const line = (layer: string, x1: number, y1: number, x2: number, y2: number) => out.push(0, 'LINE', 8, layer, 10, n(x1), 20, n(-y1), 11, n(x2), 21, n(-y2)); // DXF y points up
  for (const w of f.walls) {
    const a = f.nodes.find(p => p.id === w.a), b = f.nodes.find(p => p.id === w.b);
    if (!a || !b) continue;
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1, ox = -(b.y - a.y) / l * WALL / 2, oy = (b.x - a.x) / l * WALL / 2;
    line('WALLS', a.x + ox, a.y + oy, b.x + ox, b.y + oy); // both faces of the wall
    line('WALLS', a.x - ox, a.y - oy, b.x - ox, b.y - oy);
  }
  for (const i of f.furniture) {
    const c = Math.cos(i.rot * RAD), s = Math.sin(i.rot * RAD), at = (u: number, v: number) => [i.x + u * c - v * s, i.y + u * s + v * c];
    const o = outline(i), p = o.flatMap((u, k) => (k % 2 ? [] : [at(u, o[k + 1])])), layer = i.path === 'door' ? 'DOORS' : i.path === 'window' ? 'WINDOWS' : 'FURNITURE';
    p.forEach((q, k) => { const r = p[(k + 1) % p.length]; line(layer, q[0], q[1], r[0], r[1]); });
    const label = [i.name, i.note].filter(Boolean).join(' - ').replace(/[\r\n]+/g, ' '), m = at(i.w / 2, i.h / 2);
    if (label) out.push(0, 'TEXT', 8, layer, 10, n(m[0]), 20, n(-m[1]), 40, 8, 1, label);
  }
  out.push(0, 'ENDSEC', 0, 'EOF');
  return out.join('\n') + '\n';
}
