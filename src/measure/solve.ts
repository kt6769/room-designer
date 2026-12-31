// Works out where each photo was taken from, using only what the user clicked:
//  • a reference of known size lying on the floor (a tape measure's two ends, or a sheet's four corners)
//  • wall corners, clicked at the ceiling end and/or the floor end
//  • optionally other upright edges (door frames), which only say which way is up
// A tape alone cannot fix a photo: it needs two upright lines as well (corners clicked at both ends, or edges).
// The reference fixes scale and a shared origin; the wall corners (tall, far apart, vertical) fix
// perspective. Everything is refined together by least squares on the click positions, so every
// extra corner or photo tightens the result, and the leftover error tells us how good it is.
import { type Camera, type P, type V3, type M3, cross, dot, unit, mulMM, mulMV, rodrigues, project, onPlane, ray, floorAt } from './camera.ts';
import { orderCorners } from './plan.ts';

export interface PostObs { a: P; b?: P; free?: boolean } // one wall corner: its ceiling end and/or floor end, in any order. free: an upright edge that is not floor-to-ceiling (door frame)
export interface PhotoObs { id: number; w: number; h: number; f35?: number; ref: P[]; posts: PostObs[] }
export interface RefSpec { kind: 'stick' | 'rect'; long: number; short: number }

export interface PostFit { top?: P; floor?: P; free?: boolean; corner: number }
export interface Outlier { kind: 'ref' | 'post'; index: number; end?: 'top' | 'floor'; px: number }
export interface PhotoFit {
  cam: Camera; posts: PostFit[]; world: P[];
  rms: number;        // typical distance (px) between clicks and where the solution puts them
  sd: number;         // expected error (cm) of a floor point measured in this photo
  fullPosts: number;  // corners clicked at both ends
  outliers: Outlier[];
}
export interface Corner { x: number; y: number; sd: number; photos: number[] }
export interface RoomFit { photos: Map<number, PhotoFit>; H: number; Hsd: number; corners: Corner[]; sd: number }

const H_GUESS = 250, H_SPREAD = 400; // a very loose pull, only so the ceiling height stays sane when nothing measures it

// ── small dense linear algebra ────────────────────────────────
function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-300) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const k = M[r][c] / M[c][c];
      if (k) for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = M[i][n];
    for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j];
    x[i] = s / M[i][i];
  }
  return x.every(isFinite) ? x : null;
}

function invert(A: number[][]): number[][] | null {
  const n = A.length, M = A.map((r, i) => [...r, ...r.map((_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-300) return null;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c];
    for (let j = 0; j < 2 * n; j++) M[c][j] /= d;
    for (let r = 0; r < n; r++) if (r !== c && M[r][c]) {
      const k = M[r][c];
      for (let j = 0; j < 2 * n; j++) M[r][j] -= k * M[c][j];
    }
  }
  return M.map(r => r.slice(n));
}

// ── the bundle: cameras + ceiling height + corner positions, fitted to the clicks ──
interface Ends { top?: P; floor?: P; free?: boolean }
interface Item { obs: PhotoObs; world: P[]; cam: Camera; posts: Ends[]; corner: number[] } // corner is -1 for free edges

/** How far (px) an upright edge's clicks are from pointing at the photo's "straight up" point. */
function lean(cam: Camera, a: P, b: P): number {
  const u = mulMV(cam.R, [0, 0, 1]), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const vx = cam.f * u[0] + (cam.cx - mx) * u[2], vy = cam.f * u[1] + (cam.cy - my) * u[2];
  return ((b.x - a.x) * vy - (b.y - a.y) * vx) / (Math.hypot(vx, vy) || 1) / 2;
}
interface Bundle { cams: Camera[]; H: number; corners: P[]; cov: number[][] | null; s2: number; resid: number[][]; nCam: number; hIdx: number }

const sigma = (o: PhotoObs) => Math.hypot(o.w, o.h) / 2500; // click precision in px (≈2 px on a 12 MP photo)
const POST_W = 1.5; // wall corners are a little harder to hit than the reference's ends

function focalPrior(o: PhotoObs): { lnf: number; sd: number } {
  const diag = Math.hypot(o.w, o.h);
  // 35 mm-equivalent focal length from the photo's EXIF is good to a few percent; without it assume a phone's main lens.
  return o.f35 && o.f35 > 5 && o.f35 < 300 ? { lnf: Math.log(o.f35 * diag / 43.27), sd: 0.04 } : { lnf: Math.log(0.6 * diag), sd: 0.25 };
}

function bundle(items: Item[], corners0: P[], H0: number, Hfree: boolean, maxIter = 40): Bundle {
  const nP = items.length, nCam = 7 * nP, hIdx = Hfree ? nCam : -1, cIdx = nCam + (Hfree ? 1 : 0);
  const n = cIdx + 2 * corners0.length;
  const x = new Array(n).fill(0);
  const R0 = items.map(it => it.cam.R), prior = items.map(it => focalPrior(it.obs));
  items.forEach((it, i) => { x[7 * i] = Math.log(it.cam.f); x[7 * i + 4] = it.cam.C[0]; x[7 * i + 5] = it.cam.C[1]; x[7 * i + 6] = it.cam.C[2]; });
  if (Hfree) x[hIdx] = H0;
  corners0.forEach((c, k) => { x[cIdx + 2 * k] = c.x; x[cIdx + 2 * k + 1] = c.y; });

  const camOf = (v: number[], i: number): Camera => ({
    f: Math.exp(v[7 * i]), cx: items[i].obs.w / 2, cy: items[i].obs.h / 2,
    R: mulMM(rodrigues([v[7 * i + 1], v[7 * i + 2], v[7 * i + 3]]), R0[i]),
    C: [v[7 * i + 4], v[7 * i + 5], v[7 * i + 6]],
  });
  // Residuals of one photo: (where the solution puts a point − where it was clicked) / click precision.
  const block = (v: number[], i: number): number[] => {
    const it = items[i], cam = camOf(v, i), s = sigma(it.obs), H = Hfree ? v[hIdx] : H0, out: number[] = [];
    const push = (X: V3, px: P, w: number) => {
      const q = project(cam, X);
      if (q) out.push((q.x - px.x) / (s * w), (q.y - px.y) / (s * w)); else out.push(1e3, 1e3);
    };
    it.world.forEach((wp, j) => push([wp.x, wp.y, 0], it.obs.ref[j], 1));
    it.posts.forEach((p, j) => {
      if (p.free) { out.push(lean(cam, p.top!, p.floor!) / (s * POST_W)); return; }
      const k = cIdx + 2 * it.corner[j];
      if (p.floor) push([v[k], v[k + 1], 0], p.floor, POST_W);
      if (p.top) push([v[k], v[k + 1], H], p.top, POST_W);
    });
    out.push((v[7 * i] - prior[i].lnf) / prior[i].sd);
    return out;
  };
  const extra = (v: number[]) => (Hfree ? [(v[hIdx] - H_GUESS) / H_SPREAD] : []);
  const all = (v: number[]) => { const b = items.map((_, i) => block(v, i)); b.push(extra(v)); return b; };
  const cost = (b: number[][]) => b.reduce((s, r) => s + r.reduce((t, e) => t + e * e, 0), 0);

  // Which photos a parameter touches, so the numeric Jacobian only recomputes those.
  const touches: number[][] = [];
  for (let p = 0; p < n; p++) {
    if (p < nCam) touches.push([Math.floor(p / 7)]);
    else if (p === hIdx) touches.push([...items.keys(), nP]);
    else { const k = Math.floor((p - cIdx) / 2); touches.push(items.flatMap((it, i) => (it.corner.includes(k) ? [i] : []))); }
  }
  const step = (p: number) => (p < nCam ? ([1e-4, 1e-5, 1e-5, 1e-5, 1e-2, 1e-2, 1e-2][p % 7]) : 1e-2);

  let b = all(x), c = cost(b), lambda = 1e-3;
  const offs: number[] = []; let m = 0;
  for (const r of b) { offs.push(m); m += r.length; }
  let JtJ: number[][] = [];
  const normal = () => {
    const J: Float64Array[] = [];
    for (let p = 0; p < n; p++) {
      const col = new Float64Array(m), h = step(p), xp = x.slice(), xm = x.slice();
      xp[p] += h; xm[p] -= h;
      for (const i of touches[p]) {
        const rp = i < nP ? block(xp, i) : extra(xp), rm = i < nP ? block(xm, i) : extra(xm);
        for (let e = 0; e < rp.length; e++) col[offs[i] + e] = (rp[e] - rm[e]) / (2 * h);
      }
      J.push(col);
    }
    const r = new Float64Array(m);
    b.forEach((blk, i) => blk.forEach((e, j) => { r[offs[i] + j] = e; }));
    const A = Array.from({ length: n }, () => new Array(n).fill(0)), g = new Array(n).fill(0);
    for (let p = 0; p < n; p++) {
      for (let e = 0; e < m; e++) g[p] += J[p][e] * r[e];
      for (let q = 0; q <= p; q++) { let s = 0; for (let e = 0; e < m; e++) s += J[p][e] * J[q][e]; A[p][q] = A[q][p] = s; }
    }
    return { A, g };
  };
  for (let it = 0; it < maxIter; it++) {
    const { A, g } = normal();
    JtJ = A;
    let better = false;
    for (let tries = 0; tries < 10 && !better; tries++) {
      const M = A.map((row, i) => row.map((e, j) => (i === j ? e * (1 + lambda) + 1e-12 : e)));
      const dx = solveLinear(M, g.map(e => -e));
      if (dx) {
        const xn = x.map((e, i) => e + dx[i]), bn = all(xn), cn = cost(bn);
        if (cn < c) {
          const gain = (c - cn) / (c || 1);
          for (let i = 0; i < n; i++) x[i] = xn[i];
          b = bn; c = cn; lambda = Math.max(lambda / 5, 1e-9); better = true;
          if (gain < 1e-9) it = maxIter;
          continue;
        }
      }
      lambda *= 6;
    }
    if (!better) break;
  }
  JtJ = normal().A;
  const ridge = JtJ.map((row, i) => row.map((e, j) => (i === j ? e + 1e-9 * (1 + e) : e)));
  const dof = Math.max(1, m - n);
  return {
    cams: items.map((_, i) => camOf(x, i)), H: Hfree ? x[hIdx] : H0,
    corners: corners0.map((_, k) => ({ x: x[cIdx + 2 * k], y: x[cIdx + 2 * k + 1] })),
    cov: invert(ridge), s2: Math.max(1, c / dof), resid: b.slice(0, nP), nCam, hIdx,
  };
}

// ── first guesses ─────────────────────────────────────────────
/** The reference's corners in world cm. A sheet's handedness is read off the photo so the plan is never mirrored. */
function refWorld(ref: RefSpec, clicks: P[]): P[] {
  if (ref.kind === 'stick') return [{ x: 0, y: 0 }, { x: ref.long, y: 0 }];
  let area = 0;
  for (let i = 0; i < 4; i++) { const a = clicks[i], b = clicks[(i + 1) % 4]; area += a.x * b.y - b.x * a.y; }
  const s = area < 0 ? 1 : -1; // counter-clockwise from above shows as negative area in a y-down image
  return [{ x: 0, y: 0 }, { x: ref.long, y: 0 }, { x: ref.long, y: s * ref.short }, { x: 0, y: s * ref.short }];
}

/** Camera guesses from the clicks alone: "up" from the wall corners (or a few typical tilts), position from the reference. */
function guesses(o: PhotoObs, world: P[]): Camera[] {
  const f = Math.exp(focalPrior(o).lnf), cx = o.w / 2, cy = o.h / 2;
  const n = (p: P): V3 => [(p.x - cx) / f, (p.y - cy) / f, 1];
  const ups: V3[] = [];
  const lines = o.posts.filter(p => p.b && Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y) > o.h * 0.05).map(p => unit(cross(n(p.a), n(p.b!))));
  if (lines.length >= 2) { // where the wall corners' lines meet is straight up (or down)
    let v: V3 = [0, 0, 0];
    for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
      const c = cross(lines[i], lines[j]), sgn = dot(c, v) < 0 ? -1 : 1;
      v = [v[0] + sgn * c[0], v[1] + sgn * c[1], v[2] + sgn * c[2]];
    }
    if (Math.hypot(...v) > 1e-9) ups.push(unit(v));
  }
  for (const deg of [12, 30, 2, 50]) { const p = deg * Math.PI / 180; ups.push([0, -Math.cos(p), -Math.sin(p)]); }

  const out: Camera[] = [];
  for (let u of ups) {
    if (o.ref.reduce((s, p) => s + dot(u, n(p)), 0) > 0) u = [-u[0], -u[1], -u[2]]; // the reference is below the camera
    let rx = cross([0, 0, 1], u);
    if (Math.hypot(...rx) < 1e-3) rx = cross([1, 0, 0], u);
    rx = unit(rx);
    const ry = cross(u, rx);
    const R: M3 = [[rx[0], ry[0], u[0]], [rx[1], ry[1], u[1]], [rx[2], ry[2], u[2]]];
    const tmp: Camera = { f, cx, cy, R, C: [0, 0, 1] };
    const q = o.ref.map(p => floorAt(tmp, p));
    if (q.some(e => !e)) continue;
    // Best-fit turn + scale + shift taking the guessed floor points onto the reference's true shape.
    const a = q as P[], k = a.length;
    const am = { x: a.reduce((s, e) => s + e.x, 0) / k, y: a.reduce((s, e) => s + e.y, 0) / k };
    const bm = { x: world.reduce((s, e) => s + e.x, 0) / k, y: world.reduce((s, e) => s + e.y, 0) / k };
    let re = 0, im = 0, den = 0;
    a.forEach((e, i) => {
      const ax = e.x - am.x, ay = e.y - am.y, bx = world[i].x - bm.x, by = world[i].y - bm.y;
      re += ax * bx + ay * by; im += ax * by - ay * bx; den += ax * ax + ay * ay;
    });
    if (!(den > 0)) continue;
    const sc = Math.hypot(re, im) / den, th = Math.atan2(im, re), c = Math.cos(th), s = Math.sin(th);
    const turn = (p: P): P => ({ x: sc * (c * p.x - s * p.y), y: sc * (s * p.x + c * p.y) });
    const t0 = turn(am), C: V3 = [bm.x - t0.x, bm.y - t0.y, sc];
    out.push({ f, cx, cy, R: mulMM(R, [[c, s, 0], [-s, c, 0], [0, 0, 1]]), C });
  }
  return out;
}

/** Sort a corner's clicks into ceiling end and floor end by which way each looks. */
function classify(cam: Camera, p: PostObs): Ends {
  if (p.free && p.b) return { top: p.a, floor: p.b, free: true };
  const elev = (q: P) => { const d = ray(cam, q); return d[2] / Math.hypot(d[0], d[1]); };
  if (!p.b) return elev(p.a) > 0 ? { top: p.a } : { floor: p.a };
  return elev(p.a) > elev(p.b) ? { top: p.a, floor: p.b } : { top: p.b, floor: p.a };
}

function postPlace(cam: Camera, p: Ends, H: number): P | null {
  if (p.floor) { const q = floorAt(cam, p.floor); if (q) return q; }
  if (p.top) { const q = onPlane(cam, p.top, H); if (q) return { x: q[0], y: q[1] }; }
  return null;
}

/** One photo on its own. Tries each first guess and keeps the best fit. */
function fitOne(o: PhotoObs, world: P[], H: number, Hfree: boolean): { item: Item; b: Bundle; cost: number } | null {
  let best: { item: Item; b: Bundle; cost: number } | null = null;
  for (const g of guesses(o, world)) {
    let cam = g, b: Bundle | null = null, item: Item | null = null;
    for (let round = 0; round < 2; round++) { // second round re-sorts single clicks once the horizon is known
      const posts = o.posts.map(p => classify(cam, p));
      const places: P[] = [], corner = posts.map(p => (p.free ? -1 : places.push(postPlace(cam, p, H) ?? { x: 0, y: 0 }) - 1));
      item = { obs: o, world, cam, posts, corner };
      b = bundle([item], places, H, Hfree);
      cam = b.cams[0]; item.cam = cam;
    }
    const cost = b!.resid[0].reduce((s, e) => s + e * e, 0);
    if (cam.C[2] > 1 && isFinite(cost) && (!best || cost < best.cost)) best = { item: item!, b: b!, cost };
  }
  return best;
}

const refCount = (ref: RefSpec) => (ref.kind === 'stick' ? 2 : 4);

/** Solve every photo that has its reference marked, then tie them together through the corners they share. */
export function solveRoom(photos: PhotoObs[], ref: RefSpec): RoomFit {
  const ready = photos.filter(p => p.ref.length === refCount(ref) && ref.long > 0 && (ref.kind === 'rect' ? ref.short > 0 : p.posts.filter(q => q.b).length >= 2));
  const out: RoomFit = { photos: new Map(), H: H_GUESS, Hsd: H_SPREAD, corners: [], sd: Infinity };
  if (!ready.length) return out;

  // A. Ceiling height: each photo's own estimate, combined by how sure each one is.
  let num = 0, den = 0;
  for (const o of ready) {
    if (!o.posts.some(p => p.b && !p.free)) continue;
    const r = fitOne(o, refWorld(ref, o.ref), H_GUESS, true);
    if (!r || !r.b.cov) continue;
    const v = r.b.cov[r.b.hIdx][r.b.hIdx] * r.b.s2;
    if (v > 0 && isFinite(v)) { num += r.b.H / v; den += 1 / v; }
  }
  let H = den > 0 ? num / den : H_GUESS;

  // B. Each photo with that height. A tape looks the same from both ends, so which end was clicked
  //    first cannot be checked in one photo: B2 below checks it across photos, and the screen has a swap button.
  const items: Item[] = [];
  for (const o of ready) {
    const r = fitOne(o, refWorld(ref, o.ref), H, false);
    if (r) items.push(r.item);
  }
  if (!items.length) return out;

  // B2. People tap the tape's ends the wrong way round in a photo now and then. That turns the photo's
  //     corners half a turn about the middle of the tape. If the room comes out crooked as tapped, or the
  //     photos put a shared corner in different places, try every mix of turned photos and take one that
  //     makes it square-cornered with the photos agreeing. (Fewer corners is no guide: with the
  //     tape mid-room, a turned photo's corners land on the opposite ones.)
  //     shortcut: a backwards tape in a room that really has slanted walls is not caught here; the photos then show warnings.
  if (ref.kind === 'stick' && items.length > 1 && items.length <= 8) {
    const at = items.map(it => it.posts.flatMap(p => { const q = p.free ? null : postPlace(it.cam, p, H); return q ? [q] : []; }));
    const score = (mask: number) => {
      const found: { p: P; photos: Set<number> }[] = [];
      let apart = 0; // furthest two photos put the same corner from each other
      at.forEach((pts, i) => pts.forEach(q => {
        const p = mask >> i & 1 ? { x: ref.long - q.x, y: -q.y } : q;
        const near = found.find(c => !c.photos.has(i) && Math.hypot(c.p.x - p.x, c.p.y - p.y) < 60);
        if (near) { near.photos.add(i); apart = Math.max(apart, Math.hypot(near.p.x - p.x, near.p.y - p.y)); } else found.push({ p, photos: new Set([i]) });
      }));
      const c = orderCorners(found.map(e => e.p)), n = c.length;
      const cos = c.map((b, k) => { const a = c[(k + n - 1) % n], d = c[(k + 1) % n]; return Math.abs(((a.x - b.x) * (d.x - b.x) + (a.y - b.y) * (d.y - b.y)) / (Math.hypot(a.x - b.x, a.y - b.y) * Math.hypot(d.x - b.x, d.y - b.y) || 1)); });
      // How far from square-cornered: three corners need only one square corner, more need them all.
      const bend = n < 3 ? 0 : n === 3 ? Math.min(...cos) : Math.max(...cos);
      return { n, bend, apart, bad: bend * 100 + apart };
    };
    const given = score(0);
    let best = given, turn = 0;
    for (let mask = 2; mask < 1 << items.length; mask += 2) { // photo 0 stays: turning every photo is the same room
      const s = score(mask);
      if (s.n >= 3 && s.bad < best.bad) { best = s; turn = mask; }
    }
    if (turn && (given.bend > 0.25 || given.apart > 20) && best.bend < 0.08 && best.apart < 10) items.forEach((it, i) => {
      const r = turn >> i & 1 ? fitOne(it.obs, [it.world[1], it.world[0]], H, false) : null;
      if (r) items[i] = r.item;
    });
  }

  // C. Corners seen in several photos are one corner. Fit everything together, then match again more strictly.
  let corners: P[] = [], fit: Bundle | null = null;
  for (const tol of [60, 30]) {
    const members: { p: P; n: number; photos: Set<number> }[] = [];
    items.forEach((it, i) => {
      it.corner = it.posts.map(p => {
        if (p.free) return -1;
        const at = postPlace(it.cam, p, H) ?? { x: 0, y: 0 };
        let k = -1, bd = tol;
        members.forEach((mb, j) => { const d = Math.hypot(mb.p.x - at.x, mb.p.y - at.y); if (d < bd && !mb.photos.has(i)) { bd = d; k = j; } });
        if (k < 0) { members.push({ p: at, n: 1, photos: new Set([i]) }); return members.length - 1; }
        const mb = members[k];
        mb.p = { x: (mb.p.x * mb.n + at.x) / (mb.n + 1), y: (mb.p.y * mb.n + at.y) / (mb.n + 1) }; mb.n++; mb.photos.add(i);
        return k;
      });
    });
    corners = members.map(mb => mb.p);
    fit = bundle(items, corners, H, true, 60);
    items.forEach((it, i) => { it.cam = fit!.cams[i]; it.posts = it.obs.posts.map(p => classify(it.cam, p)); });
    corners = fit.corners; H = fit.H;
  }
  const f = fit!, cov = f.cov, cIdx = f.nCam + 1;
  const sdAt = (i: number) => (cov ? Math.sqrt(Math.max(0, cov[i][i]) * f.s2) : Infinity);
  out.H = H; out.Hsd = items.some(it => it.posts.some(p => p.top && p.floor && !p.free)) ? sdAt(f.hIdx) : H_SPREAD;
  out.corners = corners.map((c, k) => ({
    x: c.x, y: c.y, sd: Math.hypot(sdAt(cIdx + 2 * k), sdAt(cIdx + 2 * k + 1)) / Math.SQRT2,
    photos: items.flatMap((it, i) => (it.corner.includes(k) ? [it.obs.id] : [])),
  }));

  items.forEach((it, i) => {
    const o = it.obs, s = sigma(o), r = f.resid[i], cam = it.cam, outliers: Outlier[] = [];
    let e = 0, sum = 0, cnt = 0;
    const take = (w: number, mk: (px: number) => Outlier) => {
      const px = Math.hypot(r[e], r[e + 1]) * s * w; e += 2; sum += px * px; cnt++;
      outliers.push(mk(px));
    };
    it.world.forEach((_, j) => take(1, px => ({ kind: 'ref', index: j, px })));
    it.posts.forEach((p, j) => {
      if (p.free) { e += 1; return; }
      if (p.floor) take(POST_W, px => ({ kind: 'post', index: j, end: 'floor', px }));
      if (p.top) take(POST_W, px => ({ kind: 'post', index: j, end: 'top', px }));
    });
    const rms = Math.sqrt(sum / Math.max(1, cnt));
    // One misplaced click drags the whole photo's fit off, so it rarely stands out by itself. When a
    // photo's clicks disagree, look for the one corner whose removal lets all the others agree.
    const leaning: Outlier[] = [];
    const spread = (ph: PhotoObs) => { const r = fitOne(ph, it.world, H, false); return r ? Math.sqrt(r.cost / (2 * ph.ref.length + 2 * ph.posts.length)) : Infinity; };
    const whole = o.posts.length >= 4 ? spread(o) : 0;
    if (whole > 1.5) {
      let worst = -1, least = whole * 0.4;
      o.posts.forEach((_, j) => {
        const rest = { ...o, posts: o.posts.filter((_q, k) => k !== j) };
        if (rest.posts.filter(q => q.b).length < 3) return; // too few left to say anything
        const v = spread(rest);
        if (v < least) { least = v; worst = j; }
      });
      if (worst >= 0) leaning.push({ kind: 'post', index: worst, px: whole * s });
    }
    // Expected error of a floor point measured in this photo: how much it moves within the camera's
    // remaining uncertainty, plus the click itself.
    let varSum = 0, probes = 0;
    for (const [u, v] of [[0.3, 0.8], [0.7, 0.8], [0.5, 0.65], [0.5, 0.9]]) {
      const px = { x: u * o.w, y: v * o.h }, base = floorAt(cam, px);
      if (!base || Math.hypot(base.x - cam.C[0], base.y - cam.C[1]) > 900) continue;
      const J: number[][] = [];
      for (let p = 0; p < 7; p++) {
        const h = [1e-4, 1e-5, 1e-5, 1e-5, 1e-2, 1e-2, 1e-2][p], d = [0, 0, 0, 0, 0, 0, 0]; d[p] = h;
        const c2: Camera = { ...cam, f: cam.f * Math.exp(d[0]), R: mulMM(rodrigues([d[1], d[2], d[3]]), cam.R), C: [cam.C[0] + d[4], cam.C[1] + d[5], cam.C[2] + d[6]] };
        const q = floorAt(c2, px) ?? base;
        J.push([(q.x - base.x) / h, (q.y - base.y) / h]);
      }
      let vr = 0;
      if (cov) for (let a = 0; a < 7; a++) for (let b2 = 0; b2 < 7; b2++) vr += (J[a][0] * J[b2][0] + J[a][1] * J[b2][1]) * cov[7 * i + a][7 * i + b2] * f.s2;
      else vr = Infinity;
      const q1 = floorAt(cam, { x: px.x + 1, y: px.y }) ?? base, q2 = floorAt(cam, { x: px.x, y: px.y + 1 }) ?? base;
      vr += (Math.hypot(q1.x - base.x, q1.y - base.y) ** 2 + Math.hypot(q2.x - base.x, q2.y - base.y) ** 2) * s * s;
      varSum += vr / 2; probes++;
    }
    out.photos.set(o.id, {
      cam, world: it.world, rms, sd: probes ? Math.sqrt(varSum / probes) : Infinity,
      posts: it.posts.map((p, j) => ({ ...p, corner: it.corner[j] })),
      fullPosts: it.posts.filter(p => p.top && p.floor && !p.free).length,
      outliers: [...outliers.filter(ol => ol.px > Math.max(8 * s, 3 * rms)), ...leaning],
    });
  });
  const sds = [...out.photos.values()].map(p => p.sd);
  out.sd = Math.sqrt(sds.reduce((s, e) => s + e * e, 0) / sds.length);
  return out;
}
