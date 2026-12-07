import type { BareRng } from '../../core/rng';
import type { NormalizedQuestion } from '../../core/grading';

export const BUILTIN_GENERATORS: readonly string[];
export const GEN_NOTION_CANDIDATES: Readonly<Record<string, readonly string[]>>;
export function roundDec(val: number, decimals?: number): number;
export function isMidpointAmbiguous(val: number, decimals?: number): boolean;
export function fmtLinear(a: number, b: number, variable?: string): string;
export function fmtQuad(a: number, b: number, c: number, variable?: string): string;
export function parseSpec(spec: string): { name: string; arg: string | null };
export function clampTier(tier: unknown): 1 | 2 | 3 | 4;
export function resolveRng(rngOrSeed?: BareRng | number | string | null, fallbackSeed?: string): BareRng;
export function registerGenerator(key: string, fn: (...args: unknown[]) => unknown): boolean;
export function registerGenerators(map: Record<string, (...args: unknown[]) => unknown>): string[];
export function unregisterGenerator(key: string): boolean;
export function hasGenerator(key: string): boolean;
export function listGenerators(): string[];
export function generateQuestion(
  spec: string,
  rng?: BareRng | number | string | null,
  ch?: Record<string, unknown> | null,
  tier?: 1 | 2 | 3 | 4,
): NormalizedQuestion | null;
export function genQ(
  spec: string,
  rng?: BareRng | number | string | null,
  ch?: Record<string, unknown> | null,
  tier?: 1 | 2 | 3 | 4,
): NormalizedQuestion | null;
