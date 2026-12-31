import type { FurnitureItem } from '../types.ts';

/** The outline of a piece in its own frame (0,0 is its top-left corner), as x,y pairs. A round piece gives its box. */
export function outline(i: Pick<FurnitureItem, 'w' | 'h' | 'shape' | 'flip' | 'arm'>): number[] {
  const { w, h } = i;
  if (i.shape !== 'L') return [0, 0, w, 0, w, h, 0, h];
  const t = armOf(i);
  return i.flip ? [0, 0, w, 0, w, h, w - t, h, w - t, t, 0, t] : [0, 0, w, 0, w, t, t, t, t, h, 0, h];
}

/** How deep the arms of an L are: what was set, else a usual sofa seat (95 cm), never so deep that the L closes up. */
export function armOf(i: Pick<FurnitureItem, 'w' | 'h' | 'arm'>): number {
  // shortcut: one depth for both arms; store two if a chaise and a seat need different depths.
  const most = Math.min(i.w, i.h);
  return Math.max(Math.min(i.arm ?? 95, most * (i.arm ? 0.9 : 0.6)), Math.min(10, most / 2));
}
