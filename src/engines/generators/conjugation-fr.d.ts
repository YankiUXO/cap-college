export interface ConjugationTenseInfo {
  id: string;
  label: string;
  group: string;
  description: string;
}

export const FR_TENSES: readonly ConjugationTenseInfo[];
export const FR_PRONOUNS: readonly string[];
export const FR_IMPERATIVE_PERSONS: readonly number[];
export function listFrVerbs(opts?: { level?: string; group?: number; langData?: unknown }): Record<string, unknown>[];
export function getFrVerb(infOrId: string, langData?: unknown): Record<string, unknown> | null;
export function frPronoun(personIdx: number, form: string, aspiratedH?: boolean): string;
export function conjugateFrFull(verb: Record<string, unknown> | string, tenseId: string, langData?: unknown): string[];
export function conjugateFr(verb: Record<string, unknown> | string, tenseId: string, personIdx: number, langData?: unknown): string;
export function frAcceptableForms(verb: Record<string, unknown> | string, tenseId: string, personIdx: number, langData?: unknown): string[];
