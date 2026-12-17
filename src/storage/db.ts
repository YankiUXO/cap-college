import type {
  AudioDrill,
  CalibrationRecord,
  ChapterClassStatus,
  ControleBlancResult,
  CustomVocabList,
  ExamPlan,
  FsrsCardState,
  GradeLevel,
  LangConjStat,
  LangGrammarStat,
  LangSRSState,
  LangSrsCard,
  LangStatsState,
  NotionProgress,
  SessionDurationMinutes,
  SessionRecord,
  StreakState,
  StudyPace,
  SyncPayload,
  UserClassPack,
  UserProfile,
  UserSettings,
  VocabItem,
  WritingPromptItem,
} from '../core/types';
import { createDefaultAiConfig } from '../core/ai-connector';

export const DB_NAME = 'cap_college_db';
export const DB_VERSION = 1;

export const STORE_NAMES = [
  'meta',
  'fsrs',
  'notions',
  'sessions',
  'exams',
  'calibrations',
  'packs',
  'settings',
] as const;

export interface AppDatabase {
  deviceId: string;
  profile: UserProfile;
  settings: UserSettings;
  streak: StreakState;
  fsrs: Record<string, FsrsCardState>;
  notions: Record<string, NotionProgress>;
  exams: Record<string, ExamPlan>;
  sessions: SessionRecord[];
  calibrations: CalibrationRecord[];
  packs: UserClassPack[];
  controleBlancResults: ControleBlancResult[];
  langSRS: LangSRSState;
  langStats: LangStatsState;
}

export type { ControleBlancResult } from '../core/types';

function makeDeviceId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `dev_${Date.now().toString(36)}_${rand}`;
}

export const PENDING_SETTINGS_KEY = 'cap4e_pending_settings_v1';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ISO_DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function isIdentifiedRecord<T extends { id: string }>(value: unknown): value is T {
  return isPlainRecord(value) && typeof value['id'] === 'string' && value['id'].length > 0;
}

function normalizeTheme(
  raw: unknown,
  fallback: UserSettings['theme'] = 'light',
): UserSettings['theme'] {
  return raw === 'light' || raw === 'dark' || raw === 'system' ? raw : fallback;
}

function parseStrictFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function normalizeNonNegInt(value: unknown): number {
  const n = parseStrictFiniteNumber(value);
  if (n === null) return 0;
  return Math.max(0, Math.trunc(n));
}

export function normalizeIsoDay(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  const match = ISO_DAY_RE.exec(trimmed);
  if (!match) return '';
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (y < 1970 || m < 1 || m > 12 || d < 1 || d > 31) return '';
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return '';
  }
  return trimmed;
}

export function normalizeUserClassPack(raw: unknown): UserClassPack | null {
  if (!isPlainRecord(raw)) return null;
  const id = typeof raw['id'] === 'string' ? raw['id'].trim() : '';
  if (!id || FORBIDDEN_KEYS.has(id)) return null;
  if (!Array.isArray(raw['chapters'])) return null;
  const chapters = raw['chapters'].filter(
    (ch): ch is UserClassPack['chapters'][number] =>
      isPlainRecord(ch) &&
      typeof ch['id'] === 'string' &&
      ch['id'].trim().length > 0 &&
      !FORBIDDEN_KEYS.has(ch['id'].trim()),
  );
  return {
    id,
    name: typeof raw['name'] === 'string' ? raw['name'] : id,
    ...(typeof raw['version'] === 'string' ? { version: raw['version'] } : {}),
    importedAt: normalizeNonNegInt(raw['importedAt']),
    chapters,
    updatedAt: normalizeNonNegInt(raw['updatedAt']),
  };
}

export function normalizeFsrsCardState(raw: unknown): FsrsCardState | null {
  if (!isPlainRecord(raw)) return null;
  const id = typeof raw['id'] === 'string' ? raw['id'].trim() : '';
  if (!id || FORBIDDEN_KEYS.has(id)) return null;
  const kindRaw = raw['kind'];
  const kind: FsrsCardState['kind'] =
    kindRaw === 'method' || kindRaw === 'notion' || kindRaw === 'vocab' || kindRaw === 'flash'
      ? kindRaw
      : 'notion';
  const stateRaw = raw['state'];
  const state: FsrsCardState['state'] =
    stateRaw === 'new' ||
    stateRaw === 'learning' ||
    stateRaw === 'review' ||
    stateRaw === 'relearning'
      ? stateRaw
      : 'new';
  const rawStability = parseStrictFiniteNumber(raw['stability']);
  const rawDifficulty = parseStrictFiniteNumber(raw['difficulty']);
  const rawElapsed = parseStrictFiniteNumber(raw['elapsedDays']);
  const rawScheduled = parseStrictFiniteNumber(raw['scheduledDays']);
  const dueDate = normalizeIsoDay(
    typeof raw['dueDate'] === 'string' ? raw['dueDate'].trim().slice(0, 10) : '',
  ) || '1970-01-01';
  const lastReviewDate = normalizeIsoDay(
    typeof raw['lastReviewDate'] === 'string' ? raw['lastReviewDate'].trim().slice(0, 10) : '',
  );
  return {
    id,
    kind,
    stability: rawStability !== null && rawStability >= 0 ? rawStability : 1,
    difficulty:
      rawDifficulty !== null ? Math.max(1, Math.min(10, rawDifficulty)) : 5,
    elapsedDays: rawElapsed !== null && rawElapsed >= 0 ? rawElapsed : 0,
    scheduledDays: rawScheduled !== null && rawScheduled >= 0 ? rawScheduled : 1,
    reps: normalizeNonNegInt(raw['reps']),
    lapses: normalizeNonNegInt(raw['lapses']),
    state,
    dueDate,
    ...(lastReviewDate ? { lastReviewDate } : {}),
    overconfidenceCount: normalizeNonNegInt(raw['overconfidenceCount']),
    updatedAt: normalizeNonNegInt(raw['updatedAt']),
  };
}

export function normalizeNotionProgress(raw: unknown): NotionProgress | null {
  if (!isPlainRecord(raw)) return null;
  const notionId = typeof raw['notionId'] === 'string' ? raw['notionId'].trim() : '';
  if (!notionId || FORBIDDEN_KEYS.has(notionId)) return null;
  const chapterId = typeof raw['chapterId'] === 'string' ? raw['chapterId'].trim() : '';
  const subjectId =
    typeof raw['subjectId'] === 'string' && raw['subjectId'].trim()
      ? (raw['subjectId'].trim() as NotionProgress['subjectId'])
      : 'maths';
  const rawTier = parseStrictFiniteNumber(raw['currentTier']);
  const tierInt = rawTier !== null && rawTier >= 1 ? Math.trunc(rawTier) : 1;
  const currentTier = (tierInt > 4 ? 4 : tierInt) as 1 | 2 | 3 | 4;
  const rawMastery = parseStrictFiniteNumber(raw['masteryScore']);
  const masteryScore = rawMastery !== null ? Math.max(0, Math.min(100, rawMastery)) : 0;
  const lastSeenDate = normalizeIsoDay(
    typeof raw['lastSeenDate'] === 'string' ? raw['lastSeenDate'].trim().slice(0, 10) : '',
  );
  return {
    notionId,
    chapterId,
    subjectId,
    seen: Boolean(raw['seen']),
    attempts: normalizeNonNegInt(raw['attempts']),
    correct: normalizeNonNegInt(raw['correct']),
    currentTier,
    masteryScore,
    ...(lastSeenDate ? { lastSeenDate } : {}),
    updatedAt: normalizeNonNegInt(raw['updatedAt']),
  };
}

export function normalizeExamPlan(raw: unknown): ExamPlan | null {
  if (!isPlainRecord(raw)) return null;
  const id = typeof raw['id'] === 'string' ? raw['id'].trim() : '';
  if (!id || FORBIDDEN_KEYS.has(id)) return null;
  const examDate = normalizeIsoDay(
    typeof raw['examDate'] === 'string' ? raw['examDate'].trim().slice(0, 10) : '',
  );
  if (!examDate) return null;
  const subjectId =
    typeof raw['subjectId'] === 'string' && raw['subjectId'].trim()
      ? (raw['subjectId'].trim() as ExamPlan['subjectId'])
      : 'maths';
  const title = typeof raw['title'] === 'string' ? raw['title'] : '';
  const chapterIds = Array.isArray(raw['chapterIds'])
    ? raw['chapterIds'].filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
    : [];
  return {
    id,
    subjectId,
    title,
    examDate,
    chapterIds,
    ...(typeof raw['notes'] === 'string' ? { notes: raw['notes'] } : {}),
    ...(typeof raw['archived'] === 'boolean' ? { archived: raw['archived'] } : {}),
    createdAt: normalizeNonNegInt(raw['createdAt']),
    updatedAt: normalizeNonNegInt(raw['updatedAt']),
  };
}

function normalizeLangSrsCard(raw: unknown): LangSrsCard | null {
  if (!isPlainRecord(raw)) return null;
  const rawBox = raw['box'] ?? raw['srsBox'];
  const parsedBox = parseStrictFiniteNumber(rawBox);
  const box = parsedBox !== null ? Math.max(1, Math.min(5, Math.trunc(parsedBox))) : 1;
  return {
    box,
    nextReview: normalizeIsoDay(raw['nextReview']),
    ok: normalizeNonNegInt(raw['ok']),
    ko: normalizeNonNegInt(raw['ko']),
    lastReview: normalizeIsoDay(raw['lastReview']),
  };
}

function normalizeLangGrammarStat(raw: unknown): LangGrammarStat | null {
  if (!isPlainRecord(raw)) return null;
  const ok = normalizeNonNegInt(raw['ok']);
  const ko = normalizeNonNegInt(raw['ko']);
  const total = ok + ko;
  let score = 0;
  if (total > 0) {
    score = Math.round((ok / total) * 100);
  } else {
    const parsedScore = parseStrictFiniteNumber(raw['score']);
    if (parsedScore !== null) {
      score = Math.max(0, Math.min(100, Math.round(parsedScore)));
    }
  }
  return { ok, ko, score };
}

function normalizeLangConjStat(raw: unknown): LangConjStat | null {
  if (!isPlainRecord(raw)) return null;
  const ok = normalizeNonNegInt(raw['ok']);
  const ko = normalizeNonNegInt(raw['ko']);
  const lastKo = normalizeIsoDay(raw['lastKo']);
  return lastKo ? { ok, ko, lastKo } : { ok, ko };
}

function normalizeRecord<T>(
  raw: unknown,
  normalizeItem: (value: unknown) => T | null,
): Record<string, T> {
  const out: Record<string, T> = {};
  if (!isPlainRecord(raw)) return out;
  for (const [key, value] of Object.entries(raw)) {
    if (!key || FORBIDDEN_KEYS.has(key)) continue;
    const normalized = normalizeItem(value);
    if (normalized !== null) {
      out[key] = normalized;
    }
  }
  return out;
}

export function createEmptyLangSRS(): LangSRSState {
  return {
    enIrr: {},
    vocab: {
      en: {},
      es: {},
    },
    grammar: {},
  };
}

export function createEmptyLangStats(): LangStatsState {
  return {
    conj: {
      fr: {},
      es: {},
    },
  };
}

export function normalizeLangSRS(raw: unknown): LangSRSState {
  if (!isPlainRecord(raw)) return createEmptyLangSRS();
  const rawVocab = isPlainRecord(raw['vocab']) ? raw['vocab'] : undefined;
  return {
    enIrr: normalizeRecord(raw['enIrr'], normalizeLangSrsCard),
    vocab: {
      en: normalizeRecord(rawVocab?.['en'], normalizeLangSrsCard),
      es: normalizeRecord(rawVocab?.['es'], normalizeLangSrsCard),
    },
    grammar: normalizeRecord(raw['grammar'], normalizeLangGrammarStat),
  };
}

function normalizeGradeLevel(raw: unknown): GradeLevel {
  return raw === '6e' || raw === '5e' || raw === '4e' || raw === '3e' ? raw : '4e';
}

function normalizeCustomVocabItem(raw: unknown, fallbackTheme: string): VocabItem | null {
  if (!isPlainRecord(raw)) return null;
  const id = typeof raw['id'] === 'string' ? raw['id'].trim() : '';
  const fr = typeof raw['fr'] === 'string' ? raw['fr'].trim() : '';
  const target = typeof raw['target'] === 'string' ? raw['target'].trim() : '';
  if (!id || FORBIDDEN_KEYS.has(id) || !fr || !target) return null;
  return {
    id,
    fr,
    target,
    example: typeof raw['example'] === 'string' ? raw['example'].trim() : '',
    theme: typeof raw['theme'] === 'string' && raw['theme'].trim() ? raw['theme'].trim() : fallbackTheme,
    level: normalizeGradeLevel(raw['level']),
    pos: typeof raw['pos'] === 'string' && raw['pos'].trim() ? raw['pos'].trim() : 'expression',
  };
}

function normalizeCustomVocabLists(raw: unknown): CustomVocabList[] {
  if (!Array.isArray(raw)) return [];
  const byId = new Map<string, CustomVocabList>();
  for (const entry of raw) {
    if (!isPlainRecord(entry)) continue;
    const id = typeof entry['id'] === 'string' ? entry['id'].trim() : '';
    const lang = entry['lang'] === 'es' ? 'es' : entry['lang'] === 'en' ? 'en' : null;
    const title = typeof entry['title'] === 'string' ? entry['title'].trim() : '';
    if (!id || FORBIDDEN_KEYS.has(id) || !lang || !title) continue;
    const rawItems = Array.isArray(entry['items']) ? entry['items'] : [];
    const themeSlug = `custom:${id}`;
    const items = rawItems
      .map((it) => normalizeCustomVocabItem(it, themeSlug))
      .filter((it): it is VocabItem => it !== null);
    if (items.length === 0) continue;
    const candidate: CustomVocabList = {
      id,
      lang,
      title,
      source: entry['source'] === 'ai' ? 'ai' : 'manual',
      items,
      createdAt: normalizeNonNegInt(entry['createdAt']),
      updatedAt: normalizeNonNegInt(entry['updatedAt']),
    };
    const prev = byId.get(id);
    if (!prev || candidate.updatedAt >= prev.updatedAt) {
      byId.set(id, candidate);
    }
  }
  return Array.from(byId.values());
}

function normalizeCustomAudioDrills(raw: unknown): AudioDrill[] {
  if (!Array.isArray(raw)) return [];
  const byId = new Map<string, AudioDrill>();
  for (const entry of raw) {
    if (!isPlainRecord(entry)) continue;
    const id = typeof entry['id'] === 'string' ? entry['id'].trim() : '';
    const lang = entry['lang'] === 'es' ? 'es' : entry['lang'] === 'en' ? 'en' : null;
    const title = typeof entry['title'] === 'string' ? entry['title'].trim() : '';
    const transcript = typeof entry['transcript'] === 'string' ? entry['transcript'].trim() : '';
    if (!id || FORBIDDEN_KEYS.has(id) || !lang || !title || !transcript) continue;
    const rawQs = Array.isArray(entry['questions']) ? entry['questions'] : [];
    const questions = rawQs
      .filter(isPlainRecord)
      .map((q) => {
        const o = Array.isArray(q['o']) ? q['o'].map((s) => String(s ?? '').trim()).filter(Boolean) : [];
        const aRaw = Number(q['a']);
        const a = Number.isInteger(aRaw) && aRaw >= 0 && aRaw < o.length ? aRaw : 0;
        return {
          q: typeof q['q'] === 'string' ? q['q'].trim() : '',
          o,
          a,
          x: typeof q['x'] === 'string' ? q['x'].trim() : '',
        };
      })
      .filter((q) => q.q.length > 0 && q.o.length >= 2);
    if (questions.length === 0) continue;
    byId.set(id, {
      id,
      lang,
      level: normalizeGradeLevel(entry['level']),
      title,
      transcript,
      ipaHint: typeof entry['ipaHint'] === 'string' ? entry['ipaHint'].trim() : '',
      questions,
    });
  }
  return Array.from(byId.values());
}

function normalizeCustomWritingPrompts(raw: unknown): WritingPromptItem[] {
  if (!Array.isArray(raw)) return [];
  const byId = new Map<string, WritingPromptItem>();
  for (const entry of raw) {
    if (!isPlainRecord(entry)) continue;
    const id = typeof entry['id'] === 'string' ? entry['id'].trim() : '';
    const lang =
      entry['lang'] === 'fr' || entry['lang'] === 'en' || entry['lang'] === 'es'
        ? entry['lang']
        : null;
    const title = typeof entry['title'] === 'string' ? entry['title'].trim() : '';
    const prompt = typeof entry['prompt'] === 'string' ? entry['prompt'].trim() : '';
    const model = typeof entry['model'] === 'string' ? entry['model'].trim() : '';
    if (!id || FORBIDDEN_KEYS.has(id) || !lang || !title || !prompt) continue;
    const src = isPlainRecord(entry['source']) ? entry['source'] : {};
    const rawQs = Array.isArray(entry['comprehensionQs']) ? entry['comprehensionQs'] : [];
    const comprehensionQs = rawQs
      .filter(isPlainRecord)
      .map((q) => {
        const o = Array.isArray(q['o']) ? q['o'].map((s) => String(s ?? '').trim()).filter(Boolean) : [];
        const aRaw = Number(q['a']);
        const a = Number.isInteger(aRaw) && aRaw >= 0 && aRaw < o.length ? aRaw : 0;
        return {
          q: typeof q['q'] === 'string' ? q['q'].trim() : '',
          o,
          a,
          x: typeof q['x'] === 'string' ? q['x'].trim() : '',
        };
      })
      .filter((q) => q.q.length > 0 && q.o.length >= 2);
    const rawRubric = Array.isArray(entry['rubric']) ? entry['rubric'] : [];
    const rubric = rawRubric
      .filter(isPlainRecord)
      .map((r) => ({
        label: typeof r['label'] === 'string' ? r['label'].trim() : 'Critère',
        max: Math.max(1, Math.min(10, normalizeNonNegInt(r['max']) || 4)),
        detail: typeof r['detail'] === 'string' ? r['detail'].trim() : '',
      }));
    byId.set(id, {
      id,
      lang,
      level: normalizeGradeLevel(entry['level']),
      title,
      source: {
        author: typeof src['author'] === 'string' ? src['author'].trim() : 'Sujet IA sur mesure',
        title: typeof src['title'] === 'string' ? src['title'].trim() : title,
        reference: typeof src['reference'] === 'string' ? src['reference'].trim() : 'Atelier Langues',
        lines: Array.isArray(src['lines'])
          ? src['lines'].map((l) => String(l ?? '').trim()).filter(Boolean)
          : [],
      },
      comprehensionQs,
      prompt,
      minWords: Math.max(30, normalizeNonNegInt(entry['minWords']) || 80),
      maxWords: Math.max(60, normalizeNonNegInt(entry['maxWords']) || 140),
      suggestedConnectorFns: Array.isArray(entry['suggestedConnectorFns'])
        ? entry['suggestedConnectorFns'].map((s) => String(s ?? '').trim()).filter(Boolean)
        : ['intro', 'add', 'oppose', 'conclude'],
      model,
      analysis: Array.isArray(entry['analysis'])
        ? entry['analysis'].map((s) => String(s ?? '').trim()).filter(Boolean)
        : [],
      errors: Array.isArray(entry['errors'])
        ? entry['errors'].map((s) => String(s ?? '').trim()).filter(Boolean)
        : [],
      rubric:
        rubric.length > 0
          ? rubric
          : [
              { label: 'Respect de la consigne', max: 5, detail: '' },
              { label: 'Grammaire & temps', max: 5, detail: '' },
              { label: 'Vocabulaire', max: 5, detail: '' },
              { label: 'Cohérence & connecteurs', max: 5, detail: '' },
            ],
    });
  }
  return Array.from(byId.values());
}

export function normalizeLangStats(raw: unknown): LangStatsState {
  if (!isPlainRecord(raw)) return createEmptyLangStats();
  const rawConj = isPlainRecord(raw['conj']) ? raw['conj'] : undefined;
  const customVocabLists = normalizeCustomVocabLists(raw['customVocabLists']);
  const customAudioDrills = normalizeCustomAudioDrills(raw['customAudioDrills']);
  const customWritingPrompts = normalizeCustomWritingPrompts(raw['customWritingPrompts']);
  return {
    conj: {
      fr: normalizeRecord(rawConj?.['fr'], normalizeLangConjStat),
      es: normalizeRecord(rawConj?.['es'], normalizeLangConjStat),
    },
    ...(customVocabLists.length > 0 ? { customVocabLists } : {}),
    ...(customAudioDrills.length > 0 ? { customAudioDrills } : {}),
    ...(customWritingPrompts.length > 0 ? { customWritingPrompts } : {}),
  };
}

export function normalizeStudyPace(value: unknown): StudyPace {
  return value === 'fast' ? 'fast' : 'standard';
}

export function normalizeSessionDuration(value: unknown): SessionDurationMinutes {
  const n = parseStrictFiniteNumber(value);
  if (n === 15 || n === 25 || n === 35) return n;
  return 25;
}

export function normalizeChapterStatusMap(
  raw: unknown,
): Record<string, ChapterClassStatus> {
  if (!isPlainRecord(raw)) return {};
  const out: Record<string, ChapterClassStatus> = {};
  for (const [k, v] of Object.entries(raw)) {
    const key = k.trim();
    if (!key || FORBIDDEN_KEYS.has(key)) continue;
    if (v === 'done' || v === 'current' || v === 'upcoming') {
      out[key] = v;
    }
  }
  return out;
}

/**
 * Legacy composite chapter IDs that were split into focused chapters in 4e.
 * Used during migration so planned exams and chapter status stay consistent.
 */
export const CHAPTER_SPLIT_MAP: Readonly<Record<string, readonly string[]>> = {
  m_rel: ['m_rel', 'm_frac'],
  m_lit: ['m_lit', 'm_eq'],
  m_stat: ['m_stat', 'm_proba'],
};

const NOTION_TO_SPLIT_CHAPTER: Readonly<Record<string, string>> = {
  'm.4.frac_ops': 'm_frac',
  'm.4.lit_eq': 'm_eq',
  'm.4.lit_prob': 'm_eq',
  'm.4.proba_base': 'm_proba',
};

/**
 * Transparently migrates saved progress (notions & chapterStatus) for chapters
 * split out of composite legacy chapters (m_rel -> m_frac, m_lit -> m_eq, m_stat -> m_proba).
 */
export function migrateSplitChaptersInDb(db: AppDatabase): AppDatabase {
  for (const [notionId, prog] of Object.entries(db.notions ?? {})) {
    const targetCh = NOTION_TO_SPLIT_CHAPTER[notionId];
    if (targetCh && prog && prog.chapterId !== targetCh) {
      prog.chapterId = targetCh;
    }
  }
  const statusMap = db.settings?.chapterStatus;
  if (statusMap) {
    for (const [oldId, targets] of Object.entries(CHAPTER_SPLIT_MAP)) {
      const st = statusMap[oldId];
      if (!st) continue;
      for (const siblingId of targets) {
        if (!statusMap[siblingId]) {
          statusMap[siblingId] = st;
        }
      }
    }
  }
  return db;
}

function normalizeScore20(value: unknown): number {
  const n = parseStrictFiniteNumber(value);
  if (n === null) return 0;
  const clamped = Math.max(0, Math.min(20, n));
  const rounded = Math.round(clamped * 10) / 10;
  return rounded === 0 ? 0 : rounded;
}

function normalizeNonNegFloat(value: unknown): number {
  const n = parseStrictFiniteNumber(value);
  if (n === null) return 0;
  const clamped = Math.max(0, n);
  return clamped === 0 ? 0 : clamped;
}

function compareCodeUnits(a: string, b: string): number {
  if (a === b) return 0;
  return a > b ? 1 : -1;
}

function compareControleBlancWinner(a: ControleBlancResult, b: ControleBlancResult): number {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt - b.updatedAt;
  if (a.score20 !== b.score20) return a.score20 - b.score20;
  if (a.earned !== b.earned) return a.earned - b.earned;
  if (a.total !== b.total) return a.total - b.total;
  const dateCmp = compareCodeUnits(a.date, b.date);
  if (dateCmp !== 0) return dateCmp;
  const dstCmp = compareCodeUnits(a.dstId, b.dstId);
  if (dstCmp !== 0) return dstCmp;
  const chCmp = compareCodeUnits(a.chapterId, b.chapterId);
  if (chCmp !== 0) return chCmp;
  const subCmp = compareCodeUnits(a.subjectId, b.subjectId);
  if (subCmp !== 0) return subCmp;
  return compareCodeUnits(a.title, b.title);
}

export function normalizeControleBlancResults(raw: unknown): ControleBlancResult[] {
  if (!Array.isArray(raw)) return [];
  const byId = new Map<string, ControleBlancResult>();
  for (const entry of raw) {
    if (!isPlainRecord(entry)) continue;
    const id = typeof entry['id'] === 'string' ? entry['id'].trim() : '';
    if (!id || FORBIDDEN_KEYS.has(id)) continue;
    const dstId = typeof entry['dstId'] === 'string' ? entry['dstId'].trim() : '';
    if (!dstId || FORBIDDEN_KEYS.has(dstId)) continue;
    const chapterId = typeof entry['chapterId'] === 'string' ? entry['chapterId'].trim() : '';
    const subjectId = typeof entry['subjectId'] === 'string' ? entry['subjectId'].trim() : '';
    const title = typeof entry['title'] === 'string' ? entry['title'].trim() : '';
    const date = normalizeIsoDay(entry['date']);
    const score20 = normalizeScore20(entry['score20']);
    const total = normalizeNonNegFloat(entry['total']);
    const rawEarned = normalizeNonNegFloat(entry['earned']);
    const clampedEarned = total > 0 ? Math.min(total, rawEarned) : rawEarned;
    const earned = clampedEarned === 0 ? 0 : clampedEarned;
    const updatedAt = normalizeNonNegInt(entry['updatedAt']);

    const cand: ControleBlancResult = {
      id,
      dstId,
      chapterId,
      subjectId,
      title,
      date,
      score20,
      earned,
      total,
      updatedAt,
    };

    const prev = byId.get(id);
    if (!prev || compareControleBlancWinner(cand, prev) > 0) {
      byId.set(id, cand);
    }
  }

  return [...byId.values()].sort((a, b) => {
    if (a.updatedAt !== b.updatedAt) return a.updatedAt - b.updatedAt;
    const dateCmp = compareCodeUnits(a.date, b.date);
    if (dateCmp !== 0) return dateCmp;
    return compareCodeUnits(a.id, b.id);
  });
}

export function createEmptyDatabase(now = Date.now()): AppDatabase {
  return {
    deviceId: makeDeviceId(),
    profile: {
      id: 'student_default',
      displayName: 'Élève 4e',
      grade: '4e',
      createdAt: now,
      updatedAt: now,
    },
    settings: {
      theme: 'light',
      hasNotebook: true,
      dailyReviewCap: 12,
      speechRate: 1.0,
      studyPace: 'standard',
      sessionDurationMinutes: 25,
      chapterStatus: {},
      ai: createDefaultAiConfig(now),
      updatedAt: now,
    },
    streak: {
      current: 0,
      best: 0,
      graceDaysUsedThisWeek: 0,
      updatedAt: now,
    },
    fsrs: {},
    notions: {},
    exams: {},
    sessions: [],
    calibrations: [],
    packs: [],
    controleBlancResults: [],
    langSRS: createEmptyLangSRS(),
    langStats: createEmptyLangStats(),
  };
}

/**
 * Deterministic SHA-256-like (or WebCrypto SHA-256) PIN hash for optional 4-digit Parent PIN.
 * Pure synchronous fallback hash if SubtleCrypto unavailable so PIN works identically in HTTP & offline tests.
 */
export function hashPin(pin: string): string {
  const clean = pin.trim();
  const salted = `cap4e_pin_v1::${clean}::salt`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < salted.length; i += 1) {
    const ch = salted.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 = Math.imul(h2 ^ ch, 0x85ebca6b);
    h2 = (h2 << 13) | (h2 >>> 19);
  }
  return `pin1:${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function verifyPin(pin: string, expectedHash?: string): boolean {
  if (!expectedHash) return true;
  return hashPin(pin) === expectedHash;
}

// ---------------------------------------------------------------------------
// IndexedDB Driver with Graceful In-Memory Fallback
// ---------------------------------------------------------------------------

let memoryFallbackDb: AppDatabase | null = null;

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of STORE_NAMES) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: 'key' });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

function getAllFromStore<T>(
  tx: IDBTransaction,
  storeName: (typeof STORE_NAMES)[number],
): Promise<{ key: string; value: T }[]> {
  return new Promise((resolve, reject) => {
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result as { key: string; value: T }[]) || []);
    req.onerror = () => reject(req.error ?? new Error(`Failed reading store ${storeName}`));
  });
}

function replaceStoreEntries<T>(
  tx: IDBTransaction,
  storeName: (typeof STORE_NAMES)[number],
  entries: { key: string; value: T }[],
): void {
  const store = tx.objectStore(storeName);
  store.clear();
  for (const entry of entries) {
    store.put(entry);
  }
}

export function normalizeUserSettings(raw: unknown, fallback: UserSettings): UserSettings {
  if (!isPlainRecord(raw)) {
    return {
      ...fallback,
      ai: { ...fallback.ai },
    };
  }
  const rawAi = isPlainRecord(raw['ai']) ? raw['ai'] : null;
  const rawCap = parseStrictFiniteNumber(raw['dailyReviewCap']);
  const rawSpeech = parseStrictFiniteNumber(raw['speechRate']);
  const rawUpdatedAt = parseStrictFiniteNumber(raw['updatedAt']);
  const provider = rawAi?.['provider'];
  const safeProvider: UserSettings['ai']['provider'] =
    provider === 'gemini' ||
    provider === 'openai_compatible' ||
    provider === 'ollama' ||
    provider === 'none'
      ? provider
      : fallback.ai.provider;
  const rawAiUpdatedAt = rawAi ? parseStrictFiniteNumber(rawAi['updatedAt']) : null;
  const rawAiQuota = rawAi ? parseStrictFiniteNumber(rawAi['dailyQuota']) : null;
  const rawFeatures = rawAi && isPlainRecord(rawAi['features']) ? rawAi['features'] : null;
  const fallbackFeatures = fallback.ai.features ?? {
    tutor: true,
    languages: true,
    dynamicExercises: true,
  };
  const safeStudyPace: StudyPace =
    raw['studyPace'] === 'fast' || raw['studyPace'] === 'standard'
      ? raw['studyPace']
      : normalizeStudyPace(fallback.studyPace);
  const safeDuration: SessionDurationMinutes = Object.hasOwn(raw, 'sessionDurationMinutes')
    ? normalizeSessionDuration(raw['sessionDurationMinutes'])
    : normalizeSessionDuration(fallback.sessionDurationMinutes);
  const safeChapterStatus: Record<string, ChapterClassStatus> = Object.hasOwn(raw, 'chapterStatus')
    ? normalizeChapterStatusMap(raw['chapterStatus'])
    : normalizeChapterStatusMap(fallback.chapterStatus);
  return {
    theme: normalizeTheme(raw['theme'], fallback.theme),
    hasNotebook:
      typeof raw['hasNotebook'] === 'boolean' ? raw['hasNotebook'] : fallback.hasNotebook,
    dailyReviewCap:
      rawCap !== null && rawCap >= 1
        ? Math.min(100, Math.trunc(rawCap))
        : fallback.dailyReviewCap,
    speechRate:
      rawSpeech !== null && rawSpeech > 0
        ? Math.max(0.5, Math.min(2, rawSpeech))
        : fallback.speechRate,
    studyPace: safeStudyPace,
    sessionDurationMinutes: safeDuration,
    chapterStatus: safeChapterStatus,
    ...(typeof raw['parentPinHash'] === 'string' && raw['parentPinHash']
      ? { parentPinHash: raw['parentPinHash'] }
      : {}),
    ai: {
      enabled: typeof rawAi?.['enabled'] === 'boolean' ? rawAi['enabled'] : fallback.ai.enabled,
      provider: safeProvider,
      endpoint:
        typeof rawAi?.['endpoint'] === 'string' ? rawAi['endpoint'] : fallback.ai.endpoint,
      model: typeof rawAi?.['model'] === 'string' ? rawAi['model'] : fallback.ai.model,
      apiKey:
        typeof rawAi?.['apiKey'] === 'string' ? rawAi['apiKey'] : (fallback.ai.apiKey ?? ''),
      features: {
        tutor:
          typeof rawFeatures?.['tutor'] === 'boolean'
            ? rawFeatures['tutor']
            : fallbackFeatures.tutor,
        languages:
          typeof rawFeatures?.['languages'] === 'boolean'
            ? rawFeatures['languages']
            : fallbackFeatures.languages,
        dynamicExercises:
          typeof rawFeatures?.['dynamicExercises'] === 'boolean'
            ? rawFeatures['dynamicExercises']
            : fallbackFeatures.dynamicExercises,
      },
      dailyQuota:
        rawAiQuota !== null && rawAiQuota >= 5
          ? Math.min(500, Math.trunc(rawAiQuota))
          : (fallback.ai.dailyQuota ?? 60),
      updatedAt:
        rawAiUpdatedAt !== null && rawAiUpdatedAt >= 0
          ? Math.trunc(rawAiUpdatedAt)
          : fallback.ai.updatedAt,
    },
    updatedAt:
      rawUpdatedAt !== null && rawUpdatedAt >= 0
        ? Math.trunc(rawUpdatedAt)
        : fallback.updatedAt,
  };
}

interface PendingSettingsPatch {
  theme?: UserSettings['theme'];
  hasNotebook?: boolean;
  dailyReviewCap?: number;
  speechRate?: number;
  studyPace?: StudyPace;
  sessionDurationMinutes?: SessionDurationMinutes;
  chapterStatus?: Record<string, ChapterClassStatus>;
  parentPinHash?: string | null;
  ai?: Partial<UserSettings['ai']>;
}

type PendingSettingsJournal =
  | { mode: 'full'; settings: UserSettings; updatedAt: number }
  | { mode: 'patch'; patch: PendingSettingsPatch; updatedAt: number };

function sanitizePendingSettingsPatch(raw: Record<string, unknown>): PendingSettingsPatch {
  const out: PendingSettingsPatch = {};
  if (Object.hasOwn(raw, 'theme')) {
    const t = raw['theme'];
    if (t === 'light' || t === 'dark' || t === 'system') {
      out.theme = t;
    }
  }
  if (Object.hasOwn(raw, 'hasNotebook') && typeof raw['hasNotebook'] === 'boolean') {
    out.hasNotebook = raw['hasNotebook'];
  }
  if (Object.hasOwn(raw, 'dailyReviewCap')) {
    const rawCap = parseStrictFiniteNumber(raw['dailyReviewCap']);
    if (rawCap !== null && rawCap >= 1) {
      out.dailyReviewCap = Math.min(100, Math.trunc(rawCap));
    }
  }
  if (Object.hasOwn(raw, 'speechRate')) {
    const rawSpeech = parseStrictFiniteNumber(raw['speechRate']);
    if (rawSpeech !== null && rawSpeech > 0) {
      out.speechRate = Math.max(0.5, Math.min(2, rawSpeech));
    }
  }
  if (Object.hasOwn(raw, 'studyPace')) {
    const p = raw['studyPace'];
    if (p === 'fast' || p === 'standard') {
      out.studyPace = p;
    }
  }
  if (Object.hasOwn(raw, 'sessionDurationMinutes')) {
    const d = parseStrictFiniteNumber(raw['sessionDurationMinutes']);
    if (d === 15 || d === 25 || d === 35) {
      out.sessionDurationMinutes = d;
    }
  }
  if (Object.hasOwn(raw, 'chapterStatus') && isPlainRecord(raw['chapterStatus'])) {
    out.chapterStatus = normalizeChapterStatusMap(raw['chapterStatus']);
  }
  if (Object.hasOwn(raw, 'parentPinHash')) {
    const pin = raw['parentPinHash'];
    if (typeof pin === 'string' && pin) {
      out.parentPinHash = pin;
    } else if (pin === undefined || pin === null || pin === '') {
      out.parentPinHash = null;
    }
  }
  if (Object.hasOwn(raw, 'ai') && isPlainRecord(raw['ai'])) {
    const rawAi = raw['ai'];
    const aiPatch: Partial<UserSettings['ai']> = {};
    if (Object.hasOwn(rawAi, 'enabled') && typeof rawAi['enabled'] === 'boolean') {
      aiPatch.enabled = rawAi['enabled'];
    }
    if (Object.hasOwn(rawAi, 'provider')) {
      const prov = rawAi['provider'];
      if (
        prov === 'gemini' ||
        prov === 'openai_compatible' ||
        prov === 'ollama' ||
        prov === 'none'
      ) {
        aiPatch.provider = prov;
      }
    }
    if (Object.hasOwn(rawAi, 'endpoint') && typeof rawAi['endpoint'] === 'string') {
      aiPatch.endpoint = rawAi['endpoint'];
    }
    if (Object.hasOwn(rawAi, 'model') && typeof rawAi['model'] === 'string') {
      aiPatch.model = rawAi['model'];
    }
    if (Object.hasOwn(rawAi, 'apiKey') && typeof rawAi['apiKey'] === 'string') {
      aiPatch.apiKey = rawAi['apiKey'];
    }
    if (Object.hasOwn(rawAi, 'dailyQuota')) {
      const q = parseStrictFiniteNumber(rawAi['dailyQuota']);
      if (q !== null && q >= 5) {
        aiPatch.dailyQuota = Math.min(500, Math.trunc(q));
      }
    }
    if (Object.hasOwn(rawAi, 'features') && isPlainRecord(rawAi['features'])) {
      const f = rawAi['features'];
      aiPatch.features = {
        tutor: typeof f['tutor'] === 'boolean' ? f['tutor'] : true,
        languages: typeof f['languages'] === 'boolean' ? f['languages'] : true,
        dynamicExercises: typeof f['dynamicExercises'] === 'boolean' ? f['dynamicExercises'] : true,
      };
    }
    if (Object.hasOwn(rawAi, 'updatedAt')) {
      const aiTs = parseStrictFiniteNumber(rawAi['updatedAt']);
      if (aiTs !== null && aiTs >= 0) {
        aiPatch.updatedAt = Math.trunc(aiTs);
      }
    }
    if (Object.keys(aiPatch).length > 0) {
      out.ai = aiPatch;
    }
  }
  return out;
}

function applyPendingSettingsPatch(
  baseSettings: UserSettings,
  patch: PendingSettingsPatch,
  updatedAt: number,
): UserSettings {
  const merged: Record<string, unknown> = {
    ...baseSettings,
    ai: patch.ai ? { ...baseSettings.ai, ...patch.ai } : { ...baseSettings.ai },
    updatedAt,
  };
  if (Object.hasOwn(patch, 'theme') && patch.theme !== undefined) {
    merged['theme'] = patch.theme;
  }
  if (Object.hasOwn(patch, 'hasNotebook') && patch.hasNotebook !== undefined) {
    merged['hasNotebook'] = patch.hasNotebook;
  }
  if (Object.hasOwn(patch, 'dailyReviewCap') && patch.dailyReviewCap !== undefined) {
    merged['dailyReviewCap'] = patch.dailyReviewCap;
  }
  if (Object.hasOwn(patch, 'speechRate') && patch.speechRate !== undefined) {
    merged['speechRate'] = patch.speechRate;
  }
  if (Object.hasOwn(patch, 'studyPace') && patch.studyPace !== undefined) {
    merged['studyPace'] = patch.studyPace;
  }
  if (Object.hasOwn(patch, 'sessionDurationMinutes') && patch.sessionDurationMinutes !== undefined) {
    merged['sessionDurationMinutes'] = patch.sessionDurationMinutes;
  }
  if (Object.hasOwn(patch, 'chapterStatus') && patch.chapterStatus !== undefined) {
    merged['chapterStatus'] = {
      ...(baseSettings.chapterStatus ?? {}),
      ...patch.chapterStatus,
    };
  }
  if (Object.hasOwn(patch, 'parentPinHash')) {
    if (typeof patch.parentPinHash === 'string' && patch.parentPinHash) {
      merged['parentPinHash'] = patch.parentPinHash;
    } else {
      delete merged['parentPinHash'];
    }
  }
  return normalizeUserSettings(merged, baseSettings);
}

function applyPendingSettingsJournal(
  baseSettings: UserSettings,
  journal: PendingSettingsJournal,
): UserSettings {
  if (journal.mode === 'patch') {
    return applyPendingSettingsPatch(baseSettings, journal.patch, journal.updatedAt);
  }
  const defaults = createEmptyDatabase(journal.updatedAt).settings;
  return normalizeUserSettings(journal.settings, defaults);
}

function readPendingSettingsJournal(): PendingSettingsJournal | null {
  try {
    if (typeof localStorage === 'undefined' || localStorage === null) return null;
    const raw = localStorage.getItem(PENDING_SETTINGS_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainRecord(parsed)) return null;
    const ts = parseStrictFiniteNumber(parsed['updatedAt']);
    if (ts === null || ts <= 0) return null;
    const updatedAt = Math.trunc(ts);

    if (parsed['mode'] === 'patch' && isPlainRecord(parsed['patch'])) {
      return {
        mode: 'patch',
        patch: sanitizePendingSettingsPatch(parsed['patch']),
        updatedAt,
      };
    }

    if (parsed['mode'] === 'full' && isPlainRecord(parsed['settings'])) {
      const defaults = createEmptyDatabase(updatedAt).settings;
      return {
        mode: 'full',
        settings: normalizeUserSettings({ ...parsed['settings'], updatedAt }, defaults),
        updatedAt,
      };
    }

    // Legacy / raw localStorage format (without explicit `mode`)
    const hasFullSnapshotShape =
      Object.hasOwn(parsed, 'theme') &&
      Object.hasOwn(parsed, 'hasNotebook') &&
      Object.hasOwn(parsed, 'dailyReviewCap') &&
      Object.hasOwn(parsed, 'speechRate') &&
      Object.hasOwn(parsed, 'ai');
    if (hasFullSnapshotShape) {
      const defaults = createEmptyDatabase(updatedAt).settings;
      return {
        mode: 'full',
        settings: normalizeUserSettings({ ...parsed, updatedAt }, defaults),
        updatedAt,
      };
    }
    return {
      mode: 'patch',
      patch: sanitizePendingSettingsPatch(parsed),
      updatedAt,
    };
  } catch {
    return null;
  }
}

export function stagePendingSettings(settings: UserSettings): void {
  try {
    if (typeof localStorage === 'undefined' || localStorage === null) return;
    const defaults = createEmptyDatabase().settings;
    const sanitized = normalizeUserSettings(settings, defaults);
    const payload: PendingSettingsJournal = {
      mode: 'full',
      settings: sanitized,
      updatedAt: sanitized.updatedAt,
    };
    localStorage.setItem(PENDING_SETTINGS_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or restricted-environment errors
  }
}

export function stagePendingSettingsPatch(
  patch: Partial<UserSettings>,
  updatedAt: number,
): void {
  try {
    if (typeof localStorage === 'undefined' || localStorage === null) return;
    if (!isPlainRecord(patch)) return;
    const safeTs = parseStrictFiniteNumber(updatedAt);
    if (safeTs === null || safeTs <= 0) return;
    const nextTs = Math.trunc(safeTs);
    const sanitizedPatch = sanitizePendingSettingsPatch(patch as Record<string, unknown>);
    const existing = readPendingSettingsJournal();

    if (existing && existing.mode === 'patch') {
      const mergedPatch: PendingSettingsPatch = {
        ...existing.patch,
        ...sanitizedPatch,
        ...(existing.patch.ai || sanitizedPatch.ai
          ? {
              ai: {
                ...(existing.patch.ai ?? {}),
                ...(sanitizedPatch.ai ?? {}),
              },
            }
          : {}),
      };
      const payload: PendingSettingsJournal = {
        mode: 'patch',
        patch: mergedPatch,
        updatedAt: Math.max(existing.updatedAt, nextTs),
      };
      localStorage.setItem(PENDING_SETTINGS_KEY, JSON.stringify(payload));
      return;
    }

    if (existing && existing.mode === 'full') {
      const mergedTs = Math.max(existing.updatedAt, nextTs);
      const mergedFull = applyPendingSettingsPatch(existing.settings, sanitizedPatch, mergedTs);
      const payload: PendingSettingsJournal = {
        mode: 'full',
        settings: mergedFull,
        updatedAt: mergedTs,
      };
      localStorage.setItem(PENDING_SETTINGS_KEY, JSON.stringify(payload));
      return;
    }

    const payload: PendingSettingsJournal = {
      mode: 'patch',
      patch: sanitizedPatch,
      updatedAt: nextTs,
    };
    localStorage.setItem(PENDING_SETTINGS_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or restricted-environment errors
  }
}

export function hasPendingSettingsJournal(): boolean {
  return readPendingSettingsJournal() !== null;
}

function clearPendingSettingsJournal(maxCommittedUpdatedAt?: number): void {
  try {
    if (typeof localStorage === 'undefined' || localStorage === null) return;
    if (maxCommittedUpdatedAt !== undefined) {
      const existing = readPendingSettingsJournal();
      if (existing && existing.updatedAt > maxCommittedUpdatedAt) {
        return;
      }
    }
    localStorage.removeItem(PENDING_SETTINGS_KEY);
  } catch {
    // Ignore restricted-environment errors
  }
}

export async function loadDatabase(): Promise<AppDatabase> {
  if (!hasIndexedDb()) {
    if (!memoryFallbackDb) {
      memoryFallbackDb = createEmptyDatabase();
    }
    return structuredClone(memoryFallbackDb);
  }

  let idb: IDBDatabase | null = null;
  try {
    idb = await openIdb();
    const tx = idb.transaction([...STORE_NAMES], 'readonly');
    const [metaRows, settingsRows, fsrsRows, notionRows, examRows, sessionRows, calibRows, packRows] =
      await Promise.all([
        getAllFromStore<unknown>(tx, 'meta'),
        getAllFromStore<unknown>(tx, 'settings'),
        getAllFromStore<FsrsCardState>(tx, 'fsrs'),
        getAllFromStore<NotionProgress>(tx, 'notions'),
        getAllFromStore<ExamPlan>(tx, 'exams'),
        getAllFromStore<SessionRecord>(tx, 'sessions'),
        getAllFromStore<CalibrationRecord>(tx, 'calibrations'),
        getAllFromStore<UserClassPack>(tx, 'packs'),
      ]);

    const base = createEmptyDatabase();
    const metaMap = new Map(metaRows.map((r) => [r.key, r.value]));
    const settingsMap = new Map(settingsRows.map((r) => [r.key, r.value]));

    if (typeof metaMap.get('deviceId') === 'string') {
      base.deviceId = metaMap.get('deviceId') as string;
    }
    const storedProfile = metaMap.get('profile');
    if (isPlainRecord(storedProfile)) {
      base.profile = { ...base.profile, ...(storedProfile as unknown as Partial<UserProfile>) };
    }
    const storedStreak = metaMap.get('streak');
    if (isPlainRecord(storedStreak)) {
      base.streak = { ...base.streak, ...(storedStreak as unknown as Partial<StreakState>) };
    }
    if (metaMap.has('controleBlancResults')) {
      base.controleBlancResults = normalizeControleBlancResults(
        metaMap.get('controleBlancResults'),
      );
    }
    if (metaMap.has('langSRS')) {
      base.langSRS = normalizeLangSRS(metaMap.get('langSRS'));
    }
    if (metaMap.has('langStats')) {
      base.langStats = normalizeLangStats(metaMap.get('langStats'));
    }

    const storedSettings = settingsMap.get('userSettings');
    let storedSettingsUpdatedAt = 0;
    if (isPlainRecord(storedSettings)) {
      storedSettingsUpdatedAt = normalizeNonNegInt(storedSettings['updatedAt']);
      base.settings = normalizeUserSettings(storedSettings, base.settings);
    }

    const pendingSettings = readPendingSettingsJournal();
    if (pendingSettings) {
      if (pendingSettings.updatedAt > storedSettingsUpdatedAt) {
        base.settings = applyPendingSettingsJournal(base.settings, pendingSettings);
      } else {
        clearPendingSettingsJournal(storedSettingsUpdatedAt);
      }
    }

    for (const row of fsrsRows) {
      if (row && typeof row.key === 'string' && row.key && !FORBIDDEN_KEYS.has(row.key)) {
        const sanitized = normalizeFsrsCardState(row.value);
        if (sanitized) {
          base.fsrs[row.key] = sanitized;
        }
      }
    }
    for (const row of notionRows) {
      if (row && typeof row.key === 'string' && row.key && !FORBIDDEN_KEYS.has(row.key)) {
        const sanitized = normalizeNotionProgress(row.value);
        if (sanitized) {
          base.notions[row.key] = sanitized;
        }
      }
    }
    for (const row of examRows) {
      if (row && typeof row.key === 'string' && row.key && !FORBIDDEN_KEYS.has(row.key)) {
        const sanitized = normalizeExamPlan(row.value);
        if (sanitized) {
          base.exams[row.key] = sanitized;
        }
      }
    }
    base.sessions = sessionRows
      .map((r) => r?.value)
      .filter((v): v is SessionRecord => isIdentifiedRecord<SessionRecord>(v))
      .sort(
        (a, b) =>
          (Number.isFinite(a.startedAt) ? a.startedAt : 0) -
          (Number.isFinite(b.startedAt) ? b.startedAt : 0),
      );
    base.calibrations = calibRows
      .map((r) => r?.value)
      .filter((v): v is CalibrationRecord => isIdentifiedRecord<CalibrationRecord>(v))
      .sort(
        (a, b) =>
          (Number.isFinite(a.timestamp) ? a.timestamp : 0) -
          (Number.isFinite(b.timestamp) ? b.timestamp : 0),
      );
    base.packs = packRows
      .map((r) => normalizeUserClassPack(r?.value))
      .filter((v): v is UserClassPack => v !== null);

    migrateSplitChaptersInDb(base);
    memoryFallbackDb = structuredClone(base);
    return base;
  } catch {
    if (!memoryFallbackDb) {
      memoryFallbackDb = createEmptyDatabase();
    }
    return structuredClone(memoryFallbackDb);
  } finally {
    if (idb) {
      try {
        idb.close();
      } catch {
        // ignore
      }
    }
  }
}

let saveChain: Promise<void> = Promise.resolve();

export function flushPendingSaves(): Promise<void> {
  return saveChain;
}

export async function saveDatabase(data: AppDatabase): Promise<void> {
  const defaults = createEmptyDatabase();
  const normalizedControleBlancResults = normalizeControleBlancResults(data.controleBlancResults);
  const normalizedLangSRS = normalizeLangSRS(data.langSRS);
  const normalizedLangStats = normalizeLangStats(data.langStats);
  const normalizedSettings = normalizeUserSettings(data.settings, defaults.settings);
  const safeFsrs = normalizeRecord(data.fsrs, normalizeFsrsCardState);
  const safeNotions = normalizeRecord(data.notions, normalizeNotionProgress);
  const safeExams = normalizeRecord(data.exams, normalizeExamPlan);
  const safeSessions = Array.isArray(data.sessions)
    ? data.sessions.filter((v): v is SessionRecord => isIdentifiedRecord<SessionRecord>(v))
    : [];
  const safeCalibrations = Array.isArray(data.calibrations)
    ? data.calibrations.filter((v): v is CalibrationRecord =>
        isIdentifiedRecord<CalibrationRecord>(v),
      )
    : [];
  const safePacks = Array.isArray(data.packs)
    ? data.packs
        .map((v) => normalizeUserClassPack(v))
        .filter((v): v is UserClassPack => v !== null)
    : [];
  const snapshot: AppDatabase = structuredClone({
    ...data,
    settings: normalizedSettings,
    fsrs: safeFsrs,
    notions: safeNotions,
    exams: safeExams,
    sessions: safeSessions,
    calibrations: safeCalibrations,
    packs: safePacks,
    controleBlancResults: normalizedControleBlancResults,
    langSRS: normalizedLangSRS,
    langStats: normalizedLangStats,
  });
  memoryFallbackDb = structuredClone(snapshot);
  if (!hasIndexedDb()) {
    clearPendingSettingsJournal(snapshot.settings.updatedAt);
    return;
  }

  // Synchronously persist pending settings before starting the async IDB write so
  // an immediate page reload under I/O contention never drops theme/pace changes.
  stagePendingSettings(snapshot.settings);

  const runWrite = async (): Promise<void> => {
    let idb: IDBDatabase | null = null;
    try {
      idb = await openIdb();
      await new Promise<void>((resolve, reject) => {
        const tx = idb!.transaction([...STORE_NAMES], 'readwrite');
        replaceStoreEntries<unknown>(tx, 'meta', [
          { key: 'deviceId', value: snapshot.deviceId },
          { key: 'profile', value: snapshot.profile },
          { key: 'streak', value: snapshot.streak },
          { key: 'controleBlancResults', value: snapshot.controleBlancResults },
          { key: 'langSRS', value: snapshot.langSRS },
          { key: 'langStats', value: snapshot.langStats },
        ]);
        replaceStoreEntries(tx, 'settings', [{ key: 'userSettings', value: snapshot.settings }]);
        replaceStoreEntries(
          tx,
          'fsrs',
          Object.entries(snapshot.fsrs).map(([key, value]) => ({ key, value })),
        );
        replaceStoreEntries(
          tx,
          'notions',
          Object.entries(snapshot.notions).map(([key, value]) => ({ key, value })),
        );
        replaceStoreEntries(
          tx,
          'exams',
          Object.entries(snapshot.exams).map(([key, value]) => ({ key, value })),
        );
        replaceStoreEntries(
          tx,
          'sessions',
          snapshot.sessions.map((s) => ({ key: s.id, value: s })),
        );
        replaceStoreEntries(
          tx,
          'calibrations',
          snapshot.calibrations.map((c) => ({ key: c.id, value: c })),
        );
        replaceStoreEntries(
          tx,
          'packs',
          snapshot.packs.map((p) => ({ key: p.id, value: p })),
        );
        tx.oncomplete = () => {
          clearPendingSettingsJournal(snapshot.settings.updatedAt);
          resolve();
        };
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'));
      });
    } catch {
      // Keep in-memory fallback silently when IndexedDB is restricted
    } finally {
      if (idb) {
        try {
          idb.close();
        } catch {
          // ignore
        }
      }
    }
  };

  saveChain = saveChain.catch(() => {}).then(runWrite);
  return saveChain;
}

export function resetMemoryFallback(): void {
  memoryFallbackDb = null;
  clearPendingSettingsJournal();
}

export function dbToSyncPayload(db: AppDatabase, now = Date.now()): SyncPayload {
  const defaults = createEmptyDatabase(now);
  const safeSettings = normalizeUserSettings(db?.settings, defaults.settings);
  const safePacks = Array.isArray(db?.packs)
    ? db.packs
        .map((p) => normalizeUserClassPack(p))
        .filter((p): p is UserClassPack => p !== null)
    : [];
  return {
    version: 1,
    exportedAt: now,
    deviceId: typeof db?.deviceId === 'string' && db.deviceId ? db.deviceId : defaults.deviceId,
    profile: isPlainRecord(db?.profile)
      ? { ...defaults.profile, ...structuredClone(db.profile) }
      : defaults.profile,
    settings: {
      ...structuredClone(safeSettings),
      studyPace: normalizeStudyPace(safeSettings.studyPace),
      // Never leak raw API keys in sync codes by default
      ai: { ...safeSettings.ai, apiKey: '' },
    },
    fsrs: isPlainRecord(db?.fsrs) ? structuredClone(db.fsrs) : {},
    notions: isPlainRecord(db?.notions) ? structuredClone(db.notions) : {},
    exams: isPlainRecord(db?.exams) ? structuredClone(db.exams) : {},
    sessions: Array.isArray(db?.sessions) ? structuredClone(db.sessions) : [],
    calibrations: Array.isArray(db?.calibrations) ? structuredClone(db.calibrations) : [],
    streak: isPlainRecord(db?.streak)
      ? { ...defaults.streak, ...structuredClone(db.streak) }
      : defaults.streak,
    packs: structuredClone(safePacks),
    controleBlancResults: structuredClone(normalizeControleBlancResults(db?.controleBlancResults)),
    langSRS: structuredClone(normalizeLangSRS(db?.langSRS)),
    langStats: structuredClone(normalizeLangStats(db?.langStats)),
  };
}
