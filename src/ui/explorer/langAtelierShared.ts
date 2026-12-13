import type { GradeLevel, LanguageBank, LanguageCode, VocabItem } from '../../core/types';
import type { VocabMasteryStatus } from '../../engines/language-ateliers.js';
import type { AppDatabase } from '../../storage/db';

export type LangTab = 'verbs' | 'grammar' | 'conjugation' | 'vocab' | 'audio' | 'writing';
export type LevelChoice = 'up_to_4e' | 'all' | GradeLevel;

export const ALL_LEVEL_OPTIONS: readonly { id: LevelChoice; label: string }[] = [
  { id: 'up_to_4e', label: 'Jusqu’à la 4e (6e–4e)' },
  { id: '4e', label: '4e uniquement' },
  { id: 'all', label: 'Tous (6e–3e)' },
  { id: '6e', label: '6e' },
  { id: '5e', label: '5e' },
  { id: '3e', label: '3e' },
];

export const GRAMMAR_LEVEL_OPTIONS: readonly { id: LevelChoice; label: string }[] = [
  { id: 'up_to_4e', label: 'Jusqu’à la 4e (6e–4e)' },
  { id: '4e', label: '4e uniquement' },
  { id: 'all', label: 'Toutes (6e–3e)' },
  { id: '6e', label: '6e' },
  { id: '5e', label: '5e' },
  { id: '3e', label: '3e' },
];

export const WRITING_LEVEL_OPTIONS: readonly { id: 'up_to_4e' | '4e' | '3e' | 'all'; label: string }[] = [
  { id: 'up_to_4e', label: 'Jusqu’à la 4e' },
  { id: '4e', label: '4e uniquement' },
  { id: '3e', label: '3e' },
  { id: 'all', label: 'Tous' },
];

export const VALEURS_LEVEL_OPTIONS: readonly { id: 'up_to_4e' | '4e' | '5e' | '3e' | 'all'; label: string }[] = [
  { id: 'up_to_4e', label: 'Jusqu’à la 4e (5e–4e)' },
  { id: '4e', label: '4e uniquement' },
  { id: 'all', label: 'Tous' },
  { id: '5e', label: '5e' },
  { id: '3e', label: '3e' },
];

export const EMPTY_INPUT_MSG = 'Écris une réponse avant de vérifier.';

export interface SharedTabProps {
  activeLang: LanguageCode;
  db: AppDatabase;
  mutateLangDb: (
    mutator: (draft: AppDatabase) => void,
    opts?: { countActivity?: boolean },
  ) => void;
  bank: LanguageBank;
  voicesVersion: number;
  onSelectLang: (lang: LanguageCode) => void;
  onSelectTab: (tab: LangTab) => void;
  onLaunchCoach?: (lang: 'en' | 'es', themeLabel: string, targetWords: string[]) => void;
  onLaunchDictation?: (themeId: string) => void;
  initialDictTheme?: string | null;
  onConsumeDictTheme?: () => void;
}

export const selectCls =
  'w-full sm:w-auto max-w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-3 py-1.5 text-xs sm:text-sm';

export const inputCls =
  'w-full sm:flex-1 min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-3 py-2 text-xs sm:text-sm';

export const pillActiveCls =
  'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]';

export const pillIdleCls =
  'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)] hover:border-[var(--accent)]';

export function getMasteryBadgeClasses(status: VocabMasteryStatus): string {
  switch (status) {
    case 'mastered':
      return 'bg-[var(--emerald-soft)] text-[var(--emerald)] border border-[var(--emerald)]/30';
    case 'almost':
      return 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/30';
    case 'learning':
      return 'bg-[var(--indigo-soft)] text-[var(--indigo)] border border-[var(--indigo)]/30';
    case 'review':
      return 'bg-[var(--amber-soft)] text-[var(--amber)] border border-[var(--amber)]/35';
    default:
      return 'bg-[var(--surface-2)] text-[var(--muted)] border border-[var(--border)]';
  }
}

/**
 * Parse lines pasted by a student from a teacher's handout into clean VocabItem entries.
 * Supports separators: ";", "=", ":", " - ", " — ", or TAB.
 * Format: "target ; french" or "french ; target" (defaults to target ; fr when ambiguous).
 */
export function parseManualVocabLines(
  rawText: string,
  listId: string,
  level: GradeLevel = '4e',
  order: 'target_first' | 'fr_first' = 'target_first',
): VocabItem[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const themeSlug = `custom:${listId}`;
  const items: VocabItem[] = [];
  const seen = new Set<string>();

  for (const line of lines) {
    const cleaned = line.replace(/^[-•*\d.)\s]+/, '').trim();
    if (!cleaned) continue;
    let parts: string[] = [];
    if (cleaned.includes('\t')) {
      parts = cleaned.split('\t');
    } else if (cleaned.includes(';')) {
      parts = cleaned.split(';');
    } else if (cleaned.includes('=')) {
      parts = cleaned.split('=');
    } else if (cleaned.includes(' — ')) {
      parts = cleaned.split(' — ');
    } else if (cleaned.includes(' - ')) {
      parts = cleaned.split(' - ');
    } else if (cleaned.includes(':')) {
      parts = cleaned.split(':');
    }
    const cleanParts = parts.map((p) => p.trim()).filter(Boolean);
    if (cleanParts.length < 2) continue;

    const first = cleanParts[0]!;
    const second = cleanParts[1]!;
    const example = cleanParts[2] ?? '';
    const target = order === 'target_first' ? first : second;
    const fr = order === 'target_first' ? second : first;
    const key = target.toLowerCase();
    if (!target || !fr || seen.has(key)) continue;
    seen.add(key);

    items.push({
      id: `${listId}_w${items.length + 1}`,
      target,
      fr,
      example,
      theme: themeSlug,
      level,
      pos: 'expression',
    });
  }

  return items;
}
