import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createContentIndex } from '../../core/content-index';
import type { ContentIndex } from '../../core/content-index';
import type {
  CalibrationRecord,
  CanonicalQuestion,
  CardPhase,
  ConfidenceLevel,
  ExamPlan,
  SessionCardRecord,
  SessionRecord,
  StudyPace,
  SubjectId,
  SyncPayload,
  UserClassPack,
  UserSettings,
} from '../../core/types';
import { plainTitle } from '../../core/sanitize';
import { applyCardOutcomeToNotion } from '../../engines/card-flow';
import { isoToday, reviewFsrsItem } from '../../engines/fsrs';
import {
  buildDailySession,
  buildGuidedFallbackCardsForCard,
  buildRound2Session,
  pickFreshDirectTestQuestion,
  updateSoftStreak,
} from '../../engines/session-orchestrator';
import type { AtomicSessionCard, BuiltSession } from '../../engines/session-orchestrator';
import {
  createEmptyDatabase,
  dbToSyncPayload,
  hasPendingSettingsJournal,
  loadDatabase,
  normalizeLangSRS,
  normalizeLangStats,
  saveDatabase,
  stagePendingSettingsPatch,
} from '../../storage/db';
import type { AppDatabase, ControleBlancResult } from '../../storage/db';
import { applySyncPayloadToDb } from '../../storage/sync';
import { importClassPack, importLegacyProgression } from '../../storage/legacy-import';
import type { LegacyImportResult, PackImportResult } from '../../storage/legacy-import';
import { applyDstRemediationToDb } from '../../engines/dst-remediation';
import type { DstRemediationSummary } from '../../engines/dst-remediation';

/**
 * One-shot launch request passed from another view (e.g. Explorer chapter detail)
 * to `ControleBlancView`, which consumes it exactly once on mount/update.
 */
export interface ControleBlancLaunchRequest {
  dstId?: string;
  generateChapterId?: string;
  generateFormat?: 'court' | 'bilan';
  /** Monotonic counter so repeated identical requests still trigger a launch. */
  nonce: number;
}

export type AppRoute =
  | '#/'
  | '#/session'
  | '#/explorer'
  | '#/langues'
  | '#/controle-blanc'
  | '#/progress'
  | '#/parent'
  | '#/settings';

export function normalizeRoute(rawHash: string): AppRoute {
  const clean = (rawHash || '').trim().split('?')[0] ?? '';
  switch (clean) {
    case '#/session':
    case '#session':
      return '#/session';
    case '#/explorer':
    case '#explorer':
      return '#/explorer';
    case '#/langues':
    case '#langues':
      return '#/langues';
    case '#/controle-blanc':
    case '#controle-blanc':
      return '#/controle-blanc';
    case '#/progress':
    case '#progress':
      return '#/progress';
    case '#/parent':
    case '#parent':
      return '#/parent';
    case '#/settings':
    case '#settings':
      return '#/settings';
    default:
      return '#/';
  }
}

export interface ActiveSessionState {
  built: BuiltSession;
  currentIndex: number;
  startedAt: number;
  completedCards: SessionCardRecord[];
  finished: boolean;
  round1CardsForNext?: AtomicSessionCard[];
}

interface AppContextValue {
  ready: boolean;
  isOffline: boolean;
  route: AppRoute;
  navigate: (next: AppRoute) => void;
  db: AppDatabase;
  contentIndex: ContentIndex;
  previewSession: BuiltSession;
  activeSession: ActiveSessionState | null;
  parentUnlocked: boolean;
  setParentUnlocked: (v: boolean) => void;

  // Session actions
  launchDailySession: (opts?: {
    scopeChapterId?: string;
    scopeMethodId?: string;
    examId?: string;
    scopeNotionIds?: string[];
    studyPace?: StudyPace;
    mode?: 'daily' | 'remediation' | 'challenge';
  }) => void;
  launchDynamicExercisesSession?: (opts: {
    chapterId: string;
    questions: CanonicalQuestion[];
    title?: string;
    isChallenge?: boolean;
  }) => void;
  launchRound2: () => void;
  recordCardCompletion: (record: {
    card: AtomicSessionCard;
    correct?: boolean;
    confidence?: ConfidenceLevel;
    skippedToTest?: boolean;
    selfCheckPassedCount?: number;
    durationSec: number;
  }) => void;
  advanceSessionCard: () => void;
  replaceCurrentCardWithDirectTest: (card: AtomicSessionCard) => void;
  quitSession: () => void;

  // Exams & settings & sync & imports
  addExam: (exam: Omit<ExamPlan, 'id' | 'createdAt' | 'updatedAt'>) => ExamPlan;
  deleteExam: (examId: string) => void;
  updateSettings: (patch: Partial<UserSettings>) => void;
  toggleNotebook: () => void;
  recordControleBlanc: (
    res: Omit<ControleBlancResult, 'id' | 'updatedAt'> & { id?: string },
    remediation?: Pick<DstRemediationSummary, 'outcomes' | 'failedNotionIds'>,
  ) => void;
  /** Navigates to `#/controle-blanc` with an optional one-shot launch request. */
  openControleBlanc: (opts?: {
    dstId?: string;
    generateChapterId?: string;
    generateFormat?: 'court' | 'bilan';
  }) => void;
  pendingControleBlanc: ControleBlancLaunchRequest | null;
  /** Returns the pending launch request once (subsequent calls return null). */
  consumeControleBlancLaunch: () => ControleBlancLaunchRequest | null;
  mutateLangDb: (
    mutator: (draft: AppDatabase) => void,
    opts?: { countActivity?: boolean },
  ) => void;
  applyRemoteSync: (remote: SyncPayload) => void;
  importLegacyJson: (raw: unknown) => LegacyImportResult;
  importPackJson: (raw: unknown) => PackImportResult;
  getSyncPayload: () => SyncPayload;
}

const AppContext = createContext<AppContextValue | null>(null);

function countTotalLangAttempts(
  langSRS: AppDatabase['langSRS'] | undefined,
  langStats: AppDatabase['langStats'] | undefined,
): number {
  let total = 0;
  if (langSRS) {
    for (const card of Object.values(langSRS.enIrr ?? {})) {
      total += (card?.ok ?? 0) + (card?.ko ?? 0);
    }
    for (const card of Object.values(langSRS.vocab?.en ?? {})) {
      total += (card?.ok ?? 0) + (card?.ko ?? 0);
    }
    for (const card of Object.values(langSRS.vocab?.es ?? {})) {
      total += (card?.ok ?? 0) + (card?.ko ?? 0);
    }
    for (const stat of Object.values(langSRS.grammar ?? {})) {
      total += (stat?.ok ?? 0) + (stat?.ko ?? 0);
    }
  }
  if (langStats?.conj) {
    for (const stat of Object.values(langStats.conj.fr ?? {})) {
      total += (stat?.ok ?? 0) + (stat?.ko ?? 0);
    }
    for (const stat of Object.values(langStats.conj.es ?? {})) {
      total += (stat?.ok ?? 0) + (stat?.ko ?? 0);
    }
  }
  return total;
}

function scrollWindowToTop(): void {
  if (typeof window === 'undefined' || typeof window.scrollTo !== 'function') return;
  try {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  } catch {
    try {
      window.scrollTo(0, 0);
    } catch {
      // jsdom or restricted environment
    }
  }
}

let cachedBaseContentIndex: ContentIndex | null = null;
function getBaseContentIndex(): ContentIndex {
  if (!cachedBaseContentIndex) {
    cachedBaseContentIndex = createContentIndex();
  }
  return cachedBaseContentIndex;
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [ready, setReady] = useState(false);
  const readyRef = useRef(false);
  const preReadyUpdatersRef = useRef<Array<(prev: AppDatabase) => AppDatabase>>([]);
  const [db, setDb] = useState<AppDatabase>(() => createEmptyDatabase());
  const dbRef = useRef<AppDatabase>(db);
  dbRef.current = db;

  const [route, setRoute] = useState<AppRoute>(() =>
    normalizeRoute(typeof window !== 'undefined' ? window.location.hash : '#/'),
  );
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const [activeSession, setActiveSession] = useState<ActiveSessionState | null>(null);
  const activeSessionRef = useRef<ActiveSessionState | null>(activeSession);
  activeSessionRef.current = activeSession;
  const [parentUnlocked, setParentUnlocked] = useState<boolean>(false);

  // Build ContentIndex dynamically only when user class packs actually change
  const packsKey =
    !Array.isArray(db.packs) || db.packs.length === 0
      ? ''
      : db.packs
          .map(
            (p: UserClassPack) =>
              `${p.id}:${p.updatedAt}:${Array.isArray(p.chapters) ? p.chapters.length : 0}`,
          )
          .join('|');
  const packsRef = useRef<UserClassPack[]>(Array.isArray(db.packs) ? db.packs : []);
  packsRef.current = Array.isArray(db.packs) ? db.packs : [];

  const contentIndex = useMemo(() => {
    if (!packsKey) {
      return getBaseContentIndex();
    }
    const overlays = packsRef.current.map((p: UserClassPack) => ({
      id: p.id,
      name: p.name,
      chapters: Array.isArray(p.chapters) ? p.chapters : [],
    }));
    return createContentIndex({ userPacks: overlays });
  }, [packsKey]);

  // Load IndexedDB on boot and replay any user mutations that occurred before hydration completed
  useEffect(() => {
    let cancelled = false;
    loadDatabase().then((loaded) => {
      if (cancelled) return;
      readyRef.current = true;
      const queued = preReadyUpdatersRef.current;
      preReadyUpdatersRef.current = [];
      if (queued.length > 0) {
        let merged = loaded;
        for (const updater of queued) {
          merged = updater(merged);
        }
        dbRef.current = merged;
        setDb(merged);
        setReady(true);
        void saveDatabase(merged);
      } else {
        dbRef.current = loaded;
        setDb(loaded);
        setReady(true);
        if (hasPendingSettingsJournal()) {
          void saveDatabase(loaded);
        }
      }
    });
    return () => {
      cancelled = true;
      readyRef.current = false;
    };
  }, []);

  // Apply theme attribute to <html>
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const pref = db.settings.theme;
    const resolved =
      pref === 'dark'
        ? 'dark'
        : pref === 'light'
          ? 'light'
          : typeof window !== 'undefined' &&
              window.matchMedia?.('(prefers-color-scheme: dark)').matches
            ? 'dark'
            : 'light';
    document.documentElement.setAttribute('data-theme', resolved);
  }, [db.settings.theme]);

  // Listen to hashchange & online/offline
  useEffect(() => {
    const onHash = () => {
      const next = normalizeRoute(window.location.hash);
      setRoute(next);
      if (next !== '#/parent') {
        setParentUnlocked(false);
      }
      scrollWindowToTop();
    };
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);

    window.addEventListener('hashchange', onHash);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const persistDb = useCallback((updater: (prev: AppDatabase) => AppDatabase) => {
    const next = updater(dbRef.current);
    dbRef.current = next;
    setDb(next);
    if (!readyRef.current) {
      preReadyUpdatersRef.current.push(updater);
    } else {
      void saveDatabase(next);
    }
    return next;
  }, []);

  const navigate = useCallback((next: AppRoute) => {
    const normalized = normalizeRoute(next);
    if (typeof window !== 'undefined' && window.location.hash !== normalized) {
      window.location.hash = normalized;
    }
    setRoute(normalized);
    if (normalized !== '#/parent') {
      setParentUnlocked(false);
    }
    scrollWindowToTop();
  }, []);

  const previewSession = useMemo(() => {
    return buildDailySession(db, contentIndex, {
      todayIso: isoToday(),
      hasNotebook: db.settings.hasNotebook,
      studyPace: db.settings.studyPace,
    });
  }, [db, contentIndex]);

  const launchDailySession = useCallback(
    (opts?: {
      scopeChapterId?: string;
      scopeMethodId?: string;
      examId?: string;
      scopeNotionIds?: string[];
      studyPace?: StudyPace;
      mode?: 'daily' | 'remediation' | 'challenge';
    }) => {
      const built = buildDailySession(dbRef.current, contentIndex, {
        todayIso: isoToday(),
        hasNotebook: dbRef.current.settings.hasNotebook,
        scopeChapterId: opts?.scopeChapterId,
        scopeMethodId: opts?.scopeMethodId,
        examId: opts?.examId,
        scopeNotionIds: opts?.scopeNotionIds,
        studyPace: opts?.studyPace ?? dbRef.current.settings.studyPace,
        mode: opts?.mode,
      });
      setActiveSession({
        built,
        currentIndex: 0,
        startedAt: Date.now(),
        completedCards: [],
        finished: false,
      });
      navigate('#/session');
    },
    [contentIndex, navigate],
  );

  const launchDynamicExercisesSession = useCallback(
    (opts: {
      chapterId: string;
      questions: CanonicalQuestion[];
      title?: string;
      isChallenge?: boolean;
    }) => {
      if (!Array.isArray(opts.questions) || opts.questions.length === 0) return;
      const chapter = contentIndex.getChapter(opts.chapterId);
      const subject = chapter ? contentIndex.getSubject(chapter.subjectId) : null;
      const subjectId: SubjectId = chapter?.subjectId ?? opts.questions[0]!.subjectId;
      const subjectName = subject?.name ?? subjectId;
      const chapterTitle = chapter ? plainTitle(chapter.title) : opts.title || 'Exercices IA';
      const now = Date.now();
      const cards: AtomicSessionCard[] = opts.questions.map((q, idx) => ({
        id: `ai_card_${now}_${idx + 1}`,
        phase: 'autonomy',
        subjectId: q.subjectId || subjectId,
        subjectName,
        chapterId: q.chapterId || opts.chapterId,
        chapterTitle,
        notionId: q.notionId || chapter?.defaultNotion || opts.chapterId,
        estimatedSec: 65,
        reasonTag: opts.isChallenge ? '✨ Défi IA inédit' : '✨ Exercice IA inédit',
        isChallenge: Boolean(opts.isChallenge),
        question: q,
      }));
      const built: BuiltSession = {
        id: `ai_session_${now}`,
        round: 1,
        date: isoToday(),
        hasNotebook: false,
        mode: opts.isChallenge ? 'challenge' : 'daily',
        studyPace: dbRef.current.settings.studyPace ?? 'standard',
        estimatedMinutes: Math.max(3, Math.round((cards.length * 65) / 60)),
        cards,
        subjectsIncluded: [...new Set(cards.map((c) => c.subjectId))],
      };
      setActiveSession({
        built,
        currentIndex: 0,
        startedAt: now,
        completedCards: [],
        finished: false,
      });
      navigate('#/session');
    },
    [contentIndex, navigate],
  );

  // If user opens #/session directly with no activeSession yet, auto-initialize cleanly
  useEffect(() => {
    if (ready && route === '#/session' && !activeSession) {
      const built = buildDailySession(dbRef.current, contentIndex, {
        todayIso: isoToday(),
        hasNotebook: dbRef.current.settings.hasNotebook,
        studyPace: dbRef.current.settings.studyPace,
      });
      setActiveSession({
        built,
        currentIndex: 0,
        startedAt: Date.now(),
        completedCards: [],
        finished: false,
      });
    }
  }, [ready, route, activeSession, contentIndex]);

  const launchRound2 = useCallback(() => {
    const r1Cards = activeSession?.built.cards ?? [];
    const built = buildRound2Session(dbRef.current, contentIndex, r1Cards, {
      todayIso: isoToday(),
      hasNotebook: dbRef.current.settings.hasNotebook,
      studyPace: dbRef.current.settings.studyPace,
    });
    setActiveSession({
      built,
      currentIndex: 0,
      startedAt: Date.now(),
      completedCards: [],
      finished: false,
      round1CardsForNext: r1Cards,
    });
    navigate('#/session');
  }, [activeSession, contentIndex, navigate]);

  const recordCardCompletion = useCallback(
    ({
      card,
      correct,
      confidence,
      skippedToTest,
      selfCheckPassedCount,
      durationSec,
    }: {
      card: AtomicSessionCard;
      correct?: boolean;
      confidence?: ConfidenceLevel;
      skippedToTest?: boolean;
      selfCheckPassedCount?: number;
      durationSec: number;
    }) => {
      const now = Date.now();
      const today = isoToday();
      const activePace: StudyPace =
        activeSessionRef.current?.built.studyPace ?? dbRef.current.settings.studyPace ?? 'standard';
      const rec: SessionCardRecord = {
        cardId: card.id,
        phase: card.phase,
        subjectId: card.subjectId,
        chapterId: card.chapterId,
        notionId: card.notionId,
        methodId: card.methodId,
        correct,
        confidence,
        skippedToTest,
        selfCheckPassedCount,
        durationSec: Math.max(5, Math.round(durationSec)),
      };

      setActiveSession((prev) => {
        if (!prev) return prev;
        const nextCompleted = [
          ...prev.completedCards.filter((c) => c.cardId !== card.id),
          rec,
        ];

        // F27: Failing a fast-pace direct positioning test dynamically injects immediate guided support
        const shouldInsertGuidedFallback =
          correct === false &&
          !card.isChallenge &&
          prev.built.mode !== 'challenge' &&
          (card.isPositioningTest || (activePace === 'fast' && card.phase === 'autonomy'));

        if (shouldInsertGuidedFallback && prev.built.cards.length < 12) {
          const nextCard = prev.built.cards[prev.currentIndex + 1];
          const nextAlreadyGuidedForChapter =
            nextCard &&
            nextCard.chapterId === card.chapterId &&
            (nextCard.phase === 'worked_example' ||
              nextCard.phase === 'fading' ||
              nextCard.phase === 'amorce');
          if (!nextAlreadyGuidedForChapter) {
            const existingIds = new Set(prev.built.cards.map((c) => c.id));
            const fallbackCards = buildGuidedFallbackCardsForCard(card, contentIndex, existingIds);
            if (fallbackCards.length > 0) {
              const updatedCards = prev.built.cards.slice();
              updatedCards.splice(prev.currentIndex + 1, 0, ...fallbackCards);
              return {
                ...prev,
                completedCards: nextCompleted,
                built: {
                  ...prev.built,
                  cards: updatedCards,
                },
              };
            }
          }
        }

        return {
          ...prev,
          completedCards: nextCompleted,
        };
      });

      persistDb((prev) => {
        const next = structuredClone(prev);

        // 1. Update notion progress (with active studyPace for accelerated Tier 3-4 progression)
        next.notions[card.notionId] = applyCardOutcomeToNotion(
          next.notions[card.notionId],
          {
            notionId: card.notionId,
            chapterId: card.chapterId,
            subjectId: card.subjectId,
            phase: card.phase,
            correct,
            selfCheckPassedCount,
            skippedToTest,
            pace: activePace,
          },
          today,
          now,
        );

        // 2. Update FSRS + Calibration record on calibrated phases (or paper_pencil/fading)
        const fsrsKey = card.methodId || card.notionId;
        const fsrsKind = card.methodId
          ? 'method'
          : card.phase === 'flashcard_recall'
            ? 'flash'
            : 'notion';

        if (confidence && correct !== undefined) {
          const { nextState, isOverconfident, isLuckyGuess } = reviewFsrsItem(
            next.fsrs[fsrsKey],
            fsrsKey,
            fsrsKind,
            { correct, confidence },
            today,
            now,
          );
          next.fsrs[fsrsKey] = nextState;

          const calRec: CalibrationRecord = {
            id: `cal_${now}_${Math.random().toString(36).slice(2, 6)}`,
            timestamp: now,
            date: today,
            subjectId: card.subjectId,
            chapterId: card.chapterId,
            notionId: card.notionId,
            methodId: card.methodId,
            confidence,
            correct,
            isOverconfident,
            isLuckyGuess,
            updatedAt: now,
          };
          next.calibrations.push(calRec);
        } else if (card.phase === 'paper_pencil' && selfCheckPassedCount !== undefined) {
          const { nextState } = reviewFsrsItem(
            next.fsrs[fsrsKey],
            fsrsKey,
            fsrsKind,
            {
              correct: selfCheckPassedCount >= 2,
              confidence: selfCheckPassedCount === 3 ? 'sure' : 'hesitant',
            },
            today,
            now,
          );
          next.fsrs[fsrsKey] = nextState;
        }

        // 3. Soft streak increments ONLY after at least 1 real card completed!
        next.streak = updateSoftStreak(next.streak, today, 1, now);

        return next;
      });
    },
    [contentIndex, persistDb],
  );

  const advanceSessionCard = useCallback(() => {
    setActiveSession((prev) => {
      if (!prev) return prev;
      const nextIdx = prev.currentIndex + 1;
      if (nextIdx >= prev.built.cards.length) {
        const now = Date.now();
        const methodsSolidified = [
          ...new Set(
            prev.completedCards
              .filter((c) => c.correct !== false)
              .map((c) => c.methodId || c.notionId),
          ),
        ];
        const sessionRec: SessionRecord = {
          id: prev.built.id,
          date: prev.built.date,
          startedAt: prev.startedAt,
          completedAt: now,
          round: prev.built.round,
          hasNotebook: prev.built.hasNotebook,
          examId: prev.built.examId,
          cards: prev.completedCards,
          methodsSolidified,
          updatedAt: now,
        };
        if (prev.completedCards.length > 0) {
          persistDb((oldDb) => {
            const nextDb = structuredClone(oldDb);
            const idx = nextDb.sessions.findIndex((s) => s.id === sessionRec.id);
            if (idx >= 0) nextDb.sessions[idx] = sessionRec;
            else nextDb.sessions.push(sessionRec);
            return nextDb;
          });
        }
        return { ...prev, finished: true };
      }
      return { ...prev, currentIndex: nextIdx };
    });
  }, [persistDb]);

  const replaceCurrentCardWithDirectTest = useCallback((card: AtomicSessionCard) => {
    setActiveSession((prev) => {
      if (!prev) return prev;
      if (prev.currentIndex < 0 || prev.currentIndex >= prev.built.cards.length) {
        return prev;
      }
      const ch = contentIndex.getChapter(card.chapterId);
      const targetTier: 1 | 2 | 3 | 4 =
        (prev.built.studyPace ?? dbRef.current.settings.studyPace) === 'fast' ? 3 : 2;
      const testQ = pickFreshDirectTestQuestion(
        card,
        prev.built.cards,
        prev.currentIndex,
        ch ?? undefined,
        `direct:${prev.built.id}:${card.id}:${prev.completedCards.length}`,
        targetTier,
      );
      if (!testQ) return prev;

      const updatedCards = prev.built.cards.slice();
      const targetPhase: CardPhase = 'autonomy';
      updatedCards[prev.currentIndex] = {
        ...card,
        id: `${card.id}_direct`,
        phase: targetPhase,
        isSkippedToTest: true,
        question: testQ,
        workedExample: undefined,
        fadingCard: undefined,
        directTestQuestion: undefined,
        reasonTag: 'Test direct',
      };
      return {
        ...prev,
        built: { ...prev.built, cards: updatedCards },
      };
    });
  }, [contentIndex]);

  const quitSession = useCallback(() => {
    if (activeSession && activeSession.completedCards.length > 0 && !activeSession.finished) {
      const now = Date.now();
      const sessionRec: SessionRecord = {
        id: activeSession.built.id,
        date: activeSession.built.date,
        startedAt: activeSession.startedAt,
        completedAt: now,
        round: activeSession.built.round,
        hasNotebook: activeSession.built.hasNotebook,
        examId: activeSession.built.examId,
        cards: activeSession.completedCards,
        methodsSolidified: [
          ...new Set(
            activeSession.completedCards
              .filter((c) => c.correct !== false)
              .map((c) => c.methodId || c.notionId),
          ),
        ],
        updatedAt: now,
      };
      persistDb((oldDb) => {
        const nextDb = structuredClone(oldDb);
        const idx = nextDb.sessions.findIndex((s) => s.id === sessionRec.id);
        if (idx >= 0) nextDb.sessions[idx] = sessionRec;
        else nextDb.sessions.push(sessionRec);
        return nextDb;
      });
    }
    setActiveSession(null);
    navigate('#/');
  }, [activeSession, navigate, persistDb]);

  const addExam = useCallback(
    (exam: Omit<ExamPlan, 'id' | 'createdAt' | 'updatedAt'>): ExamPlan => {
      const now = Date.now();
      const created: ExamPlan = {
        ...exam,
        id: `exam_${now}_${Math.random().toString(36).slice(2, 6)}`,
        createdAt: now,
        updatedAt: now,
      };
      persistDb((prev) => {
        const next = structuredClone(prev);
        next.exams[created.id] = created;
        return next;
      });
      return created;
    },
    [persistDb],
  );

  const deleteExam = useCallback(
    (examId: string) => {
      persistDb((prev) => {
        const next = structuredClone(prev);
        delete next.exams[examId];
        return next;
      });
    },
    [persistDb],
  );

  const updateSettings = useCallback(
    (patch: Partial<UserSettings>) => {
      const now = Date.now();
      let stagedUpdatedAt = now;
      persistDb((prev) => {
        const next = structuredClone(prev);
        const nextUpdatedAt = Math.max(now, (prev.settings?.updatedAt || 0) + 1);
        stagedUpdatedAt = nextUpdatedAt;
        next.settings = {
          ...next.settings,
          ...patch,
          chapterStatus: patch.chapterStatus
            ? { ...(next.settings.chapterStatus ?? {}), ...patch.chapterStatus }
            : next.settings.chapterStatus,
          ai: patch.ai
            ? { ...next.settings.ai, ...patch.ai, updatedAt: nextUpdatedAt }
            : next.settings.ai,
          updatedAt: nextUpdatedAt,
        };
        return next;
      });
      if (!readyRef.current) {
        stagePendingSettingsPatch(patch, stagedUpdatedAt);
      }
    },
    [persistDb],
  );

  const toggleNotebook = useCallback(() => {
    const now = Date.now();
    persistDb((prev) => {
      const next = structuredClone(prev);
      const nextUpdatedAt = Math.max(now, (prev.settings?.updatedAt || 0) + 1);
      next.settings = {
        ...next.settings,
        hasNotebook: !prev.settings.hasNotebook,
        updatedAt: nextUpdatedAt,
      };
      return next;
    });
  }, [persistDb]);

  const recordControleBlanc = useCallback(
    (
      res: Omit<ControleBlancResult, 'id' | 'updatedAt'> & { id?: string },
      remediation?: Pick<DstRemediationSummary, 'outcomes' | 'failedNotionIds'>,
    ) => {
      const now = Date.now();
      const today = isoToday();
      const targetId =
        typeof res.id === 'string' && res.id.trim()
          ? res.id.trim()
          : `cb_${now}_${Math.random().toString(36).slice(2, 5)}`;
      persistDb((prev) => {
        const next =
          remediation && remediation.outcomes.length > 0
            ? applyDstRemediationToDb(prev, remediation, today, now)
            : structuredClone(prev);
        const existingIdx = next.controleBlancResults.findIndex((r) => r.id === targetId);
        if (existingIdx >= 0) {
          const existing = next.controleBlancResults[existingIdx]!;
          next.controleBlancResults[existingIdx] = {
            ...existing,
            score20: res.score20,
            earned: res.earned,
            total: res.total,
            updatedAt: Math.max(now, (existing.updatedAt || 0) + 1),
          };
        } else {
          next.controleBlancResults.push({
            ...res,
            id: targetId,
            updatedAt: now,
          });
          // A completed Contrôle blanc is real effort: it counts for the soft streak.
          next.streak = updateSoftStreak(next.streak, today, 1, now);
        }
        return next;
      });
    },
    [persistDb],
  );

  const pendingControleBlancRef = useRef<ControleBlancLaunchRequest | null>(null);
  const [pendingControleBlanc, setPendingControleBlanc] =
    useState<ControleBlancLaunchRequest | null>(null);
  const launchNonceRef = useRef(0);

  const openControleBlanc = useCallback(
    (opts?: { dstId?: string; generateChapterId?: string; generateFormat?: 'court' | 'bilan' }) => {
      if (opts && (opts.dstId || opts.generateChapterId)) {
        launchNonceRef.current += 1;
        const req: ControleBlancLaunchRequest = {
          dstId: opts.dstId,
          generateChapterId: opts.generateChapterId,
          generateFormat: opts.generateFormat,
          nonce: launchNonceRef.current,
        };
        pendingControleBlancRef.current = req;
        setPendingControleBlanc(req);
      }
      navigate('#/controle-blanc');
    },
    [navigate],
  );

  const consumeControleBlancLaunch = useCallback((): ControleBlancLaunchRequest | null => {
    const req = pendingControleBlancRef.current;
    if (!req) return null;
    pendingControleBlancRef.current = null;
    setPendingControleBlanc(null);
    return req;
  }, []);

  const mutateLangDb = useCallback(
    (mutator: (draft: AppDatabase) => void, opts?: { countActivity?: boolean }) => {
      const now = Date.now();
      const today = isoToday();
      persistDb((prev) => {
        const next = structuredClone(prev);
        next.langSRS = normalizeLangSRS(next.langSRS);
        next.langStats = normalizeLangStats(next.langStats);
        const beforeAttempts = countTotalLangAttempts(next.langSRS, next.langStats);
        mutator(next);
        next.langSRS = normalizeLangSRS(next.langSRS);
        next.langStats = normalizeLangStats(next.langStats);
        const afterAttempts = countTotalLangAttempts(next.langSRS, next.langStats);
        if (opts?.countActivity || afterAttempts > beforeAttempts) {
          next.streak = updateSoftStreak(next.streak, today, 1, now);
        }
        return next;
      });
    },
    [persistDb],
  );

  const applyRemoteSync = useCallback(
    (remote: SyncPayload) => {
      persistDb((prev) => applySyncPayloadToDb(prev, remote));
    },
    [persistDb],
  );

  const importLegacyJson = useCallback(
    (raw: unknown): LegacyImportResult => {
      const { result } = importLegacyProgression(dbRef.current, raw);
      if (result.ok) {
        persistDb((prev) => {
          const { db: mergedDb, result: replayResult } = importLegacyProgression(prev, raw);
          return replayResult.ok ? mergedDb : prev;
        });
      }
      return result;
    },
    [persistDb],
  );

  const importPackJson = useCallback(
    (raw: unknown): PackImportResult => {
      const builtInIds = new Set(getBaseContentIndex().getChapters({ level: '4e' }).map((c) => c.id));
      const res = importClassPack(raw, builtInIds);
      if (res.ok && res.status === 'imported' && res.pack) {
        const packToAdd = res.pack;
        const importedChapterIds = new Set(packToAdd.chapters.map((c) => c.id));
        persistDb((prev) => {
          const next = structuredClone(prev);
          const cleanedPrevPacks = (Array.isArray(next.packs) ? next.packs : [])
            .filter((p) => p && p.id !== packToAdd.id)
            .map((p) => ({
              ...p,
              chapters: (Array.isArray(p.chapters) ? p.chapters : []).filter(
                (ch) => !importedChapterIds.has(ch.id),
              ),
            }))
            .filter((p) => p.chapters.length > 0);
          next.packs = [...cleanedPrevPacks, packToAdd];
          return next;
        });
      }
      return res;
    },
    [persistDb],
  );

  const getSyncPayload = useCallback(() => dbToSyncPayload(dbRef.current), []);

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      isOffline,
      route,
      navigate,
      db,
      contentIndex,
      previewSession,
      activeSession,
      parentUnlocked,
      setParentUnlocked,
      launchDailySession,
      launchDynamicExercisesSession,
      launchRound2,
      recordCardCompletion,
      advanceSessionCard,
      replaceCurrentCardWithDirectTest,
      quitSession,
      addExam,
      deleteExam,
      updateSettings,
      toggleNotebook,
      recordControleBlanc,
      openControleBlanc,
      pendingControleBlanc,
      consumeControleBlancLaunch,
      mutateLangDb,
      applyRemoteSync,
      importLegacyJson,
      importPackJson,
      getSyncPayload,
    }),
    [
      ready,
      isOffline,
      route,
      navigate,
      db,
      contentIndex,
      previewSession,
      activeSession,
      parentUnlocked,
      launchDailySession,
      launchDynamicExercisesSession,
      launchRound2,
      recordCardCompletion,
      advanceSessionCard,
      replaceCurrentCardWithDirectTest,
      quitSession,
      addExam,
      deleteExam,
      updateSettings,
      toggleNotebook,
      recordControleBlanc,
      openControleBlanc,
      pendingControleBlanc,
      consumeControleBlancLaunch,
      mutateLangDb,
      applyRemoteSync,
      importLegacyJson,
      importPackJson,
      getSyncPayload,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
