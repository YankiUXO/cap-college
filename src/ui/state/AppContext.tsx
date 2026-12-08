import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createContentIndex } from '../../core/content-index';
import type { ContentIndex } from '../../core/content-index';
import type {
  CalibrationRecord,
  CardPhase,
  ConfidenceLevel,
  ExamPlan,
  SessionCardRecord,
  SessionRecord,
  SubjectId,
  SyncPayload,
  UserClassPack,
  UserSettings,
} from '../../core/types';
import { applyCardOutcomeToNotion } from '../../engines/card-flow';
import { isoToday, reviewFsrsItem } from '../../engines/fsrs';
import {
  buildDailySession,
  buildRound2Session,
  updateSoftStreak,
} from '../../engines/session-orchestrator';
import type { AtomicSessionCard, BuiltSession } from '../../engines/session-orchestrator';
import {
  createEmptyDatabase,
  createEmptyLangSRS,
  createEmptyLangStats,
  dbToSyncPayload,
  loadDatabase,
  normalizeLangSRS,
  normalizeLangStats,
  saveDatabase,
} from '../../storage/db';
import type { AppDatabase, ControleBlancResult } from '../../storage/db';
import { applySyncPayloadToDb } from '../../storage/sync';
import { importClassPack, importLegacyProgression } from '../../storage/legacy-import';
import type { LegacyImportResult, PackImportResult } from '../../storage/legacy-import';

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
  launchDailySession: (opts?: { scopeChapterId?: string; scopeMethodId?: string; examId?: string }) => void;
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
  recordControleBlanc: (res: Omit<ControleBlancResult, 'id' | 'updatedAt'>) => void;
  mutateLangDb: (mutator: (draft: AppDatabase) => void) => void;
  applyRemoteSync: (remote: SyncPayload) => void;
  importLegacyJson: (raw: unknown) => LegacyImportResult;
  importPackJson: (raw: unknown) => PackImportResult;
  getSyncPayload: () => SyncPayload;
}

const AppContext = createContext<AppContextValue | null>(null);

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

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [ready, setReady] = useState(false);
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
  const [parentUnlocked, setParentUnlocked] = useState<boolean>(false);

  // Build ContentIndex dynamically with any imported user class packs
  const contentIndex = useMemo(() => {
    const overlays = db.packs.map((p: UserClassPack) => ({
      id: p.id,
      name: p.name,
      chapters: p.chapters,
    }));
    return createContentIndex({ userPacks: overlays });
  }, [db.packs]);

  // Load IndexedDB on boot
  useEffect(() => {
    let cancelled = false;
    loadDatabase().then((loaded) => {
      if (cancelled) return;
      dbRef.current = loaded;
      setDb(loaded);
      setReady(true);
    });
    return () => {
      cancelled = true;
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
    void saveDatabase(next);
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
    });
  }, [db, contentIndex]);

  const launchDailySession = useCallback(
    (opts?: { scopeChapterId?: string; scopeMethodId?: string; examId?: string }) => {
      const built = buildDailySession(dbRef.current, contentIndex, {
        todayIso: isoToday(),
        hasNotebook: dbRef.current.settings.hasNotebook,
        scopeChapterId: opts?.scopeChapterId,
        scopeMethodId: opts?.scopeMethodId,
        examId: opts?.examId,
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

  // If user opens #/session directly with no activeSession yet, auto-initialize cleanly
  useEffect(() => {
    if (ready && route === '#/session' && !activeSession) {
      const built = buildDailySession(dbRef.current, contentIndex, {
        todayIso: isoToday(),
        hasNotebook: dbRef.current.settings.hasNotebook,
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

      setActiveSession((prev) =>
        prev
          ? {
              ...prev,
              completedCards: [...prev.completedCards.filter((c) => c.cardId !== card.id), rec],
            }
          : prev,
      );

      persistDb((prev) => {
        const next = structuredClone(prev);

        // 1. Update notion progress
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
    [persistDb],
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
      const ch = contentIndex.getChapter(card.chapterId);
      const testQ =
        card.directTestQuestion ??
        card.question ??
        ch?.questions.find((q) => q.tier >= 2) ??
        ch?.questions[0];
      if (!testQ) return prev;

      const updatedCards = prev.built.cards.slice();
      const targetPhase: CardPhase = 'autonomy';
      updatedCards[prev.currentIndex] = {
        ...card,
        id: `${card.id}_direct`,
        phase: targetPhase,
        question: testQ,
        workedExample: undefined,
        fadingCard: undefined,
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
      persistDb((prev) => {
        const next = structuredClone(prev);
        next.settings = {
          ...next.settings,
          ...patch,
          ai: patch.ai ? { ...next.settings.ai, ...patch.ai, updatedAt: now } : next.settings.ai,
          updatedAt: now,
        };
        return next;
      });
    },
    [persistDb],
  );

  const toggleNotebook = useCallback(() => {
    updateSettings({ hasNotebook: !dbRef.current.settings.hasNotebook });
  }, [updateSettings]);

  const recordControleBlanc = useCallback(
    (res: Omit<ControleBlancResult, 'id' | 'updatedAt'>) => {
      const now = Date.now();
      persistDb((prev) => {
        const next = structuredClone(prev);
        next.controleBlancResults.push({
          ...res,
          id: `cb_${now}_${Math.random().toString(36).slice(2, 5)}`,
          updatedAt: now,
        });
        return next;
      });
    },
    [persistDb],
  );

  const mutateLangDb = useCallback(
    (mutator: (draft: AppDatabase) => void) => {
      persistDb((prev) => {
        const next = structuredClone(prev);
        if (!next.langSRS) next.langSRS = createEmptyLangSRS();
        if (!next.langStats) next.langStats = createEmptyLangStats();
        mutator(next);
        next.langSRS = normalizeLangSRS(next.langSRS);
        next.langStats = normalizeLangStats(next.langStats);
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
      const { db: mergedDb, result } = importLegacyProgression(dbRef.current, raw);
      if (result.ok) {
        persistDb(() => mergedDb);
      }
      return result;
    },
    [persistDb],
  );

  const importPackJson = useCallback(
    (raw: unknown): PackImportResult => {
      const builtInIds = new Set(contentIndex.getChapters({ level: '4e' }).map((c) => c.id));
      const res = importClassPack(raw, builtInIds);
      if (res.ok && res.status === 'imported' && res.pack) {
        const packToAdd = res.pack;
        persistDb((prev) => {
          const next = structuredClone(prev);
          next.packs = [...next.packs.filter((p) => p.id !== packToAdd.id), packToAdd];
          return next;
        });
      }
      return res;
    },
    [contentIndex, persistDb],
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
