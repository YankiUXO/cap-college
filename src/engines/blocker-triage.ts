import type { ContentIndex } from '../core/content-index';
import type {
  BlockerPrereq,
  BlockerResult,
  Chapter,
  MethodItem,
  NotionNode,
  SubjectId,
} from '../core/types';
import { plainTitle, stripHtml } from '../core/sanitize';

export type { BlockerPrereq, BlockerResult };

function stripHtmlDeep(str: string): string {
  let cur = str;
  for (let i = 0; i < 8; i += 1) {
    const next = stripHtml(cur);
    if (next === cur) break;
    cur = next;
  }
  return cur.trim();
}

function normQuery(str: string): string {
  return stripHtmlDeep(str)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveBlockerPrereq(p: NotionNode, index: ContentIndex): BlockerPrereq | null {
  const directCh = p.chapterId ? index.getChapter(p.chapterId) : null;
  let resolvedCh = directCh;

  if (!resolvedCh && p.subjectId) {
    const bridges = index
      .getChapters({ subjectId: p.subjectId })
      .filter((c) => c.isBridge5e);
    if (bridges.length > 0) {
      const subDomain =
        p.subjectId === 'hg' && p.chapterId
          ? /^g/i.test(p.chapterId)
            ? 'geo'
            : /^h/i.test(p.chapterId)
              ? 'hist'
              : undefined
          : undefined;
      resolvedCh =
        (subDomain ? bridges.find((c) => c.subDomain === subDomain) : undefined) ??
        bridges[0] ??
        null;
    }
  }

  if (!resolvedCh) return null;

  return {
    id: p.id,
    label: p.label,
    chapterId: resolvedCh.id,
    subjectId: resolvedCh.subjectId,
  };
}

function buildResultForChapterMethod(
  ch: Chapter,
  method: MethodItem | undefined,
  subjectName: string,
  index: ContentIndex,
  query: string,
  score: number,
): BlockerResult {
  const notionId = method?.notionId || ch.defaultNotion || '';
  const prereqNodes = notionId ? index.getPrerequisites(notionId).slice(0, 3) : [];
  const prereqs: BlockerPrereq[] = [];
  for (const p of prereqNodes) {
    const resolved = resolveBlockerPrereq(p, index);
    if (resolved) prereqs.push(resolved);
  }
  const matchedEx =
    (method?.workedExampleId
      ? ch.workedExamples.find((w) => w.id === method.workedExampleId)
      : undefined) ?? ch.workedExamples[0];
  const workedExampleHtml = matchedEx?.html;
  const workedExampleInlineFigs = matchedEx?.inlineFigs;
  const safeChapterTitle = stripHtmlDeep(plainTitle(ch.title));
  const ifAsked = method?.ifAsked || `Comment réussir : ${safeChapterTitle}`;
  const methodText =
    method?.method ||
    ch.synth.rules[0]?.body ||
    ch.keys[0] ||
    'Identifie les données utiles de l’énoncé puis applique la propriété du chapitre.';
  const trapText =
    method?.trap ||
    ch.pitfalls[0]?.html ||
    'Relis bien la question et vérifie les unités ou les signes avant de conclure.';

  const cleanQuery = stripHtmlDeep(query);

  return {
    id: method ? method.id : `${ch.id}:chapter`,
    subjectId: ch.subjectId,
    subjectName,
    chapterId: ch.id,
    chapterTitle: safeChapterTitle,
    notionId,
    method,
    ifAsked,
    methodText,
    trapText,
    workedExampleHtml,
    workedExampleInlineFigs,
    prereqs,
    prereqLabels: prereqNodes.map((p) => p.label),
    score,
    socraticContext: {
      grade: '4e',
      subjectName,
      chapterTitle: safeChapterTitle,
      notionLabel: notionId ? index.getNotion(notionId)?.label : undefined,
      methodIfAsked: stripHtmlDeep(plainTitle(ifAsked)),
      methodSteps: stripHtmlDeep(plainTitle(methodText)),
      commonTrap: stripHtmlDeep(plainTitle(trapText)),
      studentQuestion: cleanQuery || `Je bloque sur : ${safeChapterTitle}`,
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
