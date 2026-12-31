// Several measured rooms on one floor: where a new one lands, moving one, and joining two at a shared door.
import type { FloorState, FurnitureItem } from '../types.ts';

const RAD = Math.PI / 180;
type XY = { x: number; y: number };

/** The middle of a door on its wall line, and the direction into its own room. */
export function doorLine(d: Pick<FurnitureItem, 'x' | 'y' | 'w' | 'rot'>) {
  const c = Math.cos(d.rot * RAD), s = Math.sin(d.rot * RAD), off = d.w * 12.5 / 133; // same offset as openingItem in plan.ts
  return { x: d.x - s * off + c * d.w / 2, y: d.y + c * off + s * d.w / 2, nx: -s, ny: c };
}

/** Where the middle of a new room goes: on `at` when the floor is empty, otherwise beside what is there. */
export function beside(f: FloorState, pts: XY[], at: XY, world = 5000): XY {
  const old = [...f.nodes, ...f.furniture];
  if (!old.length || !pts.length) return at;
  const xs = old.map(p => p.x), ys = old.map(p => p.y);
  const hx = Math.max(...pts.map(p => Math.abs(p.x))), hy = Math.max(...pts.map(p => Math.abs(p.y)));
  const right = Math.max(...xs) + 100 + hx;
  if (right + hx < world - 100) return { x: right, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: Math.max(...ys) + 100 + hy }; // no space left on the right: go below
}

/** Turns one room by `turn` degrees about px, py, then slides it by dx, dy. Its furniture goes with it. */
export function moveRoom(f: FloorState, room: number, dx: number, dy: number, turn = 0, px = 0, py = 0): FloorState {
  const c = Math.cos(turn * RAD), s = Math.sin(turn * RAD);
  const mv = <T extends XY & { room?: number }>(p: T): T => (p.room !== room ? p
    : { ...p, x: px + (p.x - px) * c - (p.y - py) * s + dx, y: py + (p.x - px) * s + (p.y - py) * c + dy });
  return { ...f, nodes: f.nodes.map(mv),
    furniture: f.furniture.map(i => (i.room === room ? { ...mv(i), rot: ((i.rot + turn + 180) % 360 + 360) % 360 - 180 } : i)) };
}

/** After a room is dropped: if one of its doors is near a door of another room, it is the same doorway.
 *  The room is turned and slid so the two doors sit back to back, and the extra door is taken away. */
export function joinRooms(f: FloorState, room: number, reach = 60): FloorState {
  const doors = f.furniture.filter(i => i.path === 'door' && i.room != null);
  let best: { mine: FurnitureItem; other: FurnitureItem; d: number } | null = null;
  for (const mine of doors) if (mine.room === room) for (const other of doors) if (other.room !== room) {
    const a = doorLine(mine), b = doorLine(other), d = Math.hypot(a.x - b.x, a.y - b.y);
    if (d < reach && (!best || d < best.d)) best = { mine, other, d };
  }
  if (!best) return f;
  const a = doorLine(best.mine), b = doorLine(best.other), gone = best.mine.id;
  const turn = (Math.atan2(-b.ny, -b.nx) - Math.atan2(a.ny, a.nx)) / RAD;
  // shortcut: the two rooms' wall lines are put on top of each other, which means a 20 cm wall between
  // rooms; let the wall thickness be set if a whole house comes out too long.
  const moved = moveRoom(f, room, b.x - a.x, b.y - a.y, turn, a.x, a.y);
  const r1 = (v: number) => Math.round(v * 10) / 10;
  return { ...moved, nodes: moved.nodes.map(n => (n.room === room ? { ...n, x: r1(n.x), y: r1(n.y) } : n)), furniture: moved.furniture.filter(i => i.id !== gone) };
}

/** A grab point above each measured room, for dragging it. */
export function roomGrips(f: FloorState): { room: number; x: number; y: number }[] {
  const by = new Map<number, XY[]>();
  for (const n of f.nodes) if (n.room != null) by.set(n.room, [...(by.get(n.room) ?? []), n]);
  return [...by].map(([room, ps]) => ({ room, x: (Math.min(...ps.map(p => p.x)) + Math.max(...ps.map(p => p.x))) / 2, y: Math.min(...ps.map(p => p.y)) }));
}
