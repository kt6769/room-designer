// Sketch first: draw the house roughly with a finger, tap in doors and windows, then type one tape-measure number at a time.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Undo2, X, Check, ArrowLeft, ArrowRight } from 'lucide-react';
import { useStore } from '../store';
import { beside } from '../measure/rooms';
import { strokeRoom, nearestEdge, openingShape, questions, sketchPlan, wallsSaved, type Sketch as Doc, type Answers } from '../measure/sketch';
import { screenMid, showAll } from './fit';

type P = { x: number; y: number };
type View = { s: number; ox: number; oy: number };
type Step = 'draw' | 'doors' | 'ask';
const TOUCH = matchMedia('(pointer: coarse)').matches;
const EMPTY: Doc = { rooms: [], openings: [] };
const KEY = 'rd-sketch';
const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } })();
const dist = (a: P, b: P) => Math.hypot(b.x - a.x, b.y - a.y);
const eighth = (v: number) => Math.round(v * 8) / 8;

export function Sketch({ open, onClose }: { open: boolean; onClose(): void }) {
  const [doc, setDoc] = useState<Doc>(saved?.doc ?? EMPTY);
  const [history, setHistory] = useState<Doc[]>([]);
  const [ans, setAns] = useState<Answers>(saved?.ans ?? {});
  const [placed, setPlaced] = useState<number | null>(saved?.placed ?? null); // the house already on the plan, replaced when the sketch is put there again
  const [step, setStep] = useState<Step>('draw');
  const [kind, setKind] = useState<'door' | 'window'>('door');
  const [qi, setQi] = useState(0);
  const [inch, setInch] = useState(navigator.language === 'en-US');
  const [typed, setTyped] = useState({ a: '', b: '' }); // feet + inches, or cm in `a`
  const ink = useRef<P[] | null>(null); // the line under the finger; a ref, as several moves can arrive between two redraws
  const [, redraw] = useState(0);
  const setStroke = (v: P[] | null) => { ink.current = v; redraw(n => n + 1); };
  const stroke = ink.current;
  const [view, setView] = useState<View>({ s: 1, ox: 0, oy: 0 });
  const [note, setNote] = useState('');
  const [sure, setSure] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  const fingers = useRef(new Map<number, P>());
  const pinch = useRef<{ d: number; mx: number; my: number; v: View } | null>(null);
  const down = useRef<P | null>(null);

  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify({ doc, ans, placed })); } catch { /* private mode: the sketch just is not kept */ } }, [doc, ans, placed]);

  const qs = useMemo(() => questions(doc), [doc]);
  const q = step === 'ask' ? qs[qi] : undefined;
  const reach = (px: number) => px / view.s; // screen px → sketch px, so a finger is the same size at any zoom

  function fit(part = 1) { // show the whole sketch, in the top `part` of the space (the keyboard covers the rest)
    const r = svg.current?.getBoundingClientRect(), all = doc.rooms.flatMap(m => m.pts);
    if (!r || !all.length) return;
    const xs = all.map(p => p.x), ys = all.map(p => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const s = Math.min((r.width - 70) / (x1 - x0), (r.height * part - 70) / (y1 - y0), 3);
    setView({ s, ox: r.width / 2 - s * (x0 + x1) / 2, oy: r.height * part / 2 - s * (y0 + y1) / 2 });
  }
  useEffect(() => { if (open) fit(step === 'ask' && TOUCH ? 0.5 : 1); }, [open, step]); // eslint-disable-line react-hooks/exhaustive-deps

  // What is typed for the question on screen, as cm. NaN when it is not a usable number.
  const cm = inch ? ((+typed.a || 0) * 12 + (+typed.b || 0)) * 2.54 : +typed.a;
  const usable = (typed.a + typed.b).trim() !== '' && Number.isFinite(cm) && (cm > 0 || (cm === 0 && !!q?.optional));
  function show(i: number) { // put question i on screen, with its old answer if it has one
    const v = ans[qs[i]?.key];
    setTyped(!(v >= 0) ? { a: '', b: '' } : inch ? { a: String(Math.floor(eighth(v / 2.54) / 12)), b: String(eighth(v / 2.54) % 12) } : { a: String(Math.round(v * 10) / 10), b: '' });
    setQi(i);
  }
  function answer(v?: number) { // no number: could not measure it, or skipped
    if (!q) return;
    setAns({ ...ans, [q.key]: v ?? -1 });
    show(qi + 1);
  }

  const commit = (next: Doc) => { setHistory([...history, doc]); setDoc(next); setNote(''); };
  const undo = () => { if (history.length) { setDoc(history[history.length - 1]); setHistory(history.slice(0, -1)); setNote(''); } };

  function at(e: React.PointerEvent): P {
    const r = svg.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left - view.ox) / view.s, y: (e.clientY - r.top - view.oy) / view.s };
  }
  function twoFingers() {
    const [a, b] = [...fingers.current.values()], r = svg.current!.getBoundingClientRect();
    return { d: Math.max(1, dist(a, b)), mx: (a.x + b.x) / 2 - r.left, my: (a.y + b.y) / 2 - r.top };
  }
  function onDown(e: React.PointerEvent) {
    try { svg.current!.setPointerCapture(e.pointerId); } catch { /* a pointer that is already gone */ }
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.current.size === 2) { pinch.current = { ...twoFingers(), v: view }; setStroke(null); down.current = null; return; }
    down.current = { x: e.clientX, y: e.clientY };
    if (step === 'draw') setStroke([at(e)]);
  }
  function onMove(e: React.PointerEvent) {
    if (!fingers.current.has(e.pointerId)) return;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = pinch.current;
    if (p && fingers.current.size === 2) {
      const n = twoFingers(), s = Math.max(0.3, Math.min(6, p.v.s * n.d / p.d));
      setView({ s, ox: n.mx - (p.mx - p.v.ox) * s / p.v.s, oy: n.my - (p.my - p.v.oy) * s / p.v.s });
    } else if (ink.current && !p) setStroke([...ink.current, at(e)]);
  }
  function onUp(e: React.PointerEvent) {
    fingers.current.delete(e.pointerId);
    if (pinch.current) { if (!fingers.current.size) pinch.current = null; return; } // lifting after a zoom must not draw or tap
    const from = down.current;
    down.current = null;
    if (step === 'draw' && ink.current) {
      const room = strokeRoom(ink.current, doc.rooms, reach(18));
      setStroke(null);
      if (room) commit({ ...doc, rooms: [...doc.rooms, room] });
      else setNote('Too small to be a room. Draw it bigger.');
    } else if (step === 'doors' && from && dist(from, { x: e.clientX, y: e.clientY }) < 12) tap(at(e));
  }
  function tap(p: P) {
    const i = doc.openings.findIndex(o => { const g = openingShape(doc, o, reach(16)); return dist(p, { x: (g.p1.x + g.p2.x) / 2, y: (g.p1.y + g.p2.y) / 2 }) < reach(30); });
    if (i >= 0) { // tapping a door again turns it: hinge on the other side, then opening the other way
      if (doc.openings[i].kind === 'door') commit({ ...doc, openings: doc.openings.map((o, k) => (k === i ? { ...o, turn: (o.turn + 1) % 4 } : o)) });
      return;
    }
    const hit = nearestEdge(doc, p, reach(48));
    if (!hit) return setNote('Tap right on a wall.');
    commit({ ...doc, openings: [...doc.openings, { id: Math.max(0, ...doc.openings.map(o => o.id)) + 1, kind, ...hit, turn: 0 }] });
  }

  function toPlan() {
    const plan = sketchPlan(doc, ans), st = useStore.getState(), f = st.floors[st.fi], { sx, sy } = screenMid();
    // Put again after a fix, the house stays where it was. A new one lands mid-screen, or beside what is already there.
    const old = placed == null ? [] : f.nodes.filter(n => n.room === placed), ox = old.map(n => n.x), oy = old.map(n => n.y);
    const c = old.length ? { x: (Math.min(...ox) + Math.max(...ox)) / 2, y: (Math.min(...oy) + Math.max(...oy)) / 2 }
      : beside(f, plan.pts, { x: (sx - st.stageX) / st.stageScale, y: (sy - st.stageY) / st.stageScale });
    setPlaced(st.importPlan(plan.pts, plan.edges, plan.furniture, c.x, c.y, placed ?? undefined));
    showAll();
    onClose();
  }
  function startOver() {
    if (!sure) return setSure(true); // asked on the button itself: pop-up questions do not show inside every host page
    setSure(false);
    setDoc(EMPTY); setHistory([]); setAns({}); setPlaced(null); setStep('draw'); setQi(0); setView({ s: 1, ox: 0, oy: 0 });
  }

  if (!open) return null;
  const u = 1 / view.s, preview = stroke && stroke.length > 2 ? strokeRoom(stroke, doc.rooms, reach(18)) : null;
  const path = (pts: P[]) => pts.map(p => `${p.x},${p.y}`).join(' ');
  const done = step === 'ask' && qi >= qs.length, more = wallsSaved(doc);
  const label = (v: number) => (inch ? `${Math.floor(eighth(v / 2.54) / 12)}′ ${eighth(v / 2.54) % 12}″` : `${Math.round(v)} cm`);

  return (
    <div className="pm-overlay sk">
      <div className="pm-bar">
        <span className="pm-title">Sketch</span>
        <span className="pm-grow" />
        {step !== 'ask' && <button className="pm-btn" onClick={undo} disabled={!history.length}><Undo2 size={16} /> Undo</button>}
        {doc.rooms.length > 0 && step === 'draw' && <button className="pm-btn" onClick={startOver} onBlur={() => setSure(false)}>{sure ? 'Tap again to erase' : 'Start over'}</button>}
        <button className="pm-btn icon" title="Close" aria-label="Close" onClick={onClose}><X size={16} /></button>
      </div>

      <div className="sk-card">
        {step === 'draw' && <>
          <small>Step 1 of 3</small>
          <strong>{doc.rooms.length ? 'Draw the next room right beside it.' : 'Draw a room with your finger.'}</strong>
          <span>{doc.rooms.length ? 'Rooms that touch snap together. A hallway counts as a room.' : 'Go round its walls and it keeps its shape, so an L-shaped room works too. For a plain box you can just drag from corner to corner. It does not have to be neat.'}</span>
          <div className="sk-go">
            <button className="go" disabled={!doc.rooms.length} onClick={() => setStep('doors')}>All rooms drawn <ArrowRight size={16} /></button>
          </div>
        </>}
        {step === 'doors' && <>
          <small>Step 2 of 3</small>
          <strong>Tap a wall where there is a {kind}.</strong>
          <span>{kind === 'door' ? 'Tap a door again to turn it the other way.' : 'Anywhere along that wall is fine. You type the exact place next.'}</span>
          <div className="sk-go">
            <button className={kind === 'door' ? 'on' : ''} aria-pressed={kind === 'door'} onClick={() => setKind('door')}>Door</button>
            <button className={kind === 'window' ? 'on' : ''} aria-pressed={kind === 'window'} onClick={() => setKind('window')}>Window</button>
            <span className="pm-grow" />
            <button aria-label="Back to drawing rooms" onClick={() => setStep('draw')}><ArrowLeft size={16} /></button>
            <button className="go" onClick={() => { setStep('ask'); const i = qs.findIndex(x => ans[x.key] === undefined); show(i < 0 ? qs.length : i); }}>Next <ArrowRight size={16} /></button>
          </div>
        </>}
        {q && <form onSubmit={e => { e.preventDefault(); if (usable) answer(cm); }}>
          <small>Room {q.room + 1} of {doc.rooms.length} · number {qi + 1} of {qs.length}</small>
          <strong>{q.text}</strong>
          <span>{q.how}</span>
          <div className="sk-num" key={q.key + inch}>
            {inch ? <>
              <label><input autoFocus inputMode="numeric" value={typed.a} onChange={e => setTyped({ ...typed, a: e.target.value })} aria-label="Feet" /> ft</label>
              <label><input inputMode="decimal" value={typed.b} onChange={e => setTyped({ ...typed, b: e.target.value })} aria-label="Inches" /> in</label>
            </> : <label><input autoFocus inputMode="decimal" value={typed.a} onChange={e => setTyped({ ...typed, a: e.target.value })} aria-label="Centimetres" /> cm</label>}
            <button type="button" className="link" onClick={() => { setInch(!inch); setTyped({ a: '', b: '' }); }}>{inch ? 'Use cm' : 'Use feet'}</button>
          </div>
          <div className="sk-go">
            <button type="button" aria-label="Back" onClick={() => (qi ? show(qi - 1) : setStep('doors'))}><ArrowLeft size={16} /></button>
            <button type="button" onClick={() => answer()}>{q.optional ? 'Skip' : 'Can’t measure it'}</button>
            <span className="pm-grow" />
            <button className="go" disabled={!usable}>Next <ArrowRight size={16} /></button>
          </div>
        </form>}
        {done && <>
          <small>Done</small>
          <strong>That is every number.</strong>
          <span>{more > 0 ? `You measured ${qs.length} things. The app worked out ${more} other wall${more === 1 ? '' : 's'} for you.` : 'Your house is ready.'}</span>
          <div className="sk-go">
            <button aria-label="Back" onClick={() => (qs.length ? show(qs.length - 1) : setStep('doors'))}><ArrowLeft size={16} /></button>
            <span className="pm-grow" />
            <button className="go" onClick={toPlan}><Check size={16} /> {placed == null ? 'Put it on my floor plan' : 'Update my floor plan'}</button>
          </div>
        </>}
        {note && <div className="pm-note">{note}</div>}
      </div>

      <svg ref={svg} className="sk-pad" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <g transform={`translate(${view.ox} ${view.oy}) scale(${view.s})`}>
          {doc.rooms.map((r, i) => <polygon key={i} className={q?.room === i ? 'room now' : 'room'} points={path(r.pts)} strokeWidth={6 * u} />)}
          {step === 'ask' && doc.rooms.map((r, i) => { // room numbers, so "Room 2" on the card can be found on the drawing
            const xs = r.pts.map(p => p.x), ys = r.pts.map(p => p.y), top = Math.min(...ys), row = r.pts.filter(p => p.y === top).map(p => p.x);
            return <text key={i} className={q?.room === i ? 'num now' : 'num'} x={Math.min(...row) + 14 * u} y={top + 22 * u} fontSize={13 * u}>Room {i + 1}</text>;
          })}
          {doc.openings.map(o => {
            const g = openingShape(doc, o, 16 * u), w = 32 * u, l = dist(g.inside, { x: (g.p1.x + g.p2.x) / 2, y: (g.p1.y + g.p2.y) / 2 }) || 1;
            const tip = { x: g.hinge.x + (g.inside.x - (g.p1.x + g.p2.x) / 2) / l * w, y: g.hinge.y + (g.inside.y - (g.p1.y + g.p2.y) / 2) / l * w };
            const cw = (tip.x - g.hinge.x) * (g.other.y - g.hinge.y) - (tip.y - g.hinge.y) * (g.other.x - g.hinge.x) > 0 ? 1 : 0;
            return <g key={o.id} className={o.kind}>
              <line className="gap" x1={g.p1.x} y1={g.p1.y} x2={g.p2.x} y2={g.p2.y} strokeWidth={8 * u} />
              {o.kind === 'door'
                ? <path d={`M${g.hinge.x} ${g.hinge.y}L${tip.x} ${tip.y}A${w} ${w} 0 0 ${cw} ${g.other.x} ${g.other.y}`} strokeWidth={2.5 * u} />
                : <line x1={g.p1.x} y1={g.p1.y} x2={g.p2.x} y2={g.p2.y} strokeWidth={3 * u} />}
            </g>;
          })}
          {step === 'ask' && qs.map((x, i) => (ans[x.key] > 0 && i !== qi && /^[xy]/.test(x.key)
            ? <text key={x.key} className="len" x={(x.a.x + x.b.x) / 2} y={(x.a.y + x.b.y) / 2} fontSize={12 * u} strokeWidth={3 * u} dy={4 * u}>{label(ans[x.key])}</text> : null))}
          {q && <g className="ask">
            <line x1={q.a.x} y1={q.a.y} x2={q.b.x} y2={q.b.y} strokeWidth={9 * u} />
            <circle cx={q.a.x} cy={q.a.y} r={7 * u} /><circle cx={q.b.x} cy={q.b.y} r={7 * u} />
          </g>}
          {stroke && <polyline className="ink" points={path(stroke)} strokeWidth={3 * u} />}
          {preview && <polygon className="ghost" points={path(preview.pts)} strokeWidth={3 * u} strokeDasharray={`${8 * u} ${6 * u}`} />}
        </g>
      </svg>
    </div>
  );
}
