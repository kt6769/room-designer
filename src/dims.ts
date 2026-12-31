// Pulls furniture size and shape out of product-page text. Sizes come back in cm.
//
// How it works, in short:
//  1. normalise() tidies the many ways shops write inches, feet, fractions and "x".
//  2. Every "84 in W" / "Width: 84 in" becomes a labelled token. Tokens that describe a part
//     (seat, arm, drawer, package …) are marked and never used.
//  3. Tokens that sit close together form a group = one description of one thing.
//     Bare "84 x 36 x 32 in" runs are groups too (order taken from a "W x D x H" header if any).
//  4. Groups are scored (how complete, "Overall" nearby, package/box nearby …) and the best wins.
//     Nothing convincing → nothing returned: a missing size is better than a wrong one.
// pageInfo() adds text found in the page's embedded data (JSON-LD, app state) after DATA_MARK;
// it is only trusted when it is explicit (has units) and the visible text has nothing as good.

export interface Dims { w?: number; d?: number; h?: number; shape: 'rect' | 'round' | 'L'; found: string }

type Kind = 'w' | 'd' | 'h' | 'len' | 'dia';
const DATA_MARK = ' ⟦data⟧ ';
const CM: Record<string, number> = { '"': 2.54, in: 2.54, inch: 2.54, inches: 2.54, cm: 1, mm: 0.1, ft: 30.48, feet: 30.48, foot: 30.48, "'": 30.48, m: 100, meter: 100, meters: 100 };
const KIND: Record<string, Kind> = {
  w: 'w', width: 'w', wide: 'w', d: 'd', depth: 'd', deep: 'd', h: 'h', height: 'h', high: 'h', tall: 'h',
  l: 'len', length: 'len', long: 'len', dia: 'dia', diam: 'dia', diameter: 'dia',
};
const NUM = String.raw`(\d+(?:\.\d+)?)`;
const UN = String.raw`("|'|inch(?:es)?\b|in\b\.?|cm\b|mm\b|ft\b\.?|feet\b|foot\b|meters?\b|m\b)?`;
// A measure: number, optional range ("54.5"-57.5"", the larger end is used), optional unit. Groups: n, n2, unit.
const MEAS = String.raw`${NUM}(?:\s*(?:"|in\b\.?|inch(?:es)?\b)?\s*(?:-|to)\s*(\d+(?:\.\d+)?))?\s*-?\s*${UN}`;
const LAB = 'width|wide|depth|deep|height|high|tall|length|long|diameter|diam|dia|w|d|h|l';
// A number that is followed by one of these is not a size.
const NOT_SIZE = String.raw`(?!\s*(?:lbs?\b|pounds?\b|kgs?\b|oz\b|%|pcs\b|pieces?\b|drawers?\b|seats?\b|sq\b|years?\b|days?\b))`;
// Words that say "this is the size of a part, not of the whole thing" when they lead up to a size…
const PART_LEAD = /(?<![\w-])(?<!\d )(?:seats?|sit|arms?|armrests?|legs?|back|backrest|shel(?:f|ves)|drawers?|packag\w*|box(?:es)?|carton|(?<!free )shipping\b(?! (?:&|and) )|interior|inside|inner|clearance|cushions?|doors?|opening|mattress|ottoman|pillows?|between|floor to|headboard|footboard|pedestal|apron|chaise|lea(?:f|ves)|pile|min\.?|minimum|cubb\w+|compartments?|baskets?|casters?|wheels?|handles?|under\w*)\b/i;
// …and words that say so when they sit right in front of "width"/"height" ("Bed width", "Frame height").
const PART_PREFIX = /(?:bed|frame|top|base|rail|slat|step)\s*$/i;
const STRONG = /overall|general dim|assembled|product dim|item dim|furniture dim/i;
const WEAK = /dimension|measurement|size|specification/i;
const PACKED = /packag|(?<!free )\bshipping\b(?! (?:&|and) )|carton|\bbox(?:es|ed)?\b|parcel/i;

function normalise(t: string): string {
  return t
    .replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\u00a0/g, ' ')
    .replace(/[’′‘`´]|&#39;|&#x27;/g, "'").replace(/[”″“„]|''|&quot;|&#34;/g, '"')
    .replace(/[×✕✖]/g, 'x').replace(/[–—−]/g, '-')
    .replace(/(\d)\s*½/g, '$1.5').replace(/(\d)\s*¼/g, '$1.25').replace(/(\d)\s*¾/g, '$1.75')
    .replace(/(\d)\s*⅛/g, '$1.125').replace(/(\d)\s*⅜/g, '$1.375').replace(/(\d)\s*⅝/g, '$1.625').replace(/(\d)\s*⅞/g, '$1.875')
    .replace(/½/g, '0.5').replace(/¼/g, '0.25').replace(/¾/g, '0.75')
    .replace(/(\d+)[\s-]+(\d+)\/(\d+)/g, (_, a, b, c) => String(+a + +b / +c))
    .replace(/(?<![\d/.])(\d)\/(\d{1,2})(?![\d/])/g, (_, a, b) => String(+a / +b))
    // 5' 11" and 5 ft. 11 in. → 71"
    .replace(/(\d+)\s*(?:'|ft\b\.?|feet\b|foot\b)\s*-?\s*(\d+(?:\.\d+)?)\s*(?:"|inch(?:es)?\b|in\b\.?)/gi, (_, a, b) => `${+(+a * 12 + +b).toFixed(3)}"`)
    // 84" (213 cm), 84 in / 213 cm → keep the first
    .replace(/(\d\s*(?:"|'|inch(?:es)?\b|in\b\.?|cm\b|mm\b))\s*(?:[(\[]|\/)\s*\d+(?:\.\d+)?\s*(?:"|'|inch(?:es)?\b|in\b\.?|cm\b|mm\b|m\b)\s*[)\]]?/gi, '$1')
    .replace(/\s+/g, ' ');
}

const unitOf = (u?: string) => u ? CM[u.toLowerCase().replace('.', '')] : undefined;
const compact = (s: string) => s.replace(/\s+/g, '').toLowerCase();

type Tok = { at: number; end: number; kind: Kind; n: number; unit?: number; type: 'A' | 'B'; colon: boolean; single: boolean; part: boolean };
type Group = { at: number; end: number; vals: { kind: Kind; cm: number }[]; score: number; hasUnit: boolean; headed: boolean };

/** Every believable description of a size in one stretch of text, each with a score. */
function groupsIn(text: string, title: string, data: boolean): Group[] {
  const cands: Tok[] = [];
  // A: 84"W, 36 in. deep, 32 cm (H), 80 inches [W], 35 inches in diameter
  for (const m of text.matchAll(new RegExp(`(?<![a-wyz\\d.])(?<![a-z\\d]-)${MEAS}(?:\\s+in(?=\\s+(?:width|depth|height|length|diameter)))?\\s*-?\\s*[(\\[]?\\s*(${LAB})\\s*[)\\]]?(?![a-z\\d])`, 'gi'))) {
    const lab = m[4].toLowerCase(), single = lab.length === 1 || lab === 'dia' || lab === 'diam';
    if (!single && !m[3] && text.length >= 200) continue; // on a page "3 width" is not a size; "3 in wide" is. A line someone typed ("100 wide") is.
    cands.push({ type: 'A', at: m.index, end: m.index + m[0].length, kind: KIND[lab], n: Math.max(+m[1], +(m[2] ?? 0)), unit: unitOf(m[3]), colon: false, single, part: false });
  }
  // B: Width: 84 in, Depth (cm) 95, W: 84, W89.8", Height including back cushions 33"
  for (const m of text.matchAll(new RegExp(`(?<![a-z])(width|depth|height|length|diameter|diam|dia|[wdhl])((?:\\s+including [a-z ]{0,25}?)?\\s*(?:\\(([^)]{0,12})\\))?\\s*[:=-]?\\s*)${MEAS}${NOT_SIZE}`, 'gi'))) {
    const lab = m[1].toLowerCase(), single = lab.length === 1, colon = /[:=]/.test(m[2]);
    if (single && !/^\s?$|^\s*[:=]\s*$/.test(m[2])) continue;
    const part = PART_PREFIX.test(text.slice(Math.max(0, m.index - 12), m.index));
    cands.push({ type: 'B', at: m.index, end: m.index + m[0].length, kind: KIND[lab], n: Math.max(+m[4], +(m[5] ?? 0)), unit: unitOf(m[6]) ?? unitOf(m[3]?.trim()), colon, single, part });
  }
  cands.sort((a, b) => a.at - b.at);
  // "60"w 36"d" could be read as (60 w)(36 d) or as (w 36)(d …): keep one reading per number.
  const toks: Tok[] = [];
  for (const c of cands) {
    const p = toks[toks.length - 1];
    if (!p || c.at >= p.end) { toks.push(c); continue; }
    if (p.type === c.type) continue;
    // label first ("Depth 37\" Height 32\"") → the run reads label-then-number; number first → the other way,
    // unless the label clearly owns the next number ("3 Width: 84", "Seats 3 Width 84 in")
    // and nouns come first: "(inside) 7\" Length 78\" Width 41\"" is Length 78, not 7 Length
    if (p.type === 'A' && (c.colon || !p.single || (!p.unit && c.unit))) toks[toks.length - 1] = c;
  }
  // Single letters without a unit only count next to other sizes ("84W x 36D"), never alone ("Model H 12").
  const near = (i: number) => (i > 0 && toks[i].at - toks[i - 1].end < 12) || (i < toks.length - 1 && toks[i + 1].at - toks[i].end < 12);
  const kept = toks.filter((t, i) => !(t.single && !t.unit && !t.colon && !near(i)));

  // What leads up to a size: the text since the previous size, this sentence only.
  // (in embedded data "|" separates entries: "Seat | 21 in" is one entry, "… (chaise) | Overall: 84 in" is two)
  const leadOf = (at: number, prevEnd: number) => {
    const bits = text.slice(Math.max(prevEnd, at - 30, 0), at).split(/[.;!?]\s|\|/);
    const last = bits.pop() ?? '';
    return /[a-z]/i.test(last) ? last : (bits.pop() ?? '') + last;
  };
  const joined = (from: number, to: number) => /^\s*(?:x|by|\*|,|and|&)\s*$/i.test(text.slice(from, to));
  let prev: Tok | undefined;
  for (const t of kept) {
    // for "Label 12" the label opens a new entry, so only words after the previous value belong to it
    const lead = leadOf(t.at, prev?.end ?? 0);
    if (PART_LEAD.test(t.type === 'B' ? lead.replace(/^.*\d/, '') : lead)) t.part = true;
    if (prev?.part && joined(prev.end, t.at)) t.part = true; // Seat: 21"W x 19"D — the 19 is the seat's too
    prev = t;
  }

  const out: Group[] = [];
  const context = (at: number, prevEnd: number) => text.slice(Math.max(prevEnd, at - 60, 0), at);
  const push = (at: number, end: number, prevEnd: number, vals: { kind: Kind; n: number; unit?: number }[], base: number) => {
    const shared = vals.find(v => v.unit)?.unit;
    // shortcut: numbers with no unit anywhere near are read as inches; add a unit picker if metric sites come out wrong.
    const ctx = context(at, prevEnd), wide = text.slice(Math.max(0, at - 80), at);
    const headed = STRONG.test(ctx) || WEAK.test(ctx);
    const score = base + (STRONG.test(ctx) ? 1 : headed ? 0.5 : 0) - (PACKED.test(wide) ? 3 : 0);
    out.push({ at, end, score, headed, hasUnit: !!shared, vals: vals.map(v => ({ kind: v.kind, cm: v.n * (v.unit ?? shared ?? 2.54) })) });
  };

  // Sizes that sit close together describe the same thing; a repeated label starts the next thing.
  let cur: Tok[] = [], lastEnd = -1e9, beforeCur = 0;
  const flush = () => {
    if (cur.length) {
      const kinds = new Set(cur.map(t => t.kind));
      push(cur[0].at, cur[cur.length - 1].end, beforeCur, cur, Math.min(3, kinds.size + (kinds.has('dia') ? 1 : 0)));
    }
    cur = [];
  };
  for (const t of kept) {
    // (in embedded data "|" separates unrelated strings)
    if (t.at - lastEnd >= 40 || (data && lastEnd > 0 && text.slice(lastEnd, t.at).includes('|'))) flush();
    if (!t.part && cur.some(c => c.kind === t.kind)) {
      // 35"D (closed) - 88"D (open) x 32"H: a second value for the size just given, the first one stands
      if (cur[cur.length - 1].kind === t.kind && cur.length < 3 && t.at - cur[cur.length - 1].end < 16) { lastEnd = t.end; continue; }
      flush();
    }
    if (!cur.length) beforeCur = Math.max(lastEnd, 0);
    lastEnd = t.end;
    if (!t.part) cur.push(t);
  }
  flush();

  // Bare runs: 84 x 36 x 32 in, 5' x 8', 160 by 200 cm
  const M0 = `${NUM}\\s*-?\\s*${UN}`, X = '\\s*(?:x|\\*|\\bby\\b)\\s*';
  const bare = [...text.matchAll(new RegExp(`(?<![\\d.])${M0}${X}${M0}(?:${X}${M0})?(?!\\s*-?\\s*[(\\[]?(?:${LAB})\\b)`, 'gi'))]
    .filter(m => !kept.some(t => t.at < m.index + m[0].length && t.end > m.index));
  const titleKey = compact(normalise(title)), rug = /\brugs?\b|\brunner\b/i.test(title);
  const HEAD = '(length|width|depth|height|diameter|[lwdh])', SEP = '\\s*(?:x|\\*|/|,|by)\\s*';
  bare.forEach((m, i) => {
    const at = m.index, end = at + m[0].length;
    const nums = [1, 3, 5].filter(k => m[k] !== undefined).map(k => ({ n: +m[k], unit: unitOf(m[k + 1]) }));
    const prevEnd = Math.max(0, ...kept.filter(t => t.end <= at).map(t => t.end), ...bare.slice(0, i).map(b => b.index + b[0].length));
    const ctx = context(at, prevEnd);
    const inTitle = titleKey.includes(compact(m[0]));
    let unit = nums.find(v => v.unit)?.unit;
    if (!unit && rug && nums.every(v => v.n <= 30)) unit = 30.48; // rugs are sold as 5 x 8 (feet)
    // on a page "1920 x 1080" proves nothing; a line someone typed or pasted ("sofa 84 x 36 x 32") is the size
    const typed = text.length < 200 && !STRONG.test(ctx) && !WEAK.test(ctx);
    if (!unit && !typed && !STRONG.test(ctx) && !WEAK.test(ctx)) return;
    if (PART_LEAD.test(leadOf(at, prevEnd))) return;
    // a header such as "(L x W x H)" just before or after says which number is which
    const head = (text.slice(Math.max(0, at - 50), at) + ' ; ' + text.slice(end, end + 25))
      .match(new RegExp(`(?<![a-z])${HEAD}${SEP}${HEAD}${nums.length === 3 ? SEP + HEAD : ''}(?![a-z])`, 'i'));
    const kinds: Kind[] = head ? head.slice(1).map(k => KIND[k.toLowerCase()]) : ['w', 'd', 'h'];
    // one of several sizes in a row (a size menu) is no evidence, unless the title names it
    const listed = bare.some((b, j) => j !== i && compact(b[0]) !== compact(m[0]) && (j < i ? at - (b.index + b[0].length) : b.index - end) < 30);
    const before = out.length;
    push(at, end, prevEnd, nums.map((v, k) => ({ kind: kinds[k], n: v.n, unit: v.unit ?? unit })), nums.length - 0.5);
    const g = out[before];
    g.score += (inTitle || typed ? 0.5 : 0) - (listed && !inTitle ? 2 : 0);
    g.hasUnit = g.hasUnit || !!unit;
    if (g.score < 2) out.splice(before, 1);
  });
  return out;
}

function sizeOf(g: Group, bed: boolean): { w?: number; d?: number; h?: number; round: boolean } | undefined {
  const get = (k: Kind) => g.vals.find(v => v.kind === k)?.cm;
  let w = get('w'), d = get('d');
  const h = get('h'), len = get('len'), dia = get('dia');
  if (len !== undefined) {
    if (w === undefined) w = len;
    else if (d === undefined) {
      // "L x W": the length of a bed runs away from the wall, the length of anything else runs along it
      if (bed) d = len; else { d = Math.min(w, len); w = Math.max(w, len); }
    }
  }
  if (dia !== undefined) { w ??= dia; d ??= dia; }
  // a "depth" three times the "width" is a shop that swapped the two
  if (w !== undefined && d !== undefined && !bed && d >= 3 * w) [w, d] = [d, w];
  const bad = (v: number | undefined, lo: number, hi: number) => v !== undefined && (v < lo || v > hi);
  if (bad(w, 10, 1500) || bad(d, 10, 1500) || bad(h, 0.3, 500)) return undefined;
  if (w === undefined && d === undefined && h === undefined) return undefined;
  return { w, d, h, round: dia !== undefined };
}

export function parseDims(raw: string, title = ''): Dims {
  const [mainRaw, ...rest] = raw.split(DATA_MARK);
  const shape: Dims['shape'] = /sectional|\bl[- ]?(?:shaped?|couch|sofa|desk)|corner (?:sofa|couch|desk)/i.test(title) ? 'L' : /\bround\b|circular/i.test(title) ? 'round' : 'rect';
  const bed = /\bbeds?\b/i.test(title) && !/day ?bed|sofa[- ]bed|sleeper|bedside/i.test(title);
  const sizes = /\b(twin xl|twin|single|double|full|queen|cal(?:ifornia)? king|super king|king)\b/i;
  const titleSize = title.match(sizes)?.[1].toLowerCase();
  // a width named in the title (Riley 84" Sofa) settles which of several listed sizes is meant
  const titleCm = [...normalise(title).matchAll(/(\d+(?:\.\d+)?)\s*-?\s*(?:"|inch|in\b)/gi)].map(m => +m[1] * 2.54);

  const pick = (rawPart: string, data: boolean) => {
    const text = normalise(rawPart);
    let best: { g: Group; s: NonNullable<ReturnType<typeof sizeOf>>; score: number; text: string } | undefined;
    for (const g of groupsIn(text, title, data)) {
      const s = sizeOf(g, bed);
      // embedded data is full of numbers that are not sizes (other products, packages): there, only a complete,
      // explicit size written out in one piece under a "Dimensions" heading counts
      if (!s || g.score < 1 || (data && !(g.hasUnit && g.headed && g.score >= 2.5 && s.w && s.d && !text.slice(g.at, g.end).includes('|')))) continue;
      // "Queen: 65"W x 85"D" on a page whose title says queen
      const label = text.slice(Math.max(0, g.at - 20), g.at).match(new RegExp(sizes.source + '\\s*:?\\s*$', 'i'))?.[1].toLowerCase();
      const score = g.score + (label && label === titleSize ? 0.4 : 0) + (titleCm.some(t => [s.w, s.d].some(v => v !== undefined && Math.abs(v - t) <= 2.54)) ? 0.4 : 0);
      if (!best || score > best.score) best = { g, s, score, text };
    }
    return best;
  };
  const main = pick(mainRaw, false);
  const data = rest.length ? pick(rest.join(' '), true) : undefined;
  const best = main && (!data || main.score + 0.75 >= data.score) ? main : data;

  const out: Dims = { shape, found: '' };
  if (!best) {
    // a typed line with one number: "round table 48" is 48 across, "bookcase 36 in" is 36 wide
    const one = raw.length < 200 ? [...normalise(mainRaw).matchAll(new RegExp(`(?<![\\w.])${NUM}\\s*-?\\s*${UN}(?![\\w.])`, 'gi'))] : [];
    if (one.length === 1) { out.w = +one[0][1] * (unitOf(one[0][2]) ?? 2.54); if (shape === 'round') out.d = out.w; out.found = one[0][0].trim(); }
    return out;
  }
  out.w = best.s.w; out.d = best.s.d; out.h = best.s.h;
  if (best.s.round && shape === 'rect') out.shape = 'round';
  // show the size name too when the page lists several ("Twin: …")
  const label = best.text.slice(Math.max(0, best.g.at - 20), best.g.at).match(new RegExp('(?:' + sizes.source + ')\\s*:?\\s*$', 'i'))?.[0] ?? '';
  out.found = (label + best.text.slice(best.g.at, best.g.end)).slice(0, 200);
  return out;
}

const ENT: Record<string, string> = { nbsp: ' ', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', times: 'x', rdquo: '"', ldquo: '"', Prime: '"', prime: "'", rsquo: "'", lsquo: "'", ndash: '-', mdash: '-', frac12: '½', frac14: '¼', frac34: '¾' };
const decode = (s: string) => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&(\w+);/g, (m, n) => ENT[n] ?? m);
const strip = (s: string) => s.replace(/<[^>]+>/g, ' ');

/** JSON-LD (schema.org): the Product's own width/depth/height as one line, plus descriptions. */
function ldText(s: string): string {
  let root: unknown;
  try { root = JSON.parse(s); } catch { return ''; }
  const out: string[] = [];
  const code: Record<string, string> = { INH: 'in', CMT: 'cm', MMT: 'mm', FOT: 'ft', MTR: 'm' };
  // "84 in", 84, or { "@type": "QuantitativeValue", value: 84, unitCode: "INH" }
  const size = (v: unknown): string => {
    if (typeof v === 'string' || typeof v === 'number') return String(v);
    if (!v || typeof v !== 'object') return '';
    const q = v as Record<string, unknown>, u = String(q.unitCode ?? q.unitText ?? '');
    return q.value === undefined ? '' : q.value + ' ' + (code[u.toUpperCase()] ?? u);
  };
  const walk = (n: unknown, depth: number) => {
    if (!n || typeof n !== 'object' || depth > 8) return;
    if (Array.isArray(n)) { n.forEach(x => walk(x, depth + 1)); return; }
    const o = n as Record<string, unknown>;
    // only a Product's sizes: an ImageObject has width and height too
    if (/Product/.test(String(o['@type']))) {
      const dims = ['width', 'depth', 'height'].filter(k => size(o[k])).map(k => k + ': ' + size(o[k]));
      if (dims.length) out.push('Product dimensions ' + dims.join(' , '));
    }
    if (typeof o.description === 'string' && o.description.length < 2000) out.push(o.description);
    Object.values(o).forEach(x => walk(x, depth + 1));
  };
  walk(root, 0);
  return strip(out.join(' | '));
}

/** The readable strings of an embedded data blob, e.g. {"name":"Seat height","value":"18 in"} → "Seat height | 18 in". */
function dataText(s: string): string {
  if (!/dimension|width|depth|height|diameter|overall|measure/i.test(s)) return '';
  const out: string[] = [], seen = new Set<string>();
  let size = 0;
  const unescape = (t: string) => t.replace(/\\(u[0-9a-f]{4}|[^])/gi, (_, c) => c.length > 1 ? String.fromCharCode(parseInt(c.slice(1), 16)) : /[nrt]/.test(c) ? ' ' : c);
  const walk = (t: string, depth: number) => {
    for (const m of t.matchAll(/(?<=[:,\[{(=]\s*)"((?:[^"\\]|\\[^])*)"(?=\s*[,}\]);])/g)) {
      if (size > 40000) return;
      // a string full of escaped quotes and colons is JSON kept inside a string: read that instead
      if (depth < 3 && /\\"\s*[:,\]}]/.test(m[1])) { const n = out.length; walk(unescape(m[1]), depth + 1); if (out.length > n) continue; }
      if (m[1].length > 600) continue;
      const v = decode(strip(unescape(m[1].replace(/\\"/g, '″')))).replace(/\s+/g, ' ').trim();
      // keep sizes ("84″ W", "5 x 8", "30 in") and the short labels that name them ("Seat height")
      const sized = /\d\s*(?:″|"|'|in\b|inch|cm\b|mm\b|ft\b|feet)|\d\s*[x×*]\s*\d|\d\s*[wdhl]\b|\b[wdhl]\s?\d/i.test(v);
      const names = v.length <= 60 && /dimension|width|depth|height|diameter|length|overall|seat|arm|leg|back|packag|shipping|box|measure|size/i.test(v);
      const code = /https?:|^\S{30,}$|^\$/i.test(v) || (!/\s/.test(v) && /[\d_]/.test(v) && !/[″"']|\d\s*(?:in|cm|mm|ft)\b/i.test(v)); // urls, ids, "$7d"
      if (!(sized || names) || code || (v.length > 25 && seen.has(v))) continue;
      seen.add(v); out.push(v); size += v.length;
    }
  };
  walk(s, 0);
  return out.join(' | ');
}

/** Title, picture and readable text of a product page. */
export function pageInfo(html: string): { title: string; image: string; text: string } {
  const meta = (p: string) =>
    (html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]*content=["']([^"']*)`, 'i'))
      ?? html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${p}["']`, 'i')))?.[1] ?? '';
  const data: string[] = [];
  const visible = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script([^>]*)>([\s\S]*?)<\/script>/gi, (_, attrs, body) => {
      const t = /ld\+json/i.test(attrs) ? ldText(body).slice(0, 20000) : dataText(body);
      if (t) data.push(t);
      return ' ';
    })
    // a page cut off mid-script leaves one that never closes
    .replace(/<script[^>]*>([\s\S]*)$/i, (_, body) => { const t = dataText(body); if (t) data.push(t); return ' '; })
    .replace(/<style[\s\S]*?<\/style>/gi, ' ');
  const clean = (s: string) => decode(s).replace(/\s+/g, ' ');
  const extra = clean(data.join(' | ')).replace(/″/g, '"').slice(0, 80000);
  return {
    title: clean(meta('og:title') || html.match(/<title[^>]*>([^<]*)/i)?.[1] || '').trim(),
    image: meta('og:image'),
    text: clean(strip(visible)).slice(0, 300000) + (extra ? DATA_MARK + extra : ''),
  };
}
