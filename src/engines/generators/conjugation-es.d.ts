export interface EsConjugationTenseInfo {
  id: string;
  label: string;
  group: string;
  description: string;
}

export const ES_TENSES: readonly EsConjugationTenseInfo[];
export const ES_PRONOUNS: readonly string[];
export const ES_IMPERATIVE_PERSONS: readonly number[];
export function listEsVerbs(opts?: { level?: string; group?: string; langData?: unknown }): Record<string, unknown>[];
export function getEsVerb(infOrId: string, langData?: unknown): Record<string, unknown> | null;
export function conjugateEsFull(verb: Record<string, unknown> | string, tenseId: string, langData?: unknown): string[];
export function conjugateEs(verb: Record<string, unknown> | string, tenseId: string, personIdx: number, langData?: unknown): string;
export function esAcceptableForms(verb: Record<string, unknown> | string, tenseId: string, personIdx: number, langData?: unknown): string[];
