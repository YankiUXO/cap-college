import type { SvgAstNode } from './types';
import { renderSvgAst, safeColor } from '../engines/svg-builders';

/**
 * Pure, deterministic, zero-DOM HTML + static SVG allowlist sanitizer and rich-text utilities.
 *
 * Guarantees:
 * - Pure string tokenizer and balanced tag stack (no browser DOM dependency or dynamic code execution)
 * - Math inequalities (`<`, `>`, `<=`, `>=`, `->`, `e>ie`) preserved cleanly without corruption
 * - Strict HTML & SVG namespace isolation (`inSvgDepth`) with exact SVG camelCase preservation
 * - Strict CSS property allowlist (supporting 4e stacked fractions, overlines, table widths)
 * - Prototype-safe `[[FIG:<id>]]` expansion via `Object.hasOwn`
 */

const ESC_MAP: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/**
 * Escape all 5 HTML special characters (`&`, `<`, `>`, `"`, `'`). Safe on null/undefined.
 */
export function escapeHtml(str: unknown): string {
  return String(str ?? '').replace(/[&<>"']/g, (ch) => ESC_MAP[ch] ?? ch);
}

export const esc = escapeHtml;

const ENTITY_DECODE_MAP: Readonly<Record<string, string>> = {
  '&nbsp;': ' ',
  '&lt;': '<',
  '&gt;': '>',
  '&amp;': '&',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&rsquo;': '’',
  '&lsquo;': '‘',
  '&ndash;': '–',
  '&mdash;': '—',
  '&hellip;': '…',
  '&times;': '×',
  '&divide;': '÷',
  '&minus;': '−',
  '&ge;': '≥',
  '&le;': '≤',
  '&laquo;': '«',
  '&raquo;': '»',
  '&deg;': '°',
  '&plusmn;': '±',
  '&sup2;': '²',
  '&sup3;': '³',
  '&micro;': 'µ',
  '&rarr;': '→',
  '&larr;': '←',
};

const SAFE_NAMED_ENTITIES = new Set([
  'lt',
  'gt',
  'amp',
  'nbsp',
  'quot',
  'apos',
  'ge',
  'le',
  'times',
  'divide',
  'minus',
  'rsquo',
  'lsquo',
  'ndash',
  'mdash',
  'hellip',
  'laquo',
  'raquo',
  'deg',
  'plusmn',
  'sup2',
  'sup3',
  'micro',
  'omega',
  'Omega',
  'pi',
  'rarr',
  'larr',
]);

const ORDINAL_SUP_MAP: Readonly<Record<string, string>> = {
  e: 'ᵉ',
  es: 'ᵉˢ',
  er: 'ᵉʳ',
  ers: 'ᵉʳˢ',
  re: 'ʳᵉ',
  res: 'ʳᵉˢ',
  'ère': 'ᵉʳᵉ',
  'ères': 'ᵉʳᵉˢ',
  'ème': 'ᵉᵐᵉ',
  'èmes': 'ᵉᵐᵉˢ',
  nd: 'ⁿᵈ',
  nde: 'ⁿᵈᵉ',
  '2': '²',
  '3': '³',
};

const HTML_ALLOWLIST = new Set([
  'p',
  'br',
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'sup',
  'sub',
  'span',
  'div',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'caption',
  'code',
  'pre',
  'blockquote',
  'small',
  'mark',
  'hr',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'dl',
  'dt',
  'dd',
]);

const INLINE_ALLOWLIST = new Set([
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'sup',
  'sub',
  'code',
  'small',
  'mark',
]);

const HTML_VOID_TAGS = new Set(['br', 'hr']);

const SVG_ALLOWLIST = new Set([
  'svg',
  'g',
  'path',
  'line',
  'rect',
  'circle',
  'ellipse',
  'polygon',
  'polyline',
  'text',
  'tspan',
  'defs',
  'marker',
  'title',
]);

const SVG_SELF_CLOSING_CANDIDATES = new Set([
  'path',
  'line',
  'rect',
  'circle',
  'ellipse',
  'polygon',
  'polyline',
]);

// Dangerous container tags whose entire inner body up to `</tag>` is dropped unconditionally.
const DROP_CONTENT_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'foreignobject',
  'template',
  'noscript',
  'textarea',
  'math',
]);

// Known disallowed HTML/SVG tags (stripped, without swallowing surrounding math expressions).
const KNOWN_DISALLOWED_TAGS = new Set([
  'a',
  'img',
  'image',
  'link',
  'meta',
  'base',
  'form',
  'input',
  'button',
  'select',
  'option',
  'optgroup',
  'label',
  'fieldset',
  'legend',
  'animate',
  'set',
  'animatetransform',
  'animatemotion',
  'mpath',
  'use',
  'handler',
  'feimage',
  'filter',
  'video',
  'audio',
  'source',
  'track',
  'applet',
  'canvas',
  'portal',
  'frame',
  'frameset',
  'head',
  'html',
  'body',
  'header',
  'footer',
  'nav',
  'main',
  'section',
  'article',
  'aside',
  'figure',
  'figcaption',
  'details',
  'summary',
  'dialog',
  'title',
]);

const SVG_ATTR_CANONICAL: Readonly<Record<string, string>> = {
  viewbox: 'viewBox',
  width: 'width',
  height: 'height',
  x: 'x',
  y: 'y',
  x1: 'x1',
  y1: 'y1',
  x2: 'x2',
  y2: 'y2',
  cx: 'cx',
  cy: 'cy',
  r: 'r',
  rx: 'rx',
  ry: 'ry',
  d: 'd',
  points: 'points',
  fill: 'fill',
  stroke: 'stroke',
  'stroke-width': 'stroke-width',
  'stroke-dasharray': 'stroke-dasharray',
  'stroke-linecap': 'stroke-linecap',
  'stroke-linejoin': 'stroke-linejoin',
  opacity: 'opacity',
  'fill-opacity': 'fill-opacity',
  'stroke-opacity': 'stroke-opacity',
  transform: 'transform',
  'text-anchor': 'text-anchor',
  'dominant-baseline': 'dominant-baseline',
  'font-size': 'font-size',
  'font-weight': 'font-weight',
  'font-family': 'font-family',
  'font-style': 'font-style',
  'marker-end': 'marker-end',
  'marker-start': 'marker-start',
  'marker-mid': 'marker-mid',
  id: 'id',
  class: 'class',
  refx: 'refX',
  refy: 'refY',
  markerwidth: 'markerWidth',
  markerheight: 'markerHeight',
  orient: 'orient',
  xmlns: 'xmlns',
  dx: 'dx',
  dy: 'dy',
  'aria-label': 'aria-label',
  role: 'role',
  preserveaspectratio: 'preserveAspectRatio',
};

const CSS_VALIDATORS: Readonly<Record<string, RegExp>> = {
  display: /^(?:inline-flex|inline-block|block|flex|inline)$/,
  'flex-direction': /^(?:row|column)$/,
  'align-items': /^(?:center|flex-start|flex-end|baseline|stretch)$/,
  'vertical-align': /^(?:middle|baseline|top|bottom|sub|super)$/,
  'font-size': /^(?:\d+(?:\.\d+)?|\.\d+)(?:em|rem|px|%)$/,
  'line-height': /^(?:\d+(?:\.\d+)?|\.\d+)(?:em|rem|px|%)?$/,
  margin:
    /^(?:\d+(?:\.\d+)?(?:px|em|rem|%)?)(?:\s+\d+(?:\.\d+)?(?:px|em|rem|%)?){0,3}$/,
  padding:
    /^(?:\d+(?:\.\d+)?(?:px|em|rem|%)?)(?:\s+\d+(?:\.\d+)?(?:px|em|rem|%)?){0,3}$/,
  'border-bottom':
    /^\d+(?:\.\d+)?px\s+(?:solid|dashed|dotted)\s+(?:currentColor|#[0-9a-fA-F]{3,6})$/i,
  'text-decoration': /^(?:overline|underline|line-through|none)$/,
  width: /^\d+(?:\.\d+)?(?:%|px|em|rem)$/,
  'text-align': /^(?:left|center|right)$/,
};

const CSS_FORBIDDEN_RE =
  /expression\s*\(|url\s*\(|javascript:|vbscript:|data:|@import|behavior\s*:|-moz-binding|\/\*|\\|<|>|&/i;

const CLASS_TOKEN_RE = /^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/;
const SCOPE_VALUE_RE = /^(?:col|row|colgroup|rowgroup)$/;
const LOCAL_URL_REF_RE = /^url\(#[a-zA-Z_][a-zA-Z0-9_-]*\)$/;
const SVG_ID_RE = /^[a-zA-Z_][a-zA-Z0-9_-]{0,80}$/;
const SVG_VIEWBOX_RE = /^-?\d+(?:\.\d+)?(?:[\s,]+-?\d+(?:\.\d+)?){3}$/;
const SVG_DIM_RE = /^\d+(?:\.\d+)?(?:%|px)?$/;
const SVG_NUM_RE = /^-?(?:\d+(?:\.\d+)?|\.\d+)(?:%|px|em)?$/;
const SVG_OPACITY_VAR_RE =
  /^var\(\s*--[a-zA-Z0-9_-]+(?:\s*,\s*(?:\d+(?:\.\d+)?|\.\d+))?\s*\)$/;
const SVG_PATH_D_RE = /^[mMlLhHvVcCsSqQtTaAzZ0-9.,+\-\s]+$/;
const SVG_POINTS_RE = /^-?\d+(?:\.\d+)?(?:[\s,]+-?\d+(?:\.\d+)?)+$/;
const SVG_DASHARRAY_RE = /^\d+(?:\.\d+)?(?:[\s,]+\d+(?:\.\d+)?)*$/;
const SVG_LINECAP_RE = /^(?:butt|round|square)$/;
const SVG_LINEJOIN_RE = /^(?:miter|round|bevel)$/;
const SVG_TRANSFORM_RE =
  /^(?:(?:translate|rotate|scale|skewX|skewY|matrix)\(\s*-?\d+(?:\.\d+)?(?:[\s,]+-?\d+(?:\.\d+)?)*\s*\)\s*)+$/;
const SVG_ANCHOR_RE = /^(?:start|middle|end)$/;
const SVG_BASELINE_RE =
  /^(?:auto|middle|central|hanging|text-before-edge|text-after-edge|alphabetic)$/;
const SVG_FONT_WEIGHT_RE = /^(?:normal|bold|bolder|lighter|[1-9]00)$/;
const SVG_FONT_FAMILY_RE = /^[a-zA-Z0-9,\s_-]{1,80}$/;
const SVG_FONT_STYLE_RE = /^(?:normal|italic|oblique)$/;
const SVG_ORIENT_RE = /^(?:auto|auto-start-reverse|-?\d+(?:\.\d+)?(?:deg|rad)?)$/;
const SVG_ROLE_RE = /^(?:img|presentation|none|graphics-document|graphics-symbol)$/;
const SVG_PAR_RE =
  /^(?:none|x(?:Min|Mid|Max)Y(?:Min|Mid|Max)(?:\s+(?:meet|slice))?)$/;

const SVG_NUMERIC_ATTRS = new Set([
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'dx',
  'dy',
  'refX',
  'refY',
  'markerWidth',
  'markerHeight',
  'stroke-width',
  'font-size',
]);

const SVG_OPACITY_ATTRS = new Set(['opacity', 'fill-opacity', 'stroke-opacity']);

function decodeNumericEntitiesForCheck(str: string): string {
  return str
    .replace(/&#(\d+);?/g, (_m, dec: string) => {
      const code = Number(dec);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&#x([0-9a-fA-F]+);?/g, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    });
}

function sanitizeClassAttr(rawVal: string): string | null {
  const tokens = rawVal
    .trim()
    .split(/\s+/)
    .filter((tok) => tok.length > 0 && CLASS_TOKEN_RE.test(tok));
  return tokens.length > 0 ? tokens.join(' ') : null;
}

function sanitizeStyleAttr(rawVal: string): string | null {
  if (!rawVal || rawVal.length > 512) return null;
  const decoded = decodeNumericEntitiesForCheck(rawVal);
  if (CSS_FORBIDDEN_RE.test(rawVal) || CSS_FORBIDDEN_RE.test(decoded)) {
    return null;
  }
  const declarations = rawVal.split(';');
  const safeParts: string[] = [];
  for (const decl of declarations) {
    const colon = decl.indexOf(':');
    if (colon === -1) continue;
    const prop = decl.slice(0, colon).trim().toLowerCase();
    const val = decl.slice(colon + 1).trim();
    if (!prop || !val) continue;
    if (!Object.hasOwn(CSS_VALIDATORS, prop)) continue;
    const validator = CSS_VALIDATORS[prop];
    if (validator && validator.test(val)) {
      safeParts.push(`${prop}:${val}`);
    }
  }
  return safeParts.length > 0 ? safeParts.join(';') : null;
}

function sanitizeHtmlAttr(tag: string, rawName: string, rawVal: string): string | null {
  const name = rawName.toLowerCase();
  if (name.startsWith('on')) return null;

  if (name === 'class') {
    const clean = sanitizeClassAttr(rawVal);
    return clean ? `class="${clean}"` : null;
  }
  if (name === 'style') {
    const clean = sanitizeStyleAttr(rawVal);
    return clean ? `style="${clean}"` : null;
  }
  if ((name === 'colspan' || name === 'rowspan') && (tag === 'td' || tag === 'th')) {
    const trimmed = rawVal.trim();
    if (/^\d+$/.test(trimmed)) {
      const n = Number(trimmed);
      if (Number.isInteger(n) && n >= 1 && n <= 100) {
        return `${name}="${n}"`;
      }
    }
    return null;
  }
  if (name === 'scope' && tag === 'th') {
    const v = rawVal.trim().toLowerCase();
    return SCOPE_VALUE_RE.test(v) ? `scope="${v}"` : null;
  }
  return null;
}

function sanitizeSvgAttr(rawName: string, rawVal: string): string | null {
  const lower = rawName.toLowerCase();
  if (lower.startsWith('on') || lower === 'href' || lower === 'xlink:href' || lower === 'style') {
    return null;
  }
  if (!Object.hasOwn(SVG_ATTR_CANONICAL, lower)) {
    return null;
  }
  const canonical = SVG_ATTR_CANONICAL[lower]!;
  const val = rawVal.trim();
  if (!val) return null;

  if (canonical === 'aria-label') {
    const cleaned = val.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 300);
    return cleaned ? `aria-label="${escapeAttrPreservingEntities(cleaned)}"` : null;
  }

  // Reject any entity/protocol smuggling in non-aria SVG attributes
  const decoded = decodeNumericEntitiesForCheck(val);
  if (
    /javascript:|vbscript:|data:|expression\s*\(/i.test(val) ||
    /javascript:|vbscript:|data:|expression\s*\(/i.test(decoded)
  ) {
    return null;
  }

  if (canonical === 'xmlns') {
    return val === 'http://www.w3.org/2000/svg'
      ? 'xmlns="http://www.w3.org/2000/svg"'
      : null;
  }
  if (canonical === 'viewBox') {
    return SVG_VIEWBOX_RE.test(val) ? `viewBox="${val}"` : null;
  }
  if (canonical === 'width' || canonical === 'height') {
    return SVG_DIM_RE.test(val) ? `${canonical}="${val}"` : null;
  }
  if (SVG_NUMERIC_ATTRS.has(canonical)) {
    return SVG_NUM_RE.test(val) ? `${canonical}="${val}"` : null;
  }
  if (SVG_OPACITY_ATTRS.has(canonical)) {
    return SVG_NUM_RE.test(val) || SVG_OPACITY_VAR_RE.test(val)
      ? `${canonical}="${val}"`
      : null;
  }
  if (canonical === 'd') {
    return SVG_PATH_D_RE.test(val) ? `d="${val}"` : null;
  }
  if (canonical === 'points') {
    return SVG_POINTS_RE.test(val) ? `points="${val}"` : null;
  }
  if (canonical === 'fill' || canonical === 'stroke') {
    if (val === 'none' || val === 'currentColor' || LOCAL_URL_REF_RE.test(val)) {
      return `${canonical}="${val}"`;
    }
    const cleanCol = safeColor(val, '');
    return cleanCol ? `${canonical}="${cleanCol}"` : null;
  }
  if (
    canonical === 'marker-end' ||
    canonical === 'marker-start' ||
    canonical === 'marker-mid'
  ) {
    return LOCAL_URL_REF_RE.test(val) ? `${canonical}="${val}"` : null;
  }
  if (canonical === 'stroke-dasharray') {
    return SVG_DASHARRAY_RE.test(val) ? `stroke-dasharray="${val}"` : null;
  }
  if (canonical === 'stroke-linecap') {
    return SVG_LINECAP_RE.test(val) ? `stroke-linecap="${val}"` : null;
  }
  if (canonical === 'stroke-linejoin') {
    return SVG_LINEJOIN_RE.test(val) ? `stroke-linejoin="${val}"` : null;
  }
  if (canonical === 'transform') {
    return SVG_TRANSFORM_RE.test(val) ? `transform="${val}"` : null;
  }
  if (canonical === 'text-anchor') {
    return SVG_ANCHOR_RE.test(val) ? `text-anchor="${val}"` : null;
  }
  if (canonical === 'dominant-baseline') {
    return SVG_BASELINE_RE.test(val) ? `dominant-baseline="${val}"` : null;
  }
  if (canonical === 'font-weight') {
    return SVG_FONT_WEIGHT_RE.test(val) ? `font-weight="${val}"` : null;
  }
  if (canonical === 'font-family') {
    return SVG_FONT_FAMILY_RE.test(val) ? `font-family="${escapeHtml(val)}"` : null;
  }
  if (canonical === 'font-style') {
    return SVG_FONT_STYLE_RE.test(val) ? `font-style="${val}"` : null;
  }
  if (canonical === 'id') {
    return SVG_ID_RE.test(val) ? `id="${val}"` : null;
  }
  if (canonical === 'class') {
    const clean = sanitizeClassAttr(val);
    return clean ? `class="${clean}"` : null;
  }
  if (canonical === 'orient') {
    return SVG_ORIENT_RE.test(val) ? `orient="${val}"` : null;
  }
  if (canonical === 'role') {
    return SVG_ROLE_RE.test(val) ? `role="${val}"` : null;
  }
  if (canonical === 'preserveAspectRatio') {
    return SVG_PAR_RE.test(val) ? `preserveAspectRatio="${val}"` : null;
  }
  return null;
}

function escapeTextOrAttr(text: string, escapeQuotes: boolean): string {
  let out = '';
  const len = text.length;
  let i = 0;
  while (i < len) {
    const ch = text[i]!;
    if (ch === '<') {
      out += '&lt;';
      i += 1;
    } else if (ch === '>') {
      out += '&gt;';
      i += 1;
    } else if (escapeQuotes && ch === '"') {
      out += '&quot;';
      i += 1;
    } else if (escapeQuotes && ch === "'") {
      out += '&#39;';
      i += 1;
    } else if (ch === '&') {
      const rest = text.slice(i);
      const named = /^&([a-zA-Z]{2,12});/.exec(rest);
      if (named && named[1] && SAFE_NAMED_ENTITIES.has(named[1])) {
        out += named[0];
        i += named[0].length;
        continue;
      }
      const numDec = /^&#(\d{2,5});/.exec(rest);
      if (numDec && numDec[1]) {
        const cp = Number(numDec[1]);
        if (cp >= 32 && cp !== 127 && cp <= 0xffff) {
          out += numDec[0];
          i += numDec[0].length;
          continue;
        }
      }
      const numHex = /^&#x([0-9a-fA-F]{2,4});/.exec(rest);
      if (numHex && numHex[1]) {
        const cp = Number.parseInt(numHex[1], 16);
        if (cp >= 32 && cp !== 127 && cp <= 0xffff) {
          out += numHex[0];
          i += numHex[0].length;
          continue;
        }
      }
      out += '&amp;';
      i += 1;
    } else {
      out += ch;
      i += 1;
    }
  }
  return out;
}

function escapeTextNode(text: string): string {
  return escapeTextOrAttr(text, false);
}

function escapeAttrPreservingEntities(text: string): string {
  return escapeTextOrAttr(text, true);
}

function findDeclarationEnd(src: string, start: number): number {
  const len = src.length;
  let q = start + 2;
  let quote: string | null = null;
  let bracketDepth = 0;
  while (q < len) {
    const ch = src[q]!;
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '[') {
      bracketDepth += 1;
    } else if (ch === ']' && bracketDepth > 0) {
      bracketDepth -= 1;
    } else if (ch === '>' && bracketDepth === 0) {
      return q + 1;
    }
    q += 1;
  }
  return len;
}

function parseAttributes(rawAttrStr: string): Array<[string, string]> {
  const attrs: Array<[string, string]> = [];
  // Handles normal whitespace-separated AND slash-separated attributes like `<svg/onload=1>`
  const re =
    /(?:^|[\s/]+)([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`/]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(rawAttrStr)) !== null) {
    const name = m[1];
    if (!name) continue;
    const val = m[2] ?? m[3] ?? m[4] ?? '';
    attrs.push([name, val]);
  }
  return attrs;
}

interface ParsedTagToken {
  endIndex: number;
  tag: string;
  isClosing: boolean;
  isSelfClosing: boolean;
  rawAttrs: string;
}

function tryReadTagToken(src: string, start: number): ParsedTagToken | null {
  const len = src.length;
  // Need at least `<x>` (3 chars)
  if (start + 2 >= len) return null;

  let p = start + 1;
  const first = src[p];
  if (!first) return null;

  // Reject math expressions like `< 5`, `<-2`, `<=`, `<3`
  const isClosing = first === '/';
  if (isClosing) {
    p += 1;
  }
  const nameStart = p;
  const nameFirst = src[nameStart];
  if (!nameFirst || !/[a-zA-Z]/.test(nameFirst)) {
    return null;
  }
  while (p < len && /[a-zA-Z0-9:-]/.test(src[p]!)) {
    p += 1;
  }
  const tag = src.slice(nameStart, p).toLowerCase();

  // Character immediately following tag name must be `>`, `/`, or whitespace
  const afterName = src[p];
  if (!afterName || (afterName !== '>' && afterName !== '/' && !/\s/.test(afterName))) {
    return null;
  }

  // Closing tags must only contain optional whitespace before `>`
  if (isClosing) {
    let q = p;
    while (q < len && /\s/.test(src[q]!)) q += 1;
    if (q < len && src[q] === '>') {
      return { endIndex: q + 1, tag, isClosing: true, isSelfClosing: false, rawAttrs: '' };
    }
    return null;
  }

  // Scan forward to matching `>`, aborting if an unquoted `<` appears first (e.g. `0<x<1` or `<scr<script>`)
  let q = p;
  let quote: string | null = null;
  while (q < len) {
    const ch = src[q]!;
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '<') {
      return null;
    } else if (ch === '>') {
      break;
    }
    q += 1;
  }
  if (q >= len || src[q] !== '>') {
    return null;
  }

  let rawAttrs = src.slice(p, q);
  let isSelfClosing = false;
  const trimmedRight = rawAttrs.trimEnd();
  if (trimmedRight.endsWith('/')) {
    isSelfClosing = true;
    rawAttrs = trimmedRight.slice(0, -1);
  }

  // Guard math expressions like `a<b && c>d`, `si a<b ou c>d`, `x<y ou z>0`, `<x>`
  const trimmedAttrs = rawAttrs.trimStart();
  const isKnownDanger = DROP_CONTENT_TAGS.has(tag) || KNOWN_DISALLOWED_TAGS.has(tag);
  const isKnownAllowed = HTML_ALLOWLIST.has(tag) || SVG_ALLOWLIST.has(tag);

  if (!isKnownDanger) {
    if (!isKnownAllowed && !trimmedAttrs.includes('=')) {
      return null;
    }
    if (isKnownAllowed && trimmedAttrs.length > 0 && !trimmedAttrs.includes('=')) {
      return null;
    }
    if (trimmedAttrs.length > 0) {
      const firstAttrChar = trimmedAttrs[0]!;
      if (!/[a-zA-Z_:/]/.test(firstAttrChar)) {
        return null;
      }
    }
  }

  return {
    endIndex: q + 1,
    tag,
    isClosing: false,
    isSelfClosing,
    rawAttrs,
  };
}

type SanitizeMode = 'rich' | 'inline' | 'svg';

export interface SanitizeRichTextOptions {
  idPrefix?: string;
  /**
   * Trusted SVG rendering hook for `[[FIG:<id>]]` AST nodes (defaults to `renderSvgAst`).
   * Callers supplying a custom `renderFig` callback MUST return pre-sanitized, safe SVG markup.
   */
  renderFig?: (ast: SvgAstNode, opts?: { idPrefix?: string }) => string;
}

const SAFE_FIG_ID_RE = /^[a-zA-Z0-9_-]+$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

interface FigExpansionContext {
  inlineFigs: Record<string, SvgAstNode> | null;
  basePrefix: string;
  renderer: (ast: SvgAstNode, opts?: { idPrefix?: string }) => string;
}

function runAllowlistTokenizer(
  src: string,
  mode: SanitizeMode,
  figCtx?: FigExpansionContext
): string {
  const len = src.length;
  let i = 0;
  let out = '';
  const stack: Array<{ tag: string; isSvg: boolean }> = [];
  let inSvgDepth = 0;
  let dropContainer: string | null = null;

  const isTagAllowed = (tag: string): boolean => {
    if (mode === 'inline') {
      return INLINE_ALLOWLIST.has(tag);
    }
    if (mode === 'svg') {
      return tag === 'title' ? inSvgDepth > 0 : SVG_ALLOWLIST.has(tag);
    }
    if (inSvgDepth > 0) {
      return SVG_ALLOWLIST.has(tag);
    }
    return HTML_ALLOWLIST.has(tag) || tag === 'svg';
  };

  // Strictly expand `[[FIG:<id>]]` ONLY inside rich HTML text nodes (never attributes, never inside <svg>)
  const emitTextNode = (segment: string): string => {
    if (
      mode !== 'rich' ||
      inSvgDepth > 0 ||
      !segment.includes('[[FIG:') ||
      !segment.includes(']]')
    ) {
      return escapeTextNode(segment);
    }
    let res = '';
    let cursor = 0;
    const figRe = /\[\[FIG:([^\[\]]*)\]\]/g;
    let m: RegExpExecArray | null;
    while ((m = figRe.exec(segment)) !== null) {
      if (m.index > cursor) {
        res += escapeTextNode(segment.slice(cursor, m.index));
      }
      const id = (m[1] ?? '').trim();
      if (
        figCtx &&
        figCtx.inlineFigs &&
        id &&
        !FORBIDDEN_KEYS.has(id) &&
        SAFE_FIG_ID_RE.test(id) &&
        Object.hasOwn(figCtx.inlineFigs, id)
      ) {
        const ast = figCtx.inlineFigs[id];
        if (ast) {
          res += figCtx.renderer(ast, { idPrefix: `${figCtx.basePrefix}-${id}` });
        }
      }
      cursor = m.index + m[0].length;
    }
    if (cursor < segment.length) {
      res += escapeTextNode(segment.slice(cursor));
    }
    return res;
  };

  while (i < len) {
    const lt = src.indexOf('<', i);
    if (lt === -1) {
      if (!dropContainer) {
        out += emitTextNode(src.slice(i));
      }
      break;
    }

    if (lt > i) {
      if (!dropContainer) {
        out += emitTextNode(src.slice(i, lt));
      }
      i = lt;
    }

    // Strip HTML comments `<!-- ... -->`
    if (src.startsWith('<!--', i)) {
      const endComment = src.indexOf('-->', i + 4);
      i = endComment === -1 ? len : endComment + 3;
      continue;
    }

    // Strip CDATA `<![CDATA[ ... ]]>`
    if (src.startsWith('<![CDATA[', i)) {
      const endCdata = src.indexOf(']]>', i + 9);
      i = endCdata === -1 ? len : endCdata + 3;
      continue;
    }

    // Strip DOCTYPE / declarations / processing instructions `<!...>` / `<?...>`
    if (src[i + 1] === '!' || src[i + 1] === '?') {
      i = findDeclarationEnd(src, i);
      continue;
    }

    const token = tryReadTagToken(src, i);
    if (!token) {
      if (!dropContainer) {
        out += '&lt;';
      }
      i += 1;
      continue;
    }

    i = token.endIndex;

    if (dropContainer) {
      if (token.isClosing && token.tag === dropContainer) {
        dropContainer = null;
      }
      continue;
    }

    // Handle dangerous container tags (drop BOTH tag and inner body!)
    // Bare `<title>` outside `<svg>...</svg>` is always dropped, even in `svg` mode.
    const isDropContainer =
      DROP_CONTENT_TAGS.has(token.tag) || (token.tag === 'title' && inSvgDepth === 0);

    if (isDropContainer) {
      if (!token.isClosing && !token.isSelfClosing) {
        dropContainer = token.tag;
      }
      continue;
    }

    if (token.isClosing) {
      // Find matching open tag on stack (preserving namespace boundaries)
      let matchIdx = -1;
      for (let k = stack.length - 1; k >= 0; k--) {
        const frame = stack[k]!;
        if (frame.tag === token.tag) {
          matchIdx = k;
          break;
        }
        // Do not close across an <svg> boundary from outside
        if (frame.tag === 'svg' && token.tag !== 'svg') {
          break;
        }
      }
      if (matchIdx !== -1) {
        while (stack.length > matchIdx) {
          const popped = stack.pop()!;
          out += `</${popped.tag}>`;
          if (popped.tag === 'svg') {
            inSvgDepth = Math.max(0, inSvgDepth - 1);
          }
        }
      }
      continue;
    }

    // Opening tag: check allowlist for current mode & namespace
    if (!isTagAllowed(token.tag)) {
      continue;
    }

    const isSvgTag = mode === 'svg' || token.tag === 'svg' || inSvgDepth > 0;
    const rawAttrs = mode === 'inline' ? [] : parseAttributes(token.rawAttrs);
    const seenAttrs = new Set<string>();
    const safeAttrs: string[] = [];

    for (const [attrName, attrVal] of rawAttrs) {
      const rendered = isSvgTag
        ? sanitizeSvgAttr(attrName, attrVal)
        : sanitizeHtmlAttr(token.tag, attrName, attrVal);
      if (!rendered) continue;
      const eq = rendered.indexOf('=');
      const key = eq === -1 ? rendered : rendered.slice(0, eq);
      if (seenAttrs.has(key)) continue;
      seenAttrs.add(key);
      safeAttrs.push(rendered);
    }

    const attrStr = safeAttrs.length > 0 ? ' ' + safeAttrs.join(' ') : '';

    if (!isSvgTag && HTML_VOID_TAGS.has(token.tag)) {
      out += `<${token.tag}${attrStr}>`;
      continue;
    }

    if (token.isSelfClosing && isSvgTag && SVG_SELF_CLOSING_CANDIDATES.has(token.tag)) {
      out += `<${token.tag}${attrStr}/>`;
      continue;
    }

    if (token.isSelfClosing && isSvgTag && token.tag !== 'svg') {
      out += `<${token.tag}${attrStr}/>`;
      continue;
    }

    out += `<${token.tag}${attrStr}>`;
    if (!token.isSelfClosing) {
      stack.push({ tag: token.tag, isSvg: isSvgTag });
      if (token.tag === 'svg') {
        inSvgDepth += 1;
      }
    } else {
      out += `</${token.tag}>`;
    }
  }

  while (stack.length > 0) {
    const popped = stack.pop()!;
    out += `</${popped.tag}>`;
  }

  return out;
}

/**
 * Sanitize rich lesson/question HTML through the strict HTML+SVG allowlist,
 * neutralize legacy `⟦...⟧` tokens, and expand known `[[FIG:<id>]]` placeholders
 * strictly inside HTML text nodes (never inside attributes or `<svg>`),
 * using `inlineFigs` + `renderSvgAst` with `FORBIDDEN_KEYS` & `Object.hasOwn` guards.
 */
export function sanitizeRichText(
  html: unknown,
  inlineFigs?: Record<string, SvgAstNode> | null,
  opts?: SanitizeRichTextOptions
): string {
  const raw = String(html ?? '');
  if (!raw) return '';

  // Step 1: Neutralize any raw legacy `⟦...⟧` expression tokens before tokenization (linear O(n))
  const withoutLegacyTokens =
    raw.includes('⟦') && raw.includes('⟧') ? raw.replace(/⟦[^⟦⟧]*⟧/g, '') : raw;

  // Step 2: Sanitize HTML + static SVG through strict allowlist tokenizer,
  // expanding `[[FIG:<id>]]` strictly inside HTML text nodes (`inSvgDepth === 0`).
  const hasFigs =
    inlineFigs !== null &&
    inlineFigs !== undefined &&
    typeof inlineFigs === 'object' &&
    !Array.isArray(inlineFigs);

  return runAllowlistTokenizer(withoutLegacyTokens, 'rich', {
    inlineFigs: hasFigs ? inlineFigs : null,
    basePrefix: opts?.idPrefix || 'fig',
    renderer: opts?.renderFig ?? renderSvgAst,
  });
}

/**
 * Sanitize short inline strings (titles, options, answers): allows ONLY attribute-free
 * balanced inline tags (`b`, `strong`, `i`, `em`, `u`, `s`, `sup`, `sub`, `code`, `small`, `mark`),
 * preserving mathematical inequalities (`<`, `>`) and safe entities.
 */
export function sanitizeInlineHtml(str: unknown): string {
  let raw = String(str ?? '');
  if (!raw) return '';
  if (raw.includes('[[FIG:') && raw.includes(']]')) {
    raw = raw.replace(/\[\[FIG:[^\[\]]*\]\]/g, '[schéma]');
  }
  if (raw.includes('⟦') && raw.includes('⟧')) {
    raw = raw.replace(/⟦[^⟦⟧]*⟧/g, '[schéma]');
  }
  return runAllowlistTokenizer(raw, 'inline');
}

/**
 * Sanitize a standalone SVG fragment strictly against the static SVG allowlist.
 */
export function sanitizeSvgFragment(svgHtml: unknown): string {
  const raw = String(svgHtml ?? '');
  if (!raw) return '';
  return runAllowlistTokenizer(raw, 'svg');
}

function decodeCommonEntities(text: string): string {
  return text
    .replace(
      /&(?:nbsp|lt|gt|amp|quot|#39|apos|rsquo|lsquo|ndash|mdash|hellip|times|divide|minus|ge|le|laquo|raquo|deg|plusmn|sup2|sup3|micro|rarr|larr);/g,
      (ent) => ENTITY_DECODE_MAP[ent] ?? ent
    )
    .replace(/&#(\d{2,5});/g, (m, dec: string) => {
      const cp = Number(dec);
      return cp >= 32 && cp !== 127 && cp <= 0xffff ? String.fromCodePoint(cp) : m;
    })
    .replace(/&#x([0-9a-fA-F]{2,4});/g, (m, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return cp >= 32 && cp !== 127 && cp <= 0xffff ? String.fromCodePoint(cp) : m;
    });
}

function stripHtmlPass(src: string): string {
  const len = src.length;
  let i = 0;
  let out = '';
  let dropContainer: string | null = null;

  while (i < len) {
    const lt = src.indexOf('<', i);
    if (lt === -1) {
      if (!dropContainer) out += src.slice(i);
      break;
    }
    if (lt > i) {
      if (!dropContainer) out += src.slice(i, lt);
      i = lt;
    }

    if (src.startsWith('<!--', i)) {
      const endComment = src.indexOf('-->', i + 4);
      i = endComment === -1 ? len : endComment + 3;
      continue;
    }

    if (src.startsWith('<![CDATA[', i)) {
      const endCdata = src.indexOf(']]>', i + 9);
      i = endCdata === -1 ? len : endCdata + 3;
      continue;
    }

    if (src[i + 1] === '!' || src[i + 1] === '?') {
      i = findDeclarationEnd(src, i);
      continue;
    }

    const token = tryReadTagToken(src, i);
    if (!token) {
      if (!dropContainer) out += '<';
      i += 1;
      continue;
    }

    i = token.endIndex;

    if (dropContainer) {
      if (token.isClosing && token.tag === dropContainer) {
        dropContainer = null;
      }
      continue;
    }

    if (DROP_CONTENT_TAGS.has(token.tag) || token.tag === 'title') {
      if (!token.isClosing && !token.isSelfClosing) {
        dropContainer = token.tag;
      }
      continue;
    }

    if (
      token.tag === 'br' ||
      token.tag === 'p' ||
      token.tag === 'div' ||
      token.tag === 'li' ||
      token.tag === 'tr' ||
      token.tag === 'td' ||
      token.tag === 'th'
    ) {
      out += ' ';
    }
  }

  return out;
}

/**
 * Strip HTML/SVG tags and figure tokens to clean plain text while PRESERVING
 * mathematical inequalities (`a < b and c > d`, `−3 < −2,5`, `3/4 < 5/6`) and
 * dropping dangerous container contents (`<script>...</script>`, `<style>...</style>`,
 * `<title>...</title>`, CDATA, processing instructions, DOCTYPE).
 */
export function stripHtml(html: unknown): string {
  let current = String(html ?? '');
  if (!current) return '';
  if (current.includes('[[FIG:') && current.includes(']]')) {
    current = current.replace(/\[\[FIG:[^\[\]]*\]\]/g, '[schéma]');
  }
  if (current.includes('⟦') && current.includes('⟧')) {
    current = current.replace(/⟦[^⟦⟧]*⟧/g, '[schéma]');
  }

  // Bounded convergence loop prevents nested tag reconstruction (e.g. `<scr<b<b<b<b/>/>/>/>ipt>`)
  // while preserving math inequalities (`a < b`, `si a<b ou c>d`) untouched.
  for (let pass = 0; pass < 32; pass += 1) {
    const next = stripHtmlPass(current);
    if (next === current) break;
    current = next;
  }

  return decodeCommonEntities(current).replace(/\s+/g, ' ').trim();
}

/**
 * Convert inline title HTML (such as `"Le XVIII<sup>e</sup> siècle"`) into clean plain text
 * with Unicode ordinal/power superscripts (`"Le XVIIIᵉ siècle"`).
 */
export function plainTitle(str: unknown): string {
  const withOrdinals = String(str ?? '').replace(
    /<sup>([^<]+)<\/sup>/gi,
    (_match, inner: string) => {
      const key = inner.trim().toLowerCase();
      return Object.hasOwn(ORDINAL_SUP_MAP, key) ? (ORDINAL_SUP_MAP[key] ?? inner) : inner;
    }
  );
  return stripHtml(withOrdinals);
}
