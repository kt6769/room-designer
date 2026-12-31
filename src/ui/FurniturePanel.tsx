import { useState, useCallback, useEffect } from 'react';
import { Sofa, X } from 'lucide-react';
import { useStore } from '../store';
import catalog from '../catalog.json';
import type { CatalogItem, FurnitureItem } from '../types';
import { parseDims, type Dims } from '../dims';
import { INCH, size } from '../units';

// Plain outlines at a usual size (cm), meant to be resized to the real piece.
const QUICK: [string, number, number, Dims['shape']][] = [
  ['Chair', 50, 50, 'rect'], ['Armchair', 90, 90, 'rect'], ['Footstool', 60, 45, 'rect'], ['Round stool', 45, 45, 'round'],
  ['Couch', 215, 95, 'rect'], ['L couch', 280, 215, 'L'], ['Table', 150, 90, 'rect'], ['Round table', 120, 120, 'round'],
];

const TOOLBAR_W = 80;
const PANEL_W   = 260;

function useIsMobile() {
  const [mobile, setMobile] = useState(window.innerWidth < 768);
  useState(() => {
    const fn = () => setMobile(window.innerWidth < 768);
    window.addEventListener('resize', fn);
    return () => window.removeEventListener('resize', fn);
  });
  return mobile;
}

export function FurniturePanel() {
  const [catIndex, setCatIndex] = useState(0);
  const [mobileOpen, setMobileOpen] = useState(false);
  const isMobile = useIsMobile();
  useEffect(() => { // the phone's bottom bar opens this panel
    const show = () => setMobileOpen(true);
    window.addEventListener('rd-furniture', show);
    return () => window.removeEventListener('rd-furniture', show);
  }, []);
  const addFurniture = useStore(s => s.addFurniture);
  const stageX     = useStore(s => s.stageX);
  const stageY     = useStore(s => s.stageY);
  const stageScale = useStore(s => s.stageScale);
  const visibleCats = catalog.categories.map(c => c.name === 'Wall' ? { ...c, name: 'Openings' } : c);
  const current = visibleCats[catIndex];

  const addItem = useCallback((item: CatalogItem, extra?: Partial<FurnitureItem>) => {
    const tbW = isMobile ? 0 : TOOLBAR_W;
    const pW  = isMobile ? 0 : PANEL_W;
    const cx = (-stageX + tbW + (window.innerWidth - tbW - pW) / 2) / stageScale;
    const barH = isMobile ? 56 : 0;
    const cy = (-stageY + (window.innerHeight - barH) / 2) / stageScale;
    const x = cx + (Math.random() - 0.5) * 60;
    const y = cy + (Math.random() - 0.5) * 60;
    useStore.getState().select(addFurniture(item, x, y, extra)); // selected at once, so its size boxes are right there
    if (isMobile) setMobileOpen(false);
  }, [isMobile, stageX, stageY, stageScale, addFurniture]);

  return (
    <>
      {/* Mobile toggle button */}
      <button
        className={'mobile-panel-toggle' + (mobileOpen ? ' active' : '')}
        onClick={() => setMobileOpen(o => !o)}
      >
        {mobileOpen ? <X size={20} /> : <Sofa size={20} />}
      </button>

      {/* Backdrop on mobile when open */}
      {isMobile && mobileOpen && (
        <div className="mobile-backdrop" onClick={() => setMobileOpen(false)} />
      )}

      <div className={'furniture-panel' + (isMobile && !mobileOpen ? ' mobile-closed' : '')}>
        <LinkImport onAdd={(name, w, d, shape, tall) =>
          addItem({ name, imagePath: 'generic-object', width: w / 100, height: d / 100, zIndex: 100 }, { name, shape, tall })} />
        <div className="quick">
          <span>Or tap a plain shape, then set its size:</span>
          {QUICK.map(([name, w, d, shape]) => (
            <button key={name} onClick={() => addItem({ name, imagePath: 'generic-object', width: w / 100, height: d / 100, zIndex: 100 }, { name, shape })}>{name}</button>
          ))}
        </div>
        <div className="panel-row">
        <div className="cat-list">
          {visibleCats.map((c, i) => (
            <button
              key={c.name}
              className={'cat-list-btn' + (i === catIndex ? ' active' : '')}
              onClick={() => setCatIndex(i)}
            >
              {c.name}
            </button>
          ))}
        </div>
        <div className="items-grid">
          {current.items.map(item => (
            <button key={item.name} className="furniture-item" onClick={() => addItem(item as unknown as CatalogItem)}>
              <img src={`${import.meta.env.BASE_URL}assets/2d/${item.imagePath}.svg`} alt={item.name} />
              <span>{item.name}</span>
            </button>
          ))}
        </div>
        </div>
      </div>
    </>
  );
}

interface Draft { name: string; w: string; d: string; h?: number; unit: number; shape: Dims['shape']; found: string; image: string }

/** Paste a product link (or its size text) → a correctly sized piece to drop into the room. */
function LinkImport({ onAdd }: { onAdd: (name: string, wCm: number, dCm: number, shape: Dims['shape'], tall?: number) => void }) {
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);

  async function find() {
    const v = input.trim();
    if (!v) return;
    setMsg('');
    let title = '', text = v, image = '';
    if (/^https?:\/\/\S+$/i.test(v)) {
      setBusy(true);
      let err = 'Could not open that link.';
      const page = await fetch('/api/page?url=' + encodeURIComponent(v))
        .then(async r => { const j = await r.json(); if (!r.ok) { err = j.error ?? err; return null; } return j; })
        .catch(() => null);
      setBusy(false);
      if (!page) { setMsg(err + ' Copy the size text from the product page and paste that here instead.'); return; }
      title = page.title; image = /^https?:\/\//.test(page.image) ? page.image : ''; text = page.title + ' . ' + page.text;
    }
    const dm = parseDims(text, title || v);
    // Typed with no unit at all: inches in the US, cm elsewhere (the reader takes bare numbers as inches).
    const typed = !title, bare = typed && !INCH && !/["']|\b(?:in|inch|inches|ft|feet|foot|cm|mm|m|meters?)\b/i.test(v);
    if (bare) for (const k of ['w', 'd', 'h'] as const) if (dm[k] !== undefined) dm[k] = dm[k]! / 2.54;
    const unit = bare || /cm|mm/i.test(dm.found) ? 1 : 2.54;
    const name = title.slice(0, 60) || v.match(/^[^\d:]{3,50}/)?.[0].replace(/[\s,]*\b(?:that is|that's|which is|is|about|around|overall|dimensions?|measures?|size|width|depth|height|length|diameter)\W*$/i, '').trim() || 'New piece';
    if (typed && dm.w !== undefined && dm.d !== undefined) { // a typed piece with its size goes straight into the room
      onAdd(name, dm.w, dm.d, dm.shape, dm.h);
      setInput(''); setMsg(`Added: ${name}, ${size(dm.w)} × ${size(dm.d)}. Drag it into place.`);
      return;
    }
    const show = (cm?: number) => cm === undefined ? '' : String(Math.round(cm / unit * 10) / 10);
    setDraft({ name, w: show(dm.w), d: show(dm.d), h: dm.h, unit, shape: dm.shape, found: dm.found, image });
    if (dm.w === undefined || dm.d === undefined) setMsg('Could not find the full size — type in what is missing.');
  }

  const set = (c: Partial<Draft>) => setDraft(d => d && { ...d, ...c });
  const ok = draft && +draft.w > 0 && +draft.d > 0;

  return (
    <div className="link-import">
      {!draft && <>
        <textarea rows={2} value={input} placeholder={INCH ? 'Type a piece and its size, like: L shaped couch 110 wide by 85 deep by 34 tall' : 'Type a piece and its size, like: L shaped couch 280 wide by 215 deep by 86 tall'}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); find(); } }} />
        <button onClick={find} disabled={busy || !input.trim()}>{busy ? 'Reading page…' : 'Add'}</button>
      </>}
      {draft && <>
        {draft.image && <img src={draft.image} alt="" referrerPolicy="no-referrer" />}
        <input value={draft.name} onChange={e => set({ name: e.target.value })} aria-label="Name" />
        <div className="link-row">
          <label>W <input type="number" min={0} value={draft.w} onChange={e => set({ w: e.target.value })} /></label>
          <label>D <input type="number" min={0} value={draft.d} onChange={e => set({ d: e.target.value })} /></label>
          <select value={draft.unit} aria-label="Unit" onChange={e => set({ unit: +e.target.value })}>
            <option value={2.54}>in</option><option value={1}>cm</option>
          </select>
        </div>
        <div className="link-row">
          <label>Shape <select value={draft.shape} onChange={e => set({ shape: e.target.value as Dims['shape'] })}>
            <option value="rect">Rectangle</option><option value="round">Round</option><option value="L">L-shape</option>
          </select></label>
        </div>
        {draft.found && <p className="link-note">Found: {draft.found.slice(0, 90)}{draft.h ? ` · height ${Math.round(draft.h / draft.unit * 10) / 10} ${draft.unit === 1 ? 'cm' : 'in'}` : ''}</p>}
        <div className="link-row">
          <button disabled={!ok} onClick={() => { onAdd(draft.name || 'New piece', +draft.w * draft.unit, +draft.d * draft.unit, draft.shape, draft.h); setDraft(null); setInput(''); setMsg(''); }}>Add to room</button>
          <button className="plain" onClick={() => { setDraft(null); setMsg(''); }}>Cancel</button>
        </div>
      </>}
      {msg && <p className="link-note warn">{msg}</p>}
    </div>
  );
}
