import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Undo2, ImagePlus, Check, Trash2 } from 'lucide-react';
import { useStore } from '../store';
import { screenMid, showAll } from './fit';
import { floorAt, heightAbove, mulMV, sub, type P, type V3 } from '../measure/camera';
import { solveRoom, type PostObs, type RefSpec } from '../measure/solve';
import { buildPlan, heightNote } from '../measure/plan';
import { focal35 } from '../measure/exif';
import { samplePhotos } from '../measure/sample';
import { beside } from '../measure/rooms';
import { loupeZoom, resolve, wallsOf, windowAt, pieceAt, type Opening, type Piece } from '../measure/marks';

type ToolId = 'ref' | 'corner' | 'edge' | 'door' | 'window' | 'piece' | 'measure';
type RefKind = 'tape' | 'letter' | 'a4' | 'rect';
interface Photo { id: number; name: string; img: HTMLImageElement; f35?: number; ref: P[]; posts: PostObs[] }
interface Doc { photos: Photo[]; openings: Opening[]; pieces: Piece[] }
interface View { s: number; ox: number; oy: number; cw: number; ch: number; own?: boolean } // own: the user zoomed or moved it
type Drag = { kind: 'pan'; x: number; y: number; ox: number; oy: number } | { kind: 'pinch'; d: number; mx: number; my: number; s: number; ox: number; oy: number } | { kind: 'place'; x: number; y: number; t: number; cur: P; shift: boolean } | { kind: 'dot'; set: 'ref' | 'post'; i: number; end: 'a' | 'b'; moved: boolean; x: number; y: number; t: number; cur: P };

const NAMES: Record<ToolId, string> = { ref: 'Tape', corner: 'Corners', edge: 'Door frame', door: 'Doors', window: 'Windows', piece: 'Furniture', measure: 'Measure' };
const TOUCH = matchMedia('(pointer: coarse)').matches;
const TAP = TOUCH ? 'Tap' : 'Click', tap = TAP.toLowerCase();
const STEPS: Record<Exclude<ToolId, 'ref'>, string[]> = {
  corner: [`${TAP} a corner of the room, up at the ceiling.`, `Now ${tap} the same corner, down at the floor.`],
  edge: [`${TAP} the top of a door frame.`, `Now ${tap} the bottom of the same side.`],
  door: [`${TAP} the floor at the hinge side of a door.`, `Now ${tap} the floor at the other side.`],
  window: [`${TAP} the bottom left corner of a window.`, `Now ${tap} its top right corner.`],
  piece: [`${TAP} a front corner of the furniture, at the floor.`, `Now ${tap} the other front corner.`, `Last one: ${tap} the floor at the back of it.`],
  measure: [`${TAP} a spot on the floor.`, `Now ${tap} a second spot on the floor.`],
};
const SLIDE = 'Keep your finger down and slide. Watch the big circle, then let go.';
const NEED = { edge: 2, door: 2, window: 2, piece: 3, measure: 2 };
const EMPTY: Doc = { photos: [], openings: [], pieces: [] };
const INCH = navigator.language === 'en-US';
const feet = (cm: number) => { const t = Math.round(cm / 2.54); return `${Math.floor(t / 12)}′ ${t % 12}″`; };
const fmt = (cm: number) => `${Math.round(cm)} cm · ${feet(cm)}`;
const len = (a: P, b: P) => Math.hypot(b.x - a.x, b.y - a.y);

/** Full-screen tool: mark a tape measure and the wall corners in photos of a room, get a measured floor plan. */
export function PhotoMeasure({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [doc, setDoc] = useState<Doc>(EMPTY);
  const [history, setHistory] = useState<Doc[]>([]);
  const [cur, setCur] = useState(0);
  const [tool, setTool] = useState<ToolId>('ref');
  const [pending, setPending] = useState<P[]>([]);
  const [openPost, setOpenPost] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [more, setMore] = useState(false);
  const [back, setBack] = useState<ToolId>('corner');
  const [refKind, setRefKind] = useState<RefKind>('tape');
  const [ref, setRef] = useState(INCH ? { a: '40', b: '20', unit: 2.54 } : { a: '100', b: '50', unit: 1 });
  const [closed, setClosed] = useState(true);
  const [square, setSquare] = useState(true);
  const [, setTick] = useState(0);
  const another = useStore(s => s.floors[s.fi].nodes.some(n => n.room != null)); // a room is already on the plan
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const views = useRef(new Map<number, View>());
  const drag = useRef<Drag | null>(null);
  const mouse = useRef<P | null>(null);
  const fingers = useRef(new Map<number, P>()); // touches now on the photo: two of them zoom and move it
  const nextId = useRef(1);
  const redraw = () => setTick(t => t + 1);

  const photos = doc.photos, photo: Photo | undefined = photos[cur];
  const spec: RefSpec = useMemo(() => {
    if (refKind === 'tape') return { kind: 'stick', long: +ref.a * ref.unit, short: 0 };
    if (refKind === 'letter') return { kind: 'rect', long: 27.94, short: 21.59 };
    if (refKind === 'a4') return { kind: 'rect', long: 29.7, short: 21 };
    return { kind: 'rect', long: Math.max(+ref.a, +ref.b) * ref.unit, short: Math.min(+ref.a, +ref.b) * ref.unit };
  }, [refKind, ref]);
  const need = spec.kind === 'stick' ? 2 : 4;
  const refName = refKind === 'tape' ? 'tape' : refKind === 'rect' ? 'rectangle' : 'sheet';

  const fit = useMemo(() => solveRoom(photos.map(p => ({ id: p.id, w: p.img.naturalWidth, h: p.img.naturalHeight, f35: p.f35, ref: p.ref, posts: p.posts })), spec), [photos, spec]);
  const marks = useMemo(() => resolve(doc, fit, closed, square), [doc, fit, closed, square]);
  const plan = useMemo(() => buildPlan(marks, closed, square), [marks, closed, square]);
  const pf = photo && fit.photos.get(photo.id), cam = pf?.cam;

  function status(p: Photo): { level: 'todo' | 'warn' | 'good'; text: string } {
    const f = fit.photos.get(p.id);
    if (p.ref.length < need) return { level: 'todo', text: '' };
    if (spec.kind === 'stick' && p.posts.filter(q => q.b).length < 2) return { level: 'warn', text: 'This photo needs 2 corners with both the top and the bottom marked. Hidden? Open More and use a door frame.' };
    if (!f) return { level: 'warn', text: `This photo is not working out. Check the dots on the ${refName}.` };
    if (f.outliers.length) return { level: 'warn', text: 'The dot with the red ring looks off. Drag it to the right spot.' };
    if (f.rms > 3 * Math.hypot(p.img.naturalWidth, p.img.naturalHeight) / 2500) return { level: 'warn', text: 'Some dots look a little off. Drag each one onto its exact spot.' };
    if (p.posts.filter(q => !q.free).length < 2) return { level: 'warn', text: 'Mark 2 room corners in this photo so the walls can be drawn.' };
    return { level: 'good', text: `Looks good. Sizes are within about ${Math.max(1, Math.ceil(2 * f.sd))} cm.` };
  }

  // ── Photos in ───────────────────────────────────────────────
  function addPhoto(name: string, url: string, f35?: number) {
    const img = new Image();
    img.onload = () => setDoc(d => { if (!d.photos.length) { setCur(0); setTool('ref'); } return { ...d, photos: [...d.photos, { id: nextId.current++, name, img, f35, ref: [], posts: [] }] }; });
    img.onerror = () => setNote(/\.hei[cf]$/i.test(name)
      ? `${name} is a HEIC photo and will not open here. On the iPhone, go to Settings → Camera → Formats, pick Most Compatible, and take it again.`
      : `Could not open ${name}.`);
    img.src = url;
  }
  async function addFiles(files: FileList | null) {
    for (const file of Array.from(files ?? [])) addPhoto(file.name, URL.createObjectURL(file), focal35(await file.arrayBuffer()));
  }
  function addSample() {
    setRefKind('tape'); setRef({ a: '100', b: '50', unit: 1 });
    samplePhotos().forEach(s => addPhoto(s.name, s.url, s.f35));
  }

  // ── Editing ─────────────────────────────────────────────────
  const commit = (d: Doc) => { setHistory(h => [...h, doc]); setDoc(d); };
  const withPhoto = (p: Photo): Doc => ({ ...doc, photos: photos.map(q => (q.id === p.id ? p : q)) });
  function undo() {
    setOpenPost(null);
    if (pending.length) { setPending(pending.slice(0, -1)); return; }
    const prev = history[history.length - 1];
    if (!prev) return;
    // Photos added since that point stay.
    setDoc({ ...prev, photos: [...prev.photos, ...photos.filter(p => !prev.photos.some(q => q.id === p.id))] });
    setHistory(history.slice(0, -1));
  }
  function pick(t: ToolId) { if ((t === 'edge' || t === 'measure') && tool !== 'edge' && tool !== 'measure') setBack(tool); setTool(t); setPending([]); setOpenPost(null); setNote(''); }
  function removePhoto(p: Photo) {
    commit({ photos: photos.filter(q => q !== p), openings: doc.openings.filter(o => o.photo !== p.id), pieces: doc.pieces.filter(o => o.photo !== p.id) });
    setCur(c => Math.max(0, Math.min(c, photos.length - 2)));
  }

  function click(ip: P, shift: boolean) {
    if (!photo) return;
    setNote('');
    if (tool === 'ref') {
      if (photo.ref.length >= need) return;
      commit(withPhoto({ ...photo, ref: [...photo.ref, ip] }));
      if (photo.ref.length + 1 === need) pick('corner');
      return;
    }
    if (tool === 'corner') {
      if (photo.ref.length < need) { setNote(`Mark the ${refName} in this photo first.`); return; }
      const i = openPost;
      if (i != null && photo.posts[i] && !photo.posts[i].b) {
        commit(withPhoto({ ...photo, posts: photo.posts.map((p, j) => (j === i ? { ...p, b: ip } : p)) }));
        setOpenPost(null);
      } else {
        commit(withPhoto({ ...photo, posts: [...photo.posts, { a: ip }] }));
        setOpenPost(photo.posts.length);
      }
      return;
    }
    if (tool === 'edge') {
      if (photo.ref.length < need) { setNote(`Mark the ${refName} in this photo first.`); return; }
      if (!pending.length) { setPending([ip]); return; }
      setPending([]);
      commit(withPhoto({ ...photo, posts: [...photo.posts, { a: pending[0], b: ip, free: true }] }));
      return;
    }
    if (!cam) { setNote(`This photo is not ready yet. Mark its ${refName} and 2 corners first, or pick another photo.`); return; }
    const pts = [...pending, ip];
    if (pts.length < NEED[tool]) { setPending(pts); return; }
    setPending([]);
    if (tool === 'measure') {
      const a = floorAt(cam, pts[0]), b = floorAt(cam, pts[1]);
      if (a && shift) setNote(`Height: ${fmt(heightAbove(cam, a, pts[1]))}`);
      else if (a && b) setNote(`Distance: ${fmt(len(a, b))}`);
      else setNote('That spot is above the floor. Pick spots on the floor.');
    } else if (tool === 'piece') {
      if (!pieceAt(cam, pts)) { setNote('That spot is above the floor. Pick where the furniture meets the floor.'); return; }
      commit({ ...doc, pieces: [...doc.pieces, { name: `Furniture ${doc.pieces.length + 1}`, photo: photo.id, pts }] });
    } else {
      const o: Opening = { kind: tool, photo: photo.id, a: pts[0], b: pts[1] };
      const n = marks.corners.length || 1, mid = marks.corners.reduce((s, p) => ({ x: s.x + p.x / n, y: s.y + p.y / n }), { x: 0, y: 0 });
      if (tool === 'door' && !(floorAt(cam, o.a) && floorAt(cam, o.b))) { setNote('That spot is above the floor. Pick the floor at each side of the door.'); return; }
      if (tool === 'window' && !windowAt(cam, o, wallsOf(marks.corners, closed), mid)) { setNote('That wall is not known yet. Mark the corners at both ends of it first.'); return; }
      commit({ ...doc, openings: [...doc.openings, o] });
    }
  }

  // ── Canvas ──────────────────────────────────────────────────
  function viewOf(p: Photo, cv: HTMLCanvasElement): View {
    let v = views.current.get(p.id);
    if (!v || (!v.own && (v.cw !== cv.clientWidth || v.ch !== cv.clientHeight))) { // refit when the space for the photo changes
      const s = Math.min(cv.clientWidth / p.img.naturalWidth, cv.clientHeight / p.img.naturalHeight);
      v = { s, ox: (cv.clientWidth - p.img.naturalWidth * s) / 2, oy: (cv.clientHeight - p.img.naturalHeight * s) / 2, cw: cv.clientWidth, ch: cv.clientHeight };
      views.current.set(p.id, v);
    }
    return v;
  }

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv || !cv.clientWidth) return;
    const dpr = window.devicePixelRatio || 1, cw = cv.clientWidth, ch = cv.clientHeight;
    if (cv.width !== Math.round(cw * dpr) || cv.height !== Math.round(ch * dpr)) { cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr); }
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, cw, ch);
    if (!photo) return;
    const v = viewOf(photo, cv);
    cv.dataset.view = `${v.s},${v.ox},${v.oy}`; // lets automated checks click exact photo positions
    g.drawImage(photo.img, v.ox, v.oy, photo.img.naturalWidth * v.s, photo.img.naturalHeight * v.s);
    const S = (p: P) => ({ x: v.ox + p.x * v.s, y: v.oy + p.y * v.s });
    const line = (A: V3, B: V3) => { // a line in the room, cut off where it passes behind the camera
      if (!cam) return;
      let a = mulMV(cam.R, sub(A, cam.C)), b = mulMV(cam.R, sub(B, cam.C));
      if (a[2] < 5 && b[2] < 5) return;
      const cut = (p: V3, q: V3): V3 => { const t = (5 - p[2]) / (q[2] - p[2]); return [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]), 5]; };
      if (a[2] < 5) a = cut(a, b); else if (b[2] < 5) b = cut(b, a);
      const pa = S({ x: cam.f * a[0] / a[2] + cam.cx, y: cam.f * a[1] / a[2] + cam.cy }), pb = S({ x: cam.f * b[0] / b[2] + cam.cx, y: cam.f * b[1] / b[2] + cam.cy });
      g.moveTo(pa.x, pa.y); g.lineTo(pb.x, pb.y);
    };
    const seg = (a: P, b: P, z = 0) => line([a.x, a.y, z], [b.x, b.y, z]);
    const stroke = (color: string, width: number, fn: () => void) => {
      g.beginPath(); fn(); g.lineCap = 'round';
      g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = width + 2; g.stroke();
      g.strokeStyle = color; g.lineWidth = width; g.stroke();
    };
    const dot = (p: P, color: string, label?: string, bad = false) => {
      const q = S(p);
      if (bad) { g.beginPath(); g.arc(q.x, q.y, 13, 0, 7); g.strokeStyle = '#ff3b30'; g.lineWidth = 3; g.stroke(); }
      g.beginPath(); g.arc(q.x, q.y, 6, 0, 7); g.fillStyle = color; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke();
      if (label) { g.font = '600 12px system-ui'; g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.75)'; g.fillStyle = '#fff'; g.strokeText(label, q.x + 10, q.y - 8); g.fillText(label, q.x + 10, q.y - 8); }
    };
    const C = marks.corners;
    if (cam) {
      g.save(); g.beginPath(); g.rect(v.ox, v.oy, photo.img.naturalWidth * v.s, photo.img.naturalHeight * v.s); g.clip(); // keep the room lines on the photo
      // 50 cm floor grid around what has been marked, to show the floor was understood.
      const around = C.length ? C : pf!.world, xs = around.map(p => p.x), ys = around.map(p => p.y);
      const x0 = Math.floor((Math.min(...xs) - (C.length ? 0 : 150)) / 50) * 50, x1 = Math.ceil((Math.max(...xs) + (C.length ? 0 : 150)) / 50) * 50;
      const y0 = Math.floor((Math.min(...ys) - (C.length ? 0 : 150)) / 50) * 50, y1 = Math.ceil((Math.max(...ys) + (C.length ? 0 : 150)) / 50) * 50;
      g.beginPath();
      for (let x = x0; x <= x1; x += 50) for (let y = y0; y < y1; y += 50) seg({ x, y }, { x, y: y + 50 });
      for (let y = y0; y <= y1; y += 50) for (let x = x0; x < x1; x += 50) seg({ x, y }, { x: x + 50, y });
      g.strokeStyle = 'rgba(255,255,255,.3)'; g.lineWidth = 1; g.stroke();
      const walls = wallsOf(C, closed);
      stroke('#ff8a3d', 2.5, () => { walls.forEach(([a, b]) => { seg(a, b); seg(a, b, fit.H); }); C.forEach(c => line([c.x, c.y, 0], [c.x, c.y, fit.H])); });
      stroke('#2fd08c', 4, () => marks.openings.filter(o => o.kind === 'door').forEach(o => seg(o.a, o.b)));
      stroke('#4db5ff', 4, () => marks.openings.filter(o => o.kind === 'window').forEach(o => { const two = (o.top ?? 0) - (o.sill ?? 0) >= 10; seg(o.a, o.b, two ? o.sill : 100); if (two) seg(o.a, o.b, o.top); }));
      stroke('#ffe14d', 2.5, () => marks.pieces.forEach(pc => {
        const w = len(pc.a, pc.b) || 1, nx = -(pc.b.y - pc.a.y) / w * pc.depth, ny = (pc.b.x - pc.a.x) / w * pc.depth;
        const c = { x: pc.b.x + nx, y: pc.b.y + ny }, d = { x: pc.a.x + nx, y: pc.a.y + ny };
        seg(pc.a, pc.b); seg(pc.b, c); seg(c, d); seg(d, pc.a);
      }));
      g.restore();
    }
    const bad = (kind: 'ref' | 'post', i: number, end?: 'top' | 'floor') => !!pf?.outliers.some(o => o.kind === kind && o.index === i && (!end || !o.end || o.end === end));
    if (photo.ref.length > 1) stroke('#ff4fa3', 2.5, () => {
      photo.ref.forEach((p, i) => { const q = S(p); if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); });
      if (photo.ref.length === 4) g.closePath();
    });
    photo.ref.forEach((p, i) => dot(p, '#ff4fa3', spec.kind === 'stick' ? (i ? ref.a + (ref.unit === 1 ? ' cm' : '″') : '0') : String(i + 1), bad('ref', i)));
    photo.posts.forEach((p, i) => {
      const col = p.free ? '#3fd0e0' : '#ff8a3d';
      if (p.b) stroke(col, 1.5, () => { const a = S(p.a), b = S(p.b!); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); });
      const f = pf?.posts[i], isTop = (q: P) => f?.top === q;
      dot(p.a, col, undefined, bad('post', i, isTop(p.a) ? 'top' : 'floor'));
      if (p.b) dot(p.b, col, undefined, bad('post', i, isTop(p.b) ? 'top' : 'floor'));
    });
    pending.forEach(p => dot(p, '#fff'));

    // Magnifier, so clicks land on the exact spot without zooming the whole photo.
    const m = mouse.current, dp = drag.current;
    if (dp?.kind === 'place') dot(dp.cur, '#fff');
    if (m && dp?.kind !== 'pan' && dp?.kind !== 'pinch') {
      const R = TOUCH ? 96 : 64, z = TOUCH ? loupeZoom(v.s) : Math.max(3 * v.s, 1.5); // a finger needs to see more around the spot
      const lx = m.x < cw - 3 * R || m.y > 3 * R ? cw - R - 16 : R + 16, ly = R + 16;
      const ip = dp?.kind === 'place' || dp?.kind === 'dot' ? dp.cur : { x: (m.x - v.ox) / v.s, y: (m.y - v.oy) / v.s };
      g.save();
      g.beginPath(); g.arc(lx, ly, R, 0, 7); g.clip();
      g.fillStyle = '#111'; g.fillRect(lx - R, ly - R, 2 * R, 2 * R);
      g.imageSmoothingEnabled = z < 4;
      g.drawImage(photo.img, ip.x - R / z, ip.y - R / z, 2 * R / z, 2 * R / z, lx - R, ly - R, 2 * R, 2 * R);
      g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(lx - R, ly); g.lineTo(lx - 6, ly); g.moveTo(lx + 6, ly); g.lineTo(lx + R, ly); g.moveTo(lx, ly - R); g.lineTo(lx, ly - 6); g.moveTo(lx, ly + 6); g.lineTo(lx, ly + R); g.stroke();
      g.restore();
      g.beginPath(); g.arc(lx, ly, R, 0, 7); g.strokeStyle = '#fff'; g.lineWidth = 3; g.stroke();
    }
  });

  useEffect(() => {
    if (!open) return;
    const onResize = () => { views.current.clear(); redraw(); };
    // Capture keys so the editor underneath does not also react (its undo, delete…).
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === 'Escape') { setPending([]); setOpenPost(null); setMore(false); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !(e.target as HTMLElement).closest('input')) { e.preventDefault(); undo(); }
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('resize', onResize); window.removeEventListener('keydown', onKey, true); };
  });

  function at(e: React.PointerEvent | React.WheelEvent) {
    const cv = canvasRef.current!, r = cv.getBoundingClientRect(), v = viewOf(photo!, cv);
    const sx = e.clientX - r.left, sy = e.clientY - r.top;
    return { sx, sy, v, ip: { x: (sx - v.ox) / v.s, y: (sy - v.oy) / v.s } };
  }
  function pinchNow() {
    const [a, b] = [...fingers.current.values()], r = canvasRef.current!.getBoundingClientRect();
    return { d: Math.max(1, len(a, b)), mx: (a.x + b.x) / 2 - r.left, my: (a.y + b.y) / 2 - r.top };
  }
  function onDown(e: React.PointerEvent) {
    if (!photo) return;
    const { sx, sy, v, ip } = at(e);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    mouse.current = { x: sx, y: sy };
    if (e.pointerType === 'touch') {
      clearInterval(creeper.current); creeper.current = window.setInterval(() => creep.current(), 30);
      fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.current.size === 2) { drag.current = { kind: 'pinch', ...pinchNow(), s: v.s, ox: v.ox, oy: v.oy }; redraw(); return; }
    }
    if (e.button !== 0) { drag.current = { kind: 'pan', x: e.clientX, y: e.clientY, ox: v.ox, oy: v.oy }; return; }
    // Grab an existing dot to fine-tune it.
    const hit = (q?: P) => !!q && len(q, ip) * v.s < (e.pointerType === 'touch' ? 22 : 11);
    const ri = photo.ref.findIndex(hit);
    const from = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    if (ri >= 0) { drag.current = { kind: 'dot', set: 'ref', i: ri, end: 'a', moved: false, ...from, cur: photo.ref[ri] }; return; }
    for (let i = 0; i < photo.posts.length; i++) for (const end of ['a', 'b'] as const) {
      if (hit(photo.posts[i][end])) { drag.current = { kind: 'dot', set: 'post', i, end, moved: false, ...from, cur: photo.posts[i][end]! }; return; }
    }
    // The point lands on release; sliding first moves it finely (see slide).
    drag.current = { kind: 'place', ...from, cur: onPhoto(ip), shift: e.shiftKey };
    redraw();
  }
  function onUp(e: React.PointerEvent) {
    const d = drag.current;
    fingers.current.delete(e.pointerId);
    if (!fingers.current.size) clearInterval(creeper.current);
    if (e.pointerType === 'touch') mouse.current = null;
    if (d?.kind === 'pinch' && fingers.current.size) return; // second finger still down: its lift must not place a point
    drag.current = null;
    if (d?.kind === 'place') click(d.cur, d.shift); else redraw();
  }
  function onCancel(e: React.PointerEvent) { clearInterval(creeper.current); fingers.current.delete(e.pointerId); drag.current = null; mouse.current = null; redraw(); }
  function onMove(e: React.PointerEvent) {
    if (!photo) return;
    const { sx, sy, v } = at(e), d = drag.current;
    if (fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (e.pointerType !== 'touch' || d) mouse.current = { x: sx, y: sy };
    if (d?.kind === 'pinch') {
      if (fingers.current.size < 2) return;
      const p = pinchNow(), k = p.d / d.d;
      v.own = true; v.s = d.s * k; v.ox = p.mx - (d.mx - d.ox) * k; v.oy = p.my - (d.my - d.oy) * k;
    }
    else if (d?.kind === 'pan') { v.own = true; v.ox = d.ox + e.clientX - d.x; v.oy = d.oy + e.clientY - d.y; }
    else if (d?.kind === 'place') d.cur = slide(d, e, v.s);
    else if (d) {
      moveDot(d, e.pointerType === 'touch' ? slide(d, e, v.s) : onPhoto(at(e).ip)); // a finger hides the dot, so it moves finely instead of jumping under it
      return;
    }
    redraw();
  }
  function moveDot(d: Drag & { kind: 'dot' }, ip: P) {
    d.cur = ip;
    const next = withPhoto(d.set === 'ref'
      ? { ...photo!, ref: photo!.ref.map((q, i) => (i === d.i ? ip : q)) }
      : { ...photo!, posts: photo!.posts.map((q, i) => (i === d.i ? { ...q, [d.end]: ip } : q)) });
    if (d.moved) setDoc(next); else { d.moved = true; commit(next); }
  }
  // A finger that has reached the edge of the photo area has no room left to slide. While it rests
  // there, the dot keeps creeping that way, so spots right at the edge can still be reached.
  const creep = useRef(() => {});
  creep.current = () => {
    const d = drag.current, cv = canvasRef.current;
    if (!photo || !cv || (d?.kind !== 'place' && d?.kind !== 'dot')) return;
    const r = cv.getBoundingClientRect(), v = viewOf(photo, cv), E = 30;
    const px = d.x < r.left + E ? -1 : d.x > r.right - E ? 1 : 0, py = d.y < r.top + E ? -1 : d.y > r.bottom - E ? 1 : 0;
    if ((!px && !py) || performance.now() - d.t < 200) return; // only once the finger rests, so a quick tap near the edge stays put
    const step = 1.5 / loupeZoom(v.s); // about 50 px a second in the zoom circle
    const ip = onPhoto({ x: d.cur.x + px * step, y: d.cur.y + py * step });
    if (d.kind === 'dot') moveDot(d, ip); else { d.cur = ip; redraw(); }
  };
  const creeper = useRef(0);
  useEffect(() => () => clearInterval(creeper.current), []);
  /** Where the dot goes as the finger slides: always at the same fine speed. */
  function slide(d: { x: number; y: number; t: number; cur: P }, e: React.PointerEvent, s: number): P {
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    const g = e.pointerType === 'touch' ? 1 / loupeZoom(s) : 1 / s / 5;
    d.x = e.clientX; d.y = e.clientY; d.t = e.timeStamp;
    return onPhoto({ x: d.cur.x + dx * g, y: d.cur.y + dy * g });
  }
  /** A dot can not leave the photo, or the part of it on screen: past the edge it would be lost. */
  function onPhoto(p: P): P {
    const cv = canvasRef.current!, v = viewOf(photo!, cv);
    const x0 = Math.max(0, -v.ox / v.s), x1 = Math.min(photo!.img.naturalWidth, (cv.clientWidth - v.ox) / v.s);
    const y0 = Math.max(0, -v.oy / v.s), y1 = Math.min(photo!.img.naturalHeight, (cv.clientHeight - v.oy) / v.s);
    return { x: Math.max(x0, Math.min(x1, p.x)), y: Math.max(y0, Math.min(y1, p.y)) };
  }
  function onWheel(e: React.WheelEvent) {
    if (!photo) return;
    const { sx, sy, v } = at(e), k = e.deltaY < 0 ? 1.2 : 1 / 1.2;
    v.ox = sx - (sx - v.ox) * k; v.oy = sy - (sy - v.oy) * k; v.s *= k; v.own = true;
    redraw();
  }

  // ── Result ──────────────────────────────────────────────────
  const hasAny = marks.corners.length + marks.openings.length + marks.pieces.length > 0;
  function addToPlan() {
    const { stageX, stageY, stageScale, importPlan, floors, fi } = useStore.getState(), { sx, sy } = screenMid();
    // The first room lands mid-screen; later ones land beside what is already there.
    const { x: cx, y: cy } = beside(floors[fi], plan.pts, { x: (sx - stageX) / stageScale, y: (sy - stageY) / stageScale });
    const n = plan.pts.length, loop = closed && n >= 3;
    importPlan(plan.pts, plan.pts.slice(0, loop ? n : Math.max(0, n - 1)).map((_, i) => [i, (i + 1) % n]), plan.furniture, cx, cy);
    showAll();
    // Start clean, so the next photos are the next room.
    setDoc(EMPTY); setHistory([]); setCur(0); setTool('ref'); setPending([]); setOpenPost(null); setNote(''); views.current.clear();
    onClose();
  }

  const unit = ref.unit === 1 ? ' cm' : ' in';
  const refSteps = spec.kind === 'stick'
    ? [`${TAP} the metal tip of the tape.`, `Now ${tap} the tape at ${ref.a}${unit}.`]
    : [`${TAP} a corner of the paper.`, `Now ${tap} the next corner along a long side.`, `${TAP} the next corner.`, `${TAP} the last corner.`];
  const fullN = photo ? photo.posts.filter(q => q.b).length : 0;
  const todo = photos.findIndex((p, i) => i !== cur && p.posts.filter(q => q.b).length < 2); // a photo still waiting for its taps
  const roomOk = marks.corners.length >= 3;
  const count = tool === 'piece' ? doc.pieces.length : doc.openings.filter(o => o.kind === tool).length;
  const st = photo && status(photo);
  let hint = '', tip = '';
  if (!photo || !st) hint = '';
  else if (tool === 'ref') { if (TOUCH) tip = SLIDE; hint = photo.ref.length < need ? refSteps[photo.ref.length] : `The ${refName} is marked. Drag a dot if it is off.`; }
  else if (tool === 'corner') {
    if (openPost != null) hint = STEPS.corner[1];
    else if (fullN < 1) hint = STEPS.corner[0];
    else if (fullN < 2) hint = `${TAP} one more corner, up at the ceiling.`;
    else if (todo >= 0) hint = 'Good. On to the next photo.';
    else if (roomOk) hint = 'That is the whole room. Next: doors.';
    else hint = 'One more corner is needed to draw the room. Add a photo that shows a different corner.';
    if (openPost == null && photo.posts.length >= 2) tip = st.text;
    if (!tip && TOUCH && fullN < 2) tip = SLIDE;
  } else {
    const extra = tool === 'edge' || tool === 'measure';
    hint = pending.length || !count || extra ? STEPS[tool][pending.length] : `Added. ${TAP} another one, or go on.`;
    if (!cam && tool !== 'edge') tip = 'This photo is not ready yet. Pick another photo.';
    else if (photos.length > 1 && !pending.length && !extra) tip = 'Use the photo that shows it best.';
  }
  const caption = tool === 'ref' || tool === 'corner' || tool === 'edge' ? `Photo ${cur + 1} of ${photos.length}` : NAMES[tool];
  const picN = tool === 'ref' ? photo?.ref.length ?? 0 : tool === 'corner' ? (openPost != null ? 1 : 0) : pending.length;
  const fullCorner = photos.some(p => fit.photos.get(p.id)?.fullPosts);
  const ordered = marks.corners;
  const guessed = fit.corners.length === 3 && ordered.length === 4;
  // The same real corner landing in two places means a tap on it is off somewhere.
  const tight = Math.min(Infinity, ...ordered.flatMap((a, i) => ordered.slice(i + 1).map(b => len(a, b))));
  const picker = <input type="file" accept="image/*" multiple hidden onChange={e => { addFiles(e.target.files); e.target.value = ''; }} />;
  const refInputs = (refKind === 'tape' || refKind === 'rect') && <>
    <input type="number" min={1} value={ref.a} aria-label={refKind === 'tape' ? 'Length' : 'Long side'} onChange={e => setRef({ ...ref, a: e.target.value })} />
    {refKind === 'rect' && <>× <input type="number" min={1} value={ref.b} aria-label="Short side" onChange={e => setRef({ ...ref, b: e.target.value })} /></>}
    <select value={ref.unit} aria-label="Unit" onChange={e => setRef({ ...ref, unit: +e.target.value })}><option value={1}>cm</option><option value={2.54}>in</option></select>
  </>;

  return (
    <div className="pm-overlay" style={{ display: open ? undefined : 'none' }}>
      <div className="pm-bar">
        <strong className="pm-title">Measure from photos</strong>
        <span className="pm-grow" />
        {photo && <button className="pm-btn" title="Undo (Ctrl+Z)" onClick={undo} disabled={!history.length && !pending.length}><Undo2 size={16} /> Undo</button>}
        {photo && <button className="pm-btn" aria-expanded={more} onClick={() => setMore(!more)}>More</button>}
        <button className="pm-btn icon" title="Close" aria-label="Close" onClick={onClose}><X size={16} /></button>
        {more && photo && <div className="pm-more" onClick={e => { if (e.target instanceof HTMLButtonElement) setMore(false); }}>
          <b>Go to</b>
          <div className="pm-chips">
            {(['ref', 'corner', 'door', 'window', 'piece'] as const).map(t => <button key={t} className={t === tool ? 'active' : ''} onClick={() => pick(t)}>{NAMES[t]}</button>)}
          </div>
          <button onClick={() => pick('edge')}>A corner is hidden: use a door frame</button>
          <button onClick={() => pick('measure')}>Measure something</button>
          {spec.kind === 'stick' && photo.ref.length === 2 && <button onClick={() => commit(withPhoto({ ...photo, ref: [...photo.ref].reverse() }))}>Swap the tape ends in this photo</button>}
          {photo.ref.length > 0 && <button onClick={() => { commit(withPhoto({ ...photo, ref: [] })); pick('ref'); }}>Redo the {refName} in this photo</button>}
          <b>What is on the floor</b>
          <span className="pm-ref">
            <select value={refKind} aria-label="What is on the floor" onChange={e => setRefKind(e.target.value as RefKind)}>
              <option value="tape">Tape measure or ruler</option><option value="letter">Letter paper</option><option value="a4">A4 paper</option><option value="rect">Other rectangle</option>
            </select>
            {refInputs}
          </span>
          <label><input type="checkbox" checked={closed} onChange={e => setClosed(e.target.checked)} /> Join the walls into a room</label>
          <label><input type="checkbox" checked={square} onChange={e => setSquare(e.target.checked)} /> Straighten the walls</label>
          <small>{TOUCH ? 'Keep your finger down and slide to place a dot exactly. Use two fingers to zoom.' : 'Hold and slide to place a dot exactly. Scroll to zoom, right-drag to move.'}</small>
        </div>}
      </div>

      <div className="pm-body">
        {photos.length > 0 && <div className="pm-thumbs">
          {photos.map((p, i) => {
            const s = status(p);
            return (
              <div key={p.id} className={'pm-thumb' + (i === cur ? ' active' : '')}>
                <button title={s.text || p.name} onClick={() => { setCur(i); setPending([]); setOpenPost(null); setNote(''); if (p.ref.length < need) setTool('ref'); else if (tool === 'ref') setTool('corner'); }}>
                  <img src={p.img.src} alt={`Photo ${i + 1}`} /><i className={s.level} />
                </button>
                <button className="pm-del" title="Remove this photo" aria-label={`Remove photo ${i + 1}`} onClick={() => removePhoto(p)}><Trash2 size={12} /></button>
              </div>
            );
          })}
          <label className="pm-add" title="Add photos" aria-label="Add photos"><ImagePlus size={20} />{picker}</label>
        </div>}

        <div className="pm-stage">
          {photo ? <>
            <canvas ref={canvasRef} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel}
              onPointerLeave={e => { if (e.pointerType === 'mouse') { drag.current = null; mouse.current = null; redraw(); } }} onWheel={onWheel} onContextMenu={e => e.preventDefault()} />
            <div className="pm-hint">
              <Pic kind={tool === 'ref' && spec.kind === 'rect' ? 'paper' : tool} n={picN} />
              <div className="pm-hint-text">
                <small>{caption}</small>
                <strong>{hint}</strong>
                {note ? <div className="pm-note">{note}</div> : tip && <div className="pm-sub">{st && tool === 'corner' && <i className={st.level} />}{tip}</div>}
              </div>
              <div className="pm-hint-go">
                {tool === 'ref' && photo.ref.length === need && <button className="go" onClick={() => pick('corner')}>Next</button>}
                {tool === 'corner' && openPost != null && <button onClick={() => setOpenPost(null)}>Can’t see it</button>}
                {tool === 'corner' && openPost == null && fullN >= 2 && (todo >= 0
                  ? <button className="go" onClick={() => { setCur(todo); pick(photos[todo].ref.length < need ? 'ref' : 'corner'); }}>Next photo</button>
                  : roomOk ? <button className="go" onClick={() => pick('door')}>Next</button>
                    : <label className="go">Add a photo{picker}</label>)}
                {(tool === 'edge' || tool === 'measure') && <button onClick={() => pick(back)}>Back</button>}
                {tool === 'door' && <button className="go" onClick={() => pick('window')}>{count ? 'Next' : 'No doors'}</button>}
                {tool === 'window' && <button className="go" onClick={() => pick('piece')}>{count ? 'Next' : 'No windows'}</button>}
                {tool === 'piece' && <button className="go" onClick={addToPlan}>Finish</button>}
              </div>
            </div>
          </> : (
            <div className="pm-intro">
              <h2>{another ? 'Measure the next room' : 'Measure your room with photos'}</h2>
              <p className="pm-sub">{another
                ? 'Move the tape into this room. Mark the door you came in by. When you finish, drag this room until its door meets the same door in the last room. It clicks into place.'
                : 'Doing the whole house? Do one room at a time. A hallway counts as a room.'}</p>
              <ol>
                <li><b>Put a tape measure on the floor.</b>
                  <span className="pm-ref">Pull it out to {refInputs} and lock it. Leave it there.</span></li>
                <li><b>Take 2 or 3 photos of the room.</b>
                  <span>Stand in a corner. Get the whole tape and two room corners in each photo, from floor to ceiling.</span></li>
                <li><b>{TAP} the tape and the corners.</b>
                  <span>The app shows you where, one {tap} at a time.</span></li>
              </ol>
              <div className="pm-intro-go">
                <label className="pm-btn primary"><ImagePlus size={16} /> Choose photos{picker}</label>
                <button className="pm-btn" onClick={addSample}>Try a practice room</button>
              </div>
              {note && <div className="pm-note">{note}</div>}
            </div>
          )}
        </div>

        {photo && <div className="pm-side">
          <h3>Your room</h3>
          <PlanPreview plan={plan} closed={closed && ordered.length >= 3} />
          {ordered.length < 2 ? <p className="pm-facts muted">Your room shows up here as you {tap} corners.</p>
            : fullCorner && <p className="pm-facts">Ceiling: {fmt(fit.H)}</p>}
          {guessed && <p className="pm-facts muted">The 4th corner is a guess. If the room is not a rectangle, {tap} that corner in a photo.</p>}
          {tight < 80 && <div className="pm-note">Two corners are only {Math.round(tight)} cm apart. One dot is probably in the wrong spot.</div>}
          {doc.openings.map((o, i) => {
            const m = marks.openings.filter(q => q.kind === o.kind)[doc.openings.slice(0, i).filter(q => q.kind === o.kind).length];
            return (
              <div className="pm-row" key={'o' + i}><span>{o.kind === 'door' ? 'Door' : 'Window'}{m ? ` · ${fmt(len(m.a, m.b))} wide` : ''}{m && heightNote(m.sill, m.top) && <><br />{heightNote(m.sill, m.top)}</>}</span>
                <button title="Remove" aria-label="Remove" onClick={() => commit({ ...doc, openings: doc.openings.filter((_, j) => j !== i) })}><X size={12} /></button></div>
            );
          })}
          {doc.pieces.map((pc, i) => {
            const c = fit.photos.get(pc.photo)?.cam, r = c && pieceAt(c, pc.pts);
            return (
              <div className="pm-row" key={'p' + i}>
                <input value={pc.name} aria-label="Furniture name" onChange={e => setDoc({ ...doc, pieces: doc.pieces.map((q, j) => (j === i ? { ...q, name: e.target.value } : q)) })} />
                <span>{r ? <>{Math.round(len(r.a, r.b))} × {Math.round(Math.abs(r.depth))} cm<br />{(len(r.a, r.b) / 2.54).toFixed(0)}″ × {(Math.abs(r.depth) / 2.54).toFixed(0)}″</> : '—'}</span>
                <button title="Remove" aria-label="Remove" onClick={() => commit({ ...doc, pieces: doc.pieces.filter((_, j) => j !== i) })}><X size={12} /></button>
              </div>
            );
          })}
          <button className="pm-btn primary" disabled={!hasAny} onClick={addToPlan}><Check size={16} /> Add to my floor plan</button>
        </div>}
      </div>
    </div>
  );
}

/** A small drawing of where the next tap goes. */
function Pic({ kind, n }: { kind: ToolId | 'paper'; n: number }) {
  const dots: Record<typeof kind, number[][]> = {
    ref: [[14, 62], [53, 31]], paper: [[16, 54], [56, 62], [66, 38], [30, 32]], corner: [[40, 18], [40, 62]], edge: [[26, 16], [26, 66]],
    door: [[26, 66], [54, 66]], window: [[22, 48], [58, 22]], piece: [[14, 64], [52, 64], [68, 50]], measure: [[18, 62], [62, 44]],
  };
  const art: Record<typeof kind, string> = {
    ref: '', paper: 'M16 54L56 62L66 38L30 32Z',
    corner: 'M40 18V62M40 18L8 6M40 18L72 6M40 62L8 76M40 62L72 76',
    edge: 'M6 66H74M26 66V16H54V66', door: 'M6 66H74M26 66V16H54V66',
    window: 'M6 70H74M22 22H58V48H22ZM40 22V48',
    piece: 'M14 40H52V64H14ZM14 40L30 26H68L52 40M68 26V50L52 64', measure: 'M6 70H74',
  };
  return (
    <svg className="pm-pic" viewBox="0 0 80 80" aria-hidden="true">
      {kind === 'ref' && <><line x1="14" y1="62" x2="53" y2="31" stroke="#f2c230" strokeWidth="7" strokeLinecap="round" /><rect x="50" y="12" width="20" height="20" rx="4" fill="#33312d" transform="rotate(-38 60 22)" /></>}
      <path d={art[kind]} fill={kind === 'paper' ? '#fff' : 'none'} stroke="#33312d" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      {dots[kind].map(([x, y], i) => i <= n && <circle key={i} cx={x} cy={y} r={i === n ? 6 : 4} className={i === n ? 'now' : 'was'} />)}
    </svg>
  );
}

function PlanPreview({ plan, closed }: { plan: ReturnType<typeof buildPlan>; closed: boolean }) {
  const xs = [...plan.pts, ...plan.furniture].map(p => p.x), ys = [...plan.pts, ...plan.furniture].map(p => p.y);
  if (!xs.length) return <div className="pm-preview pm-empty">Nothing marked yet</div>;
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 100) * 1.4;
  const u = span / 260; // one screen pixel in cm
  const path = plan.pts.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ') + (closed ? ' Z' : '');
  return (
    <svg className="pm-preview" viewBox={`${-span / 2} ${-span / 2} ${span} ${span}`}>
      <path d={path} fill={closed ? '#fffdf9' : 'none'} stroke="#3b3a36" strokeWidth={4 * u} strokeLinejoin="round" strokeLinecap="round" />
      {plan.furniture.map((f, i) => (
        <rect key={i} x={f.x} y={f.y} width={f.w} height={f.h} transform={`rotate(${f.rot} ${f.x} ${f.y})`} strokeWidth={u}
          fill={f.path === 'door' ? 'rgba(47,208,140,.35)' : f.path === 'window' ? '#4db5ff' : '#f3ead9'} stroke="#6b5b45" />
      ))}
      {plan.pts.map((p, i) => {
        const q = plan.pts[(i + 1) % plan.pts.length];
        if (plan.pts.length < 2 || (i === plan.pts.length - 1 && !closed)) return null;
        const l = len(p, q) - (closed ? 20 : 0);
        return <text key={i} x={(p.x + q.x) / 2} y={(p.y + q.y) / 2 - 6 * u} fontSize={10 * u} textAnchor="middle" fill="#2b5d4f"
          stroke="#fffdf9" strokeWidth={3 * u} paintOrder="stroke">{Math.round(l)} cm · {feet(l)}</text>;
      })}
    </svg>
  );
}
