import { useEffect, useMemo, useState } from 'react';
import { Printer, X } from 'lucide-react';
import { useStore } from '../store';
import { METER, WALL_THICKNESS, INTERIOR_WALL_THICKNESS } from '../constants';
import { dist } from '../helpers';
import catalog from '../catalog.json';

/* ── Settings ───────────────────────────────────────────── */
const PX = 96; // CSS pixels per inch

interface ScaleOpt { id: string; label: string; short: string; inPerM: number; units: 'imp' | 'met'; }
const SCALES: ScaleOpt[] = [
  { id: 'quarter', label: '¼ inch = 1 foot (best for most rooms)', short: '¼″ = 1′',  inPerM: 0.25 / 0.3048, units: 'imp' },
  { id: 'half',    label: '½ inch = 1 foot (bigger, easier to handle)', short: '½″ = 1′', inPerM: 0.5 / 0.3048,  units: 'imp' },
  { id: 'eighth',  label: '⅛ inch = 1 foot (large homes)',        short: '⅛″ = 1′',  inPerM: 0.125 / 0.3048, units: 'imp' },
  { id: 'm50',     label: '1 : 50 (metric)',                      short: '1 : 50',   inPerM: 2 / 2.54,       units: 'met' },
];
const PAPERS: Record<string, { label: string; w: number; h: number }> = {
  letter: { label: 'Letter (8.5 × 11 in)', w: 8.5, h: 11 },
  a4:     { label: 'A4',                    w: 8.2677, h: 11.6929 },
};

const MARGIN = 0.4 * PX;
const HEAD = 24;
const FOOT = 34;

const FIXED_CATS = new Set(['Wall', 'Structural']); // doors, windows, stairs stay on the plan
const PASTELS = ['#fde2e4', '#dfe7fd', '#e2f0cb', '#fff1c1', '#e8dff5', '#d0f4de', '#fcd5ce'];

const INFO = new Map<string, { name: string; cat: string }>();
catalog.categories.forEach(c => c.items.forEach(it => INFO.set(it.imagePath, { name: it.name, cat: c.name })));
const catColor = (cat: string) => {
  const i = catalog.categories.findIndex(c => c.name === cat);
  return PASTELS[(i < 0 ? 0 : i) % PASTELS.length];
};

/* ── Helpers ────────────────────────────────────────────── */
function fmtLen(m: number, units: 'imp' | 'met'): string {
  if (units === 'met') return `${m.toFixed(2)} m`;
  const totalIn = Math.round(m / 0.0254);
  const ft = Math.floor(totalIn / 12), inch = totalIn % 12;
  if (ft === 0) return `${inch}″`;
  return inch === 0 ? `${ft}′` : `${ft}′ ${inch}″`;
}
const imgUrl = (path: string) => `${import.meta.env.BASE_URL}assets/2d/${path}.svg`;

interface Piece { key: string; path: string; name: string; cat: string; wM: number; hM: number; }

/* ── Page frame ─────────────────────────────────────────── */
interface FrameProps {
  W: number; H: number; title: string; scale: ScaleOpt; children: React.ReactNode;
}
function Frame({ W, H, title, scale, children }: FrameProps) {
  const pxPerM = scale.inPerM * PX;
  const barM = scale.units === 'imp' ? 5 * 0.3048 : 1;
  const barLabel = scale.units === 'imp' ? '5 ft' : '1 m';
  const barLen = barM * pxPerM;
  const yb = H - MARGIN - 4;
  return (
    <div className="cut-page" style={{ width: W, height: H }}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} xmlns="http://www.w3.org/2000/svg" fontFamily="system-ui, sans-serif">
        <text x={MARGIN} y={MARGIN + 11} fontSize="12" fontWeight="600" fill="#333">{title}</text>
        {children}
        {/* footer: scale bar, 1-inch check, how to print */}
        <text x={MARGIN} y={yb - 16} fontSize="8" fill="#666">
          Scale {scale.short} · Print at 100% / “Actual size” (not “fit to page”)
        </text>
        <g stroke="#333" strokeWidth="1" fill="none">
          <path d={`M${MARGIN} ${yb} h${barLen} M${MARGIN} ${yb - 3} v6 M${MARGIN + barLen} ${yb - 3} v6`} />
        </g>
        <text x={MARGIN + barLen + 6} y={yb + 3} fontSize="8" fill="#444">{barLabel}</text>
        <g stroke="#333" strokeWidth="1" fill="none">
          <path d={`M${W - MARGIN - PX} ${yb} h${PX} M${W - MARGIN - PX} ${yb - 3} v6 M${W - MARGIN} ${yb - 3} v6`} />
        </g>
        <text x={W - MARGIN - PX - 6} y={yb + 3} fontSize="8" fill="#444" textAnchor="end">check: this line = 1 inch</text>
      </svg>
    </div>
  );
}

/* ── Main component ─────────────────────────────────────── */
export function CutoutsSheet({ onClose }: { onClose: () => void }) {
  const floors = useStore(s => s.floors);
  const fi = useStore(s => s.fi);
  const floor = floors[fi];

  const placed: Piece[] = useMemo(() => floor.furniture
    .filter(f => f.name || !FIXED_CATS.has(INFO.get(f.path)?.cat ?? '')) // named pieces (measured or from a link) are furniture, whatever sprite they borrow
    .map(f => ({
      key: `p${f.id}`, path: f.path,
      name: f.name ?? INFO.get(f.path)?.name ?? f.path, cat: INFO.get(f.path)?.cat ?? '',
      wM: f.w / METER, hM: f.h / METER,
    })), [floor]);

  const [scaleId, setScaleId] = useState('quarter');
  const [paperId, setPaperId] = useState('letter');
  const [source, setSource] = useState<'plan' | 'catalog'>(placed.length ? 'plan' : 'catalog');
  const [showPlan, setShowPlan] = useState(true);
  const [showCuts, setShowCuts] = useState(true);
  const [zoom, setZoom] = useState(1);

  const scale = SCALES.find(s => s.id === scaleId)!;
  const paper = PAPERS[paperId];
  const W = paper.w * PX;
  const H = (paper.h - 0.03) * PX; // a hair short so printers don't add a blank page
  const pxPerM = scale.inPerM * PX;
  const s = pxPerM / METER; // px per world unit

  // Print only this sheet while it is open
  useEffect(() => {
    document.body.classList.add('printing-cutouts');
    const st = document.createElement('style');
    st.textContent = `@page { size: ${paper.w}in ${paper.h}in; margin: 0 }`;
    document.head.appendChild(st);
    return () => { document.body.classList.remove('printing-cutouts'); st.remove(); };
  }, [paper]);

  useEffect(() => {
    const fn = () => setZoom(Math.min(1, (window.innerWidth - 24) / W));
    fn();
    window.addEventListener('resize', fn);
    return () => window.removeEventListener('resize', fn);
  }, [W]);

  const aw = W - MARGIN * 2;
  const top = MARGIN + HEAD;
  const ah = H - MARGIN - FOOT - top;

  /* Plan pages (tiled if the plan is larger than one sheet) */
  const planPages = useMemo(() => {
    if (!showPlan) return [];
    const fixed = floor.furniture.filter(f => !f.name && FIXED_CATS.has(INFO.get(f.path)?.cat ?? ''));
    if (floor.nodes.length === 0 && fixed.length === 0) return [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const grow = (x: number, y: number, pad = 0) => {
      minX = Math.min(minX, x - pad); minY = Math.min(minY, y - pad);
      maxX = Math.max(maxX, x + pad); maxY = Math.max(maxY, y + pad);
    };
    floor.nodes.forEach(n => grow(n.x, n.y, WALL_THICKNESS));
    fixed.forEach(f => {
      const r = f.rot * Math.PI / 180, c = Math.cos(r), sn = Math.sin(r);
      [[0, 0], [f.w, 0], [0, f.h], [f.w, f.h]].forEach(([dx, dy]) => grow(f.x + dx * c - dy * sn, f.y + dx * sn + dy * c));
    });
    minX -= 10; minY -= 10; maxX += 10; maxY += 10;
    const Pw = (maxX - minX) * s, Ph = (maxY - minY) * s;
    const cols = Math.max(1, Math.ceil(Pw / aw)), rows = Math.max(1, Math.ceil(Ph / ah));

    const content = (
      <>
        {/* 1-foot (or 1-metre) grid to help you line things up */}
        {(() => {
          const step = (scale.units === 'imp' ? 0.3048 : 1) * METER;
          const lines: React.ReactNode[] = [];
          for (let x = Math.ceil(minX / step) * step; x <= maxX; x += step)
            lines.push(<line key={`gx${x}`} x1={x * s} y1={minY * s} x2={x * s} y2={maxY * s} stroke="#ece7e1" strokeWidth="0.6" />);
          for (let y = Math.ceil(minY / step) * step; y <= maxY; y += step)
            lines.push(<line key={`gy${y}`} x1={minX * s} y1={y * s} x2={maxX * s} y2={y * s} stroke="#ece7e1" strokeWidth="0.6" />);
          return lines;
        })()}
        {floor.walls.map(w => {
          const a = floor.nodes.find(n => n.id === w.a), b = floor.nodes.find(n => n.id === w.b);
          if (!a || !b) return null;
          const len = dist(a.x, a.y, b.x, b.y) || 1;
          const t = (w.exterior ? WALL_THICKNESS : INTERIOR_WALL_THICKNESS) / 2;
          const nx = -(b.y - a.y) / len * t, ny = (b.x - a.x) / len * t;
          const pts = [[a.x + nx, a.y + ny], [b.x + nx, b.y + ny], [b.x - nx, b.y - ny], [a.x - nx, a.y - ny]]
            .map(([x, y]) => `${x * s},${y * s}`).join(' ');
          const mx = (a.x + b.x) / 2 * s, my = (a.y + b.y) / 2 * s;
          const label = fmtLen(Math.max(0, len - WALL_THICKNESS) / METER, scale.units);
          return (
            <g key={w.id}>
              <polygon points={pts} fill={w.exterior ? '#c9bcb0' : '#ddd3c9'} stroke="#333" strokeWidth="0.8" />
              {len * s > 60 && (
                <text x={mx + nx * s * 2.2} y={my + ny * s * 2.2 + 3} fontSize="8" fill="#555" textAnchor="middle"
                  stroke="#fff" strokeWidth="2.5" paintOrder="stroke">{label}</text>
              )}
            </g>
          );
        })}
        {fixed.map(f => (
          <g key={f.id} transform={`translate(${f.x * s} ${f.y * s}) rotate(${f.rot})`}>
            <image href={imgUrl(f.path)} width={f.w * s} height={f.h * s} preserveAspectRatio="none" />
          </g>
        ))}
      </>
    );

    const pages: React.ReactNode[] = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const id = `clip-${scaleId}-${paperId}-${r}-${c}`;
      const tx = MARGIN - c * aw - minX * s, ty = top - r * ah - minY * s;
      const tile = cols * rows > 1 ? ` — part ${r * cols + c + 1} of ${cols * rows} (row ${r + 1}, column ${c + 1})` : '';
      const corner = (x: number, y: number, dx: number, dy: number) =>
        <path key={`${x}${y}`} d={`M${x} ${y + dy * 10} V${y} H${x + dx * 10}`} stroke="#999" strokeWidth="0.8" fill="none" />;
      pages.push(
        <Frame key={`plan${r}-${c}`} W={W} H={H} scale={scale} title={`Floor plan${tile}`}>
          <defs><clipPath id={id}><rect x={MARGIN} y={top} width={aw} height={ah} /></clipPath></defs>
          <g clipPath={`url(#${id})`}><g transform={`translate(${tx} ${ty})`}>{content}</g></g>
          {corner(MARGIN, top, 1, 1)}{corner(MARGIN + aw, top, -1, 1)}
          {corner(MARGIN, top + ah, 1, -1)}{corner(MARGIN + aw, top + ah, -1, -1)}
          {cols * rows > 1 && (
            <text x={W - MARGIN} y={MARGIN + 11} fontSize="8" fill="#888" textAnchor="end">Trim to the corner marks, then tape pages edge to edge</text>
          )}
        </Frame>
      );
    }
    return pages;
  }, [floor, showPlan, scale, paperId, scaleId, W, H, aw, ah, top, s]);

  /* Cutout pages */
  const pieces: Piece[] = useMemo(() => {
    if (source === 'plan') return placed;
    const out: Piece[] = [];
    catalog.categories.filter(c => !FIXED_CATS.has(c.name)).forEach(c => c.items.forEach(it =>
      out.push({ key: `c${it.imagePath}${it.name}`, path: it.imagePath, name: it.name, cat: c.name, wM: it.width, hM: it.height })));
    return out;
  }, [source, placed]);

  const cutPages = useMemo(() => {
    if (!showCuts || pieces.length === 0) return [];
    const GAP = 10, LABEL = 24;
    type Pos = { p: Piece; x: number; y: number; w: number; h: number };
    const pages: Pos[][] = [[]];
    let x = 0, y = 0, rowH = 0;
    for (const p of pieces) {
      const w = Math.max(2, p.wM * pxPerM), h = Math.max(2, p.hM * pxPerM);
      const dims = `${fmtLen(p.wM, scale.units)} × ${fmtLen(p.hM, scale.units)}`;
      const cellW = Math.max(w, 4.6 * Math.max(p.name.length, dims.length)) + GAP;
      const cellH = h + LABEL + GAP;
      if (x > 0 && x + cellW > aw) { x = 0; y += rowH; rowH = 0; }
      if (y > 0 && y + cellH > ah) { pages.push([]); x = 0; y = 0; rowH = 0; }
      pages[pages.length - 1].push({ p, x, y, w, h });
      x += cellW; rowH = Math.max(rowH, cellH);
    }
    return pages.map((list, i) => (
      <Frame key={`cut${i}`} W={W} H={H} scale={scale}
        title={`Furniture cutouts — cut along the solid lines${pages.length > 1 ? ` (sheet ${i + 1} of ${pages.length})` : ''}`}>
        <g transform={`translate(${MARGIN} ${top})`}>
          {list.map(({ p, x: px, y: py, w, h }) => (
            <g key={p.key} transform={`translate(${px} ${py})`}>
              <rect width={w} height={h} fill={catColor(p.cat)} />
              <image href={imgUrl(p.path)} width={w} height={h} preserveAspectRatio="none" />
              <rect width={w} height={h} fill="none" stroke="#222" strokeWidth="0.9" />
              <text y={h + 10} fontSize="8" fill="#222" fontWeight="600">{p.name}</text>
              <text y={h + 20} fontSize="7.5" fill="#666">{fmtLen(p.wM, scale.units)} × {fmtLen(p.hM, scale.units)}</text>
            </g>
          ))}
        </g>
      </Frame>
    ));
  }, [showCuts, pieces, pxPerM, scale, aw, ah, top, W, H]);

  const total = planPages.length + cutPages.length;

  return (
    <div className="cutouts-overlay">
      <div className="cutouts-bar">
        <strong>Print cutouts</strong>
        <label>Scale
          <select value={scaleId} onChange={e => setScaleId(e.target.value)}>
            {SCALES.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </label>
        <label>Paper
          <select value={paperId} onChange={e => setPaperId(e.target.value)}>
            {Object.entries(PAPERS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </label>
        <label className="cb"><input type="checkbox" checked={showPlan} onChange={e => setShowPlan(e.target.checked)} /> Floor plan pages</label>
        <label className="cb"><input type="checkbox" checked={showCuts} onChange={e => setShowCuts(e.target.checked)} /> Furniture cutouts</label>
        {showCuts && (
          <label>Cutouts of
            <select value={source} onChange={e => setSource(e.target.value as 'plan' | 'catalog')}>
              <option value="plan">Furniture in my plan ({placed.length})</option>
              <option value="catalog">Every item in the catalog</option>
            </select>
          </label>
        )}
        <span className="grow" />
        <span className="cut-count">{total} {total === 1 ? 'page' : 'pages'}</span>
        <button className="cut-print" disabled={total === 0} onClick={() => window.print()}><Printer size={16} /> Print</button>
        <button className="cut-close" title="Close" onClick={onClose}><X size={18} /></button>
      </div>
      <p className="cut-hint">
        When the print window opens, choose <b>Scale: 100%</b> (or “Actual size”). Then measure the “1 inch” line on a page to be sure.
        Move the cut pieces around the printed plan; doors, windows and stairs are already drawn on it.
      </p>
      {total === 0 && <p className="cut-hint">Nothing to print yet. Draw some walls or add furniture, or switch on “Every item in the catalog”.</p>}
      <div className="cut-preview" style={{ zoom }}>
        {planPages}
        {cutPages}
      </div>
    </div>
  );
}
