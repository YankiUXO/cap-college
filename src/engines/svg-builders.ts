import type { SvgAstNode } from '../core/types';

/**
 * Pure, deterministic SVG diagram builders (all 47 V9 builders + 3 chart helpers)
 * and recursive AST renderer (`renderSvgAst`).
 *
 * Hard invariants:
 * - Pure string generation without dynamic code execution, browser DOM access, or platform randomness
 * - Zero mutable module-level ID counters (per-render deterministic idPrefix scoping)
 * - Strict XSS hardening on colors, numeric coordinates, captions, and `extra` SVG fragments
 */

/* ================= PURE SELF-CONTAINED HELPERS ================= */

const ESC_MAP: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function esc(str: unknown): string {
  return String(str ?? '').replace(/[&<>"']/g, (ch) => ESC_MAP[ch] ?? ch);
}

function fmtNum(n: unknown, maxDecimals = 2): string {
  if (n === null || n === undefined) return '—';
  if (typeof n !== 'number') return String(n);
  if (!Number.isFinite(n)) return '—';
  const decimals = Number.isFinite(maxDecimals)
    ? Math.max(0, Math.min(10, Math.trunc(maxDecimals)))
    : 2;
  const factor = Math.pow(10, decimals);
  const scaled = n * factor;
  let r = Number.isFinite(scaled) ? Math.round(scaled) / factor : n;
  if (Object.is(r, -0) || r === 0) r = 0;
  return String(r).replace('.', ',').replace(/^-/, '−');
}

function fmt(n: unknown): string {
  return fmtNum(n, 4);
}

function asObj(o: unknown): Record<string, unknown> {
  return o !== null && typeof o === 'object' && !Array.isArray(o)
    ? (o as Record<string, unknown>)
    : {};
}

function finiteNum(v: unknown, fallback = 0): number {
  if (
    v === null ||
    v === undefined ||
    v === '' ||
    typeof v === 'boolean' ||
    typeof v === 'symbol' ||
    typeof v === 'object'
  ) {
    return fallback;
  }
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function finitePos(v: unknown, fallback = 0): number {
  const n = finiteNum(v, fallback);
  return n > 0 ? n : fallback;
}

function clampNum(v: unknown, fallback: number, min: number, max: number): number {
  const n = finiteNum(v, fallback);
  return Math.max(min, Math.min(max, n));
}

function clampPos(v: unknown, fallback: number, min: number, max: number): number {
  const n = finitePos(v, fallback);
  return Math.max(min, Math.min(max, n));
}

function normalizeIdPrefix(prefix?: string): string {
  const cleaned = String(prefix ?? 'svg').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleaned) return 'svg';
  return /^[a-zA-Z_]/.test(cleaned) ? cleaned : `s-${cleaned}`;
}

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const FUNC_COLOR_RE =
  /^(?:rgb|rgba|hsl|hsla)\(\s*[0-9.%\s,/+-]+\s*\)$/i;
const CSS_VAR_COLOR_RE =
  /^var\(\s*--[a-zA-Z0-9_-]+(?:\s*,\s*(?:#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|[a-zA-Z]{3,20}|[0-9.]+))?\s*\)$/;
const NAMED_COLOR_RE = /^[a-zA-Z]{3,20}$/;

/**
 * Validate a CSS/SVG color string strictly against safe hex, rgb/rgba/hsl/hsla,
 * theme CSS custom property `var(--..., fallback)`, or named CSS color.
 */
export function safeColor(val: unknown, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  const s = val.trim();
  if (!s || s.length > 80) return fallback;
  if (
    HEX_COLOR_RE.test(s) ||
    FUNC_COLOR_RE.test(s) ||
    CSS_VAR_COLOR_RE.test(s) ||
    NAMED_COLOR_RE.test(s)
  ) {
    return s;
  }
  return fallback;
}

function safeAnchor(
  val: unknown,
  fallback: 'start' | 'middle' | 'end' = 'middle'
): 'start' | 'middle' | 'end' {
  if (val === 'start' || val === 'middle' || val === 'end') return val;
  return fallback;
}

/* ================= STRICT `extra` SVG FRAGMENT SANITIZER ================= */

const EXTRA_ALLOWED_TAGS = new Set(['text', 'tspan', 'line', 'circle', 'rect']);
const EXTRA_VOID_TAGS = new Set(['line', 'circle', 'rect']);
const EXTRA_DROP_CONTENT_TAGS = new Set([
  'script',
  'style',
  'foreignobject',
  'iframe',
  'object',
  'embed',
  'template',
  'noscript',
]);

const EXTRA_NUMERIC_ATTRS = new Set([
  'x',
  'y',
  'dx',
  'dy',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'width',
  'height',
  'rx',
  'ry',
  'font-size',
  'font-weight',
  'stroke-width',
  'opacity',
  'fill-opacity',
  'stroke-opacity',
]);
const EXTRA_COLOR_ATTRS = new Set(['fill', 'stroke']);
const EXTRA_NUM_RE = /^-?\d+(?:\.\d+)?$/;
const EXTRA_FONT_FAMILY_RE = /^[a-zA-Z0-9,\s-]+$/;
const EXTRA_DASHARRAY_RE = /^\d+(?:\.\d+)?(?:[\s,]+\d+(?:\.\d+)?)*$/;
const EXTRA_BASELINE_SET = new Set([
  'auto',
  'middle',
  'central',
  'hanging',
  'text-before-edge',
  'text-after-edge',
  'alphabetic',
]);
const EXTRA_FONT_STYLE_SET = new Set(['normal', 'italic', 'oblique']);

function sanitizeExtraAttr(name: string, rawVal: string): string | null {
  const attr = name.toLowerCase();
  if (attr.startsWith('on') || attr === 'style' || attr === 'href' || attr === 'xlink:href') {
    return null;
  }
  const val = rawVal.trim();
  if (EXTRA_NUMERIC_ATTRS.has(attr)) {
    return EXTRA_NUM_RE.test(val) ? `${attr}="${val}"` : null;
  }
  if (EXTRA_COLOR_ATTRS.has(attr)) {
    const clean = safeColor(val, '');
    return clean ? `${attr}="${clean}"` : null;
  }
  if (attr === 'text-anchor') {
    return val === 'start' || val === 'middle' || val === 'end' ? `${attr}="${val}"` : null;
  }
  if (attr === 'dominant-baseline') {
    return EXTRA_BASELINE_SET.has(val) ? `${attr}="${val}"` : null;
  }
  if (attr === 'font-family') {
    return val && val.length <= 64 && EXTRA_FONT_FAMILY_RE.test(val)
      ? `${attr}="${esc(val)}"`
      : null;
  }
  if (attr === 'font-style') {
    return EXTRA_FONT_STYLE_SET.has(val) ? `${attr}="${val}"` : null;
  }
  if (attr === 'stroke-dasharray') {
    return EXTRA_DASHARRAY_RE.test(val) ? `${attr}="${val}"` : null;
  }
  return null;
}

function parseTagAttrs(rawAttrStr: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  const re = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(rawAttrStr)) !== null) {
    const name = m[1];
    if (!name) continue;
    const val = m[2] ?? m[3] ?? m[4] ?? '';
    out.push([name, val]);
  }
  return out;
}

/**
 * Strictly sanitize optional SVG overlay markup passed via `S({ extra })` or `P({ extra })`.
 * Preserves safe `<text>`, `<tspan>`, `<line>`, `<circle>`, `<rect>` (single- or double-quoted)
 * while neutralizing `<script>`, `<foreignObject>`, `on*` handlers, `style`, and `href`.
 */
export function sanitizeSvgExtra(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  const src = raw;
  const len = src.length;
  let i = 0;
  let out = '';
  const stack: string[] = [];
  let dropContainer: string | null = null;

  while (i < len) {
    const lt = src.indexOf('<', i);
    if (lt === -1) {
      if (!dropContainer && stack.length > 0) {
        out += esc(src.slice(i));
      }
      break;
    }

    if (lt > i) {
      if (!dropContainer && stack.length > 0) {
        out += esc(src.slice(i, lt));
      }
      i = lt;
    }

    // Comment <!-- ... -->
    if (src.startsWith('<!--', i)) {
      const endComment = src.indexOf('-->', i + 4);
      i = endComment === -1 ? len : endComment + 3;
      continue;
    }

    // Find closing '>' outside quotes
    let j = i + 1;
    let quote: string | null = null;
    while (j < len) {
      const ch = src[j];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        break;
      }
      j += 1;
    }
    if (j >= len) {
      break;
    }

    const tokenBody = src.slice(i + 1, j).trim();
    i = j + 1;

    if (!tokenBody || tokenBody.startsWith('!') || tokenBody.startsWith('?')) {
      continue;
    }

    const isClosing = tokenBody.startsWith('/');
    const cleanedBody = isClosing ? tokenBody.slice(1).trim() : tokenBody;
    const isSelfClosing = !isClosing && cleanedBody.endsWith('/');
    const innerBody = isSelfClosing ? cleanedBody.slice(0, -1).trim() : cleanedBody;
    const nameMatch = /^([a-zA-Z][a-zA-Z0-9:-]*)/.exec(innerBody);
    if (!nameMatch || !nameMatch[1]) continue;

    const tag = nameMatch[1].toLowerCase();

    if (dropContainer) {
      if (isClosing && tag === dropContainer) {
        dropContainer = null;
      }
      continue;
    }

    if (EXTRA_DROP_CONTENT_TAGS.has(tag)) {
      if (!isClosing && !isSelfClosing) {
        dropContainer = tag;
      }
      continue;
    }

    if (!EXTRA_ALLOWED_TAGS.has(tag)) {
      continue;
    }

    if (isClosing) {
      const idx = stack.lastIndexOf(tag);
      if (idx !== -1) {
        while (stack.length > idx) {
          const popped = stack.pop();
          if (popped) out += `</${popped}>`;
        }
      }
      continue;
    }

    const attrRaw = innerBody.slice(nameMatch[1].length);
    const attrs = parseTagAttrs(attrRaw);
    const safeAttrs: string[] = [];
    for (const [k, v] of attrs) {
      const rendered = sanitizeExtraAttr(k, v);
      if (rendered) safeAttrs.push(rendered);
    }
    const attrStr = safeAttrs.length > 0 ? ' ' + safeAttrs.join(' ') : '';
    if (isSelfClosing || EXTRA_VOID_TAGS.has(tag)) {
      out += `<${tag}${attrStr}/>`;
    } else {
      stack.push(tag);
      out += `<${tag}${attrStr}>`;
    }
  }

  while (stack.length > 0) {
    const popped = stack.pop();
    if (popped) out += `</${popped}>`;
  }

  return out;
}

/* ================= THEME-SAFE SVG TOKENS ================= */

const C = 'var(--svg-ink, #1f2937)';
const K = `stroke="${C}" stroke-width="2"`;
const BG = 'var(--svg-bg, #ffffff)';
const SURFACE = 'var(--svg-surface, #f8fafc)';
const MUTED = 'var(--svg-muted, #6b7280)';
const ARROW = 'var(--svg-arrow, #475569)';
const AXIS = 'var(--svg-axis, #334155)';
const GUIDE = 'var(--svg-guide, #94a3b8)';
const RING_TRACK = 'var(--svg-ring-track, #cbd5e1)';
const GRID = 'var(--svg-grid, #e5e7eb)';
const ACCENT = 'var(--svg-accent, #2563eb)';
const TRI_FILL = 'var(--svg-tri-fill, #eff6ff)';
const DANGER = 'var(--svg-danger, #b91c1c)';
const POL_NEG = 'var(--svg-polarity-neg, #1d4ed8)';
const CURRENT = 'var(--svg-current, #dc2626)';
const TARGET = 'var(--svg-target, #7c3aed)';
const ZONE_GOOD = 'var(--svg-zone-good, #dcfce7)';
const ZONE_BAD = 'var(--svg-zone-bad, #fee2e2)';
const MM_BODY = 'var(--svg-mm-body, #fde047)';
const MM_LCD = 'var(--svg-mm-lcd, #d9f99d)';
const MM_INK = 'var(--svg-mm-ink, #1f2937)';
const LAMP_INK = 'var(--svg-lamp-ink, #1f2937)';
const ACT_PROG = 'var(--svg-act-prog, #16a34a)';
const ACT_DST = 'var(--svg-act-dst, #2563eb)';
const ACT_LESSON = 'var(--svg-act-lesson, #ca8a04)';

const PAL: readonly string[] = [
  'var(--svg-pal-0, #2563eb)',
  'var(--svg-pal-1, #dc2626)',
  'var(--svg-pal-2, #16a34a)',
  'var(--svg-pal-3, #ca8a04)',
  'var(--svg-pal-4, #9333ea)',
  'var(--svg-pal-5, #0891b2)',
  'var(--svg-pal-6, #ea580c)',
  'var(--svg-pal-7, #db2777)',
];

function palAt(index: number): string {
  const len = PAL.length;
  const idx = ((Math.trunc(index) % len) + len) % len;
  return PAL[idx] ?? '#2563eb';
}

/* ================= CIRCUIT PRIMITIVES ================= */

const OUT: Readonly<Record<string, readonly [number, number]>> = {
  top: [0, -1],
  bottom: [0, 1],
  right: [1, 0],
  left: [-1, 0],
  rung: [0, 1],
};

const ANG: Readonly<Record<string, number>> = {
  top: 0,
  right: 90,
  bottom: 180,
  left: 270,
  rung: 180,
};

function T(x: number, y: number, s: unknown, o: Record<string, unknown> = {}): string {
  const opts = asObj(o);
  const fs = finitePos(opts['fs'], 13);
  const anchor = safeAnchor(opts['a'], 'middle');
  const col = safeColor(opts['c'], C);
  const weight = finitePos(opts['w'], 700);
  return `<text x="${x}" y="${y}" font-size="${fs}" text-anchor="${anchor}" fill="${col}" font-weight="${weight}" font-family="Arial,sans-serif">${esc(s)}</text>`;
}

function dv(a: number): [number, number] {
  const r = (a * Math.PI) / 180;
  return [Math.round(Math.cos(r)), Math.round(Math.sin(r))];
}

function dot(x: number, y: number): string {
  return `<circle cx="${x}" cy="${y}" r="4" fill="${C}"/>`;
}

function wrap(w: number, h: number, inner: string): string {
  const W = finitePos(w, 240);
  const H = finitePos(h, 120);
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="height:auto;display:block" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;
}

function comp(spec: unknown, x: number, y: number, ang: number, side: string): string {
  const parts = String(spec ?? '').split(':');
  const t = parts[0] ?? '';
  const label = parts[1] ?? '';
  const rawFill = parts[2] ?? '';
  const fill = rawFill ? safeColor(rawFill, SURFACE) : '';
  const [dx, dy] = dv(ang);
  const outPair = Object.hasOwn(OUT, side) ? OUT[side] : undefined;
  const ox = outPair ? outPair[0] : 0;
  const oy = outPair ? outPair[1] : 1;
  let g = '';
  let w = '';

  switch (t) {
    case 'L': {
      const crossStroke = fill ? LAMP_INK : C;
      g = `<circle r="11" fill="${fill || SURFACE}" ${K}/><path d="M-7.8,-7.8L7.8,7.8M-7.8,7.8L7.8,-7.8" stroke="${crossStroke}" stroke-width="2"/>`;
      break;
    }
    case 'G':
    case 'Gr': {
      const p = t === 'G' ? 1 : -1;
      g = `<rect x="-8" y="-17" width="16" height="34" fill="${BG}"/><line x1="${4 * p}" y1="-15" x2="${4 * p}" y2="15" ${K}/><line x1="${-4 * p}" y1="-8" x2="${-4 * p}" y2="8" stroke="${C}" stroke-width="5"/>`;
      w +=
        T(x + dx * 16 * p + ox * 18, y + dy * 16 * p + oy * 18 + 5, '+', { fs: 16, c: DANGER }) +
        T(x - dx * 16 * p + ox * 18, y - dy * 16 * p + oy * 18 + 5, '−', { fs: 16, c: POL_NEG });
      break;
    }
    case 'K0':
      g = `<rect x="-14" y="-5" width="28" height="10" fill="${BG}"/><line x1="-12" y1="0" x2="9" y2="-13" ${K}/><circle cx="-12" r="2.8" fill="${C}"/><circle cx="12" r="2.8" fill="${C}"/>`;
      break;
    case 'K1':
      g = `<circle cx="-12" r="2.8" fill="${C}"/><circle cx="12" r="2.8" fill="${C}"/>`;
      break;
    case 'A':
    case 'Ab':
    case 'Ar':
    case 'M':
    case 'V': {
      g = `<circle r="12" fill="${fill || SURFACE}" ${K}/>`;
      w += T(x, y + 5, t === 'M' ? 'M' : t === 'V' ? 'V' : 'A', { fs: 14 });
      if (t !== 'A' && t !== 'M' && t !== 'V') {
        const e = t === 'Ab' ? 'A' : 'COM';
        const s2 = t === 'Ab' ? 'COM' : 'A';
        const lx = (k: number): number => x + k * dx * 24 + ox * (ox ? 26 : 0);
        const ly = (k: number): number => y + k * dy * 24 + oy * (oy ? 14 : 0) + 4;
        w +=
          T(lx(-1), ly(-1), e, { fs: 10, c: MUTED }) +
          T(lx(1), ly(1), s2, { fs: 10, c: MUTED });
      }
      break;
    }
    case 'D':
    case 'Dr': {
      const p = t === 'D' ? 1 : -1;
      g = `<g transform="scale(${p},1)"><polygon points="-7,-8 -7,8 7,0" fill="${SURFACE}" ${K}/><line x1="7" y1="-9" x2="7" y2="9" ${K}/></g>`;
      break;
    }
    case 'DEL':
      g = `<polygon points="-7,-8 -7,8 7,0" fill="${SURFACE}" ${K}/><line x1="7" y1="-9" x2="7" y2="9" ${K}/><path d="M1,-11L8,-18M5,-18H8V-15M7,-8L14,-15M11,-15H14V-12" fill="none" stroke="${C}" stroke-width="1.5"/>`;
      break;
    case 'R':
      g = `<rect x="-15" y="-6" width="30" height="12" fill="${SURFACE}" ${K}/>`;
      break;
    default:
      // Intentional no-op fallthrough (e.g. 'W' connecting wire in SYM("W"), or 'L1:...' labels)
      break;
  }

  if (label) {
    w += T(x + ox * 27, y + oy * 27 + 5, label);
  }
  return `<g transform="translate(${x},${y}) rotate(${ang})">${g}</g>${w}`;
}

function arrow(
  x: number,
  y: number,
  ang: number,
  lab: unknown,
  lx: number,
  ly: number
): string {
  return (
    `<g transform="translate(${x},${y}) rotate(${ang})"><polygon points="-5,-5 6,0 -5,5" fill="${CURRENT}"/></g>` +
    (lab ? T(lx, ly, lab, { c: CURRENT }) : '')
  );
}

/* ================= 13 V5 FIGF BUILDERS ================= */

export interface SeriesCircuitOptions {
  top?: string[];
  right?: string[];
  bottom?: string[];
  left?: string[];
  bypass?: [string, number, number, string?][];
  cur?: string;
  h?: number;
  extra?: string;
}

export function S(o: SeriesCircuitOptions = {}): string {
  const opts = asObj(o);
  const sideArr = (side: string): string[] => {
    const val = opts[side];
    return Array.isArray(val) ? val.map((v) => String(v ?? '')) : [];
  };
  const n = (side: string): number => sideArr(side).length;
  const W = Math.max(220, 80 * (Math.max(n('top'), n('bottom')) + 1));
  const H = clampPos(opts['h'], 120, 40, 1e4);
  const x0 = 45;
  const y0 = 50;
  const x1 = x0 + W;
  const y1 = y0 + H;

  const pos = (side: string, i: number): [number, number] => {
    const k = n(side);
    if (side === 'top') return [x0 + ((i + 1) * W) / (k + 1), y0];
    if (side === 'bottom') return [x0 + ((i + 1) * W) / (k + 1), y1];
    if (side === 'right') return [x1, y0 + ((i + 1) * H) / (k + 1)];
    return [x0, y0 + ((i + 1) * H) / (k + 1)];
  };

  let s = `<rect x="${x0}" y="${y0}" width="${W}" height="${H}" fill="none" ${K}/>`;
  let bb = false;

  const bypass = Array.isArray(opts['bypass']) ? opts['bypass'] : [];
  for (const b of bypass) {
    if (!Array.isArray(b)) continue;
    const side = String(b[0] ?? 'bottom');
    const i = clampNum(b[1], 0, 0, 1e4);
    const j = clampNum(b[2], 0, 0, 1e4);
    const item = b[3];
    const a = pos(side, i);
    const c = pos(side, j);
    const outPair = Object.hasOwn(OUT, side) ? OUT[side] : undefined;
    const ox = outPair ? outPair[0] : 0;
    const oy = outPair ? outPair[1] : 1;
    const d = 50;
    let mid: [number, number];
    if (side === 'bottom') bb = true;
    if (oy) {
      const xa = Math.min(a[0], c[0]) - 30;
      const xb = Math.max(a[0], c[0]) + 30;
      const y = a[1];
      const yy = y + oy * d;
      s += `<path d="M${xa},${y}V${yy}H${xb}V${y}" fill="none" ${K}/>` + dot(xa, y) + dot(xb, y);
      mid = [(xa + xb) / 2, yy];
    } else {
      const ya = Math.min(a[1], c[1]) - 30;
      const yb = Math.max(a[1], c[1]) + 30;
      const x = a[0];
      const xx = x + ox * d;
      s += `<path d="M${x},${ya}H${xx}V${yb}H${x}" fill="none" ${K}/>` + dot(x, ya) + dot(x, yb);
      mid = [xx, (ya + yb) / 2];
    }
    const ang = Object.hasOwn(ANG, side) ? (ANG[side] ?? 0) : 0;
    if (item) s += comp(item, mid[0], mid[1], ang, side);
  }

  for (const side of ['top', 'right', 'bottom', 'left']) {
    const items = sideArr(side);
    const ang = Object.hasOwn(ANG, side) ? (ANG[side] ?? 0) : 0;
    items.forEach((it, i) => {
      const [x, y] = pos(side, i);
      s += comp(it, x, y, ang, side);
    });
  }

  if (opts['cur']) {
    s += arrow(x1 - 22, y0, 0, opts['cur'], x1 - 22, y0 - 10);
  }
  const safeExtra = sanitizeSvgExtra(opts['extra']);
  return wrap(x1 + 50, y1 + (bb ? 75 : 45), s + safeExtra);
}

export interface ParallelCircuitOptions {
  top?: string[];
  right?: string[];
  left?: string[];
  rungs?: string[][];
  gap?: number;
  cur?: { top?: string; rungs?: string[] };
  extra?: string;
}

export function P(o: ParallelCircuitOptions = {}): string {
  const opts = asObj(o);
  const rawRungs = opts['rungs'];
  const R: string[][] = Array.isArray(rawRungs)
    ? rawRungs.map((r) => (Array.isArray(r) ? r.map((v) => String(v ?? '')) : []))
    : [];
  if (R.length === 0) return wrap(240, 120, '');

  const sideArr = (side: string): string[] => {
    const val = opts[side];
    return Array.isArray(val) ? val.map((v) => String(v ?? '')) : [];
  };
  const n = (side: string): number => sideArr(side).length;
  const m = Math.max(n('top'), ...R.map((r) => r.length));
  const W = Math.max(240, 85 * (m + 1));
  const x0 = 45;
  const y0 = 50;
  const x1 = x0 + W;
  const gap = clampPos(opts['gap'], 80, 10, 1e4);
  const ys = R.map((_, k) => y0 + gap * (k + 1));
  const yFirst = ys[0] ?? y0 + gap;
  const yl = ys[ys.length - 1] ?? yFirst;

  let s = `<path d="M${x0},${yl}V${y0}H${x1}V${yl}" fill="none" ${K}/>`;
  ys.forEach((yk) => {
    s += `<line x1="${x0}" y1="${yk}" x2="${x1}" y2="${yk}" ${K}/>`;
  });
  ys.forEach((yk, k) => {
    if (k < R.length - 1) s += dot(x0, yk) + dot(x1, yk);
  });

  sideArr('top').forEach((it, i) => {
    s += comp(it, x0 + ((i + 1) * W) / (n('top') + 1), y0, 0, 'top');
  });
  sideArr('right').forEach((it, i) => {
    s += comp(it, x1, y0 + ((i + 1) * (yFirst - y0)) / (n('right') + 1), 90, 'right');
  });
  sideArr('left').forEach((it, i) => {
    s += comp(it, x0, y0 + ((i + 1) * (yFirst - y0)) / (n('left') + 1), 270, 'left');
  });
  R.forEach((r, k) => {
    const yk = ys[k];
    if (yk === undefined) return;
    r.forEach((it, i) => {
      s += comp(it, x0 + ((i + 1) * W) / (r.length + 1), yk, 180, 'rung');
    });
  });

  const cur = asObj(opts['cur']);
  if (opts['cur']) {
    if (cur['top']) s += arrow(x1 - 24, y0, 0, cur['top'], x1 - 24, y0 - 10);
    const curRungs = Array.isArray(cur['rungs']) ? cur['rungs'] : [];
    curRungs.forEach((l, k) => {
      const yk = ys[k];
      if (yk !== undefined) {
        s += arrow(x1 - 24, yk, 180, l, x1 - 24, yk - 10);
      }
    });
  }
  const safeExtra = sanitizeSvgExtra(opts['extra']);
  return wrap(x1 + 55, yl + 48, s + safeExtra);
}

export function SYM(t: string): string {
  return wrap(
    110,
    56,
    `<line x1="12" y1="30" x2="98" y2="30" ${K}/>` + comp(t, 55, 30, 0, 'top')
  );
}

export function MM(d: string, cal: string, b: string, left = false): string {
  return wrap(
    210,
    150,
    `<rect x="10" y="5" width="190" height="140" rx="14" fill="${MM_BODY}" stroke="${C}" stroke-width="2"/>` +
      `<rect x="25" y="18" width="160" height="50" rx="4" fill="${MM_LCD}" stroke="${C}"/>` +
      `<text x="${left ? 35 : 175}" y="57" text-anchor="${left ? 'start' : 'end'}" font-family="Courier New,monospace" font-size="34" font-weight="700" fill="${MM_INK}">${esc(d)}</text>` +
      T(105, 94, `Calibre : ${cal}`, { fs: 14, c: MM_INK }) +
      T(105, 118, `Bornes utilisées : ${b}`, { fs: 12, w: 400, c: MM_INK })
  );
}

export function figs(l: readonly [string, string][]): string {
  if (!Array.isArray(l)) return '';
  return `<div class="figs">${l
    .filter((entry): entry is [string, string] => Array.isArray(entry))
    .map(([s, c]) => `<figure>${String(s ?? '')}<figcaption>${esc(c ?? '')}</figcaption></figure>`)
    .join('')}</div>`;
}

/* ================= GENERIC DIAGRAM PRIMITIVES ================= */

function wrapTxt(s: unknown, n: number): string[] {
  const words = String(s ?? '').split(' ');
  const lines: string[] = [];
  let cur = '';
  const limit = finitePos(n, 18);
  for (const word of words) {
    if (cur && (cur + ' ' + word).length > limit) {
      lines.push(cur);
      cur = word;
    } else {
      cur = cur ? `${cur} ${word}` : word;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function TX(x: number, y: number, s: unknown, o: Record<string, unknown> = {}): string {
  const opts = asObj(o);
  const fs = finitePos(opts['fs'], 13);
  const lines = wrapTxt(s, finitePos(opts['n'], 18));
  const lh = fs * 1.18;
  const y0 = y - ((lines.length - 1) * lh) / 2;
  const anchor = safeAnchor(opts['a'], 'middle');
  const weight = finitePos(opts['w'], 600);
  const col = safeColor(opts['c'], C);
  return `<text x="${x}" y="${y0}" font-size="${fs}" text-anchor="${anchor}" dominant-baseline="middle" font-family="Segoe UI,Arial,sans-serif" font-weight="${weight}" fill="${col}">${lines
    .map((line, i) => `<tspan x="${x}" dy="${i ? lh : 0}">${esc(line)}</tspan>`)
    .join('')}</text>`;
}

function svgw(w: number, h: number, inner: string, idPrefix?: string): string {
  const W = finitePos(w, 420);
  const H = finitePos(h, 240);
  const mid = `${normalizeIdPrefix(idPrefix)}-ah`;
  const body = String(inner ?? '').replace(/url\(#ah\)/g, `url(#${mid})`);
  return `<div class="fig"><svg viewBox="0 0 ${W} ${H}" width="100%" style="height:auto;display:block" xmlns="http://www.w3.org/2000/svg"><defs><marker id="${mid}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="${ARROW}"/></marker></defs>${body}</svg></div>`;
}

export interface TimelineOptions {
  bands?: [number, number, string, string?][];
  idPrefix?: string;
}

export function TL(ev: readonly [string, string][], o: TimelineOptions = {}): string {
  if (!Array.isArray(ev) || ev.length === 0) return '';
  const opts = asObj(o);
  const n = ev.length;
  const W = Math.max(760, n * 130);
  const x = (i: number): number => 84 + (i * (W - 168)) / Math.max(1, n - 1);
  const y = 150;
  let s = '';

  const bands = Array.isArray(opts['bands']) ? opts['bands'] : [];
  bands.forEach((band, k) => {
    if (!Array.isArray(band)) return;
    const a = clampNum(band[0], 0, -1e4, 1e4);
    const b = clampNum(band[1], a, -1e4, 1e4);
    const xa = x(a);
    const xb = x(b);
    if (!Number.isFinite(xa) || !Number.isFinite(xb)) return;
    const l = band[2] ?? '';
    const c2 = safeColor(band[3], palAt(k));
    s +=
      `<rect x="${xa}" y="${y - 9}" width="${Math.max(8, xb - xa)}" height="18" fill="${c2}" opacity=".25"/>` +
      TX((xa + xb) / 2, y + (k % 2 ? -120 : 120), l, { c: c2, fs: 14, w: 800, n: 30 });
  });

  s += `<line x1="20" y1="${y}" x2="${W - 15}" y2="${y}" stroke="${ACCENT}" stroke-width="4" marker-end="url(#ah)"/>`;

  ev.forEach((entry, i) => {
    if (!Array.isArray(entry)) return;
    const [d, l] = entry;
    const up = i % 2 === 0;
    const yy = up ? y - 62 : y + 62;
    s +=
      `<line x1="${x(i)}" y1="${y}" x2="${x(i)}" y2="${up ? y - 38 : y + 38}" stroke="${GUIDE}" stroke-dasharray="3 3"/>` +
      `<circle cx="${x(i)}" cy="${y}" r="7" fill="${BG}" stroke="${ACCENT}" stroke-width="3"/>` +
      TX(x(i), up ? y - 22 : y + 22, d, { c: DANGER, fs: 16, w: 800 }) +
      TX(x(i), yy, l, { fs: 14.5, n: 17, w: 600 });
  });

  return svgw(W, 300, s, typeof opts['idPrefix'] === 'string' ? opts['idPrefix'] : undefined);
}

export interface FlowOptions {
  bw?: number;
  bh?: number;
  plain?: boolean;
  idPrefix?: string;
}

export function FLOW(
  w: number,
  h: number,
  nodes: readonly [string, number, number, string, string?][],
  edges: readonly [string, string, string?][],
  o: FlowOptions = {}
): string {
  const opts = asObj(o);
  const W = clampPos(w, 440, 1, 1e5);
  const H = clampPos(h, 220, 1, 1e5);
  const bw = clampPos(opts['bw'], 150, 1, 1e4);
  const bh = clampPos(opts['bh'], 54, 1, 1e4);
  const nodeMap = new Map<string, { x: number; y: number; l: string; c: string }>();

  const safeNodes = Array.isArray(nodes) ? nodes : [];
  safeNodes.forEach((node, k) => {
    if (!Array.isArray(node)) return;
    const id = String(node[0] ?? '');
    const nx = clampNum(node[1], 0, -1e6, 1e6);
    const ny = clampNum(node[2], 0, -1e6, 1e6);
    const l = String(node[3] ?? '');
    const c2 = safeColor(node[4], palAt(k));
    nodeMap.set(id, { x: nx, y: ny, l, c: c2 });
  });

  let s = '';
  const safeEdges = Array.isArray(edges) ? edges : [];
  for (const edge of safeEdges) {
    if (!Array.isArray(edge)) continue;
    const A = nodeMap.get(String(edge[0] ?? ''));
    const B = nodeMap.get(String(edge[1] ?? ''));
    if (!A || !B) continue;
    const l = edge[2];
    const dx = B.x - A.x;
    const dy = B.y - A.y;
    const cl = (t: number): number =>
      Math.min(bw / 2 / Math.abs(dx || 1e-9), bh / 2 / Math.abs(dy || 1e-9), 0.5) * t;
    const k1 = cl(1);
    const x1 = A.x + dx * k1;
    const y1 = A.y + dy * k1;
    const x2 = B.x - dx * k1;
    const y2 = B.y - dy * k1;
    if (
      !Number.isFinite(x1) ||
      !Number.isFinite(y1) ||
      !Number.isFinite(x2) ||
      !Number.isFinite(y2)
    ) {
      continue;
    }
    s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${ARROW}" stroke-width="2.5" ${opts['plain'] ? '' : 'marker-end="url(#ah)"'}/>`;
    if (l) {
      s +=
        `<rect x="${(x1 + x2) / 2 - 58}" y="${(y1 + y2) / 2 - 11}" width="116" height="22" rx="6" fill="${BG}" opacity=".9"/>` +
        TX((x1 + x2) / 2, (y1 + y2) / 2, l, { fs: 11, c: DANGER, n: 22 });
    }
  }

  for (const node of nodeMap.values()) {
    s +=
      `<rect x="${node.x - bw / 2}" y="${node.y - bh / 2}" width="${bw}" height="${bh}" rx="10" fill="${node.c}" fill-opacity=".14" stroke="${node.c}" stroke-width="2"/>` +
      TX(node.x, node.y, node.l, { fs: 12.5, n: Math.round(bw / 8) });
  }

  return svgw(W, H, s, typeof opts['idPrefix'] === 'string' ? opts['idPrefix'] : undefined);
}

export interface ChainOptions {
  bw?: number;
  h?: number;
  c?: string[];
  idPrefix?: string;
}

export function CHAIN(steps: readonly string[], o: ChainOptions = {}): string {
  if (!Array.isArray(steps) || steps.length === 0) return '';
  const opts = asObj(o);
  const colors = Array.isArray(opts['c']) ? opts['c'] : [];
  const prefix = typeof opts['idPrefix'] === 'string' ? opts['idPrefix'] : undefined;

  if (steps.length >= 4) {
    const perRow = Math.ceil(steps.length / 2);
    const bw = 190;
    const g = 34;
    const rowH = 62;
    const rowGap = 38;
    const padX = 12;
    const padY = 12;
    const W = perRow * (bw + g) - g + padX * 2;
    const H = padY * 2 + rowH * 2 + rowGap;
    let s = '';

    steps.forEach((t, i) => {
      const row = i < perRow ? 0 : 1;
      const col = row === 0 ? i : i - perRow;
      const x = padX + col * (bw + g);
      const y = padY + row * (rowH + rowGap);
      const c = safeColor(colors[i], palAt(i));
      s +=
        `<rect x="${x}" y="${y}" width="${bw}" height="${rowH}" rx="10" fill="${c}" fill-opacity=".13" stroke="${c}" stroke-width="2"/>` +
        TX(x + bw / 2, y + rowH / 2, t, { fs: 12.5, n: Math.round(bw / 8.2) });

      if (i < steps.length - 1) {
        if (i !== perRow - 1) {
          const midY = y + rowH / 2;
          s += `<line x1="${x + bw + 4}" y1="${midY}" x2="${x + bw + g - 4}" y2="${midY}" stroke="${ARROW}" stroke-width="2.4" marker-end="url(#ah)"/>`;
        } else {
          // Serpentine elbow connector from end of row 1 down to start of row 2
          const endRow1X = x + bw / 2;
          const endRow1Y = y + rowH + 3;
          const bendY = padY + rowH + rowGap / 2;
          const startRow2X = padX + bw / 2;
          const startRow2Y = padY + rowH + rowGap - 4;
          s += `<path d="M${endRow1X},${endRow1Y} L${endRow1X},${bendY} L${startRow2X},${bendY} L${startRow2X},${startRow2Y}" fill="none" stroke="${ARROW}" stroke-width="2.4" stroke-linejoin="round" marker-end="url(#ah)"/>`;
        }
      }
    });

    return svgw(W, H, s, prefix);
  }

  const bw = clampPos(opts['bw'], 165, 1, 1e4);
  const g = 42;
  const W = steps.length * (bw + g) - g + 20;
  const H = clampPos(opts['h'], 92, 1, 1e4);
  let s = '';

  steps.forEach((t, i) => {
    const x = 10 + i * (bw + g);
    const c = safeColor(colors[i], palAt(i));
    s +=
      `<rect x="${x}" y="10" width="${bw}" height="${Math.max(1, H - 20)}" rx="10" fill="${c}" fill-opacity=".13" stroke="${c}" stroke-width="2"/>` +
      TX(x + bw / 2, H / 2, t, { fs: 12.5, n: Math.round(bw / 7.8) });
    if (i < steps.length - 1) {
      s += `<line x1="${x + bw + 4}" y1="${H / 2}" x2="${x + bw + g - 4}" y2="${H / 2}" stroke="${ARROW}" stroke-width="2.5" marker-end="url(#ah)"/>`;
    }
  });

  return svgw(W, H, s, prefix);
}

export interface CycleOptions {
  r?: number;
  center?: string;
  idPrefix?: string;
}

export function CYC(steps: readonly string[], o: CycleOptions = {}): string {
  if (!Array.isArray(steps) || steps.length === 0) return '';
  const opts = asObj(o);
  const n = steps.length;
  const R = clampPos(opts['r'], 125, 10, 1e4);
  const cx = R + 110;
  const cy = R + 50;
  const W = 2 * cx;
  const H = 2 * cy;
  let s = `<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${RING_TRACK}" stroke-width="3"/>`;

  steps.forEach((t, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    const am = a + Math.PI / n;
    const x = cx + R * Math.cos(a);
    const y = cy + R * Math.sin(a);
    const mx = cx + R * Math.cos(am);
    const my = cy + R * Math.sin(am);
    const deg = (am * 180) / Math.PI + 90;
    s +=
      `<g transform="translate(${mx},${my}) rotate(${deg})"><path d="M-6,-6L6,0L-6,6z" fill="${ARROW}"/></g>` +
      `<rect x="${x - 78}" y="${y - 24}" width="156" height="48" rx="10" fill="${SURFACE}" stroke="${palAt(i)}" stroke-width="2"/>` +
      TX(x, y, t, { fs: 12, n: 20 });
  });

  if (opts['center']) {
    s += TX(cx, cy, opts['center'], { fs: 14, w: 800, c: ACCENT, n: 16 });
  }
  return svgw(W, H, s, typeof opts['idPrefix'] === 'string' ? opts['idPrefix'] : undefined);
}

export interface TriOptions {
  v?: [string, string, string] | string[];
  s?: [string, string, string] | string[];
  idPrefix?: string;
}

export function TRI(o: TriOptions = {}): string {
  const opts = asObj(o);
  const rawV = Array.isArray(opts['v']) ? opts['v'] : ['A', 'B', 'C'];
  const rawS = Array.isArray(opts['s']) ? opts['s'] : ['', '', ''];
  const R = [70, 220];
  const Ppt = [70, 50];
  const Q = [360, 220];

  let s = `<polygon points="${R.join(',')} ${Ppt.join(',')} ${Q.join(',')}" fill="${TRI_FILL}" stroke="${ACCENT}" stroke-width="2.5"/><path d="M70,200H90V220" fill="none" stroke="${ACCENT}" stroke-width="2"/>`;
  s +=
    TX(52, 232, rawV[0] ?? 'A', { fs: 16, w: 800 }) +
    TX(52, 42, rawV[1] ?? 'B', { fs: 16, w: 800 }) +
    TX(378, 232, rawV[2] ?? 'C', { fs: 16, w: 800 });
  s +=
    TX(38, 135, rawS[0] ?? '', { fs: 14, c: DANGER, w: 700 }) +
    TX(215, 242, rawS[1] ?? '', { fs: 14, c: DANGER, w: 700 }) +
    TX(232, 118, rawS[2] ?? '', { fs: 14, c: DANGER, w: 700 });

  return svgw(420, 260, s, typeof opts['idPrefix'] === 'string' ? opts['idPrefix'] : undefined);
}

export interface BarsOptions {
  max?: number;
  c?: string;
  u?: string;
  t?: string;
  idPrefix?: string;
}

export function BARS(d: readonly [string, number][], o: BarsOptions = {}): string {
  if (!Array.isArray(d) || d.length === 0) return '';
  const opts = asObj(o);
  const rows = d.filter((row): row is [string, number] => Array.isArray(row));
  if (rows.length === 0) return '';
  const maxRaw = Math.max(0, ...rows.map((x) => finitePos(x[1], 0)));
  const optMax = finitePos(opts['max'], 0);
  const M = optMax || (Number.isFinite(maxRaw * 1.15) ? maxRaw * 1.15 : maxRaw) || 1;
  const bw = 60;
  const g = 26;
  const titleStr = typeof opts['t'] === 'string' ? opts['t'] : '';
  const W = Math.max(
    rows.length * (bw + g) + 70,
    titleStr ? Math.min(560, Math.max(400, titleStr.length * 7.2 + 30)) : 0
  );
  const H = 260;
  const y0 = 210;
  const sc = (v: number): number => {
    const ratio = finitePos(v, 0) / M;
    return Number.isFinite(ratio) ? ratio * 170 : 0;
  };

  let s = `<line x1="50" y1="${y0}" x2="${W - 10}" y2="${y0}" stroke="${AXIS}" stroke-width="2"/><line x1="50" y1="${y0}" x2="50" y2="25" stroke="${AXIS}" stroke-width="2"/>`;
  const unitStr = typeof opts['u'] === 'string' && opts['u'] ? ' ' + opts['u'] : '';

  rows.forEach(([l, rawV], i) => {
    const x = 64 + i * (bw + g);
    const v = finitePos(rawV, 0);
    const barH = Math.min(170, Math.max(0, sc(v)));
    const displayNum = finiteNum(rawV, 0);
    const col = safeColor(opts['c'], palAt(i));
    s +=
      `<rect x="${x}" y="${y0 - barH}" width="${bw}" height="${barH}" fill="${col}" opacity=".8"/>` +
      TX(x + bw / 2, y0 - barH - 10, fmt(displayNum) + unitStr, { fs: 12, w: 700 }) +
      TX(x + bw / 2, y0 + 22, l, { fs: 11.5, n: 12 });
  });

  if (titleStr) {
    s += TX(W / 2, 14, titleStr, {
      fs: 12.5,
      w: 800,
      c: ACCENT,
      n: Math.max(24, Math.floor((W - 24) / 7.5)),
    });
  }
  return svgw(W, H, s, typeof opts['idPrefix'] === 'string' ? opts['idPrefix'] : undefined);
}

export interface RingsOptions {
  idPrefix?: string;
}

export function RINGS(l: readonly [string, string][], o: RingsOptions = {}): string {
  if (!Array.isArray(l) || l.length === 0) return '';
  const opts = asObj(o);
  const rows = l.filter((entry): entry is [string, string] => Array.isArray(entry));
  if (rows.length === 0) return '';
  const n = rows.length;
  const R = 130;
  const cx = 150;
  const cy = 150;
  let s = '';

  rows.forEach(([_t, c], i) => {
    const r = R * (1 - (i / n) * 0.85);
    const fillCol = safeColor(c, palAt(i));
    s += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fillCol}" stroke="${AXIS}" stroke-width="1.5"/>`;
  });

  rows.forEach(([t], i) => {
    const r = R * (1 - (i / n) * 0.85) - (R * 0.85) / n / 2;
    const y = cy - r * 0.7 - 6 + i * 4;
    const x = cx + r * 0.7;
    s +=
      `<line x1="${x}" y1="${y}" x2="330" y2="${30 + i * 42}" stroke="${AXIS}"/>` +
      TX(335, 30 + i * 42, t, { a: 'start', fs: 13, n: 30 });
  });

  return svgw(560, 300, s, typeof opts['idPrefix'] === 'string' ? opts['idPrefix'] : undefined);
}

export interface NumberLineOptions {
  idPrefix?: string;
}

export function NL(
  a: number,
  b: number,
  marks: readonly [number, string][] = [],
  o: NumberLineOptions = {}
): string {
  let lo = finiteNum(a, NaN);
  let hi = finiteNum(b, NaN);
  if (
    !Number.isFinite(lo) ||
    !Number.isFinite(hi) ||
    hi <= lo ||
    Math.abs(lo) > 1e14 ||
    Math.abs(hi) > 1e14 ||
    !Number.isFinite(hi - lo)
  ) {
    lo = 0;
    hi = 10;
  }
  const W = 640;
  const span = hi - lo;
  const x = (v: number): number => 40 + ((v - lo) / span) * (W - 80);
  let s = `<line x1="20" y1="60" x2="${W - 15}" y2="60" stroke="${ACCENT}" stroke-width="2.5" marker-end="url(#ah)"/>`;

  const step = span > 40 ? Math.ceil(span / 20) : 1;
  const start = Math.ceil(lo);
  const end = Math.floor(hi);
  let tickCount = 0;
  for (let v = start; v <= end && tickCount < 64; tickCount += 1) {
    s +=
      `<line x1="${x(v)}" y1="54" x2="${x(v)}" y2="66" stroke="${ACCENT}" stroke-width="2"/>` +
      TX(x(v), 82, fmt(v), { fs: 12, w: 500 });
    const next = v + step;
    if (next <= v) break;
    v = next;
  }

  (Array.isArray(marks) ? marks : []).forEach((item) => {
    if (!Array.isArray(item)) return;
    const [rawV, l] = item;
    const v = finiteNum(rawV, NaN);
    if (!Number.isFinite(v)) return;
    const cx = x(v);
    if (!Number.isFinite(cx)) return;
    s +=
      `<circle cx="${cx}" cy="60" r="6" fill="${CURRENT}"/>` +
      TX(cx, 34, l, { fs: 14, c: CURRENT, w: 800 });
  });

  const opts = asObj(o);
  return svgw(W, 100, s, typeof opts['idPrefix'] === 'string' ? opts['idPrefix'] : undefined);
}

/* ================= V9 DOMAIN BUILDERS INFRASTRUCTURE ================= */

const V9_INK = 'var(--ink, #1e293b)';
const V9_SOFT = 'var(--ink-soft, #334155)';
const V9_MUTED = 'var(--muted, #64748b)';
const V9_SURF = 'var(--surface, #ffffff)';
const V9_SURF2 = 'var(--surface-2, #f1f5f9)';
const V9_BDR = 'var(--border-strong, #94a3b8)';
const V9_FONT = 'Segoe UI, system-ui, -apple-system, sans-serif';

function wrapV9(
  w: number,
  h: number,
  inner: string,
  cap?: unknown,
  aria?: unknown,
  idPrefix?: string
): string {
  const W = finitePos(w, 440);
  const H = finitePos(h, 220);
  const capStr = typeof cap === 'string' ? cap : '';
  const label = esc(aria || capStr || 'Schéma pédagogique');
  const prefix = normalizeIdPrefix(idPrefix);
  const raw = String(inner || '');
  const ids = [...raw.matchAll(/<marker\s+id="([^"]+)"/g)]
    .map((m) => m[1])
    .filter((id): id is string => Boolean(id));
  let scoped = raw.replace(
    /<marker\s+id="([^"]+)"/g,
    (_match, id: string) => `<marker id="${prefix}-${id}"`
  );
  for (const id of ids) {
    scoped = scoped.split(`url(#${id})`).join(`url(#${prefix}-${id})`);
  }
  return (
    `<div class="fig v9-svg-fig">` +
    `<svg viewBox="0 0 ${W} ${H}" width="100%" style="width:100%;height:auto;display:block;margin:0 auto" role="img" aria-label="${label}" xmlns="http://www.w3.org/2000/svg">` +
    scoped +
    `</svg>` +
    (capStr ? `<div class="cap v9-cap">${esc(capStr)}</div>` : '') +
    `</div>`
  );
}

function defsArrow(id: string, color = '#2563eb'): string {
  const col = safeColor(color, '#2563eb');
  return `<defs><marker id="${id}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,1 L9,5 L0,9 z" fill="${col}"/></marker></defs>`;
}

function prefixOf(cfg: Record<string, unknown>, explicit?: string): string | undefined {
  if (typeof explicit === 'string' && explicit) return explicit;
  return typeof cfg['idPrefix'] === 'string' ? cfg['idPrefix'] : undefined;
}

/* ============================================================================
 * 1. MATHÉMATIQUES : GEOM_PLANE, THALES, TRANSFO, GRAPH, SOLIDE, SCRATCH
 * ============================================================================ */

export interface GeomPlaneConfig {
  type?: string;
  kind?: string;
  pts?: string[];
  ab?: string;
  bc?: string;
  ac?: string;
  angle?: string;
  formula?: string;
  diag?: boolean;
  note?: string;
  a1?: string;
  a2?: string;
  r?: string;
  cap?: string;
  idPrefix?: string;
}

export function GEOM_PLANE(cfg: GeomPlaneConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const type = String(c['type'] || 'rect_tri');
  const cap = typeof c['cap'] === 'string' ? c['cap'] : '';
  const w = 440;
  const h = 230;
  let g = '';

  if (type === 'rect_tri' || type === 'trigo' || type === 'pythagore') {
    const pts = Array.isArray(c['pts']) ? c['pts'] : ['A', 'B', 'C'];
    const A = pts[0] ?? 'A';
    const B = pts[1] ?? 'B';
    const Cpt = pts[2] ?? 'C';
    const ab = c['ab'] !== undefined ? c['ab'] : type === 'trigo' ? 'Adjacent' : 'a = 3 cm';
    const bc = c['bc'] !== undefined ? c['bc'] : type === 'trigo' ? 'Opposé' : 'b = 4 cm';
    const ac = c['ac'] !== undefined ? c['ac'] : type === 'trigo' ? 'Hypoténuse' : 'c = ?';
    const ang = c['angle'] || (type === 'trigo' ? 'α' : '');
    const bx = 95,
      by = 185,
      ax = 345,
      ay = 185,
      cx = 95,
      cy = 48;

    g += `<polygon points="${bx},${by} ${ax},${ay} ${cx},${cy}" fill="rgba(37,99,235,0.08)" stroke="#2563eb" stroke-width="2.4" stroke-linejoin="round"/>`;
    g += `<polyline points="${bx},${by - 16} ${bx + 16},${by - 16} ${bx + 16},${by}" fill="rgba(220,38,38,0.12)" stroke="#dc2626" stroke-width="2"/>`;
    if (ang) {
      g += `<path d="M${ax - 38},${ay} A38,38 0 0,1 ${ax - 33},${ay - 18}" fill="rgba(217,119,6,0.2)" stroke="#d97706" stroke-width="2.2"/>`;
      g += `<text x="${ax - 54}" y="${ay - 10}" font-size="13" font-weight="700" fill="#d97706" font-family="${V9_FONT}">${esc(ang)}</text>`;
    }
    g += `<text x="${bx - 16}" y="${by + 16}" font-size="14" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(B)}</text>`;
    g += `<text x="${ax + 8}" y="${ay + 16}" font-size="14" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(A)}</text>`;
    g += `<text x="${cx - 14}" y="${cy - 8}" font-size="14" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(Cpt)}</text>`;
    g += `<text x="${(bx + ax) / 2}" y="${by + 20}" text-anchor="middle" font-size="12.5" font-weight="600" fill="#059669" font-family="${V9_FONT}">${esc(ab)}</text>`;
    g += `<text x="${bx - 12}" y="${(by + cy) / 2 + 4}" text-anchor="end" font-size="12.5" font-weight="600" fill="#7c3aed" font-family="${V9_FONT}">${esc(bc)}</text>`;
    g += `<text x="${(ax + cx) / 2 + 16}" y="${(ay + cy) / 2 - 8}" text-anchor="start" font-size="12.5" font-weight="700" fill="#dc2626" font-family="${V9_FONT}">${esc(ac)}</text>`;
    if (c['formula']) {
      g += `<rect x="235" y="24" width="188" height="32" rx="8" fill="${V9_SURF2}" stroke="${V9_BDR}" stroke-width="1"/>`;
      g += `<text x="329" y="45" text-anchor="middle" font-size="12" font-weight="700" fill="#2563eb" font-family="${V9_FONT}">${esc(c['formula'])}</text>`;
    }
  } else if (
    type === 'quadri' ||
    type === 'parallelo' ||
    type === 'losange' ||
    type === 'rectangle' ||
    type === 'carre'
  ) {
    const mode = String(c['kind'] || type);
    const pts = Array.isArray(c['pts']) ? c['pts'] : ['A', 'B', 'C', 'D'];
    const p: [number, number][] =
      mode === 'rectangle'
        ? [
            [95, 55],
            [345, 55],
            [345, 175],
            [95, 175],
          ]
        : mode === 'carre'
          ? [
              [155, 45],
              [285, 45],
              [285, 175],
              [155, 175],
            ]
          : mode === 'losange'
            ? [
                [220, 35],
                [340, 115],
                [220, 195],
                [100, 115],
              ]
            : [
                [125, 55],
                [345, 55],
                [305, 175],
                [85, 175],
              ];
    const p0 = p[0]!;
    const p1 = p[1]!;
    const p2 = p[2]!;
    const p3 = p[3]!;
    const poly = p.map((q) => q.join(',')).join(' ');
    g += `<polygon points="${poly}" fill="rgba(37,99,235,0.08)" stroke="#2563eb" stroke-width="2.4" stroke-linejoin="round"/>`;

    if (c['diag'] !== false) {
      g += `<line x1="${p0[0]}" y1="${p0[1]}" x2="${p2[0]}" y2="${p2[1]}" stroke="#059669" stroke-width="1.6" stroke-dasharray="5,4"/>`;
      g += `<line x1="${p1[0]}" y1="${p1[1]}" x2="${p3[0]}" y2="${p3[1]}" stroke="#059669" stroke-width="1.6" stroke-dasharray="5,4"/>`;
      const ox = (p0[0] + p2[0]) / 2;
      const oy = (p0[1] + p2[1]) / 2;
      g += `<circle cx="${ox}" cy="${oy}" r="3.5" fill="#dc2626"/>`;
      g += `<text x="${ox + 8}" y="${oy - 6}" font-size="12" font-weight="700" fill="#dc2626" font-family="${V9_FONT}">O</text>`;
      if (mode === 'losange') {
        g += `<rect x="${ox}" y="${oy - 10}" width="10" height="10" fill="none" stroke="#dc2626" stroke-width="1.6"/>`;
      } else if (mode === 'carre') {
        g += `<rect x="${ox}" y="${oy - 10}" width="10" height="10" transform="rotate(45 ${ox} ${oy})" fill="none" stroke="#dc2626" stroke-width="1.6"/>`;
      }
    }
    if (mode === 'rectangle' || mode === 'carre') {
      g += `<polyline points="${p0[0]},${p0[1] + 14} ${p0[0] + 14},${p0[1] + 14} ${p0[0] + 14},${p0[1]}" fill="none" stroke="#dc2626" stroke-width="1.8"/>`;
      g += `<polyline points="${p2[0]},${p2[1] - 14} ${p2[0] - 14},${p2[1] - 14} ${p2[0] - 14},${p2[1]}" fill="none" stroke="#dc2626" stroke-width="1.8"/>`;
    }
    const tick = (
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      n: number,
      col: string
    ): string => {
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      const nx = (-dy / len) * 6;
      const ny = (dx / len) * 6;
      const ux = (dx / len) * 3;
      const uy = (dy / len) * 3;
      let out = '';
      for (let i = 0; i < n; i++) {
        const off = (i - (n - 1) / 2) * 2;
        out += `<line x1="${mx + ux * off - nx}" y1="${my + uy * off - ny}" x2="${mx + ux * off + nx}" y2="${my + uy * off + ny}" stroke="${col}" stroke-width="2"/>`;
      }
      return out;
    };
    if (mode === 'carre' || mode === 'losange') {
      for (let i = 0; i < 4; i++) {
        const a = p[i]!;
        const b = p[(i + 1) % 4]!;
        g += tick(a[0], a[1], b[0], b[1], 1, '#d97706');
      }
    } else {
      g += tick(p0[0], p0[1], p1[0], p1[1], 2, '#d97706');
      g += tick(p2[0], p2[1], p3[0], p3[1], 2, '#d97706');
      g += tick(p1[0], p1[1], p2[0], p2[1], 1, '#7c3aed');
      g += tick(p3[0], p3[1], p0[0], p0[1], 1, '#7c3aed');
    }
    const offs: readonly [number, number][] = [
      [-14, -8],
      [10, -8],
      [10, 16],
      [-14, 16],
    ];
    p.forEach((pt, i) => {
      const off = offs[i] ?? [0, 0];
      g += `<text x="${pt[0] + off[0]}" y="${pt[1] + off[1]}" font-size="14" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(pts[i] ?? '')}</text>`;
    });
    if (c['note']) {
      g += `<text x="220" y="218" text-anchor="middle" font-size="11.5" font-weight="600" fill="${V9_MUTED}" font-family="${V9_FONT}">${esc(c['note'])}</text>`;
    }
  } else if (type === 'angles') {
    g += `<line x1="40" y1="70" x2="400" y2="70" stroke="#2563eb" stroke-width="2.4"/>`;
    g += `<line x1="40" y1="160" x2="400" y2="160" stroke="#2563eb" stroke-width="2.4"/>`;
    g += `<line x1="120" y1="25" x2="310" y2="205" stroke="${V9_INK}" stroke-width="2"/>`;
    g += `<text x="382" y="62" font-size="12" font-weight="700" fill="#2563eb" font-family="${V9_FONT}">(d₁)</text>`;
    g += `<text x="382" y="152" font-size="12" font-weight="700" fill="#2563eb" font-family="${V9_FONT}">(d₂)</text>`;
    g += `<path d="M196,70 A26,26 0 0,1 185,90" fill="rgba(220,38,38,0.22)" stroke="#dc2626" stroke-width="2"/>`;
    g += `<path d="M236,160 A26,26 0 0,1 247,140" fill="rgba(220,38,38,0.22)" stroke="#dc2626" stroke-width="2"/>`;
    g += `<text x="195" y="96" font-size="12" font-weight="700" fill="#dc2626" font-family="${V9_FONT}">${esc(c['a1'] || 'α')}</text>`;
    g += `<text x="220" y="148" font-size="12" font-weight="700" fill="#dc2626" font-family="${V9_FONT}">${esc(c['a2'] || 'α')}</text>`;
    g += `<text x="220" y="218" text-anchor="middle" font-size="12" font-weight="600" fill="${V9_SOFT}" font-family="${V9_FONT}">${esc(c['note'] || '(d₁) // (d₂) ⇒ angles alternes-internes égaux')}</text>`;
  } else if (type === 'cercle_aire') {
    const cx = 140,
      cy = 115,
      r = 68;
    g += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="rgba(37,99,235,0.08)" stroke="#2563eb" stroke-width="2.4"/>`;
    g += `<circle cx="${cx}" cy="${cy}" r="3.5" fill="#dc2626"/>`;
    g += `<line x1="${cx}" y1="${cy}" x2="${cx + r}" y2="${cy}" stroke="#dc2626" stroke-width="2.2"/>`;
    g += `<text x="${cx - 12}" y="${cy + 5}" font-size="13" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">O</text>`;
    g += `<text x="${cx + r / 2}" y="${cy - 8}" text-anchor="middle" font-size="12.5" font-weight="700" fill="#dc2626" font-family="${V9_FONT}">${esc(c['r'] || 'r')}</text>`;
    g += `<rect x="238" y="58" width="185" height="110" rx="10" fill="${V9_SURF2}" stroke="${V9_BDR}"/>`;
    g += `<text x="330" y="88" text-anchor="middle" font-size="13" font-weight="700" fill="#2563eb" font-family="${V9_FONT}">Périmètre = 2 × π × r</text>`;
    g += `<text x="330" y="118" text-anchor="middle" font-size="13" font-weight="700" fill="#059669" font-family="${V9_FONT}">Aire = π × r²</text>`;
    g += `<text x="330" y="148" text-anchor="middle" font-size="11.5" fill="${V9_MUTED}" font-family="${V9_FONT}">π ≈ 3,14</text>`;
  }

  return wrapV9(w, h, g, cap, cap || 'Figure géométrique codée', prefixOf(c, idPrefix));
}

export interface ThalesConfig {
  mode?: string;
  pts?: string[];
  k?: number;
  am?: string;
  ab?: string;
  mn?: string;
  bc?: string;
  formula?: string;
  quiz?: boolean;
  cap?: string;
  idPrefix?: string;
}

export function THALES(cfg: ThalesConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const mode = String(c['mode'] || 'triangle');
  const pts = Array.isArray(c['pts']) ? c['pts'] : ['A', 'M', 'B', 'N', 'C'];
  const A = String(pts[0] ?? 'A');
  const M = String(pts[1] ?? 'M');
  const B = String(pts[2] ?? 'B');
  const N = String(pts[3] ?? 'N');
  const Cpt = String(pts[4] ?? 'C');
  const w = 440,
    h = 230;
  let g = '';

  if (mode === 'papillon') {
    const ax = 220,
      ay = 115;
    const bx = 95,
      by = 45,
      cx = 345,
      cy = 45;
    const mx = 309,
      my = 165,
      nx = 131,
      ny = 165;
    g += `<polygon points="${ax},${ay} ${bx},${by} ${cx},${cy}" fill="rgba(37,99,235,0.08)" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<polygon points="${ax},${ay} ${mx},${my} ${nx},${ny}" fill="rgba(5,150,105,0.10)" stroke="#059669" stroke-width="2.2"/>`;
    g += `<line x1="${bx}" y1="${by}" x2="${cx}" y2="${cy}" stroke="#dc2626" stroke-width="2.6"/>`;
    g += `<line x1="${nx}" y1="${ny}" x2="${mx}" y2="${my}" stroke="#dc2626" stroke-width="2.6"/>`;
    g += `<text x="${ax + 12}" y="${ay + 4}" font-size="13.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(A)}</text>`;
    g += `<text x="${bx - 16}" y="${by + 4}" font-size="13.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(B)}</text>`;
    g += `<text x="${cx + 8}" y="${cy + 4}" font-size="13.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(Cpt)}</text>`;
    g += `<text x="${mx + 8}" y="${my + 12}" font-size="13.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(M)}</text>`;
    g += `<text x="${nx - 16}" y="${ny + 12}" font-size="13.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(N)}</text>`;
    if (c['bc'])
      g += `<text x="220" y="36" text-anchor="middle" font-size="12" font-weight="700" fill="#dc2626" font-family="${V9_FONT}">${esc(c['bc'])}</text>`;
    if (c['mn'])
      g += `<text x="220" y="182" text-anchor="middle" font-size="12" font-weight="700" fill="#dc2626" font-family="${V9_FONT}">${esc(c['mn'])}</text>`;
  } else {
    const ax = 220,
      ay = 28;
    const bx = 85,
      by = 188,
      cx = 355,
      cy = 188;
    const k = Math.max(0.15, Math.min(0.9, finitePos(c['k'], 0.55)));
    const mx = ax + (bx - ax) * k,
      my = ay + (by - ay) * k;
    const nx = ax + (cx - ax) * k,
      ny = ay + (cy - ay) * k;
    g += `<polygon points="${ax},${ay} ${bx},${by} ${cx},${cy}" fill="rgba(37,99,235,0.06)" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<polygon points="${ax},${ay} ${mx},${my} ${nx},${ny}" fill="rgba(5,150,105,0.10)" stroke="none"/>`;
    g += `<line x1="${mx}" y1="${my}" x2="${nx}" y2="${ny}" stroke="#dc2626" stroke-width="2.5"/>`;
    g += `<line x1="${bx}" y1="${by}" x2="${cx}" y2="${cy}" stroke="#dc2626" stroke-width="2.5"/>`;
    g += `<text x="${ax}" y="${ay - 8}" text-anchor="middle" font-size="14" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(A)}</text>`;
    g += `<text x="${mx - 18}" y="${my + 4}" font-size="13.5" font-weight="700" fill="#059669" font-family="${V9_FONT}">${esc(M)}</text>`;
    g += `<text x="${nx + 8}" y="${ny + 4}" font-size="13.5" font-weight="700" fill="#059669" font-family="${V9_FONT}">${esc(N)}</text>`;
    g += `<text x="${bx - 16}" y="${by + 10}" font-size="14" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(B)}</text>`;
    g += `<text x="${cx + 8}" y="${cy + 10}" font-size="14" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(Cpt)}</text>`;
    if (c['am'])
      g += `<text x="${(ax + mx) / 2 - 10}" y="${(ay + my) / 2 - 2}" text-anchor="end" font-size="11.5" font-weight="600" fill="#059669" font-family="${V9_FONT}">${esc(c['am'])}</text>`;
    if (c['ab']) {
      g += `<line x1="${ax - 24}" y1="${ay}" x2="${bx - 24}" y2="${by}" stroke="#2563eb" stroke-width="1.2" stroke-dasharray="3,3"/>`;
      g += `<text x="${(ax + bx) / 2 - 34}" y="${(ay + by) / 2 + 8}" text-anchor="end" font-size="11.5" font-weight="600" fill="#2563eb" font-family="${V9_FONT}">${esc(c['ab'])}</text>`;
    }
    if (c['mn'])
      g += `<text x="220" y="${my - 6}" text-anchor="middle" font-size="12" font-weight="700" fill="#dc2626" font-family="${V9_FONT}">${esc(c['mn'])}</text>`;
    if (c['bc'])
      g += `<text x="220" y="${by + 16}" text-anchor="middle" font-size="12" font-weight="700" fill="#dc2626" font-family="${V9_FONT}">${esc(c['bc'])}</text>`;
  }

  const quiz = Boolean(c['quiz']);
  const fTxt =
    c['formula'] ||
    (quiz
      ? `(${M}${N}) // (${B}${Cpt})`
      : `(${M}${N}) // (${B}${Cpt})  ⇒  ${A}${M}/${A}${B} = ${A}${N}/${A}${Cpt} = ${M}${N}/${B}${Cpt}`);
  g += `<text x="220" y="218" text-anchor="middle" font-size="12" font-weight="700" fill="#2563eb" font-family="${V9_FONT}">${esc(fTxt)}</text>`;
  return wrapV9(w, h, g, c['cap'], 'Configuration de Thalès', prefixOf(c, idPrefix));
}

export interface TransfoConfig {
  mode?: string;
  quiz?: boolean;
  k?: number | string;
  cap?: string;
  idPrefix?: string;
}

export function TRANSFO(cfg: TransfoConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const mode = String(c['mode'] || 'translation');
  const quiz = Boolean(c['quiz']);
  const w = 440,
    h = 210;
  let g = defsArrow('v9tr', '#dc2626');

  if (mode === 'axiale') {
    g += `<line x1="220" y1="20" x2="220" y2="185" stroke="#dc2626" stroke-width="2.4" stroke-dasharray="6,4"/>`;
    g += `<text x="228" y="34" font-size="12" font-weight="700" fill="#dc2626" font-family="${V9_FONT}">${quiz ? '(d)' : 'Axe (d)'}</text>`;
    g += `<polygon points="90,65 165,55 150,145" fill="rgba(37,99,235,0.14)" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<polygon points="350,65 275,55 290,145" fill="rgba(5,150,105,0.14)" stroke="#059669" stroke-width="2.2"/>`;
    g += `<line x1="165" y1="55" x2="275" y2="55" stroke="${V9_MUTED}" stroke-width="1.3" stroke-dasharray="3,3"/>`;
    g += `<rect x="220" y="55" width="9" height="9" fill="none" stroke="#dc2626" stroke-width="1.5"/>`;
    g += `<text x="125" y="168" text-anchor="middle" font-size="12" font-weight="700" fill="#2563eb" font-family="${V9_FONT}">Figure F</text>`;
    g += `<text x="315" y="168" text-anchor="middle" font-size="12" font-weight="700" fill="#059669" font-family="${V9_FONT}">${quiz ? "Figure F'" : "Symétrique F'"}</text>`;
  } else if (mode === 'centrale') {
    g += `<polygon points="85,55 165,45 145,115" fill="rgba(37,99,235,0.14)" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<polygon points="355,145 275,155 295,85" fill="rgba(5,150,105,0.14)" stroke="#059669" stroke-width="2.2"/>`;
    g += `<line x1="165" y1="45" x2="275" y2="155" stroke="${V9_MUTED}" stroke-width="1.4" stroke-dasharray="4,3"/>`;
    g += `<circle cx="220" cy="100" r="4.5" fill="#dc2626"/>`;
    g += `<text x="228" y="96" font-size="13" font-weight="700" fill="#dc2626" font-family="${V9_FONT}">${quiz ? 'O' : 'O (demi-tour 180°)'}</text>`;
    g += `<text x="120" y="138" text-anchor="middle" font-size="12" font-weight="700" fill="#2563eb" font-family="${V9_FONT}">F</text>`;
    g += `<text x="320" y="75" text-anchor="middle" font-size="12" font-weight="700" fill="#059669" font-family="${V9_FONT}">F'</text>`;
  } else if (mode === 'homothetie') {
    const ox = 55,
      oy = 110;
    g += `<circle cx="${ox}" cy="${oy}" r="4" fill="#dc2626"/>`;
    g += `<text x="${ox - 14}" y="${oy + 4}" font-size="13" font-weight="700" fill="#dc2626" font-family="${V9_FONT}">O</text>`;
    const p1: [number, number][] = [
      [140, 82],
      [190, 72],
      [175, 132],
    ];
    const p2: [number, number][] = p1.map(([x, y]) => [ox + (x - ox) * 2, oy + (y - oy) * 2]);
    p2.forEach(([x2, y2]) => {
      g += `<line x1="${ox}" y1="${oy}" x2="${x2}" y2="${y2}" stroke="${V9_MUTED}" stroke-width="1.2" stroke-dasharray="4,3"/>`;
    });
    g += `<polygon points="${p1.map((q) => q.join(',')).join(' ')}" fill="rgba(37,99,235,0.16)" stroke="#2563eb" stroke-width="2"/>`;
    g += `<polygon points="${p2.map((q) => q.join(',')).join(' ')}" fill="rgba(5,150,105,0.12)" stroke="#059669" stroke-width="2.2"/>`;
    g += `<text x="165" y="152" text-anchor="middle" font-size="12" font-weight="700" fill="#2563eb" font-family="${V9_FONT}">F</text>`;
    g += `<text x="320" y="175" text-anchor="middle" font-size="12" font-weight="700" fill="#059669" font-family="${V9_FONT}">${quiz ? "F'" : `F' (rapport k = ${esc(c['k'] || '2')})`}</text>`;
  } else {
    g += `<polygon points="75,70 155,55 135,145" fill="rgba(37,99,235,0.14)" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<polygon points="245,85 325,70 305,160" fill="rgba(5,150,105,0.14)" stroke="#059669" stroke-width="2.2"/>`;
    g += `<line x1="155" y1="55" x2="320" y2="69" stroke="#dc2626" stroke-width="2.2" marker-end="url(#v9tr)"/>`;
    g += `<line x1="75" y1="70" x2="240" y2="84" stroke="#dc2626" stroke-width="1.6" stroke-dasharray="4,3" marker-end="url(#v9tr)"/>`;
    if (!quiz)
      g += `<text x="235" y="52" text-anchor="middle" font-size="12" font-weight="700" fill="#dc2626" font-family="${V9_FONT}">Glissement (même direction, sens, longueur)</text>`;
    g += `<text x="112" y="168" text-anchor="middle" font-size="12" font-weight="700" fill="#2563eb" font-family="${V9_FONT}">Figure F</text>`;
    g += `<text x="285" y="182" text-anchor="middle" font-size="12" font-weight="700" fill="#059669" font-family="${V9_FONT}">Image F'</text>`;
  }
  return wrapV9(w, h, g, c['cap'], 'Transformation géométrique', prefixOf(c, idPrefix));
}

export interface GraphLineSpec {
  a?: number;
  b?: number;
  color?: string;
  label?: string;
  quizLabel?: string;
}

export interface GraphConfig {
  mode?: string;
  quiz?: boolean;
  data?: Array<{ lbl: string; v: number; col?: string }>;
  yLbl?: string;
  title?: string;
  min?: number;
  q1?: number;
  med?: number;
  q3?: number;
  max?: number;
  a?: number;
  b?: number;
  label?: string;
  lines?: GraphLineSpec[];
  points?: [number, number, string?][];
  cap?: string;
  idPrefix?: string;
}

export function GRAPH(cfg: GraphConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const mode = String(c['mode'] || 'cartesian');
  const quiz = Boolean(c['quiz']);
  const w = 440,
    h = 240;
  const pref = prefixOf(c, idPrefix);

  if (mode === 'hist' || mode === 'histo' || mode === 'bars' || mode === 'batons') {
    const rawData = Array.isArray(c['data'])
      ? c['data']
      : [
          { lbl: '[0;5[', v: 3 },
          { lbl: '[5;10[', v: 7 },
          { lbl: '[10;15[', v: 11 },
          { lbl: '[15;20]', v: 5 },
        ];
    const data = rawData.map((d) => asObj(d));
    const maxV = Math.max(1, ...data.map((d) => finitePos(d['v'], 0)));
    const x0 = 56,
      y0 = 192,
      plotW = 356,
      plotH = 148;
    const isHist = mode === 'hist' || mode === 'histo';
    const gap = isHist ? 2 : 16;
    const bw = Math.max(18, (plotW - gap * (data.length + 1)) / Math.max(1, data.length));
    let g = defsArrow('v9ax', V9_INK);

    for (let s = 1; s <= 4; s++) {
      const val = Math.round((maxV / 4) * s);
      const gy = y0 - (plotH * s) / 4;
      g += `<line x1="${x0}" y1="${gy.toFixed(1)}" x2="${x0 + plotW}" y2="${gy.toFixed(1)}" stroke="${V9_BDR}" stroke-opacity="0.35" stroke-dasharray="3,3"/>`;
      g += `<text x="${x0 - 8}" y="${(gy + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="${V9_MUTED}" font-family="${V9_FONT}">${val}</text>`;
    }
    g += `<line x1="${x0}" y1="${y0}" x2="${x0 + plotW + 10}" y2="${y0}" stroke="${V9_INK}" stroke-width="1.8" marker-end="url(#v9ax)"/>`;
    g += `<line x1="${x0}" y1="${y0}" x2="${x0}" y2="${y0 - plotH - 12}" stroke="${V9_INK}" stroke-width="1.8" marker-end="url(#v9ax)"/>`;
    g += `<text x="${x0 + 8}" y="${y0 - plotH - 6}" font-size="10.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(c['yLbl'] || 'Effectif')}</text>`;
    const palette = ['#2563eb', '#059669', '#d97706', '#7c3aed', '#0891b2', '#dc2626'];
    data.forEach((d, i) => {
      const v = finitePos(d['v'], 0);
      const bh = (v / maxV) * plotH;
      const bx = x0 + gap + i * (bw + gap);
      const by = y0 - bh;
      const col = safeColor(d['col'], palette[i % palette.length] ?? '#2563eb');
      g += `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="${isHist ? 2 : 5}" fill="${col}" fill-opacity="0.78" stroke="${col}" stroke-width="1.6"/>`;
      if (!quiz)
        g += `<text x="${(bx + bw / 2).toFixed(1)}" y="${(by - 5).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${v}</text>`;
      g += `<text x="${(bx + bw / 2).toFixed(1)}" y="${y0 + 16}" text-anchor="middle" font-size="10" font-weight="600" fill="${V9_SOFT}" font-family="${V9_FONT}">${esc(d['lbl'] ?? '')}</text>`;
    });
    g += `<text x="220" y="228" text-anchor="middle" font-size="11" font-weight="700" fill="${V9_MUTED}" font-family="${V9_FONT}">${esc(c['title'] || (isHist ? 'Histogramme des effectifs par classe' : 'Diagramme en bâtons / barres'))}</text>`;
    return wrapV9(w, h, g, c['cap'], 'Graphique statistique', pref);
  }

  if (mode === 'box' || mode === 'boxplot') {
    const clampBox = (v: number): number => Math.max(-1e12, Math.min(1e12, v));
    const min = clampBox(finiteNum(c['min'], 4));
    const q1 = clampBox(finiteNum(c['q1'], 8));
    const med = clampBox(finiteNum(c['med'], 12));
    const q3 = clampBox(finiteNum(c['q3'], 15));
    const max = clampBox(finiteNum(c['max'], 19));
    const lo = Math.min(0, min - 2);
    const hi = Math.max(lo + 2, Math.max(20, max + 1));
    const span = hi - lo;
    const halfSpan = hi / 2 - lo / 2;
    const mapX = (v: number): number => {
      if (Number.isFinite(span) && span > 0) {
        const res = 38 + ((v - lo) / span) * 364;
        if (Number.isFinite(res)) return res;
      }
      if (Number.isFinite(halfSpan) && halfSpan > 0) {
        const res = 38 + ((v / 2 - lo / 2) / halfSpan) * 364;
        if (Number.isFinite(res)) return res;
      }
      return 220;
    };
    let g = '';
    g += `<text x="220" y="28" text-anchor="middle" font-size="12.5" font-weight="800" fill="${V9_INK}" font-family="${V9_FONT}">${esc(c['title'] || 'Diagramme en boîte (boîte à moustaches)')}</text>`;
    g += `<line x1="34" y1="168" x2="408" y2="168" stroke="${V9_INK}" stroke-width="1.8"/>`;
    const tickStep = Math.max(2, Math.ceil((hi - lo) / 14));
    let tickCount = 0;
    for (let v = lo; v <= hi && tickCount < 32; tickCount += 1) {
      const tx = mapX(v);
      g += `<line x1="${tx.toFixed(1)}" y1="164" x2="${tx.toFixed(1)}" y2="173" stroke="${V9_INK}" stroke-width="1.2"/>`;
      g += `<text x="${tx.toFixed(1)}" y="187" text-anchor="middle" font-size="9.5" fill="${V9_MUTED}" font-family="${V9_FONT}">${v}</text>`;
      const next = v + tickStep;
      if (next <= v) break;
      v = next;
    }
    const xMin = mapX(min),
      xQ1 = mapX(q1),
      xMed = mapX(med),
      xQ3 = mapX(q3),
      xMax = mapX(max);
    g += `<line x1="${xMin.toFixed(1)}" y1="104" x2="${xQ1.toFixed(1)}" y2="104" stroke="#2563eb" stroke-width="2.4"/>`;
    g += `<line x1="${xQ3.toFixed(1)}" y1="104" x2="${xMax.toFixed(1)}" y2="104" stroke="#2563eb" stroke-width="2.4"/>`;
    g += `<line x1="${xMin.toFixed(1)}" y1="86" x2="${xMin.toFixed(1)}" y2="122" stroke="#2563eb" stroke-width="2.4"/>`;
    g += `<line x1="${xMax.toFixed(1)}" y1="86" x2="${xMax.toFixed(1)}" y2="122" stroke="#2563eb" stroke-width="2.4"/>`;
    const boxLeft = Math.min(xQ1, xQ3);
    const boxWidth = Math.max(2, Math.abs(xQ3 - xQ1));
    g += `<rect x="${boxLeft.toFixed(1)}" y="74" width="${boxWidth.toFixed(1)}" height="60" rx="4" fill="rgba(37,99,235,0.18)" stroke="#2563eb" stroke-width="2.4"/>`;
    g += `<line x1="${xMed.toFixed(1)}" y1="74" x2="${xMed.toFixed(1)}" y2="134" stroke="#dc2626" stroke-width="3.2"/>`;
    const labels: [number, number, string, string][] = [
      [xMin, 66, quiz ? 'Min' : `Min=${min}`, V9_INK],
      [xQ1, 150, quiz ? 'Q1' : `Q1=${q1}`, V9_INK],
      [xMed, 64, quiz ? 'Méd.' : `Méd=${med}`, V9_INK],
      [xQ3, 150, quiz ? 'Q3' : `Q3=${q3}`, V9_INK],
      [xMax, 66, quiz ? 'Max' : `Max=${max}`, V9_INK],
    ];
    labels.forEach(([lx, ly, txt, col]) => {
      g += `<text x="${lx.toFixed(1)}" y="${ly}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${col}" font-family="${V9_FONT}">${esc(txt)}</text>`;
    });
    g += `<text x="220" y="216" text-anchor="middle" font-size="10.5" font-weight="600" fill="${V9_MUTED}" font-family="${V9_FONT}">${quiz ? 'Étendue = Max − Min • Écart interquartile = Q3 − Q1' : `Étendue = ${max - min}  •  Écart interquartile = ${q3 - q1}`}</text>`;
    return wrapV9(w, h, g, c['cap'], 'Diagramme en boîte statistique', pref);
  }

  const ox = 200,
    oy = 130,
    sc = 24;
  const xmin = -6,
    xmax = 7,
    ymin = -4,
    ymax = 4;
  let g = defsArrow('v9ax', V9_INK);
  for (let x = xmin; x <= xmax; x++) {
    const px = ox + x * sc;
    g += `<line x1="${px}" y1="${oy - ymax * sc}" x2="${px}" y2="${oy - ymin * sc}" stroke="${V9_BDR}" stroke-opacity="0.35" stroke-width="1"/>`;
  }
  for (let y = ymin; y <= ymax; y++) {
    const py = oy - y * sc;
    g += `<line x1="${ox + xmin * sc}" y1="${py}" x2="${ox + xmax * sc}" y2="${py}" stroke="${V9_BDR}" stroke-opacity="0.35" stroke-width="1"/>`;
  }
  g += `<line x1="${ox + xmin * sc - 8}" y1="${oy}" x2="${ox + xmax * sc + 12}" y2="${oy}" stroke="${V9_INK}" stroke-width="1.8" marker-end="url(#v9ax)"/>`;
  g += `<line x1="${ox}" y1="${oy - ymin * sc + 8}" x2="${ox}" y2="${oy - ymax * sc - 12}" stroke="${V9_INK}" stroke-width="1.8" marker-end="url(#v9ax)"/>`;
  g += `<text x="${ox + xmax * sc + 16}" y="${oy + 4}" font-size="12" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">x</text>`;
  g += `<text x="${ox + 8}" y="${oy - ymax * sc - 8}" font-size="12" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">y</text>`;
  g += `<text x="${ox - 10}" y="${oy + 13}" font-size="10.5" fill="${V9_MUTED}" font-family="${V9_FONT}">0</text>`;
  if (!quiz) {
    for (let x = -5; x <= 6; x += 2) {
      if (x === 0) continue;
      g += `<text x="${ox + x * sc}" y="${oy + 13}" text-anchor="middle" font-size="9.5" fill="${V9_MUTED}" font-family="${V9_FONT}">${x}</text>`;
    }
    for (let y = -3; y <= 3; y += 1) {
      if (y === 0) continue;
      g += `<text x="${ox - 8}" y="${oy - y * sc + 3}" text-anchor="end" font-size="9.5" fill="${V9_MUTED}" font-family="${V9_FONT}">${y}</text>`;
    }
  }
  const rawLines = Array.isArray(c['lines'])
    ? c['lines']
    : [
        {
          a: finiteNum(c['a'], 1),
          b: finiteNum(c['b'], 1),
          color: '#2563eb',
          label: c['label'] || (quiz ? 'Droite (d)' : 'f(x) = ax + b'),
        },
      ];
  rawLines.forEach((rawLn, idx) => {
    const ln = asObj(rawLn);
    const a = finiteNum(ln['a'], 1);
    const b = finiteNum(ln['b'], 0);
    const col = safeColor(ln['color'], idx === 0 ? '#2563eb' : '#059669');
    const pts: [number, number][] = [];
    for (let x = xmin; x <= xmax; x += 0.25) {
      const y = a * x + b;
      if (y >= ymin - 0.3 && y <= ymax + 0.3) pts.push([ox + x * sc, oy - y * sc]);
    }
    if (pts.length >= 2) {
      const p0 = pts[0]!;
      const p1 = pts[pts.length - 1]!;
      g += `<line x1="${p0[0].toFixed(1)}" y1="${p0[1].toFixed(1)}" x2="${p1[0].toFixed(1)}" y2="${p1[1].toFixed(1)}" stroke="${col}" stroke-width="2.6"/>`;
      if (!quiz && b >= ymin && b <= ymax) {
        g += `<circle cx="${ox}" cy="${oy - b * sc}" r="4" fill="#dc2626"/>`;
      }
      const lblRaw = quiz ? ln['quizLabel'] || 'Courbe de f' : ln['label'];
      if (lblRaw) {
        const lblStr = String(lblRaw);
        const fs = lblStr.length > 22 ? 10 : 11;
        const lw = Math.min(230, Math.max(120, Math.round(lblStr.length * (fs * 0.64) + 22)));
        const lx = w - lw - 8;
        g += `<rect x="${lx}" y="${16 + idx * 26}" width="${lw}" height="22" rx="6" fill="${V9_SURF}" stroke="${col}" stroke-width="1.4"/>`;
        g += `<text x="${lx + lw / 2}" y="${31 + idx * 26}" text-anchor="middle" font-size="${fs}" font-weight="700" fill="${col}" font-family="${V9_FONT}">${esc(lblStr)}</text>`;
      }
    }
  });
  const points = Array.isArray(c['points']) ? c['points'] : [];
  for (const pt of points) {
    if (!Array.isArray(pt)) continue;
    const px = finiteNum(pt[0], NaN);
    const py = finiteNum(pt[1], NaN);
    if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
    const lbl = pt[2];
    const sx = ox + px * sc,
      sy = oy - py * sc;
    if (!Number.isFinite(sx) || !Number.isFinite(sy) || !Number.isFinite(sx + 7) || !Number.isFinite(sy - 6)) {
      continue;
    }
    g += `<circle cx="${sx}" cy="${sy}" r="4.2" fill="#d97706" stroke="${V9_SURF}" stroke-width="1.5"/>`;
    if (lbl)
      g += `<text x="${sx + 7}" y="${sy - 6}" font-size="11" font-weight="700" fill="#d97706" font-family="${V9_FONT}">${esc(lbl)}</text>`;
  }
  return wrapV9(w, h, g, c['cap'], 'Repère cartésien et fonction', pref);
}

export interface SolideConfig {
  kind?: string;
  patron?: boolean;
  quiz?: boolean;
  base?: string;
  L?: string;
  l?: string;
  h?: string;
  r?: string;
  cap?: string;
  idPrefix?: string;
}

export function SOLIDE(cfg: SolideConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  let kind = String(c['kind'] || 'pave');
  if (c['patron'] && !kind.startsWith('patron_')) {
    kind =
      kind === 'cylindre'
        ? 'patron_cylindre'
        : kind === 'pyramide'
          ? 'patron_pyramide'
          : kind === 'cube'
            ? 'patron_cube'
            : 'patron_pave';
  }
  const quiz = Boolean(c['quiz']);
  let w = 400;
  let h = quiz ? 200 : 288;
  const pref = prefixOf(c, idPrefix);
  let g = '';

  if (kind === 'patron_cube') {
    w = 400;
    h = 260;
    const s = 44,
      ox = 112,
      oy = 74;
    const cells: [number, number][] = [
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
      [1, -1],
      [1, 1],
    ];
    cells.forEach(([cx, cy]) => {
      g += `<rect x="${ox + cx * s}" y="${oy + cy * s}" width="${s}" height="${s}" fill="rgba(37,99,235,0.12)" stroke="#2563eb" stroke-width="2"/>`;
    });
    g += `<line x1="${ox + s}" y1="${oy}" x2="${ox + 2 * s}" y2="${oy}" stroke="#dc2626" stroke-width="1.8" stroke-dasharray="4,3"/>`;
    g += `<line x1="${ox + s}" y1="${oy + s}" x2="${ox + 2 * s}" y2="${oy + s}" stroke="#dc2626" stroke-width="1.8" stroke-dasharray="4,3"/>`;
    g += `<line x1="${ox + s}" y1="${oy}" x2="${ox + s}" y2="${oy + s}" stroke="#dc2626" stroke-width="1.8" stroke-dasharray="4,3"/>`;
    g += `<line x1="${ox + 2 * s}" y1="${oy}" x2="${ox + 2 * s}" y2="${oy + s}" stroke="#dc2626" stroke-width="1.8" stroke-dasharray="4,3"/>`;
    g += `<line x1="${ox + 3 * s}" y1="${oy}" x2="${ox + 3 * s}" y2="${oy + s}" stroke="#dc2626" stroke-width="1.8" stroke-dasharray="4,3"/>`;
    g += `<rect x="28" y="190" width="344" height="54" rx="10" fill="${V9_SURF2}" stroke="${V9_BDR}"/>`;
    g += `<text x="200" y="212" text-anchor="middle" font-size="13" font-weight="800" fill="${V9_INK}" font-family="${V9_FONT}">Patron du cube : 6 faces carrées égales</text>`;
    g += `<text x="200" y="232" text-anchor="middle" font-size="12" fill="${V9_SOFT}" font-family="${V9_FONT}">Pointillés rouges = arêtes de pliage</text>`;
    return wrapV9(w, h, g, c['cap'] || 'Patron 2D d’un cube (6 faces carrées)', 'Patron 2D du cube', pref);
  } else if (kind === 'patron_pave') {
    w = 440;
    h = 225;
    const L = 74,
      l = 42,
      hh = 34,
      ox = 48,
      oy = 88;
    g += `<rect x="${ox}" y="${oy}" width="${l}" height="${hh}" fill="rgba(5,150,105,0.14)" stroke="#059669" stroke-width="2"/>`;
    g += `<rect x="${ox + l}" y="${oy}" width="${L}" height="${hh}" fill="rgba(37,99,235,0.14)" stroke="#2563eb" stroke-width="2"/>`;
    g += `<rect x="${ox + l + L}" y="${oy}" width="${l}" height="${hh}" fill="rgba(5,150,105,0.14)" stroke="#059669" stroke-width="2"/>`;
    g += `<rect x="${ox + 2 * l + L}" y="${oy}" width="${L}" height="${hh}" fill="rgba(37,99,235,0.14)" stroke="#2563eb" stroke-width="2"/>`;
    g += `<rect x="${ox + l}" y="${oy - l}" width="${L}" height="${l}" fill="rgba(217,119,6,0.14)" stroke="#d97706" stroke-width="2"/>`;
    g += `<rect x="${ox + l}" y="${oy + hh}" width="${L}" height="${l}" fill="rgba(217,119,6,0.14)" stroke="#d97706" stroke-width="2"/>`;
    g += `<text x="${ox + l + L / 2}" y="${oy - l / 2 + 4}" text-anchor="middle" font-size="12" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">L × l</text>`;
    g += `<text x="${ox + l + L / 2}" y="${oy + hh / 2 + 4}" text-anchor="middle" font-size="12" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">L × h</text>`;
    g += `<text x="${ox + l / 2}" y="${oy + hh / 2 + 4}" text-anchor="middle" font-size="12" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">l×h</text>`;
    g += `<text x="220" y="204" text-anchor="middle" font-size="12" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Patron 2D du pavé droit : 6 faces rectangulaires (3 paires)</text>`;
    return wrapV9(w, h, g, c['cap'] || 'Patron 2D d’un pavé droit', 'Patron 2D du pavé droit', pref);
  } else if (kind === 'patron_cylindre') {
    w = 400;
    h = 285;
    g += `<rect x="95" y="78" width="210" height="72" fill="rgba(37,99,235,0.12)" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<circle cx="200" cy="48" r="30" fill="rgba(5,150,105,0.16)" stroke="#059669" stroke-width="2"/>`;
    g += `<circle cx="200" cy="180" r="30" fill="rgba(5,150,105,0.16)" stroke="#059669" stroke-width="2"/>`;
    g += `<text x="200" y="118" text-anchor="middle" font-size="12.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Face latérale : L = 2 × π × r</text>`;
    g += `<text x="80" y="118" text-anchor="end" font-size="13" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">h</text>`;
    g += `<rect x="30" y="220" width="340" height="50" rx="10" fill="${V9_SURF2}" stroke="${V9_BDR}"/>`;
    g += `<text x="200" y="250" text-anchor="middle" font-size="12.5" font-weight="800" fill="${V9_INK}" font-family="${V9_FONT}">Patron du cylindre : 2 disques + 1 rectangle</text>`;
    return wrapV9(w, h, g, c['cap'] || 'Patron 2D d’un cylindre de révolution', 'Patron 2D du cylindre', pref);
  } else if (kind === 'patron_pyramide') {
    w = 400;
    h = 290;
    const cx = 200,
      cy = 112,
      s = 56;
    g += `<rect x="${cx - s / 2}" y="${cy - s / 2}" width="${s}" height="${s}" fill="rgba(37,99,235,0.16)" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<polygon points="${cx - s / 2},${cy - s / 2} ${cx + s / 2},${cy - s / 2} ${cx},${cy - s / 2 - 60}" fill="rgba(5,150,105,0.14)" stroke="#059669" stroke-width="2"/>`;
    g += `<polygon points="${cx - s / 2},${cy + s / 2} ${cx + s / 2},${cy + s / 2} ${cx},${cy + s / 2 + 60}" fill="rgba(5,150,105,0.14)" stroke="#059669" stroke-width="2"/>`;
    g += `<polygon points="${cx - s / 2},${cy - s / 2} ${cx - s / 2},${cy + s / 2} ${cx - s / 2 - 60},${cy}" fill="rgba(5,150,105,0.14)" stroke="#059669" stroke-width="2"/>`;
    g += `<polygon points="${cx + s / 2},${cy - s / 2} ${cx + s / 2},${cy + s / 2} ${cx + s / 2 + 60},${cy}" fill="rgba(5,150,105,0.14)" stroke="#059669" stroke-width="2"/>`;
    g += `<text x="${cx}" y="${cy + 5}" text-anchor="middle" font-size="12" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Base</text>`;
    g += `<rect x="30" y="222" width="340" height="52" rx="10" fill="${V9_SURF2}" stroke="${V9_BDR}"/>`;
    g += `<text x="200" y="253" text-anchor="middle" font-size="12.5" font-weight="800" fill="${V9_INK}" font-family="${V9_FONT}">Patron : 1 base carrée + 4 triangles isocèles</text>`;
    return wrapV9(w, h, g, c['cap'] || 'Patron 2D d’une pyramide régulière à base carrée', 'Patron 2D de la pyramide', pref);
  }

  if (kind === 'prisme') {
    const f1: [number, number][] = [
      [113, 170],
      [233, 170],
      [173, 90],
    ];
    const f2: [number, number][] = [
      [168, 128],
      [288, 128],
      [228, 48],
    ];
    g += `<polygon points="${f2.map((q) => q.join(',')).join(' ')}" fill="rgba(37,99,235,0.08)" stroke="#2563eb" stroke-width="1.6" stroke-dasharray="4,4"/>`;
    g += `<line x1="${f1[0]![0]}" y1="${f1[0]![1]}" x2="${f2[0]![0]}" y2="${f2[0]![1]}" stroke="#2563eb" stroke-width="1.6" stroke-dasharray="4,4"/>`;
    g += `<line x1="${f1[1]![0]}" y1="${f1[1]![1]}" x2="${f2[1]![0]}" y2="${f2[1]![1]}" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<line x1="${f1[2]![0]}" y1="${f1[2]![1]}" x2="${f2[2]![0]}" y2="${f2[2]![1]}" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<polygon points="${f1.map((q) => q.join(',')).join(' ')}" fill="rgba(5,150,105,0.16)" stroke="#059669" stroke-width="2.4"/>`;
    g += `<text x="173" y="152" text-anchor="middle" font-size="12" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(c['base'] || 'Base (A_base)')}</text>`;
    g += `<text x="272" y="156" font-size="12.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(c['h'] || 'h')}</text>`;
    if (!quiz) {
      g += `<rect x="44" y="196" width="312" height="76" rx="10" fill="${V9_SURF2}" stroke="${V9_BDR}"/>`;
      g += `<text x="200" y="224" text-anchor="middle" font-size="13.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Prisme droit</text>`;
      g += `<text x="200" y="252" text-anchor="middle" font-size="13" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">V = A_base × h</text>`;
    }
  } else if (kind === 'pave') {
    g += `<rect x="113" y="75" width="130" height="85" fill="rgba(37,99,235,0.10)" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<polyline points="113,75 158,42 288,42 243,75" fill="rgba(37,99,235,0.16)" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<polyline points="288,42 288,127 243,160" fill="rgba(37,99,235,0.06)" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<line x1="158" y1="42" x2="158" y2="127" stroke="#2563eb" stroke-width="1.6" stroke-dasharray="4,4"/>`;
    g += `<line x1="158" y1="127" x2="288" y2="127" stroke="#2563eb" stroke-width="1.6" stroke-dasharray="4,4"/>`;
    g += `<line x1="113" y1="160" x2="158" y2="127" stroke="#2563eb" stroke-width="1.6" stroke-dasharray="4,4"/>`;
    g += `<text x="178" y="180" text-anchor="middle" font-size="12.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(c['L'] || 'L')}</text>`;
    g += `<text x="276" y="156" font-size="12.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(c['l'] || 'l')}</text>`;
    g += `<text x="98" y="122" text-anchor="end" font-size="12.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(c['h'] || 'h')}</text>`;
    if (!quiz) {
      g += `<rect x="44" y="196" width="312" height="76" rx="10" fill="${V9_SURF2}" stroke="${V9_BDR}"/>`;
      g += `<text x="200" y="224" text-anchor="middle" font-size="13.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Volume du pavé droit</text>`;
      g += `<text x="200" y="252" text-anchor="middle" font-size="13.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">V = L × l × h</text>`;
    }
  } else if (kind === 'cylindre') {
    g += `<ellipse cx="200" cy="58" rx="64" ry="18" fill="rgba(37,99,235,0.16)" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<line x1="136" y1="58" x2="136" y2="158" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<line x1="264" y1="58" x2="264" y2="158" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<path d="M136,158 A64,18 0 0,0 264,158" fill="rgba(37,99,235,0.08)" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<path d="M136,158 A64,18 0 0,1 264,158" fill="none" stroke="#2563eb" stroke-width="1.6" stroke-dasharray="4,4"/>`;
    g += `<line x1="200" y1="58" x2="264" y2="58" stroke="#dc2626" stroke-width="2"/>`;
    g += `<line x1="200" y1="58" x2="200" y2="158" stroke="#059669" stroke-width="1.8" stroke-dasharray="4,3"/>`;
    g += `<text x="232" y="51" text-anchor="middle" font-size="12.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(c['r'] || 'r')}</text>`;
    g += `<text x="210" y="114" font-size="12.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(c['h'] || 'h')}</text>`;
    if (!quiz) {
      g += `<rect x="44" y="192" width="312" height="78" rx="10" fill="${V9_SURF2}" stroke="${V9_BDR}"/>`;
      g += `<text x="200" y="220" text-anchor="middle" font-size="13.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Cylindre de révolution</text>`;
      g += `<text x="200" y="248" text-anchor="middle" font-size="13.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">V = π × r² × h</text>`;
    }
  } else if (kind === 'pyramide') {
    const sx = 200,
      sy = 34;
    const b: [number, number][] = [
      [120, 165],
      [240, 165],
      [280, 130],
      [160, 130],
    ];
    g += `<polygon points="${b.map((q) => q.join(',')).join(' ')}" fill="rgba(37,99,235,0.12)" stroke="#2563eb" stroke-width="1.8"/>`;
    g += `<line x1="${sx}" y1="${sy}" x2="${b[0]![0]}" y2="${b[0]![1]}" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<line x1="${sx}" y1="${sy}" x2="${b[1]![0]}" y2="${b[1]![1]}" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<line x1="${sx}" y1="${sy}" x2="${b[2]![0]}" y2="${b[2]![1]}" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<line x1="${sx}" y1="${sy}" x2="${b[3]![0]}" y2="${b[3]![1]}" stroke="#2563eb" stroke-width="1.6" stroke-dasharray="4,4"/>`;
    g += `<line x1="${sx}" y1="${sy}" x2="200" y2="147" stroke="#dc2626" stroke-width="2" stroke-dasharray="4,3"/>`;
    g += `<rect x="200" y="138" width="9" height="9" fill="none" stroke="#dc2626" stroke-width="1.6"/>`;
    g += `<text x="${sx}" y="${sy - 8}" text-anchor="middle" font-size="13" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">S (sommet)</text>`;
    g += `<text x="210" y="105" font-size="12.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(c['h'] || 'h')}</text>`;
    if (!quiz) {
      g += `<rect x="44" y="192" width="312" height="78" rx="10" fill="${V9_SURF2}" stroke="${V9_BDR}"/>`;
      g += `<text x="200" y="220" text-anchor="middle" font-size="13.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Pyramide</text>`;
      g += `<text x="200" y="248" text-anchor="middle" font-size="13" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">V = (A_base × h) / 3</text>`;
    }
  } else if (kind === 'cone') {
    g += `<path d="M136,158 L200,36 L264,158" fill="rgba(37,99,235,0.09)" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<path d="M136,158 A64,18 0 0,0 264,158" fill="rgba(37,99,235,0.14)" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<path d="M136,158 A64,18 0 0,1 264,158" fill="none" stroke="#2563eb" stroke-width="1.6" stroke-dasharray="4,4"/>`;
    g += `<line x1="200" y1="36" x2="200" y2="158" stroke="#dc2626" stroke-width="2" stroke-dasharray="4,3"/>`;
    g += `<line x1="200" y1="158" x2="264" y2="158" stroke="#059669" stroke-width="2"/>`;
    g += `<text x="210" y="105" font-size="12.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(c['h'] || 'h')}</text>`;
    g += `<text x="232" y="152" font-size="12.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(c['r'] || 'r')}</text>`;
    if (!quiz) {
      g += `<rect x="44" y="192" width="312" height="78" rx="10" fill="${V9_SURF2}" stroke="${V9_BDR}"/>`;
      g += `<text x="200" y="220" text-anchor="middle" font-size="13.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Cône de révolution</text>`;
      g += `<text x="200" y="248" text-anchor="middle" font-size="13" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">V = (π × r² × h) / 3</text>`;
    }
  } else {
    h = quiz ? 200 : 300;
    g += `<circle cx="200" cy="98" r="68" fill="rgba(37,99,235,0.10)" stroke="#2563eb" stroke-width="2.4"/>`;
    g += `<path d="M132,98 A68,20 0 0,0 268,98" fill="none" stroke="#2563eb" stroke-width="1.8"/>`;
    g += `<path d="M132,98 A68,20 0 0,1 268,98" fill="none" stroke="#2563eb" stroke-width="1.4" stroke-dasharray="4,4"/>`;
    g += `<circle cx="200" cy="98" r="3.5" fill="#dc2626"/>`;
    g += `<line x1="200" y1="98" x2="260" y2="66" stroke="#dc2626" stroke-width="2.2"/>`;
    g += `<text x="234" y="76" font-size="13" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(c['r'] || 'R')}</text>`;
    if (!quiz) {
      g += `<rect x="40" y="186" width="320" height="96" rx="10" fill="${V9_SURF2}" stroke="${V9_BDR}"/>`;
      g += `<text x="200" y="214" text-anchor="middle" font-size="13.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Sphère &amp; Boule</text>`;
      g += `<text x="200" y="242" text-anchor="middle" font-size="13" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Aire = 4 × π × R²</text>`;
      g += `<text x="200" y="268" text-anchor="middle" font-size="13" font-weight="700" fill="${V9_SOFT}" font-family="${V9_FONT}">Volume = (4/3) × π × R³</text>`;
    }
  }
  return wrapV9(w, h, g, c['cap'], 'Solide en perspective cavalière', pref);
}

export interface ScratchBlockSpec {
  t?: string;
  txt?: string;
  indent?: number;
}

const SCRATCH_PALETTE: Readonly<Record<string, string>> = {
  evt: '#eab308',
  ctrl: '#f97316',
  mov: '#2563eb',
  var: '#ea580c',
  pen: '#16a34a',
  sens: '#06b6d4',
  op: '#22c55e',
  looks: '#7c3aed',
};

export function SCRATCH(
  blocks: readonly ScratchBlockSpec[] | { blocks?: readonly ScratchBlockSpec[]; cap?: string } = [],
  cap = '',
  idPrefix?: string
): string {
  const list = Array.isArray(blocks)
    ? blocks
    : Array.isArray(asObj(blocks)['blocks'])
      ? (asObj(blocks)['blocks'] as readonly ScratchBlockSpec[])
      : [];
  const caption =
    cap || (!Array.isArray(blocks) && typeof asObj(blocks)['cap'] === 'string'
      ? String(asObj(blocks)['cap'])
      : '');
  let y = 14;
  let g = '';
  const w = 420;
  list.forEach((rawBlock) => {
    const b = asObj(rawBlock);
    const type = String(b['t'] || 'mov');
    const col = Object.hasOwn(SCRATCH_PALETTE, type)
      ? (SCRATCH_PALETTE[type] ?? '#2563eb')
      : '#2563eb';
    const indent = Math.max(0, Math.min(6, finiteNum(b['indent'], 0))) * 22;
    const x = 18 + indent;
    const txt = String(b['txt'] ?? '');
    const bw = Math.min(380 - indent, Math.max(180, txt.length * 7.6 + 34));
    const bh = 30;
    if (type === 'evt') {
      g += `<path d="M${x},${y + 10} Q${x + 48},${y - 8} ${x + 96},${y + 10} L${x + bw},${y + 10} Q${x + bw + 4},${y + 10} ${x + bw + 4},${y + 14} L${x + bw + 4},${y + bh} L${x + 28},${y + bh} L${x + 24},${y + bh + 4} L${x + 14},${y + bh + 4} L${x + 10},${y + bh} L${x},${y + bh} Z" fill="${col}" stroke="rgba(0,0,0,0.2)" stroke-width="1"/>`;
    } else {
      g += `<rect x="${x}" y="${y}" width="${bw}" height="${bh}" rx="6" fill="${col}" stroke="rgba(0,0,0,0.2)" stroke-width="1"/>`;
    }
    g += `<text x="${x + 12}" y="${y + 20}" font-size="12" font-weight="700" fill="#ffffff" font-family="${V9_FONT}">${esc(txt)}</text>`;
    y += bh + 5;
  });
  return wrapV9(w, Math.max(80, y + 10), g, caption, 'Script Scratch en blocs visuels', idPrefix);
}

/* ============================================================================
 * 2. TECHNOLOGIE : ALGO_SYN, CHAINE_IE, FUNC_SYSML, RESEAU
 * ============================================================================ */

export interface AlgoSynConfig {
  start?: string;
  init?: string;
  cond?: string;
  yes?: string;
  no?: string;
  end?: string;
  quiz?: boolean;
  cap?: string;
  idPrefix?: string;
}

export function ALGO_SYN(cfg: AlgoSynConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const start = String(c['start'] || 'Début');
  const cond = String(c['cond'] || 'Capteur actif ?');
  const yes = String(c['yes'] || 'Allumer actionneur');
  const no = String(c['no'] || 'Éteindre actionneur');
  const end = String(c['end'] || 'Fin / Boucle');
  const init = String(c['init'] || '');
  const w = 520;
  const h = init ? 295 : 255;
  let g = defsArrow('v9al', V9_INK);
  const cx = 260;
  let y = 16;

  g += `<rect x="${cx - 64}" y="${y}" width="128" height="32" rx="16" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>`;
  g += `<text x="${cx}" y="${y + 20}" text-anchor="middle" font-size="12" font-weight="700" fill="#1e3a8a" font-family="${V9_FONT}">${esc(start)}</text>`;
  g += `<line x1="${cx}" y1="${y + 32}" x2="${cx}" y2="${y + 52}" stroke="${V9_INK}" stroke-width="1.8" marker-end="url(#v9al)"/>`;
  y += 54;

  if (init) {
    g += `<polygon points="${cx - 95},${y} ${cx + 105},${y} ${cx + 95},${y + 30} ${cx - 105},${y + 30}" fill="#fef3c7" stroke="#d97706" stroke-width="1.8"/>`;
    g += `<text x="${cx}" y="${y + 19}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#92400e" font-family="${V9_FONT}">${esc(init)}</text>`;
    g += `<line x1="${cx}" y1="${y + 30}" x2="${cx}" y2="${y + 46}" stroke="${V9_INK}" stroke-width="1.8" marker-end="url(#v9al)"/>`;
    y += 48;
  }

  const dy = y + 28;
  g += `<polygon points="${cx},${y} ${cx + 98},${dy} ${cx},${y + 56} ${cx - 98},${dy}" fill="#fef3c7" stroke="#d97706" stroke-width="2.2"/>`;
  g += `<text x="${cx}" y="${dy + 4}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#92400e" font-family="${V9_FONT}">${esc(cond)}</text>`;

  g += `<polyline points="${cx - 98},${dy} 105,${dy} 105,${dy + 42}" fill="none" stroke="#059669" stroke-width="2" marker-end="url(#v9al)"/>`;
  g += `<text x="${cx - 125}" y="${dy - 6}" font-size="11" font-weight="700" fill="#059669" font-family="${V9_FONT}">OUI</text>`;
  g += `<rect x="26" y="${dy + 44}" width="158" height="36" rx="6" fill="#dcfce7" stroke="#059669" stroke-width="2"/>`;
  g += `<text x="105" y="${dy + 66}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#065f46" font-family="${V9_FONT}">${esc(yes)}</text>`;

  g += `<polyline points="${cx + 98},${dy} 415,${dy} 415,${dy + 42}" fill="none" stroke="#dc2626" stroke-width="2" marker-end="url(#v9al)"/>`;
  g += `<text x="${cx + 106}" y="${dy - 6}" font-size="11" font-weight="700" fill="#dc2626" font-family="${V9_FONT}">NON</text>`;
  g += `<rect x="336" y="${dy + 44}" width="158" height="36" rx="6" fill="#fee2e2" stroke="#dc2626" stroke-width="2"/>`;
  g += `<text x="415" y="${dy + 66}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#991b1b" font-family="${V9_FONT}">${esc(no)}</text>`;

  const ey = dy + 102;
  g += `<polyline points="105,${dy + 80} 105,${ey + 16} ${cx - 66},${ey + 16}" fill="none" stroke="${V9_INK}" stroke-width="1.6" marker-end="url(#v9al)"/>`;
  g += `<polyline points="415,${dy + 80} 415,${ey + 16} ${cx + 66},${ey + 16}" fill="none" stroke="${V9_INK}" stroke-width="1.6" marker-end="url(#v9al)"/>`;
  g += `<rect x="${cx - 64}" y="${ey}" width="128" height="32" rx="16" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>`;
  g += `<text x="${cx}" y="${ey + 20}" text-anchor="middle" font-size="12" font-weight="700" fill="#1e3a8a" font-family="${V9_FONT}">${esc(end)}</text>`;

  return wrapV9(
    w,
    h,
    g,
    c['cap'],
    'Schéma synoptique / organigramme algorithmique',
    prefixOf(c, idPrefix)
  );
}

export interface ChaineIeConfig {
  quiz?: boolean;
  acq?: string;
  trt?: string;
  com?: string;
  ali?: string;
  dis?: string;
  con?: string;
  tra?: string;
  act?: string;
  cap?: string;
  idPrefix?: string;
}

export function CHAINE_IE(cfg: ChaineIeConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const quiz = Boolean(c['quiz']);
  const w = 720,
    h = 266;
  let g =
    defsArrow('v9ci', '#2563eb') +
    defsArrow('v9ce', '#d97706') +
    defsArrow('v9ca', '#059669');
  const acq = String(c['acq'] || 'Capteur');
  const trt = String(c['trt'] || 'Microcontrôleur');
  const com = String(c['com'] || 'Interface / Ordre');
  const ali = String(c['ali'] || 'Batterie / Secteur');
  const dis = String(c['dis'] || 'Relais / Variateur');
  const con = String(c['con'] || 'Moteur / Lampe');
  const tra = String(c['tra'] || 'Engrenages / Axe');
  const act = String(c['act'] || 'Action attendue');

  g += `<rect x="14" y="12" width="692" height="104" rx="12" fill="rgba(37,99,235,0.06)" stroke="#2563eb" stroke-width="1.6" stroke-dasharray="5,3"/>`;
  g += `<text x="26" y="33" font-size="12.5" font-weight="700" fill="#2563eb" font-family="${V9_FONT}">${quiz ? 'CHAÎNE A (?)' : 'CHAÎNE D’INFORMATION (flux de données &amp; ordres)'}</text>`;
  const infoBoxes: [number, string, string][] = quiz
    ? [
        [52, 'Bloc 1 (?)', acq],
        [274, 'Bloc 2 (?)', trt],
        [496, 'Bloc 3 (?)', com],
      ]
    : [
        [52, 'ACQUÉRIR', acq],
        [274, 'TRAITER', trt],
        [496, 'COMMUNIQUER', com],
      ];
  infoBoxes.forEach(([x, title, sub], i) => {
    g += `<rect x="${x}" y="46" width="172" height="58" rx="8" fill="${V9_SURF}" stroke="#2563eb" stroke-width="2"/>`;
    g += `<text x="${x + 86}" y="68" text-anchor="middle" font-size="12" font-weight="800" fill="#2563eb" font-family="${V9_FONT}">${title}</text>`;
    g += `<text x="${x + 86}" y="89" text-anchor="middle" font-size="12" fill="${V9_INK}" font-family="${V9_FONT}">${esc(sub)}</text>`;
    if (i < 2)
      g += `<line x1="${x + 172}" y1="75" x2="${x + 218}" y2="75" stroke="#2563eb" stroke-width="2.2" marker-end="url(#v9ci)"/>`;
  });

  g += `<path d="M582,104 L582,130 L226,130 L226,162" fill="none" stroke="#2563eb" stroke-width="2" stroke-dasharray="4,3" marker-end="url(#v9ci)"/>`;
  g += `<text x="404" y="126" text-anchor="middle" font-size="12" font-weight="700" fill="#2563eb" font-family="${V9_FONT}">${quiz ? 'Flux de commande' : 'Ordres de commande'}</text>`;

  g += `<rect x="14" y="142" width="692" height="110" rx="12" fill="rgba(217,119,6,0.06)" stroke="#d97706" stroke-width="1.6" stroke-dasharray="5,3"/>`;
  g += `<text x="26" y="162" font-size="12.5" font-weight="700" fill="#d97706" font-family="${V9_FONT}">${quiz ? 'CHAÎNE B (?)' : 'CHAÎNE D’ÉNERGIE (flux de puissance)'}</text>`;
  const enBoxes: [number, string, string][] = quiz
    ? [
        [24, 'Bloc 4 (?)', ali],
        [162, 'Bloc 5 (?)', dis],
        [300, 'Bloc 6 (?)', con],
        [438, 'Bloc 7 (?)', tra],
      ]
    : [
        [24, 'ALIMENTER', ali],
        [162, 'DISTRIBUER', dis],
        [300, 'CONVERTIR', con],
        [438, 'TRANSMETTRE', tra],
      ];
  enBoxes.forEach(([x, title, sub], i) => {
    g += `<rect x="${x}" y="174" width="120" height="62" rx="8" fill="${V9_SURF}" stroke="#d97706" stroke-width="2"/>`;
    g += `<text x="${x + 60}" y="196" text-anchor="middle" font-size="12" font-weight="800" fill="#d97706" font-family="${V9_FONT}">${title}</text>`;
    g += `<text x="${x + 60}" y="218" text-anchor="middle" font-size="12" fill="${V9_INK}" font-family="${V9_FONT}">${esc(sub)}</text>`;
    if (i < 3)
      g += `<line x1="${x + 120}" y1="205" x2="${x + 134}" y2="205" stroke="#d97706" stroke-width="2.4" marker-end="url(#v9ce)"/>`;
  });
  g += `<line x1="558" y1="205" x2="578" y2="205" stroke="#059669" stroke-width="2.4" marker-end="url(#v9ca)"/>`;
  g += `<rect x="580" y="174" width="116" height="62" rx="8" fill="#dcfce7" stroke="#059669" stroke-width="2"/>`;
  const actWords = act.split(/\s+/);
  let actL1 = act;
  let actL2 = '';
  if (act.length > 13 && actWords.length > 1) {
    const mid = Math.ceil(actWords.length / 2);
    actL1 = actWords.slice(0, mid).join(' ');
    actL2 = actWords.slice(mid).join(' ');
  }
  if (actL2) {
    g += `<text x="638" y="198" text-anchor="middle" font-size="12" font-weight="800" fill="#065f46" font-family="${V9_FONT}">${esc(actL1)}</text>`;
    g += `<text x="638" y="218" text-anchor="middle" font-size="12" font-weight="800" fill="#065f46" font-family="${V9_FONT}">${esc(actL2)}</text>`;
  } else {
    g += `<text x="638" y="209" text-anchor="middle" font-size="12" font-weight="800" fill="#065f46" font-family="${V9_FONT}">${esc(actL1)}</text>`;
  }

  return wrapV9(w, h, g, c['cap'], "Chaîne d'information et chaîne d'énergie", prefixOf(c, idPrefix));
}

export interface FuncSysmlConfig {
  mode?: string;
  obj?: string;
  ext?: string[];
  fp?: string;
  reqTitle?: string;
  reqId?: string;
  reqTxt?: string;
  qui?: string;
  quoi?: string;
  but?: string;
  cap?: string;
  idPrefix?: string;
}

export function FUNC_SYSML(cfg: FuncSysmlConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const mode = String(c['mode'] || 'bete');
  let w = 520,
    h = 230;
  let g = '';
  const obj = String(c['obj'] || 'Objet technique');

  if (mode === 'pieuvre') {
    g += `<ellipse cx="260" cy="115" rx="74" ry="38" fill="#dbeafe" stroke="#2563eb" stroke-width="2.4"/>`;
    g += `<text x="260" y="119" text-anchor="middle" font-size="12" font-weight="700" fill="#1e3a8a" font-family="${V9_FONT}">${esc(obj)}</text>`;
    const ext = Array.isArray(c['ext'])
      ? c['ext']
      : ['Utilisateur', 'Milieu / Sol', 'Énergie', 'Normes / Prix'];
    const pos: [number, number][] = [
      [90, 52],
      [430, 52],
      [90, 180],
      [430, 180],
    ];
    g += `<path d="M135,52 Q260,115 385,52" fill="none" stroke="#dc2626" stroke-width="2.4"/>`;
    g += `<text x="260" y="42" text-anchor="middle" font-size="12" font-weight="700" fill="#dc2626" font-family="${V9_FONT}">FP : ${esc(c['fp'] || 'Fonction principale')}</text>`;
    g += `<line x1="135" y1="172" x2="205" y2="138" stroke="#059669" stroke-width="2"/>`;
    g += `<line x1="385" y1="172" x2="315" y2="138" stroke="#059669" stroke-width="2"/>`;
    g += `<text x="155" y="150" font-size="12" font-weight="700" fill="#059669" font-family="${V9_FONT}">FC1</text>`;
    g += `<text x="342" y="150" font-size="12" font-weight="700" fill="#059669" font-family="${V9_FONT}">FC2</text>`;
    ext.slice(0, 4).forEach((lbl, i) => {
      const pt = pos[i]!;
      g += `<rect x="${pt[0] - 66}" y="${pt[1] - 19}" width="132" height="38" rx="19" fill="${V9_SURF2}" stroke="${V9_BDR}" stroke-width="1.8"/>`;
      g += `<text x="${pt[0]}" y="${pt[1] + 5}" text-anchor="middle" font-size="12" font-weight="600" fill="${V9_INK}" font-family="${V9_FONT}">${esc(lbl)}</text>`;
    });
  } else if (mode === 'sysml') {
    w = 460;
    h = 354;
    g += defsArrow('v9sy', '#7c3aed');
    g += `<rect x="28" y="14" width="404" height="128" rx="10" fill="#fef3c7" stroke="#d97706" stroke-width="2.2"/>`;
    g += `<text x="230" y="36" text-anchor="middle" font-size="12" font-weight="700" fill="#92400e" font-family="${V9_FONT}">«requirement»</text>`;
    g += `<text x="230" y="56" text-anchor="middle" font-size="13" font-weight="800" fill="#0f172a" font-family="${V9_FONT}">${esc(c['reqTitle'] || 'Exigence 1.1 : Réguler')}</text>`;
    g += `<line x1="28" y1="68" x2="432" y2="68" stroke="#d97706" stroke-width="1.4"/>`;
    g += `<text x="44" y="90" font-size="12" font-weight="700" fill="#0f172a" font-family="${V9_FONT}">id = &quot;${esc(c['reqId'] || 'REQ-01')}&quot; · Critère : précision ±1 °C</text>`;
    g += `<text x="44" y="116" font-size="12" fill="#0f172a" font-family="${V9_FONT}">text = &quot;${esc(c['reqTxt'] || 'Maintenir T° entre 18 et 28 °C')}&quot;</text>`;

    g += `<line x1="230" y1="184" x2="230" y2="146" stroke="#7c3aed" stroke-width="2.2" stroke-dasharray="5,3" marker-end="url(#v9sy)"/>`;
    g += `<text x="242" y="170" font-size="12" font-weight="800" fill="#5b21b6" font-family="${V9_FONT}">«satisfy»</text>`;

    g += `<rect x="28" y="186" width="404" height="132" rx="10" fill="#dbeafe" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<text x="230" y="208" text-anchor="middle" font-size="12" font-weight="700" fill="#1e3a8a" font-family="${V9_FONT}">«block»</text>`;
    g += `<text x="230" y="228" text-anchor="middle" font-size="13" font-weight="800" fill="#0f172a" font-family="${V9_FONT}">${esc(obj)}</text>`;
    g += `<line x1="28" y1="240" x2="432" y2="240" stroke="#2563eb" stroke-width="1.4"/>`;
    g += `<text x="44" y="262" font-size="12" font-weight="700" fill="#1e3a8a" font-family="${V9_FONT}">parts : Capteur T°/Humidité · Microcontrôleur · Vérin</text>`;
    g += `<text x="44" y="290" font-size="12" font-weight="600" fill="#065f46" font-family="${V9_FONT}">flux : Énergie + Information</text>`;
    g += `<text x="230" y="340" text-anchor="middle" font-size="12" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Diagramme SysML (Exigences req &amp; Définition de blocs bdd)</text>`;
  } else {
    const qui = String(c['qui'] || 'Utilisateur');
    const quoi = String(c['quoi'] || 'Matière d’œuvre');
    const but = String(c['but'] || 'Satisfaire le besoin principal');
    g += `<ellipse cx="115" cy="52" rx="85" ry="26" fill="#fef3c7" stroke="#d97706" stroke-width="2"/>`;
    g += `<text x="115" y="47" text-anchor="middle" font-size="10" font-weight="700" fill="#92400e" font-family="${V9_FONT}">À qui rend-il service ?</text>`;
    g += `<text x="115" y="63" text-anchor="middle" font-size="11.5" font-weight="700" fill="#0f172a" font-family="${V9_FONT}">${esc(qui)}</text>`;

    g += `<ellipse cx="405" cy="52" rx="85" ry="26" fill="#dcfce7" stroke="#059669" stroke-width="2"/>`;
    g += `<text x="405" y="47" text-anchor="middle" font-size="10" font-weight="700" fill="#065f46" font-family="${V9_FONT}">Sur quoi agit-il ?</text>`;
    g += `<text x="405" y="63" text-anchor="middle" font-size="11.5" font-weight="700" fill="#0f172a" font-family="${V9_FONT}">${esc(quoi)}</text>`;

    g += `<path d="M115,78 Q115,155 260,155 Q405,155 405,78" fill="none" stroke="${V9_BDR}" stroke-width="2"/>`;
    g += `<ellipse cx="260" cy="112" rx="82" ry="28" fill="#dbeafe" stroke="#2563eb" stroke-width="2.4"/>`;
    g += `<text x="260" y="116" text-anchor="middle" font-size="12.5" font-weight="700" fill="#1e3a8a" font-family="${V9_FONT}">${esc(obj)}</text>`;

    g += `<rect x="95" y="168" width="330" height="44" rx="10" fill="#f3e8ff" stroke="#7c3aed" stroke-width="2"/>`;
    g += `<text x="260" y="185" text-anchor="middle" font-size="10" font-weight="700" fill="#5b21b6" font-family="${V9_FONT}">Dans quel but ? (Fonction d’usage)</text>`;
    g += `<text x="260" y="202" text-anchor="middle" font-size="11.5" font-weight="700" fill="#0f172a" font-family="${V9_FONT}">${esc(but)}</text>`;
  }
  return wrapV9(w, h, g, c['cap'], 'Analyse fonctionnelle', prefixOf(c, idPrefix));
}

export interface SimpleCapConfig {
  cap?: string;
  idPrefix?: string;
}

export function RESEAU(cfg: SimpleCapConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const w = 580,
    h = 210;
  let g = defsArrow('v9net', '#2563eb');
  g += `<rect x="14" y="20" width="235" height="168" rx="12" fill="rgba(37,99,235,0.06)" stroke="#2563eb" stroke-width="1.6" stroke-dasharray="5,3"/>`;
  g += `<text x="26" y="38" font-size="11" font-weight="700" fill="#2563eb" font-family="${V9_FONT}">Réseau local (LAN)</text>`;
  const pcs: [number, number, string, string][] = [
    [42, 62, 'PC 1', '192.168.1.10'],
    [42, 126, 'PC 2', '192.168.1.11'],
  ];
  pcs.forEach(([x, y, name, ip]) => {
    g += `<rect x="${x}" y="${y}" width="84" height="44" rx="6" fill="${V9_SURF}" stroke="#2563eb" stroke-width="1.8"/>`;
    g += `<text x="${x + 42}" y="${y + 19}" text-anchor="middle" font-size="11" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${name}</text>`;
    g += `<text x="${x + 42}" y="${y + 34}" text-anchor="middle" font-size="9.5" fill="${V9_MUTED}" font-family="${V9_FONT}">${ip}</text>`;
    g += `<line x1="${x + 84}" y1="${y + 22}" x2="164" y2="112" stroke="${V9_INK}" stroke-width="1.6"/>`;
  });
  g += `<rect x="164" y="92" width="72" height="40" rx="6" fill="#dcfce7" stroke="#059669" stroke-width="2"/>`;
  g += `<text x="200" y="116" text-anchor="middle" font-size="11" font-weight="700" fill="#065f46" font-family="${V9_FONT}">Switch</text>`;

  g += `<line x1="236" y1="112" x2="278" y2="112" stroke="#2563eb" stroke-width="2.2" marker-end="url(#v9net)"/>`;
  g += `<rect x="280" y="88" width="84" height="48" rx="8" fill="#fef3c7" stroke="#d97706" stroke-width="2.2"/>`;
  g += `<text x="322" y="109" text-anchor="middle" font-size="11.5" font-weight="700" fill="#92400e" font-family="${V9_FONT}">Routeur</text>`;
  g += `<text x="322" y="125" text-anchor="middle" font-size="9.5" fill="#92400e" font-family="${V9_FONT}">Passerelle</text>`;

  g += `<line x1="364" y1="112" x2="412" y2="112" stroke="#2563eb" stroke-width="2.2" marker-end="url(#v9net)"/>`;
  g += `<rect x="414" y="40" width="150" height="54" rx="10" fill="#f3e8ff" stroke="#7c3aed" stroke-width="2"/>`;
  g += `<text x="489" y="62" text-anchor="middle" font-size="11.5" font-weight="700" fill="#5b21b6" font-family="${V9_FONT}">Serveur DNS</text>`;
  g += `<text x="489" y="80" text-anchor="middle" font-size="9.5" fill="#5b21b6" font-family="${V9_FONT}">Nom → Adresse IP</text>`;

  g += `<rect x="414" y="122" width="150" height="54" rx="10" fill="#fee2e2" stroke="#dc2626" stroke-width="2"/>`;
  g += `<text x="489" y="144" text-anchor="middle" font-size="11.5" font-weight="700" fill="#991b1b" font-family="${V9_FONT}">Serveur Web (HTTPS)</text>`;
  g += `<text x="489" y="162" text-anchor="middle" font-size="9.5" fill="#991b1b" font-family="${V9_FONT}">Envoie la page HTML</text>`;

  g += `<line x1="364" y1="100" x2="412" y2="72" stroke="#7c3aed" stroke-width="1.6" stroke-dasharray="4,3"/>`;
  g += `<line x1="364" y1="124" x2="412" y2="146" stroke="#dc2626" stroke-width="1.6"/>`;

  return wrapV9(
    w,
    h,
    g,
    c['cap'],
    'Architecture réseau LAN / Routeur / DNS / Serveur Web',
    prefixOf(c, idPrefix)
  );
}

/* ============================================================================
 * 3. PHYSIQUE-CHIMIE : MOL, REACTION, ATOME, PH_SCALE, VERRERIE, FORCES_DOI,
 *    CHRONO, OPTIQUE, ONDE
 * ============================================================================ */

interface AtomVisual {
  fill: string;
  stroke: string;
  txt: string;
  r: number;
}

const ATOM_COL: Readonly<Record<string, AtomVisual>> = {
  H: { fill: '#f8fafc', stroke: '#475569', txt: '#0f172a', r: 12 },
  'H+': { fill: '#fef3c7', stroke: '#d97706', txt: '#92400e', r: 13 },
  C: { fill: '#1e293b', stroke: '#0f172a', txt: '#ffffff', r: 18 },
  O: { fill: '#ef4444', stroke: '#991b1b', txt: '#ffffff', r: 16 },
  N: { fill: '#2563eb', stroke: '#1e3a8a', txt: '#ffffff', r: 16 },
  Cl: { fill: '#22c55e', stroke: '#15803d', txt: '#ffffff', r: 17 },
  Fe: { fill: '#64748b', stroke: '#334155', txt: '#ffffff', r: 19 },
  'Fe2+': { fill: '#86efac', stroke: '#15803d', txt: '#065f46', r: 19 },
};

const MOL_NAMES: Readonly<Record<string, string>> = {
  H2O: 'Eau (H₂O)',
  CO2: 'Dioxyde de C (CO₂)',
  CH4: 'Méthane (CH₄)',
  O2: 'Dioxygène (O₂)',
  N2: 'Diazote (N₂)',
  H2: 'Dihydrogène (H₂)',
};

function drawAtom(cx: number, cy: number, el: string, hideSym = false): string {
  const a = Object.hasOwn(ATOM_COL, el) ? ATOM_COL[el]! : ATOM_COL['C']!;
  const fs = el.length > 2 ? 9.5 : 11;
  return (
    `<circle cx="${cx}" cy="${cy}" r="${a.r}" fill="${a.fill}" stroke="${a.stroke}" stroke-width="2"/>` +
    (hideSym
      ? ''
      : `<text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="${fs}" font-weight="800" fill="${a.txt}" font-family="${V9_FONT}">${esc(el)}</text>`)
  );
}

function drawMolAt(cx: number, cy: number, formula: string, hideSym = false): string {
  if (formula === 'H2O') {
    return (
      drawAtom(cx - 22, cy + 12, 'H', hideSym) +
      drawAtom(cx + 22, cy + 12, 'H', hideSym) +
      drawAtom(cx, cy - 4, 'O', hideSym)
    );
  }
  if (formula === 'CO2') {
    return (
      drawAtom(cx - 28, cy, 'O', hideSym) +
      drawAtom(cx + 28, cy, 'O', hideSym) +
      drawAtom(cx, cy, 'C', hideSym)
    );
  }
  if (formula === 'O2') {
    return drawAtom(cx - 14, cy, 'O', hideSym) + drawAtom(cx + 14, cy, 'O', hideSym);
  }
  if (formula === 'N2') {
    return drawAtom(cx - 14, cy, 'N', hideSym) + drawAtom(cx + 14, cy, 'N', hideSym);
  }
  if (formula === 'CH4') {
    return (
      drawAtom(cx, cy - 26, 'H', hideSym) +
      drawAtom(cx, cy + 26, 'H', hideSym) +
      drawAtom(cx - 26, cy, 'H', hideSym) +
      drawAtom(cx + 26, cy, 'H', hideSym) +
      drawAtom(cx, cy, 'C', hideSym)
    );
  }
  if (formula === 'H2') {
    return drawAtom(cx - 10, cy, 'H', hideSym) + drawAtom(cx + 10, cy, 'H', hideSym);
  }
  if (Object.hasOwn(ATOM_COL, formula)) {
    return drawAtom(cx, cy, formula, hideSym);
  }
  return drawAtom(cx, cy, 'C', hideSym);
}

export interface MolOptions {
  quiz?: boolean;
  idPrefix?: string;
}

export interface MolConfig {
  list?: string[];
  cap?: string;
  quiz?: boolean;
  idPrefix?: string;
}

export function MOL(
  listOrCfg: readonly string[] | MolConfig = ['H2O', 'CO2', 'CH4', 'O2'],
  cap = '',
  opts: MolOptions = {},
  idPrefix?: string
): string {
  let list: unknown = listOrCfg;
  let caption = cap;
  let quiz = Boolean(asObj(opts)['quiz']);
  let pref = idPrefix ?? (typeof asObj(opts)['idPrefix'] === 'string' ? String(asObj(opts)['idPrefix']) : undefined);

  if (listOrCfg && !Array.isArray(listOrCfg) && typeof listOrCfg === 'object') {
    const obj = asObj(listOrCfg);
    list = obj['list'] || ['H2O', 'CO2', 'CH4', 'O2'];
    caption = typeof obj['cap'] === 'string' ? obj['cap'] : '';
    quiz = Boolean(obj['quiz']);
    pref = pref ?? (typeof obj['idPrefix'] === 'string' ? obj['idPrefix'] : undefined);
  }

  const arr = (Array.isArray(list) ? list : [list]).map((item) => String(item ?? ''));
  const step = 120;
  const w = Math.max(260, arr.length * step + 20);
  const h = 115;
  let g = '';
  arr.forEach((f, i) => {
    const cx = 70 + i * step;
    g += drawMolAt(cx, 48, f, quiz);
    const lbl = quiz ? `Molécule ${i + 1}` : Object.hasOwn(MOL_NAMES, f) ? MOL_NAMES[f]! : f;
    g += `<text x="${cx}" y="100" text-anchor="middle" font-size="11.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(lbl)}</text>`;
  });
  return wrapV9(w, h, g, caption, 'Modèles moléculaires', pref);
}

export interface ReactionConfig {
  react?: string[];
  prod?: string[];
  rTxt?: string;
  pTxt?: string;
  cap?: string;
  idPrefix?: string;
}

export function REACTION(cfg: ReactionConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const react = Array.isArray(c['react'])
    ? c['react'].map((v) => String(v ?? ''))
    : ['CH4', 'O2', 'O2'];
  const prod = Array.isArray(c['prod'])
    ? c['prod'].map((v) => String(v ?? ''))
    : ['CO2', 'H2O', 'H2O'];
  const w = 580,
    h = 140;
  let g = defsArrow('v9rx', '#2563eb');
  const rxStep = 230 / Math.max(1, react.length);
  react.forEach((m, i) => {
    g += drawMolAt(45 + i * rxStep, 56, m);
  });
  g += `<line x1="255" y1="56" x2="315" y2="56" stroke="#2563eb" stroke-width="3" marker-end="url(#v9rx)"/>`;
  const pxStep = 230 / Math.max(1, prod.length);
  prod.forEach((m, i) => {
    g += drawMolAt(355 + i * pxStep, 56, m);
  });
  g += `<text x="135" y="114" text-anchor="middle" font-size="11.5" font-weight="700" fill="#dc2626" font-family="${V9_FONT}">Réactifs : ${esc(c['rTxt'] || 'CH₄ + 2 O₂')}</text>`;
  g += `<text x="445" y="114" text-anchor="middle" font-size="11.5" font-weight="700" fill="#059669" font-family="${V9_FONT}">Produits : ${esc(c['pTxt'] || 'CO₂ + 2 H₂O')}</text>`;
  return wrapV9(
    w,
    h,
    g,
    c['cap'] || 'Conservation des atomes au cours de la transformation chimique',
    'Réaction chimique',
    prefixOf(c, idPrefix)
  );
}

export interface AtomeConfig {
  Z?: number;
  sym?: string;
  name?: string;
  quiz?: boolean;
  cap?: string;
  idPrefix?: string;
}

export function ATOME(cfg: AtomeConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const Z = Math.max(1, Math.min(18, Math.trunc(finitePos(c['Z'], 6))));
  const sym = String(c['sym'] || 'C');
  const name = String(c['name'] || 'Carbone');
  const quiz = Boolean(c['quiz']);
  const w = 456,
    h = 190;
  const cx = 115,
    cy = 95;
  const hasM = Z > 10;
  const r1 = hasM ? 34 : 42;
  const r2 = hasM ? 58 : 68;
  const r3 = 80;
  let g = '';

  g += `<circle cx="${cx}" cy="${cy}" r="${r1}" fill="none" stroke="#2563eb" stroke-width="1.5" stroke-dasharray="4,3"/>`;
  if (Z > 2)
    g += `<circle cx="${cx}" cy="${cy}" r="${r2}" fill="none" stroke="#2563eb" stroke-width="1.5" stroke-dasharray="4,3"/>`;
  if (hasM)
    g += `<circle cx="${cx}" cy="${cy}" r="${r3}" fill="none" stroke="#2563eb" stroke-width="1.5" stroke-dasharray="4,3"/>`;

  g += `<circle cx="${cx}" cy="${cy}" r="18" fill="#dc2626" stroke="#991b1b" stroke-width="2"/>`;
  g += `<text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="12" font-weight="800" fill="#ffffff" font-family="${V9_FONT}">${quiz ? '+?' : `+${Z}`}</text>`;

  const n1 = Math.min(2, Z);
  for (let i = 0; i < n1; i++) {
    const a = i * Math.PI;
    g += `<circle cx="${(cx + r1 * Math.cos(a)).toFixed(1)}" cy="${(cy + r1 * Math.sin(a)).toFixed(1)}" r="5" fill="#2563eb" stroke="#ffffff" stroke-width="1.4"/>`;
  }
  const n2 = Math.min(8, Math.max(0, Z - 2));
  for (let i = 0; i < n2; i++) {
    const a = (i * 2 * Math.PI) / n2 - Math.PI / 4;
    g += `<circle cx="${(cx + r2 * Math.cos(a)).toFixed(1)}" cy="${(cy + r2 * Math.sin(a)).toFixed(1)}" r="5" fill="#2563eb" stroke="#ffffff" stroke-width="1.4"/>`;
  }
  const n3 = Math.min(8, Math.max(0, Z - 10));
  for (let i = 0; i < n3; i++) {
    const a = (i * 2 * Math.PI) / n3 - Math.PI / 2;
    g += `<circle cx="${(cx + r3 * Math.cos(a)).toFixed(1)}" cy="${(cy + r3 * Math.sin(a)).toFixed(1)}" r="5" fill="#2563eb" stroke="#ffffff" stroke-width="1.4"/>`;
  }

  g += `<rect x="220" y="28" width="222" height="134" rx="10" fill="${V9_SURF2}" stroke="${V9_BDR}"/>`;
  g += `<text x="331" y="54" text-anchor="middle" font-size="12.5" font-weight="800" fill="${V9_INK}" font-family="${V9_FONT}">${quiz ? 'Modèle atomique (?)' : `Atome de ${esc(name)} (${esc(sym)})`}</text>`;
  g += `<text x="234" y="80" font-size="11" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${quiz ? '● Noyau : ? protons (+)' : `● Noyau : ${Z} protons (+)`}</text>`;
  g += `<text x="234" y="102" font-size="11" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${quiz ? '● Cortège : électrons (−)' : `● Cortège : ${Z} électrons (−)`}</text>`;
  if (!quiz && hasM) {
    g += `<text x="234" y="124" font-size="10.5" font-weight="600" fill="${V9_SOFT}" font-family="${V9_FONT}">Couches : K(${n1}) L(${n2}) M(${n3})</text>`;
    g += `<text x="234" y="146" font-size="10.5" font-weight="600" fill="${V9_SOFT}" font-family="${V9_FONT}">Électriquement neutre !</text>`;
  } else {
    g += `<text x="234" y="130" font-size="11" font-weight="600" fill="${V9_SOFT}" font-family="${V9_FONT}">${quiz ? 'Atome neutre : Z protons = Z e⁻' : 'Électriquement neutre !'}</text>`;
  }
  return wrapV9(w, h, g, c['cap'], 'Modèle atomique', prefixOf(c, idPrefix));
}

export interface PhScaleConfig {
  quiz?: boolean;
  val?: number;
  marks?: [number, string][];
  cap?: string;
  idPrefix?: string;
}

export function PH_SCALE(cfg: PhScaleConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const quiz = Boolean(c['quiz']);
  const w = 580,
    h = 155;
  const cols = [
    '#dc2626',
    '#ea580c',
    '#f97316',
    '#f59e0b',
    '#eab308',
    '#84cc16',
    '#22c55e',
    '#10b981',
    '#06b6d4',
    '#0369a1',
    '#2563eb',
    '#4f46e5',
    '#6d28d9',
    '#7e22ce',
    '#581c87',
  ];
  let g = '';
  const bx = 25,
    bw = 35.5;
  for (let i = 0; i <= 14; i++) {
    const x = bx + i * bw;
    const fg = i >= 1 && i <= 8 ? '#0f172a' : '#ffffff';
    g += `<rect x="${x}" y="48" width="${bw - 2}" height="34" rx="4" fill="${cols[i] ?? '#10b981'}"/>`;
    g += `<text x="${x + bw / 2 - 1}" y="69" text-anchor="middle" font-size="11.5" font-weight="800" fill="${fg}" font-family="${V9_FONT}">${i}</text>`;
  }
  if (quiz) {
    g += `<text x="148" y="34" text-anchor="middle" font-size="12" font-weight="800" fill="#dc2626" font-family="${V9_FONT}">pH &lt; 7</text>`;
    g += `<text x="291" y="34" text-anchor="middle" font-size="12" font-weight="800" fill="#059669" font-family="${V9_FONT}">pH = 7</text>`;
    g += `<text x="438" y="34" text-anchor="middle" font-size="12" font-weight="800" fill="#4f46e5" font-family="${V9_FONT}">pH &gt; 7</text>`;
  } else {
    g += `<text x="148" y="34" text-anchor="middle" font-size="12" font-weight="800" fill="#dc2626" font-family="${V9_FONT}">ACIDE (majorité d’ions H⁺)</text>`;
    g += `<text x="291" y="34" text-anchor="middle" font-size="12" font-weight="800" fill="#10b981" font-family="${V9_FONT}">NEUTRE</text>`;
    g += `<text x="438" y="34" text-anchor="middle" font-size="12" font-weight="800" fill="#4f46e5" font-family="${V9_FONT}">BASIQUE (majorité d’ions HO⁻)</text>`;
  }
  const marks: [number, string][] = Array.isArray(c['marks'])
    ? (c['marks'] as [number, string][])
    : quiz
      ? c['val'] !== undefined
        ? [[finiteNum(c['val'], 7), 'Solution ?']]
        : []
      : [
          [2, 'Citron'],
          [7, 'Eau pure'],
          [12, 'Javel'],
        ];
  marks.forEach((mark) => {
    if (!Array.isArray(mark)) return;
    const val = Math.max(0, Math.min(14, finiteNum(mark[0], 7)));
    const lbl = mark[1] ?? '';
    const mx = bx + val * bw + bw / 2 - 1;
    g += `<line x1="${mx}" y1="84" x2="${mx}" y2="105" stroke="${V9_INK}" stroke-width="1.8"/>`;
    g += `<text x="${mx}" y="122" text-anchor="middle" font-size="11" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(lbl)} (${val})</text>`;
  });
  const defaultCap = quiz
    ? ''
    : 'Échelle de pH (0 à 14) : plus on dilue, plus le pH se rapproche de 7';
  const resolvedCap = c['cap'] !== undefined ? c['cap'] : defaultCap;
  return wrapV9(w, h, g, resolvedCap, 'Échelle de pH', prefixOf(c, idPrefix));
}

export interface VerrerieConfig {
  mode?: string;
  cap?: string;
  idPrefix?: string;
}

export function VERRERIE(cfg: VerrerieConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const mode = String(c['mode'] || 'filtration');
  const w = 520,
    h = 195;
  let g = defsArrow('v9vr', '#2563eb');
  if (mode === 'distillation') {
    g += `<circle cx="120" cy="115" r="36" fill="rgba(37,99,235,0.12)" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<rect x="110" y="55" width="20" height="28" fill="none" stroke="#2563eb" stroke-width="2"/>`;
    g += `<line x1="130" y1="68" x2="305" y2="108" stroke="#2563eb" stroke-width="4"/>`;
    g += `<rect x="175" y="72" width="95" height="26" rx="6" transform="rotate(13 222 85)" fill="rgba(6,182,212,0.22)" stroke="#0891b2" stroke-width="1.8"/>`;
    g += `<path d="M305,108 L305,148" stroke="#2563eb" stroke-width="2" stroke-dasharray="3,3"/>`;
    g += `<polygon points="280,165 330,165 322,128 288,128" fill="rgba(6,182,212,0.18)" stroke="#2563eb" stroke-width="2"/>`;
    g += `<text x="120" y="172" text-anchor="middle" font-size="11" font-weight="700" fill="#dc2626" font-family="${V9_FONT}">Ballon chauffé</text>`;
    g += `<text x="225" y="56" text-anchor="middle" font-size="11" font-weight="700" fill="#0891b2" font-family="${V9_FONT}">Réfrigérant (liquéfaction)</text>`;
    g += `<text x="305" y="182" text-anchor="middle" font-size="11" font-weight="700" fill="#2563eb" font-family="${V9_FONT}">Distillat pur</text>`;
  } else if (mode === 'decantation') {
    g += `<rect x="124" y="16" width="22" height="16" rx="3" fill="${V9_SURF2}" stroke="${V9_BDR}" stroke-width="1.6"/>`;
    g += `<path d="M124,32 L92,70 L178,70 L146,32 Z" fill="rgba(234,179,8,0.45)" stroke="#ca8a04" stroke-width="1.6"/>`;
    g += `<path d="M92,70 L127,118 L143,118 L178,70 Z" fill="rgba(37,99,235,0.28)" stroke="#2563eb" stroke-width="1.6"/>`;
    g += `<path d="M124,32 L92,70 L127,118 L127,138 M146,32 L178,70 L143,118 L143,138" fill="none" stroke="${V9_INK}" stroke-width="2.2"/>`;
    g += `<rect x="118" y="124" width="34" height="8" rx="3" fill="#dc2626"/>`;
    g += `<path d="M108,144 L108,180 L162,180 L162,144" fill="rgba(37,99,235,0.14)" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<line x1="135" y1="138" x2="135" y2="164" stroke="#2563eb" stroke-width="2" stroke-dasharray="3,3"/>`;
    g += `<text x="200" y="56" font-size="11" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">← Huile (moins dense, surnage)</text>`;
    g += `<text x="200" y="96" font-size="11" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">← Eau (plus dense, phase inférieure)</text>`;
    g += `<text x="200" y="132" font-size="11" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">← Robinet de l’ampoule à décanter</text>`;
    g += `<text x="200" y="168" font-size="11" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">← Bécher (récupère le liquide le plus dense)</text>`;
  } else {
    g += `<polygon points="105,42 185,42 151,98 139,98" fill="rgba(217,119,6,0.16)" stroke="#d97706" stroke-width="2.2"/>`;
    g += `<line x1="145" y1="98" x2="145" y2="132" stroke="#2563eb" stroke-width="2" stroke-dasharray="3,3"/>`;
    g += `<polygon points="110,172 180,172 169,122 121,122" fill="rgba(37,99,235,0.14)" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<text x="202" y="66" font-size="11" font-weight="700" fill="#d97706" font-family="${V9_FONT}">← Entonnoir + filtre (retient les solides)</text>`;
    g += `<text x="202" y="152" font-size="11" font-weight="700" fill="#2563eb" font-family="${V9_FONT}">← Erlenmeyer : filtrat homogène</text>`;
  }
  return wrapV9(w, h, g, c['cap'], 'Montage de chimie', prefixOf(c, idPrefix));
}

export interface ForcesDoiConfig {
  mode?: string;
  quiz?: boolean;
  obj?: string;
  c1?: string;
  p?: string;
  r?: string;
  cap?: string;
  idPrefix?: string;
}

export function FORCES_DOI(cfg: ForcesDoiConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const mode = String(c['mode'] || 'forces');
  const quiz = Boolean(c['quiz']);
  const w = 460,
    h = 210;
  let g = defsArrow('v9fr', '#dc2626') + defsArrow('v9fg', '#059669');
  if (mode === 'doi') {
    g += `<ellipse cx="230" cy="105" rx="68" ry="26" fill="#dbeafe" stroke="#2563eb" stroke-width="2.4"/>`;
    g += `<text x="230" y="109" text-anchor="middle" font-size="12" font-weight="700" fill="#1e3a8a" font-family="${V9_FONT}">${esc(c['obj'] || 'Balle')}</text>`;
    g += `<ellipse cx="95" cy="45" rx="58" ry="20" fill="#dcfce7" stroke="#059669" stroke-width="1.8"/>`;
    g += `<text x="95" y="49" text-anchor="middle" font-size="11" font-weight="700" fill="#065f46" font-family="${V9_FONT}">${esc(c['c1'] || 'Fil / Table')}</text>`;
    g += `<ellipse cx="365" cy="165" rx="58" ry="20" fill="#fee2e2" stroke="#dc2626" stroke-width="1.8"/>`;
    g += `<text x="365" y="169" text-anchor="middle" font-size="11" font-weight="700" fill="#991b1b" font-family="${V9_FONT}">Terre</text>`;
    g += `<line x1="145" y1="58" x2="185" y2="85" stroke="#059669" stroke-width="2.2"/>`;
    g += `<text x="112" y="92" font-size="10.5" font-weight="700" fill="#059669" font-family="${V9_FONT}">${quiz ? 'Action 1' : 'Contact (trait plein)'}</text>`;
    g += `<line x1="278" y1="124" x2="318" y2="150" stroke="#dc2626" stroke-width="2.2" stroke-dasharray="5,4"/>`;
    g += `<text x="355" y="118" text-anchor="middle" font-size="10.5" font-weight="700" fill="#dc2626" font-family="${V9_FONT}">${quiz ? 'Action 2' : 'À distance (pointillés)'}</text>`;
  } else {
    g += `<line x1="65" y1="138" x2="295" y2="138" stroke="${V9_BDR}" stroke-width="4"/>`;
    g += `<rect x="145" y="88" width="70" height="50" rx="6" fill="rgba(37,99,235,0.14)" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<circle cx="180" cy="113" r="3.5" fill="#dc2626"/>`;
    g += `<line x1="180" y1="113" x2="180" y2="188" stroke="#dc2626" stroke-width="3" marker-end="url(#v9fr)"/>`;
    g += `<text x="192" y="178" font-size="12.5" font-weight="800" fill="#dc2626" font-family="${V9_FONT}">${esc(c['p'] || (quiz ? 'P = ?' : 'P = m × g'))}</text>`;
    g += `<line x1="180" y1="138" x2="180" y2="42" stroke="#059669" stroke-width="3" marker-end="url(#v9fg)"/>`;
    g += `<text x="192" y="56" font-size="12.5" font-weight="800" fill="#059669" font-family="${V9_FONT}">${esc(c['r'] || (quiz ? 'R' : 'R (support)'))}</text>`;
    if (!quiz) {
      g += `<rect x="305" y="42" width="144" height="122" rx="10" fill="${V9_SURF2}" stroke="${V9_BDR}"/>`;
      g += `<text x="377" y="66" text-anchor="middle" font-size="11.5" font-weight="800" fill="${V9_INK}" font-family="${V9_FONT}">4 caractéristiques</text>`;
      g += `<text x="317" y="90" font-size="10.5" fill="${V9_SOFT}" font-family="${V9_FONT}">1. Point d’application</text>`;
      g += `<text x="317" y="110" font-size="10.5" fill="${V9_SOFT}" font-family="${V9_FONT}">2. Direction (droite)</text>`;
      g += `<text x="317" y="130" font-size="10.5" fill="${V9_SOFT}" font-family="${V9_FONT}">3. Sens (flèche)</text>`;
      g += `<text x="317" y="150" font-size="10.5" fill="${V9_SOFT}" font-family="${V9_FONT}">4. Valeur en Newton (N)</text>`;
    }
  }
  return wrapV9(w, h, g, c['cap'], 'Représentation des forces / DOI', prefixOf(c, idPrefix));
}

export function CHRONO(cfg: SimpleCapConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const w = 540,
    h = 165;
  let g = '';
  const rows = [
    { y: 38, lbl: 'Uniforme (v = cte)', xs: [170, 235, 300, 365, 430, 495], col: '#2563eb' },
    { y: 88, lbl: 'Accéléré (v ↗)', xs: [170, 195, 235, 290, 365, 465], col: '#059669' },
    { y: 138, lbl: 'Ralenti (v ↘)', xs: [170, 270, 345, 400, 440, 465], col: '#dc2626' },
  ];
  rows.forEach((r) => {
    g += `<text x="14" y="${r.y + 4}" font-size="11.5" font-weight="700" fill="${r.col}" font-family="${V9_FONT}">${r.lbl}</text>`;
    g += `<line x1="162" y1="${r.y}" x2="515" y2="${r.y}" stroke="${V9_BDR}" stroke-width="1.4" stroke-dasharray="3,3"/>`;
    r.xs.forEach((x, i) => {
      g += `<circle cx="${x}" cy="${r.y}" r="6" fill="${r.col}"/>`;
      g += `<text x="${x}" y="${r.y - 10}" text-anchor="middle" font-size="9" fill="${V9_MUTED}" font-family="${V9_FONT}">t${i}</text>`;
    });
  });
  return wrapV9(
    w,
    h,
    g,
    c['cap'] || 'Chronophotographie : positions relevées à intervalles de temps Δt égaux',
    'Chronophotographie',
    prefixOf(c, idPrefix)
  );
}

export function OPTIQUE(cfg: SimpleCapConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const w = 540,
    h = 185;
  let g = defsArrow('v9op', '#eab308');
  g += `<circle cx="58" cy="92" r="24" fill="#fde047" stroke="#ca8a04" stroke-width="2.2"/>`;
  g += `<text x="58" y="134" text-anchor="middle" font-size="11" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Source</text>`;
  g += `<circle cx="220" cy="92" r="32" fill="#94a3b8" stroke="#334155" stroke-width="2"/>`;
  g += `<path d="M220,60 A32,32 0 0,1 220,124 Z" fill="#1e293b"/>`;
  g += `<polygon points="220,60 445,24 445,160 220,124" fill="rgba(15,23,42,0.18)"/>`;
  g += `<line x1="82" y1="86" x2="445" y2="24" stroke="#eab308" stroke-width="2" marker-end="url(#v9op)"/>`;
  g += `<line x1="82" y1="98" x2="445" y2="160" stroke="#eab308" stroke-width="2" marker-end="url(#v9op)"/>`;
  g += `<line x1="445" y1="16" x2="445" y2="170" stroke="${V9_INK}" stroke-width="4"/>`;
  g += `<line x1="445" y1="24" x2="445" y2="160" stroke="#0f172a" stroke-width="6"/>`;
  g += `<text x="220" y="144" text-anchor="middle" font-size="11" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Objet opaque (ombre propre)</text>`;
  g += `<text x="335" y="96" text-anchor="middle" font-size="11" font-weight="700" fill="${V9_SOFT}" font-family="${V9_FONT}">Cône d’ombre</text>`;
  g += `<text x="488" y="96" text-anchor="middle" font-size="11" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Ombre portée</text>`;
  return wrapV9(
    w,
    h,
    g,
    c['cap'] ||
      'Propagation rectiligne de la lumière : ombre propre, cône d’ombre et ombre portée',
    'Propagation rectiligne de la lumière',
    prefixOf(c, idPrefix)
  );
}

export function ONDE(cfg: SimpleCapConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const w = 520,
    h = 175;
  let g = '';
  const cy = 88;
  g += `<line x1="28" y1="${cy}" x2="495" y2="${cy}" stroke="${V9_BDR}" stroke-width="1.5"/>`;
  let d = '';
  for (let x = 35; x <= 485; x += 4) {
    const y = cy - Math.sin(((x - 35) / 110) * 2 * Math.PI) * 44;
    d += (x === 35 ? 'M' : 'L') + `${x},${y.toFixed(1)} `;
  }
  g += `<path d="${d}" fill="none" stroke="#2563eb" stroke-width="2.6"/>`;
  g += `<line x1="62" y1="30" x2="172" y2="30" stroke="#dc2626" stroke-width="2"/>`;
  g += `<line x1="62" y1="24" x2="62" y2="44" stroke="#dc2626" stroke-width="1.6"/>`;
  g += `<line x1="172" y1="24" x2="172" y2="44" stroke="#dc2626" stroke-width="1.6"/>`;
  g += `<text x="117" y="22" text-anchor="middle" font-size="11.5" font-weight="800" fill="#dc2626" font-family="${V9_FONT}">Période T (f = 1/T)</text>`;
  g += `<line x1="282" y1="${cy}" x2="282" y2="44" stroke="#059669" stroke-width="2.2"/>`;
  g += `<text x="290" y="68" font-size="11.5" font-weight="700" fill="#059669" font-family="${V9_FONT}">Amplitude</text>`;
  g += `<text x="260" y="160" text-anchor="middle" font-size="11.5" font-weight="600" fill="${V9_MUTED}" font-family="${V9_FONT}">Audible humain : 20 Hz → 20 000 Hz (&gt; 20 kHz : ultrasons)</text>`;
  return wrapV9(w, h, g, c['cap'], 'Signal sonore périodique', prefixOf(c, idPrefix));
}

/* ============================================================================
 * 4. SVT : CELLULE, GENETIQUE, CLADO, PHYSIO, GEOLOGIE, PHOTOSYNTH
 * ============================================================================ */

export interface CelluleConfig {
  mode?: string;
  quiz?: boolean;
  cap?: string;
  idPrefix?: string;
}

export function CELLULE(cfg: CelluleConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const mode = String(c['mode'] || 'animale');
  const quiz = Boolean(c['quiz']);
  const w = 505,
    h = 215;
  let g = '';
  if (mode === 'vegetale') {
    g += `<rect x="65" y="28" width="210" height="150" rx="18" fill="#dcfce7" stroke="#15803d" stroke-width="5"/>`;
    g += `<rect x="75" y="38" width="190" height="130" rx="12" fill="#f0fdf4" stroke="#16a34a" stroke-width="2"/>`;
    g += `<ellipse cx="148" cy="108" rx="46" ry="34" fill="#bae6fd" stroke="#0284c7" stroke-width="1.8"/>`;
    g += `<circle cx="222" cy="84" r="24" fill="#c4b5fd" stroke="#6d28d9" stroke-width="2"/>`;
    g += `<ellipse cx="106" cy="66" rx="14" ry="8" fill="#22c55e" stroke="#15803d" stroke-width="1.5"/>`;
    g += `<ellipse cx="228" cy="138" rx="14" ry="8" fill="#22c55e" stroke="#15803d" stroke-width="1.5"/>`;
    if (quiz) {
      const qPts: [number, number, string][] = [
        [278, 42, '1'],
        [246, 84, '2'],
        [195, 114, '3'],
        [246, 142, '4'],
      ];
      qPts.forEach(([x, y, t]) => {
        g += `<circle cx="${x}" cy="${y - 4}" r="10" fill="#ffffff" stroke="#0f172a" stroke-width="1.4"/>`;
        g += `<text x="${x}" y="${y}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#0f172a" font-family="${V9_FONT}">${esc(t)}</text>`;
      });
    } else {
      const lbls: [number, number, string][] = [
        [295, 46, 'Paroi pectocellulosique'],
        [295, 84, 'Noyau (ADN)'],
        [295, 118, 'Vacuole'],
        [295, 152, 'Chloroplaste (photosynthèse)'],
      ];
      lbls.forEach(([x, y, t]) => {
        g += `<text x="${x}" y="${y}" font-size="11.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(t)}</text>`;
      });
    }
  } else {
    g += `<ellipse cx="170" cy="108" rx="105" ry="74" fill="#fef3c7" stroke="#d97706" stroke-width="3"/>`;
    g += `<circle cx="155" cy="104" r="28" fill="#c4b5fd" stroke="#6d28d9" stroke-width="2.2"/>`;
    g += `<circle cx="155" cy="104" r="8" fill="#6d28d9"/>`;
    g += `<ellipse cx="222" cy="82" rx="14" ry="7" fill="#fca5a5" stroke="#dc2626" stroke-width="1.5"/>`;
    const pts: [number, number, string, number, number][] = quiz
      ? [
          [262, 62, '1', 308, 56],
          [182, 102, '2', 308, 102],
          [220, 145, '3', 308, 148],
        ]
      : [
          [262, 62, 'Membrane plasmique', 298, 58],
          [182, 102, 'Noyau (chromosomes/ADN)', 298, 104],
          [220, 145, 'Cytoplasme', 298, 150],
        ];
    pts.forEach(([x1, y1, lbl, x2, y2]) => {
      g += `<line x1="${x1}" y1="${y1}" x2="${x2 - 6}" y2="${y2 - 3}" stroke="${V9_INK}" stroke-width="1.4"/>`;
      g += `<text x="${x2}" y="${y2}" font-size="11.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(lbl)}</text>`;
    });
  }
  return wrapV9(w, h, g, c['cap'], 'Schéma de cellule légendé', prefixOf(c, idPrefix));
}

export interface GenetiqueConfig {
  mode?: string;
  quiz?: boolean;
  a1?: string;
  a2?: string;
  cap?: string;
  idPrefix?: string;
}

export function GENETIQUE(cfg: GenetiqueConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const mode = String(c['mode'] || 'chromosomes');
  const quiz = Boolean(c['quiz']);
  const w = 460;
  let h = 366;
  let g = defsArrow('v9gn', '#2563eb');
  if (mode === 'mitose_meiose') {
    h = 366;
    g += `<rect x="20" y="14" width="420" height="160" rx="12" fill="rgba(37,99,235,0.06)" stroke="#2563eb" stroke-width="1.6"/>`;
    g += `<text x="230" y="38" text-anchor="middle" font-size="13" font-weight="800" fill="#2563eb" font-family="${V9_FONT}">MITOSE (croissance : 2 cellules identiques)</text>`;
    g += `<circle cx="230" cy="74" r="22" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/><text x="230" y="79" text-anchor="middle" font-size="12" font-weight="700" fill="#1e3a8a" font-family="${V9_FONT}">46 chr.</text>`;
    g += `<line x1="212" y1="96" x2="156" y2="124" stroke="#2563eb" stroke-width="2.2" marker-end="url(#v9gn)"/>`;
    g += `<line x1="248" y1="96" x2="304" y2="124" stroke="#2563eb" stroke-width="2.2" marker-end="url(#v9gn)"/>`;
    g += `<circle cx="144" cy="146" r="20" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/><text x="144" y="151" text-anchor="middle" font-size="12" font-weight="700" fill="#1e3a8a" font-family="${V9_FONT}">46 chr.</text>`;
    g += `<circle cx="316" cy="146" r="20" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/><text x="316" y="151" text-anchor="middle" font-size="12" font-weight="700" fill="#1e3a8a" font-family="${V9_FONT}">46 chr.</text>`;

    g += `<rect x="20" y="188" width="420" height="164" rx="12" fill="rgba(124,58,237,0.06)" stroke="#7c3aed" stroke-width="1.6"/>`;
    g += `<text x="230" y="212" text-anchor="middle" font-size="13" font-weight="800" fill="#7c3aed" font-family="${V9_FONT}">MÉIOSE (gamètes : 4 cellules à 23 chromosomes)</text>`;
    g += `<circle cx="230" cy="248" r="22" fill="#f3e8ff" stroke="#7c3aed" stroke-width="2"/><text x="230" y="253" text-anchor="middle" font-size="12" font-weight="700" fill="#5b21b6" font-family="${V9_FONT}">46 chr.</text>`;
    [84, 180, 276, 372].forEach((tx) => {
      g += `<line x1="230" y1="270" x2="${tx}" y2="304" stroke="#7c3aed" stroke-width="1.8"/>`;
      g += `<circle cx="${tx}" cy="324" r="19" fill="#f3e8ff" stroke="#7c3aed" stroke-width="2"/><text x="${tx}" y="329" text-anchor="middle" font-size="12" font-weight="700" fill="#5b21b6" font-family="${V9_FONT}">23</text>`;
    });
  } else {
    h = 328;
    const a1 = String(c['a1'] || 'A');
    const a2 = String(c['a2'] || 'O');
    const pairKey = [a1, a2].sort().join('');
    const pheno =
      pairKey === 'OO'
        ? 'O'
        : pairKey === 'AB'
          ? 'AB'
          : pairKey.includes('A')
            ? 'A'
            : pairKey.includes('B')
              ? 'B'
              : a1;
    const drawChr = (x: number, col: string, allele: string): string => {
      let s = `<rect x="${x}" y="26" width="26" height="114" rx="13" fill="${col}" stroke="${V9_INK}" stroke-width="1.8"/>`;
      s += `<rect x="${x}" y="72" width="26" height="22" fill="#fde047" stroke="#a16207" stroke-width="1.4"/>`;
      s += `<text x="${x + 13}" y="87" text-anchor="middle" font-size="12" font-weight="800" fill="#0f172a" font-family="${V9_FONT}">${esc(allele)}</text>`;
      return s;
    };
    g += drawChr(186, '#93c5fd', a1);
    g += drawChr(248, '#fca5a5', a2);
    g += `<text x="230" y="166" text-anchor="middle" font-size="12.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Paire de chromosomes homologues (n°9)</text>`;
    g += `<rect x="20" y="186" width="420" height="126" rx="10" fill="${V9_SURF2}" stroke="${V9_BDR}"/>`;
    g += `<text x="230" y="216" text-anchor="middle" font-size="12.5" font-weight="800" fill="#2563eb" font-family="${V9_FONT}">Gène : portion d’ADN codant un caractère</text>`;
    g += `<text x="230" y="246" text-anchor="middle" font-size="12" fill="${V9_INK}" font-family="${V9_FONT}">Allèles : versions possibles d’un même gène (ex. A, B, O)</text>`;
    const resTxt = quiz
      ? `Génotype (${esc(a1)} // ${esc(a2)}) → Phénotype : ?`
      : `Génotype (${esc(a1)} // ${esc(a2)}) → Phénotype [${esc(pheno)}]${pheno === 'A' && pairKey === 'AO' ? ' (A dominant)' : ''}`;
    g += `<text x="230" y="280" text-anchor="middle" font-size="12.5" font-weight="700" fill="#059669" font-family="${V9_FONT}">${resTxt}</text>`;
  }
  return wrapV9(w, h, g, c['cap'], 'Schéma de génétique', prefixOf(c, idPrefix));
}

export interface CladoConfig {
  mode?: string;
  cap?: string;
  idPrefix?: string;
}

export function CLADO(cfg: CladoConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const mode = String(c['mode'] || 'arbre');
  const w = 520,
    h = 200;
  const pref = prefixOf(c, idPrefix);
  let g = '';
  if (mode === 'emboite' || mode === 'emboites') {
    g += `<rect x="20" y="14" width="480" height="172" rx="14" fill="rgba(37,99,235,0.08)" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<text x="34" y="34" font-size="11.5" font-weight="800" fill="${V9_INK}" font-family="${V9_FONT}">Vertébrés (squelette interne + vertèbres)</text>`;
    g += `<text x="34" y="170" font-size="11.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Sardine (poisson)</text>`;

    g += `<rect x="148" y="42" width="336" height="132" rx="12" fill="rgba(5,150,105,0.10)" stroke="#059669" stroke-width="2.2"/>`;
    g += `<text x="162" y="62" font-size="11.5" font-weight="800" fill="${V9_INK}" font-family="${V9_FONT}">Tétrapodes (4 membres)</text>`;
    g += `<text x="162" y="158" font-size="11.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Lézard (reptile)</text>`;

    g += `<rect x="282" y="72" width="186" height="90" rx="10" fill="rgba(217,119,6,0.14)" stroke="#d97706" stroke-width="2.2"/>`;
    g += `<text x="296" y="94" font-size="11.5" font-weight="800" fill="${V9_INK}" font-family="${V9_FONT}">Mammifères (poils, mamelles)</text>`;
    g += `<text x="375" y="124" text-anchor="middle" font-size="12" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Chat  •  Humain</text>`;
    return wrapV9(
      w,
      h,
      g,
      c['cap'] ||
        'Classification en groupes emboîtés : chaque boîte regroupe les espèces partageant un attribut commun',
      'Groupes emboîtés',
      pref
    );
  }
  g += `<polyline points="50,168 180,38 365,38" fill="none" stroke="${V9_INK}" stroke-width="2.4"/>`;
  g += `<line x1="88" y1="130" x2="365" y2="130" stroke="${V9_INK}" stroke-width="2"/>`;
  g += `<line x1="124" y1="94" x2="365" y2="94" stroke="${V9_INK}" stroke-width="2"/>`;
  g += `<line x1="154" y1="64" x2="365" y2="64" stroke="${V9_INK}" stroke-width="2"/>`;
  g += `<line x1="365" y1="26" x2="365" y2="152" stroke="${V9_BDR}" stroke-width="1.2" stroke-dasharray="3,3"/>`;
  const nodes: [number, number, string][] = [
    [70, 148, 'Vertèbres'],
    [106, 112, '4 membres'],
    [138, 80, 'Poils &amp; mamelles'],
  ];
  nodes.forEach(([x, y, txt]) => {
    g += `<rect x="${x - 5}" y="${y - 5}" width="10" height="10" fill="#dc2626"/>`;
    g += `<text x="${x + 12}" y="${y + 14}" font-size="10.5" font-weight="700" fill="#dc2626" font-family="${V9_FONT}">${txt}</text>`;
  });
  const taxa: [number, number, string][] = [
    [374, 134, 'Sardine (poisson)'],
    [374, 98, 'Lézard (reptile)'],
    [374, 68, 'Chat'],
    [374, 42, 'Humain'],
  ];
  taxa.forEach(([x, y, txt]) => {
    g += `<circle cx="365" cy="${y - 4}" r="3.5" fill="#2563eb"/>`;
    g += `<text x="${x}" y="${y}" font-size="12" font-weight="700" fill="#2563eb" font-family="${V9_FONT}">${txt}</text>`;
  });
  return wrapV9(
    w,
    h,
    g,
    c['cap'] ||
      'Arbre de parenté : plus deux espèces partagent d’innovations, plus leur ancêtre commun est récent',
    'Arbre de parenté',
    pref
  );
}

export interface PhysioConfig {
  mode?: string;
  cap?: string;
  idPrefix?: string;
}

export function PHYSIO(cfg: PhysioConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const mode = String(c['mode'] || 'nerveux');
  let w = 560,
    h = 195;
  let g =
    defsArrow('v9ph', '#2563eb') +
    defsArrow('v9pr', '#dc2626') +
    defsArrow('v9pg', '#059669');
  if (mode === 'alveole') {
    w = 440;
    h = 304;
    g += `<ellipse cx="220" cy="68" rx="135" ry="48" fill="#e0f2fe" stroke="#0284c7" stroke-width="2.4"/>`;
    g += `<text x="220" y="64" text-anchor="middle" font-size="13" font-weight="800" fill="#0369a1" font-family="${V9_FONT}">Alvéole pulmonaire</text>`;
    g += `<text x="220" y="84" text-anchor="middle" font-size="12" fill="#0369a1" font-family="${V9_FONT}">Air riche en dioxygène (O₂)</text>`;

    g += `<line x1="168" y1="118" x2="168" y2="188" stroke="#2563eb" stroke-width="3" marker-end="url(#v9ph)"/>`;
    g += `<text x="150" y="158" text-anchor="end" font-size="12.5" font-weight="800" fill="#2563eb" font-family="${V9_FONT}">O₂</text>`;
    g += `<line x1="272" y1="188" x2="272" y2="118" stroke="#dc2626" stroke-width="3" marker-end="url(#v9pr)"/>`;
    g += `<text x="290" y="158" text-anchor="start" font-size="12.5" font-weight="800" fill="#dc2626" font-family="${V9_FONT}">CO₂</text>`;

    g += `<rect x="44" y="194" width="352" height="90" rx="45" fill="#fee2e2" stroke="#dc2626" stroke-width="2.4"/>`;
    g += `<text x="220" y="232" text-anchor="middle" font-size="13" font-weight="800" fill="#991b1b" font-family="${V9_FONT}">Capillaire sanguin</text>`;
    g += `<text x="220" y="254" text-anchor="middle" font-size="12" fill="#991b1b" font-family="${V9_FONT}">Sang enrichi en O₂ → vers les muscles</text>`;
  } else if (mode === 'muscle') {
    w = 440;
    h = 318;
    g += `<rect x="40" y="16" width="360" height="96" rx="44" fill="#fee2e2" stroke="#dc2626" stroke-width="2.4"/>`;
    g += `<text x="220" y="54" text-anchor="middle" font-size="13" font-weight="800" fill="#991b1b" font-family="${V9_FONT}">Capillaire sanguin</text>`;
    g += `<text x="220" y="76" text-anchor="middle" font-size="12" fill="#991b1b" font-family="${V9_FONT}">Sang entrant riche en O₂ et glucose</text>`;

    g += `<line x1="150" y1="114" x2="150" y2="178" stroke="#2563eb" stroke-width="2.8" marker-end="url(#v9ph)"/>`;
    g += `<text x="136" y="151" text-anchor="end" font-size="12" font-weight="800" fill="${V9_INK}" font-family="${V9_FONT}">O₂ + Glucose</text>`;
    g += `<line x1="290" y1="178" x2="290" y2="114" stroke="#dc2626" stroke-width="2.8" marker-end="url(#v9pr)"/>`;
    g += `<text x="304" y="151" text-anchor="start" font-size="12" font-weight="800" fill="${V9_INK}" font-family="${V9_FONT}">CO₂ + Déchets</text>`;

    g += `<rect x="40" y="184" width="360" height="118" rx="18" fill="#fef3c7" stroke="#d97706" stroke-width="2.4"/>`;
    g += `<text x="220" y="216" text-anchor="middle" font-size="13" font-weight="800" fill="#92400e" font-family="${V9_FONT}">Cellule musculaire</text>`;
    g += `<text x="220" y="242" text-anchor="middle" font-size="12" font-weight="700" fill="#0f172a" font-family="${V9_FONT}">Glucose + O₂ → Énergie (contraction + chaleur)</text>`;
    g += `<text x="220" y="268" text-anchor="middle" font-size="12" fill="#991b1b" font-family="${V9_FONT}">Rejette CO₂ et autres déchets dans le sang</text>`;
  } else if (mode === 'cycle') {
    g += `<text x="280" y="24" text-anchor="middle" font-size="12" font-weight="800" fill="${V9_INK}" font-family="${V9_FONT}">Cycle ovarien et utérin (28 jours en moyenne)</text>`;
    const x0 = 40,
      xEnd = 520;
    const mapJ = (j: number): number => x0 + ((j - 1) / 27) * (xEnd - x0);
    g += `<rect x="${mapJ(1).toFixed(1)}" y="96" width="${(mapJ(5) - mapJ(1)).toFixed(1)}" height="36" rx="4" fill="#fecaca" stroke="#dc2626" stroke-width="1.8"/>`;
    g += `<text x="${((mapJ(1) + mapJ(5)) / 2).toFixed(1)}" y="118" text-anchor="middle" font-size="10" font-weight="800" fill="#991b1b" font-family="${V9_FONT}">Règles</text>`;
    g += `<path d="M${mapJ(5).toFixed(1)},132 L${mapJ(14).toFixed(1)},104 L${mapJ(24).toFixed(1)},86 L${mapJ(28).toFixed(1)},92 L${mapJ(28).toFixed(1)},132 Z" fill="#fed7aa" stroke="#d97706" stroke-width="1.8"/>`;
    g += `<text x="${mapJ(20).toFixed(1)}" y="122" text-anchor="middle" font-size="10.5" font-weight="700" fill="#92400e" font-family="${V9_FONT}">Muqueuse utérine épaissie</text>`;
    const x14 = mapJ(14);
    g += `<line x1="${x14.toFixed(1)}" y1="42" x2="${x14.toFixed(1)}" y2="146" stroke="#7c3aed" stroke-width="2.2" stroke-dasharray="4,3"/>`;
    g += `<circle cx="${x14.toFixed(1)}" cy="60" r="10" fill="#f3e8ff" stroke="#7c3aed" stroke-width="2.2"/>`;
    g += `<text x="${x14.toFixed(1)}" y="40" text-anchor="middle" font-size="11" font-weight="800" fill="${V9_INK}" font-family="${V9_FONT}">Ovulation (J14)</text>`;
    g += `<line x1="${x0}" y1="146" x2="${xEnd}" y2="146" stroke="${V9_INK}" stroke-width="1.8"/>`;
    [1, 5, 14, 21, 28].forEach((j) => {
      const tx = mapJ(j);
      g += `<line x1="${tx.toFixed(1)}" y1="142" x2="${tx.toFixed(1)}" y2="152" stroke="${V9_INK}" stroke-width="1.4"/>`;
      g += `<text x="${tx.toFixed(1)}" y="166" text-anchor="middle" font-size="10.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">J${j}</text>`;
    });
    g += `<text x="280" y="185" text-anchor="middle" font-size="10" font-weight="600" fill="${V9_MUTED}" font-family="${V9_FONT}">Période de fécondité autour de J14 • En l’absence de fécondation : nouvelles règles à J28</text>`;
  } else if (mode === 'immunite') {
    g += `<line x1="55" y1="158" x2="520" y2="158" stroke="${V9_INK}" stroke-width="1.8"/>`;
    g += `<line x1="55" y1="158" x2="55" y2="24" stroke="${V9_INK}" stroke-width="1.8"/>`;
    g += `<text x="62" y="34" text-anchor="start" font-size="10.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Anticorps</text>`;
    g += `<text x="518" y="174" text-anchor="end" font-size="10.5" fill="${V9_MUTED}" font-family="${V9_FONT}">Temps (jours)</text>`;
    g += `<path d="M55,155 Q125,155 165,112 Q205,150 260,152 Q295,148 335,34 Q385,68 495,90" fill="none" stroke="#2563eb" stroke-width="3"/>`;
    g += `<text x="165" y="98" text-anchor="middle" font-size="11" font-weight="700" fill="#d97706" font-family="${V9_FONT}">1er contact (lent)</text>`;
    g += `<text x="365" y="26" text-anchor="middle" font-size="11.5" font-weight="800" fill="#059669" font-family="${V9_FONT}">2e contact / Mémoire : rapide &amp; massif !</text>`;
  } else {
    const boxes: [number, string, string, string, string][] = [
      [16, 'Organe sensoriel', 'Récepteur (œil…)', '#fef3c7', '#d97706'],
      [212, 'Centre nerveux', 'Cerveau / Moelle', '#dbeafe', '#2563eb'],
      [408, 'Organe effecteur', 'Muscle (mouvement)', '#dcfce7', '#059669'],
    ];
    boxes.forEach(([x, t, s, bg, bd]) => {
      g += `<rect x="${x}" y="62" width="136" height="62" rx="10" fill="${bg}" stroke="${bd}" stroke-width="2.2"/>`;
      g += `<text x="${x + 68}" y="87" text-anchor="middle" font-size="11.5" font-weight="800" fill="#0f172a" font-family="${V9_FONT}">${t}</text>`;
      g += `<text x="${x + 68}" y="108" text-anchor="middle" font-size="10" fill="#334155" font-family="${V9_FONT}">${s}</text>`;
    });
    g += `<line x1="152" y1="93" x2="208" y2="93" stroke="#2563eb" stroke-width="2.4" marker-end="url(#v9ph)"/>`;
    g += `<text x="180" y="54" text-anchor="middle" font-size="10" font-weight="700" fill="#2563eb" font-family="${V9_FONT}">Nerf sensitif</text>`;
    g += `<line x1="348" y1="93" x2="404" y2="93" stroke="#dc2626" stroke-width="2.4" marker-end="url(#v9pr)"/>`;
    g += `<text x="376" y="54" text-anchor="middle" font-size="10" font-weight="700" fill="#dc2626" font-family="${V9_FONT}">Nerf moteur</text>`;
    g += `<text x="280" y="156" text-anchor="middle" font-size="11" font-weight="600" fill="${V9_MUTED}" font-family="${V9_FONT}">Message nerveux : électrique le long du neurone, chimique dans la synapse</text>`;
  }
  return wrapV9(w, h, g, c['cap'], 'Schéma de physiologie humaine', prefixOf(c, idPrefix));
}

export interface GeologieConfig {
  mode?: string;
  quiz?: boolean;
  cap?: string;
  idPrefix?: string;
}

export function GEOLOGIE(cfg: GeologieConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const mode = String(c['mode'] || 'tectonique');
  const quiz = Boolean(c['quiz']);
  let w = 540,
    h = 210;
  let g = defsArrow('v9ge', '#dc2626') + defsArrow('v9gb', '#2563eb');
  if (mode === 'seisme') {
    g += `<rect x="24" y="62" width="492" height="122" fill="#fef3c7" stroke="#b45309" stroke-width="1.8"/>`;
    g += `<line x1="24" y1="62" x2="516" y2="62" stroke="#15803d" stroke-width="4"/>`;
    g += `<line x1="210" y1="62" x2="285" y2="184" stroke="#7c2d12" stroke-width="3" stroke-dasharray="6,3"/>`;
    g += `<circle cx="248" cy="132" r="8" fill="#dc2626"/>`;
    [24, 46, 68].forEach((r) => {
      g += `<circle cx="248" cy="132" r="${r}" fill="none" stroke="#dc2626" stroke-width="1.6" stroke-dasharray="4,3"/>`;
    });
    g += `<line x1="248" y1="124" x2="248" y2="66" stroke="#2563eb" stroke-width="1.8" stroke-dasharray="3,3"/>`;
    g += `<circle cx="248" cy="62" r="6" fill="#2563eb"/>`;
    g += `<text x="248" y="42" text-anchor="middle" font-size="12" font-weight="800" fill="#2563eb" font-family="${V9_FONT}">${quiz ? 'Point A (?)' : 'ÉPICENTRE (dégâts maximaux en surface)'}</text>`;
    g += `<text x="328" y="138" font-size="12" font-weight="800" fill="#dc2626" font-family="${V9_FONT}">${quiz ? '← Point B (?)' : '← FOYER (rupture de faille)'}</text>`;
    g += `<text x="112" y="152" text-anchor="middle" font-size="12" font-weight="700" fill="#991b1b" font-family="${V9_FONT}">Ondes sismiques</text>`;
  } else if (mode === 'volcan') {
    w = 460;
    h = 396;
    // Top card: Volcan EFFUSIF
    g += `<rect x="20" y="14" width="420" height="176" rx="12" fill="${V9_SURF2}" stroke="${V9_BDR}"/>`;
    g += `<text x="230" y="38" text-anchor="middle" font-size="13.5" font-weight="800" fill="${V9_INK}" font-family="${V9_FONT}">Volcan EFFUSIF</text>`;
    g += `<polygon points="120,138 214,68 246,68 340,138" fill="#78716c" stroke="#44403c" stroke-width="1.8"/>`;
    g += `<rect x="224" y="68" width="12" height="72" fill="#ef4444"/>`;
    g += `<path d="M230,68 Q270,84 316,134" fill="none" stroke="#f97316" stroke-width="5.5" stroke-linecap="round"/>`;
    g += `<path d="M230,68 Q190,84 148,134" fill="none" stroke="#ef4444" stroke-width="4.5" stroke-linecap="round"/>`;
    g += `<text x="230" y="160" text-anchor="middle" font-size="12" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Magma fluide · Coulées de lave</text>`;
    g += `<text x="230" y="179" text-anchor="middle" font-size="12" fill="${V9_MUTED}" font-family="${V9_FONT}">Ex. Piton de la Fournaise</text>`;

    // Bottom card: Volcan EXPLOSIF
    g += `<rect x="20" y="206" width="420" height="176" rx="12" fill="${V9_SURF2}" stroke="${V9_BDR}"/>`;
    g += `<text x="230" y="230" text-anchor="middle" font-size="13.5" font-weight="800" fill="${V9_INK}" font-family="${V9_FONT}">Volcan EXPLOSIF</text>`;
    g += `<polygon points="120,330 214,264 246,264 340,330" fill="#64748b" stroke="#334155" stroke-width="1.8"/>`;
    g += `<rect x="224" y="268" width="12" height="62" fill="#b91c1c"/>`;
    g += `<ellipse cx="230" cy="264" rx="18" ry="10" fill="#991b1b"/>`;
    g += `<ellipse cx="230" cy="244" rx="42" ry="14" fill="#94a3b8" stroke="#475569" stroke-width="1.5"/>`;
    g += `<path d="M242,268 Q284,288 320,324" fill="none" stroke="#64748b" stroke-width="6.5" stroke-dasharray="6,3"/>`;
    g += `<text x="230" y="352" text-anchor="middle" font-size="12" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Magma visqueux · Dôme &amp; nuée ardente</text>`;
    g += `<text x="230" y="371" text-anchor="middle" font-size="12" fill="${V9_MUTED}" font-family="${V9_FONT}">Ex. Montagne Pelée, Vésuve</text>`;
  } else if (mode === 'serre') {
    g += `<rect x="16" y="14" width="508" height="182" rx="12" fill="#e0f2fe" stroke="${V9_BDR}"/>`;
    g += `<circle cx="64" cy="48" r="22" fill="#fde047" stroke="#ca8a04" stroke-width="2"/>`;
    g += `<text x="64" y="52" text-anchor="middle" font-size="10" font-weight="800" fill="#713f12" font-family="${V9_FONT}">Soleil</text>`;
    g += `<rect x="16" y="78" width="508" height="24" fill="rgba(124,58,237,0.18)" stroke="#7c3aed" stroke-width="1.4" stroke-dasharray="5,3"/>`;
    g += `<text x="270" y="94" text-anchor="middle" font-size="10.5" font-weight="800" fill="#5b21b6" font-family="${V9_FONT}">Atmosphère : gaz à effet de serre (CO₂, CH₄, H₂O)</text>`;
    g += `<rect x="16" y="158" width="508" height="38" rx="6" fill="#bbf7d0" stroke="#15803d" stroke-width="1.8"/>`;
    g += `<text x="270" y="182" text-anchor="middle" font-size="11.5" font-weight="800" fill="#14532d" font-family="${V9_FONT}">Surface terrestre (réchauffée)</text>`;
    g += `<line x1="88" y1="56" x2="176" y2="154" stroke="#ca8a04" stroke-width="2.6" marker-end="url(#v9ge)"/>`;
    g += `<text x="108" y="132" font-size="10" font-weight="700" fill="#92400e" font-family="${V9_FONT}">Rayons solaires</text>`;
    g += `<line x1="255" y1="156" x2="310" y2="44" stroke="#dc2626" stroke-width="2.2" stroke-dasharray="4,3" marker-end="url(#v9ge)"/>`;
    g += `<text x="336" y="54" font-size="10" font-weight="700" fill="#991b1b" font-family="${V9_FONT}">IR échappés</text>`;
    g += `<line x1="365" y1="156" x2="405" y2="104" stroke="#dc2626" stroke-width="2.4" marker-end="url(#v9ge)"/>`;
    g += `<line x1="408" y1="104" x2="448" y2="154" stroke="#dc2626" stroke-width="2.4" marker-end="url(#v9ge)"/>`;
    g += `<text x="454" y="132" text-anchor="middle" font-size="10" font-weight="800" fill="#991b1b" font-family="${V9_FONT}">IR piégés (GES)</text>`;
  } else {
    g += `<rect x="20" y="112" width="500" height="78" fill="#fed7aa"/>`;
    g += `<rect x="20" y="68" width="190" height="44" fill="#cbd5e1" stroke="#334155" stroke-width="1.8"/>`;
    g += `<polygon points="230,68 390,68 445,168 415,176 365,112 230,112" fill="#94a3b8" stroke="#334155" stroke-width="1.8"/>`;
    g += `<polygon points="390,56 520,56 520,112 390,112" fill="#e2e8f0" stroke="#334155" stroke-width="1.8"/>`;
    g += `<polygon points="205,190 220,62 235,190" fill="#ef4444"/>`;
    g += `<line x1="192" y1="88" x2="148" y2="88" stroke="#dc2626" stroke-width="2.4" marker-end="url(#v9ge)"/>`;
    g += `<line x1="248" y1="88" x2="292" y2="88" stroke="#dc2626" stroke-width="2.4" marker-end="url(#v9ge)"/>`;
    g += `<text x="220" y="42" text-anchor="middle" font-size="11.5" font-weight="800" fill="#dc2626" font-family="${V9_FONT}">${quiz ? 'Zone 1 (?)' : 'Dorsale (divergence)'}</text>`;
    g += `<text x="415" y="42" text-anchor="middle" font-size="11.5" font-weight="800" fill="#2563eb" font-family="${V9_FONT}">${quiz ? 'Zone 2 (?)' : 'Fosse / Subduction'}</text>`;
    g += `<text x="95" y="155" font-size="11" font-weight="700" fill="#9a3412" font-family="${V9_FONT}">${quiz ? 'Zone 3 (?)' : 'Asthénosphère (ductile)'}</text>`;
  }
  return wrapV9(w, h, g, c['cap'], 'Coupe géologique', prefixOf(c, idPrefix));
}

export function PHOTOSYNTH(cfg: SimpleCapConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const w = 500,
    h = 205;
  let g = defsArrow('v9ps', '#16a34a') + defsArrow('v9pb', '#2563eb');
  g += `<circle cx="72" cy="46" r="22" fill="#fde047" stroke="#ca8a04" stroke-width="2"/>`;
  g += `<text x="72" y="84" text-anchor="middle" font-size="10.5" font-weight="700" fill="#a16207" font-family="${V9_FONT}">Lumière</text>`;
  g += `<rect x="242" y="65" width="16" height="95" fill="#15803d"/>`;
  g += `<ellipse cx="295" cy="82" rx="45" ry="20" fill="#22c55e" stroke="#15803d" stroke-width="2"/>`;
  g += `<ellipse cx="205" cy="98" rx="42" ry="18" fill="#22c55e" stroke="#15803d" stroke-width="2"/>`;
  g += `<rect x="145" y="158" width="210" height="34" rx="6" fill="#fef3c7" stroke="#b45309"/>`;
  g += `<text x="250" y="180" text-anchor="middle" font-size="11" font-weight="700" fill="#92400e" font-family="${V9_FONT}">Racines : Eau + Sels minéraux</text>`;
  g += `<line x1="234" y1="156" x2="234" y2="75" stroke="#2563eb" stroke-width="2.4" marker-end="url(#v9pb)"/>`;
  g += `<text x="172" y="142" text-anchor="end" font-size="10.5" font-weight="700" fill="#2563eb" font-family="${V9_FONT}">Sève brute ↑</text>`;
  g += `<line x1="266" y1="95" x2="266" y2="154" stroke="#16a34a" stroke-width="2.4" marker-end="url(#v9ps)"/>`;
  g += `<text x="342" y="142" font-size="10.5" font-weight="700" fill="#16a34a" font-family="${V9_FONT}">Sève élaborée (glucides) ↓</text>`;
  g += `<text x="358" y="66" font-size="11" font-weight="700" fill="#dc2626" font-family="${V9_FONT}">← CO₂ absorbé</text>`;
  g += `<text x="358" y="92" font-size="11" font-weight="700" fill="#0284c7" font-family="${V9_FONT}">→ O₂ rejeté</text>`;
  return wrapV9(
    w,
    h,
    g,
    c['cap'] ||
      'Photosynthèse dans les feuilles chlorophylliennes : Lumière + CO₂ + Eau → Matière organique + O₂',
    'Photosynthèse et circulation des sèves',
    prefixOf(c, idPrefix)
  );
}

/* ============================================================================
 * 5. HISTOIRE-GÉOGRAPHIE & EMC : CARTE_GEO, CARTE_HIST, FRISE_SYNC
 * ============================================================================ */

export interface CarteGeoConfig {
  mode?: string;
  quiz?: boolean;
  note?: string;
  cap?: string;
  idPrefix?: string;
}

export function CARTE_GEO(cfg: CarteGeoConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const mode = String(c['mode'] || 'monde_maritime');
  const quiz = Boolean(c['quiz']);
  let w = 560,
    h = 245;
  let g = defsArrow('v9cg', '#dc2626');

  if (mode === 'ue') {
    w = 460;
    h = 382;
    g += `<rect x="20" y="14" width="420" height="218" rx="12" fill="#e0f2fe" stroke="${V9_BDR}"/>`;
    g += `<polygon points="96,160 152,152 158,194 104,202" fill="#fef3c7" stroke="#d97706" stroke-width="1.6"/>`;
    g += `<polygon points="144,100 202,92 214,146 162,158 138,130" fill="#dbeafe" stroke="#2563eb" stroke-width="1.8"/>`;
    g += `<polygon points="202,74 266,70 272,126 208,128" fill="#dcfce7" stroke="#059669" stroke-width="1.8"/>`;
    g += `<polygon points="266,72 328,74 334,122 272,124" fill="#f3e8ff" stroke="#7c3aed" stroke-width="1.6"/>`;
    g += `<polygon points="218,130 258,132 278,192 254,198 228,158" fill="#fecaca" stroke="#dc2626" stroke-width="1.6"/>`;
    const pts: [number, number, string, string, number][] = [
      [194, 92, quiz ? '1' : 'Bruxelles', '#dc2626', 6],
      [170, 114, quiz ? '2' : 'Paris', '#2563eb', 5],
      [242, 86, quiz ? '3' : 'Berlin', '#059669', 5],
      [208, 122, quiz ? '4' : 'Strasbourg', '#7c3aed', 5],
      [128, 178, quiz ? '5' : 'Madrid', '#d97706', 4.5],
      [252, 168, quiz ? '6' : 'Rome', '#dc2626', 4.5],
    ];
    pts.forEach(([x, y, lbl, col, r]) => {
      g += `<circle cx="${x}" cy="${y}" r="${r}" fill="${col}" stroke="#ffffff" stroke-width="1.4"/>`;
      g += `<text x="${x + 9}" y="${y + 4}" font-size="12" font-weight="800" fill="#0f172a" font-family="${V9_FONT}">${esc(lbl)}</text>`;
    });
    g += `<rect x="20" y="244" width="420" height="124" rx="10" fill="${V9_SURF2}" stroke="${V9_BDR}"/>`;
    g += `<text x="230" y="268" text-anchor="middle" font-size="13" font-weight="800" fill="${V9_INK}" font-family="${V9_FONT}">Union européenne (UE) — 27 États membres</text>`;
    g += `<text x="36" y="294" font-size="12" fill="${V9_SOFT}" font-family="${V9_FONT}">${quiz ? '• Commission : ville n°1 (?)' : '• Bruxelles : Commission'}</text>`;
    g += `<text x="242" y="294" font-size="12" fill="${V9_SOFT}" font-family="${V9_FONT}">${quiz ? '• Parlement : ville n°4 (?)' : '• Strasbourg : Parlement'}</text>`;
    g += `<text x="36" y="320" font-size="12" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">• Espace Schengen</text>`;
    g += `<text x="242" y="320" font-size="12" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">• Zone euro (20 pays)</text>`;
    g += `<text x="230" y="350" text-anchor="middle" font-size="12" fill="${V9_MUTED}" font-family="${V9_FONT}">Mégalopole européenne : de Londres à Milan</text>`;
  } else if (mode === 'france') {
    w = 460;
    h = 378;
    g += `<rect x="20" y="14" width="420" height="218" rx="12" fill="#e0f2fe" stroke="${V9_BDR}"/>`;
    g += `<polygon points="228,34 312,58 332,115 308,184 245,204 166,184 156,120 134,82 186,56" fill="#fef9c3" stroke="#ca8a04" stroke-width="2.2"/>`;
    const pts: [number, number, string, string, number][] = [
      [232, 84, quiz ? '1' : 'Paris (pôle mondial)', '#dc2626', 7],
      [278, 136, quiz ? '2' : 'Lyon', '#2563eb', 5],
      [294, 178, quiz ? '3' : 'Marseille', '#2563eb', 5],
      [186, 158, quiz ? '4' : 'Bordeaux / Toulouse', '#2563eb', 5],
      [236, 44, quiz ? '5' : 'Lille / Mer du Nord', '#059669', 5],
    ];
    g += `<line x1="232" y1="84" x2="278" y2="136" stroke="#dc2626" stroke-width="2" stroke-dasharray="4,3"/>`;
    g += `<line x1="278" y1="136" x2="294" y2="178" stroke="#dc2626" stroke-width="2" stroke-dasharray="4,3"/>`;
    g += `<line x1="232" y1="84" x2="186" y2="158" stroke="#dc2626" stroke-width="1.8" stroke-dasharray="4,3"/>`;
    pts.forEach(([x, y, lbl, col, r]) => {
      g += `<circle cx="${x}" cy="${y}" r="${r}" fill="${col}" stroke="#ffffff" stroke-width="1.5"/>`;
      g += `<text x="${x + 10}" y="${y + 4}" font-size="12" font-weight="700" fill="#0f172a" font-family="${V9_FONT}">${esc(lbl)}</text>`;
    });
    g += `<rect x="20" y="244" width="420" height="120" rx="10" fill="${V9_SURF2}" stroke="${V9_BDR}"/>`;
    g += `<text x="230" y="268" text-anchor="middle" font-size="13" font-weight="800" fill="${V9_INK}" font-family="${V9_FONT}">Organisation urbaine et axes (France)</text>`;
    g += `<circle cx="44" cy="292" r="6" fill="#dc2626"/><text x="58" y="296" font-size="12" fill="${V9_SOFT}" font-family="${V9_FONT}">Métropole mondiale</text>`;
    g += `<circle cx="242" cy="292" r="5.5" fill="#2563eb"/><text x="256" y="296" font-size="12" fill="${V9_SOFT}" font-family="${V9_FONT}">Métropoles régionales</text>`;
    g += `<line x1="36" y1="322" x2="58" y2="322" stroke="#dc2626" stroke-width="2.2" stroke-dasharray="4,3"/><text x="66" y="326" font-size="12" fill="${V9_SOFT}" font-family="${V9_FONT}">Axes LGV &amp; flux</text>`;
    g += `<text x="242" y="326" font-size="12" font-weight="600" fill="#0284c7" font-family="${V9_FONT}">Manche • Atlantique • Méd.</text>`;
    g += `<text x="230" y="350" text-anchor="middle" font-size="12" fill="${V9_MUTED}" font-family="${V9_FONT}">3 façades maritimes ouvertes sur l’Europe et le monde</text>`;
  } else if (mode === 'metropole') {
    w = 460;
    h = 374;
    g += `<circle cx="230" cy="116" r="96" fill="#dcfce7" stroke="#16a34a" stroke-width="2"/>`;
    g += `<circle cx="230" cy="116" r="60" fill="#fef3c7" stroke="#d97706" stroke-width="2"/>`;
    g += `<circle cx="230" cy="116" r="28" fill="#fecaca" stroke="#dc2626" stroke-width="2.2"/>`;
    g += `<text x="230" y="121" text-anchor="middle" font-size="12" font-weight="800" fill="#991b1b" font-family="${V9_FONT}">Centre</text>`;
    g += `<text x="230" y="76" text-anchor="middle" font-size="12" font-weight="700" fill="#92400e" font-family="${V9_FONT}">Banlieues</text>`;
    g += `<text x="230" y="40" text-anchor="middle" font-size="12" font-weight="700" fill="#166534" font-family="${V9_FONT}">Couronne périurbaine</text>`;
    g += `<rect x="20" y="224" width="420" height="136" rx="10" fill="${V9_SURF2}" stroke="${V9_BDR}"/>`;
    g += `<text x="230" y="248" text-anchor="middle" font-size="13" font-weight="800" fill="${V9_INK}" font-family="${V9_FONT}">Organisation d’une aire urbaine</text>`;
    g += `<text x="36" y="274" font-size="12" font-weight="700" fill="#dc2626" font-family="${V9_FONT}">● Ville-centre : emplois, quartier d’affaires (CBD), services</text>`;
    g += `<text x="36" y="298" font-size="12" font-weight="700" fill="#d97706" font-family="${V9_FONT}">● Banlieues : habitat collectif ou pavillonnaire, zones d’activités</text>`;
    g += `<text x="36" y="322" font-size="12" font-weight="700" fill="#16a34a" font-family="${V9_FONT}">● Périurbain : espaces ruraux et migrations pendulaires</text>`;
    g += `<text x="230" y="346" text-anchor="middle" font-size="12" fill="${V9_MUTED}" font-family="${V9_FONT}">Plus de 55 % de l’humanité vit en ville.</text>`;
  } else {
    g += `<rect x="14" y="16" width="532" height="186" rx="12" fill="#e0f2fe" stroke="${V9_BDR}"/>`;
    g += `<polygon points="48,54 135,44 148,100 105,115 72,96" fill="#cbd5e1" stroke="#64748b"/>`;
    g += `<polygon points="116,118 158,128 144,186 112,175" fill="#cbd5e1" stroke="#64748b"/>`;
    g += `<polygon points="232,48 312,46 306,88 238,88" fill="#cbd5e1" stroke="#64748b"/>`;
    g += `<polygon points="242,92 316,96 302,172 252,160" fill="#cbd5e1" stroke="#64748b"/>`;
    g += `<polygon points="314,48 456,56 444,132 344,126 318,90" fill="#cbd5e1" stroke="#64748b"/>`;
    g += `<polygon points="434,148 492,150 486,184 438,180" fill="#cbd5e1" stroke="#64748b"/>`;
    if (mode === 'peuplement') {
      const clusters: [number, number, string][] = [
        [416, 94, 'Asie de l’Est'],
        [366, 108, 'Asie du Sud'],
        [266, 68, 'Europe'],
      ];
      clusters.forEach(([x, y, l], i) => {
        g += `<circle cx="${x}" cy="${y}" r="22" fill="rgba(220,38,38,0.32)" stroke="#dc2626" stroke-width="2"/>`;
        g += `<text x="${x}" y="${y + 4}" text-anchor="middle" font-size="10" font-weight="800" fill="#7f1d1d" font-family="${V9_FONT}">${quiz ? i + 1 : l}</text>`;
      });
    } else {
      g += `<path d="M64,108 Q88,118 112,114 Q165,92 240,76 Q272,82 298,94 Q345,118 396,126 Q428,122 452,98" fill="none" stroke="#dc2626" stroke-width="3" marker-end="url(#v9cg)"/>`;
      const straits: [number, number, string][] = [
        [112, 114, quiz ? '1' : 'Panama'],
        [298, 94, quiz ? '2' : 'Suez'],
        [396, 126, quiz ? '3' : 'Malacca'],
      ];
      straits.forEach(([x, y, l]) => {
        g += `<circle cx="${x}" cy="${y}" r="5.5" fill="#d97706" stroke="#ffffff" stroke-width="1.5"/>`;
        g += `<text x="${x}" y="${y - 9}" text-anchor="middle" font-size="10" font-weight="800" fill="#92400e" font-family="${V9_FONT}">${l}</text>`;
      });
    }
    g += `<text x="280" y="226" text-anchor="middle" font-size="11.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(c['note'] || (mode === 'peuplement' ? '3 grands foyers mondiaux de peuplement' : 'Route maritime circumterrestre & détroits stratégiques'))}</text>`;
  }
  return wrapV9(w, h, g, c['cap'], 'Carte schématique géographique', prefixOf(c, idPrefix));
}

export interface CarteHistConfig {
  mode?: string;
  quiz?: boolean;
  cap?: string;
  idPrefix?: string;
}

export function CARTE_HIST(cfg: CarteHistConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const mode = String(c['mode'] || 'guerre_froide');
  const quiz = Boolean(c['quiz']);
  let w = 540,
    h = 215;
  let g = defsArrow('v9ch', '#dc2626');
  if (mode === 'europe_1945') {
    g += `<rect x="14" y="14" width="512" height="164" rx="12" fill="#e0f2fe" stroke="${V9_BDR}"/>`;
    g += `<polygon points="54,132 104,126 112,160 60,164" fill="#bfdbfe" stroke="#2563eb" stroke-width="1.6"/>`;
    g += `<polygon points="94,76 154,70 166,120 112,128 86,104" fill="#93c5fd" stroke="#2563eb" stroke-width="1.8"/>`;
    g += `<polygon points="74,40 112,38 116,66 78,68" fill="#93c5fd" stroke="#2563eb" stroke-width="1.6"/>`;
    g += `<polygon points="156,56 206,54 208,110 160,112" fill="#60a5fa" stroke="#1d4ed8" stroke-width="1.8"/>`;
    g += `<polygon points="212,54 252,54 256,110 212,110" fill="#fca5a5" stroke="#dc2626" stroke-width="1.8"/>`;
    g += `<polygon points="256,36 498,36 498,154 260,148" fill="#fecaca" stroke="#dc2626" stroke-width="1.8"/>`;
    g += `<line x1="209" y1="26" x2="209" y2="168" stroke="#0f172a" stroke-width="3.6" stroke-dasharray="6,4"/>`;
    g += `<circle cx="222" cy="74" r="5.5" fill="#eab308" stroke="#0f172a" stroke-width="1.5"/>`;
    g += `<text x="230" y="70" font-size="12" font-weight="800" fill="#0f172a" font-family="${V9_FONT}">${quiz ? 'Ville ?' : 'Berlin (divisée)'}</text>`;
    g += `<text x="128" y="102" text-anchor="middle" font-size="12" font-weight="800" fill="#1e3a8a" font-family="${V9_FONT}">${quiz ? 'Zone Ouest' : 'Alliés (Ouest)'}</text>`;
    g += `<text x="376" y="96" text-anchor="middle" font-size="12" font-weight="800" fill="#991b1b" font-family="${V9_FONT}">${quiz ? 'Zone Est' : 'URSS &amp; Bloc de l’Est'}</text>`;
    g += `<text x="270" y="198" text-anchor="middle" font-size="12" font-weight="800" fill="${V9_INK}" font-family="${V9_FONT}">${quiz ? 'Europe divisée en 1945 : quelle frontière idéologique sépare les deux zones ?' : 'Europe 1945–1949 : Libération, Allemagne divisée (RFA/RDA) et Rideau de fer'}</text>`;
  } else if (mode === 'colonial') {
    g += `<rect x="14" y="14" width="512" height="164" rx="12" fill="#e0f2fe" stroke="${V9_BDR}"/>`;
    g += `<polygon points="150,24 236,24 230,62 156,62" fill="#e2e8f0" stroke="#334155" stroke-width="1.6"/>`;
    g += `<text x="193" y="47" text-anchor="middle" font-size="12" font-weight="800" fill="#0f172a" font-family="${V9_FONT}">Métropoles (FR / UK)</text>`;
    g += `<polygon points="146,72 206,72 202,130 162,126 142,100" fill="#93c5fd" stroke="#1d4ed8" stroke-width="1.8"/>`;
    g += `<text x="174" y="102" text-anchor="middle" font-size="12" font-weight="800" fill="#1e3a8a" font-family="${V9_FONT}">AOF / Maghreb</text>`;
    g += `<polygon points="206,74 248,80 232,162 198,156 202,130" fill="#fca5a5" stroke="#dc2626" stroke-width="1.8"/>`;
    g += `<text x="224" y="122" text-anchor="middle" font-size="12" font-weight="800" fill="#991b1b" font-family="${V9_FONT}">Égypte / Cap</text>`;
    g += `<polygon points="314,68 386,72 368,134 328,124" fill="#fca5a5" stroke="#dc2626" stroke-width="1.8"/>`;
    g += `<text x="352" y="104" text-anchor="middle" font-size="12" font-weight="800" fill="#991b1b" font-family="${V9_FONT}">Indes (UK)</text>`;
    g += `<polygon points="396,86 446,92 438,142 402,136" fill="#93c5fd" stroke="#1d4ed8" stroke-width="1.8"/>`;
    g += `<text x="421" y="118" text-anchor="middle" font-size="12" font-weight="800" fill="#1e3a8a" font-family="${V9_FONT}">Indochine</text>`;
    g += `<path d="M180,58 Q232,74 268,84 Q304,96 346,112" fill="none" stroke="#d97706" stroke-width="2.4" stroke-dasharray="5,3" marker-end="url(#v9ch)"/>`;
    g += `<text x="270" y="198" text-anchor="middle" font-size="12" font-weight="800" fill="${V9_INK}" font-family="${V9_FONT}">Empires coloniaux au XIXe–XXe s. : France (bleu) &amp; Royaume-Uni (rouge)</text>`;
  } else if (mode === 'ww1') {
    w = 460;
    h = 298;
    g += `<rect x="14" y="10" width="432" height="278" rx="12" fill="${V9_SURF2}" stroke="${V9_BDR}"/>`;

    g += `<rect x="28" y="24" width="404" height="74" rx="10" fill="#dbeafe" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<text x="230" y="50" text-anchor="middle" font-size="13" font-weight="800" fill="#1e3a8a" font-family="${V9_FONT}">TRIPLE-ENTENTE</text>`;
    g += `<text x="230" y="76" text-anchor="middle" font-size="12" fill="#1e3a8a" font-family="${V9_FONT}">France • Royaume-Uni • Russie (+ États-Unis en 1917)</text>`;

    g += `<rect x="28" y="112" width="404" height="74" rx="10" fill="#fee2e2" stroke="#dc2626" stroke-width="2.2"/>`;
    g += `<text x="230" y="138" text-anchor="middle" font-size="13" font-weight="800" fill="#991b1b" font-family="${V9_FONT}">EMPIRES CENTRAUX</text>`;
    g += `<text x="230" y="164" text-anchor="middle" font-size="12" fill="#991b1b" font-family="${V9_FONT}">Allemagne • Autriche-Hongrie • Empire ottoman</text>`;

    g += `<rect x="28" y="200" width="404" height="74" rx="10" fill="#fef3c7" stroke="#d97706" stroke-width="2"/>`;
    g += `<text x="230" y="226" text-anchor="middle" font-size="13" font-weight="800" fill="#92400e" font-family="${V9_FONT}">FRONTS &amp; DATES CLÉS</text>`;
    g += `<text x="230" y="252" text-anchor="middle" font-size="12" fill="#92400e" font-family="${V9_FONT}">Verdun &amp; Somme (1916) • Armistice du 11 novembre 1918</text>`;
  } else {
    w = 460;
    h = 294;
    g += `<rect x="14" y="10" width="432" height="274" rx="12" fill="${V9_SURF2}" stroke="${V9_BDR}"/>`;

    g += `<rect x="28" y="24" width="404" height="94" rx="10" fill="#dbeafe" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<text x="230" y="52" text-anchor="middle" font-size="13" font-weight="800" fill="#1e3a8a" font-family="${V9_FONT}">BLOC DE L’OUEST (États-Unis)</text>`;
    g += `<text x="230" y="78" text-anchor="middle" font-size="12" fill="#1e3a8a" font-family="${V9_FONT}">OTAN (1949) • Plan Marshall</text>`;
    g += `<text x="230" y="100" text-anchor="middle" font-size="12" fill="#1e3a8a" font-family="${V9_FONT}">Démocraties libérales • RFA</text>`;

    g += `<line x1="28" y1="147" x2="432" y2="147" stroke="#0f172a" stroke-width="3.2" stroke-dasharray="6,4"/>`;
    g += `<rect x="74" y="133" width="312" height="26" rx="13" fill="${V9_SURF}" stroke="#dc2626" stroke-width="1.6"/>`;
    g += `<text x="230" y="150" text-anchor="middle" font-size="12" font-weight="800" fill="#dc2626" font-family="${V9_FONT}">Rideau de fer &amp; Mur de Berlin (1961–1989)</text>`;

    g += `<rect x="28" y="174" width="404" height="94" rx="10" fill="#fee2e2" stroke="#dc2626" stroke-width="2.2"/>`;
    g += `<text x="230" y="202" text-anchor="middle" font-size="13" font-weight="800" fill="#991b1b" font-family="${V9_FONT}">BLOC DE L’EST (URSS)</text>`;
    g += `<text x="230" y="228" text-anchor="middle" font-size="12" fill="#991b1b" font-family="${V9_FONT}">Pacte de Varsovie (1955)</text>`;
    g += `<text x="230" y="250" text-anchor="middle" font-size="12" fill="#991b1b" font-family="${V9_FONT}">Démocraties populaires • RDA</text>`;
  }
  return wrapV9(w, h, g, c['cap'], 'Carte historique schématique', prefixOf(c, idPrefix));
}

export interface FriseSyncPeriod {
  lbl: string;
  dates: string;
  quizDates?: string;
  col?: string;
}

export interface FriseSyncConfig {
  quiz?: boolean;
  periods?: FriseSyncPeriod[];
  events?: [string, string][];
  hideIdx?: number;
  cap?: string;
  idPrefix?: string;
}

export function FRISE_SYNC(cfg: FriseSyncConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const quiz = Boolean(c['quiz']);
  const periods = Array.isArray(c['periods'])
    ? c['periods'].map((p) => asObj(p))
    : [
        { lbl: 'Monarchie const.', dates: '1789–1792', col: '#2563eb' },
        { lbl: 'Ire République', dates: '1792–1799', col: '#dc2626' },
        { lbl: 'Consulat & Empire', dates: '1799–1815', col: '#d97706' },
      ];
  const events: [string, string][] = Array.isArray(c['events'])
    ? (c['events'] as [string, string][])
    : [
        ['1789', 'DDHC'],
        ['1792', 'Valmy'],
        ['1804', 'Code civil'],
      ];
  const hideIdx = c['hideIdx'] !== undefined ? finiteNum(c['hideIdx'], -1) : -1;
  const w = 580,
    h = 165;
  let g = '';
  const px = 24;
  const pw = 532 / Math.max(1, periods.length);
  periods.forEach((p, i) => {
    const x = px + i * pw;
    const col = safeColor(p['col'], '#2563eb');
    g += `<rect x="${x}" y="30" width="${pw - 4}" height="42" rx="8" fill="${col}" fill-opacity="0.18" stroke="${col}" stroke-width="2"/>`;
    g += `<text x="${x + pw / 2 - 2}" y="49" text-anchor="middle" font-size="11.5" font-weight="800" fill="${V9_INK}" font-family="${V9_FONT}">${esc(quiz && hideIdx === -1 ? `Période ${i + 1}` : (p['lbl'] ?? ''))}</text>`;
    g += `<text x="${x + pw / 2 - 2}" y="65" text-anchor="middle" font-size="10" font-weight="600" fill="${col}" font-family="${V9_FONT}">${esc(quiz ? (p['quizDates'] || '…') : (p['dates'] ?? ''))}</text>`;
  });
  g += `<line x1="24" y1="104" x2="556" y2="104" stroke="${V9_INK}" stroke-width="2.4"/>`;
  const step = 480 / Math.max(1, events.length - 1 || 1);
  events.forEach((ev, i) => {
    if (!Array.isArray(ev)) return;
    const [d, lbl] = ev;
    const x = events.length === 1 ? 290 : 50 + i * step;
    const maskThis = quiz && (hideIdx === -1 || hideIdx === i);
    g += `<circle cx="${x}" cy="104" r="5.5" fill="#dc2626" stroke="#ffffff" stroke-width="1.5"/>`;
    g += `<text x="${x}" y="92" text-anchor="middle" font-size="11" font-weight="800" fill="#dc2626" font-family="${V9_FONT}">${esc(maskThis ? '?' : d)}</text>`;
    g += `<text x="${x}" y="128" text-anchor="middle" font-size="10.5" font-weight="600" fill="${V9_INK}" font-family="${V9_FONT}">${esc(lbl)}</text>`;
  });
  return wrapV9(w, h, g, c['cap'], 'Frise chronologique synchronique', prefixOf(c, idPrefix));
}

/* ============================================================================
 * 6. FRANÇAIS : SYNTAX_FR, RECIT_POESIE, TEMPS_FR
 * ============================================================================ */

export interface SyntaxToken {
  w: string;
  role: string;
  col?: string;
}

export interface SyntaxFrConfig {
  quiz?: boolean;
  hideIdx?: number | number[];
  tokens?: SyntaxToken[];
  cap?: string;
  idPrefix?: string;
}

export function SYNTAX_FR(cfg: SyntaxFrConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const quiz = Boolean(c['quiz']);
  const hideSet =
    c['hideIdx'] !== undefined
      ? new Set(
          (Array.isArray(c['hideIdx']) ? c['hideIdx'] : [c['hideIdx']]).map((v) =>
            finiteNum(v, -1)
          )
        )
      : null;
  const rawTokens = Array.isArray(c['tokens'])
    ? c['tokens']
    : [
        { w: 'Les élèves', role: 'Sujet (GN)', col: '#2563eb' },
        { w: 'préparent', role: 'Verbe', col: '#dc2626' },
        { w: 'le Brevet', role: 'COD', col: '#059669' },
        { w: 'avec sérieux.', role: 'CC de manière', col: '#7c3aed' },
      ];
  const tokens = rawTokens.map((t) => {
    const o = asObj(t);
    return {
      w: String(o['w'] ?? ''),
      role: String(o['role'] ?? ''),
      col: safeColor(o['col'], '#2563eb'),
    };
  });
  const w = 580,
    h = 135;
  let g = '';
  const totalChars = Math.max(
    1,
    tokens.reduce((s, t) => s + Math.max(t.w.length, t.role.length) + 4, 0)
  );
  let x = 18;
  tokens.forEach((t, idx) => {
    const bw = Math.max(
      92,
      Math.round(((Math.max(t.w.length, t.role.length) + 4) / totalChars) * 544)
    );
    const roleTxt = quiz && (!hideSet || hideSet.has(idx)) ? '?' : t.role;
    g += `<rect x="${x}" y="22" width="${bw - 6}" height="38" rx="8" fill="${t.col}" fill-opacity="0.14" stroke="${t.col}" stroke-width="2"/>`;
    g += `<text x="${x + (bw - 6) / 2}" y="46" text-anchor="middle" font-size="12.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">${esc(t.w)}</text>`;
    g += `<line x1="${x + (bw - 6) / 2}" y1="60" x2="${x + (bw - 6) / 2}" y2="78" stroke="${t.col}" stroke-width="1.8"/>`;
    g += `<rect x="${x + 2}" y="78" width="${bw - 10}" height="28" rx="6" fill="${t.col}"/>`;
    g += `<text x="${x + (bw - 6) / 2}" y="96" text-anchor="middle" font-size="10.5" font-weight="700" fill="#ffffff" font-family="${V9_FONT}">${esc(roleTxt)}</text>`;
    x += bw;
  });
  return wrapV9(w, h, g, c['cap'], 'Analyse syntaxique visuelle', prefixOf(c, idPrefix));
}

export interface RecitPoesieConfig {
  mode?: string;
  cap?: string;
  idPrefix?: string;
}

export function RECIT_POESIE(cfg: RecitPoesieConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const mode = String(c['mode'] || 'narratif');
  const w = 560;
  const h = mode === 'actantiel' ? 210 : 185;
  let g = '';
  if (mode === 'versif') {
    g += `<rect x="20" y="24" width="520" height="58" rx="10" fill="${V9_SURF2}" stroke="#7c3aed" stroke-width="2"/>`;
    g += `<text x="280" y="50" text-anchor="middle" font-size="11.5" font-weight="700" fill="${V9_INK}" font-family="Georgia,serif">« De / main, / dès / l’au / be, à / l’heure  //  où / blan / chit / la / cam / pagne »</text>`;
    g += `<text x="155" y="72" text-anchor="middle" font-size="11" font-weight="800" fill="#2563eb" font-family="${V9_FONT}">1er hémistiche (6 syllabes)</text>`;
    g += `<text x="285" y="72" text-anchor="middle" font-size="11" font-weight="800" fill="#dc2626" font-family="${V9_FONT}">Césure //</text>`;
    g += `<text x="415" y="72" text-anchor="middle" font-size="11" font-weight="800" fill="#059669" font-family="${V9_FONT}">2e hémistiche (6 syllabes)</text>`;
    const rimes: [number, string, string, string][] = [
      [30, 'Rimes suivies', 'A A B B', '#2563eb'],
      [205, 'Rimes croisées', 'A B A B', '#059669'],
      [380, 'Rimes embrassées', 'A B B A', '#d97706'],
    ];
    rimes.forEach(([x, t, pat, col]) => {
      g += `<rect x="${x}" y="104" width="150" height="58" rx="10" fill="${col}" fill-opacity="0.12" stroke="${col}" stroke-width="1.8"/>`;
      g += `<text x="${x + 75}" y="128" text-anchor="middle" font-size="11.5" font-weight="800" fill="${col}" font-family="${V9_FONT}">${t}</text>`;
      g += `<text x="${x + 75}" y="149" text-anchor="middle" font-size="13" font-weight="800" fill="${V9_INK}" font-family="${V9_FONT}">${pat}</text>`;
    });
  } else if (mode === 'figures') {
    const cards: [number, number, string, string, string, string, string, string][] = [
      [16, 16, 'Comparaison', 'Outil (comme, tel…)', '« Fort comme un lion »', '#dbeafe', '#2563eb', '#1e3a8a'],
      [288, 16, 'Métaphore', 'Sans outil de comparaison', '« Ce guerrier est un lion »', '#dcfce7', '#059669', '#065f46'],
      [16, 100, 'Personnification', 'Traits humains à un objet', '« Le vent hurle sa colère »', '#fef3c7', '#d97706', '#92400e'],
      [288, 100, 'Hyperbole &amp; Antithèse', 'Exagération / Opposition', '« Mourir de rire » • « Clair-obscur »', '#f3e8ff', '#7c3aed', '#5b21b6'],
    ];
    cards.forEach(([x, y, title, sub, ex, bg, bd, fg]) => {
      g += `<rect x="${x}" y="${y}" width="256" height="72" rx="10" fill="${bg}" stroke="${bd}" stroke-width="2"/>`;
      g += `<text x="${x + 128}" y="${y + 22}" text-anchor="middle" font-size="12" font-weight="800" fill="${fg}" font-family="${V9_FONT}">${title}</text>`;
      g += `<text x="${x + 128}" y="${y + 41}" text-anchor="middle" font-size="10" font-weight="600" fill="#0f172a" font-family="${V9_FONT}">${sub}</text>`;
      g += `<text x="${x + 128}" y="${y + 59}" text-anchor="middle" font-size="10.5" font-style="italic" fill="${fg}" font-family="Georgia,serif">${ex}</text>`;
    });
  } else if (mode === 'actantiel') {
    g +=
      defsArrow('v9ac', '#2563eb') +
      defsArrow('v9ao', '#dc2626') +
      defsArrow('v9aa', '#059669');
    const boxes: [number, number, string, string, string, string, string][] = [
      [22, 20, 'Destinateur', 'Lance la quête', '#f3e8ff', '#7c3aed', '#5b21b6'],
      [212, 20, 'Objet (Quête)', 'But recherché', '#fef3c7', '#d97706', '#92400e'],
      [402, 20, 'Destinataire', 'Bénéficiaire', '#f3e8ff', '#7c3aed', '#5b21b6'],
      [22, 128, 'Adjuvants', 'Aident le héros', '#dcfce7', '#059669', '#065f46'],
      [212, 128, 'Sujet (Héros)', 'Accomplit l’action', '#dbeafe', '#2563eb', '#1e3a8a'],
      [402, 128, 'Opposants', 'Freinent la quête', '#fee2e2', '#dc2626', '#991b1b'],
    ];
    boxes.forEach(([x, y, t, s, bg, bd, fg]) => {
      g += `<rect x="${x}" y="${y}" width="136" height="58" rx="10" fill="${bg}" stroke="${bd}" stroke-width="2"/>`;
      g += `<text x="${x + 68}" y="${y + 24}" text-anchor="middle" font-size="11.5" font-weight="800" fill="${fg}" font-family="${V9_FONT}">${t}</text>`;
      g += `<text x="${x + 68}" y="${y + 44}" text-anchor="middle" font-size="10" fill="#0f172a" font-family="${V9_FONT}">${s}</text>`;
    });
    g += `<line x1="158" y1="49" x2="208" y2="49" stroke="#2563eb" stroke-width="2.2" marker-end="url(#v9ac)"/>`;
    g += `<line x1="348" y1="49" x2="398" y2="49" stroke="#2563eb" stroke-width="2.2" marker-end="url(#v9ac)"/>`;
    g += `<line x1="280" y1="128" x2="280" y2="82" stroke="#2563eb" stroke-width="2.4" marker-end="url(#v9ac)"/>`;
    g += `<text x="290" y="109" font-size="10" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Désir</text>`;
    g += `<line x1="158" y1="157" x2="208" y2="157" stroke="#059669" stroke-width="2.2" marker-end="url(#v9aa)"/>`;
    g += `<line x1="402" y1="157" x2="352" y2="157" stroke="#dc2626" stroke-width="2.2" marker-end="url(#v9ao)"/>`;
  } else {
    g += `<path d="M30,136 L120,136 L185,96 L320,42 L430,96 L530,126" fill="none" stroke="#2563eb" stroke-width="3.2"/>`;
    const pts: [number, number, string, string][] = [
      [75, 136, '1. Situation initiale', '#64748b'],
      [185, 96, '2. Élément perturbateur', '#d97706'],
      [320, 42, '3. Péripéties (tension)', '#dc2626'],
      [430, 96, '4. Résolution', '#059669'],
      [502, 126, '5. Situation finale', '#2563eb'],
    ];
    pts.forEach(([x, y, lbl, col]) => {
      g += `<circle cx="${x}" cy="${y}" r="6" fill="${col}" stroke="#ffffff" stroke-width="1.5"/>`;
      g += `<text x="${x}" y="${y + (y < 60 ? -14 : 22)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="${col}" font-family="${V9_FONT}">${lbl}</text>`;
    });
  }
  return wrapV9(w, h, g, c['cap'], 'Schéma littéraire / poétique', prefixOf(c, idPrefix));
}

export function TEMPS_FR(cfg: SimpleCapConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const w = 560,
    h = 165;
  let g = defsArrow('v9tf', V9_INK);
  g += `<line x1="30" y1="95" x2="530" y2="95" stroke="${V9_INK}" stroke-width="2.4" marker-end="url(#v9tf)"/>`;
  g += `<rect x="115" y="42" width="235" height="34" rx="17" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>`;
  g += `<text x="232" y="63" text-anchor="middle" font-size="11.5" font-weight="800" fill="#1e3a8a" font-family="${V9_FONT}">Imparfait : décor, habitude, durée</text>`;
  g += `<circle cx="72" cy="95" r="7" fill="#7c3aed"/>`;
  g += `<text x="72" y="124" text-anchor="middle" font-size="10.5" font-weight="700" fill="#7c3aed" font-family="${V9_FONT}">Plus-que-parfait</text>`;
  g += `<text x="72" y="139" text-anchor="middle" font-size="9.5" fill="${V9_MUTED}" font-family="${V9_FONT}">(antériorité)</text>`;
  g += `<circle cx="245" cy="95" r="8" fill="#dc2626"/>`;
  g += `<line x1="245" y1="76" x2="245" y2="95" stroke="#dc2626" stroke-width="2.4"/>`;
  g += `<text x="245" y="124" text-anchor="middle" font-size="11" font-weight="800" fill="#dc2626" font-family="${V9_FONT}">Passé simple (action brève / 1er plan)</text>`;
  g += `<circle cx="445" cy="95" r="7" fill="#059669"/>`;
  g += `<text x="445" y="124" text-anchor="middle" font-size="11" font-weight="800" fill="#059669" font-family="${V9_FONT}">Présent</text>`;
  return wrapV9(
    w,
    h,
    g,
    c['cap'] ||
      'Système des temps du récit : imparfait (arrière-plan) vs passé simple (premier plan)',
    'Axe des temps du récit',
    prefixOf(c, idPrefix)
  );
}

/* ============================================================================
 * 7 & 8. ANGLAIS & ESPAGNOL : TENSE_AXIS, SYNTAX_LANG, MAP_CULTURE
 * ============================================================================ */

export interface TenseAxisConfig {
  mode?: string;
  quiz?: boolean;
  cap?: string;
  idPrefix?: string;
}

export function TENSE_AXIS(cfg: TenseAxisConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const mode = String(c['mode'] || 'past_interrupted');
  const quiz = Boolean(c['quiz']);
  const w = 560,
    h = 175;
  const pref = prefixOf(c, idPrefix);
  let g = defsArrow('v9tx', V9_INK);

  if (mode === 'es_subjuntivo') {
    const sw = 460;
    const sh = 278;
    g += `<rect x="24" y="16" width="412" height="114" rx="12" fill="#dbeafe" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<text x="230" y="42" text-anchor="middle" font-size="13" font-weight="800" fill="#1e3a8a" font-family="${V9_FONT}">INDICATIVO (Réalité)</text>`;
    g += `<text x="230" y="68" text-anchor="middle" font-size="12" fill="#0f172a" font-family="${V9_FONT}">Fait certain, constaté</text>`;
    g += `<text x="230" y="92" text-anchor="middle" font-size="12.5" font-weight="700" fill="#1e3a8a" font-family="${V9_FONT}">Sé que hablas español.</text>`;
    g += `<text x="230" y="114" text-anchor="middle" font-size="12" fill="#334155" font-family="${V9_FONT}">-AR → -a / -as · -ER / -IR → -e / -es</text>`;

    g += `<rect x="24" y="146" width="412" height="116" rx="12" fill="#f3e8ff" stroke="#7c3aed" stroke-width="2.2"/>`;
    g += `<text x="230" y="172" text-anchor="middle" font-size="13" font-weight="800" fill="#5b21b6" font-family="${V9_FONT}">SUBJUNTIVO (Souhait / Ordre)</text>`;
    g += `<text x="230" y="198" text-anchor="middle" font-size="12" fill="#0f172a" font-family="${V9_FONT}">Désir, doute, défense (¡No…!)</text>`;
    g += `<text x="230" y="222" text-anchor="middle" font-size="12.5" font-weight="700" fill="#5b21b6" font-family="${V9_FONT}">Quiero que hables / ¡No hables!</text>`;
    g += `<text x="230" y="244" text-anchor="middle" font-size="12" fill="#334155" font-family="${V9_FONT}">Voyelle inversée : -AR → -e · -ER / -IR → -a</text>`;
    return wrapV9(
      sw,
      sh,
      g,
      c['cap'] ||
        'Opposition Indicativo (réalité) vs Subjuntivo (souhait, conseil, défense)',
      'Mode subjonctif en espagnol',
      pref
    );
  }

  const isEs = mode.startsWith('es_');
  const nowX = mode === 'es_futuro' ? 150 : 410;
  g += `<line x1="26" y1="104" x2="532" y2="104" stroke="${V9_INK}" stroke-width="2.4" marker-end="url(#v9tx)"/>`;
  g += `<line x1="${nowX}" y1="36" x2="${nowX}" y2="146" stroke="#059669" stroke-width="2" stroke-dasharray="4,3"/>`;
  g += `<text x="${nowX}" y="28" text-anchor="middle" font-size="11" font-weight="800" fill="${V9_INK}" font-family="${V9_FONT}">${isEs ? 'AHORA' : 'NOW'}</text>`;

  if (mode === 'es_futuro') {
    g += `<rect x="175" y="54" width="146" height="34" rx="17" fill="#fef3c7" stroke="#d97706" stroke-width="2"/>`;
    g += `<text x="248" y="75" text-anchor="middle" font-size="11" font-weight="800" fill="#92400e" font-family="${V9_FONT}">${quiz ? 'Futur proche (?)' : 'ir a + infinitivo'}</text>`;
    g += `<circle cx="248" cy="104" r="6" fill="#d97706"/>`;
    g += `<text x="248" y="132" text-anchor="middle" font-size="10.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Voy a estudiar (proche)</text>`;

    g += `<rect x="342" y="54" width="176" height="34" rx="17" fill="#dbeafe" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<text x="430" y="75" text-anchor="middle" font-size="11" font-weight="800" fill="#1e3a8a" font-family="${V9_FONT}">${quiz ? 'Futur simple (?)' : 'Futuro simple (-é/-ás/-á)'}</text>`;
    g += `<circle cx="430" cy="104" r="7" fill="#2563eb"/>`;
    g += `<text x="430" y="132" text-anchor="middle" font-size="10.5" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Mañana hablaré / tendré</text>`;
    g += `<text x="340" y="156" text-anchor="middle" font-size="10.5" font-weight="600" fill="${V9_MUTED}" font-family="${V9_FONT}">Infinitif complet + -é, -ás, -á, -emos, -éis, -án</text>`;
  } else if (mode === 'present_perfect') {
    g += `<rect x="115" y="54" width="295" height="38" rx="19" fill="#dcfce7" stroke="#059669" stroke-width="2.2"/>`;
    if (quiz) {
      g += `<text x="262" y="77" text-anchor="middle" font-size="11.5" font-weight="800" fill="#065f46" font-family="${V9_FONT}">Lien passé → présent (?)</text>`;
    } else {
      g += `<text x="262" y="70" text-anchor="middle" font-size="11" font-weight="800" fill="#065f46" font-family="${V9_FONT}">PRESENT PERFECT (have/has + V-en)</text>`;
      g += `<text x="262" y="85" text-anchor="middle" font-size="9.5" font-weight="700" fill="#065f46" font-family="${V9_FONT}">lien passé → présent</text>`;
    }
    g += `<circle cx="120" cy="104" r="6" fill="#2563eb"/>`;
    g += `<text x="120" y="130" text-anchor="middle" font-size="11" font-weight="700" fill="#2563eb" font-family="${V9_FONT}">${quiz ? 'Point de départ (?)' : 'SINCE + point de départ (2020)'}</text>`;
    g += `<text x="265" y="152" text-anchor="middle" font-size="11" font-weight="700" fill="#d97706" font-family="${V9_FONT}">${quiz ? '← Durée (?) →' : '← FOR + durée (for 5 years) →'}</text>`;
  } else if (mode === 'pres_simple_cont') {
    [130, 210, 290, 370, 450].forEach((x) => {
      g += `<circle cx="${x}" cy="104" r="5" fill="#2563eb"/>`;
    });
    g += `<text x="250" y="134" text-anchor="middle" font-size="11" font-weight="700" fill="#2563eb" font-family="${V9_FONT}">${quiz ? 'Action habituelle (?)' : 'Present Simple : habitudes, vérités générales (always, every day)'}</text>`;
    g += `<rect x="355" y="54" width="110" height="32" rx="16" fill="#fef3c7" stroke="#d97706" stroke-width="2.2"/>`;
    g += `<text x="410" y="74" text-anchor="middle" font-size="11" font-weight="800" fill="#92400e" font-family="${V9_FONT}">${quiz ? '?' : 'BE + V-ING'}</text>`;
    g += `<text x="410" y="154" text-anchor="middle" font-size="10.5" font-weight="700" fill="#d97706" font-family="${V9_FONT}">${quiz ? 'Action en cours (?)' : 'Action en cours (right now!)'}</text>`;
  } else if (mode === 'es_passe') {
    g += `<rect x="75" y="56" width="235" height="32" rx="16" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>`;
    g += `<text x="192" y="76" text-anchor="middle" font-size="11" font-weight="800" fill="#1e3a8a" font-family="${V9_FONT}">${quiz ? 'Décor / habitude (?)' : 'Imperfecto (décor / habitude : hablaba)'}</text>`;
    g += `<circle cx="215" cy="104" r="8" fill="#dc2626"/>`;
    g += `<text x="215" y="132" text-anchor="middle" font-size="11" font-weight="800" fill="#dc2626" font-family="${V9_FONT}">${quiz ? 'Action ponctuelle (?)' : 'Pretérito indefinido (action ponctuelle : habló)'}</text>`;
    g += `<text x="360" y="155" text-anchor="middle" font-size="10.5" font-weight="700" fill="#059669" font-family="${V9_FONT}">${quiz ? 'Lien au présent (?)' : 'Pretérito perfecto (hoy, ya : ha hablado)'}</text>`;
  } else {
    g += `<rect x="70" y="56" width="250" height="32" rx="16" fill="#dbeafe" stroke="#2563eb" stroke-width="2.2"/>`;
    g += `<text x="195" y="76" text-anchor="middle" font-size="11" font-weight="800" fill="#1e3a8a" font-family="${V9_FONT}">${quiz ? 'Action longue en cours' : 'Past Continuous (was/were + V-ing)'}</text>`;
    g += `<circle cx="220" cy="104" r="8" fill="#dc2626"/>`;
    g += `<line x1="220" y1="88" x2="220" y2="104" stroke="#dc2626" stroke-width="2.5"/>`;
    g += `<text x="220" y="134" text-anchor="middle" font-size="11.5" font-weight="800" fill="#dc2626" font-family="${V9_FONT}">${quiz ? 'Action soudaine (?)' : 'Past Simple : action soudaine qui interrompt (when...)'}</text>`;
  }
  return wrapV9(w, h, g, c['cap'], 'Axe temporel des temps en langue', pref);
}

export interface SyntaxLangConfig {
  mode?: string;
  quiz?: boolean;
  cap?: string;
  idPrefix?: string;
}

export function SYNTAX_LANG(cfg: SyntaxLangConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const mode = String(c['mode'] || 'en_wh');
  const quiz = Boolean(c['quiz']);
  let w = 560,
    h = 170;
  let g = defsArrow('v9sl', '#2563eb');
  if (mode === 'en_modals' || mode === 'en_modaux') {
    w = 460;
    h = 330;
    const modals: [string, string, string, string, string, string][] = [
      ['MUST / MUSTN’T', 'Obligation / Interdiction', 'You must listen.', '#fee2e2', '#dc2626', '#991b1b'],
      ['SHOULD / SHOULDN’T', 'Conseil (devrait)', 'You should revise.', '#fef3c7', '#d97706', '#92400e'],
      ['CAN / COULD', 'Capacité / Permission', 'She can swim.', '#dcfce7', '#059669', '#065f46'],
      ['MAY / MIGHT', 'Possibilité (peut-être)', 'It might rain.', '#dbeafe', '#2563eb', '#1e3a8a'],
    ];
    modals.forEach(([m, role, ex, bg, bd, fg], i) => {
      const y = 14 + i * 68;
      g += `<rect x="20" y="${y}" width="420" height="58" rx="10" fill="${bg}" stroke="${bd}" stroke-width="2"/>`;
      g += `<text x="36" y="${y + 24}" font-size="12.5" font-weight="800" fill="${fg}" font-family="${V9_FONT}">${m}</text>`;
      g += `<text x="36" y="${y + 44}" font-size="12" font-weight="700" fill="#0f172a" font-family="${V9_FONT}">${quiz ? '?' : role}</text>`;
      g += `<text x="424" y="${y + 34}" text-anchor="end" font-size="12" font-style="italic" font-weight="700" fill="${fg}" font-family="${V9_FONT}">${quiz ? '' : ex}</text>`;
    });
    g += `<text x="230" y="308" text-anchor="middle" font-size="12" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Règle d’or : Modal (invariable, sans -s) + Base Verbale (sans TO)</text>`;
  } else if (mode === 'es_gustar') {
    w = 460;
    h = 304;
    g += `<rect x="24" y="14" width="412" height="68" rx="10" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>`;
    g += `<text x="230" y="38" text-anchor="middle" font-size="12.5" font-weight="800" fill="#1e3a8a" font-family="${V9_FONT}">1. Pronom COI</text>`;
    g += `<text x="230" y="64" text-anchor="middle" font-size="12" fill="#0f172a" font-family="${V9_FONT}">me / te / le / nos / os / les</text>`;

    g += `<line x1="230" y1="84" x2="230" y2="104" stroke="#2563eb" stroke-width="2.2" marker-end="url(#v9sl)"/>`;

    g += `<rect x="24" y="106" width="412" height="72" rx="10" fill="#dcfce7" stroke="#059669" stroke-width="2"/>`;
    g += `<text x="230" y="130" text-anchor="middle" font-size="12.5" font-weight="800" fill="#065f46" font-family="${V9_FONT}">2. GUSTA / GUSTAN</text>`;
    g += `<text x="230" y="158" text-anchor="middle" font-size="12" font-weight="700" fill="#0f172a" font-family="${V9_FONT}">gusta + sing. ou infinitif · gustan + pluriel</text>`;

    g += `<line x1="230" y1="180" x2="230" y2="200" stroke="#2563eb" stroke-width="2.2" marker-end="url(#v9sl)"/>`;

    g += `<rect x="24" y="202" width="412" height="66" rx="10" fill="#fef3c7" stroke="#d97706" stroke-width="2"/>`;
    g += `<text x="230" y="226" text-anchor="middle" font-size="12.5" font-weight="800" fill="#92400e" font-family="${V9_FONT}">3. Sujet inversé (placé après le verbe)</text>`;
    g += `<text x="230" y="252" text-anchor="middle" font-size="12" fill="#0f172a" font-family="${V9_FONT}">el fútbol / bailar (gusta) · los deportes (gustan)</text>`;

    g += `<text x="230" y="290" text-anchor="middle" font-size="12" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Ex. : (A mí) me gusta el cine · (A ti) te gustan los libros.</text>`;
  } else if (mode === 'es_diphtongues') {
    w = 460;
    h = 292;
    const groups: [string, string, string, string, string, string][] = [
      ['E → IE', 'querer → quiero', 'pensar → pienso', '#dbeafe', '#2563eb', '#1e3a8a'],
      ['O → UE', 'poder → puedo', 'volver → vuelvo', '#dcfce7', '#059669', '#065f46'],
      ['E → I (affaib.)', 'pedir → pido', 'servir → sirvo', '#fef3c7', '#d97706', '#92400e'],
    ];
    groups.forEach(([title, ex1, ex2, bg, bd, fg], i) => {
      const y = 14 + i * 80;
      g += `<rect x="24" y="${y}" width="412" height="68" rx="10" fill="${bg}" stroke="${bd}" stroke-width="2"/>`;
      g += `<text x="42" y="${y + 40}" font-size="13" font-weight="800" fill="${fg}" font-family="${V9_FONT}">${title}</text>`;
      g += `<text x="210" y="${y + 30}" font-size="12" font-weight="700" fill="#0f172a" font-family="${V9_FONT}">${ex1}</text>`;
      g += `<text x="210" y="${y + 52}" font-size="12" fill="#0f172a" font-family="${V9_FONT}">${ex2}</text>`;
    });
    g += `<text x="230" y="274" text-anchor="middle" font-size="12" font-weight="700" fill="${V9_INK}" font-family="${V9_FONT}">Règle : PAS de diphtongue à nosotros ni vosotros !</text>`;
  } else if (mode === 'es_ser_estar') {
    w = 460;
    h = 308;
    g += `<rect x="24" y="14" width="412" height="86" rx="10" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>`;
    g += `<text x="230" y="38" text-anchor="middle" font-size="13" font-weight="800" fill="#1e3a8a" font-family="${V9_FONT}">SER</text>`;
    if (quiz) {
      g += `<text x="230" y="72" text-anchor="middle" font-size="22" font-weight="800" fill="#1e3a8a" font-family="${V9_FONT}">?</text>`;
    } else {
      g += `<text x="40" y="62" font-size="12" fill="#1e3a8a" font-family="${V9_FONT}">• Identité, origine, nationalité, métier</text>`;
      g += `<text x="40" y="84" font-size="12" fill="#1e3a8a" font-family="${V9_FONT}">• Caractère durable, heure et date</text>`;
    }

    g += `<rect x="24" y="112" width="412" height="86" rx="10" fill="#dcfce7" stroke="#059669" stroke-width="2"/>`;
    g += `<text x="230" y="136" text-anchor="middle" font-size="13" font-weight="800" fill="#065f46" font-family="${V9_FONT}">ESTAR</text>`;
    if (quiz) {
      g += `<text x="230" y="170" text-anchor="middle" font-size="22" font-weight="800" fill="#065f46" font-family="${V9_FONT}">?</text>`;
    } else {
      g += `<text x="40" y="160" font-size="12" fill="#065f46" font-family="${V9_FONT}">• Lieu / localisation (¿Dónde está?)</text>`;
      g += `<text x="40" y="182" font-size="12" fill="#065f46" font-family="${V9_FONT}">• État / humeur passager · Estar + gérondif</text>`;
    }

    g += `<rect x="24" y="210" width="412" height="84" rx="10" fill="#fef3c7" stroke="#d97706" stroke-width="2"/>`;
    g += `<text x="230" y="234" text-anchor="middle" font-size="13" font-weight="800" fill="#92400e" font-family="${V9_FONT}">HAY</text>`;
    if (quiz) {
      g += `<text x="230" y="268" text-anchor="middle" font-size="22" font-weight="800" fill="#92400e" font-family="${V9_FONT}">?</text>`;
    } else {
      g += `<text x="40" y="258" font-size="12" fill="#92400e" font-family="${V9_FONT}">• « Il y a » (invariable) + un/una/nombre</text>`;
      g += `<text x="40" y="280" font-size="12" fill="#92400e" font-family="${V9_FONT}">• Jamais devant el / la / los / las</text>`;
    }
  } else if (mode === 'es_por_para') {
    w = 460;
    h = 280;
    g += `<rect x="24" y="14" width="412" height="120" rx="10" fill="#fee2e2" stroke="#dc2626" stroke-width="2"/>`;
    g += `<text x="230" y="38" text-anchor="middle" font-size="13" font-weight="800" fill="#991b1b" font-family="${V9_FONT}">${quiz ? 'POR' : 'POR (cause, moyen, passage)'}</text>`;
    if (quiz) {
      g += `<text x="230" y="88" text-anchor="middle" font-size="22" font-weight="800" fill="#991b1b" font-family="${V9_FONT}">?</text>`;
    } else {
      g += `<text x="42" y="66" font-size="12" fill="#991b1b" font-family="${V9_FONT}">• Cause : gracias por tu ayuda</text>`;
      g += `<text x="42" y="90" font-size="12" fill="#991b1b" font-family="${V9_FONT}">• Passage : paso por el parque</text>`;
      g += `<text x="42" y="114" font-size="12" fill="#991b1b" font-family="${V9_FONT}">• Moment : por la mañana</text>`;
    }

    g += `<rect x="24" y="146" width="412" height="120" rx="10" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>`;
    g += `<text x="230" y="170" text-anchor="middle" font-size="13" font-weight="800" fill="#1e3a8a" font-family="${V9_FONT}">${quiz ? 'PARA' : 'PARA (but, destinataire, délai)'}</text>`;
    if (quiz) {
      g += `<text x="230" y="220" text-anchor="middle" font-size="22" font-weight="800" fill="#1e3a8a" font-family="${V9_FONT}">?</text>`;
    } else {
      g += `<text x="42" y="198" font-size="12" fill="#1e3a8a" font-family="${V9_FONT}">• But : estudio para aprobar</text>`;
      g += `<text x="42" y="222" font-size="12" fill="#1e3a8a" font-family="${V9_FONT}">• Destinataire : es para ti</text>`;
      g += `<text x="42" y="246" font-size="12" fill="#1e3a8a" font-family="${V9_FONT}">• Date limite : para mañana</text>`;
    }
  } else if (mode === 'en_passive') {
    g += `<rect x="30" y="22" width="140" height="36" rx="8" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/><text x="100" y="45" text-anchor="middle" font-size="12" font-weight="700" fill="#1e3a8a" font-family="${V9_FONT}">Shakespeare</text>`;
    g += `<rect x="195" y="22" width="140" height="36" rx="8" fill="#fef3c7" stroke="#d97706" stroke-width="2"/><text x="265" y="45" text-anchor="middle" font-size="12" font-weight="700" fill="#92400e" font-family="${V9_FONT}">wrote</text>`;
    g += `<rect x="360" y="22" width="170" height="36" rx="8" fill="#dcfce7" stroke="#059669" stroke-width="2"/><text x="445" y="45" text-anchor="middle" font-size="12" font-weight="700" fill="#065f46" font-family="${V9_FONT}">Romeo and Juliet.</text>`;

    g += `<line x1="420" y1="58" x2="120" y2="108" stroke="#059669" stroke-width="2.2" marker-end="url(#v9sl)"/>`;
    g += `<line x1="120" y1="58" x2="430" y2="108" stroke="#2563eb" stroke-width="2.2" marker-end="url(#v9sl)"/>`;

    g += `<rect x="30" y="112" width="165" height="36" rx="8" fill="#dcfce7" stroke="#059669" stroke-width="2"/><text x="112" y="135" text-anchor="middle" font-size="12" font-weight="700" fill="#065f46" font-family="${V9_FONT}">Romeo and Juliet</text>`;
    g += `<rect x="210" y="112" width="150" height="36" rx="8" fill="#fee2e2" stroke="#dc2626" stroke-width="2"/><text x="285" y="135" text-anchor="middle" font-size="12" font-weight="800" fill="#991b1b" font-family="${V9_FONT}">${quiz ? '___' : 'was written'}</text>`;
    g += `<rect x="375" y="112" width="155" height="36" rx="8" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/><text x="452" y="135" text-anchor="middle" font-size="12" font-weight="700" fill="#1e3a8a" font-family="${V9_FONT}">${quiz ? '___' : 'by Shakespeare.'}</text>`;
  } else {
    const parts: [string, string, string][] = [
      ['WH- word', 'Where / Why', '#7c3aed'],
      ['Auxiliaire', 'do / did / can', '#dc2626'],
      ['Sujet', 'you / she', '#2563eb'],
      ['Base verbale', 'go / live', '#059669'],
      ['Complément ?', 'yesterday ?', '#d97706'],
    ];
    parts.forEach(([t, ex, col], i) => {
      const x = 16 + i * 108;
      g += `<rect x="${x}" y="38" width="98" height="72" rx="10" fill="${col}" fill-opacity="0.14" stroke="${col}" stroke-width="2"/>`;
      g += `<text x="${x + 49}" y="66" text-anchor="middle" font-size="11.5" font-weight="800" fill="${col}" font-family="${V9_FONT}">${quiz ? `Bloc ${i + 1}` : t}</text>`;
      g += `<text x="${x + 49}" y="92" text-anchor="middle" font-size="10.5" font-weight="600" fill="${V9_INK}" font-family="${V9_FONT}">${quiz ? '?' : ex}</text>`;
    });
    if (!quiz)
      g += `<text x="280" y="142" text-anchor="middle" font-size="11.5" font-weight="700" fill="${V9_SOFT}" font-family="${V9_FONT}">Mémo : Q – A – S – I (Question word + Auxiliary + Subject + Infinitive)</text>`;
  }
  return wrapV9(w, h, g, c['cap'], 'Schéma de construction syntaxique', prefixOf(c, idPrefix));
}

export interface MapCultureConfig {
  lang?: string;
  cap?: string;
  idPrefix?: string;
}

export function MAP_CULTURE(cfg: MapCultureConfig = {}, idPrefix?: string): string {
  const c = asObj(cfg);
  const lang = String(c['lang'] || 'en');
  const w = 560,
    h = 205;
  let g = '';
  g += `<rect x="14" y="14" width="532" height="175" rx="12" fill="#e0f2fe" stroke="${V9_BDR}"/>`;
  if (lang === 'es') {
    const spots: [number, number, string, string][] = [
      [84, 52, 'México', '130 M hab.'],
      [224, 86, 'Cuba / Caribe', 'Antillas'],
      [94, 112, 'Colombia / Perú', 'Andes'],
      [142, 162, 'Argentina / Chile', 'Cono Sur'],
      [360, 52, 'España', 'Madrid • 48 M'],
    ];
    spots.forEach(([x, y, n, sub]) => {
      g += `<rect x="${x - 58}" y="${y - 19}" width="116" height="38" rx="10" fill="#fef3c7" stroke="#d97706" stroke-width="2"/>`;
      g += `<text x="${x}" y="${y - 2}" text-anchor="middle" font-size="11" font-weight="800" fill="#92400e" font-family="${V9_FONT}">${n}</text>`;
      g += `<text x="${x}" y="${y + 12}" text-anchor="middle" font-size="9.5" fill="#78350f" font-family="${V9_FONT}">${sub}</text>`;
    });
    g += `<text x="430" y="116" text-anchor="middle" font-size="12" font-weight="800" fill="#0f172a" font-family="${V9_FONT}">El mundo hispanohablante</text>`;
    g += `<text x="430" y="136" text-anchor="middle" font-size="10.5" fill="#0f172a" font-family="${V9_FONT}">21 pays • +500 M de locuteurs</text>`;
  } else {
    const spots: [number, number, string, string][] = [
      [92, 54, 'USA &amp; Canada', 'Washington • Ottawa'],
      [278, 54, 'UK &amp; Ireland', 'London • Dublin'],
      [298, 154, 'South Africa', 'Cape Town'],
      [462, 154, 'Australia &amp; NZ', 'Canberra • Wellington'],
    ];
    spots.forEach(([x, y, n, sub]) => {
      g += `<rect x="${x - 66}" y="${y - 20}" width="132" height="40" rx="10" fill="#dbeafe" stroke="#2563eb" stroke-width="2"/>`;
      g += `<text x="${x}" y="${y - 2}" text-anchor="middle" font-size="11" font-weight="800" fill="#1e3a8a" font-family="${V9_FONT}">${n}</text>`;
      g += `<text x="${x}" y="${y + 13}" text-anchor="middle" font-size="9.5" fill="#1e40af" font-family="${V9_FONT}">${sub}</text>`;
    });
    g += `<text x="280" y="112" text-anchor="middle" font-size="12" font-weight="800" fill="#0f172a" font-family="${V9_FONT}">The English-Speaking World &amp; Commonwealth</text>`;
  }
  return wrapV9(w, h, g, c['cap'], 'Carte culturelle', prefixOf(c, idPrefix));
}

/* ================= 3 PURE BILAN & PROGRESS SVG CHARTS ================= */

export interface LineChartPoint {
  label?: string;
  score?: number;
  v?: number;
  date?: string;
  tier?: number;
  color?: string;
  title?: string;
}

export interface LineChartOptions {
  width?: number;
  height?: number;
  maxY?: number;
  showRollingAvg?: boolean;
  target?: number;
  emptyText?: string;
  idPrefix?: string;
}

export function svgLineChart(
  points: readonly LineChartPoint[],
  opts: LineChartOptions = {}
): string {
  const o = asObj(opts);
  const W = clampPos(o['width'], 760, 160, 1e4);
  const H = clampPos(o['height'], 300, 120, 1e4);
  const maxY = finitePos(o['maxY'], 20);
  const showRollingAvg = o['showRollingAvg'] !== false;
  const rawTarget = finiteNum(o['target'], NaN);
  const target = Number.isFinite(rawTarget) ? Math.max(0, Math.min(maxY, rawTarget)) : null;
  const emptyText =
    typeof o['emptyText'] === 'string' && o['emptyText']
      ? o['emptyText']
      : 'Aucun DST enregistré pour le moment.';
  const idPrefix = typeof o['idPrefix'] === 'string' ? o['idPrefix'] : undefined;

  const list = Array.isArray(points)
    ? points.filter((pt): pt is LineChartPoint => Boolean(pt && typeof pt === 'object'))
    : [];
  if (list.length === 0) {
    const emptyH = Math.max(120, Math.min(H, 180));
    const inner =
      `<rect x="24" y="20" width="${W - 48}" height="${emptyH - 40}" rx="12" fill="${SURFACE}" stroke="${GRID}" stroke-dasharray="6 4" stroke-width="1.5"/>` +
      TX(W / 2, emptyH / 2, emptyText, { fs: 14, w: 500, c: MUTED, n: 60 });
    return svgw(W, emptyH, inner, idPrefix);
  }

  const padL = 44;
  const padR = 26;
  const padT = 20;
  const padB = 46;
  const plotW = Math.max(40, W - padL - padR);
  const plotH = Math.max(40, H - padT - padB);

  const clampScore = (val: unknown): number => Math.max(0, Math.min(maxY, finiteNum(val, 0)));
  const yOf = (val: number): number => {
    const clamped = clampScore(val);
    return padT + plotH - (clamped / maxY) * plotH;
  };
  const xOf = (idx: number): number => {
    if (list.length === 1) return padL + plotW / 2;
    return padL + (idx / (list.length - 1)) * plotW;
  };

  let s = '';

  if (maxY === 20) {
    s += `<rect x="${padL}" y="${yOf(20)}" width="${plotW}" height="${yOf(16) - yOf(20)}" fill="${ZONE_GOOD}" opacity="var(--svg-zone-opacity, .55)"/>`;
    s += `<rect x="${padL}" y="${yOf(10)}" width="${plotW}" height="${yOf(0) - yOf(10)}" fill="${ZONE_BAD}" opacity="var(--svg-zone-opacity, .45)"/>`;
  }

  const ticks =
    maxY === 20 ? [0, 5, 10, 15, 20] : [0, maxY * 0.25, maxY * 0.5, maxY * 0.75, maxY];
  ticks.forEach((tv) => {
    const yy = yOf(tv);
    s += `<line x1="${padL}" y1="${yy}" x2="${W - padR}" y2="${yy}" stroke="${GRID}" stroke-width="1"/>`;
    s += `<text x="${padL - 8}" y="${yy + 4}" font-size="11" text-anchor="end" fill="${MUTED}" font-family="Segoe UI,Arial,sans-serif">${esc(fmtNum(tv, Number.isInteger(tv) ? 0 : 1))}</text>`;
  });

  if (target !== null) {
    const ty = yOf(target);
    s += `<line x1="${padL}" y1="${ty}" x2="${W - padR}" y2="${ty}" stroke="${TARGET}" stroke-width="2" stroke-dasharray="7 5"/>`;
    s += `<text x="${W - padR - 4}" y="${ty - 6}" font-size="11" text-anchor="end" font-weight="700" fill="${TARGET}" font-family="Segoe UI,Arial,sans-serif">Objectif ${esc(fmtNum(target, 1))}/${esc(fmtNum(maxY, 0))}</text>`;
  }

  const coords = list.map((pt, i) => {
    const rawCandidate = finiteNum(pt.score, finiteNum(pt.v, 0));
    const score = clampScore(rawCandidate);
    return {
      x: xOf(i),
      y: yOf(score),
      score,
      label: pt.label || pt.date || pt.title || `#${i + 1}`,
      date: pt.date || '',
      tier: pt.tier,
      color: safeColor(pt.color, palAt(0)),
      title: pt.title || pt.label || '',
    };
  });

  if (coords.length > 1) {
    const polyPts = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
    s += `<polyline points="${polyPts}" fill="none" stroke="${palAt(0)}" stroke-width="2" stroke-linejoin="round" opacity="${showRollingAvg ? '0.45' : '0.9'}"/>`;
  }

  if (showRollingAvg && coords.length > 1) {
    const avgPts = coords.map((c, i) => {
      const start = Math.max(0, i - 4);
      const slice = coords.slice(start, i + 1);
      const mean = slice.reduce((acc, item) => acc + item.score / slice.length, 0);
      return `${c.x.toFixed(1)},${yOf(mean).toFixed(1)}`;
    });
    s += `<polyline points="${avgPts.join(' ')}" fill="none" stroke="${ACCENT}" stroke-width="3" stroke-linejoin="round"/>`;
  }

  const maxLabels = Math.min(coords.length, 8);
  const labelStep = Math.max(1, Math.ceil(coords.length / maxLabels));
  coords.forEach((c, i) => {
    const tipParts = [c.title || c.label, `${fmtNum(c.score, 1)}/${fmtNum(maxY, 0)}`];
    if (c.date && c.date !== c.title) tipParts.push(c.date);
    if (c.tier !== undefined && c.tier !== null) tipParts.push(`Palier ${c.tier}`);
    s += `<circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="5.5" fill="${c.color}" stroke="${BG}" stroke-width="1.5"><title>${esc(tipParts.join(' · '))}</title></circle>`;
    if (i % labelStep === 0 || i === coords.length - 1) {
      s += `<text x="${c.x.toFixed(1)}" y="${H - 14}" font-size="11" text-anchor="middle" fill="${MUTED}" font-family="Segoe UI,Arial,sans-serif">${esc(c.label)}</text>`;
    }
  });

  return svgw(W, H, s, idPrefix);
}

export const renderDstLineChart = svgLineChart;

export interface BarChartSegment {
  value: number;
  color?: string;
  label?: string;
}

export interface BarChartItem {
  label?: string;
  sublabel?: string;
  value?: number;
  color?: string;
  max?: number;
  segments?: readonly BarChartSegment[];
  prog?: number;
  dst?: number;
  lesson?: number;
}

export interface BarChartOptions {
  width?: number;
  height?: number;
  barWidth?: number;
  gap?: number;
  emptyText?: string;
  title?: string;
  max?: number;
  unit?: string;
  idPrefix?: string;
}

export function svgBarChart(
  bars: readonly BarChartItem[],
  opts: BarChartOptions = {}
): string {
  const o = asObj(opts);
  const H = clampPos(o['height'], 230, 120, 1e4);
  const barW = clampPos(o['barWidth'], 54, 12, 1e3);
  const gap = clampPos(o['gap'], 24, 4, 1e3);
  const emptyText =
    typeof o['emptyText'] === 'string' && o['emptyText']
      ? o['emptyText']
      : 'Aucune donnée à afficher.';
  const idPrefix = typeof o['idPrefix'] === 'string' ? o['idPrefix'] : undefined;
  const list = Array.isArray(bars)
    ? bars.filter((item): item is BarChartItem => Boolean(item && typeof item === 'object'))
    : [];

  if (list.length === 0) {
    const emptyW = clampPos(o['width'], 560, 160, 1e4);
    const emptyH = 160;
    const inner =
      `<rect x="20" y="18" width="${emptyW - 40}" height="${emptyH - 36}" rx="12" fill="${SURFACE}" stroke="${GRID}" stroke-dasharray="6 4" stroke-width="1.5"/>` +
      TX(emptyW / 2, emptyH / 2, emptyText, { fs: 13.5, w: 500, c: MUTED, n: 50 });
    return svgw(emptyW, emptyH, inner, idPrefix);
  }

  const normalized = list.map((item, i) => {
    const itemMax = finitePos(item.max, 0);
    if (Array.isArray(item.segments)) {
      const segs = item.segments
        .filter((sg): sg is BarChartSegment => Boolean(sg && typeof sg === 'object'))
        .map((sg, k) => ({
          value: finitePos(sg.value, 0),
          color: safeColor(sg.color, palAt(k)),
          label: sg.label || '',
        }));
      const total = segs.reduce((acc, sg) => acc + sg.value, 0);
      return {
        label: item.label || `#${i + 1}`,
        sublabel: item.sublabel || '',
        segments: segs,
        total,
        max: itemMax,
      };
    }
    if ('prog' in item || 'dst' in item || 'lesson' in item) {
      const segs = [
        { value: finitePos(item.prog, 0), color: ACT_PROG, label: 'Programme' },
        { value: finitePos(item.dst, 0), color: ACT_DST, label: 'DST' },
        { value: finitePos(item.lesson, 0), color: ACT_LESSON, label: 'Leçons' },
      ];
      const total = segs.reduce((acc, sg) => acc + sg.value, 0);
      return {
        label: item.label || `#${i + 1}`,
        sublabel: item.sublabel || '',
        segments: segs,
        total,
        max: itemMax,
      };
    }
    const val = finitePos(item.value, 0);
    return {
      label: item.label || `#${i + 1}`,
      sublabel: item.sublabel || '',
      segments: [{ value: val, color: safeColor(item.color, palAt(i)), label: item.label || '' }],
      total: val,
      max: itemMax,
    };
  });

  const padL = 44;
  const padR = 24;
  const padT = o['title'] ? 34 : 24;
  const padB = normalized.some((b) => b.sublabel) ? 54 : 38;
  const defaultW = Math.min(1e4, Math.max(360, padL + padR + normalized.length * (barW + gap)));
  const W = clampPos(o['width'], defaultW, 160, 1e4);
  const y0 = H - padB;
  const plotH = Math.max(40, y0 - padT);
  const explicitMax = finitePos(o['max'], 0);
  const hasTotalOverflow = normalized.some((b) => !Number.isFinite(b.total));
  let maxSingle = 1;
  if (hasTotalOverflow) {
    for (const b of normalized) {
      if (b.max > maxSingle) maxSingle = b.max;
      for (const sg of b.segments) {
        if (sg.value > maxSingle) maxSingle = sg.value;
      }
    }
    if (explicitMax > maxSingle) maxSingle = explicitMax;
  }
  const scaledMax = hasTotalOverflow
    ? Math.max(
        explicitMax / maxSingle,
        ...normalized.map((b) => {
          const st = b.segments.reduce((acc, sg) => acc + sg.value / maxSingle, 0);
          return b.max > 0 ? Math.max(b.max / maxSingle, st) : st;
        })
      ) || 1
    : 1;
  const itemMax = Math.max(
    0,
    ...normalized.map((b) => (b.max > 0 ? Math.max(b.max, b.total) : b.total))
  );
  const maxVal = explicitMax || itemMax || 1;
  const unit = typeof o['unit'] === 'string' && o['unit'] ? ` ${o['unit']}` : '';

  let s = `<line x1="${padL}" y1="${y0}" x2="${W - padR}" y2="${y0}" stroke="${AXIS}" stroke-width="1.5"/>`;
  s += `<line x1="${padL}" y1="${y0}" x2="${padL}" y2="${padT}" stroke="${AXIS}" stroke-width="1.5"/>`;

  if (o['title']) {
    s += TX(W / 2, 14, o['title'], { fs: 13.5, w: 700, c: ACCENT, n: 60 });
  }

  const innerW = Math.max(40, W - padL - padR);
  const slotW = innerW / normalized.length;
  const actualBarW = Math.min(
    barW,
    slotW > 28 ? Math.max(18, slotW - 10) : Math.max(4, slotW * 0.75)
  );

  normalized.forEach((bar, i) => {
    const cx = padL + slotW * (i + 0.5);
    const x = cx - actualBarW / 2;
    let curY = y0;

    bar.segments.forEach((seg) => {
      if (seg.value <= 0) return;
      const segRatio = hasTotalOverflow
        ? seg.value / maxSingle / scaledMax
        : seg.value / maxVal;
      const segH = Number.isFinite(segRatio)
        ? Math.max(0, Math.min(curY - padT, segRatio * plotH))
        : 0;
      curY -= segH;
      const tip = seg.label
        ? `${seg.label} : ${fmtNum(seg.value, 1)}${unit}`
        : `${fmtNum(seg.value, 1)}${unit}`;
      s += `<rect x="${x.toFixed(1)}" y="${curY.toFixed(1)}" width="${actualBarW.toFixed(1)}" height="${segH.toFixed(1)}" rx="3" fill="${seg.color}" opacity=".88"><title>${esc(tip)}</title></rect>`;
    });

    const totalText = Number.isFinite(bar.total)
      ? fmtNum(bar.total, 1) + unit
      : `>${fmtNum(maxSingle, 1)}${unit}`;
    s += `<text x="${cx.toFixed(1)}" y="${(curY - 6).toFixed(1)}" font-size="11.5" font-weight="700" text-anchor="middle" fill="${C}" font-family="Segoe UI,Arial,sans-serif">${esc(totalText)}</text>`;
    s += `<text x="${cx.toFixed(1)}" y="${y0 + 18}" font-size="11.5" font-weight="600" text-anchor="middle" fill="${MUTED}" font-family="Segoe UI,Arial,sans-serif">${esc(bar.label)}</text>`;
    if (bar.sublabel) {
      s += `<text x="${cx.toFixed(1)}" y="${y0 + 34}" font-size="10.5" text-anchor="middle" fill="${MUTED}" font-family="Segoe UI,Arial,sans-serif">${esc(bar.sublabel)}</text>`;
    }
  });

  return svgw(W, H, s, idPrefix);
}

export const renderWeeklyActivityChart = svgBarChart;

export interface MasteryRingOptions {
  size?: number;
  strokeWidth?: number;
  color?: string;
  label?: string;
  sublabel?: string;
}

export function svgMasteryRing(percent: number, opts: MasteryRingOptions = {}): string {
  const o = asObj(opts);
  const numPct = finiteNum(percent, 0);
  const clamped = Math.max(0, Math.min(100, numPct));
  const size = Math.min(2048, Math.max(24, finitePos(o['size'], 84)));
  const strokeWidth = Math.min(size / 2, Math.max(1, finitePos(o['strokeWidth'], 8)));
  const r = Math.max(4, (size - strokeWidth) / 2);
  const cx = size / 2;
  const cy = size / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - clamped / 100);

  const defaultRingColor =
    clamped >= 75
      ? 'var(--score-good, #15803d)'
      : clamped >= 50
        ? 'var(--score-warn, #c2410c)'
        : 'var(--score-bad, #b91c1c)';
  const ringColor = safeColor(o['color'], defaultRingColor);

  const centerLabel =
    o['label'] !== undefined && o['label'] !== '' ? String(o['label']) : `${Math.round(clamped)}%`;
  const sublabel = o['sublabel'] ? String(o['sublabel']) : '';
  const ariaLabel = sublabel ? `${centerLabel} — ${sublabel}` : `Maîtrise ${Math.round(clamped)}%`;
  const mainFs = Math.max(11, Math.round(size * 0.22));
  const subFs = Math.max(9, Math.round(size * 0.12));
  const arcOpacity = clamped > 0 ? '' : ' stroke-opacity="0"';

  return (
    `<svg class="mastery-ring" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="${esc(ariaLabel)}" xmlns="http://www.w3.org/2000/svg">` +
    `<circle cx="${cx}" cy="${cy}" r="${r.toFixed(2)}" fill="none" stroke="${RING_TRACK}" stroke-width="${strokeWidth}"/>` +
    `<circle cx="${cx}" cy="${cy}" r="${r.toFixed(2)}" fill="none" stroke="${ringColor}" stroke-width="${strokeWidth}"${arcOpacity} stroke-dasharray="${circ.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}" stroke-linecap="round" transform="rotate(-90 ${cx} ${cy})"/>` +
    `<text x="${cx}" y="${sublabel ? cy - 2 : cy + 1}" text-anchor="middle" dominant-baseline="middle" font-size="${mainFs}" font-weight="700" fill="${C}" font-family="Segoe UI,Arial,sans-serif">${esc(centerLabel)}</text>` +
    (sublabel
      ? `<text x="${cx}" y="${cy + mainFs * 0.72}" text-anchor="middle" dominant-baseline="middle" font-size="${subFs}" font-weight="500" fill="${MUTED}" font-family="Segoe UI,Arial,sans-serif">${esc(sublabel)}</text>`
      : '') +
    `</svg>`
  );
}

/* ================= REGISTRY & ZERO-EVAL AST RENDERER ================= */

export type SvgBuilderName =
  | 'S'
  | 'P'
  | 'SYM'
  | 'MM'
  | 'figs'
  | 'TL'
  | 'FLOW'
  | 'CHAIN'
  | 'CYC'
  | 'TRI'
  | 'BARS'
  | 'RINGS'
  | 'NL'
  | 'GEOM_PLANE'
  | 'THALES'
  | 'TRANSFO'
  | 'GRAPH'
  | 'SOLIDE'
  | 'SCRATCH'
  | 'ALGO_SYN'
  | 'CHAINE_IE'
  | 'FUNC_SYSML'
  | 'RESEAU'
  | 'MOL'
  | 'REACTION'
  | 'ATOME'
  | 'PH_SCALE'
  | 'VERRERIE'
  | 'FORCES_DOI'
  | 'CHRONO'
  | 'OPTIQUE'
  | 'ONDE'
  | 'CELLULE'
  | 'GENETIQUE'
  | 'CLADO'
  | 'PHYSIO'
  | 'GEOLOGIE'
  | 'PHOTOSYNTH'
  | 'CARTE_GEO'
  | 'CARTE_HIST'
  | 'FRISE_SYNC'
  | 'SYNTAX_FR'
  | 'RECIT_POESIE'
  | 'TEMPS_FR'
  | 'TENSE_AXIS'
  | 'SYNTAX_LANG'
  | 'MAP_CULTURE';

export type SvgBuilderInvoker = (args: readonly unknown[], idPrefix: string) => string;

export const SVG_BUILDERS: Readonly<Record<SvgBuilderName, SvgBuilderInvoker>> = Object.freeze({
  S: (args) => S(asObj(args[0]) as SeriesCircuitOptions),
  P: (args) => P(asObj(args[0]) as ParallelCircuitOptions),
  SYM: (args) => SYM(String(args[0] ?? '')),
  MM: (args) =>
    MM(
      String(args[0] ?? ''),
      String(args[1] ?? ''),
      String(args[2] ?? ''),
      Boolean(args[3])
    ),
  figs: (args, idPrefix) => renderFigsFromAstArgs(args[0], idPrefix, 1, DEFAULT_MAX_DEPTH),
  TL: (args, idPrefix) =>
    TL(
      Array.isArray(args[0]) ? (args[0] as [string, string][]) : [],
      { ...(asObj(args[1]) as TimelineOptions), idPrefix }
    ),
  FLOW: (args, idPrefix) =>
    FLOW(
      finitePos(args[0], 440),
      finitePos(args[1], 220),
      Array.isArray(args[2]) ? (args[2] as [string, number, number, string, string?][]) : [],
      Array.isArray(args[3]) ? (args[3] as [string, string, string?][]) : [],
      { ...(asObj(args[4]) as FlowOptions), idPrefix }
    ),
  CHAIN: (args, idPrefix) =>
    CHAIN(
      Array.isArray(args[0]) ? (args[0] as string[]) : [],
      { ...(asObj(args[1]) as ChainOptions), idPrefix }
    ),
  CYC: (args, idPrefix) =>
    CYC(
      Array.isArray(args[0]) ? (args[0] as string[]) : [],
      { ...(asObj(args[1]) as CycleOptions), idPrefix }
    ),
  TRI: (args, idPrefix) => TRI({ ...(asObj(args[0]) as TriOptions), idPrefix }),
  BARS: (args, idPrefix) =>
    BARS(
      Array.isArray(args[0]) ? (args[0] as [string, number][]) : [],
      { ...(asObj(args[1]) as BarsOptions), idPrefix }
    ),
  RINGS: (args, idPrefix) =>
    RINGS(
      Array.isArray(args[0]) ? (args[0] as [string, string][]) : [],
      { ...(asObj(args[1]) as RingsOptions), idPrefix }
    ),
  NL: (args, idPrefix) =>
    NL(
      finiteNum(args[0], 0),
      finiteNum(args[1], 10),
      Array.isArray(args[2]) ? (args[2] as [number, string][]) : [],
      { idPrefix }
    ),
  GEOM_PLANE: (args, idPrefix) => GEOM_PLANE(asObj(args[0]) as GeomPlaneConfig, idPrefix),
  THALES: (args, idPrefix) => THALES(asObj(args[0]) as ThalesConfig, idPrefix),
  TRANSFO: (args, idPrefix) => TRANSFO(asObj(args[0]) as TransfoConfig, idPrefix),
  GRAPH: (args, idPrefix) => GRAPH(asObj(args[0]) as GraphConfig, idPrefix),
  SOLIDE: (args, idPrefix) => SOLIDE(asObj(args[0]) as SolideConfig, idPrefix),
  SCRATCH: (args, idPrefix) =>
    SCRATCH(
      (Array.isArray(args[0]) ? args[0] : asObj(args[0])) as
        | ScratchBlockSpec[]
        | { blocks?: ScratchBlockSpec[]; cap?: string },
      typeof args[1] === 'string' ? args[1] : '',
      idPrefix
    ),
  ALGO_SYN: (args, idPrefix) => ALGO_SYN(asObj(args[0]) as AlgoSynConfig, idPrefix),
  CHAINE_IE: (args, idPrefix) => CHAINE_IE(asObj(args[0]) as ChaineIeConfig, idPrefix),
  FUNC_SYSML: (args, idPrefix) => FUNC_SYSML(asObj(args[0]) as FuncSysmlConfig, idPrefix),
  RESEAU: (args, idPrefix) => RESEAU(asObj(args[0]) as SimpleCapConfig, idPrefix),
  MOL: (args, idPrefix) =>
    MOL(
      (Array.isArray(args[0]) ? args[0] : asObj(args[0])) as string[] | MolConfig,
      typeof args[1] === 'string' ? args[1] : '',
      asObj(args[2]) as MolOptions,
      idPrefix
    ),
  REACTION: (args, idPrefix) => REACTION(asObj(args[0]) as ReactionConfig, idPrefix),
  ATOME: (args, idPrefix) => ATOME(asObj(args[0]) as AtomeConfig, idPrefix),
  PH_SCALE: (args, idPrefix) => PH_SCALE(asObj(args[0]) as PhScaleConfig, idPrefix),
  VERRERIE: (args, idPrefix) => VERRERIE(asObj(args[0]) as VerrerieConfig, idPrefix),
  FORCES_DOI: (args, idPrefix) => FORCES_DOI(asObj(args[0]) as ForcesDoiConfig, idPrefix),
  CHRONO: (args, idPrefix) => CHRONO(asObj(args[0]) as SimpleCapConfig, idPrefix),
  OPTIQUE: (args, idPrefix) => OPTIQUE(asObj(args[0]) as SimpleCapConfig, idPrefix),
  ONDE: (args, idPrefix) => ONDE(asObj(args[0]) as SimpleCapConfig, idPrefix),
  CELLULE: (args, idPrefix) => CELLULE(asObj(args[0]) as CelluleConfig, idPrefix),
  GENETIQUE: (args, idPrefix) => GENETIQUE(asObj(args[0]) as GenetiqueConfig, idPrefix),
  CLADO: (args, idPrefix) => CLADO(asObj(args[0]) as CladoConfig, idPrefix),
  PHYSIO: (args, idPrefix) => PHYSIO(asObj(args[0]) as PhysioConfig, idPrefix),
  GEOLOGIE: (args, idPrefix) => GEOLOGIE(asObj(args[0]) as GeologieConfig, idPrefix),
  PHOTOSYNTH: (args, idPrefix) => PHOTOSYNTH(asObj(args[0]) as SimpleCapConfig, idPrefix),
  CARTE_GEO: (args, idPrefix) => CARTE_GEO(asObj(args[0]) as CarteGeoConfig, idPrefix),
  CARTE_HIST: (args, idPrefix) => CARTE_HIST(asObj(args[0]) as CarteHistConfig, idPrefix),
  FRISE_SYNC: (args, idPrefix) => FRISE_SYNC(asObj(args[0]) as FriseSyncConfig, idPrefix),
  SYNTAX_FR: (args, idPrefix) => SYNTAX_FR(asObj(args[0]) as SyntaxFrConfig, idPrefix),
  RECIT_POESIE: (args, idPrefix) => RECIT_POESIE(asObj(args[0]) as RecitPoesieConfig, idPrefix),
  TEMPS_FR: (args, idPrefix) => TEMPS_FR(asObj(args[0]) as SimpleCapConfig, idPrefix),
  TENSE_AXIS: (args, idPrefix) => TENSE_AXIS(asObj(args[0]) as TenseAxisConfig, idPrefix),
  SYNTAX_LANG: (args, idPrefix) => SYNTAX_LANG(asObj(args[0]) as SyntaxLangConfig, idPrefix),
  MAP_CULTURE: (args, idPrefix) => MAP_CULTURE(asObj(args[0]) as MapCultureConfig, idPrefix),
});

export const SVG_BUILDER_NAMES: readonly SvgBuilderName[] = Object.freeze(
  Object.keys(SVG_BUILDERS) as SvgBuilderName[]
);

const DEFAULT_MAX_DEPTH = 8;

export interface RenderSvgOptions {
  idPrefix?: string;
  maxDepth?: number;
}

/**
 * Type guard validating an SvgAstNode shape (`{ $fig: string, args: unknown[] }`).
 */
export function isSvgAstNode(v: unknown): v is SvgAstNode {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const obj = v as Record<string, unknown>;
  return typeof obj['$fig'] === 'string' && Array.isArray(obj['args']);
}

function renderFigsFromAstArgs(
  rawList: unknown,
  parentPrefix: string,
  depth: number,
  maxDepth: number
): string {
  if (!Array.isArray(rawList) || depth > maxDepth) return '';
  const items: string[] = [];
  rawList.forEach((entry, idx) => {
    if (!Array.isArray(entry)) return;
    const childAst = entry[0];
    // STRICT SECURITY: inside AST `figs`, ONLY render nested SvgAstNodes — never raw strings!
    if (!isSvgAstNode(childAst)) return;
    const childPrefix = `${parentPrefix}-f${idx}`;
    const rendered = renderAstInternal(childAst, childPrefix, depth, maxDepth);
    if (!rendered) return;
    const caption = entry[1] !== undefined && entry[1] !== null ? String(entry[1]) : '';
    items.push(`<figure>${rendered}<figcaption>${esc(caption)}</figcaption></figure>`);
  });
  return items.length > 0 ? `<div class="figs">${items.join('')}</div>` : '';
}

function renderAstInternal(
  ast: SvgAstNode,
  prefix: string,
  depth: number,
  maxDepth: number
): string {
  if (depth > maxDepth) return '';
  const name = ast.$fig;
  if (!Object.hasOwn(SVG_BUILDERS, name)) {
    return '';
  }
  if (name === 'figs') {
    return renderFigsFromAstArgs(ast.args[0], prefix, depth + 1, maxDepth);
  }
  const builder = SVG_BUILDERS[name as SvgBuilderName];
  return builder(ast.args, prefix);
}

/**
 * Ensure every `<text>` / `<tspan>` inside rendered SVGs stays readable on full-width
 * and mobile viewports by lifting micro font sizes (< 12) up to a 12px floor.
 */
function enforceSvgReadabilityFloor(markup: string): string {
  if (!markup) return '';
  return markup.replace(
    /font-size=(["'])(\d+(?:\.\d+)?)\1/g,
    (match, quote: string, rawSize: string) => {
      const size = Number(rawSize);
      if (!Number.isFinite(size) || size >= 12) return match;
      return `font-size=${quote}12${quote}`;
    },
  );
}

/**
 * Render a pre-compiled zero-eval `SvgAstNode` into deterministic, ID-scoped SVG HTML.
 * Safely returns '' for null/undefined, unknown `$fig` names, prototype keys, or excess depth.
 */
export function renderSvgAst(
  ast: SvgAstNode | null | undefined,
  options: RenderSvgOptions = {}
): string {
  if (!isSvgAstNode(ast)) return '';
  const prefix = normalizeIdPrefix(options.idPrefix);
  const maxDepth =
    typeof options.maxDepth === 'number' && Number.isFinite(options.maxDepth)
      ? Math.max(1, Math.min(16, Math.trunc(options.maxDepth)))
      : DEFAULT_MAX_DEPTH;
  return enforceSvgReadabilityFloor(renderAstInternal(ast, prefix, 0, maxDepth));
}
