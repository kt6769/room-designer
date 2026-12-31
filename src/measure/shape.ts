import type { FurnitureItem } from '../types.ts';

/** The outline of a piece in its own frame (0,0 is its top-left corner), as x,y pairs. A round piece gives its box. */
export function outline(i: Pick<FurnitureItem, 'w' | 'h' | 'shape' | 'flip'>): number[] {
  const { w, h } = i;
  if (i.shape !== 'L') return [0, 0, w, 0, w, h, 0, h];
  // shortcut: both arms of an L are drawn as deep as a usual sofa seat (95 cm); store real arm depths if that is too rough.
  const t = Math.min(95, 0.6 * Math.min(w, h));
  return i.flip ? [0, 0, w, 0, w, h, w - t, h, w - t, t, 0, t] : [0, 0, w, 0, w, t, t, t, t, h, 0, h];
}
