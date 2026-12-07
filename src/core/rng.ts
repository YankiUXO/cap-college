/**
 * Deterministic Mulberry32 PRNG and array helpers with exact V9 seed parity.
 * Strictly deterministic: never uses non-deterministic platform randomness.
 */

export type BareRng = () => number;

export interface SeededRng {
  (): number;
  int(min: number, max: number): number;
  i(min: number, max: number): number;
  pick<T>(arr: readonly T[]): T | undefined;
  p<T>(arr: readonly T[]): T | undefined;
  shuffle<T>(arr: readonly T[]): T[];
  sh<T>(arr: readonly T[]): T[];
  nz(min: number, max: number): number;
  sample<T>(arr: readonly T[], count: number): T[];
}

export type RngInput = SeededRng | BareRng | number | string | null | undefined;

/**
 * Exact V5/V9 deterministic 32-bit unsigned string hash.
 * Golden vector: hashStr("m_pyth|1|0") === 4139957135.
 */
export function hashStr(str: unknown): number {
  let h = 1779033703;
  for (const c of String(str ?? '')) {
    h = Math.imul(h ^ c.charCodeAt(0), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return h >>> 0;
}

export const hash = hashStr;
export const hashSeed = hashStr;

function safeUnitDraw(fn: BareRng): number {
  const v = fn();
  return Number.isFinite(v) && v >= 0 && v < 1 ? v : 0.5;
}

function toDrawFn(rng?: RngInput): BareRng {
  if (typeof rng === 'function') {
    return () => safeUnitDraw(rng);
  }
  if (typeof rng === 'number' && Number.isFinite(rng)) {
    return createRng(rng);
  }
  if (typeof rng === 'string' && rng.length > 0) {
    return createRng(hashStr(rng));
  }
  return createRng(7);
}

function drawIntInRange(lo: number, hi: number, draw: BareRng): number {
  const span = hi - lo + 1;
  if (Number.isFinite(span)) {
    return lo + Math.floor(draw() * span);
  }
  const halfLo = lo / 2;
  const halfHi = hi / 2;
  const val = Math.floor((halfLo + draw() * (halfHi - halfLo)) * 2);
  if (!Number.isFinite(val)) return lo;
  if (val < lo) return lo;
  if (val > hi) return hi;
  return val;
}

/**
 * Uniform integer in inclusive [min, max] (swaps if min > max).
 * Defaults deterministically to createRng(7) when rng is omitted.
 */
export function randInt(min: number, max: number, rng?: RngInput): number {
  let lo = Number.isFinite(min) ? Math.trunc(min) : 0;
  let hi = Number.isFinite(max) ? Math.trunc(max) : lo;
  if (lo > hi) {
    const tmp = lo;
    lo = hi;
    hi = tmp;
  }
  const draw = toDrawFn(rng);
  return drawIntInRange(lo, hi, draw);
}

/**
 * Non-mutating Fisher-Yates shuffle returning a fresh array.
 * Defaults deterministically to createRng(7) when rng is omitted.
 */
export function shuffle<T>(arr: readonly T[], rng?: RngInput): T[] {
  const out = Array.isArray(arr) ? arr.slice() : Array.from(arr ?? []);
  const draw = toDrawFn(rng);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(draw() * (i + 1));
    const tmp = out[i];
    out[i] = out[j] as T;
    out[j] = tmp as T;
  }
  return out;
}

/**
 * Pick a single element from an array using rng, or undefined if empty.
 * Defaults deterministically to createRng(7) when rng is omitted.
 */
export function pick<T>(arr: readonly T[], rng?: RngInput): T | undefined {
  if (!arr || arr.length === 0) return undefined;
  const draw = toDrawFn(rng);
  const idx = Math.floor(draw() * arr.length);
  return arr[idx];
}

/**
 * Non-mutating sample of up to `count` distinct elements from `arr`.
 * Defaults deterministically to createRng(7) when rng is omitted.
 */
export function sample<T>(arr: readonly T[], count: number, rng?: RngInput): T[] {
  if (!arr || arr.length === 0) return [];
  const n = Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
  if (n === 0) return [];
  return shuffle(arr, rng).slice(0, n);
}

function attachRngMethods(rawDraw: BareRng): SeededRng {
  const f = (() => rawDraw()) as SeededRng;

  const intFn = (min: number, max: number): number => {
    let lo = Number.isFinite(min) ? Math.trunc(min) : 0;
    let hi = Number.isFinite(max) ? Math.trunc(max) : lo;
    if (lo > hi) {
      const tmp = lo;
      lo = hi;
      hi = tmp;
    }
    return drawIntInRange(lo, hi, f);
  };

  const pickFn = <T>(arr: readonly T[]): T | undefined => pick(arr, f);
  const shuffleFn = <T>(arr: readonly T[]): T[] => shuffle(arr, f);
  const sampleFn = <T>(arr: readonly T[], count: number): T[] => sample(arr, count, f);

  const nzFn = (min: number, max: number): number => {
    let lo = Number.isFinite(min) ? Math.trunc(min) : 0;
    let hi = Number.isFinite(max) ? Math.trunc(max) : lo;
    if (lo > hi) {
      const tmp = lo;
      lo = hi;
      hi = tmp;
    }
    if (lo === 0 && hi === 0) return 1;
    if (lo > 0 || hi < 0) return intFn(lo, hi);
    // Uniform O(1) draw over [lo, hi] \ {0}, guaranteed termination.
    const count = hi - lo;
    if (Number.isFinite(count)) {
      const val = lo + Math.floor(f() * count);
      return val >= 0 ? val + 1 : val;
    }
    const val = drawIntInRange(lo, hi, f);
    if (val === 0) {
      return hi >= 1 ? 1 : -1;
    }
    return val;
  };

  f.int = intFn;
  f.i = intFn;
  f.pick = pickFn;
  f.p = pickFn;
  f.shuffle = shuffleFn;
  f.sh = shuffleFn;
  f.nz = nzFn;
  f.sample = sampleFn;
  return f;
}

/**
 * Mulberry32 deterministic PRNG matching V5/V9 exact numeric sequence.
 * Seed 0, -0, or NaN falls back to 7.
 */
export function createRng(seed: number): SeededRng {
  let a = (seed >>> 0) || 7;
  const draw = (): number => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return attachRngMethods(draw);
}

export const RNG = createRng;

/**
 * Wrap any bare `() => number` RNG function into a full SeededRng,
 * clamping invalid or out-of-range draws to 0.5 to avoid OOB indices.
 */
export function wrapBareRng(fn: BareRng): SeededRng {
  return attachRngMethods(() => safeUnitDraw(fn));
}

function isSeededRng(v: unknown): v is SeededRng {
  if (typeof v !== 'function') return false;
  const rec = v as unknown as Record<string, unknown>;
  return (
    typeof rec['int'] === 'function' &&
    typeof rec['pick'] === 'function' &&
    typeof rec['shuffle'] === 'function' &&
    typeof rec['nz'] === 'function' &&
    typeof rec['sample'] === 'function'
  );
}

/**
 * Resolve any supported RNG input (SeededRng, bare function, numeric seed,
 * string seed, or null/undefined) into a ready-to-use SeededRng.
 */
export function resolveRng(rng?: RngInput, fallbackSeed?: string | number): SeededRng {
  if (isSeededRng(rng)) {
    return rng;
  }
  if (typeof rng === 'function') {
    return wrapBareRng(rng);
  }
  if (typeof rng === 'number' && Number.isFinite(rng)) {
    return createRng(rng);
  }
  if (typeof rng === 'string' && rng.length > 0) {
    return createRng(hashStr(rng));
  }
  if (typeof fallbackSeed === 'number' && Number.isFinite(fallbackSeed)) {
    return createRng(fallbackSeed);
  }
  if (typeof fallbackSeed === 'string' && fallbackSeed.length > 0) {
    return createRng(hashStr(fallbackSeed));
  }
  return createRng(7);
}
