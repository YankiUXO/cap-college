import type { ContentIndex } from '../core/content-index';
import type {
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
  const recentSessions = db.sessions.filter((s) => {
    const d = diffDaysIso(s.date, todayIso);
    return d >= 0 && d < 7 && s.cards.length > 0;
  });

  const activeDaySet = new Set(recentSessions.map((s) => s.date));
  const totalSec = recentSessions.reduce(
    (sum, s) =>
      sum +
      s.cards.reduce((cs, c) => cs + Math.max(20, Math.min(300, c.durationSec || 60)), 0),
    0,
  );
  const weeklyMinutes = Math.round(totalSec / 60);

  // 1. Exam readiness for upcoming exams (unified with HomeView & ProgressView)
  const examReadiness: ExamReadinessSummary[] = Object.values(db.exams)
    .filter((ex) => ex && !ex.archived)
    .map((ex) => {
      const daysRemaining = diffDaysIso(todayIso, ex.examDate);
      const readiness = computeExamReadiness(ex, db, index);
      const chIds = [...new Set((ex.chapterIds || []).filter((id) => typeof id === 'string' && id.length > 0))];
      let coveredChapters = 0;
      const weakChapterIds: string[] = [];

      for (const chId of chIds) {
        const notionIds = collectExamNotionIds([chId], index);
        let seenInChapter = 0;
        let masterySum = 0;

        for (const nid of notionIds) {
          const np = db.notions[nid];
          if (np?.seen) {
            seenInChapter += 1;
            const m = Number.isFinite(np.masteryScore) ? Math.max(0, Math.min(100, np.masteryScore)) : 0;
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
        examDate: ex.examDate,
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
  for (const cal of db.calibrations) {
    if (!cal.isOverconfident) continue;
    const key = cal.notionId || cal.chapterId;
    const prev = overconfMap.get(key);
    const notion = index.getNotion(cal.notionId);
    const ch = index.getChapter(cal.chapterId);
    const label = notion?.label || (ch ? plainTitle(ch.title) : cal.chapterId);

    if (prev) {
      prev.count += 1;
      if (cal.date > prev.lastSeenDate) prev.lastSeenDate = cal.date;
    } else {
      overconfMap.set(key, {
        id: `oc_${key}`,
        subjectId: cal.subjectId,
        chapterId: cal.chapterId,
        notionId: cal.notionId,
        label,
        count: 1,
        lastSeenDate: cal.date,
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
      title: `${SUBJECT_NAMES[oc.subjectId]} — ${oc.label}`,
      reason: `Illusion de compétence : s'est cru sûr(e) puis s'est trompé(e) (${oc.count}×).`,
      suggestedAction:
        'Lui demander d’expliquer sa démarche à voix haute sur un exemple du cahier pour débusquer le piège.',
      priority: 100 + oc.count * 20,
    });
  }

  for (const np of Object.values(db.notions)) {
    if (!np || np.attempts < 1) continue;
    if (np.masteryScore < 60 && !helpMap.has(np.notionId)) {
      const notion = index.getNotion(np.notionId);
      const ch = index.getChapter(np.chapterId);
      const label = notion?.label || (ch ? plainTitle(ch.title) : np.chapterId);
      helpMap.set(np.notionId, {
        subjectId: np.subjectId,
        chapterId: np.chapterId,
        notionId: np.notionId,
        title: `${SUBJECT_NAMES[np.subjectId]} — ${label}`,
        reason: `Notion encore fragile (${np.correct}/${np.attempts} réussites).`,
        suggestedAction:
          'Refaire ensemble un exemple résolu sur papier avant de reprendre l’entraînement autonome.',
        priority: 70 - np.masteryScore,
      });
    }
  }

  const humanHelpPoints = [...helpMap.values()]
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 3);

  // 4. Independent Accuracy Rate & Programme Coverage
  let totalAttempts = 0;
  let totalCorrect = 0;
  for (const np of Object.values(db.notions)) {
    if (!np) continue;
    const att = Number.isFinite(np.attempts) ? Math.max(0, Math.trunc(np.attempts)) : 0;
    const cor = Number.isFinite(np.correct)
      ? Math.max(0, Math.min(att, Math.trunc(np.correct)))
      : 0;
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
    if (db.notions[nid]?.seen) seenNotionsCount += 1;
  }
  const coveragePercent =
    totalNotionsCount > 0
      ? Math.max(0, Math.min(100, Math.round((seenNotionsCount / totalNotionsCount) * 100)))
      : 0;

  // 5. Calibrated Parent-only /20 estimation (requires >= MIN_ESTIMATE_ATTEMPTS OR >= 1 Contrôle Blanc)
  const cbResults = (db.controleBlancResults || []).filter(
    (r) => r && typeof r.score20 === 'number' && Number.isFinite(r.score20),
  );
  const hasEnoughAttempts = totalAttempts >= MIN_ESTIMATE_ATTEMPTS;
  const hasCb = cbResults.length >= 1;

  let estimatedScore20: number | null = null;
  if (hasEnoughAttempts || hasCb) {
    const practiceAvg20 = hasEnoughAttempts ? (totalCorrect / totalAttempts) * 20 : null;
    const cbAvg20 = hasCb
      ? cbResults.reduce((s, r) => s + Math.max(0, Math.min(20, r.score20)), 0) / cbResults.length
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
      const clamped = Math.max(0, Math.min(20, rawScore20));
      estimatedScore20 = Math.round(clamped * 10) / 10;
    }
  }

  return {
    generatedDate: todayIso,
    weeklySessions: recentSessions.length,
    weeklyMinutes,
    activeDays7: activeDaySet.size,
    examReadiness,
    estimatedScore20,
    humanHelpPoints,
    overconfidenceAlerts,
    streak: { ...db.streak },
    gradedAttempts: totalAttempts,
    sampleCount: totalAttempts,
    minAttemptsRequired: MIN_ESTIMATE_ATTEMPTS,
    minSampleThreshold: MIN_ESTIMATE_ATTEMPTS,
    controleBlancCount: cbResults.length,
    accuracyPercent,
    coveragePercent,
    seenNotionsCount,
    totalNotionsCount,
  };
}

/**
 * Generates a standalone, 100% offline, XSS-safe printable HTML Parent Report (0 external links/fonts/scripts).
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
      ? `${digest.estimatedScore20.toFixed(1)} / 20`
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
              <td><strong>${escapeHtml(ex.title)}</strong> (${escapeHtml(SUBJECT_NAMES[ex.subjectId])})</td>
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
              `<li><strong>${escapeHtml(SUBJECT_NAMES[a.subjectId])} — ${escapeHtml(a.label)}</strong> : ${a.count} fois « Sûr mais faux » (dernier : ${escapeHtml(a.lastSeenDate)})</li>`,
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

  <h2>2. Points où votre aide humaine est la plus utile</h2>
  ${helpHtml}

  <h2>3. Illusions de compétence (« Sûr mais faux »)</h2>
  ${illusionsHtml}
</body>
</html>`;
}
