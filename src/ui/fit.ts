// Where a new room lands on the editor screen, and zooming out until everything shows.
import { useStore } from '../store';

/** Middle of the part of the editor that is not under its side panels (a phone has none). */
export function screenMid() {
  const wide = window.innerWidth > 760;
  return { sx: wide ? 80 + (window.innerWidth - 340) / 2 : window.innerWidth / 2, sy: (window.innerHeight - (wide ? 0 : 70)) / 2 };
}

/** Zoom out if the rooms would not all fit on screen. */
export function showAll() {
  const { floors, fi, stageScale, setStageTransform } = useStore.getState(), { sx, sy } = screenMid();
  const all = [...floors[fi].nodes, ...floors[fi].furniture], xs = all.map(p => p.x), ys = all.map(p => p.y);
  if (!all.length) return;
  const mx = (Math.min(...xs) + Math.max(...xs)) / 2, my = (Math.min(...ys) + Math.max(...ys)) / 2;
  const k = Math.min(stageScale, sx / ((Math.max(...xs) - Math.min(...xs)) / 2 + 110), sy / ((Math.max(...ys) - Math.min(...ys)) / 2 + 110));
  setStageTransform(sx - mx * k, sy - my * k, k);
}
