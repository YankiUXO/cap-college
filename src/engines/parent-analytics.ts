import type { ContentIndex } from '../core/content-index';
import type {
  ControleBlancResult,
  ExamReadinessSummary,
  HumanHelpPoint,
  OverconfidenceAlert,
  ParentDigest,
  SubjectId,
} from '../core/types';
import { escapeHtml, plainTitle } from '../core/sanitize';
import type { AppDatabase } from '../storage/db';
import { collectExamNotionIds, computeExamReadiness } from './exam-readiness';
import { diffDaysIso, isoToday } from './fsrs';

export const MIN_ESTIMATE_ATTEMPTS = 10;

export const PARENT_SUBJECT_ORDER: readonly SubjectId[] = [
  'maths',
  'fr',
  'phys',
  'svt',
  'hg',
  'en',
  'es',
  'tech',
] as const;

export interface SubjectParentSummary {
  subjectId: SubjectId;
  subjectName: string;
  attempts: number;
  correct: number;
  accuracyPercent: number | null;
  seenNotions: number;
  masteredNotions: number;
  totalNotions: number;
  coveragePercent: number;
  masteryPercent: number;
  controleBlancCount: number;
  bestDstScore20: number | null;
  avgDstScore20: number | null;
  estimatedScore20: number | null;
}

export interface ParentLanguageSummary {
  enIrrSeen: number;
  enIrrMastered: number;
  vocabEnSeen: number;
  vocabEsSeen: number;
  grammarRulesPracticed: number;
  grammarAttempts: number;
  grammarAccuracyPercent: number | null;
  conjFrAttempts: number;
  conjEsAttempts: number;
  totalExercises: number;
}

export interface CalibratedParentDigest extends ParentDigest {
  /** Total graded exercise attempts summed across db.notions. */
  gradedAttempts: number;
  /** Alias of gradedAttempts for sample-threshold consumers. */
  sampleCount: number;
  /** Minimum graded attempts required to calibrate /20 without a Contrôle Blanc. */
  minAttemptsRequired: number;
  /** Alias of minAttemptsRequired. */
  minSampleThreshold: number;
  /** Count of valid recorded Contrôle Blanc results. */
  controleBlancCount: number;
  /** Independent exercise accuracy rate (0..100) when gradedAttempts > 0, else null. */
  accuracyPercent: number | null;
  /** Independent 4e curriculum coverage percentage (0..100). */
  coveragePercent: number;
  /** Count of seen 4e curriculum notions. */
  seenNotionsCount: number;
  /** Total count of unique 4e curriculum notions. */
  totalNotionsCount: number;
  /** Per-subject mastery, coverage and DST /20 breakdown across all 8 subjects (F29). */
  subjectBreakdown: SubjectParentSummary[];
  /** Unified Ateliers Langues summary across EN, ES, FR (F29). */
  languageSummary: ParentLanguageSummary;
  /** Most recent Contrôle Blanc results (up to 5, newest first). */
  recentControleBlancs: ControleBlancResult[];
}

const SUBJECT_NAMES: Readonly<Record<SubjectId, string>> = {
  maths: 'Mathématiques',
  fr: 'Français',
  phys: 'Physique-Chimie',
  svt: 'SVT',
  hg: 'Histoire-Géo & EMC',
  en: 'Anglais',
  es: 'Espagnol',
  tech: 'Technologie',
};

const ISO_DAY_PREFIX_RE = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/;

function normalizeIsoDateDay(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = ISO_DAY_PREFIX_RE.exec(trimmed);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (y < 1970 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function safeNonNegInt(raw: unknown): number {
  return typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, Math.trunc(raw)) : 0;
}

function clampScore20(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return Math.round(Math.max(0, Math.min(20, raw)) * 10) / 10;
}

function getSubjectName(subjectId: unknown): string {
  if (typeof subjectId === 'string' && Object.hasOwn(SUBJECT_NAMES, subjectId)) {
    return SUBJECT_NAMES[subjectId as SubjectId];
  }
  const raw = typeof subjectId === 'string' ? subjectId.trim() : '';
  return raw || 'Matière';
}

function isWithinLast7Days(rawDate: unknown, todayDay: string): string | null {
  const day = normalizeIsoDateDay(rawDate);
  if (!day) return null;
  const d = diffDaysIso(day, todayDay);
  return d >= 0 && d < 7 ? day : null;
}

/**
 * Computes the 30-second Parent Digest.
 * NOTE: `estimatedScore20` is computed ONLY here for the Parent Space —
 * never imported or shown in daily Student views (Home / Session / Progress).
 */
export function computeParentDigest(
  db: AppDatabase,
  index: ContentIndex,
  todayIso = isoToday(),
): CalibratedParentDigest {
  const safeToday = normalizeIsoDateDay(todayIso) ?? isoToday();

  const recentSessions = (db.sessions || []).filter((s) => {
    if (!s || !Array.isArray(s.cards) || s.cards.length === 0) return false;
    return isWithinLast7Days(s.date, safeToday) !== null;
  });

  const cbResults = (db.controleBlancResults || []).filter(
    (r) => r && typeof r.score20 === 'number' && Number.isFinite(r.score20),
  );

  const activeDaySet = new Set<string>();
  for (const s of recentSessions) {
    const day = isWithinLast7Days(s.date, safeToday);
    if (day) activeDaySet.add(day);
  }

  // Unify recent Contrôles blancs & Ateliers Langues activity into 7-day active days & minutes (F29)
  let dstWeeklyMinutes = 0;
  for (const r of cbResults) {
    const day = isWithinLast7Days(r.date, safeToday);
    if (day) {
      activeDaySet.add(day);
      const totalPts =
        typeof r.total === 'number' && Number.isFinite(r.total) && r.total > 0 ? r.total : 15;
      dstWeeklyMinutes += Math.min(45, Math.max(5, Math.round(totalPts)));
    }
  }
  for (const card of [
    ...Object.values(db.langSRS?.enIrr ?? {}),
    ...Object.values(db.langSRS?.vocab?.en ?? {}),
    ...Object.values(db.langSRS?.vocab?.es ?? {}),
  ]) {
    const day = isWithinLast7Days(card?.lastReview, safeToday);
    if (day) {
      activeDaySet.add(day);
    }
  }
  for (const stat of [
    ...Object.values(db.langStats?.conj?.fr ?? {}),
    ...Object.values(db.langStats?.conj?.es ?? {}),
  ]) {
    const day = isWithinLast7Days(stat?.lastKo, safeToday);
    if (day) {
      activeDaySet.add(day);
    }
  }
  if (db.streak && safeNonNegInt(db.streak.current) > 0) {
    const streakDay = isWithinLast7Days(db.streak.lastActiveDate, safeToday);
    if (streakDay) activeDaySet.add(streakDay);
  }

  const totalSec = recentSessions.reduce(
    (sum, s) =>
      sum +
      s.cards.reduce((cs, c) => {
        const dur =
          typeof c?.durationSec === 'number' && Number.isFinite(c.durationSec)
            ? c.durationSec
            : 60;
        return cs + Math.max(20, Math.min(300, dur || 60));
      }, 0),
    0,
  );
  const weeklyMinutes = Math.round(totalSec / 60) + dstWeeklyMinutes;

  // 1. Exam readiness for upcoming exams (unified with HomeView & ProgressView)
  const examReadiness: ExamReadinessSummary[] = Object.values(db.exams || {})
    .filter((ex) => ex && !ex.archived)
    .map((ex) => {
      const examDay = normalizeIsoDateDay(ex.examDate);
      const daysRemaining = examDay ? diffDaysIso(safeToday, examDay) : -999;
      const readiness = computeExamReadiness(ex, db, index);
      const chIds = [
        ...new Set((ex.chapterIds || []).filter((id) => typeof id === 'string' && id.length > 0)),
      ];
      let coveredChapters = 0;
      const weakChapterIds: string[] = [];

      for (const chId of chIds) {
        const notionIds = collectExamNotionIds([chId], index);
        let seenInChapter = 0;
        let masterySum = 0;

        for (const nid of notionIds) {
          const np = db.notions?.[nid];
          if (np?.seen) {
            seenInChapter += 1;
            const m = Number.isFinite(np.masteryScore)
              ? Math.max(0, Math.min(100, np.masteryScore))
              : 0;
            masterySum += m;
          }
        }

        if (seenInChapter > 0) {
          coveredChapters += 1;
          const chapterAvg = notionIds.length > 0 ? masterySum / notionIds.length : 0;
          if (chapterAvg < 65) weakChapterIds.push(chId);
        } else {
          weakChapterIds.push(chId);
        }
      }

      return {
        examId: ex.id,
        title: ex.title,
        subjectId: ex.subjectId,
        examDate: examDay ?? (typeof ex.examDate === 'string' ? ex.examDate : ''),
        daysRemaining,
        readinessPct: readiness.percent,
        coveredChapters,
        totalChapters: chIds.length,
        weakChapterIds,
      };
    })
    .filter((ex) => ex.daysRemaining >= -1)
    .sort((a, b) => a.daysRemaining - b.daysRemaining);

  // 2. Overconfidence alerts ("Sûr mais faux" illusions of competence)
  const overconfMap = new Map<string, OverconfidenceAlert>();
  for (const cal of db.calibrations || []) {
    if (!cal || !cal.isOverconfident) continue;
    const key = cal.notionId || cal.chapterId;
    const prev = overconfMap.get(key);
    const notion = index.getNotion(cal.notionId);
    const ch = index.getChapter(cal.chapterId);
    const label =
      notion?.label || (ch ? plainTitle(ch.title) : cal.chapterId || cal.notionId || 'Notion');
    const calDate = normalizeIsoDateDay(cal.date) ?? (typeof cal.date === 'string' ? cal.date : '');

    if (prev) {
      prev.count += 1;
      if (calDate > prev.lastSeenDate) prev.lastSeenDate = calDate;
    } else {
      overconfMap.set(key, {
        id: `oc_${key}`,
        subjectId: cal.subjectId,
        chapterId: cal.chapterId,
        notionId: cal.notionId,
        label,
        count: 1,
        lastSeenDate: calDate,
      });
    }
  }
  const overconfidenceAlerts = [...overconfMap.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  // 3. Top 3 concrete Human Help Points (where a parent or teacher helps most)
  const helpMap = new Map<string, HumanHelpPoint>();

  for (const oc of overconfidenceAlerts) {
    helpMap.set(oc.notionId, {
      subjectId: oc.subjectId,
      chapterId: oc.chapterId,
      notionId: oc.notionId,
      title: `${getSubjectName(oc.subjectId)} — ${oc.label}`,
      reason: `Illusion de compétence : s'est cru sûr(e) puis s'est trompé(e) (${oc.count}×).`,
      suggestedAction:
        'Lui demander d’expliquer sa démarche à voix haute sur un exemple du cahier pour débusquer le piège.',
      priority: 100 + oc.count * 20,
    });
  }

  for (const np of Object.values(db.notions || {})) {
    if (!np) continue;
    const attempts = safeNonNegInt(np.attempts);
    const correct = Math.min(attempts, safeNonNegInt(np.correct));
    if (attempts < 1 || correct >= attempts) continue;
    const mastery = Number.isFinite(np.masteryScore)
      ? Math.max(0, Math.min(100, np.masteryScore))
      : 0;
    if (mastery < 60 && !helpMap.has(np.notionId)) {
      const notion = index.getNotion(np.notionId);
      const ch = index.getChapter(np.chapterId);
      const label =
        notion?.label || (ch ? plainTitle(ch.title) : np.chapterId || np.notionId || 'Notion');
      helpMap.set(np.notionId, {
        subjectId: np.subjectId,
        chapterId: np.chapterId,
        notionId: np.notionId,
        title: `${getSubjectName(np.subjectId)} — ${label}`,
        reason: `Notion encore fragile (${correct}/${attempts} réussites).`,
        suggestedAction:
          'Refaire ensemble un exemple résolu sur papier avant de reprendre l’entraînement autonome.',
        priority: 70 - mastery,
      });
    }
  }

  const humanHelpPoints = [...helpMap.values()]
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 3);

  // 4. Independent Accuracy Rate & Programme Coverage
  let totalAttempts = 0;
  let totalCorrect = 0;
  for (const np of Object.values(db.notions || {})) {
    if (!np) continue;
    const att = safeNonNegInt(np.attempts);
    const cor = Math.min(att, safeNonNegInt(np.correct));
    totalAttempts += att;
    totalCorrect += cor;
  }

  const accuracyPercent: number | null =
    totalAttempts > 0
      ? Math.max(0, Math.min(100, Math.round((totalCorrect / totalAttempts) * 100)))
      : null;

  const curriculumNotions = index.getNotions({ level: '4e' });
  const fallbackNotions = curriculumNotions.length > 0 ? curriculumNotions : index.getNotions();
  const uniqueCurriculumIds = new Set(fallbackNotions.map((n) => n.id));
  const totalNotionsCount = uniqueCurriculumIds.size;
  let seenNotionsCount = 0;
  for (const nid of uniqueCurriculumIds) {
    if (db.notions?.[nid]?.seen) seenNotionsCount += 1;
  }
  const coveragePercent =
    totalNotionsCount > 0
      ? Math.max(0, Math.min(100, Math.round((seenNotionsCount / totalNotionsCount) * 100)))
      : 0;

  // 5. Calibrated Parent-only /20 estimation (requires >= MIN_ESTIMATE_ATTEMPTS OR >= 1 Contrôle Blanc)
  const hasEnoughAttempts = totalAttempts >= MIN_ESTIMATE_ATTEMPTS;
  const hasCb = cbResults.length >= 1;

  let estimatedScore20: number | null = null;
  if (hasEnoughAttempts || hasCb) {
    const practiceAvg20 = hasEnoughAttempts ? (totalCorrect / totalAttempts) * 20 : null;
    const cbAvg20 = hasCb
      ? cbResults.reduce((s, r) => s + clampScore20(r.score20), 0) / cbResults.length
      : null;

    let rawScore20: number | null = null;
    if (practiceAvg20 !== null && cbAvg20 !== null) {
      rawScore20 = practiceAvg20 * 0.4 + cbAvg20 * 0.6;
    } else if (cbAvg20 !== null) {
      rawScore20 = cbAvg20;
    } else if (practiceAvg20 !== null) {
      rawScore20 = practiceAvg20;
    }

    if (rawScore20 !== null) {
      estimatedScore20 = clampScore20(rawScore20);
    }
  }

  // 6. Per-subject breakdown across ALL 8 subjects (F29)
  const subjectBreakdown: SubjectParentSummary[] = PARENT_SUBJECT_ORDER.map((subjectId) => {
    const subCurriculumIds = new Set(
      fallbackNotions.filter((n) => n.subjectId === subjectId).map((n) => n.id),
    );
    const totalNotions = subCurriculumIds.size;
    let seenNotions = 0;
    let masteredNotions = 0;
    let masterySum = 0;

    for (const nid of subCurriculumIds) {
      const np = db.notions?.[nid];
      if (np?.seen) {
        seenNotions += 1;
        const m = Number.isFinite(np.masteryScore)
          ? Math.max(0, Math.min(100, np.masteryScore))
          : 0;
        masterySum += m;
        if (m >= 60) masteredNotions += 1;
      }
    }

    let attempts = 0;
    let correct = 0;
    for (const np of Object.values(db.notions || {})) {
      if (!np || np.subjectId !== subjectId) continue;
      const att = safeNonNegInt(np.attempts);
      const cor = Math.min(att, safeNonNegInt(np.correct));
      attempts += att;
      correct += cor;
    }

    const subCbs = cbResults.filter((r) => r.subjectId === subjectId);
    const subScores = subCbs.map((r) => clampScore20(r.score20));
    const bestDstScore20 =
      subScores.length > 0 ? Math.round(Math.max(...subScores) * 10) / 10 : null;
    const avgDstScore20 =
      subScores.length > 0
        ? Math.round((subScores.reduce((acc, v) => acc + v, 0) / subScores.length) * 10) / 10
        : null;

    let subEstimated20: number | null = null;
    if (avgDstScore20 !== null && attempts >= MIN_ESTIMATE_ATTEMPTS) {
      subEstimated20 = clampScore20((correct / attempts) * 20 * 0.4 + avgDstScore20 * 0.6);
    } else if (avgDstScore20 !== null) {
      subEstimated20 = avgDstScore20;
    } else if (attempts >= MIN_ESTIMATE_ATTEMPTS) {
      subEstimated20 = clampScore20((correct / attempts) * 20);
    }

    return {
      subjectId,
      subjectName: getSubjectName(subjectId),
      attempts,
      correct,
      accuracyPercent: attempts > 0 ? Math.round((correct / attempts) * 100) : null,
      seenNotions,
      masteredNotions,
      totalNotions,
      coveragePercent:
        totalNotions > 0 ? Math.round((seenNotions / totalNotions) * 100) : 0,
      masteryPercent: seenNotions > 0 ? Math.round(masterySum / seenNotions) : 0,
      controleBlancCount: subCbs.length,
      bestDstScore20,
      avgDstScore20,
      estimatedScore20: subEstimated20,
    };
  });

  // 7. Ateliers Langues summary (F29)
  const enIrrCards = Object.values(db.langSRS?.enIrr ?? {}).filter(Boolean);
  const enIrrSeen = enIrrCards.length;
  const enIrrMastered = enIrrCards.filter((c) => safeNonNegInt(c?.box) >= 3).length;
  const enIrrAttempts = enIrrCards.reduce(
    (s, c) => s + safeNonNegInt(c?.ok) + safeNonNegInt(c?.ko),
    0,
  );

  const vocabEnCards = Object.values(db.langSRS?.vocab?.en ?? {}).filter(Boolean);
  const vocabEsCards = Object.values(db.langSRS?.vocab?.es ?? {}).filter(Boolean);
  const vocabEnSeen = vocabEnCards.length;
  const vocabEsSeen = vocabEsCards.length;
  const vocabAttempts =
    vocabEnCards.reduce((s, c) => s + safeNonNegInt(c?.ok) + safeNonNegInt(c?.ko), 0) +
    vocabEsCards.reduce((s, c) => s + safeNonNegInt(c?.ok) + safeNonNegInt(c?.ko), 0);

  const grammarStats = Object.values(db.langSRS?.grammar ?? {}).filter(Boolean);
  const grammarOk = grammarStats.reduce((s, g) => s + safeNonNegInt(g?.ok), 0);
  const grammarKo = grammarStats.reduce((s, g) => s + safeNonNegInt(g?.ko), 0);
  const grammarAttempts = grammarOk + grammarKo;

  const conjFrStats = Object.values(db.langStats?.conj?.fr ?? {}).filter(Boolean);
  const conjEsStats = Object.values(db.langStats?.conj?.es ?? {}).filter(Boolean);
  const conjFrAttempts = conjFrStats.reduce(
    (s, c) => s + safeNonNegInt(c?.ok) + safeNonNegInt(c?.ko),
    0,
  );
  const conjEsAttempts = conjEsStats.reduce(
    (s, c) => s + safeNonNegInt(c?.ok) + safeNonNegInt(c?.ko),
    0,
  );

  const languageSummary: ParentLanguageSummary = {
    enIrrSeen,
    enIrrMastered,
    vocabEnSeen,
    vocabEsSeen,
    grammarRulesPracticed: grammarStats.length,
    grammarAttempts,
    grammarAccuracyPercent:
      grammarAttempts > 0 ? Math.round((grammarOk / grammarAttempts) * 100) : null,
    conjFrAttempts,
    conjEsAttempts,
    totalExercises:
      enIrrAttempts + vocabAttempts + grammarAttempts + conjFrAttempts + conjEsAttempts,
  };

  const recentControleBlancs = cbResults
    .map((r) => ({
      ...r,
      date: normalizeIsoDateDay(r.date) ?? '',
      score20: clampScore20(r.score20),
      updatedAt: safeNonNegInt(r.updatedAt),
    }))
    .sort((a, b) =>
      b.updatedAt !== a.updatedAt ? b.updatedAt - a.updatedAt : b.date.localeCompare(a.date),
    )
    .slice(0, 5);

  const rawStreak = db.streak && typeof db.streak === 'object' ? db.streak : null;
  const safeStreak = {
    current: safeNonNegInt(rawStreak?.current),
    best: safeNonNegInt(rawStreak?.best),
    lastActiveDate: normalizeIsoDateDay(rawStreak?.lastActiveDate) ?? undefined,
    graceDaysUsedThisWeek: safeNonNegInt(rawStreak?.graceDaysUsedThisWeek),
    graceWeekStart: normalizeIsoDateDay(rawStreak?.graceWeekStart) ?? undefined,
    updatedAt: safeNonNegInt(rawStreak?.updatedAt),
  };

  return {
    generatedDate: safeToday,
    weeklySessions: recentSessions.length,
    weeklyMinutes,
    activeDays7: activeDaySet.size,
    examReadiness,
    estimatedScore20,
    humanHelpPoints,
    overconfidenceAlerts,
    streak: safeStreak,
    gradedAttempts: totalAttempts,
    sampleCount: totalAttempts,
    minAttemptsRequired: MIN_ESTIMATE_ATTEMPTS,
    minSampleThreshold: MIN_ESTIMATE_ATTEMPTS,
    controleBlancCount: cbResults.length,
    accuracyPercent,
    coveragePercent,
    seenNotionsCount,
    totalNotionsCount,
    subjectBreakdown,
    languageSummary,
    recentControleBlancs,
  };
}

/**
 * Generates a standalone, 100% offline, XSS-safe printable HTML Parent Report (0 external links/fonts/scripts).
 * Strictly suppresses `/20` when uncalibrated (`estimatedScore20 === null` & 0 DSTs).
 */
export function renderParentPrintableHtml(
  digest: ParentDigest | CalibratedParentDigest,
  studentName = 'Élève 4e',
): string {
  const cal = 'gradedAttempts' in digest ? digest : null;
  const attemptsDone = cal?.gradedAttempts ?? 0;
  const attemptsRequired = cal?.minAttemptsRequired ?? MIN_ESTIMATE_ATTEMPTS;

  const scoreDisplay =
    digest.estimatedScore20 !== null
      ? `${clampScore20(digest.estimatedScore20).toFixed(1)} / 20`
      : `En calibrage (${attemptsDone}/${attemptsRequired})`;
  const scoreLabel =
    digest.estimatedScore20 !== null ? 'Repère /20 (Parent)' : 'Repère de niveau (Parent)';

  const accuracyDisplay =
    cal && cal.accuracyPercent !== null ? `${cal.accuracyPercent} %` : '—';
  const coverageDisplay = cal ? `${cal.coveragePercent} %` : '—';

  const examsHtml =
    digest.examReadiness.length > 0
      ? digest.examReadiness
          .map(
            (ex) => `<tr>
              <td><strong>${escapeHtml(ex.title)}</strong> (${escapeHtml(getSubjectName(ex.subjectId))})</td>
              <td>${escapeHtml(ex.examDate)} (J-${Math.max(0, ex.daysRemaining)})</td>
              <td>${ex.readinessPct} % (${ex.coveredChapters}/${Math.max(1, ex.totalChapters)} chap.)</td>
            </tr>`,
          )
          .join('')
      : '<tr><td colspan="3">Aucun contrôle planifié pour le moment.</td></tr>';

  const illusionsHtml =
    digest.overconfidenceAlerts.length > 0
      ? `<ul>${digest.overconfidenceAlerts
          .map(
            (a) =>
              `<li><strong>${escapeHtml(getSubjectName(a.subjectId))} — ${escapeHtml(a.label)}</strong> : ${a.count} fois « Sûr mais faux » (dernier : ${escapeHtml(a.lastSeenDate)})</li>`,
          )
          .join('')}</ul>`
      : '<p>Aucune illusion de compétence marquée détectée cette semaine.</p>';

  const helpHtml =
    digest.humanHelpPoints.length > 0
      ? `<ol>${digest.humanHelpPoints
          .map(
            (h) =>
              `<li><strong>${escapeHtml(h.title)}</strong> — ${escapeHtml(h.reason)}<br><em>Piste d'aide : ${escapeHtml(h.suggestedAction)}</em></li>`,
          )
          .join('')}</ol>`
      : '<p>Tout progresse sereinement : continuez d’encourager la régularité sur de courtes séances.</p>';

  const subjectRowsHtml =
    cal && cal.subjectBreakdown.length > 0
      ? cal.subjectBreakdown
          .map((s) => {
            const repere =
              s.bestDstScore20 !== null
                ? `${clampScore20(s.bestDstScore20).toFixed(1)} / 20 (${s.controleBlancCount} DST)`
                : s.estimatedScore20 !== null
                  ? `${clampScore20(s.estimatedScore20).toFixed(1)} / 20`
                  : '—';
            return `<tr>
              <td><strong>${escapeHtml(s.subjectName)}</strong></td>
              <td>${s.seenNotions}/${s.totalNotions} notions (${s.masteredNotions} maîtrisées)</td>
              <td>${s.seenNotions > 0 ? `${s.masteryPercent} %` : '—'}</td>
              <td>${escapeHtml(repere)}</td>
            </tr>`;
          })
          .join('')
      : '';

  const ateliersDstHtml = cal
    ? `<p><strong>Contrôles blancs :</strong> ${cal.controleBlancCount} réalisé${cal.controleBlancCount > 1 ? 's' : ''}${
        cal.recentControleBlancs.length > 0
          ? ` (${cal.recentControleBlancs
              .map((r) => `${escapeHtml(r.title)} : ${clampScore20(r.score20).toFixed(1)} / 20`)
              .join(' ; ')})`
          : ''
      }.</p>
      <p><strong>Ateliers Langues (Anglais, Espagnol, Français) :</strong> ${cal.languageSummary.totalExercises} exercice${cal.languageSummary.totalExercises > 1 ? 's' : ''} — ${cal.languageSummary.enIrrSeen} verbes irréguliers (${cal.languageSummary.enIrrMastered} maîtrisés), ${cal.languageSummary.vocabEnSeen + cal.languageSummary.vocabEsSeen} cartes de vocabulaire, ${cal.languageSummary.grammarRulesPracticed} règles de grammaire, ${cal.languageSummary.conjFrAttempts + cal.languageSummary.conjEsAttempts} essais de conjugaison.</p>`
    : '';

  return `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <title>Bilan Parents Cap 4e — ${escapeHtml(digest.generatedDate)}</title>
  <style>
    body { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: #18181b; background: #ffffff; max-width: 780px; margin: 24px auto; padding: 0 20px; line-height: 1.5; }
    h1 { font-size: 1.5rem; margin: 0 0 4px; }
    h2 { font-size: 1.1rem; margin: 22px 0 8px; border-bottom: 1px solid #e4e4e7; padding-bottom: 4px; }
    .meta { color: #52525b; font-size: 0.9rem; margin-bottom: 18px; }
    .kpis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin: 16px 0; }
    .kpi { border: 1px solid #e4e4e7; border-radius: 10px; padding: 12px; background: #faf8f5; }
    .kpi strong { display: block; font-size: 1.15rem; }
    .kpi span { font-size: 0.8rem; color: #52525b; }
    table { width: 100%; border-collapse: collapse; font-size: 0.92rem; }
    th, td { border: 1px solid #e4e4e7; padding: 8px 10px; text-align: left; }
    th { background: #faf8f5; }
    @media print { body { margin: 0; } }
  </style>
</head>
<body>
  <h1>Bilan Parents — Cap 4e</h1>
  <div class="meta">Élève : ${escapeHtml(studentName)} · Généré le ${escapeHtml(digest.generatedDate)} (100 % local, hors-ligne)</div>

  <div class="kpis">
    <div class="kpi"><strong>${digest.activeDays7} / 7 j</strong><span>Jours actifs (7j)</span></div>
    <div class="kpi"><strong>${digest.weeklySessions}</strong><span>Séances (7j)</span></div>
    <div class="kpi"><strong>${digest.weeklyMinutes} min</strong><span>Temps actif</span></div>
    <div class="kpi"><strong>${escapeHtml(scoreDisplay)}</strong><span>${escapeHtml(scoreLabel)}</span></div>
    <div class="kpi"><strong>${escapeHtml(accuracyDisplay)}</strong><span>Taux de réussite</span></div>
    <div class="kpi"><strong>${escapeHtml(coverageDisplay)}</strong><span>Couverture du programme</span></div>
  </div>

  <h2>1. Préparation aux contrôles à venir</h2>
  <table>
    <thead><tr><th>Contrôle</th><th>Échéance</th><th>Préparation</th></tr></thead>
    <tbody>${examsHtml}</tbody>
  </table>

  ${
    subjectRowsHtml
      ? `<h2>2. Ventilation par matière (8 matières)</h2>
  <table>
    <thead><tr><th>Matière</th><th>Notions 4e</th><th>Maîtrise</th><th>Repère DST</th></tr></thead>
    <tbody>${subjectRowsHtml}</tbody>
  </table>`
      : ''
  }

  ${
    ateliersDstHtml
      ? `<h2>3. Contrôles blancs &amp; Ateliers Langues</h2>
  ${ateliersDstHtml}`
      : ''
  }

  <h2>${subjectRowsHtml ? '4' : '2'}. Points où votre aide humaine est la plus utile</h2>
  ${helpHtml}

  <h2>${subjectRowsHtml ? '5' : '3'}. Illusions de compétence (« Sûr mais faux »)</h2>
  ${illusionsHtml}
</body>
</html>`;
}
