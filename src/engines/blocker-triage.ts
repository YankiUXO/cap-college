import type { ContentIndex } from '../core/content-index';
import type { Chapter, MethodItem, SocraticPromptContext, SubjectId } from '../core/types';
import { plainTitle } from '../core/sanitize';

export interface BlockerResult {
  id: string;
  subjectId: SubjectId;
  subjectName: string;
  chapterId: string;
  chapterTitle: string;
  notionId: string;
  method?: MethodItem;
  ifAsked: string;
  methodText: string;
  trapText: string;
  workedExampleHtml?: string;
  prereqLabels: string[];
  score: number;
  socraticContext: SocraticPromptContext;
}

function normQuery(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildResultForChapterMethod(
  ch: Chapter,
  method: MethodItem | undefined,
  subjectName: string,
  index: ContentIndex,
  query: string,
  score: number,
): BlockerResult {
  const notionId = method?.notionId || ch.defaultNotion;
  const prereqs = index.getPrerequisites(notionId).slice(0, 3);
  const workedExampleHtml = ch.workedExamples[0]?.html;
  const ifAsked = method?.ifAsked || `Comment réussir : ${plainTitle(ch.title)}`;
  const methodText =
    method?.method ||
    ch.synth.rules[0]?.body ||
    ch.keys[0] ||
    'Identifie les données utiles de l’énoncé puis applique la propriété du chapitre.';
  const trapText =
    method?.trap ||
    ch.pitfalls[0]?.html ||
    'Relis bien la question et vérifie les unités ou les signes avant de conclure.';

  return {
    id: method ? method.id : `${ch.id}:chapter`,
    subjectId: ch.subjectId,
    subjectName,
    chapterId: ch.id,
    chapterTitle: plainTitle(ch.title),
    notionId,
    method,
    ifAsked: plainTitle(ifAsked),
    methodText: plainTitle(methodText),
    trapText: plainTitle(trapText),
    workedExampleHtml,
    prereqLabels: prereqs.map((p) => p.label),
    score,
    socraticContext: {
      grade: '4e',
      subjectName,
      chapterTitle: plainTitle(ch.title),
      notionLabel: index.getNotion(notionId)?.label,
      methodIfAsked: plainTitle(ifAsked),
      methodSteps: plainTitle(methodText),
      commonTrap: plainTitle(trapText),
      studentQuestion: query.trim() || `Je bloque sur : ${plainTitle(ch.title)}`,
    },
  };
}

/**
 * Offline "Je bloque sur un devoir" triage engine.
 * Searches across `synth.methods` (ifAsked/method/trap), chapter titles, themes,
 * and notions to immediately surface actionable method cards + worked examples + prereqs.
 */
export function searchHomeworkBlockers(
  rawQuery: string,
  index: ContentIndex,
  opts: { subjectId?: SubjectId; limit?: number } = {},
): BlockerResult[] {
  const limit = opts.limit ?? 8;
  const trimmedRaw = rawQuery.trim();
  const q = normQuery(trimmedRaw);
  const tokens = q ? q.split(' ').filter((t) => t.length >= 2) : [];
  const chapters = index.getChapters(opts.subjectId ? { subjectId: opts.subjectId } : {});
  const results: BlockerResult[] = [];

  if (!trimmedRaw) {
    // Default helpful quick starters ONLY when search box is genuinely empty
    for (const ch of chapters.slice(0, limit)) {
      const sub = index.getSubject(ch.subjectId);
      results.push(
        buildResultForChapterMethod(
          ch,
          ch.synth.methods[0],
          sub?.name ?? ch.subjectId,
          index,
          '',
          10,
        ),
      );
    }
    return results;
  }

  if (!q) {
    return [];
  }

  const STOPWORDS = new Set([
    'le', 'la', 'les', 'un', 'une', 'des', 'du', 'de', 'au', 'aux',
    'et', 'ou', 'en', 'sur', 'dans', 'par', 'pour', 'avec', 'sans', 'mon', 'ma', 'mes',
  ]);
  const meaningfulTokens = tokens.filter((t) => t.length >= 2 && !STOPWORDS.has(t));
  const checkTokens = meaningfulTokens.length > 0 ? meaningfulTokens : tokens;

  for (const ch of chapters) {
    const sub = index.getSubject(ch.subjectId);
    const subName = sub?.name ?? ch.subjectId;
    const chHaystack = normQuery(`${ch.title} ${ch.theme} ${subName}`);

    let matchedMethod = false;
    for (const m of ch.synth.methods) {
      const mHaystack = normQuery(`${m.ifAsked} ${m.method} ${m.trap} ${ch.title} ${subName}`);
      if (checkTokens.length > 0 && !checkTokens.every((tok) => mHaystack.includes(tok))) {
        continue;
      }
      let score = 0;
      if (mHaystack.includes(q)) score += 30;
      for (const tok of checkTokens) {
        if (normQuery(m.ifAsked).includes(tok)) score += 14;
        else if (normQuery(ch.title).includes(tok)) score += 12;
        else if (mHaystack.includes(tok)) score += 6;
      }
      if (score > 0) {
        matchedMethod = true;
        results.push(buildResultForChapterMethod(ch, m, subName, index, rawQuery, score));
      }
    }

    if (!matchedMethod) {
      if (checkTokens.length > 0 && !checkTokens.every((tok) => chHaystack.includes(tok))) {
        continue;
      }
      let score = 0;
      if (chHaystack.includes(q)) score += 20;
      for (const tok of checkTokens) {
        if (chHaystack.includes(tok)) score += 9;
      }
      if (score > 0) {
        results.push(
          buildResultForChapterMethod(ch, ch.synth.methods[0], subName, index, rawQuery, score),
        );
      }
    }
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, limit);
}
