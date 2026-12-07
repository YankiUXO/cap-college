import type { BareRng } from '../../core/rng';

export type LanguageGenFn = (
  ch?: Record<string, unknown> | null,
  tier?: 1 | 2 | 3 | 4,
  rng?: BareRng | number | string | null,
  param?: string | null,
  langData?: unknown,
) => Record<string, unknown> | null;

export const frconj: LanguageGenFn;
export const esconj: LanguageGenFn;
export const enirr: LanguageGenFn;
export const enirr_ctx: LanguageGenFn;
export const vocab: LanguageGenFn;
export const engram: LanguageGenFn;
export const esgram: LanguageGenFn;
export const frgram: LanguageGenFn;
export const frval: LanguageGenFn;
export const en_false_friends: LanguageGenFn;
export const es_false_friends: LanguageGenFn;
export const connectors: LanguageGenFn;
export const LANGUAGE_GENERATORS: Readonly<Record<string, LanguageGenFn>>;
export function registerLanguageGenerators(
  registerFn: (key: string, fn: (...args: unknown[]) => unknown) => unknown,
  langDataProvider?: () => unknown,
): string[];
