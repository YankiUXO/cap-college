import type {
  Chapter,
  FadingCard,
  GradeLevel,
  GradeMeta,
  GradePack,
  LanguageBank,
  MethodItem,
  NotionNode,
  PaperPencilCard,
  SubjectId,
  SubjectMeta,
  SynthesisRule,
  UserClassPack,
} from './types';
import { getGradePack, getLanguageBank } from '../data/registry';
import { plainTitle, stripHtml } from './sanitize';
import { normalizeText } from './grading';

/**
 * Multi-grade content index, 323-node prerequisite DAG, enrichment lookup,
 * prototype-safe user pack overlay, and instant offline French search engine.
 */

const VALID_LEVELS = new Set<GradeLevel>(['6e', '5e', '4e', '3e']);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export type SearchDocType =
  | 'chapter'
  | 'method'
  | 'notion'
  | 'rule'
  | 'irregularVerb'
  | 'grammar'
  | 'glossary';

const TYPE_PRIORITY: Readonly<Record<SearchDocType, number>> = {
  chapter: 10,
  method: 9,
  notion: 8,
  rule: 7,
  irregularVerb: 6,
  grammar: 5,
  glossary: 3,
};

export interface IndexedChapter extends Chapter {
  sid: SubjectId;
  idx: number;
  isBridge5e: boolean;
  plainTitle: string;
  _pack?: string;
}

export interface IndexedSubject extends SubjectMeta {
  chapters: IndexedChapter[];
  _pack?: string;
}

export interface IndexedRule extends SynthesisRule {
  id: string;
  chapterId: string;
  subjectId: SubjectId;
}

export interface ChapterFilter {
  level?: GradeLevel | 'all' | '' | null | readonly (GradeLevel | 'all' | string)[];
  subjectId?: SubjectId | 'all' | string | null;
  sid?: SubjectId | 'all' | string | null;
  subDomain?: 'hist' | 'geo' | 'emc' | 'all' | string | null;
}

export interface NotionFilter {
  subjectId?: SubjectId | 'all' | string | null;
  level?: GradeLevel | 'all' | string | null;
  chapterId?: string | null;
  includePrereqRefs?: boolean;
}

export interface MethodFilter {
  subjectId?: SubjectId | 'all' | string | null;
  chapterId?: string | null;
  notionId?: string | null;
}

export interface RuleFilter {
  subjectId?: SubjectId | 'all' | string | null;
  chapterId?: string | null;
  kind?: SynthesisRule['kind'] | null;
}

export interface EnrichmentFilter {
  subjectId?: SubjectId | 'all' | string | null;
  chapterId?: string | null;
  notionId?: string | null;
  methodId?: string | null;
  tier?: 1 | 2 | 3 | 4;
}

export interface PrereqChainOptions {
  maxDepth?: number;
}

export interface SearchOptions {
  level?: GradeLevel | 'all' | string | null;
  subjectId?: SubjectId | 'all' | string | null;
  types?: readonly SearchDocType[];
  limit?: number;
}

export interface SearchVerbInfo {
  base: string;
  pret: string;
  pp: string;
  fr: string;
  family: string | null;
}

export interface SearchResult {
  type: SearchDocType;
  id: string;
  title: string;
  subtitle: string;
  level: GradeLevel | null;
  subjectId: SubjectId | string | null;
  chapterId: string | null;
  score: number;
  subDomain?: 'hist' | 'geo' | 'emc' | null;
  lang?: string | null;
  methodId?: string;
  verb?: SearchVerbInfo;
}

export interface LegacySubjectPackInput {
  id: string;
  name?: string;
  shortName?: string;
  color?: string;
  desc?: string;
  chapters?: Chapter[];
}

export interface LegacyUserPackInput {
  id?: string;
  name?: string;
  version?: string;
  subjects?: LegacySubjectPackInput[];
  chapters?: Chapter[];
  notions?: NotionNode[];
}

export type UserPackOverlayInput = UserClassPack | LegacyUserPackInput;

export interface CreateContentIndexOptions {
  grade?: GradeLevel;
  gradePack?: GradePack;
  languageBank?: LanguageBank;
  userPacks?: readonly UserPackOverlayInput[];
}

export interface ContentIndex {
  getSubjects(): IndexedSubject[];
  getSubject(subjectId: string): IndexedSubject | null;
  getChapters(filter?: ChapterFilter): IndexedChapter[];
  getChapter(chapterId: string): IndexedChapter | null;
  getNotion(notionId: string): NotionNode | null;
  getNotions(filter?: NotionFilter): NotionNode[];
  getNotionsForChapter(chapterId: string): NotionNode[];
  getPrereqs(notionId: string): NotionNode[];
  getPrerequisites(notionId: string): NotionNode[];
  getTransitivePrereqs(notionId: string, opts?: PrereqChainOptions): NotionNode[];
  getPrerequisiteChain(notionId: string, opts?: PrereqChainOptions): NotionNode[];
  getDependents(notionId: string): NotionNode[];
  getDependentNotions(notionId: string): NotionNode[];
  getMethod(methodId: string): MethodItem | null;
  getMethods(filter?: MethodFilter): MethodItem[];
  getMethodsForChapter(chapterId: string): MethodItem[];
  getRules(filter?: RuleFilter): IndexedRule[];
  getFadingCard(id: string): FadingCard | null;
  getFadingCards(filter?: EnrichmentFilter): FadingCard[];
  getPaperPencilCard(id: string): PaperPencilCard | null;
  getPaperPencilCards(filter?: EnrichmentFilter): PaperPencilCard[];
  getLanguageData(): LanguageBank;
  getMeta(): GradeMeta;
  searchContent(query: string, opts?: SearchOptions): SearchResult[];
  searchAll(query: string, opts?: SearchOptions): SearchResult[];
  applyUserPacks(packs?: readonly UserPackOverlayInput[]): ContentIndex;
  reloadUserPacks(packs?: readonly UserPackOverlayInput[]): ContentIndex;
}

interface InternalSearchDoc {
  type: SearchDocType;
  id: string;
  title: string;
  subtitle: string;
  level: GradeLevel | null;
  levels: GradeLevel[] | null;
  subjectId: SubjectId | string | null;
  chapterId: string | null;
  subDomain?: 'hist' | 'geo' | 'emc' | null;
  lang?: string | null;
  methodId?: string;
  verb?: SearchVerbInfo;
  titleKey: string;
  haystack: string;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isSafeId(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0 && !FORBIDDEN_KEYS.has(v.trim());
}

function normalizeLevelOrNull(level: unknown): GradeLevel | null {
  if (typeof level !== 'string') return null;
  const norm = level.trim().toLowerCase();
  return VALID_LEVELS.has(norm as GradeLevel) ? (norm as GradeLevel) : null;
}

/**
 * Accent-, ligature-, superscript-, and punctuation-insensitive search key helper.
 * Uses NFKD so Unicode ordinal superscripts (`ᵉ`, `²`) decompose cleanly and folds `œ`/`æ`.
 */
export function toSearchKey(str: unknown): string {
  return normalizeText(
    stripHtml(str)
      .replace(/œ/gi, 'oe')
      .replace(/æ/gi, 'ae')
      .normalize('NFKD')
  )
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * Infer chapter collège level (`'6e' | '5e' | '4e' | '3e'`); defaults to `'4e'`.
 */
export function inferLevel(ch: unknown): GradeLevel {
  if (isPlainObject(ch)) {
    const explicit = normalizeLevelOrNull(ch['level']);
    if (explicit) return explicit;
  }
  return '4e';
}

/**
 * Infer Histoire-Géographie & EMC sub-domain (`'hist' | 'geo' | 'emc' | null`).
 */
export function inferSubDomain(
  ch: unknown,
  subjectId?: string
): 'hist' | 'geo' | 'emc' | null {
  const rec = isPlainObject(ch) ? ch : {};
  if (typeof rec['subDomain'] === 'string' && rec['subDomain'].trim()) {
    const sd = rec['subDomain'].trim().toLowerCase();
    if (sd === 'hist' || sd === 'geo' || sd === 'emc') return sd;
  }
  const sid =
    subjectId ||
    (typeof rec['subjectId'] === 'string'
      ? rec['subjectId']
      : typeof rec['sid'] === 'string'
        ? rec['sid']
        : '');
  if (sid !== 'hg') return null;

  const id = String(rec['id'] || '');
  if (/^emc/i.test(id)) return 'emc';
  if (/^g(?:_|\d)/i.test(id)) return 'geo';
  if (/^h(?:_|\d)/i.test(id)) return 'hist';

  const theme = normalizeText(rec['theme'] || '');
  if (theme.startsWith('emc')) return 'emc';
  if (theme.startsWith('geographie')) return 'geo';
  if (theme.startsWith('histoire')) return 'hist';
  return null;
}

function wrapSubjectMeta(rawSub: SubjectMeta, fromPack: string | null): IndexedSubject {
  const base: IndexedSubject = {
    ...rawSub,
    chapters: [],
  };
  if (fromPack) base._pack = fromPack;
  return base;
}

function wrapChapter(
  rawCh: Chapter,
  sid: SubjectId,
  idx: number,
  fromPack: string | null,
  normalizedId?: string
): IndexedChapter {
  const id = normalizedId ?? rawCh.id.trim();
  const subDomain = inferSubDomain({ ...rawCh, id }, sid);
  const wrapped: IndexedChapter = {
    ...rawCh,
    id,
    sid,
    subjectId: sid,
    idx,
    level: inferLevel(rawCh),
    subDomain: subDomain ?? undefined,
    isBridge5e: /_5e$/.test(id),
    plainTitle: plainTitle(rawCh.title || id),
  };
  if (fromPack) wrapped._pack = fromPack;
  return wrapped;
}

function wrapNotion(rawNotion: NotionNode): NotionNode {
  const id = typeof rawNotion.id === 'string' ? rawNotion.id.trim() : rawNotion.id;
  const chapterId =
    typeof rawNotion.chapterId === 'string'
      ? isSafeId(rawNotion.chapterId)
        ? rawNotion.chapterId.trim()
        : ''
      : rawNotion.chapterId;
  const subjectId =
    typeof rawNotion.subjectId === 'string' && isSafeId(rawNotion.subjectId)
      ? (rawNotion.subjectId.trim() as SubjectId)
      : rawNotion.subjectId;
  return {
    ...rawNotion,
    id,
    chapterId,
    subjectId,
    prereqs: Array.isArray(rawNotion.prereqs)
      ? rawNotion.prereqs
          .filter((pid): pid is string => isSafeId(pid))
          .map((pid) => pid.trim())
      : [],
  };
}

/**
 * Create an isolated, immutable-base ContentIndex instance for any registered or synthetic GradePack.
 */
export function createContentIndex(options: CreateContentIndexOptions = {}): ContentIndex {
  const baseGradePack: GradePack = options.gradePack ?? getGradePack(options.grade ?? '4e');
  const baseLanguageBank: LanguageBank = options.languageBank ?? getLanguageBank();

  let subjectMap = new Map<string, IndexedSubject>();
  let chapterMap = new Map<string, IndexedChapter>();
  let notionMap = new Map<string, NotionNode>();
  let chapterNotionsMap = new Map<string, NotionNode[]>();
  let dependentsMap = new Map<string, NotionNode[]>();
  let methodMap = new Map<string, MethodItem>();
  let chapterMethodsMap = new Map<string, MethodItem[]>();
  let rulesList: IndexedRule[] = [];
  let fadingMap = new Map<string, FadingCard>();
  let paperPencilMap = new Map<string, PaperPencilCard>();
  let searchDocs: InternalSearchDoc[] = [];

  function rebuild(userPacks: readonly UserPackOverlayInput[] = []): void {
    subjectMap = new Map();
    chapterMap = new Map();
    notionMap = new Map();
    chapterNotionsMap = new Map();
    dependentsMap = new Map();
    methodMap = new Map();
    chapterMethodsMap = new Map();
    rulesList = [];
    fadingMap = new Map();
    paperPencilMap = new Map();
    searchDocs = [];

    const chPosBySub = new Map<string, Map<string, number>>();

    function detachChapterFromSubject(prevSid: string, chId: string): void {
      const prevSub = subjectMap.get(prevSid);
      const prevPos = chPosBySub.get(prevSid);
      if (!prevSub || !prevPos || !prevPos.has(chId)) return;
      const removeIdx = prevPos.get(chId);
      if (removeIdx === undefined) return;
      prevSub.chapters.splice(removeIdx, 1);
      prevPos.clear();
      for (let i = 0; i < prevSub.chapters.length; i += 1) {
        const existing = prevSub.chapters[i]!;
        const updated: IndexedChapter =
          existing.idx === i ? existing : { ...existing, idx: i };
        prevSub.chapters[i] = updated;
        prevPos.set(updated.id, i);
        chapterMap.set(updated.id, updated);
      }
      prevSub.chapterCount = prevSub.chapters.length;
    }

    function ensureSubject(rawMeta: SubjectMeta, fromPack: string | null): void {
      if (!isSafeId(rawMeta.id)) return;
      if (!subjectMap.has(rawMeta.id)) {
        subjectMap.set(rawMeta.id, wrapSubjectMeta(rawMeta, fromPack));
        chPosBySub.set(rawMeta.id, new Map());
      }
    }

    function upsertChapter(sid: SubjectId, rawCh: Chapter, fromPack: string | null): void {
      if (!isPlainObject(rawCh) || !isSafeId(rawCh.id) || !isSafeId(sid)) return;
      const id = rawCh.id.trim();
      const subView = subjectMap.get(sid);
      const posMap = chPosBySub.get(sid);
      if (!subView || !posMap) return;

      if (posMap.has(id)) {
        const existingIdx = posMap.get(id)!;
        const wrapped = wrapChapter(rawCh, sid, existingIdx, fromPack, id);
        subView.chapters[existingIdx] = wrapped;
        chapterMap.set(id, wrapped);
        return;
      }

      // Cross-subject collision guard: keep global chapterId unique
      const prev = chapterMap.get(id);
      if (prev && prev.sid !== sid) {
        detachChapterFromSubject(prev.sid, id);
      }

      const newIdx = subView.chapters.length;
      const wrapped = wrapChapter(rawCh, sid, newIdx, fromPack, id);
      subView.chapters.push(wrapped);
      posMap.set(id, newIdx);
      chapterMap.set(id, wrapped);
      subView.chapterCount = subView.chapters.length;
    }

    // 1. Base subjects & chapters in canonical subjectOrder
    const order = Array.isArray(baseGradePack.meta?.subjectOrder)
      ? baseGradePack.meta.subjectOrder
      : (Object.keys(baseGradePack.subjects) as SubjectId[]);

    for (const sid of order) {
      if (!isSafeId(sid) || !Object.hasOwn(baseGradePack.subjects, sid)) continue;
      const sp = baseGradePack.subjects[sid];
      if (!sp) continue;
      ensureSubject(sp.subject, null);
      for (const ch of sp.chapters) {
        upsertChapter(sid, ch, null);
      }
    }

    // 2. Base notions DAG
    if (Array.isArray(baseGradePack.notions)) {
      for (const rawNotion of baseGradePack.notions) {
        if (!isPlainObject(rawNotion) || !isSafeId(rawNotion.id)) continue;
        notionMap.set(rawNotion.id, wrapNotion(rawNotion));
      }
    }

    // 3. Enrichment cards (fading & paper-pencil)
    if (baseGradePack.enrichment) {
      for (const card of baseGradePack.enrichment.fading ?? []) {
        if (isPlainObject(card) && isSafeId(card.id)) {
          fadingMap.set(card.id, { ...card });
        }
      }
      for (const card of baseGradePack.enrichment.paperPencil ?? []) {
        if (isPlainObject(card) && isSafeId(card.id)) {
          paperPencilMap.set(card.id, { ...card });
        }
      }
    }

    // 4. Prototype-safe User Pack Overlay (supports BOTH UserClassPack and legacy { subjects: [...] })
    const safePacks = Array.isArray(userPacks) ? userPacks : [];
    for (const pack of safePacks) {
      if (!isPlainObject(pack)) continue;
      const packNameRaw = pack['name'];
      const packLabel =
        typeof packNameRaw === 'string' && packNameRaw.trim() ? packNameRaw.trim() : 'Pack';

      // Shape A: Cap 4e `UserClassPack` with flat `chapters: Chapter[]`
      if (Array.isArray(pack['chapters'])) {
        for (const rawCh of pack['chapters']) {
          if (!isPlainObject(rawCh) || !isSafeId(rawCh['id'])) continue;
          const rawSid = rawCh['subjectId'] ?? rawCh['sid'];
          if (!isSafeId(rawSid)) continue;
          const sid = rawSid.trim() as SubjectId;
          if (!subjectMap.has(sid)) {
            ensureSubject(
              {
                id: sid,
                name: sid,
                shortName: sid,
                color: '#2563eb',
                desc: '',
                chapterCount: 0,
              },
              packLabel
            );
          }
          upsertChapter(sid, rawCh as unknown as Chapter, packLabel);
        }
      }

      // Shape B: Legacy V5–V9 pack with `subjects: [{ id, name?, chapters }]`
      if (Array.isArray(pack['subjects'])) {
        for (const rawSub of pack['subjects']) {
          if (!isPlainObject(rawSub) || !isSafeId(rawSub['id'])) continue;
          const sid = rawSub['id'].trim() as SubjectId;
          if (!subjectMap.has(sid)) {
            ensureSubject(
              {
                id: sid,
                name: typeof rawSub['name'] === 'string' && rawSub['name'] ? rawSub['name'] : sid,
                shortName:
                  typeof rawSub['shortName'] === 'string' && rawSub['shortName']
                    ? rawSub['shortName']
                    : typeof rawSub['name'] === 'string' && rawSub['name']
                      ? rawSub['name']
                      : sid,
                color:
                  typeof rawSub['color'] === 'string' && rawSub['color']
                    ? rawSub['color']
                    : '#2563eb',
                desc: typeof rawSub['desc'] === 'string' ? rawSub['desc'] : '',
                chapterCount: 0,
              },
              packLabel
            );
          }
          if (Array.isArray(rawSub['chapters'])) {
            for (const rawCh of rawSub['chapters']) {
              if (!isPlainObject(rawCh) || !isSafeId(rawCh['id'])) continue;
              upsertChapter(sid, rawCh as unknown as Chapter, packLabel);
            }
          }
        }
      }

      // Optional notions inside pack
      if (Array.isArray(pack['notions'])) {
        for (const rawNotion of pack['notions']) {
          if (!isPlainObject(rawNotion) || !isSafeId(rawNotion['id'])) continue;
          const nid = rawNotion['id'].trim();
          notionMap.set(nid, wrapNotion({ ...(rawNotion as unknown as NotionNode), id: nid }));
        }
      }
    }

    // 5. Build chapterNotionsMap + reverse dependentsMap
    const byChapterId = new Map<string, NotionNode[]>();
    for (const notion of notionMap.values()) {
      if (isSafeId(notion.chapterId)) {
        let arr = byChapterId.get(notion.chapterId);
        if (!arr) {
          arr = [];
          byChapterId.set(notion.chapterId, arr);
        }
        arr.push(notion);
      }
      // Reverse edges: for each prereq pid of `notion`, `notion` is a dependent of `pid`
      const seenPrereqs = new Set<string>([notion.id]);
      for (const pid of notion.prereqs) {
        if (!isSafeId(pid) || seenPrereqs.has(pid) || !notionMap.has(pid)) continue;
        seenPrereqs.add(pid);
        let deps = dependentsMap.get(pid);
        if (!deps) {
          deps = [];
          dependentsMap.set(pid, deps);
        }
        deps.push(notion);
      }
    }

    for (const ch of chapterMap.values()) {
      const seen = new Set<string>();
      const list: NotionNode[] = [];
      if (Array.isArray(ch.notions)) {
        for (const nid of ch.notions) {
          if (!isSafeId(nid)) continue;
          const cleanNid = nid.trim();
          if (seen.has(cleanNid)) continue;
          const n = notionMap.get(cleanNid);
          if (n) {
            seen.add(cleanNid);
            list.push(n);
          }
        }
      }
      const attached = byChapterId.get(ch.id);
      if (attached) {
        for (const n of attached) {
          if (!seen.has(n.id)) {
            seen.add(n.id);
            list.push(n);
          }
        }
      }
      if (list.length > 0) {
        chapterNotionsMap.set(ch.id, list);
      }
    }

    // 6. Index all methods & rules across chapters
    for (const ch of chapterMap.values()) {
      const methods = Array.isArray(ch.synth?.methods) ? ch.synth.methods : [];
      const chMethodList: MethodItem[] = [];
      methods.forEach((m, idx) => {
        if (!isPlainObject(m)) return;
        const mid = isSafeId(m.id) ? m.id : `${ch.id}:m${idx}`;
        if (FORBIDDEN_KEYS.has(mid)) return;
        const normalizedMethod: MethodItem = {
          id: mid,
          chapterId: ch.id,
          subjectId: ch.sid,
          ifAsked: String(m.ifAsked ?? ''),
          method: String(m.method ?? ''),
          trap: String(m.trap ?? ''),
        };
        if (isSafeId(m.notionId)) {
          normalizedMethod.notionId = m.notionId.trim();
        }
        if (isSafeId(m.workedExampleId)) {
          normalizedMethod.workedExampleId = m.workedExampleId.trim();
        }
        methodMap.set(mid, normalizedMethod);
        chMethodList.push(normalizedMethod);
      });
      if (chMethodList.length > 0) {
        chapterMethodsMap.set(ch.id, chMethodList);
      }

      const rules = Array.isArray(ch.synth?.rules) ? ch.synth.rules : [];
      rules.forEach((r, idx) => {
        if (!isPlainObject(r)) return;
        rulesList.push({
          id: `${ch.id}:r${idx}`,
          chapterId: ch.id,
          subjectId: ch.sid,
          kind: r.kind || 'rule',
          title: String(r.title ?? ''),
          body: String(r.body ?? ''),
        });
      });
    }

    // 7. Build pre-normalized offline French search index
    buildSearchDocs();
  }

  function buildSearchDocs(): void {
    const docs: InternalSearchDoc[] = [];

    // 1. Chapters
    for (const ch of chapterMap.values()) {
      const sub = subjectMap.get(ch.sid);
      const title = ch.plainTitle || plainTitle(ch.title || ch.id);
      const subtitle = plainTitle(ch.theme || sub?.name || '');
      docs.push({
        type: 'chapter',
        id: ch.id,
        title,
        subtitle,
        level: ch.level,
        levels: null,
        subjectId: ch.sid,
        chapterId: ch.id,
        subDomain: ch.subDomain ?? null,
        titleKey: toSearchKey(ch.title || ch.id),
        haystack: toSearchKey([ch.title, ch.theme, ch.id, sub?.name].filter(Boolean).join(' ')),
      });
    }

    // 2. Methods (262 MethodItems — ifAsked, method, trap)
    for (const m of methodMap.values()) {
      const ch = chapterMap.get(m.chapterId);
      const cleanIfAsked = plainTitle(m.ifAsked);
      const cleanMethod = stripHtml(m.method);
      const cleanTrap = stripHtml(m.trap);
      docs.push({
        type: 'method',
        id: m.id,
        methodId: m.id,
        title: cleanIfAsked || m.id,
        subtitle: cleanMethod.slice(0, 180),
        level: ch?.level ?? '4e',
        levels: null,
        subjectId: m.subjectId,
        chapterId: m.chapterId,
        subDomain: ch?.subDomain ?? null,
        titleKey: toSearchKey(m.ifAsked),
        haystack: toSearchKey(
          [m.ifAsked, cleanMethod, cleanTrap, ch?.title, m.id].filter(Boolean).join(' ')
        ),
      });
    }

    // 3. Notions (323 DAG nodes)
    for (const n of notionMap.values()) {
      const ch = n.chapterId ? chapterMap.get(n.chapterId) : undefined;
      const title = plainTitle(n.label || n.id);
      docs.push({
        type: 'notion',
        id: n.id,
        title,
        subtitle: ch ? ch.plainTitle : '',
        level: normalizeLevelOrNull(n.level) ?? ch?.level ?? null,
        levels: null,
        subjectId: n.subjectId || ch?.sid || null,
        chapterId: n.chapterId || null,
        subDomain: ch?.subDomain ?? null,
        titleKey: toSearchKey(n.label || n.id),
        haystack: toSearchKey([n.label, n.id, ch?.title].filter(Boolean).join(' ')),
      });
    }

    // 4. Synthesis Rules (262 rules)
    for (const r of rulesList) {
      const ch = chapterMap.get(r.chapterId);
      const cleanTitle = plainTitle(r.title);
      const cleanBody = stripHtml(r.body);
      if (!cleanTitle && !cleanBody) continue;
      docs.push({
        type: 'rule',
        id: r.id,
        title: cleanTitle || r.id,
        subtitle: cleanBody.slice(0, 180),
        level: ch?.level ?? '4e',
        levels: null,
        subjectId: r.subjectId,
        chapterId: r.chapterId,
        subDomain: ch?.subDomain ?? null,
        titleKey: toSearchKey(r.title),
        haystack: toSearchKey([r.title, cleanBody, ch?.title].filter(Boolean).join(' ')),
      });
    }

    // 5. Chapter Glossary & Chapter Vocabulary
    for (const ch of chapterMap.values()) {
      const chRec = ch as unknown as Record<string, unknown>;
      const rawGlossary = Array.isArray(ch.glossary)
        ? ch.glossary
        : Array.isArray(chRec['gl'])
          ? (chRec['gl'] as unknown[])
          : [];
      for (let i = 0; i < rawGlossary.length; i += 1) {
        const entry = rawGlossary[i];
        let term = '';
        let def = '';
        if (Array.isArray(entry)) {
          term = String(entry[0] ?? '');
          def = String(entry[1] ?? '');
        } else if (isPlainObject(entry)) {
          term = String(entry['term'] ?? entry['word'] ?? '');
          def = String(entry['def'] ?? entry['definition'] ?? '');
        }
        const cleanTerm = plainTitle(term);
        if (!cleanTerm) continue;
        const cleanDef = stripHtml(def);
        docs.push({
          type: 'glossary',
          id: `${ch.id}:gl:${i}`,
          title: cleanTerm,
          subtitle: cleanDef,
          level: ch.level,
          levels: null,
          subjectId: ch.sid,
          chapterId: ch.id,
          subDomain: ch.subDomain ?? null,
          titleKey: toSearchKey(term),
          haystack: toSearchKey(`${term} ${def}`),
        });
      }

      if (Array.isArray(ch.vocabulary)) {
        for (let i = 0; i < ch.vocabulary.length; i += 1) {
          const v = ch.vocabulary[i];
          if (!v || !v.en) continue;
          const cleanTerm = plainTitle(v.en);
          if (!cleanTerm) continue;
          const subtitle = stripHtml([v.fr, v.definition].filter(Boolean).join(' — '));
          docs.push({
            type: 'glossary',
            id: `${ch.id}:vocab:${i}`,
            title: cleanTerm,
            subtitle,
            level: ch.level,
            levels: null,
            subjectId: ch.sid,
            chapterId: ch.id,
            subDomain: ch.subDomain ?? null,
            titleKey: toSearchKey(v.en),
            haystack: toSearchKey(
              [v.en, v.fr, v.definition, v.category, v.past, v.ing].filter(Boolean).join(' ')
            ),
          });
        }
      }
    }

    // 6. Grammar Rules (34 rules)
    const rules = baseLanguageBank.grammarRules?.rules ?? [];
    for (let i = 0; i < rules.length; i += 1) {
      const r = rules[i];
      if (!r) continue;
      const title = plainTitle(r.title || r.id);
      if (!title) continue;
      const subtitle = stripHtml(r.formula || r.trap || '').slice(0, 160);
      docs.push({
        type: 'grammar',
        id: r.id || `gram:${r.lang}:${i}`,
        title,
        subtitle,
        level: normalizeLevelOrNull(r.level),
        levels: null,
        subjectId: r.lang,
        lang: r.lang,
        chapterId: r.chapterId || null,
        titleKey: toSearchKey(r.title || r.id),
        haystack: toSearchKey(
          [r.title, r.formula, r.trap, r.id, r.lang].filter(Boolean).join(' ')
        ),
      });
    }

    // 7. EN Irregular Verbs (115 verbs)
    const verbs = baseLanguageBank.enIrregularVerbs?.verbs ?? [];
    const seenVerbs = new Set<string>();
    for (const v of verbs) {
      if (!v || !v.base) continue;
      const baseKey = toSearchKey(v.base);
      if (!baseKey || seenVerbs.has(baseKey)) continue;
      seenVerbs.add(baseKey);
      const base = plainTitle(v.base);
      const pret = plainTitle(v.pret);
      const pp = plainTitle(v.pp);
      const fr = plainTitle(v.fr);
      docs.push({
        type: 'irregularVerb',
        id: v.id || `en_irr:${baseKey}`,
        title: `${base} — ${pret} — ${pp}`,
        subtitle: fr,
        level: normalizeLevelOrNull(v.level),
        levels: null,
        subjectId: 'en',
        lang: 'en',
        chapterId: null,
        verb: {
          base,
          pret,
          pp,
          fr,
          family: v.family ?? null,
        },
        titleKey: toSearchKey(`${base} ${pret} ${pp}`),
        haystack: toSearchKey([base, pret, pp, fr, v.family, v.id].filter(Boolean).join(' ')),
      });
    }

    searchDocs = docs;
  }

  // Initial build
  rebuild(options.userPacks ?? []);

  function cloneSubjectView(sub: IndexedSubject): IndexedSubject {
    return { ...sub, chapters: sub.chapters.slice() };
  }

  function getSubjects(): IndexedSubject[] {
    return Array.from(subjectMap.values(), cloneSubjectView);
  }

  function getSubject(subjectId: string): IndexedSubject | null {
    if (!isSafeId(subjectId)) return null;
    const sub = subjectMap.get(subjectId);
    return sub ? cloneSubjectView(sub) : null;
  }

  function getChapters(filter: ChapterFilter = {}): IndexedChapter[] {
    const f = isPlainObject(filter) ? filter : {};
    const rawSub =
      typeof f['subjectId'] === 'string' && f['subjectId']
        ? f['subjectId']
        : typeof f['sid'] === 'string' && f['sid']
          ? f['sid']
          : null;

    let source: IndexedChapter[];
    if (rawSub && rawSub !== 'all') {
      if (FORBIDDEN_KEYS.has(rawSub)) return [];
      const sub = subjectMap.get(rawSub);
      if (!sub) return [];
      source = sub.chapters;
    } else {
      source = [];
      for (const sub of subjectMap.values()) {
        for (const ch of sub.chapters) {
          source.push(ch);
        }
      }
    }

    let levelSet: Set<GradeLevel> | null = null;
    const rawLevel = f['level'];
    if (Array.isArray(rawLevel)) {
      if (rawLevel.length > 0) {
        const hasAll = rawLevel.some(
          (lv) => typeof lv === 'string' && lv.trim().toLowerCase() === 'all'
        );
        if (!hasAll) {
          const valid = rawLevel
            .map(normalizeLevelOrNull)
            .filter((lv): lv is GradeLevel => lv !== null);
          if (valid.length === 0) return [];
          levelSet = new Set(valid);
        }
      }
    } else if (typeof rawLevel === 'string') {
      const norm = rawLevel.trim().toLowerCase();
      if (norm && norm !== 'all') {
        const parsed = normalizeLevelOrNull(norm);
        if (!parsed) return [];
        levelSet = new Set([parsed]);
      }
    }

    const targetSubDomain =
      typeof f['subDomain'] === 'string' &&
      f['subDomain'].trim() &&
      f['subDomain'].trim().toLowerCase() !== 'all'
        ? f['subDomain'].trim().toLowerCase()
        : null;

    const out: IndexedChapter[] = [];
    for (const ch of source) {
      if (levelSet && !levelSet.has(ch.level)) continue;
      if (targetSubDomain && ch.subDomain !== targetSubDomain) continue;
      out.push(ch);
    }
    return out;
  }

  function getChapter(chapterId: string): IndexedChapter | null {
    if (!isSafeId(chapterId)) return null;
    return chapterMap.get(chapterId) ?? null;
  }

  function getNotion(notionId: string): NotionNode | null {
    if (!isSafeId(notionId)) return null;
    return notionMap.get(notionId) ?? null;
  }

  function getNotions(filter: NotionFilter = {}): NotionNode[] {
    const f = isPlainObject(filter) ? filter : {};
    const subjectId =
      typeof f['subjectId'] === 'string' && f['subjectId'] && f['subjectId'] !== 'all'
        ? f['subjectId']
        : null;
    const chapterId =
      typeof f['chapterId'] === 'string' && f['chapterId'] ? f['chapterId'] : null;
    let levelFilter: GradeLevel | null = null;
    if (typeof f['level'] === 'string') {
      const normLevel = f['level'].trim().toLowerCase();
      if (normLevel && normLevel !== 'all') {
        const parsed = normalizeLevelOrNull(normLevel);
        if (!parsed) return [];
        levelFilter = parsed;
      }
    }
    const excludeRefs = f['includePrereqRefs'] === false;

    const out: NotionNode[] = [];
    for (const n of notionMap.values()) {
      if (subjectId && n.subjectId !== subjectId) continue;
      if (chapterId && n.chapterId !== chapterId) continue;
      if (levelFilter && normalizeLevelOrNull(n.level) !== levelFilter) continue;
      if (excludeRefs && n.isPrereqRef) continue;
      out.push(n);
    }
    return out;
  }

  function getNotionsForChapter(chapterId: string): NotionNode[] {
    if (!isSafeId(chapterId)) return [];
    const list = chapterNotionsMap.get(chapterId);
    return list ? [...list] : [];
  }

  function getPrerequisites(notionId: string): NotionNode[] {
    if (!isSafeId(notionId)) return [];
    const notion = notionMap.get(notionId);
    if (!notion || notion.prereqs.length === 0) return [];
    const seen = new Set<string>([notionId]);
    const out: NotionNode[] = [];
    for (const pid of notion.prereqs) {
      if (!isSafeId(pid) || seen.has(pid)) continue;
      const prereq = notionMap.get(pid);
      if (prereq) {
        seen.add(pid);
        out.push(prereq);
      }
    }
    return out;
  }

  function getPrerequisiteChain(
    notionId: string,
    opts: PrereqChainOptions = {}
  ): NotionNode[] {
    if (!isSafeId(notionId)) return [];
    const start = notionMap.get(notionId);
    if (!start) return [];

    const maxDepth =
      opts && typeof opts.maxDepth === 'number' && Number.isFinite(opts.maxDepth) && opts.maxDepth >= 0
        ? Math.trunc(opts.maxDepth)
        : 16;
    if (maxDepth === 0) return [];

    const visited = new Set<string>([notionId]);
    const queue: Array<{ notion: NotionNode; depth: number }> = [{ notion: start, depth: 0 }];
    const out: NotionNode[] = [];

    for (let head = 0; head < queue.length; head += 1) {
      const current = queue[head]!;
      if (current.depth >= maxDepth) continue;
      for (const pid of current.notion.prereqs) {
        if (!isSafeId(pid) || visited.has(pid)) continue;
        const prereq = notionMap.get(pid);
        if (!prereq) continue;
        visited.add(pid);
        out.push(prereq);
        queue.push({ notion: prereq, depth: current.depth + 1 });
      }
    }

    return out;
  }

  function getDependents(notionId: string): NotionNode[] {
    if (!isSafeId(notionId)) return [];
    const list = dependentsMap.get(notionId);
    return list ? [...list] : [];
  }

  function getMethod(methodId: string): MethodItem | null {
    if (!isSafeId(methodId)) return null;
    return methodMap.get(methodId) ?? null;
  }

  function getMethods(filter: MethodFilter = {}): MethodItem[] {
    const f = isPlainObject(filter) ? filter : {};
    const subjectId =
      typeof f['subjectId'] === 'string' && f['subjectId'] && f['subjectId'] !== 'all'
        ? f['subjectId']
        : null;
    const chapterId =
      typeof f['chapterId'] === 'string' && f['chapterId'] ? f['chapterId'] : null;
    const notionId =
      typeof f['notionId'] === 'string' && f['notionId'] ? f['notionId'] : null;

    const out: MethodItem[] = [];
    for (const m of methodMap.values()) {
      if (subjectId && m.subjectId !== subjectId) continue;
      if (chapterId && m.chapterId !== chapterId) continue;
      if (notionId && m.notionId !== notionId) continue;
      out.push(m);
    }
    return out;
  }

  function getMethodsForChapter(chapterId: string): MethodItem[] {
    if (!isSafeId(chapterId)) return [];
    const list = chapterMethodsMap.get(chapterId);
    return list ? [...list] : [];
  }

  function getRules(filter: RuleFilter = {}): IndexedRule[] {
    const f = isPlainObject(filter) ? filter : {};
    const subjectId =
      typeof f['subjectId'] === 'string' && f['subjectId'] && f['subjectId'] !== 'all'
        ? f['subjectId']
        : null;
    const chapterId =
      typeof f['chapterId'] === 'string' && f['chapterId'] ? f['chapterId'] : null;
    const kind = typeof f['kind'] === 'string' && f['kind'] ? f['kind'] : null;

    return rulesList.filter((r) => {
      if (subjectId && r.subjectId !== subjectId) return false;
      if (chapterId && r.chapterId !== chapterId) return false;
      if (kind && r.kind !== kind) return false;
      return true;
    });
  }

  function getFadingCard(id: string): FadingCard | null {
    if (!isSafeId(id)) return null;
    return fadingMap.get(id) ?? null;
  }

  function getFadingCards(filter: EnrichmentFilter = {}): FadingCard[] {
    const f = isPlainObject(filter) ? filter : {};
    const subjectId =
      typeof f['subjectId'] === 'string' && f['subjectId'] && f['subjectId'] !== 'all'
        ? f['subjectId']
        : null;
    const chapterId =
      typeof f['chapterId'] === 'string' && f['chapterId'] ? f['chapterId'] : null;
    const notionId =
      typeof f['notionId'] === 'string' && f['notionId'] ? f['notionId'] : null;
    const methodId =
      typeof f['methodId'] === 'string' && f['methodId'] ? f['methodId'] : null;
    const tier = typeof f['tier'] === 'number' ? f['tier'] : null;

    const out: FadingCard[] = [];
    for (const card of fadingMap.values()) {
      if (subjectId && card.subjectId !== subjectId) continue;
      if (chapterId && card.chapterId !== chapterId) continue;
      if (notionId && card.notionId !== notionId) continue;
      if (methodId && card.methodId !== methodId) continue;
      if (tier !== null && card.tier !== tier) continue;
      out.push(card);
    }
    return out;
  }

  function getPaperPencilCard(id: string): PaperPencilCard | null {
    if (!isSafeId(id)) return null;
    return paperPencilMap.get(id) ?? null;
  }

  function getPaperPencilCards(filter: EnrichmentFilter = {}): PaperPencilCard[] {
    const f = isPlainObject(filter) ? filter : {};
    const subjectId =
      typeof f['subjectId'] === 'string' && f['subjectId'] && f['subjectId'] !== 'all'
        ? f['subjectId']
        : null;
    const chapterId =
      typeof f['chapterId'] === 'string' && f['chapterId'] ? f['chapterId'] : null;
    const notionId =
      typeof f['notionId'] === 'string' && f['notionId'] ? f['notionId'] : null;
    const methodId =
      typeof f['methodId'] === 'string' && f['methodId'] ? f['methodId'] : null;
    const tier = typeof f['tier'] === 'number' ? f['tier'] : null;

    const out: PaperPencilCard[] = [];
    for (const card of paperPencilMap.values()) {
      if (subjectId && card.subjectId !== subjectId) continue;
      if (chapterId && card.chapterId !== chapterId) continue;
      if (notionId && card.notionId !== notionId) continue;
      if (methodId && card.methodId !== methodId) continue;
      if (tier !== null && card.tier !== tier) continue;
      out.push(card);
    }
    return out;
  }

  function getLanguageData(): LanguageBank {
    return { ...baseLanguageBank };
  }

  function getMeta(): GradeMeta {
    return { ...baseGradePack.meta };
  }

  function searchAll(query: string, opts: SearchOptions = {}): SearchResult[] {
    if (typeof query !== 'string') return [];
    const qKey = toSearchKey(query);
    if (!qKey) return [];

    const tokens = qKey.split(' ').filter(Boolean);
    if (tokens.length === 0) return [];

    const o = isPlainObject(opts) ? opts : {};
    const rawLevel = typeof o['level'] === 'string' ? o['level'].trim().toLowerCase() : '';
    let levelFilter: GradeLevel | null = null;
    if (rawLevel && rawLevel !== 'all') {
      const parsed = normalizeLevelOrNull(rawLevel);
      if (!parsed) return [];
      levelFilter = parsed;
    }
    const subjectFilter =
      typeof o['subjectId'] === 'string' && o['subjectId'] && o['subjectId'] !== 'all'
        ? o['subjectId']
        : null;
    const typeSet =
      Array.isArray(o['types']) && o['types'].length > 0
        ? new Set<SearchDocType>(o['types'] as SearchDocType[])
        : null;

    let limit = 50;
    if (typeof o['limit'] === 'number') {
      if (o['limit'] <= 0) return [];
      if (Number.isFinite(o['limit'])) {
        limit = Math.max(1, Math.floor(o['limit']));
      }
    }

    const scored: Array<{ doc: InternalSearchDoc; score: number }> = [];
    for (const doc of searchDocs) {
      if (typeSet && !typeSet.has(doc.type)) continue;
      if (subjectFilter && doc.subjectId !== subjectFilter) continue;
      if (levelFilter) {
        const hasLevels = Array.isArray(doc.levels) && doc.levels.length > 0;
        let levelMatches: boolean;
        if (doc.level !== null && hasLevels) {
          levelMatches = doc.level === levelFilter || doc.levels!.includes(levelFilter);
        } else if (doc.level !== null) {
          levelMatches = doc.level === levelFilter;
        } else if (hasLevels) {
          levelMatches = doc.levels!.includes(levelFilter);
        } else {
          levelMatches = true;
        }
        if (!levelMatches) continue;
      }

      let allMatch = true;
      for (const tok of tokens) {
        if (!doc.haystack.includes(tok)) {
          allMatch = false;
          break;
        }
      }
      if (!allMatch) continue;

      let score = TYPE_PRIORITY[doc.type] ?? 0;
      if (doc.titleKey === qKey) score += 100;
      else if (doc.titleKey.startsWith(qKey)) score += 60;
      else if (doc.titleKey.includes(qKey)) score += 40;

      if (tokens.every((tok) => doc.titleKey.includes(tok))) {
        score += 25;
      }
      if (doc.haystack.includes(qKey)) {
        score += 15;
      }

      scored.push({ doc, score });
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.doc.titleKey !== b.doc.titleKey) {
        return a.doc.titleKey < b.doc.titleKey ? -1 : 1;
      }
      if (a.doc.id !== b.doc.id) {
        return a.doc.id < b.doc.id ? -1 : 1;
      }
      return 0;
    });

    return scored.slice(0, limit).map(({ doc, score }) => {
      const result: SearchResult = {
        type: doc.type,
        id: doc.id,
        title: doc.title,
        subtitle: doc.subtitle,
        level: doc.level,
        subjectId: doc.subjectId,
        chapterId: doc.chapterId,
        score,
      };
      if (doc.subDomain !== undefined) result.subDomain = doc.subDomain;
      if (doc.lang !== undefined) result.lang = doc.lang;
      if (doc.methodId !== undefined) result.methodId = doc.methodId;
      if (doc.verb !== undefined) result.verb = { ...doc.verb };
      return result;
    });
  }

  const api: ContentIndex = {
    getSubjects,
    getSubject,
    getChapters,
    getChapter,
    getNotion,
    getNotions,
    getNotionsForChapter,
    getPrereqs: getPrerequisites,
    getPrerequisites,
    getTransitivePrereqs: getPrerequisiteChain,
    getPrerequisiteChain,
    getDependents,
    getDependentNotions: getDependents,
    getMethod,
    getMethods,
    getMethodsForChapter,
    getRules,
    getFadingCard,
    getFadingCards,
    getPaperPencilCard,
    getPaperPencilCards,
    getLanguageData,
    getMeta,
    searchContent: searchAll,
    searchAll,
    applyUserPacks(packs: readonly UserPackOverlayInput[] = []): ContentIndex {
      rebuild(packs);
      return api;
    },
    reloadUserPacks(packs: readonly UserPackOverlayInput[] = []): ContentIndex {
      rebuild(packs);
      return api;
    },
  };

  return api;
}

/* ================= LAZY DEFAULT SINGLETON API (4e ACTIVE) ================= */

let defaultIndex: ContentIndex | null = null;

function ensureDefaultIndex(): ContentIndex {
  if (!defaultIndex) {
    defaultIndex = createContentIndex({ grade: '4e' });
  }
  return defaultIndex;
}

export function getContentIndex(): ContentIndex {
  return ensureDefaultIndex();
}

export function getSubjects(): IndexedSubject[] {
  return ensureDefaultIndex().getSubjects();
}

export function getSubject(subjectId: string): IndexedSubject | null {
  return ensureDefaultIndex().getSubject(subjectId);
}

export function getChapters(filter?: ChapterFilter): IndexedChapter[] {
  return ensureDefaultIndex().getChapters(filter);
}

export function getChapter(chapterId: string): IndexedChapter | null {
  return ensureDefaultIndex().getChapter(chapterId);
}

export function getNotion(notionId: string): NotionNode | null {
  return ensureDefaultIndex().getNotion(notionId);
}

export function getNotions(filter?: NotionFilter): NotionNode[] {
  return ensureDefaultIndex().getNotions(filter);
}

export function getNotionsForChapter(chapterId: string): NotionNode[] {
  return ensureDefaultIndex().getNotionsForChapter(chapterId);
}

export function getPrereqs(notionId: string): NotionNode[] {
  return ensureDefaultIndex().getPrereqs(notionId);
}

export function getPrerequisites(notionId: string): NotionNode[] {
  return ensureDefaultIndex().getPrerequisites(notionId);
}

export function getTransitivePrereqs(
  notionId: string,
  opts?: PrereqChainOptions
): NotionNode[] {
  return ensureDefaultIndex().getTransitivePrereqs(notionId, opts);
}

export function getPrerequisiteChain(
  notionId: string,
  opts?: PrereqChainOptions
): NotionNode[] {
  return ensureDefaultIndex().getPrerequisiteChain(notionId, opts);
}

export function getDependents(notionId: string): NotionNode[] {
  return ensureDefaultIndex().getDependents(notionId);
}

export function getDependentNotions(notionId: string): NotionNode[] {
  return ensureDefaultIndex().getDependentNotions(notionId);
}

export function getMethod(methodId: string): MethodItem | null {
  return ensureDefaultIndex().getMethod(methodId);
}

export function getMethods(filter?: MethodFilter): MethodItem[] {
  return ensureDefaultIndex().getMethods(filter);
}

export function getMethodsForChapter(chapterId: string): MethodItem[] {
  return ensureDefaultIndex().getMethodsForChapter(chapterId);
}

export function getRules(filter?: RuleFilter): IndexedRule[] {
  return ensureDefaultIndex().getRules(filter);
}

export function getFadingCard(id: string): FadingCard | null {
  return ensureDefaultIndex().getFadingCard(id);
}

export function getFadingCards(filter?: EnrichmentFilter): FadingCard[] {
  return ensureDefaultIndex().getFadingCards(filter);
}

export function getPaperPencilCard(id: string): PaperPencilCard | null {
  return ensureDefaultIndex().getPaperPencilCard(id);
}

export function getPaperPencilCards(filter?: EnrichmentFilter): PaperPencilCard[] {
  return ensureDefaultIndex().getPaperPencilCards(filter);
}

export function getLanguageData(): LanguageBank {
  return ensureDefaultIndex().getLanguageData();
}

export function getMeta(): GradeMeta {
  return ensureDefaultIndex().getMeta();
}

export function searchContent(query: string, opts?: SearchOptions): SearchResult[] {
  return ensureDefaultIndex().searchContent(query, opts);
}

export function searchAll(query: string, opts?: SearchOptions): SearchResult[] {
  return ensureDefaultIndex().searchAll(query, opts);
}

export function applyUserPacks(packs?: readonly UserPackOverlayInput[]): ContentIndex {
  return ensureDefaultIndex().applyUserPacks(packs);
}

export function reloadUserPacks(packs?: readonly UserPackOverlayInput[]): ContentIndex {
  return ensureDefaultIndex().reloadUserPacks(packs);
}
