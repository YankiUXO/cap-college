import type {
  Chapter,
  ExamPlan,
  FsrsCardState,
  NotionProgress,
  SubjectId,
  UserClassPack,
} from '../core/types';
import { sanitizeRichText, plainTitle } from '../core/sanitize';
import { stripDangerousKeys } from './sync';
import type { AppDatabase } from './db';

const VALID_SUBJECTS = new Set<SubjectId>([
  'maths',
  'fr',
  'phys',
  'svt',
  'hg',
  'en',
  'es',
  'tech',
]);

export interface LegacyImportResult {
  ok: boolean;
  sourceFormat: 'v5' | 'v6_v10' | 'cap4e_v1' | 'unknown';
  importedNotions: number;
  importedFsrs: number;
  importedExams: number;
  message: string;
}

export interface PackImportResult {
  ok: boolean;
  status: 'imported' | 'already_integrated' | 'invalid';
  packName: string;
  addedChapters: number;
  skippedBuiltIn: number;
  message: string;
  pack?: UserClassPack;
}

function toSubjectId(raw: unknown): SubjectId {
  const s = String(raw || '').trim().toLowerCase();
  if (VALID_SUBJECTS.has(s as SubjectId)) return s as SubjectId;
  if (s.startsWith('math')) return 'maths';
  if (s.startsWith('fran')) return 'fr';
  if (s.startsWith('phy')) return 'phys';
  if (s.startsWith('hist') || s.startsWith('geo') || s === 'emc') return 'hg';
  if (s.startsWith('ang') || s === 'english') return 'en';
  if (s.startsWith('esp')) return 'es';
  if (s.startsWith('tech')) return 'tech';
  return 'maths';
}

function inferSubjectFromNotionId(notionId: string): SubjectId {
  const p = notionId.split('.')[0]?.toLowerCase() ?? '';
  if (p === 'm') return 'maths';
  if (p === 'f' || p === 'fr') return 'fr';
  if (p === 'p' || p === 'pc' || p === 'phys') return 'phys';
  if (p === 's' || p === 'svt') return 'svt';
  if (p === 'h' || p === 'g' || p === 'hg' || p === 'emc') return 'hg';
  if (p === 'en') return 'en';
  if (p === 'es') return 'es';
  if (p === 't' || p === 'tech') return 'tech';
  return 'maths';
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Safely imports a legacy V5 (`portail4e_v1`) or V6–V10 (`schemaVersion: 6`) progression JSON
 * into the Cap 4e database without prototype pollution or overwriting newer Cap 4e progress.
 */
export function importLegacyProgression(
  db: AppDatabase,
  rawInput: unknown,
  now = Date.now(),
): { db: AppDatabase; result: LegacyImportResult } {
  let obj: unknown = rawInput;
  if (typeof rawInput === 'string') {
    try {
      obj = JSON.parse(rawInput);
    } catch {
      return {
        db,
        result: {
          ok: false,
          sourceFormat: 'unknown',
          importedNotions: 0,
          importedFsrs: 0,
          importedExams: 0,
          message: 'Fichier JSON illisible.',
        },
      };
    }
  }

  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return {
      db,
      result: {
        ok: false,
        sourceFormat: 'unknown',
        importedNotions: 0,
        importedFsrs: 0,
        importedExams: 0,
        message: 'Format de sauvegarde non reconnu.',
      },
    };
  }

  const clean = stripDangerousKeys(obj as Record<string, unknown>);
  // Unwrap wrapper `{ db: ... }` or `{ data: ... }` if exported with metadata envelope
  const payload =
    clean['db'] && typeof clean['db'] === 'object' && !Array.isArray(clean['db'])
      ? (clean['db'] as Record<string, unknown>)
      : clean['data'] && typeof clean['data'] === 'object' && !Array.isArray(clean['data'])
        ? (clean['data'] as Record<string, unknown>)
        : clean;

  const isV6 =
    Number(payload['schemaVersion']) >= 6 ||
    Boolean(payload['mastery']) ||
    Boolean(payload['langSRS']) ||
    Boolean(payload['flashSRS']);
  const isV5 =
    Boolean(payload['dsts']) ||
    Boolean(payload['lessons']) ||
    Boolean(payload['events']) ||
    Boolean(payload['days']);

  if (!isV6 && !isV5) {
    return {
      db,
      result: {
        ok: false,
        sourceFormat: 'unknown',
        importedNotions: 0,
        importedFsrs: 0,
        importedExams: 0,
        message: 'Erreur : format de sauvegarde V5–V10 invalide ou non reconnu.',
      },
    };
  }

  const next = structuredClone(db);
  let importedNotions = 0;
  let importedFsrs = 0;
  let importedExams = 0;
  const today = todayIso();

  // 1. V6–V10 mastery map -> NotionProgress + FSRS seed
  const mastery = payload['mastery'];
  if (mastery && typeof mastery === 'object' && !Array.isArray(mastery)) {
    for (const [notionId, rec] of Object.entries(mastery as Record<string, unknown>)) {
      if (!rec || typeof rec !== 'object') continue;
      const r = rec as Record<string, unknown>;
      const score = Number(r['score'] ?? r['mastery'] ?? 60);
      const attempts = Math.max(1, Number(r['attempts'] ?? r['tries'] ?? 1));
      const correct = Math.round((Math.max(0, Math.min(100, score)) / 100) * attempts);
      const tier = Math.max(1, Math.min(4, Number(r['tier'] ?? 2))) as 1 | 2 | 3 | 4;
      const sid = inferSubjectFromNotionId(notionId);
      const chId = typeof r['chapterId'] === 'string' ? r['chapterId'] : `${sid}_legacy`;

      if (!next.notions[notionId]) {
        next.notions[notionId] = {
          notionId,
          chapterId: chId,
          subjectId: sid,
          seen: true,
          attempts,
          correct,
          currentTier: tier,
          masteryScore: Math.max(0, Math.min(100, Math.round(score))),
          lastSeenDate: typeof r['lastDate'] === 'string' ? r['lastDate'].slice(0, 10) : today,
          updatedAt: now,
        };
        importedNotions += 1;
      }

      if (!next.fsrs[notionId]) {
        const stability = Math.max(1, Math.round((score / 25) * 4));
        next.fsrs[notionId] = {
          id: notionId,
          kind: 'notion',
          stability,
          difficulty: Math.max(1, Math.min(10, 10 - score / 12)),
          elapsedDays: 0,
          scheduledDays: stability,
          reps: attempts,
          lapses: score < 50 ? 1 : 0,
          state: score >= 70 ? 'review' : 'learning',
          dueDate: today,
          lastReviewDate: today,
          overconfidenceCount: 0,
          updatedAt: now,
        };
        importedFsrs += 1;
      }
    }
  }

  // 2. V5 lessons/dsts -> NotionProgress fallback
  const lessons = payload['lessons'];
  if (lessons && typeof lessons === 'object' && !Array.isArray(lessons)) {
    for (const [chId, rec] of Object.entries(lessons as Record<string, unknown>)) {
      if (!rec) continue;
      const notionId = `legacy.${chId}`;
      if (!next.notions[notionId]) {
        next.notions[notionId] = {
          notionId,
          chapterId: chId,
          subjectId: inferSubjectFromNotionId(chId),
          seen: true,
          attempts: 1,
          correct: 1,
          currentTier: 2,
          masteryScore: 65,
          lastSeenDate: today,
          updatedAt: now,
        };
        importedNotions += 1;
      }
    }
  }

  // 3. flashSRS & langSRS -> FSRS vocab/flash records
  for (const key of ['flashSRS', 'langSRS'] as const) {
    const srsObj = payload[key];
    if (!srsObj || typeof srsObj !== 'object' || Array.isArray(srsObj)) continue;
    const flattenEntries = (objMap: Record<string, unknown>, prefix: string) => {
      for (const [k, v] of Object.entries(objMap)) {
        if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
        const r = v as Record<string, unknown>;
        if ('box' in r || 'srsBox' in r || 'due' in r || 'nextDue' in r) {
          const id = `${prefix}:${k}`;
          if (!next.fsrs[id]) {
            const box = Math.max(1, Math.min(5, Number(r['box'] ?? r['srsBox'] ?? 1)));
            const stability = [1, 2, 5, 12, 30][box - 1] ?? 2;
            const due =
              typeof r['due'] === 'string'
                ? r['due'].slice(0, 10)
                : typeof r['nextDue'] === 'string'
                  ? r['nextDue'].slice(0, 10)
                  : today;
            const card: FsrsCardState = {
              id,
              kind: key === 'flashSRS' ? 'flash' : 'vocab',
              stability,
              difficulty: Math.max(2, 7 - box),
              elapsedDays: 0,
              scheduledDays: stability,
              reps: box,
              lapses: 0,
              state: box >= 3 ? 'review' : 'learning',
              dueDate: due,
              overconfidenceCount: 0,
              updatedAt: now,
            };
            next.fsrs[id] = card;
            importedFsrs += 1;
          }
        } else {
          flattenEntries(r, `${prefix}:${k}`);
        }
      }
    };
    flattenEntries(srsObj as Record<string, unknown>, key === 'flashSRS' ? 'flash' : 'vocab');
  }

  // 4. Upcoming exams (`events`)
  if (Array.isArray(payload['events'])) {
    for (const rawEv of payload['events']) {
      if (!rawEv || typeof rawEv !== 'object') continue;
      const ev = rawEv as Record<string, unknown>;
      const rawDate = String(ev['examDate'] || ev['date'] || '').slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) continue;
      const id = String(ev['id'] || `legacy_ev_${importedExams}_${now}`);
      if (next.exams[id]) continue;
      const chIds = Array.isArray(ev['chIds'])
        ? ev['chIds'].map(String).filter(Boolean)
        : typeof ev['chId'] === 'string' && ev['chId']
          ? [ev['chId']]
          : [];
      const plan: ExamPlan = {
        id,
        subjectId: toSubjectId(ev['subjectId'] ?? ev['sid']),
        title: plainTitle(String(ev['label'] || ev['title'] || 'Contrôle importé')),
        examDate: rawDate,
        chapterIds: chIds,
        createdAt: now,
        updatedAt: now,
      };
      next.exams[id] = plan;
      importedExams += 1;
    }
  }

  // 5. Streak
  const rawStreak = payload['streak'];
  if (rawStreak && typeof rawStreak === 'object' && !Array.isArray(rawStreak)) {
    const s = rawStreak as Record<string, unknown>;
    const cur = Math.max(0, Number(s['current'] ?? 0));
    const best = Math.max(cur, Number(s['best'] ?? 0));
    next.streak = {
      ...next.streak,
      current: Math.max(next.streak.current, cur),
      best: Math.max(next.streak.best, best),
      lastActiveDate:
        typeof s['lastDate'] === 'string'
          ? s['lastDate'].slice(0, 10)
          : next.streak.lastActiveDate,
      updatedAt: now,
    };
  }

  return {
    db: next,
    result: {
      ok: true,
      sourceFormat: isV6 ? 'v6_v10' : 'v5',
      importedNotions,
      importedFsrs,
      importedExams,
      message: `Progression importée (${importedNotions} notions, ${importedFsrs} rappels, ${importedExams} contrôles).`,
    },
  };
}

/**
 * Safely imports a class pack JSON (`Pack_*.json`), stripping prototype pollution keys,
 * sanitizing all HTML strings, and deduplicating against built-in 4e chapters.
 */
export function importClassPack(
  rawInput: unknown,
  builtInChapterIds: ReadonlySet<string>,
  now = Date.now(),
): PackImportResult {
  let obj: unknown = rawInput;
  if (typeof rawInput === 'string') {
    try {
      obj = JSON.parse(rawInput);
    } catch {
      return {
        ok: false,
        status: 'invalid',
        packName: '',
        addedChapters: 0,
        skippedBuiltIn: 0,
        message: 'Pack JSON invalide (erreur de syntaxe).',
      };
    }
  }

  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return {
      ok: false,
      status: 'invalid',
      packName: '',
      addedChapters: 0,
      skippedBuiltIn: 0,
      message: 'Structure de pack non reconnue.',
    };
  }

  const clean = stripDangerousKeys(obj as Record<string, unknown>);
  const packName = plainTitle(String(clean['name'] || clean['title'] || clean['packName'] || 'Pack de classe'));
  const rawSubjects = Array.isArray(clean['subjects']) ? clean['subjects'] : [];
  const rawChaptersFlat = Array.isArray(clean['chapters']) ? clean['chapters'] : [];

  const collected: { sid: SubjectId; ch: Record<string, unknown> }[] = [];
  for (const s of rawSubjects) {
    if (!s || typeof s !== 'object') continue;
    const sRec = s as Record<string, unknown>;
    const sid = toSubjectId(sRec['id'] ?? sRec['sid']);
    if (Array.isArray(sRec['chapters'])) {
      for (const ch of sRec['chapters']) {
        if (ch && typeof ch === 'object') {
          collected.push({ sid, ch: ch as Record<string, unknown> });
        }
      }
    }
  }
  for (const ch of rawChaptersFlat) {
    if (ch && typeof ch === 'object') {
      const cRec = ch as Record<string, unknown>;
      collected.push({ sid: toSubjectId(cRec['subjectId'] ?? cRec['sid']), ch: cRec });
    }
  }

  if (collected.length === 0) {
    return {
      ok: false,
      status: 'invalid',
      packName,
      addedChapters: 0,
      skippedBuiltIn: 0,
      message: 'Aucun chapitre trouvé dans ce pack.',
    };
  }

  let skippedBuiltIn = 0;
  const newChapters: Chapter[] = [];
  const seenIds = new Set<string>();

  for (const { sid, ch } of collected) {
    const chId = String(ch['id'] || '').trim();
    if (!chId || seenIds.has(chId)) continue;
    seenIds.add(chId);

    if (builtInChapterIds.has(chId)) {
      skippedBuiltIn += 1;
      continue;
    }

    const rawLesson = Array.isArray(ch['lesson']) ? ch['lesson'] : [];
    const lesson = rawLesson
      .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === 'object'))
      .map((b) => ({
        heading: plainTitle(String(b['heading'] || b['h'] || 'Méthode')),
        html: sanitizeRichText(String(b['html'] || b['c'] || '')),
      }));

    const rawQs = Array.isArray(ch['questions'])
      ? ch['questions']
      : Array.isArray(ch['qs'])
        ? ch['qs']
        : [];
    const defaultNotion = String(ch['defaultNotion'] || `${sid}.4.${chId}`);

    const questions = rawQs
      .filter((q): q is Record<string, unknown> => Boolean(q && typeof q === 'object'))
      .map((q, idx) => ({
        id: String(q['id'] || `${chId}_q${idx}`),
        type: (String(q['type'] || q['t'] || 'qcm') as Chapter['questions'][number]['type']),
        prompt: sanitizeRichText(String(q['prompt'] || q['q'] || '')),
        opts: Array.isArray(q['opts'])
          ? q['opts'].map((o) => sanitizeRichText(String(o)))
          : Array.isArray(q['o'])
            ? q['o'].map((o) => sanitizeRichText(String(o)))
            : undefined,
        answer: q['answer'] !== undefined ? q['answer'] : q['a'],
        explanation: sanitizeRichText(String(q['explanation'] || q['x'] || '')),
        tier: (Math.max(1, Math.min(4, Number(q['tier'] || 2))) as 1 | 2 | 3 | 4),
        notionId: String(q['notionId'] || defaultNotion),
        chapterId: chId,
        subjectId: sid,
      }));

    const safeChapter: Chapter = {
      id: chId,
      subjectId: sid,
      level: '4e',
      title: plainTitle(String(ch['title'] || chId)),
      theme: plainTitle(String(ch['theme'] || 'Pack importé')),
      notions: Array.isArray(ch['notions']) && ch['notions'].length > 0
        ? ch['notions'].map(String)
        : [defaultNotion],
      defaultNotion,
      tagToNotion: {},
      lesson,
      keys: Array.isArray(ch['keys']) ? ch['keys'].map((k) => sanitizeRichText(String(k))) : [],
      workedExamples: [],
      pitfalls: [],
      laws: [],
      formulas: [],
      flashcards: Array.isArray(ch['fl'])
        ? (ch['fl'] as [unknown, unknown][]).map(([a, b]) => [
            sanitizeRichText(String(a ?? '')),
            sanitizeRichText(String(b ?? '')),
          ])
        : [],
      glossary: [],
      timeline: [],
      synth: { rules: [], methods: [] },
      questions,
      dsts: [],
      gen: [],
      ngen: 0,
    };
    newChapters.push(safeChapter);
  }

  if (newChapters.length === 0 && skippedBuiltIn > 0) {
    return {
      ok: true,
      status: 'already_integrated',
      packName,
      addedChapters: 0,
      skippedBuiltIn,
      message: `Ce pack (« ${packName} ») est déjà intégré dans Cap 4e (${skippedBuiltIn} chapitre(s) déjà présents).`,
    };
  }

  const pack: UserClassPack = {
    id: `pack_${now}_${Math.random().toString(36).slice(2, 6)}`,
    name: packName,
    version: typeof clean['version'] === 'string' ? clean['version'] : undefined,
    importedAt: now,
    chapters: newChapters,
    updatedAt: now,
  };

  return {
    ok: true,
    status: 'imported',
    packName,
    addedChapters: newChapters.length,
    skippedBuiltIn,
    message: `Pack « ${packName} » importé : ${newChapters.length} nouveau(x) chapitre(s) ajouté(s).`,
    pack,
  };
}
