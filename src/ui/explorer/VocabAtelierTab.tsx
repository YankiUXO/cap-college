import React, { useEffect, useMemo, useRef, useState } from 'react';
import { isAiFeatureEnabled } from '../../core/ai-connector';
import { normalizeText } from '../../core/grading';
import { speakText, stopSpeech } from '../../core/speech';
import type { CustomVocabList, GradeLevel } from '../../core/types';
import { generateCustomVocabListWithAi } from '../../engines/ai-workflows';
import {
  buildConnectorsDrill,
  getConnectors,
  getFalseFriendsDrill,
  getFalseFriendsList,
  getVocabDrill,
  getVocabList,
  getVocabMasteryMeta,
  getVocabThemeStats,
  recordVocabResult,
  type VocabDrillMode,
} from '../../engines/language-ateliers.js';
import { useApp } from '../state/AppContext';
import {
  ALL_LEVEL_OPTIONS,
  EMPTY_INPUT_MSG,
  getMasteryBadgeClasses,
  inputCls,
  parseManualVocabLines,
  pillActiveCls,
  pillIdleCls,
  selectCls,
  type LevelChoice,
  type SharedTabProps,
} from './langAtelierShared';

const VOCAB_MODES: readonly { id: VocabDrillMode; label: string }[] = [
  { id: 'fr_to_target', label: 'Français → Langue cible (saisie)' },
  { id: 'target_to_fr', label: 'Langue cible → Français (saisie)' },
  { id: 'flashcard', label: 'Flashcards recto-verso (rapide)' },
  { id: 'context', label: 'En contexte (phrase à trous)' },
  { id: 'qcm', label: 'QCM (Cible → FR)' },
  { id: 'qcm_fr_to_target', label: 'QCM (FR → Cible)' },
];

type VocabSubMode = 'vocab' | 'custom_lists' | 'false_friends' | 'connectors';
type MasteryFilter = 'all' | 'review' | 'new' | 'learning' | 'mastered';

export const VocabAtelierTab: React.FC<SharedTabProps> = ({
  activeLang,
  db,
  mutateLangDb,
  bank,
  onLaunchCoach,
  onLaunchDictation,
}) => {
  const { contentIndex, isOffline } = useApp();
  const dbRef = useRef(db);
  dbRef.current = db;

  const aiLangEnabled = isAiFeatureEnabled(db.settings.ai, 'languages');
  const [subMode, setSubMode] = useState<VocabSubMode>(
    activeLang === 'fr' ? 'connectors' : 'vocab',
  );
  const effectiveSubMode: VocabSubMode = activeLang === 'fr' ? 'connectors' : subMode;

  // Step switcher inside Vocab ("1. Fiches & Listes" -> "2. S'entraîner")
  const [vocabStep, setVocabStep] = useState<'learn' | 'practice'>('learn');
  const [theme, setTheme] = useState<string>('all');
  const [level, setLevel] = useState<LevelChoice>('up_to_4e');
  const [mode, setMode] = useState<VocabDrillMode>('fr_to_target');
  const [onlyToReview, setOnlyToReview] = useState<boolean>(false);
  const [retryIds, setRetryIds] = useState<string[] | null>(null);
  const [seriesNonce, setSeriesNonce] = useState(0);

  // Study list ("1. Fiches & Listes") state
  const [studySearch, setStudySearch] = useState('');
  const [studyMastery, setStudyMastery] = useState<MasteryFilter>('all');
  const [hideTranslations, setHideTranslations] = useState(false);
  const [studyRevealed, setStudyRevealed] = useState<Record<string, boolean>>({});
  const [studyLimit, setStudyLimit] = useState<number>(60);

  useEffect(() => {
    setStudyLimit(60);
  }, [activeLang, theme, level, studyMastery, studySearch]);

  // Practice ("2. S'entraîner") state
  const [vocabInputs, setVocabInputs] = useState<Record<string, string>>({});
  const [vocabRevealed, setVocabRevealed] = useState<Record<string, boolean>>({});
  const [vocabChecked, setVocabChecked] = useState<Record<string, { ok: boolean; msg: string }>>({});
  const [vocabRated, setVocabRated] = useState<Record<string, 'known' | 'review'>>({});
  const [vocabQcmPicked, setVocabQcmPicked] = useState<Record<string, number>>({});
  const [vocabEmptyNotice, setVocabEmptyNotice] = useState<Record<string, string>>({});
  const [flashIdx, setFlashIdx] = useState(0);

  // False friends ("1. Fiche des pièges" -> "2. Quiz")
  const [ffStep, setFfStep] = useState<'learn' | 'quiz'>('learn');
  const [ffSearch, setFfSearch] = useState('');
  const [ffChoices, setFfChoices] = useState<Record<string, number>>({});

  // Connectors ("1. Fiches par fonction" -> "2. Quiz")
  const [connView, setConnView] = useState<'cards' | 'quiz'>('cards');
  const [fnFilter, setFnFilter] = useState<string>('all');
  const [connChoices, setConnChoices] = useState<Record<string, number>>({});

  // Custom lists ("Mes listes perso") creator state
  const [aiTopic, setAiTopic] = useState('');
  const [aiCount, setAiCount] = useState<number>(14);
  const [aiLevel, setAiLevel] = useState<GradeLevel>('4e');
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [manualTitle, setManualTitle] = useState('');
  const [manualRaw, setManualRaw] = useState('');
  const [manualOrder, setManualOrder] = useState<'target_first' | 'fr_first'>('target_first');
  const [manualFeedback, setManualFeedback] = useState<string | null>(null);

  useEffect(() => {
    stopSpeech();
    setSubMode(activeLang === 'fr' ? 'connectors' : 'vocab');
    setVocabStep('learn');
    setTheme('all');
    setLevel('up_to_4e');
    setMode('fr_to_target');
    setOnlyToReview(false);
    setRetryIds(null);
    setStudySearch('');
    setStudyMastery('all');
    setHideTranslations(false);
    setStudyRevealed({});
    setVocabInputs({});
    setVocabRevealed({});
    setVocabChecked({});
    setVocabRated({});
    setVocabQcmPicked({});
    setVocabEmptyNotice({});
    setFlashIdx(0);
    setFfStep('learn');
    setFfSearch('');
    setFfChoices({});
    setFnFilter('all');
    setConnChoices({});
    setAiError(null);
    setManualFeedback(null);
    setSeriesNonce((n) => n + 1);
  }, [activeLang]);

  const clearPracticeCards = (keepRetryIds = false) => {
    stopSpeech();
    setVocabInputs({});
    setVocabRevealed({});
    setVocabChecked({});
    setVocabRated({});
    setVocabQcmPicked({});
    setVocabEmptyNotice({});
    setFlashIdx(0);
    setFfChoices({});
    setConnChoices({});
    if (!keepRetryIds) setRetryIds(null);
    setSeriesNonce((n) => n + 1);
  };

  const customListsForLang = useMemo(
    () =>
      (db.langStats.customVocabLists ?? []).filter((l) => l.lang === activeLang),
    [db.langStats.customVocabLists, activeLang],
  );

  const themeSummaries = useMemo(() => {
    if (activeLang === 'fr') return [];
    return getVocabThemeStats(activeLang, level, db);
  }, [activeLang, level, db]);

  const studyList = useMemo(() => {
    if (activeLang === 'fr') return [];
    return getVocabList(
      activeLang,
      { theme, level, mastery: studyMastery, search: studySearch },
      db,
    );
  }, [activeLang, theme, level, studyMastery, studySearch, db]);

  const vocabDrill = useMemo(() => {
    if (activeLang === 'fr') return [];
    return getVocabDrill(
      activeLang,
      {
        count: retryIds ? retryIds.length : 8,
        theme,
        level,
        mode,
        onlyToReview,
        vocabIds: retryIds ?? undefined,
      },
      dbRef.current,
    );
  }, [activeLang, theme, level, mode, onlyToReview, retryIds, seriesNonce]);

  const falseFriendsList = useMemo(() => {
    if (activeLang === 'fr') return [];
    return getFalseFriendsList(activeLang, { search: ffSearch });
  }, [activeLang, ffSearch]);

  const falseFriendsDrill = useMemo(() => {
    if (activeLang === 'fr') return [];
    return getFalseFriendsDrill(activeLang, 8);
  }, [activeLang, seriesNonce]);

  const connectorsList = useMemo(
    () => getConnectors(activeLang, fnFilter),
    [activeLang, fnFilter],
  );

  const connectorsQuiz = useMemo(
    () => buildConnectorsDrill(activeLang, 8),
    [activeLang, seriesNonce],
  );

  const activeThemeMeta = useMemo(
    () => themeSummaries.find((t) => t.id === theme) ?? null,
    [themeSummaries, theme],
  );

  const totalToReviewCount = useMemo(
    () => themeSummaries.reduce((acc, t) => acc + t.toReview, 0),
    [themeSummaries],
  );

  const recordVocabOnce = (vocabId: string, known: boolean) => {
    if (activeLang === 'fr') return;
    if (vocabRated[vocabId]) return;
    setVocabRated((p) => ({ ...p, [vocabId]: known ? 'known' : 'review' }));
    mutateLangDb((draft) => {
      recordVocabResult(draft, activeLang, vocabId, known);
    });
  };

  // End-of-series recap calculation
  const seriesStats = useMemo(() => {
    if (vocabDrill.length === 0) return null;
    const ratedCount = vocabDrill.filter((item) => Boolean(vocabRated[item.vocabId])).length;
    const knownCount = vocabDrill.filter((item) => vocabRated[item.vocabId] === 'known').length;
    const missedIds = vocabDrill
      .filter((item) => vocabRated[item.vocabId] === 'review')
      .map((item) => item.vocabId);
    return {
      total: vocabDrill.length,
      ratedCount,
      knownCount,
      missedIds,
      isComplete: ratedCount === vocabDrill.length,
    };
  }, [vocabDrill, vocabRated]);

  const startPracticeForTheme = (targetTheme: string, targetMode?: VocabDrillMode) => {
    setTheme(targetTheme);
    if (targetMode) setMode(targetMode);
    setOnlyToReview(false);
    setSubMode('vocab');
    setVocabStep('practice');
    clearPracticeCards(false);
  };

  const openStudyForTheme = (targetTheme: string) => {
    setTheme(targetTheme);
    setStudyMastery('all');
    setStudySearch('');
    setSubMode('vocab');
    setVocabStep('learn');
  };

  const handleLaunchCoachForCurrent = (targetThemeId?: string) => {
    if (activeLang === 'fr' || !onLaunchCoach) return;
    const effectiveTheme = targetThemeId ?? theme;
    const tMeta = themeSummaries.find((t) => t.id === effectiveTheme);
    const label = tMeta ? tMeta.fr : `Vocabulaire ${activeLang === 'en' ? 'anglais' : 'espagnol'}`;
    const list = getVocabList(activeLang, { theme: effectiveTheme, level }, db);
    // Prioritize words marked "À revoir" or unseen so Stan actively reuses what he needs most
    const sorted = [...list].sort((a, b) => {
      const score = (s: string) => (s === 'review' ? 0 : s === 'new' ? 1 : s === 'learning' ? 2 : 3);
      return score(a.masteryStatus) - score(b.masteryStatus);
    });
    const targetWords = sorted.slice(0, 8).map((w) => w.speakText);
    onLaunchCoach(activeLang, label, targetWords);
  };

  const saveCustomList = (list: CustomVocabList) => {
    mutateLangDb(
      (draft) => {
        const existing = draft.langStats.customVocabLists ?? [];
        draft.langStats.customVocabLists = [list, ...existing.filter((x) => x.id !== list.id)];
      },
      { countActivity: true },
    );
  };

  const deleteCustomList = (listId: string) => {
    mutateLangDb((draft) => {
      draft.langStats.customVocabLists = (draft.langStats.customVocabLists ?? []).filter(
        (x) => x.id !== listId,
      );
    });
    if (theme === `custom:${listId}`) {
      setTheme('all');
    }
  };

  const handleGenerateAiList = async (rawWordList?: string) => {
    if (activeLang === 'fr' || aiGenerating) return;
    if (isOffline) {
      setAiError('Mode hors-ligne : reconnecte-toi pour générer une liste avec l’IA.');
      return;
    }
    setAiError(null);
    setManualFeedback(null);
    setAiGenerating(true);
    try {
      const topic = rawWordList ? manualTitle.trim() || 'Fiche de cours' : aiTopic.trim();
      const res = await generateCustomVocabListWithAi({
        db,
        contentIndex,
        lang: activeLang,
        topic,
        level: aiLevel,
        count: aiCount,
        rawWordList,
        config: db.settings.ai,
      });
      if (!res.ok || !res.list) {
        setAiError(res.error || 'Génération IA indisponible.');
        return;
      }
      saveCustomList(res.list);
      if (rawWordList) {
        setManualTitle('');
        setManualRaw('');
      } else {
        setAiTopic('');
      }
      openStudyForTheme(`custom:${res.list.id}`);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Erreur lors de la génération IA.');
    } finally {
      setAiGenerating(false);
    }
  };

  const handleSaveManualList = () => {
    if (activeLang === 'fr') return;
    setManualFeedback(null);
    const title = manualTitle.trim();
    if (!title) {
      setManualFeedback('Donne un titre à ta liste (ex. « Vocabulaire chapitre 3 »).');
      return;
    }
    const stamp = Date.now();
    const listId = `manual_${activeLang}_${stamp.toString(36)}`;
    const items = parseManualVocabLines(manualRaw, listId, '4e', manualOrder);
    if (items.length === 0) {
      setManualFeedback(
        'Ajoute au moins une ligne au format « mot ; traduction » (ex. a castle ; un château).',
      );
      return;
    }
    const newList: CustomVocabList = {
      id: listId,
      lang: activeLang,
      title,
      source: 'manual',
      items,
      createdAt: stamp,
      updatedAt: stamp,
    };
    saveCustomList(newList);
    setManualTitle('');
    setManualRaw('');
    openStudyForTheme(`custom:${newList.id}`);
  };

  return (
    <div className="space-y-4 min-w-0">
      {/* Header + Sub-mode tabs */}
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="space-y-1 min-w-0">
          <h2 className="text-lg font-extrabold m-0">
            {activeLang === 'fr'
              ? 'Connecteurs logiques'
              : 'Vocabulaire, Listes perso, Faux-amis & Connecteurs'}
          </h2>
          <p className="text-xs text-[var(--muted)] m-0">
            {activeLang === 'fr'
              ? '1. Révise les 38 connecteurs classés par fonction, puis 2. entraîne-toi au quiz.'
              : '1. Apprends d’abord les listes structurées par thème, puis 2. teste-toi : les mots ratés reviennent automatiquement plus vite.'}
          </p>
        </div>

        <div role="tablist" aria-label="Sous-modes vocabulaire" className="flex flex-wrap gap-1.5">
          {activeLang !== 'fr' && (
            <>
              <button
                type="button"
                role="tab"
                data-testid="vocab-subtab-themes"
                aria-selected={effectiveSubMode === 'vocab'}
                onClick={() => {
                  stopSpeech();
                  setSubMode('vocab');
                }}
                className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
                  effectiveSubMode === 'vocab' ? pillActiveCls : pillIdleCls
                }`}
              >
                Vocabulaire par thème
              </button>
              <button
                type="button"
                role="tab"
                data-testid="vocab-subtab-custom"
                aria-selected={effectiveSubMode === 'custom_lists'}
                onClick={() => {
                  stopSpeech();
                  setSubMode('custom_lists');
                }}
                className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
                  effectiveSubMode === 'custom_lists' ? pillActiveCls : pillIdleCls
                }`}
              >
                Mes listes perso ({customListsForLang.length})
              </button>
              <button
                type="button"
                role="tab"
                data-testid="vocab-subtab-false-friends"
                aria-selected={effectiveSubMode === 'false_friends'}
                onClick={() => {
                  stopSpeech();
                  setSubMode('false_friends');
                }}
                className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
                  effectiveSubMode === 'false_friends' ? pillActiveCls : pillIdleCls
                }`}
              >
                Faux-amis ({falseFriendsList.length})
              </button>
            </>
          )}
          <button
            type="button"
            role="tab"
            data-testid="vocab-subtab-connectors"
            aria-selected={effectiveSubMode === 'connectors'}
            onClick={() => {
              stopSpeech();
              setSubMode('connectors');
            }}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
              effectiveSubMode === 'connectors' ? pillActiveCls : pillIdleCls
            }`}
          >
            Connecteurs logiques
          </button>
        </div>
      </div>

      {/* ====================================================================
          SUB-MODE 1: VOCABULAIRE PAR THÈME (1. Fiches & Listes -> 2. S'entraîner)
         ==================================================================== */}
      {activeLang !== 'fr' && effectiveSubMode === 'vocab' && (
        <div className="space-y-4 min-w-0">
          {/* Explicit 2-step workflow bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--accent)]/25 bg-[var(--accent-soft)]/30 p-3">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Étapes vocabulaire">
              <button
                type="button"
                data-testid="vocab-step-learn"
                aria-pressed={vocabStep === 'learn'}
                onClick={() => {
                  stopSpeech();
                  setVocabStep('learn');
                }}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold border cursor-pointer ${
                  vocabStep === 'learn' ? pillActiveCls : pillIdleCls
                }`}
              >
                1. Fiches &amp; Listes ({studyList.length} mots)
              </button>
              <button
                type="button"
                data-testid="vocab-step-practice"
                aria-pressed={vocabStep === 'practice'}
                onClick={() => {
                  stopSpeech();
                  setVocabStep('practice');
                }}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold border cursor-pointer ${
                  vocabStep === 'practice' ? pillActiveCls : pillIdleCls
                }`}
              >
                2. S’entraîner (se tester)
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-[var(--ink-soft)]">
              {totalToReviewCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setTheme('all');
                    setOnlyToReview(true);
                    setVocabStep('practice');
                    clearPracticeCards(false);
                  }}
                  className="px-2.5 py-1 rounded-full bg-[var(--amber-soft)] text-[var(--amber)] border border-[var(--amber)]/35 font-bold cursor-pointer"
                >
                  ↻ {totalToReviewCount} mot{totalToReviewCount > 1 ? 's' : ''} à revoir
                </button>
              )}
              <button
                type="button"
                onClick={() => setSubMode('custom_lists')}
                className="px-2.5 py-1 rounded-full bg-[var(--surface)] text-[var(--accent)] border border-[var(--border)] font-bold cursor-pointer hover:border-[var(--accent)]"
              >
                + Ma liste de cours
              </button>
            </div>
          </div>

          {/* STEP 1: STRUCTURED VOCABULARY LIST FOR LEARNING */}
          {vocabStep === 'learn' && (
            <div className="space-y-4 min-w-0">
              {/* Theme progress pills */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold uppercase tracking-wide text-[var(--muted)]">
                  Choisis un thème à réviser
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setTheme('all')}
                    className={`px-2.5 py-1 rounded-full text-xs font-bold border cursor-pointer ${
                      theme === 'all' ? pillActiveCls : pillIdleCls
                    }`}
                  >
                    Tous les thèmes ({themeSummaries.reduce((a, t) => a + t.total, 0)})
                  </button>
                  {themeSummaries.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTheme(t.id)}
                      className={`px-2.5 py-1 rounded-full text-xs font-semibold border cursor-pointer inline-flex items-center gap-1.5 ${
                        theme === t.id ? pillActiveCls : pillIdleCls
                      }`}
                    >
                      <span>{t.isCustom ? `📝 ${t.fr}` : t.fr}</span>
                      <span className="opacity-75 text-[11px]">({t.total})</span>
                      {t.progressPct > 0 && (
                        <span className="text-[10px] font-extrabold opacity-90">
                          {t.progressPct}%
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>

              {/* Filter & Cache-cache bar */}
              <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] p-3">
                <input
                  type="search"
                  data-testid="vocab-study-search"
                  value={studySearch}
                  onChange={(e) => setStudySearch(e.target.value)}
                  placeholder="Rechercher un mot (FR ou langue)..."
                  aria-label="Rechercher un mot de vocabulaire"
                  className={inputCls}
                />

                <select
                  aria-label="Filtrer par niveau de vocabulaire"
                  value={level}
                  onChange={(e) => setLevel(e.target.value as LevelChoice)}
                  className={selectCls}
                >
                  {ALL_LEVEL_OPTIONS.map((lv) => (
                    <option key={lv.id} value={lv.id}>
                      {lv.label}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filtrer par niveau de maîtrise"
                  value={studyMastery}
                  onChange={(e) => setStudyMastery(e.target.value as MasteryFilter)}
                  className={selectCls}
                >
                  <option value="all">Toutes maîtrises</option>
                  <option value="review">À revoir</option>
                  <option value="new">Nouveaux</option>
                  <option value="learning">En cours</option>
                  <option value="mastered">Maîtrisés ✓</option>
                </select>

                <button
                  type="button"
                  data-testid="vocab-cache-cache-toggle"
                  aria-pressed={hideTranslations}
                  onClick={() => {
                    setHideTranslations((v) => !v);
                    setStudyRevealed({});
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer shrink-0 ${
                    hideTranslations ? pillActiveCls : pillIdleCls
                  }`}
                >
                  {hideTranslations ? '👁️ Traductions cachées' : '🙈 Mode cache-cache'}
                </button>
              </div>

              {/* Action bar connecting Study -> Practice / Dictation / AI Coach */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3">
                <div className="text-xs text-[var(--ink-soft)]">
                  <strong className="text-[var(--ink)]">
                    {activeThemeMeta ? activeThemeMeta.fr : 'Tout le vocabulaire'}
                  </strong>{' '}
                  · {studyList.length} mot{studyList.length > 1 ? 's' : ''} affiché
                  {studyList.length > 1 ? 's' : ''}
                  {activeThemeMeta && activeThemeMeta.total > 0 && (
                    <span className="text-[var(--muted)]">
                      {' '}
                      ({activeThemeMeta.mastered} acquis · {activeThemeMeta.toReview} à revoir)
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="vocab-launch-practice-btn"
                    onClick={() => startPracticeForTheme(theme)}
                    disabled={studyList.length === 0}
                    className="cap-btn-primary px-3.5 py-1.5 text-xs font-bold"
                  >
                    🎯 Me tester sur cette liste →
                  </button>
                  {onLaunchDictation && (
                    <button
                      type="button"
                      onClick={() => onLaunchDictation(theme)}
                      disabled={studyList.length === 0}
                      className="cap-btn-soft px-3 py-1.5 text-xs font-bold"
                    >
                      🎧 Dictée audio
                    </button>
                  )}
                  {aiLangEnabled && onLaunchCoach && (
                    <button
                      type="button"
                      data-testid="vocab-launch-coach-btn"
                      onClick={() => handleLaunchCoachForCurrent(theme)}
                      disabled={studyList.length === 0}
                      className="px-3 py-1.5 rounded-xl text-xs font-bold border border-[var(--indigo)]/40 bg-[var(--indigo-soft)] text-[var(--indigo)] cursor-pointer hover:opacity-90"
                    >
                      🎙️ Pratiquer à l’oral (IA)
                    </button>
                  )}
                </div>
              </div>

              {/* Structured Vocabulary Study Table */}
              {studyList.length === 0 ? (
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 text-sm space-y-2">
                  <p className="m-0 text-[var(--ink-soft)]">
                    Aucun mot ne correspond à ces filtres.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setTheme('all');
                      setLevel('up_to_4e');
                      setStudyMastery('all');
                      setStudySearch('');
                    }}
                    className="cap-btn-primary px-3.5 py-1.5 text-xs"
                  >
                    Réinitialiser les filtres
                  </button>
                </div>
              ) : (
                <div
                  data-testid="vocab-study-list"
                  className="w-full max-w-full overflow-x-auto rounded-2xl border border-[var(--border)]"
                >
                  <table className="w-full border-collapse text-xs sm:text-sm">
                    <thead>
                      <tr className="bg-[var(--surface-2)] text-left border-b border-[var(--border)]">
                        <th className="p-2.5 font-bold">
                          {activeLang === 'en' ? 'Anglais' : 'Espagnol'}
                        </th>
                        <th className="p-2.5 font-bold">Français</th>
                        <th className="p-2.5 font-bold hidden md:table-cell">Exemple en contexte</th>
                        <th className="p-2.5 font-bold">Maîtrise</th>
                        <th className="p-2.5 font-bold">Audio</th>
                      </tr>
                    </thead>
                    <tbody>
                      {studyList.slice(0, studyLimit).map((w) => {
                        const isMasked = hideTranslations && !studyRevealed[w.id];
                        return (
                          <tr
                            key={w.id}
                            className="border-b border-[var(--border)] last:border-b-0 hover:bg-[var(--surface-2)]/50 align-top"
                          >
                            <td className="p-2.5">
                              <div className="font-extrabold text-[var(--ink)]">{w.target}</div>
                              <div className="flex flex-wrap items-center gap-1 mt-0.5">
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[var(--surface-2)] text-[var(--muted)]">
                                  {w.pos}
                                </span>
                                <span className="text-[10px] font-semibold text-[var(--muted)]">
                                  {w.isCustom ? 'Perso' : w.level}
                                </span>
                              </div>
                            </td>
                            <td className="p-2.5">
                              {isMasked ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setStudyRevealed((p) => ({ ...p, [w.id]: true }))
                                  }
                                  className="px-2.5 py-1 rounded-lg text-xs font-semibold border border-dashed border-[var(--accent)]/60 bg-[var(--accent-soft)]/30 text-[var(--accent)] cursor-pointer"
                                >
                                  Cliquer pour révéler
                                </button>
                              ) : (
                                <div className="font-semibold text-[var(--ink-soft)]">{w.fr}</div>
                              )}
                              {w.example && (
                                <div className="md:hidden text-[11px] italic text-[var(--muted)] mt-1">
                                  {w.example}
                                </div>
                              )}
                            </td>
                            <td className="p-2.5 hidden md:table-cell text-xs italic text-[var(--muted)]">
                              {w.example || '—'}
                            </td>
                            <td className="p-2.5 whitespace-nowrap">
                              <span
                                className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold ${getMasteryBadgeClasses(
                                  w.masteryStatus,
                                )}`}
                              >
                                {w.masteryLabel}
                              </span>
                            </td>
                            <td className="p-2.5">
                              <button
                                type="button"
                                data-testid="audio-play-btn"
                                onClick={() =>
                                  speakText(w.speakText, w.speechLang, {
                                    rate: db.settings.speechRate,
                                  })
                                }
                                className="cap-btn-soft px-2 py-1 text-xs"
                                aria-label={`Écouter ${w.speakText}`}
                              >
                                🔊
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {studyList.length > studyLimit && (
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--surface-2)] border-t border-[var(--border)] px-3 py-2.5">
                      <span className="text-xs text-[var(--muted)]">
                        Affichage de {studyLimit} mots sur {studyList.length} (choisis un thème
                        ci-dessus pour une fiche ciblée)
                      </span>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setStudyLimit((n) => n + 60)}
                          className="cap-btn-soft px-3 py-1 text-xs font-bold"
                        >
                          Afficher +60 mots
                        </button>
                        <button
                          type="button"
                          onClick={() => setStudyLimit(studyList.length)}
                          className="cap-btn-soft px-3 py-1 text-xs font-bold"
                        >
                          Tout afficher ({studyList.length})
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* STEP 2: ADAPTIVE PRACTICE / TESTING */}
          {vocabStep === 'practice' && (
            <div className="space-y-4 min-w-0">
              <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] p-3">
                <label className="flex flex-col sm:flex-row sm:items-center gap-1 text-xs font-semibold text-[var(--muted)]">
                  <span>Thème</span>
                  <select
                    aria-label="Filtrer par thème de vocabulaire"
                    value={theme}
                    onChange={(e) => {
                      setTheme(e.target.value);
                      clearPracticeCards(false);
                    }}
                    className={selectCls}
                  >
                    <option value="all">Tous les thèmes</option>
                    {customListsForLang.length > 0 && (
                      <optgroup label="Mes listes perso">
                        {customListsForLang.map((cl) => (
                          <option key={cl.id} value={`custom:${cl.id}`}>
                            📝 {cl.title} ({cl.items.length})
                          </option>
                        ))}
                      </optgroup>
                    )}
                    <optgroup label="Thèmes du programme">
                      {(activeLang === 'es' ? bank.vocabSrs.themes.es : bank.vocabSrs.themes.en).map(
                        (t) => (
                          <option key={t.id} value={t.id}>
                            {t.fr} ({t.label})
                          </option>
                        ),
                      )}
                    </optgroup>
                  </select>
                </label>

                <label className="flex flex-col sm:flex-row sm:items-center gap-1 text-xs font-semibold text-[var(--muted)]">
                  <span>Niveau</span>
                  <select
                    aria-label="Filtrer par niveau de vocabulaire"
                    value={level}
                    onChange={(e) => {
                      setLevel(e.target.value as LevelChoice);
                      clearPracticeCards(false);
                    }}
                    className={selectCls}
                  >
                    {ALL_LEVEL_OPTIONS.map((lv) => (
                      <option key={lv.id} value={lv.id}>
                        {lv.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col sm:flex-row sm:items-center gap-1 text-xs font-semibold text-[var(--muted)]">
                  <span>Mode</span>
                  <select
                    aria-label="Mode d'exercice de vocabulaire"
                    value={mode}
                    onChange={(e) => {
                      setMode(e.target.value as VocabDrillMode);
                      clearPracticeCards(false);
                    }}
                    className={selectCls}
                  >
                    {VOCAB_MODES.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-soft)] cursor-pointer px-2 py-1">
                  <input
                    type="checkbox"
                    checked={onlyToReview}
                    onChange={(e) => {
                      setOnlyToReview(e.target.checked);
                      clearPracticeCards(false);
                    }}
                  />
                  <span>Mots à revoir uniquement</span>
                </label>

                <button
                  type="button"
                  onClick={() => clearPracticeCards(false)}
                  className="cap-btn-soft px-3 py-1.5 text-xs font-bold sm:ml-auto shrink-0"
                >
                  ↻ Nouvelle série
                </button>
              </div>

              {/* End-of-series recap banner */}
              {seriesStats && seriesStats.isComplete && (
                <div
                  data-testid="vocab-series-recap"
                  className="rounded-2xl border border-[var(--emerald)]/35 bg-[var(--emerald-soft)]/40 p-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="text-sm font-extrabold text-[var(--ink)]">
                      Série terminée : {seriesStats.knownCount}/{seriesStats.total} maîtrisés !
                    </div>
                    <p className="text-xs text-[var(--ink-soft)] m-0">
                      {seriesStats.missedIds.length > 0
                        ? `${seriesStats.missedIds.length} mot${seriesStats.missedIds.length > 1 ? 's' : ''} mis en « À revoir » pour revenir en priorité.`
                        : 'Parfait ! Tous les mots de cette série ont progressé.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {seriesStats.missedIds.length > 0 && (
                      <button
                        type="button"
                        data-testid="vocab-retry-missed-btn"
                        onClick={() => {
                          setRetryIds(seriesStats.missedIds);
                          clearPracticeCards(true);
                        }}
                        className="cap-btn-primary px-3.5 py-1.5 text-xs font-bold"
                      >
                        ↻ Retester mes erreurs ({seriesStats.missedIds.length})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => clearPracticeCards(false)}
                      className="cap-btn-soft px-3.5 py-1.5 text-xs font-bold"
                    >
                      Nouvelle série
                    </button>
                    <button
                      type="button"
                      onClick={() => setVocabStep('learn')}
                      className="cap-btn-soft px-3.5 py-1.5 text-xs font-bold"
                    >
                      Revoir la liste
                    </button>
                  </div>
                </div>
              )}

              {vocabDrill.length === 0 ? (
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 text-sm space-y-2">
                  <p className="m-0 text-[var(--ink-soft)]">
                    {onlyToReview
                      ? 'Aucun mot marqué « À revoir » dans cette sélection. Bravo !'
                      : 'Aucun mot trouvé pour ce thème et ce niveau.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setTheme('all');
                      setLevel('up_to_4e');
                      setOnlyToReview(false);
                      clearPracticeCards(false);
                    }}
                    className="cap-btn-primary px-3.5 py-1.5 text-xs"
                  >
                    Réinitialiser les filtres
                  </button>
                </div>
              ) : mode === 'flashcard' ? (
                /* 1-by-1 Rapid Flashcard Deck */
                (() => {
                  const safeIdx = Math.min(flashIdx, vocabDrill.length - 1);
                  const item = vocabDrill[safeIdx]!;
                  const isFlipped = Boolean(vocabRevealed[item.vocabId]);
                  const rated = vocabRated[item.vocabId];
                  const liveCard = db.langSRS.vocab[activeLang][item.vocabId];
                  const liveMastery = getVocabMasteryMeta(liveCard);

                  const rateAndAdvance = (known: boolean) => {
                    recordVocabOnce(item.vocabId, known);
                    if (safeIdx < vocabDrill.length - 1) {
                      setFlashIdx(safeIdx + 1);
                    }
                  };

                  return (
                    <div
                      data-testid="vocab-flashcard-player"
                      className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 space-y-4 max-w-2xl mx-auto"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs font-bold text-[var(--muted)]">
                        <span>
                          Carte {safeIdx + 1} / {vocabDrill.length}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${getMasteryBadgeClasses(
                            liveMastery.status,
                          )}`}
                        >
                          {liveMastery.label}
                        </span>
                      </div>

                      <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] p-6 text-center space-y-3">
                        <div className="text-[11px] font-bold uppercase tracking-wide text-[var(--muted)]">
                          {item.pos} · Comment dit-on en {activeLang === 'en' ? 'anglais' : 'espagnol'} ?
                        </div>
                        <div className="text-xl sm:text-2xl font-extrabold text-[var(--ink)]">
                          {item.fr}
                        </div>

                        {!isFlipped ? (
                          <button
                            type="button"
                            onClick={() =>
                              setVocabRevealed((p) => ({ ...p, [item.vocabId]: true }))
                            }
                            className="cap-btn-primary px-5 py-2 text-xs sm:text-sm font-bold mt-2"
                          >
                            Voir la traduction
                          </button>
                        ) : (
                          <div className="space-y-3 pt-3 border-t border-[var(--border)] cap-fade-in">
                            <div className="flex items-center justify-center gap-2 flex-wrap">
                              <span className="text-xl font-extrabold text-[var(--accent)]">
                                {item.target}
                              </span>
                              <button
                                type="button"
                                data-testid="audio-play-btn"
                                onClick={() =>
                                  speakText(item.speakText, item.speechLang, {
                                    rate: db.settings.speechRate,
                                  })
                                }
                                className="cap-btn-soft px-2.5 py-1 text-xs"
                                aria-label={`Écouter ${item.speakText}`}
                              >
                                🔊 Écouter
                              </button>
                            </div>
                            {item.example && (
                              <p className="text-xs sm:text-sm italic text-[var(--muted)] m-0">
                                Ex. : {item.example}
                              </p>
                            )}
                            <div className="flex justify-center flex-wrap gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => rateAndAdvance(true)}
                                className="px-4 py-2 rounded-xl text-xs font-bold border bg-[var(--emerald-soft)] text-[var(--emerald)] border-[var(--emerald)]/40 cursor-pointer"
                              >
                                ✓ Je sais
                              </button>
                              <button
                                type="button"
                                onClick={() => rateAndAdvance(false)}
                                className="px-4 py-2 rounded-xl text-xs font-bold border bg-[var(--amber-soft)] text-[var(--amber)] border-[var(--amber)]/40 cursor-pointer"
                              >
                                ↻ À revoir
                              </button>
                            </div>
                            {rated && (
                              <div className="text-xs font-bold text-[var(--emerald)]">
                                Enregistré ({rated === 'known' ? 'Je sais' : 'À revoir'})
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          disabled={safeIdx === 0}
                          onClick={() => setFlashIdx((i) => Math.max(0, i - 1))}
                          className="cap-btn-soft px-3 py-1.5 text-xs font-bold"
                        >
                          ← Précédente
                        </button>
                        <button
                          type="button"
                          disabled={safeIdx >= vocabDrill.length - 1}
                          onClick={() =>
                            setFlashIdx((i) => Math.min(vocabDrill.length - 1, i + 1))
                          }
                          className="cap-btn-soft px-3 py-1.5 text-xs font-bold"
                        >
                          Suivante →
                        </button>
                      </div>
                    </div>
                  );
                })()
              ) : (
                /* Standard Grid Modes (fr_to_target, target_to_fr, context, qcm, qcm_fr_to_target) */
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {vocabDrill.map((item) => {
                    const key = `${seriesNonce}-${item.vocabId}`;
                    const liveCard = db.langSRS.vocab[activeLang][item.vocabId];
                    const liveMastery = getVocabMasteryMeta(liveCard);
                    const isRevealed = Boolean(vocabRevealed[item.vocabId]);
                    const checked = vocabChecked[item.vocabId];
                    const rated = vocabRated[item.vocabId];
                    const qcmPicked = vocabQcmPicked[item.vocabId];
                    const notice = vocabEmptyNotice[item.vocabId];

                    const handleCheckVocabText = () => {
                      if (item.t !== 'text') return;
                      const val = (vocabInputs[item.vocabId] ?? '').trim();
                      if (!val) {
                        setVocabEmptyNotice((p) => ({ ...p, [item.vocabId]: EMPTY_INPUT_MSG }));
                        return;
                      }
                      const ok = item.a.some((ans) => normalizeText(ans) === normalizeText(val));
                      setVocabChecked((p) => ({
                        ...p,
                        [item.vocabId]: {
                          ok,
                          msg: ok
                            ? `✓ Correct ! ${item.x}`
                            : `✗ Attendu : ${item.a[0] ?? ''} — ${item.x}`,
                        },
                      }));
                      setVocabRevealed((p) => ({ ...p, [item.vocabId]: true }));
                      setVocabEmptyNotice((p) => ({ ...p, [item.vocabId]: '' }));
                      recordVocabOnce(item.vocabId, ok);
                    };

                    return (
                      <article
                        key={key}
                        className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2.5 min-w-0 flex flex-col justify-between"
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="space-y-1 min-w-0">
                              <div className="text-sm font-extrabold text-[var(--ink)] break-words">
                                {item.q}
                              </div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[var(--muted)]">
                                  {item.pos}
                                </span>
                                <span
                                  className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${getMasteryBadgeClasses(
                                    liveMastery.status,
                                  )}`}
                                >
                                  {liveMastery.label}
                                </span>
                              </div>
                            </div>

                            <button
                              type="button"
                              data-testid="audio-play-btn"
                              onClick={() =>
                                speakText(item.speakText, item.speechLang, {
                                  rate: db.settings.speechRate,
                                })
                              }
                              className="cap-btn-soft px-2.5 py-1 text-xs shrink-0"
                              aria-label={`Écouter ${item.speakText}`}
                            >
                              🔊
                            </button>
                          </div>

                          {item.t === 'text' ? (
                            !isRevealed ? (
                              <div className="space-y-2 pt-1">
                                <div className="flex flex-col sm:flex-row gap-2">
                                  <input
                                    type="text"
                                    value={vocabInputs[item.vocabId] ?? ''}
                                    onChange={(e) => {
                                      setVocabInputs((p) => ({
                                        ...p,
                                        [item.vocabId]: e.target.value,
                                      }));
                                      setVocabEmptyNotice((p) =>
                                        p[item.vocabId] ? { ...p, [item.vocabId]: '' } : p,
                                      );
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') handleCheckVocabText();
                                    }}
                                    placeholder={
                                      item.mode === 'context'
                                        ? 'Complète le mot manquant...'
                                        : 'Tape la traduction (facultatif)...'
                                    }
                                    aria-label={`Traduction pour ${item.q}`}
                                    className={inputCls}
                                  />
                                  <button
                                    type="button"
                                    onClick={handleCheckVocabText}
                                    className="cap-btn-primary px-3 py-1.5 text-xs shrink-0"
                                  >
                                    Vérifier
                                  </button>
                                </div>
                                {notice && (
                                  <p className="text-xs font-semibold text-[var(--amber)] m-0">
                                    {notice}
                                  </p>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setVocabRevealed((p) => ({ ...p, [item.vocabId]: true }))
                                  }
                                  className="cap-btn-soft w-full py-1.5 text-xs font-semibold"
                                >
                                  Voir la traduction
                                </button>
                              </div>
                            ) : (
                              <div className="space-y-2 pt-1">
                                {checked && (
                                  <div
                                    className={`rounded-xl px-3 py-2 text-xs font-semibold border ${
                                      checked.ok
                                        ? 'bg-[var(--emerald-soft)] text-[var(--emerald)] border-[var(--emerald)]/35'
                                        : 'bg-[var(--rose-soft)] text-[var(--rose)] border-[var(--rose)]/35'
                                    }`}
                                  >
                                    {checked.msg}
                                  </div>
                                )}
                                <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-3 space-y-1">
                                  <div className="text-sm font-extrabold text-[var(--accent)]">
                                    {item.a[0] ?? ''}
                                  </div>
                                  <p className="text-xs text-[var(--ink-soft)] m-0">{item.x}</p>
                                  {item.example && item.mode !== 'context' && (
                                    <p className="text-xs italic text-[var(--muted)] m-0 break-words">
                                      Ex. : {item.example}
                                    </p>
                                  )}
                                </div>

                                {!rated ? (
                                  <div className="flex flex-wrap gap-2">
                                    <button
                                      type="button"
                                      onClick={() => recordVocabOnce(item.vocabId, true)}
                                      className="px-3 py-1.5 rounded-xl text-xs font-bold border bg-[var(--emerald-soft)] text-[var(--emerald)] border-[var(--emerald)]/40 cursor-pointer"
                                    >
                                      ✓ Je sais
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => recordVocabOnce(item.vocabId, false)}
                                      className="px-3 py-1.5 rounded-xl text-xs font-bold border bg-[var(--amber-soft)] text-[var(--amber)] border-[var(--amber)]/40 cursor-pointer"
                                    >
                                      ↻ À revoir
                                    </button>
                                  </div>
                                ) : (
                                  <div className="text-xs font-bold text-[var(--emerald)]">
                                    Enregistré ({rated === 'known' ? 'Je sais' : 'À revoir'} ·{' '}
                                    {liveMastery.label})
                                  </div>
                                )}
                              </div>
                            )
                          ) : (
                            <div className="space-y-2 pt-1">
                              <div className="grid grid-cols-1 gap-1.5">
                                {item.o.map((opt, oi) => {
                                  const isPicked = qcmPicked === oi;
                                  const isDone = qcmPicked !== undefined;
                                  const isCorrectOpt = isDone && oi === item.a;
                                  const isWrongPicked = isDone && isPicked && oi !== item.a;
                                  return (
                                    <button
                                      key={oi}
                                      type="button"
                                      onClick={() => {
                                        if (isDone) return;
                                        setVocabQcmPicked((p) => ({ ...p, [item.vocabId]: oi }));
                                        recordVocabOnce(item.vocabId, oi === item.a);
                                      }}
                                      className={`text-left px-3 py-2 rounded-xl border text-xs cursor-pointer ${
                                        isCorrectOpt
                                          ? 'bg-[var(--emerald-soft)] border-[var(--emerald)] font-bold'
                                          : isWrongPicked
                                            ? 'bg-[var(--rose-soft)] border-[var(--rose)] font-bold'
                                            : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--accent)]'
                                      }`}
                                    >
                                      {opt}
                                    </button>
                                  );
                                })}
                              </div>
                              {qcmPicked !== undefined && (
                                <div className="rounded-xl bg-[var(--surface-2)] p-2.5 text-xs space-y-0.5">
                                  <div className="font-semibold text-[var(--ink)]">{item.x}</div>
                                  {item.example && (
                                    <div className="italic text-[var(--muted)]">
                                      Ex. : {item.example}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ====================================================================
          SUB-MODE 2: MES LISTES PERSO (IA + Import fiche du prof)
         ==================================================================== */}
      {activeLang !== 'fr' && effectiveSubMode === 'custom_lists' && (
        <div className="space-y-4 min-w-0">
          {/* Existing custom lists */}
          {customListsForLang.length > 0 && (
            <div className="space-y-2.5">
              <h3 className="text-sm font-extrabold m-0">
                Tes listes enregistrées ({customListsForLang.length})
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {customListsForLang.map((cl) => (
                  <article
                    key={cl.id}
                    className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-extrabold text-[var(--ink)]">{cl.title}</div>
                        <div className="text-xs text-[var(--muted)]">
                          {cl.items.length} mot{cl.items.length > 1 ? 's' : ''} ·{' '}
                          {cl.source === 'ai' ? '✨ Générée par IA' : '📝 Importée manuellement'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteCustomList(cl.id)}
                        className="text-xs font-semibold text-[var(--rose)] bg-transparent border-0 cursor-pointer hover:underline"
                        aria-label={`Supprimer la liste ${cl.title}`}
                      >
                        Supprimer
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => openStudyForTheme(`custom:${cl.id}`)}
                        className="cap-btn-soft px-3 py-1.5 text-xs font-bold"
                      >
                        📖 Apprendre
                      </button>
                      <button
                        type="button"
                        onClick={() => startPracticeForTheme(`custom:${cl.id}`)}
                        className="cap-btn-primary px-3 py-1.5 text-xs font-bold"
                      >
                        🎯 Me tester
                      </button>
                      {onLaunchDictation && (
                        <button
                          type="button"
                          onClick={() => onLaunchDictation(`custom:${cl.id}`)}
                          className="cap-btn-soft px-3 py-1.5 text-xs font-bold"
                        >
                          🎧 Dictée
                        </button>
                      )}
                      {aiLangEnabled && onLaunchCoach && (
                        <button
                          type="button"
                          onClick={() => handleLaunchCoachForCurrent(`custom:${cl.id}`)}
                          className="px-2.5 py-1.5 rounded-xl text-xs font-bold border border-[var(--indigo)]/40 bg-[var(--indigo-soft)] text-[var(--indigo)] cursor-pointer"
                        >
                          🎙️ Oral IA
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}

          {/* AI Custom List Generator */}
          {aiLangEnabled && (
            <div className="rounded-2xl border border-[var(--indigo)]/35 bg-[var(--indigo-soft)]/30 p-4 space-y-3">
              <div>
                <h3 className="text-sm font-extrabold m-0 text-[var(--indigo)]">
                  ✨ Générer une liste de vocabulaire sur mesure (IA)
                </h3>
                <p className="text-xs text-[var(--ink-soft)] m-0 mt-0.5">
                  Tape le thème de ton prochain contrôle (ex. « Les inventions victoriennes », « Le
                  cinéma espagnol ») pour créer instantanément une fiche complète avec exemples.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  data-testid="vocab-ai-topic-input"
                  value={aiTopic}
                  onChange={(e) => setAiTopic(e.target.value)}
                  placeholder={
                    activeLang === 'en'
                      ? 'Ex. Londres au XIXe siècle, Harry Potter, l’espace...'
                      : 'Ex. Le cinéma espagnol, l’Amérique latine, le sport...'
                  }
                  className={inputCls}
                />
                <select
                  aria-label="Nombre de mots à générer"
                  value={aiCount}
                  onChange={(e) => setAiCount(Number(e.target.value))}
                  className={selectCls}
                >
                  <option value={10}>10 mots</option>
                  <option value={14}>14 mots</option>
                  <option value={20}>20 mots</option>
                </select>
                <select
                  aria-label="Niveau de la liste IA"
                  value={aiLevel}
                  onChange={(e) => setAiLevel(e.target.value as GradeLevel)}
                  className={selectCls}
                >
                  <option value="4e">4e</option>
                  <option value="5e">5e</option>
                  <option value="3e">3e</option>
                </select>
                <button
                  type="button"
                  data-testid="vocab-ai-generate-btn"
                  disabled={aiGenerating || isOffline || !aiTopic.trim()}
                  onClick={() => void handleGenerateAiList()}
                  className="cap-btn-primary px-4 py-2 text-xs font-bold shrink-0"
                >
                  {aiGenerating ? 'Génération…' : '✨ Créer la fiche'}
                </button>
              </div>
              {aiError && (
                <div className="rounded-xl bg-[var(--rose-soft)] text-[var(--rose)] border border-[var(--rose)]/30 px-3 py-2 text-xs font-semibold">
                  {aiError}
                </div>
              )}
            </div>
          )}

          {/* Manual / Teacher handout import */}
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 space-y-3">
            <div>
              <h3 className="text-sm font-extrabold m-0">
                📝 Importer ou saisir une liste de cours (du prof)
              </h3>
              <p className="text-xs text-[var(--muted)] m-0 mt-0.5">
                Écris ou colle une paire par ligne séparée par « ; » ou « = » (ex.{' '}
                <code>{activeLang === 'en' ? 'a castle ; un château' : 'un castillo ; un château'}</code>
                ). Fonctionne 100 % hors-ligne !
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                data-testid="vocab-manual-title"
                value={manualTitle}
                onChange={(e) => setManualTitle(e.target.value)}
                placeholder="Titre de ta fiche (ex. Contrôle chap. 4)"
                className={inputCls}
              />
              <select
                aria-label="Ordre des colonnes"
                value={manualOrder}
                onChange={(e) => setManualOrder(e.target.value as 'target_first' | 'fr_first')}
                className={selectCls}
              >
                <option value="target_first">
                  {activeLang === 'en' ? 'Anglais ; Français' : 'Espagnol ; Français'}
                </option>
                <option value="fr_first">
                  {activeLang === 'en' ? 'Français ; Anglais' : 'Français ; Espagnol'}
                </option>
              </select>
            </div>

            <textarea
              data-testid="vocab-manual-textarea"
              value={manualRaw}
              onChange={(e) => setManualRaw(e.target.value)}
              rows={5}
              placeholder={
                activeLang === 'en'
                  ? 'a clue ; un indice\na witness ; un témoin\nto investigate ; enquêter'
                  : 'una pista ; un indice\nun testigo ; un témoin\ninvestigar ; enquêter'
              }
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] p-3 text-xs sm:text-sm font-mono"
            />

            {manualFeedback && (
              <p className="text-xs font-semibold text-[var(--amber)] m-0">{manualFeedback}</p>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="vocab-manual-save-btn"
                onClick={handleSaveManualList}
                className="cap-btn-primary px-4 py-2 text-xs font-bold"
              >
                Enregistrer ma liste
              </button>
              {aiLangEnabled && (
                <button
                  type="button"
                  disabled={aiGenerating || isOffline || !manualRaw.trim()}
                  onClick={() => void handleGenerateAiList(manualRaw)}
                  className="cap-btn-soft px-4 py-2 text-xs font-bold"
                >
                  {aiGenerating ? 'Enrichissement IA…' : '✨ Enrichir avec exemples (IA)'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          SUB-MODE 3: FAUX-AMIS (1. Fiche des pièges -> 2. Quiz)
         ==================================================================== */}
      {activeLang !== 'fr' && effectiveSubMode === 'false_friends' && (
        <div className="space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--accent)]/25 bg-[var(--accent-soft)]/30 p-3">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Étapes faux-amis">
              <button
                type="button"
                data-testid="ff-step-learn"
                aria-pressed={ffStep === 'learn'}
                onClick={() => {
                  stopSpeech();
                  setFfStep('learn');
                }}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold border cursor-pointer ${
                  ffStep === 'learn' ? pillActiveCls : pillIdleCls
                }`}
              >
                1. Fiche des pièges ({falseFriendsList.length})
              </button>
              <button
                type="button"
                data-testid="ff-step-quiz"
                aria-pressed={ffStep === 'quiz'}
                onClick={() => {
                  stopSpeech();
                  setFfStep('quiz');
                }}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold border cursor-pointer ${
                  ffStep === 'quiz' ? pillActiveCls : pillIdleCls
                }`}
              >
                2. Quiz faux-amis
              </button>
            </div>

            {ffStep === 'quiz' && (
              <button
                type="button"
                onClick={() => clearPracticeCards(false)}
                className="cap-btn-soft px-3 py-1.5 text-xs font-bold shrink-0"
              >
                ↻ Nouvelle série
              </button>
            )}
          </div>

          {ffStep === 'learn' ? (
            <div className="space-y-3 min-w-0">
              <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] p-3">
                <input
                  type="search"
                  value={ffSearch}
                  onChange={(e) => setFfSearch(e.target.value)}
                  placeholder="Rechercher un faux-ami..."
                  aria-label="Rechercher un faux-ami"
                  className={inputCls}
                />
                <button
                  type="button"
                  onClick={() => setFfStep('quiz')}
                  className="cap-btn-primary px-3.5 py-1.5 text-xs font-bold shrink-0"
                >
                  🎯 Faire le quiz →
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {falseFriendsList.map((ff) => (
                  <article
                    key={ff.id}
                    className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2 min-w-0"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <strong className="text-base text-[var(--accent)]">{ff.word}</strong>
                        <div className="text-xs text-[var(--rose)] font-semibold">
                          ✗ Ne veut PAS dire « {ff.falseFriendFr} »
                        </div>
                      </div>
                      <button
                        type="button"
                        data-testid="audio-play-btn"
                        onClick={() =>
                          speakText(ff.speakText, ff.speechLang, {
                            rate: db.settings.speechRate,
                          })
                        }
                        className="cap-btn-soft px-2.5 py-1 text-xs shrink-0"
                        aria-label={`Écouter ${ff.word}`}
                      >
                        🔊
                      </button>
                    </div>
                    <div className="text-xs font-bold text-[var(--emerald)]">
                      ✓ Signifie réellement : {ff.realMeaningFr}
                    </div>
                    <div className="text-xs text-[var(--ink-soft)]">
                      Pour dire « {ff.falseFriendFr} », utilise :{' '}
                      <strong>{ff.realTranslation}</strong>
                    </div>
                    {ff.example && (
                      <p className="text-xs italic text-[var(--muted)] m-0">Ex. : {ff.example}</p>
                    )}
                    {ff.trapNote && (
                      <div className="text-[11px] font-semibold text-[var(--amber)]">
                        💡 {ff.trapNote}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {falseFriendsDrill.map((item) => {
                const key = `${seriesNonce}-${item.id}`;
                const picked = ffChoices[key];
                const isDone = picked !== undefined;
                return (
                  <article
                    key={key}
                    className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2.5 min-w-0"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-sm font-extrabold text-[var(--ink)]">{item.q}</div>
                      <button
                        type="button"
                        data-testid="audio-play-btn"
                        onClick={() =>
                          speakText(item.speakText, item.speechLang, {
                            rate: db.settings.speechRate,
                          })
                        }
                        className="cap-btn-soft px-2.5 py-1 text-xs shrink-0"
                        aria-label={`Écouter ${item.word}`}
                      >
                        🔊
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {item.o.map((opt, oi) => {
                        const isCorrectOpt = isDone && oi === item.a;
                        const isWrongPicked = isDone && picked === oi && oi !== item.a;
                        return (
                          <button
                            key={oi}
                            type="button"
                            onClick={() => {
                              if (isDone) return;
                              setFfChoices((p) => ({ ...p, [key]: oi }));
                              mutateLangDb(() => {}, { countActivity: true });
                            }}
                            className={`text-left px-3 py-2 rounded-xl border text-xs sm:text-sm cursor-pointer ${
                              isCorrectOpt
                                ? 'bg-[var(--emerald-soft)] border-[var(--emerald)] font-bold'
                                : isWrongPicked
                                  ? 'bg-[var(--rose-soft)] border-[var(--rose)] font-bold'
                                  : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--accent)]'
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>

                    {isDone && (
                      <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-3 text-xs space-y-1">
                        <div className="font-bold text-[var(--ink)]">
                          {picked === item.a ? '✓ Correct ! ' : '✗ Attention au faux-ami : '}
                          « {item.word} » signifie <strong>{item.realMeaningFr}</strong> (et non «{' '}
                          {item.falseFriendFr} »).
                        </div>
                        <div className="text-[var(--ink-soft)]">
                          Pour traduire « {item.falseFriendFr} », utilise :{' '}
                          <strong>{item.realTranslation}</strong>.
                        </div>
                        <div className="text-[var(--amber)]">{item.trapNote}</div>
                        {item.example && (
                          <div className="italic text-[var(--muted)]">Ex. : {item.example}</div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ====================================================================
          SUB-MODE 4: CONNECTEURS LOGIQUES (FR / EN / ES)
         ==================================================================== */}
      {effectiveSubMode === 'connectors' && (
        <div className="space-y-4 min-w-0">
          <div className="flex items-center justify-between gap-2 flex-wrap rounded-2xl border border-[var(--accent)]/25 bg-[var(--accent-soft)]/30 p-3">
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setConnView('cards')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold border cursor-pointer ${
                  connView === 'cards' ? pillActiveCls : pillIdleCls
                }`}
              >
                1. Fiches par fonction ({connectorsList.length})
              </button>
              <button
                type="button"
                onClick={() => setConnView('quiz')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold border cursor-pointer ${
                  connView === 'quiz' ? pillActiveCls : pillIdleCls
                }`}
              >
                2. Quiz connecteurs
              </button>
            </div>

            {connView === 'quiz' && (
              <button
                type="button"
                onClick={() => clearPracticeCards(false)}
                className="cap-btn-soft px-3 py-1.5 text-xs font-bold shrink-0"
              >
                ↻ Nouvelle série
              </button>
            )}
          </div>

          {connView === 'cards' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setFnFilter('all')}
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold border cursor-pointer ${
                    fnFilter === 'all' ? pillActiveCls : pillIdleCls
                  }`}
                >
                  Toutes les fonctions
                </button>
                {bank.vocabSrs.connectors.functions.map((fn) => (
                  <button
                    key={fn.id}
                    type="button"
                    onClick={() => setFnFilter(fn.id)}
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold border cursor-pointer ${
                      fnFilter === fn.id ? pillActiveCls : pillIdleCls
                    }`}
                  >
                    {fn.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {connectorsList.map((c) => (
                  <article
                    key={c.id}
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 space-y-1 min-w-0"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <strong className="text-sm text-[var(--accent)]">{c.text}</strong>
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[var(--muted)]">
                        {c.fnLabel} · {c.level}
                      </span>
                    </div>
                    {activeLang !== 'fr' && (
                      <div className="text-xs font-semibold text-[var(--ink-soft)]">{c.fr}</div>
                    )}
                    <p className="text-xs italic text-[var(--muted)] m-0 break-words">
                      {c.example}
                    </p>
                  </article>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {connectorsQuiz.map((item, idx) => {
                const key = `${seriesNonce}-${item.id}-${idx}`;
                const picked = connChoices[key];
                const isDone = picked !== undefined;
                return (
                  <article
                    key={key}
                    className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2.5 min-w-0"
                  >
                    <div className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
                      Fonction : {item.fnLabel}
                    </div>
                    <p className="text-sm font-bold text-[var(--ink)] m-0">{item.q}</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {item.o.map((opt, oi) => {
                        const isCorrectOpt = isDone && oi === item.a;
                        const isWrongPicked = isDone && picked === oi && oi !== item.a;
                        return (
                          <button
                            key={oi}
                            type="button"
                            onClick={() => {
                              if (isDone) return;
                              setConnChoices((p) => ({ ...p, [key]: oi }));
                              mutateLangDb(() => {}, { countActivity: true });
                            }}
                            className={`text-left px-3 py-2 rounded-xl border text-xs sm:text-sm cursor-pointer ${
                              isCorrectOpt
                                ? 'bg-[var(--emerald-soft)] border-[var(--emerald)] font-bold'
                                : isWrongPicked
                                  ? 'bg-[var(--rose-soft)] border-[var(--rose)] font-bold'
                                  : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--accent)]'
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                    {isDone && (
                      <div
                        className={`rounded-xl px-3 py-2 text-xs font-semibold border ${
                          picked === item.a
                            ? 'bg-[var(--emerald-soft)] text-[var(--emerald)] border-[var(--emerald)]/35'
                            : 'bg-[var(--rose-soft)] text-[var(--rose)] border-[var(--rose)]/35'
                        }`}
                      >
                        {picked === item.a ? '✓ Correct ! ' : `✗ Attendu : ${item.connector} — `}
                        {item.x}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
