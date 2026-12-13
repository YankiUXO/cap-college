import React, { useEffect, useMemo, useRef, useState } from 'react';
import { isAiFeatureEnabled } from '../../core/ai-connector';
import { normalizeText } from '../../core/grading';
import { getSpeechStatus, onVoicesChanged, speakText, stopSpeech } from '../../core/speech';
import type { GradeLevel, LanguageCode, SubjectId } from '../../core/types';
import { getLanguageBank } from '../../data/registry';
import {
  generateAudioComprehensionWithAi,
  generateWritingPromptWithAi,
  gradeEssayWithAi,
  type AiEssayGradeResult,
} from '../../engines/ai-workflows';
import { AiLanguageCoach, type AiLanguageCoachVocabLaunch } from '../ai/AiLanguageCoach';
import {
  buildAudioDictationDrill,
  buildConjugationDrill,
  buildGrammarDrill,
  buildIrregularDrill,
  buildValeursDesTempsDrill,
  countWords,
  evaluateWordCountStatus,
  explainGrammarError,
  getAudioComprehensionDrills,
  getConjugationHeatmap,
  getConjugationTable,
  getConnectors,
  getGrammarRules,
  getIrregularVerbs,
  getVocabMasteryMeta,
  getWritingPrompts,
  recordConjugationResult,
  recordGrammarResult,
  recordIrregularResult,
  type AudioDictationSource,
  type GrammarDrillItem,
  type IrregularDrillItem,
  type IrregularDrillMode,
} from '../../engines/language-ateliers.js';
import { RichText } from '../components/RichText';
import { useApp } from '../state/AppContext';
import {
  ALL_LEVEL_OPTIONS,
  EMPTY_INPUT_MSG,
  getMasteryBadgeClasses,
  GRAMMAR_LEVEL_OPTIONS,
  inputCls,
  pillActiveCls,
  pillIdleCls,
  selectCls,
  VALEURS_LEVEL_OPTIONS,
  WRITING_LEVEL_OPTIONS,
  type LangTab,
  type LevelChoice,
  type SharedTabProps,
} from './langAtelierShared';
import { VocabAtelierTab } from './VocabAtelierTab';

// ============================================================================
// TAB 1 — VERBES IRRÉGULIERS (EN — F13)
// ============================================================================

const IRR_MODES: readonly { id: IrregularDrillMode; label: string }[] = [
  { id: 'inf_to_past', label: 'Base → Prétérit & Participe passé' },
  { id: 'triplet', label: 'Français → 3 formes (base / prétérit / PP)' },
  { id: 'context', label: 'Verbe en contexte (phrase à trous)' },
  { id: 'family', label: 'Reconnaître la famille sonore (QCM)' },
  { id: 'reverse', label: 'Retrouver la base verbale (QCM)' },
];

const IrregularVerbsTab: React.FC<SharedTabProps> = ({
  activeLang,
  db,
  mutateLangDb,
  bank,
  onSelectLang,
  onSelectTab,
}) => {
  const dbRef = useRef(db);
  dbRef.current = db;

  const [subView, setSubView] = useState<'drill' | 'table'>('drill');
  const [mode, setMode] = useState<IrregularDrillMode>('inf_to_past');
  const [family, setFamily] = useState<string>('all');
  const [level, setLevel] = useState<LevelChoice>('up_to_4e');
  const [seriesNonce, setSeriesNonce] = useState(0);

  // Drill input & grading state (per card index)
  const [pretInputs, setPretInputs] = useState<Record<string, string>>({});
  const [ppInputs, setPpInputs] = useState<Record<string, string>>({});
  const [baseInputs, setBaseInputs] = useState<Record<string, string>>({});
  const [singleInputs, setSingleInputs] = useState<Record<string, string>>({});
  const [qcmChoices, setQcmChoices] = useState<Record<string, number>>({});
  const [checkedMap, setCheckedMap] = useState<Record<string, { ok: boolean; msg: string }>>({});
  const [emptyNotice, setEmptyNotice] = useState<Record<string, string>>({});

  // 115-verb reference table filters (default 'all' so all 115 verbs are immediately browsable)
  const [tableFamily, setTableFamily] = useState<string>('all');
  const [tableLevel, setTableLevel] = useState<LevelChoice>('all');
  const [tableBox, setTableBox] = useState<string>('all');
  const [tableSearch, setTableSearch] = useState<string>('');

  const resetDrillState = () => {
    stopSpeech();
    setPretInputs({});
    setPpInputs({});
    setBaseInputs({});
    setSingleInputs({});
    setQcmChoices({});
    setCheckedMap({});
    setEmptyNotice({});
    setSeriesNonce((n) => n + 1);
  };

  // Active drill uses dbRef.current so checking item #1 NEVER reshuffles the current series
  const drill = useMemo(
    () => buildIrregularDrill({ mode, family, level, count: 6 }, dbRef.current),
    [mode, family, level, seriesNonce],
  );

  // Reference table stays live-reactive with db.langSRS.enIrr
  const tableVerbs = useMemo(
    () =>
      getIrregularVerbs(
        {
          family: tableFamily,
          level: tableLevel,
          box: tableBox === 'all' ? 'all' : Number(tableBox),
          search: tableSearch,
        },
        db,
      ),
    [tableFamily, tableLevel, tableBox, tableSearch, db],
  );

  if (activeLang !== 'en') {
    return (
      <div className="space-y-4 min-w-0">
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 sm:p-5 space-y-3">
          <h2 className="text-lg font-extrabold m-0">Verbes irréguliers — Atelier réservé à l&apos;anglais</h2>
          <p className="text-sm text-[var(--ink-soft)] m-0">
            Cet atelier est spécifique à l&apos;anglais (115 verbes irréguliers en 8 familles sonores, avec
            prétérit, participe passé, IPA et boîtes de Leitner).
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => onSelectLang('en')}
              className="cap-btn-primary px-4 py-2 text-xs sm:text-sm"
            >
              Basculer en 🇬🇧 Anglais
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('conjugation')}
              className="cap-btn-soft px-4 py-2 text-xs sm:text-sm"
            >
              Aller à la Conjugaison
            </button>
          </div>
        </div>
      </div>
    );
  }

  const recordOnce = (cardKey: string, verbId: string, ok: boolean, msg: string) => {
    const alreadyChecked = Boolean(checkedMap[cardKey]);
    setCheckedMap((p) => ({ ...p, [cardKey]: { ok, msg } }));
    setEmptyNotice((p) => {
      if (!p[cardKey]) return p;
      const next = { ...p };
      delete next[cardKey];
      return next;
    });
    if (!alreadyChecked) {
      mutateLangDb((draft) => {
        recordIrregularResult(draft, verbId, ok);
      });
    }
  };

  const handleCheckTextItem = (cardKey: string, item: IrregularDrillItem) => {
    if (item.mode === 'inf_to_past') {
      const pretVal = (pretInputs[cardKey] ?? '').trim();
      const ppVal = (ppInputs[cardKey] ?? '').trim();
      if (!pretVal && !ppVal) {
        setEmptyNotice((p) => ({ ...p, [cardKey]: EMPTY_INPUT_MSG }));
        return;
      }
      const pretOk =
        pretVal.length > 0 &&
        item.expected.pretVariants.some((v) => normalizeText(v) === normalizeText(pretVal));
      const ppOk =
        ppVal.length > 0 &&
        item.expected.ppVariants.some((v) => normalizeText(v) === normalizeText(ppVal));
      const ok = pretOk && ppOk;
      const msg = ok
        ? `✓ Correct ! ${item.x}`
        : `✗ Attendu : Prétérit « ${item.expected.pret} », Participe passé « ${item.expected.pp} » — ${item.x}`;
      recordOnce(cardKey, item.verbId, ok, msg);
      return;
    }

    if (item.mode === 'triplet') {
      const baseVal = (baseInputs[cardKey] ?? '').trim();
      const pretVal = (pretInputs[cardKey] ?? '').trim();
      const ppVal = (ppInputs[cardKey] ?? '').trim();
      if (!baseVal && !pretVal && !ppVal) {
        setEmptyNotice((p) => ({ ...p, [cardKey]: EMPTY_INPUT_MSG }));
        return;
      }
      const baseOk = normalizeText(baseVal) === normalizeText(item.expected.base);
      const pretOk = item.expected.pretVariants.some((v) => normalizeText(v) === normalizeText(pretVal));
      const ppOk = item.expected.ppVariants.some((v) => normalizeText(v) === normalizeText(ppVal));
      const ok = baseOk && pretOk && ppOk;
      const msg = ok
        ? `✓ Correct ! ${item.x}`
        : `✗ Attendu : ${item.expected.base} / ${item.expected.pret} / ${item.expected.pp} — ${item.x}`;
      recordOnce(cardKey, item.verbId, ok, msg);
      return;
    }

    if (item.mode === 'context') {
      const val = (singleInputs[cardKey] ?? '').trim();
      if (!val) {
        setEmptyNotice((p) => ({ ...p, [cardKey]: EMPTY_INPUT_MSG }));
        return;
      }
      const ok = item.a.some((ans) => normalizeText(ans) === normalizeText(val));
      const msg = ok
        ? `✓ Correct ! ${item.x}`
        : `✗ Attendu : ${item.a[0] ?? ''} — ${item.x}`;
      recordOnce(cardKey, item.verbId, ok, msg);
    }
  };

  const handlePickQcm = (cardKey: string, item: IrregularDrillItem, oi: number) => {
    if (item.t !== 'qcm') return;
    if (checkedMap[cardKey]) return;
    setQcmChoices((p) => ({ ...p, [cardKey]: oi }));
    const ok = oi === item.a;
    const expectedText = item.o[item.a] ?? '';
    const msg = ok
      ? `✓ Correct ! ${item.x}`
      : `✗ Attendu : ${expectedText} — ${item.x}`;
    recordOnce(cardKey, item.verbId, ok, msg);
  };

  return (
    <div className="space-y-4 min-w-0">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h2 className="text-lg font-extrabold m-0">Verbes irréguliers anglais (115 verbes · 8 familles)</h2>
          <p className="text-xs text-[var(--muted)] m-0">
            Consulte d&apos;abord le tableau des 115 verbes par sonorité, puis entraîne-toi : les verbes ratés reviennent automatiquement plus vite.
          </p>
        </div>

        <div role="tablist" aria-label="Sous-vues verbes irréguliers" className="flex flex-wrap gap-1.5">
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'drill'}
            onClick={() => {
              stopSpeech();
              setSubView('drill');
            }}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
              subView === 'drill' ? pillActiveCls : pillIdleCls
            }`}
          >
            Entraînement
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'table'}
            onClick={() => {
              stopSpeech();
              setSubView('table');
            }}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
              subView === 'table' ? pillActiveCls : pillIdleCls
            }`}
          >
            Tableau des 115 verbes
          </button>
        </div>
      </div>

      {subView === 'drill' ? (
        <div className="space-y-4 min-w-0">
          {/* Controls bar */}
          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] p-3">
            <label className="flex flex-col sm:flex-row sm:items-center gap-1 text-xs font-semibold text-[var(--muted)]">
              <span>Mode</span>
              <select
                aria-label="Mode d'entraînement des verbes irréguliers"
                value={mode}
                onChange={(e) => {
                  setMode(e.target.value as IrregularDrillMode);
                  resetDrillState();
                }}
                className={selectCls}
              >
                {IRR_MODES.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col sm:flex-row sm:items-center gap-1 text-xs font-semibold text-[var(--muted)]">
              <span>Famille</span>
              <select
                aria-label="Filtrer par famille sonore"
                value={family}
                onChange={(e) => {
                  setFamily(e.target.value);
                  resetDrillState();
                }}
                className={selectCls}
              >
                <option value="all">Toutes les familles (8)</option>
                {bank.enIrregularVerbs.families.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label} ({f.pattern})
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col sm:flex-row sm:items-center gap-1 text-xs font-semibold text-[var(--muted)]">
              <span>Niveau</span>
              <select
                aria-label="Filtrer par niveau"
                value={level}
                onChange={(e) => {
                  setLevel(e.target.value as LevelChoice);
                  resetDrillState();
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

            <button
              type="button"
              onClick={resetDrillState}
              className="cap-btn-soft px-3 py-1.5 text-xs font-bold sm:ml-auto shrink-0"
            >
              ↻ Nouvelle série
            </button>
          </div>

          {drill.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 text-sm space-y-2">
              <p className="m-0 text-[var(--ink-soft)]">
                Aucun verbe irrégulier ne correspond à la combinaison sélectionnée (famille + niveau).
              </p>
              <button
                type="button"
                onClick={() => {
                  setLevel('all');
                  setFamily('all');
                  resetDrillState();
                }}
                className="cap-btn-primary px-3.5 py-1.5 text-xs"
              >
                Voir tous les niveaux
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {drill.map((item, idx) => {
                const cardKey = `${seriesNonce}-${item.verbId}-${idx}`;
                const liveMastery = getVocabMasteryMeta(db.langSRS.enIrr[item.verbId]);
                const checked = checkedMap[cardKey];
                const notice = emptyNotice[cardKey];
                const picked = qcmChoices[cardKey];

                return (
                  <article
                    key={cardKey}
                    className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3 min-w-0"
                  >
                    <div className="flex items-start justify-between gap-2 flex-wrap">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-extrabold text-[var(--ink)]">{item.q}</span>
                          <span
                            className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${getMasteryBadgeClasses(
                              liveMastery.status,
                            )}`}
                          >
                            {liveMastery.label}
                          </span>
                        </div>
                        <div
                          data-testid="audio-ipa"
                          className="text-xs font-mono text-[var(--muted)] break-words"
                        >
                          {item.ipa.join(' · ')}
                        </div>
                      </div>

                      <button
                        type="button"
                        data-testid="audio-play-btn"
                        onClick={() =>
                          speakText(item.speakText, 'en-GB', { rate: db.settings.speechRate })
                        }
                        className="cap-btn-soft px-2.5 py-1 text-xs shrink-0"
                        aria-label={`Écouter ${item.base}`}
                      >
                        🔊 Écouter
                      </button>
                    </div>

                    {item.mode === 'inf_to_past' && (
                      <div className="space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <label className="space-y-1 min-w-0">
                            <span className="block text-xs font-bold text-[var(--muted)]">Prétérit</span>
                            <input
                              type="text"
                              value={pretInputs[cardKey] ?? ''}
                              onChange={(e) => {
                                setPretInputs((p) => ({ ...p, [cardKey]: e.target.value }));
                                setEmptyNotice((p) => (p[cardKey] ? { ...p, [cardKey]: '' } : p));
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleCheckTextItem(cardKey, item);
                              }}
                              placeholder="Prétérit (ex. went)..."
                              aria-label={`Prétérit de ${item.base}`}
                              className={inputCls}
                            />
                          </label>
                          <label className="space-y-1 min-w-0">
                            <span className="block text-xs font-bold text-[var(--muted)]">
                              Participe passé
                            </span>
                            <input
                              type="text"
                              value={ppInputs[cardKey] ?? ''}
                              onChange={(e) => {
                                setPpInputs((p) => ({ ...p, [cardKey]: e.target.value }));
                                setEmptyNotice((p) => (p[cardKey] ? { ...p, [cardKey]: '' } : p));
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleCheckTextItem(cardKey, item);
                              }}
                              placeholder="Participe passé (ex. gone)..."
                              aria-label={`Participe passé de ${item.base}`}
                              className={inputCls}
                            />
                          </label>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCheckTextItem(cardKey, item)}
                          className="cap-btn-primary px-4 py-1.5 text-xs"
                        >
                          Vérifier
                        </button>
                      </div>
                    )}

                    {item.mode === 'triplet' && (
                      <div className="space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <label className="space-y-1 min-w-0">
                            <span className="block text-xs font-bold text-[var(--muted)]">
                              Base verbale
                            </span>
                            <input
                              type="text"
                              value={baseInputs[cardKey] ?? ''}
                              onChange={(e) => {
                                setBaseInputs((p) => ({ ...p, [cardKey]: e.target.value }));
                                setEmptyNotice((p) => (p[cardKey] ? { ...p, [cardKey]: '' } : p));
                              }}
                              placeholder="Base verbale..."
                              aria-label={`Base verbale pour ${item.fr}`}
                              className={inputCls}
                            />
                          </label>
                          <label className="space-y-1 min-w-0">
                            <span className="block text-xs font-bold text-[var(--muted)]">Prétérit</span>
                            <input
                              type="text"
                              value={pretInputs[cardKey] ?? ''}
                              onChange={(e) => {
                                setPretInputs((p) => ({ ...p, [cardKey]: e.target.value }));
                                setEmptyNotice((p) => (p[cardKey] ? { ...p, [cardKey]: '' } : p));
                              }}
                              placeholder="Prétérit..."
                              aria-label={`Prétérit pour ${item.fr}`}
                              className={inputCls}
                            />
                          </label>
                          <label className="space-y-1 min-w-0">
                            <span className="block text-xs font-bold text-[var(--muted)]">
                              Participe passé
                            </span>
                            <input
                              type="text"
                              value={ppInputs[cardKey] ?? ''}
                              onChange={(e) => {
                                setPpInputs((p) => ({ ...p, [cardKey]: e.target.value }));
                                setEmptyNotice((p) => (p[cardKey] ? { ...p, [cardKey]: '' } : p));
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleCheckTextItem(cardKey, item);
                              }}
                              placeholder="Participe passé..."
                              aria-label={`Participe passé pour ${item.fr}`}
                              className={inputCls}
                            />
                          </label>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCheckTextItem(cardKey, item)}
                          className="cap-btn-primary px-4 py-1.5 text-xs"
                        >
                          Vérifier
                        </button>
                      </div>
                    )}

                    {item.mode === 'context' && (
                      <div className="space-y-2">
                        <p className="text-xs sm:text-sm italic text-[var(--ink-soft)] bg-[var(--surface-2)] rounded-xl px-3 py-2 m-0">
                          {item.sentence}
                        </p>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={singleInputs[cardKey] ?? ''}
                            onChange={(e) => {
                              setSingleInputs((p) => ({ ...p, [cardKey]: e.target.value }));
                              setEmptyNotice((p) => (p[cardKey] ? { ...p, [cardKey]: '' } : p));
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleCheckTextItem(cardKey, item);
                            }}
                            placeholder={
                              item.tenseForm === 'pret'
                                ? 'Forme au prétérit...'
                                : 'Forme au participe passé...'
                            }
                            aria-label={`Compléter la phrase pour ${item.base}`}
                            className={inputCls}
                          />
                          <button
                            type="button"
                            onClick={() => handleCheckTextItem(cardKey, item)}
                            className="cap-btn-primary px-4 py-2 text-xs shrink-0"
                          >
                            Vérifier
                          </button>
                        </div>
                      </div>
                    )}

                    {(item.mode === 'family' || item.mode === 'reverse') && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {item.o.map((opt, oi) => {
                          const isSelected = picked === oi;
                          const isCorrectOpt = checked && oi === item.a;
                          const isWrongSelected = checked && isSelected && oi !== item.a;
                          return (
                            <button
                              key={oi}
                              type="button"
                              onClick={() => handlePickQcm(cardKey, item, oi)}
                              className={`text-left px-3 py-2 rounded-xl border text-xs sm:text-sm cursor-pointer ${
                                isCorrectOpt
                                  ? 'bg-[var(--emerald-soft)] border-[var(--emerald)] font-bold'
                                  : isWrongSelected
                                    ? 'bg-[var(--rose-soft)] border-[var(--rose)] font-bold'
                                    : 'bg-[var(--surface)] border-[var(--border)] hover:border-[var(--accent)]'
                              }`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {notice && (
                      <p className="text-xs font-semibold text-[var(--amber)] m-0">{notice}</p>
                    )}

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
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3 min-w-0">
          {/* Reference table filters */}
          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] p-3">
            <input
              type="search"
              value={tableSearch}
              onChange={(e) => setTableSearch(e.target.value)}
              placeholder="Rechercher un verbe..."
              aria-label="Rechercher un verbe"
              className={inputCls}
            />

            <select
              aria-label="Famille sonore du tableau"
              value={tableFamily}
              onChange={(e) => setTableFamily(e.target.value)}
              className={selectCls}
            >
              <option value="all">Toutes les familles</option>
              {bank.enIrregularVerbs.families.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Niveau du tableau"
              value={tableLevel}
              onChange={(e) => setTableLevel(e.target.value as LevelChoice)}
              className={selectCls}
            >
              {ALL_LEVEL_OPTIONS.map((lv) => (
                <option key={lv.id} value={lv.id}>
                  {lv.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Boîte Leitner"
              value={tableBox}
              onChange={(e) => setTableBox(e.target.value)}
              className={selectCls}
            >
              <option value="all">Toutes les boîtes</option>
              {[1, 2, 3, 4, 5].map((b) => (
                <option key={b} value={String(b)}>
                  Boîte {b}
                </option>
              ))}
            </select>
          </div>

          <div className="text-xs text-[var(--muted)] font-semibold">
            {tableVerbs.length} verbe{tableVerbs.length > 1 ? 's' : ''} affiché
            {tableVerbs.length > 1 ? 's' : ''} sur 115
          </div>

          <div className="w-full max-w-full overflow-x-auto rounded-2xl border border-[var(--border)]">
            <table className="w-full border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-[var(--surface-2)] text-left border-b border-[var(--border)]">
                  <th className="p-2.5 font-bold">Base</th>
                  <th className="p-2.5 font-bold">Prétérit</th>
                  <th className="p-2.5 font-bold">Participe passé</th>
                  <th className="p-2.5 font-bold">Français</th>
                  <th className="p-2.5 font-bold">IPA</th>
                  <th className="p-2.5 font-bold">Famille</th>
                  <th className="p-2.5 font-bold">Maîtrise</th>
                  <th className="p-2.5 font-bold">Audio</th>
                </tr>
              </thead>
              <tbody>
                {tableVerbs.map((v) => {
                  const vMastery = getVocabMasteryMeta(db.langSRS.enIrr[v.id]);
                  return (
                    <tr
                      key={v.id}
                      className="border-b border-[var(--border)] last:border-b-0 hover:bg-[var(--surface-2)]/60"
                    >
                      <td className="p-2.5 font-bold text-[var(--ink)]">{v.base}</td>
                      <td className="p-2.5">{v.pret}</td>
                      <td className="p-2.5">{v.pp}</td>
                      <td className="p-2.5 text-[var(--ink-soft)]">{v.fr}</td>
                      <td className="p-2.5 font-mono text-xs text-[var(--muted)] whitespace-nowrap">
                        {v.ipa.join(' · ')}
                      </td>
                      <td className="p-2.5 text-xs text-[var(--ink-soft)]">{v.familyLabel}</td>
                      <td className="p-2.5 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold ${getMasteryBadgeClasses(
                            vMastery.status,
                          )}`}
                        >
                          {vMastery.label}
                        </span>
                      </td>
                      <td className="p-2.5">
                        <button
                          type="button"
                          data-testid="audio-play-btn"
                          onClick={() =>
                            speakText(`${v.base}, ${v.pret.split('/')[0]}, ${v.pp.split('/')[0]}`, 'en-GB', {
                              rate: db.settings.speechRate,
                            })
                          }
                          className="cap-btn-soft px-2 py-1 text-xs"
                          aria-label={`Écouter ${v.base}`}
                        >
                          🔊
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// TAB 2 — GRAMMAIRE ACTIVE (EN / ES / FR — F14)
// ============================================================================

const GrammarAtelierTab: React.FC<SharedTabProps> = ({ activeLang, db, mutateLangDb }) => {
  const [level, setLevel] = useState<LevelChoice>('up_to_4e');
  const [ruleId, setRuleId] = useState<string>('all');
  const [seriesNonce, setSeriesNonce] = useState(0);
  const [gramInputs, setGramInputs] = useState<Record<number, string>>({});
  const [gramChoices, setGramChoices] = useState<Record<number, number>>({});
  const [gramFeedback, setGramFeedback] = useState<Record<number, { ok: boolean; msg: string }>>({});
  const [emptyNotice, setEmptyNotice] = useState<Record<number, string>>({});

  // Reset cleanly on activeLang change
  useEffect(() => {
    setLevel('up_to_4e');
    setRuleId('all');
    setGramInputs({});
    setGramChoices({});
    setGramFeedback({});
    setEmptyNotice({});
    setSeriesNonce((n) => n + 1);
  }, [activeLang]);

  const clearAnswers = () => {
    setGramInputs({});
    setGramChoices({});
    setGramFeedback({});
    setEmptyNotice({});
    setSeriesNonce((n) => n + 1);
  };

  const filteredRules = useMemo(() => getGrammarRules(activeLang, level), [activeLang, level]);

  const effectiveRuleId = useMemo(() => {
    if (ruleId === 'all') return 'all';
    return filteredRules.some((r) => r.id === ruleId) ? ruleId : 'all';
  }, [ruleId, filteredRules]);

  const selectedRule = useMemo(
    () =>
      effectiveRuleId === 'all'
        ? null
        : filteredRules.find((r) => r.id === effectiveRuleId) ?? null,
    [effectiveRuleId, filteredRules],
  );

  const drill = useMemo<GrammarDrillItem[]>(() => {
    if (filteredRules.length === 0) return [];
    return buildGrammarDrill(
      activeLang,
      effectiveRuleId === 'all' ? null : effectiveRuleId,
      8,
      Math.random,
      { rules: filteredRules },
    );
  }, [activeLang, effectiveRuleId, filteredRules, seriesNonce]);

  const recordGrammarOnce = (idx: number, ex: GrammarDrillItem, ok: boolean, msg: string) => {
    const alreadyGraded = Boolean(gramFeedback[idx]);
    setGramFeedback((p) => ({ ...p, [idx]: { ok, msg } }));
    setEmptyNotice((p) => {
      if (!p[idx]) return p;
      const next = { ...p };
      delete next[idx];
      return next;
    });
    if (!alreadyGraded) {
      mutateLangDb((draft) => {
        recordGrammarResult(draft, ex.ruleId, ok);
      });
    }
  };

  const handleOptionPick = (idx: number, ex: GrammarDrillItem, oi: number) => {
    if (gramFeedback[idx]) return;
    setGramChoices((p) => ({ ...p, [idx]: oi }));
    if (ex.t === 'tf') {
      const ok = oi === (ex.a ? 0 : 1);
      const expectedLabel = ex.a ? 'Vrai' : 'Faux';
      const msg = ok
        ? `✓ Correct ! ${ex.x}`
        : `✗ ${explainGrammarError(ex, oi === 0)} — Attendu : ${expectedLabel}`;
      recordGrammarOnce(idx, ex, ok, msg);
      return;
    }
    if (ex.t === 'qcm') {
      const ok = oi === ex.a;
      const expectedLabel = ex.o[ex.a] ?? '';
      const msg = ok
        ? `✓ Correct ! ${ex.x}`
        : `✗ ${explainGrammarError(ex, oi)} — Attendu : ${expectedLabel}`;
      recordGrammarOnce(idx, ex, ok, msg);
    }
  };

  const handleTextCheck = (idx: number, ex: GrammarDrillItem) => {
    if (ex.t !== 'text') return;
    const raw = (gramInputs[idx] ?? '').trim();
    if (!raw) {
      setEmptyNotice((p) => ({ ...p, [idx]: EMPTY_INPUT_MSG }));
      return;
    }
    const accepted = Array.isArray(ex.a) ? ex.a : [ex.a];
    const ok = accepted.some((ans) => normalizeText(ans) === normalizeText(raw));
    const expectedLabel = accepted[0] ?? '';
    const msg = ok
      ? `✓ Correct ! ${ex.x}`
      : `✗ ${explainGrammarError(ex, raw)} — Attendu : ${expectedLabel}`;
    recordGrammarOnce(idx, ex, ok, msg);
  };

  const langLabel = activeLang === 'en' ? 'Anglais' : activeLang === 'es' ? 'Espagnol' : 'Français';

  return (
    <div className="space-y-4 min-w-0">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h2 className="text-lg font-extrabold m-0">Grammaire active ({langLabel})</h2>
          <p className="text-xs text-[var(--muted)] m-0">
            Règles illustrées (formule, exemples, piège) + exercices ciblés et suivi de maîtrise.
          </p>
        </div>

        <button
          type="button"
          onClick={clearAnswers}
          className="cap-btn-soft px-3 py-1.5 text-xs font-bold shrink-0"
        >
          ↻ Nouvelle série
        </button>
      </div>

      {/* Level pills (only level buttons use aria-pressed inside Grammar panel!) + Rule select */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] p-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrer par niveau">
          {GRAMMAR_LEVEL_OPTIONS.map((lv) => (
            <button
              key={lv.id}
              type="button"
              aria-pressed={level === lv.id}
              onClick={() => {
                setLevel(lv.id);
                setRuleId('all');
                clearAnswers();
              }}
              className={`px-3 py-1 rounded-full text-xs font-bold border cursor-pointer ${
                level === lv.id ? pillActiveCls : pillIdleCls
              }`}
            >
              {lv.label}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-1.5 text-xs font-semibold text-[var(--muted)] sm:ml-auto w-full sm:w-auto">
          <span className="shrink-0">Règle</span>
          <select
            aria-label="Choisir une règle de grammaire"
            value={effectiveRuleId}
            onChange={(e) => {
              setRuleId(e.target.value);
              clearAnswers();
            }}
            className={selectCls}
          >
            <option value="all">Toutes les règles ({filteredRules.length})</option>
            {filteredRules.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title} ({r.level})
              </option>
            ))}
          </select>
        </label>
      </div>

      {filteredRules.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 text-sm space-y-2">
          <p className="m-0 text-[var(--ink-soft)]">
            Aucune règle de grammaire disponible pour le niveau {level} en {langLabel}.
          </p>
          <button
            type="button"
            onClick={() => {
              setLevel('all');
              setRuleId('all');
              clearAnswers();
            }}
            className="cap-btn-primary px-3.5 py-1.5 text-xs"
          >
            Voir tous les niveaux
          </button>
        </div>
      ) : (
        <>
          {/* Rule Lesson Panel */}
          {selectedRule ? (
            <div className="rounded-2xl border border-[var(--accent)]/30 bg-[var(--accent-soft)]/40 p-4 space-y-2.5 min-w-0">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-sm sm:text-base font-extrabold m-0">
                  Fiche leçon — {selectedRule.title}
                </h3>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--surface)] border border-[var(--border)]">
                    {selectedRule.level}
                  </span>
                  {db.langSRS.grammar[selectedRule.id] && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--emerald-soft)] text-[var(--emerald)]">
                      Maîtrise : {db.langSRS.grammar[selectedRule.id]?.score ?? 0}% (
                      {db.langSRS.grammar[selectedRule.id]?.ok ?? 0}/
                      {(db.langSRS.grammar[selectedRule.id]?.ok ?? 0) +
                        (db.langSRS.grammar[selectedRule.id]?.ko ?? 0)}
                      )
                    </span>
                  )}
                </div>
              </div>
              <p className="text-xs sm:text-sm m-0">
                <strong>Formule :</strong> {selectedRule.formula}
              </p>
              <div className="text-xs sm:text-sm space-y-1">
                <strong>Exemples :</strong>
                <ul className="list-disc pl-5 m-0 space-y-0.5">
                  {selectedRule.examples.map((exStr, i) => (
                    <li key={i}>{exStr}</li>
                  ))}
                </ul>
              </div>
              <p className="text-xs sm:text-sm m-0 rounded-xl bg-[var(--amber-soft)] text-[var(--amber)] px-3 py-2">
                <strong>Piège à éviter :</strong> {selectedRule.trap}
              </p>
            </div>
          ) : (
            <details className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5">
              <summary className="cursor-pointer text-xs sm:text-sm font-bold text-[var(--ink)]">
                Voir la leçon et les formules ({filteredRules.length} règle
                {filteredRules.length > 1 ? 's' : ''})
              </summary>
              <div className="mt-3 space-y-3">
                {filteredRules.map((r) => {
                  const stat = db.langSRS.grammar[r.id];
                  const attempts = stat ? stat.ok + stat.ko : 0;
                  return (
                    <div
                      key={r.id}
                      className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <strong className="text-xs sm:text-sm">{r.title}</strong>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-[var(--muted)]">
                            {r.level}
                          </span>
                          {stat && attempts > 0 && (
                            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                              {stat.score}% ({stat.ok}/{attempts})
                            </span>
                          )}
                        </div>
                      </div>
                      <p className="text-xs m-0">
                        <strong>Formule :</strong> {r.formula}
                      </p>
                      <div className="text-xs">
                        <strong>Exemples :</strong> {r.examples.join(' · ')}
                      </div>
                      <p className="text-xs text-[var(--amber)] m-0">
                        <strong>Piège à éviter :</strong> {r.trap}
                      </p>
                    </div>
                  );
                })}
              </div>
            </details>
          )}

          {/* Exercises list — each in its own <article> */}
          <div className="space-y-3">
            {drill.map((ex, idx) => {
              const fb = gramFeedback[idx];
              const picked = gramChoices[idx];
              const notice = emptyNotice[idx];
              const cardKey = `${seriesNonce}-${ex.ruleId}-${idx}`;

              return (
                <article
                  key={cardKey}
                  className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2.5 min-w-0"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-[var(--muted)]">
                      {ex.ruleTitle}
                    </span>
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--surface-2)] text-[var(--muted)]">
                      {ex.t === 'tf' ? 'Vrai / Faux' : ex.t === 'qcm' ? 'QCM' : 'Réponse libre'}
                    </span>
                  </div>

                  <p className="text-sm font-bold text-[var(--ink)] m-0">{ex.q}</p>

                  {ex.t === 'tf' || ex.t === 'qcm' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {ex.o.map((opt, oi) => {
                        const isPicked = picked === oi;
                        const correctIdx = ex.t === 'tf' ? (ex.a ? 0 : 1) : ex.a;
                        const isCorrectOpt = Boolean(fb) && oi === correctIdx;
                        const isWrongPicked = Boolean(fb) && isPicked && oi !== correctIdx;
                        return (
                          <button
                            key={oi}
                            type="button"
                            aria-pressed={isPicked}
                            onClick={() => handleOptionPick(idx, ex, oi)}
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
                  ) : (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={gramInputs[idx] ?? ''}
                        onChange={(e) => {
                          setGramInputs((p) => ({ ...p, [idx]: e.target.value }));
                          setEmptyNotice((p) => (p[idx] ? { ...p, [idx]: '' } : p));
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleTextCheck(idx, ex);
                        }}
                        placeholder="Ta réponse..."
                        aria-label={`Réponse pour l'exercice ${idx + 1}`}
                        className={inputCls}
                      />
                      <button
                        type="button"
                        onClick={() => handleTextCheck(idx, ex)}
                        className="cap-btn-primary px-4 py-2 text-xs shrink-0"
                      >
                        Vérifier
                      </button>
                    </div>
                  )}

                  {notice && (
                    <p className="text-xs font-semibold text-[var(--amber)] m-0">{notice}</p>
                  )}

                  {fb && (
                    <div
                      className={`rounded-xl px-3 py-2 text-xs font-semibold border ${
                        fb.ok
                          ? 'bg-[var(--emerald-soft)] text-[var(--emerald)] border-[var(--emerald)]/35'
                          : 'bg-[var(--rose-soft)] text-[var(--rose)] border-[var(--rose)]/35'
                      }`}
                    >
                      {fb.msg}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};

// VocabAtelierTab is cleanly modularized in ./VocabAtelierTab.tsx

// ============================================================================
// TAB 4 — CONJUGAISON & VALEURS DES TEMPS (FR / ES — F16)
// ============================================================================

const ConjugationAtelierTab: React.FC<SharedTabProps> = ({
  activeLang,
  db,
  mutateLangDb,
  bank,
  onSelectLang,
  onSelectTab,
}) => {
  const dbRef = useRef(db);
  dbRef.current = db;

  const [subMode, setSubMode] = useState<'drill' | 'tables' | 'valeurs' | 'memos' | 'heatmap'>('drill');
  const [tenseFilter, setTenseFilter] = useState<string>('all');
  const [level, setLevel] = useState<LevelChoice>('up_to_4e');
  const [focusErrors, setFocusErrors] = useState<boolean>(false);
  const [verbFilter, setVerbFilter] = useState<string>('');
  const [seriesNonce, setSeriesNonce] = useState(0);

  // Conjugation tables reference state
  const [tableSearch, setTableSearch] = useState('');
  const [selectedVerbId, setSelectedVerbId] = useState<string>('');
  const [tableTenseFilter, setTableTenseFilter] = useState<string>('all');

  const [conjInputs, setConjInputs] = useState<Record<string, string>>({});
  const [conjChecked, setConjChecked] = useState<Record<string, { ok: boolean; msg: string }>>({});
  const [conjEmptyNotice, setConjEmptyNotice] = useState<Record<string, string>>({});

  // Valeurs des temps (FR only)
  const [valeursLevel, setValeursLevel] = useState<'up_to_4e' | '4e' | '5e' | '3e' | 'all'>('up_to_4e');
  const [valeursNonce, setValeursNonce] = useState(0);
  const [valeursChoices, setValeursChoices] = useState<Record<string, number>>({});

  // Reset cleanly on activeLang switch
  useEffect(() => {
    setSubMode('drill');
    setTenseFilter('all');
    setLevel('up_to_4e');
    setFocusErrors(false);
    setVerbFilter('');
    setTableSearch('');
    setSelectedVerbId('');
    setTableTenseFilter('all');
    setConjInputs({});
    setConjChecked({});
    setConjEmptyNotice({});
    setValeursChoices({});
    setSeriesNonce((n) => n + 1);
  }, [activeLang]);

  const resetConjSeries = () => {
    setConjInputs({});
    setConjChecked({});
    setConjEmptyNotice({});
    setSeriesNonce((n) => n + 1);
  };

  const conjLang: 'fr' | 'es' | null =
    activeLang === 'fr' ? 'fr' : activeLang === 'es' ? 'es' : null;

  const tenses = useMemo(() => {
    if (conjLang === 'fr') return bank.conjugationFr.tenses;
    if (conjLang === 'es') return bank.conjugationEs.tenses;
    return [];
  }, [conjLang, bank]);

  const memos = useMemo(() => {
    if (conjLang === 'fr') return bank.conjugationFr.memos;
    if (conjLang === 'es') return bank.conjugationEs.memos;
    return [];
  }, [conjLang, bank]);

  const allConjVerbs = useMemo(() => {
    if (conjLang === 'fr') {
      return bank.conjugationFr.verbs.map((v) => ({
        id: v.id,
        inf: v.inf,
        meta: `${v.group}e gr. · aux. ${v.aux}`,
        level: v.level,
      }));
    }
    if (conjLang === 'es') {
      return bank.conjugationEs.verbs.map((v) => ({
        id: v.id,
        inf: v.inf,
        meta: `${v.fr} (-${v.group})`,
        level: v.level,
      }));
    }
    return [];
  }, [conjLang, bank]);

  const filteredTableVerbs = useMemo(() => {
    const q = normalizeText(tableSearch);
    if (!q) return allConjVerbs;
    return allConjVerbs.filter((v) =>
      normalizeText(`${v.inf} ${v.id} ${v.meta}`).includes(q),
    );
  }, [allConjVerbs, tableSearch]);

  const effectiveVerbId = useMemo(() => {
    if (selectedVerbId && allConjVerbs.some((v) => v.id === selectedVerbId)) {
      return selectedVerbId;
    }
    return filteredTableVerbs[0]?.id ?? allConjVerbs[0]?.id ?? '';
  }, [selectedVerbId, filteredTableVerbs, allConjVerbs]);

  const activeVerbTable = useMemo(() => {
    if (!conjLang || !effectiveVerbId) return null;
    return getConjugationTable(conjLang, effectiveVerbId);
  }, [conjLang, effectiveVerbId]);

  const verbLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    const list = conjLang === 'es' ? bank.conjugationEs.verbs : bank.conjugationFr.verbs;
    for (const v of list) {
      map.set(v.id, v.inf);
    }
    return map;
  }, [conjLang, bank]);

  const tenseLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of tenses) {
      map.set(t.id, t.label);
    }
    return map;
  }, [tenses]);

  // Active conjugation drill reads dbRef.current to prevent mid-series reshuffle
  const conjDrill = useMemo(() => {
    if (!conjLang) return [];
    return buildConjugationDrill(
      conjLang,
      {
        count: 8,
        tenses: tenseFilter === 'all' ? undefined : [tenseFilter],
        verbs: verbFilter ? [verbFilter] : undefined,
        level: verbFilter ? 'all' : level,
        focusErrors,
      },
      dbRef.current,
    );
  }, [conjLang, tenseFilter, verbFilter, level, focusErrors, seriesNonce]);

  const valeursDrill = useMemo(() => {
    if (conjLang !== 'fr') return [];
    return buildValeursDesTempsDrill({ count: 8, level: valeursLevel });
  }, [conjLang, valeursLevel, valeursNonce]);

  // Live reactive mastery tracking
  const heatmap = useMemo(() => {
    if (!conjLang) return null;
    return getConjugationHeatmap(db, conjLang);
  }, [db, conjLang]);

  if (!conjLang) {
    return (
      <div className="space-y-4 min-w-0">
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 sm:p-5 space-y-3">
          <h2 className="text-lg font-extrabold m-0">
            Conjugaison — Choisis le français ou l&apos;espagnol
          </h2>
          <p className="text-sm text-[var(--ink-soft)] m-0">
            L&apos;atelier Conjugaison est disponible en français (80 verbes, 11 temps, tableaux, mémos,
            valeurs des temps et suivi) et en espagnol (85 verbes, 10 temps, tableaux, mémos et suivi).
            Pour l&apos;anglais, utilise l&apos;atelier dédié aux verbes irréguliers.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => onSelectLang('fr')}
              className="cap-btn-primary px-3.5 py-2 text-xs sm:text-sm"
            >
              Passer en 🇫🇷 Français
            </button>
            <button
              type="button"
              onClick={() => onSelectLang('es')}
              className="cap-btn-soft px-3.5 py-2 text-xs sm:text-sm"
            >
              Passer en 🇪🇸 Espagnol
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('verbs')}
              className="cap-btn-soft px-3.5 py-2 text-xs sm:text-sm"
            >
              Voir les Verbes irréguliers (EN)
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 min-w-0">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h2 className="text-lg font-extrabold m-0">
            {conjLang === 'fr'
              ? `Conjugaison française (${allConjVerbs.length} verbes)`
              : `Conjugaison espagnole (${allConjVerbs.length} verbes)`}
          </h2>
          <p className="text-xs text-[var(--muted)] m-0">
            {conjLang === 'fr'
              ? 'Consulte les tableaux de conjugaison et les mémos, puis entraîne-toi (forme nue ou avec pronom acceptée).'
              : 'Consulte les tableaux complets (réguliers, diphtongues, irréguliers) et les mémos, puis entraîne-toi.'}
          </p>
        </div>

        <div role="tablist" aria-label="Sous-modes conjugaison" className="flex flex-wrap gap-1.5">
          <button
            type="button"
            role="tab"
            aria-selected={subMode === 'drill'}
            onClick={() => setSubMode('drill')}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
              subMode === 'drill' ? pillActiveCls : pillIdleCls
            }`}
          >
            Entraînement
          </button>
          <button
            type="button"
            role="tab"
            data-testid="conj-tab-tables"
            aria-selected={subMode === 'tables'}
            onClick={() => setSubMode('tables')}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
              subMode === 'tables' ? pillActiveCls : pillIdleCls
            }`}
          >
            Tableaux ({allConjVerbs.length})
          </button>
          {conjLang === 'fr' && (
            <button
              type="button"
              role="tab"
              aria-selected={subMode === 'valeurs'}
              onClick={() => setSubMode('valeurs')}
              className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
                subMode === 'valeurs' ? pillActiveCls : pillIdleCls
              }`}
            >
              Valeurs des temps
            </button>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={subMode === 'memos'}
            onClick={() => setSubMode('memos')}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
              subMode === 'memos' ? pillActiveCls : pillIdleCls
            }`}
          >
            Mémos ({memos.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subMode === 'heatmap'}
            onClick={() => setSubMode('heatmap')}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
              subMode === 'heatmap' ? pillActiveCls : pillIdleCls
            }`}
          >
            Suivi de maîtrise
          </button>
        </div>
      </div>

      {/* SUB-MODE 1: ENTRAÎNEMENT */}
      {subMode === 'drill' && (
        <div className="space-y-4 min-w-0">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] p-3">
            <label className="flex flex-col sm:flex-row sm:items-center gap-1 text-xs font-semibold text-[var(--muted)]">
              <span>{conjLang === 'fr' ? 'Temps' : 'Tiempo'}</span>
              <select
                aria-label="Filtrer par temps"
                value={tenseFilter}
                onChange={(e) => {
                  setTenseFilter(e.target.value);
                  resetConjSeries();
                }}
                className={selectCls}
              >
                <option value="all">
                  {conjLang === 'fr' ? 'Tous les temps' : 'Todos los tiempos'}
                </option>
                {tenses.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col sm:flex-row sm:items-center gap-1 text-xs font-semibold text-[var(--muted)]">
              <span>Niveau</span>
              <select
                aria-label="Filtrer par niveau de conjugaison"
                value={level}
                onChange={(e) => {
                  setLevel(e.target.value as LevelChoice);
                  resetConjSeries();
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

            <label className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-soft)] cursor-pointer px-2 py-1">
              <input
                type="checkbox"
                checked={focusErrors}
                onChange={(e) => {
                  setFocusErrors(e.target.checked);
                  resetConjSeries();
                }}
              />
              <span>Cibler mes erreurs</span>
            </label>

            {verbFilter && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-[var(--accent-soft)] text-[var(--accent)]">
                Verbe : {verbLabelMap.get(verbFilter) ?? verbFilter}
                <button
                  type="button"
                  onClick={() => {
                    setVerbFilter('');
                    resetConjSeries();
                  }}
                  className="bg-transparent border-0 text-[var(--accent)] cursor-pointer font-extrabold p-0"
                  aria-label="Retirer le filtre de verbe"
                >
                  ✕
                </button>
              </span>
            )}

            <button
              type="button"
              onClick={resetConjSeries}
              className="cap-btn-soft px-3 py-1.5 text-xs font-bold sm:ml-auto shrink-0"
            >
              ↻ Nouvelle série
            </button>
          </div>

          {conjDrill.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 text-sm space-y-2">
              <p className="m-0 text-[var(--ink-soft)]">
                Aucun exercice pour cette combinaison de filtres.
              </p>
              <button
                type="button"
                onClick={() => {
                  setLevel('all');
                  setTenseFilter('all');
                  setVerbFilter('');
                  resetConjSeries();
                }}
                className="cap-btn-primary px-3.5 py-1.5 text-xs"
              >
                Voir tous les niveaux
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {conjDrill.map((item, idx) => {
                const key = `${seriesNonce}-${item.verbId}-${item.tense}-${item.personIdx}-${idx}`;
                const checked = conjChecked[key];
                const notice = conjEmptyNotice[key];

                const handleCheck = () => {
                  const raw = (conjInputs[key] ?? '').trim();
                  if (!raw) {
                    setConjEmptyNotice((p) => ({ ...p, [key]: EMPTY_INPUT_MSG }));
                    return;
                  }
                  const ok = item.a.some((ans) => normalizeText(ans) === normalizeText(raw));
                  const msg = ok
                    ? `✓ Correct ! ${item.x}`
                    : `✗ Attendu : ${item.expectedForm} — ${item.x}`;
                  const alreadyChecked = Boolean(conjChecked[key]);
                  setConjChecked((p) => ({ ...p, [key]: { ok, msg } }));
                  setConjEmptyNotice((p) => ({ ...p, [key]: '' }));
                  if (!alreadyChecked) {
                    mutateLangDb((draft) => {
                      recordConjugationResult(draft, conjLang, item.verbId, item.tense, ok);
                    });
                  }
                };

                return (
                  <article
                    key={key}
                    className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2.5 min-w-0"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-sm font-bold text-[var(--ink)]">{item.q}</span>
                      {item.fromErrorFocus && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--amber-soft)] text-[var(--amber)]">
                          Priorité erreur
                        </span>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={conjInputs[key] ?? ''}
                        onChange={(e) => {
                          setConjInputs((p) => ({ ...p, [key]: e.target.value }));
                          setConjEmptyNotice((p) => (p[key] ? { ...p, [key]: '' } : p));
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleCheck();
                        }}
                        placeholder={
                          conjLang === 'fr'
                            ? 'Ex. parle ou je parle...'
                            : 'Ej. hablo o yo hablo...'
                        }
                        aria-label={`Réponse pour ${item.verb} (${item.tenseLabel})`}
                        className={inputCls}
                      />
                      <button
                        type="button"
                        onClick={handleCheck}
                        className="cap-btn-primary px-4 py-2 text-xs shrink-0"
                      >
                        Vérifier
                      </button>
                    </div>

                    {notice && (
                      <p className="text-xs font-semibold text-[var(--amber)] m-0">{notice}</p>
                    )}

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
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUB-MODE 2: TABLEAUX DE CONJUGAISON (LEARN FIRST!) */}
      {subMode === 'tables' && (
        <div className="space-y-4 min-w-0" data-testid="conj-tables-view">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] p-3">
            <input
              type="search"
              value={tableSearch}
              onChange={(e) => setTableSearch(e.target.value)}
              placeholder="Rechercher un verbe..."
              aria-label="Rechercher un verbe à conjuguer"
              className={inputCls}
            />
            <select
              aria-label="Choisir un verbe"
              value={effectiveVerbId}
              onChange={(e) => setSelectedVerbId(e.target.value)}
              className={selectCls}
            >
              {filteredTableVerbs.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.inf} — {v.meta} ({v.level})
                </option>
              ))}
            </select>
            <select
              aria-label="Filtrer les temps du tableau"
              value={tableTenseFilter}
              onChange={(e) => setTableTenseFilter(e.target.value)}
              className={selectCls}
            >
              <option value="all">Tous les temps ({tenses.length})</option>
              {tenses.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          {activeVerbTable ? (
            <div className="space-y-3 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--accent)]/30 bg-[var(--accent-soft)]/30 p-3.5">
                <div>
                  <h3 className="text-base font-extrabold m-0 text-[var(--ink)]">
                    {activeVerbTable.verb.inf}
                    {'fr' in activeVerbTable.verb && activeVerbTable.verb.fr
                      ? ` — ${activeVerbTable.verb.fr}`
                      : ''}
                  </h3>
                  <div className="text-xs text-[var(--muted)]">
                    {'aux' in activeVerbTable.verb
                      ? `${activeVerbTable.verb.group}e groupe · auxiliaire ${activeVerbTable.verb.aux} · participe passé : ${activeVerbTable.verb.pp}`
                      : `Verbe en -${activeVerbTable.verb.group} · niveau ${activeVerbTable.verb.level}`}
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="conj-practice-verb-btn"
                  onClick={() => {
                    setVerbFilter(activeVerbTable.verb.id);
                    if (tableTenseFilter !== 'all') setTenseFilter(tableTenseFilter);
                    setSubMode('drill');
                    resetConjSeries();
                  }}
                  className="cap-btn-primary px-3.5 py-1.5 text-xs font-bold"
                >
                  🎯 M’entraîner sur « {activeVerbTable.verb.inf} » →
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {activeVerbTable.tables
                  .filter((tbl) => tableTenseFilter === 'all' || tbl.tenseId === tableTenseFilter)
                  .map((tbl) => (
                    <article
                      key={tbl.tenseId}
                      className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2 min-w-0"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-sm font-extrabold m-0 text-[var(--accent)]">
                          {tbl.tenseLabel}
                        </h4>
                        <span className="text-[11px] font-semibold text-[var(--muted)]">
                          {tbl.group}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--muted)] m-0">{tbl.description}</p>
                      <ul className="list-none p-0 m-0 divide-y divide-[var(--border)] text-xs sm:text-sm">
                        {tbl.rows.map((r, rIdx) => (
                          <li
                            key={rIdx}
                            className="py-1.5 flex items-center justify-between gap-2"
                          >
                            <span className="text-[var(--muted)] font-semibold">{r.pronoun}</span>
                            <span className="font-bold text-[var(--ink)]">{r.full}</span>
                          </li>
                        ))}
                      </ul>
                    </article>
                  ))}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 text-xs text-[var(--muted)]">
              Aucun verbe ne correspond à cette recherche.
            </div>
          )}
        </div>
      )}

      {/* SUB-MODE 3: VALEURS DES TEMPS (FR ONLY) */}
      {subMode === 'valeurs' && conjLang === 'fr' && (
        <div className="space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] p-3">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-[var(--muted)]">
              <span>Niveau</span>
              <select
                aria-label="Niveau des valeurs des temps"
                value={valeursLevel}
                onChange={(e) => {
                  setValeursLevel(e.target.value as 'up_to_4e' | '4e' | '5e' | '3e' | 'all');
                  setValeursChoices({});
                  setValeursNonce((n) => n + 1);
                }}
                className={selectCls}
              >
                {VALEURS_LEVEL_OPTIONS.map((lv) => (
                  <option key={lv.id} value={lv.id}>
                    {lv.label}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={() => {
                setValeursChoices({});
                setValeursNonce((n) => n + 1);
              }}
              className="cap-btn-soft px-3 py-1.5 text-xs font-bold shrink-0"
            >
              ↻ Nouvelle série
            </button>
          </div>

          <div className="space-y-3">
            {valeursDrill.map((item, idx) => {
              const key = `${valeursNonce}-${item.id}-${idx}`;
              const picked = valeursChoices[key];
              const isDone = picked !== undefined;
              return (
                <article
                  key={key}
                  className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2.5 min-w-0"
                >
                  <div className="text-sm font-bold text-[var(--ink)]">{item.q}</div>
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
                            setValeursChoices((p) => ({ ...p, [key]: oi }));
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
                      {picked === item.a ? '✓ Correct ! ' : `✗ Attendu : ${item.o[item.a] ?? ''} — `}
                      {item.x}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* SUB-MODE 4: MÉMOS (HTML via <RichText>) */}
      {subMode === 'memos' && (
        <div className="space-y-3 min-w-0">
          {memos.map((memo) => (
            <article
              key={memo.id}
              className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2 min-w-0"
            >
              <h3 className="text-sm sm:text-base font-extrabold m-0 text-[var(--ink)]">
                {memo.title}
              </h3>
              <div className="w-full max-w-full overflow-x-auto">
                <RichText html={memo.content} className="text-xs sm:text-sm" />
              </div>
            </article>
          ))}
        </div>
      )}

      {/* SUB-MODE 5: SUIVI DE MAÎTRISE PAR VERBE ET TEMPS */}
      {subMode === 'heatmap' && heatmap && (
        <div className="space-y-4 min-w-0">
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 space-y-2">
            <h3 className="text-sm sm:text-base font-extrabold m-0">
              Suivi de conjugaison — Maîtrise par verbe et par temps
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-2.5">
                <div className="text-[var(--muted)]">Cases travaillées</div>
                <div className="text-base font-extrabold text-[var(--ink)]">
                  {heatmap.summary.totalCells}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-2.5">
                <div className="text-[var(--muted)]">Réussites</div>
                <div className="text-base font-extrabold text-[var(--emerald)]">
                  {heatmap.summary.totalOk}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-2.5">
                <div className="text-[var(--muted)]">Erreurs</div>
                <div className="text-base font-extrabold text-[var(--rose)]">
                  {heatmap.summary.totalKo}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-2.5">
                <div className="text-[var(--muted)]">Précision globale</div>
                <div className="text-base font-extrabold text-[var(--accent)]">
                  {heatmap.summary.overallAccuracy !== null
                    ? `${heatmap.summary.overallAccuracy} %`
                    : '—'}
                </div>
              </div>
            </div>
          </div>

          {heatmap.hotspots.length > 0 && (
            <div className="rounded-2xl border border-[var(--amber)]/35 bg-[var(--amber-soft)]/50 p-3.5 space-y-1.5">
              <div className="text-xs font-extrabold text-[var(--amber)]">
                Points prioritaires à retravailler
              </div>
              <div className="flex flex-wrap gap-1.5">
                {heatmap.hotspots.slice(0, 6).map((h) => (
                  <button
                    key={h.key}
                    type="button"
                    onClick={() => {
                      setVerbFilter(h.verb);
                      setTenseFilter(h.tense);
                      setSubMode('drill');
                      resetConjSeries();
                    }}
                    className="px-2.5 py-1 rounded-full text-xs font-semibold bg-[var(--surface)] border border-[var(--border)] text-[var(--ink)] cursor-pointer hover:border-[var(--accent)]"
                  >
                    {verbLabelMap.get(h.verb) ?? h.verb} · {tenseLabelMap.get(h.tense) ?? h.tense} (
                    {h.ok} ✓ / {h.ko} ✗)
                  </button>
                ))}
              </div>
            </div>
          )}

          {heatmap.verbs.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-xs sm:text-sm text-[var(--muted)]">
              Réponds à quelques exercices dans l&apos;onglet Entraînement pour remplir ton tableau de
              maîtrise verbe × temps.
            </div>
          ) : (
            <div className="w-full max-w-full overflow-x-auto rounded-2xl border border-[var(--border)]">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-[var(--surface-2)] border-b border-[var(--border)] text-left">
                    <th className="p-2.5 font-bold">Verbe</th>
                    {heatmap.tenses.map((tid) => (
                      <th key={tid} className="p-2.5 font-bold whitespace-nowrap">
                        {tenseLabelMap.get(tid) ?? tid}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {heatmap.verbs.map((vid) => (
                    <tr key={vid} className="border-b border-[var(--border)] last:border-b-0">
                      <td className="p-2.5 font-bold text-[var(--ink)] whitespace-nowrap">
                        {verbLabelMap.get(vid) ?? vid}
                      </td>
                      {heatmap.tenses.map((tid) => {
                        const cell = heatmap.matrix[vid]?.[tid];
                        if (!cell || cell.attempts === 0) {
                          return (
                            <td key={tid} className="p-2.5 text-[var(--muted)]">
                              —
                            </td>
                          );
                        }
                        const badgeCls =
                          cell.status === 'mastered'
                            ? 'bg-[var(--emerald-soft)] text-[var(--emerald)]'
                            : cell.status === 'fragile'
                              ? 'bg-[var(--amber-soft)] text-[var(--amber)]'
                              : 'bg-[var(--rose-soft)] text-[var(--rose)]';
                        return (
                          <td key={tid} className="p-2.5 whitespace-nowrap">
                            <span className={`px-2 py-0.5 rounded-full font-bold ${badgeCls}`}>
                              {cell.accuracy ?? 0}% ({cell.ok}/{cell.attempts})
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// ============================================================================
// TAB 5 — ÉCOUTE & DICTÉE AUDIO (EN / ES — F17)
// ============================================================================

const AudioAtelierTab: React.FC<SharedTabProps> = ({
  activeLang,
  db,
  mutateLangDb,
  bank,
  voicesVersion,
  onSelectLang,
  onSelectTab,
  initialDictTheme,
  onConsumeDictTheme,
}) => {
  const { contentIndex, isOffline } = useApp();
  const dbRef = useRef(db);
  dbRef.current = db;
  const aiLangEnabled = isAiFeatureEnabled(db.settings.ai, 'languages');

  const [audioSubMode, setAudioSubMode] = useState<'comprehension' | 'dictation'>('comprehension');
  const [audioLevel, setAudioLevel] = useState<LevelChoice>('up_to_4e');
  const [audioIdx, setAudioIdx] = useState(0);
  const [audioChoices, setAudioChoices] = useState<Record<number, number>>({});
  const [transcriptRevealed, setTranscriptRevealed] = useState(false);
  const [audioRateOverride, setAudioRateOverride] = useState<number | null>(null);

  // On-demand AI audio comprehension generator
  const [aiAudioTopic, setAiAudioTopic] = useState('');
  const [aiAudioLoading, setAiAudioLoading] = useState(false);
  const [aiAudioError, setAiAudioError] = useState<string | null>(null);

  // Dictation state
  const [dictSource, setDictSource] = useState<AudioDictationSource>('vocab');
  const [dictLevel, setDictLevel] = useState<LevelChoice>('up_to_4e');
  const [dictTheme, setDictTheme] = useState<string>('all');
  const [dictNonce, setDictNonce] = useState(0);
  const [dictInputs, setDictInputs] = useState<Record<string, string>>({});
  const [dictChecked, setDictChecked] = useState<Record<string, { ok: boolean; msg: string }>>({});
  const [dictHintShown, setDictHintShown] = useState<Record<string, boolean>>({});
  const [dictEmptyNotice, setDictEmptyNotice] = useState<Record<string, string>>({});

  // Reset on activeLang change
  useEffect(() => {
    stopSpeech();
    setAudioSubMode('comprehension');
    setAudioLevel('up_to_4e');
    setAudioIdx(0);
    setAudioChoices({});
    setTranscriptRevealed(false);
    setAiAudioError(null);
    setDictSource('vocab');
    setDictLevel('up_to_4e');
    setDictTheme('all');
    setDictInputs({});
    setDictChecked({});
    setDictHintShown({});
    setDictEmptyNotice({});
    setDictNonce((n) => n + 1);
  }, [activeLang]);

  // Honor handoff from VocabAtelierTab ("🎧 Dictée audio")
  useEffect(() => {
    if (initialDictTheme) {
      stopSpeech();
      setAudioSubMode('dictation');
      setDictSource('vocab');
      setDictTheme(initialDictTheme);
      setDictInputs({});
      setDictChecked({});
      setDictHintShown({});
      setDictEmptyNotice({});
      setDictNonce((n) => n + 1);
      onConsumeDictTheme?.();
    }
  }, [initialDictTheme, onConsumeDictTheme]);

  const audioLang: 'en' | 'es' | null =
    activeLang === 'en' ? 'en' : activeLang === 'es' ? 'es' : null;

  const effectiveRate = audioRateOverride ?? db.settings.speechRate ?? 1.0;

  const speechStatus = useMemo(() => {
    if (!audioLang) return null;
    return getSpeechStatus(audioLang);
  }, [audioLang, voicesVersion]);

  const allAudioDrills = useMemo(() => {
    if (!audioLang) return [];
    const builtIn = getAudioComprehensionDrills(audioLang);
    const customRaw = (db.langStats.customAudioDrills ?? []).filter((d) => d.lang === audioLang);
    const customEnriched = customRaw.map((passage) => ({
      ...passage,
      speechLang: (audioLang === 'en' ? 'en-GB' : 'es-ES') as 'en-GB' | 'es-ES',
      speakText: passage.transcript,
      recommendedRates: [0.75, 1.0] as [0.75, 1.0],
      questions: passage.questions.map((q, idx) => ({
        id: `${passage.id}_q${idx + 1}`,
        t: 'qcm' as const,
        q: q.q,
        o: q.o,
        a: q.a,
        x: q.x,
        p: 1 as const,
      })),
    }));
    return [...customEnriched, ...builtIn];
  }, [audioLang, db.langStats.customAudioDrills]);

  const filteredAudioDrills = useMemo(() => {
    if (audioLevel === 'all') return allAudioDrills;
    if (audioLevel === 'up_to_4e') {
      const filtered = allAudioDrills.filter(
        (d) => d.level === '6e' || d.level === '5e' || d.level === '4e',
      );
      const customIds = new Set((db.langStats.customAudioDrills ?? []).map((d) => d.id));
      const rank = (d: { id: string; level: string }) => {
        if (customIds.has(d.id)) return 0;
        if (d.level === '4e') return 1;
        if (d.level === '5e') return 2;
        return 3;
      };
      return [...filtered].sort((a, b) => rank(a) - rank(b));
    }
    return allAudioDrills.filter((d) => d.level === audioLevel);
  }, [allAudioDrills, audioLevel, db.langStats.customAudioDrills]);

  const currentAudio =
    filteredAudioDrills.length > 0
      ? filteredAudioDrills[audioIdx % filteredAudioDrills.length]
      : undefined;

  const customListsForLang = useMemo(
    () => (db.langStats.customVocabLists ?? []).filter((l) => l.lang === audioLang),
    [db.langStats.customVocabLists, audioLang],
  );

  const builtInThemes = useMemo(() => {
    if (!audioLang) return [];
    return audioLang === 'es' ? bank.vocabSrs.themes.es : bank.vocabSrs.themes.en;
  }, [audioLang, bank]);

  const dictDrill = useMemo(() => {
    if (!audioLang) return [];
    const safeSource =
      audioLang === 'es' && dictSource === 'irregular' ? 'vocab' : dictSource;
    return buildAudioDictationDrill(
      audioLang,
      {
        count: 6,
        source: safeSource,
        level: dictLevel,
        theme: dictTheme === 'all' ? undefined : dictTheme,
      },
      dbRef.current,
    );
  }, [audioLang, dictSource, dictLevel, dictTheme, dictNonce]);

  const handleGenerateAiAudio = async () => {
    if (!audioLang || aiAudioLoading || !aiAudioTopic.trim()) return;
    if (isOffline) {
      setAiAudioError('Mode hors-ligne : reconnecte-toi pour générer une écoute IA.');
      return;
    }
    setAiAudioError(null);
    setAiAudioLoading(true);
    try {
      const targetLv: GradeLevel =
        audioLevel === '6e' || audioLevel === '5e' || audioLevel === '4e' || audioLevel === '3e'
          ? audioLevel
          : '4e';
      const res = await generateAudioComprehensionWithAi({
        db,
        contentIndex,
        lang: audioLang,
        topic: aiAudioTopic.trim(),
        level: targetLv,
        config: db.settings.ai,
      });
      if (!res.ok || !res.drill) {
        setAiAudioError(res.error || 'Génération audio IA indisponible.');
        return;
      }
      const created = res.drill;
      mutateLangDb(
        (draft) => {
          const prev = draft.langStats.customAudioDrills ?? [];
          draft.langStats.customAudioDrills = [created, ...prev.filter((d) => d.id !== created.id)];
        },
        { countActivity: true },
      );
      setAiAudioTopic('');
      setAudioIdx(0);
      setAudioChoices({});
      setTranscriptRevealed(false);
    } catch (err) {
      setAiAudioError(err instanceof Error ? err.message : 'Erreur audio IA.');
    } finally {
      setAiAudioLoading(false);
    }
  };

  if (!audioLang) {
    return (
      <div className="space-y-4 min-w-0">
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 sm:p-5 space-y-3">
          <h2 className="text-lg font-extrabold m-0">
            Écoute &amp; Dictée audio — Disponible en anglais et en espagnol
          </h2>
          <p className="text-sm text-[var(--ink-soft)] m-0">
            Les compréhensions orales et dictées audio sont conçues pour l&apos;anglais (en-GB) et
            l&apos;espagnol (es-ES). En français, entraîne-toi plutôt sur l&apos;Expression écrite ou la
            Conjugaison.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => onSelectLang('en')}
              className="cap-btn-primary px-3.5 py-2 text-xs sm:text-sm"
            >
              Passer en 🇬🇧 Anglais
            </button>
            <button
              type="button"
              onClick={() => onSelectLang('es')}
              className="cap-btn-soft px-3.5 py-2 text-xs sm:text-sm"
            >
              Passer en 🇪🇸 Espagnol
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('writing')}
              className="cap-btn-soft px-3.5 py-2 text-xs sm:text-sm"
            >
              Aller à l&apos;Expression écrite (FR)
            </button>
          </div>
        </div>
      </div>
    );
  }

  const hasVoice = Boolean(speechStatus?.hasVoice);
  const showTranscript = !hasVoice || transcriptRevealed;

  return (
    <div className="space-y-4 min-w-0">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h2 className="text-lg font-extrabold m-0">
            Écoute &amp; Dictée audio ({audioLang === 'en' ? 'Anglais' : 'Espagnol'})
          </h2>
          <p className="text-xs text-[var(--muted)] m-0">
            Exerce ton oreille avec {allAudioDrills.length} compréhensions orales (0,75× ou 1,0×) et
            des dictées ciblées par thème ou liste perso.
          </p>
        </div>

        <div role="tablist" aria-label="Sous-modes audio" className="flex flex-wrap gap-1.5">
          <button
            type="button"
            role="tab"
            aria-selected={audioSubMode === 'comprehension'}
            onClick={() => {
              stopSpeech();
              setAudioSubMode('comprehension');
            }}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
              audioSubMode === 'comprehension' ? pillActiveCls : pillIdleCls
            }`}
          >
            Compréhension orale ({filteredAudioDrills.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={audioSubMode === 'dictation'}
            onClick={() => {
              stopSpeech();
              setAudioSubMode('dictation');
            }}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
              audioSubMode === 'dictation' ? pillActiveCls : pillIdleCls
            }`}
          >
            Dictée audio
          </button>
        </div>
      </div>

      {/* Shared speed control toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] p-3">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Vitesse de lecture audio">
          <span className="text-xs font-semibold text-[var(--muted)] mr-1">Vitesse :</span>
          <button
            type="button"
            aria-pressed={Math.abs(effectiveRate - 0.75) < 0.02}
            onClick={() => {
              stopSpeech();
              setAudioRateOverride(0.75);
            }}
            className={`px-3 py-1 rounded-full text-xs font-bold border cursor-pointer ${
              Math.abs(effectiveRate - 0.75) < 0.02 ? pillActiveCls : pillIdleCls
            }`}
          >
            0,75× (Lent)
          </button>
          <button
            type="button"
            aria-pressed={Math.abs(effectiveRate - 1.0) < 0.02}
            onClick={() => {
              stopSpeech();
              setAudioRateOverride(1.0);
            }}
            className={`px-3 py-1 rounded-full text-xs font-bold border cursor-pointer ${
              Math.abs(effectiveRate - 1.0) < 0.02 ? pillActiveCls : pillIdleCls
            }`}
          >
            1,0× (Normal)
          </button>
        </div>

        <span
          className={`text-[11px] font-semibold px-2.5 py-1 rounded-full ${
            hasVoice
              ? 'bg-[var(--emerald-soft)] text-[var(--emerald)]'
              : 'bg-[var(--amber-soft)] text-[var(--amber)]'
          }`}
        >
          {hasVoice ? 'Voix locale prête' : 'Mode repli texte actif'}
        </span>
      </div>

      {audioSubMode === 'comprehension' ? (
        <div className="space-y-4 min-w-0">
          {/* Optional AI Audio Comprehension Generator */}
          {aiLangEnabled && (
            <details className="rounded-2xl border border-[var(--indigo)]/30 bg-[var(--indigo-soft)]/25 p-3">
              <summary className="cursor-pointer text-xs font-extrabold text-[var(--indigo)]">
                ✨ Générer une nouvelle compréhension orale sur mesure (IA)
              </summary>
              <div className="mt-2.5 flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={aiAudioTopic}
                  onChange={(e) => setAiAudioTopic(e.target.value)}
                  placeholder={
                    audioLang === 'en'
                      ? 'Ex. Un voyage en Irlande, un match de rugby...'
                      : 'Ex. Une visite à Barcelone, la cuisine mexicaine...'
                  }
                  className={inputCls}
                />
                <button
                  type="button"
                  disabled={aiAudioLoading || isOffline || !aiAudioTopic.trim()}
                  onClick={() => void handleGenerateAiAudio()}
                  className="cap-btn-primary px-4 py-2 text-xs font-bold shrink-0"
                >
                  {aiAudioLoading ? 'Création…' : '✨ Générer l’écoute'}
                </button>
              </div>
              {aiAudioError && (
                <p className="text-xs font-semibold text-[var(--rose)] m-0 mt-2">{aiAudioError}</p>
              )}
            </details>
          )}

          {/* Level filter + passage selector */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Niveau des écoutes">
              {ALL_LEVEL_OPTIONS.map((lv) => (
                <button
                  key={lv.id}
                  type="button"
                  aria-pressed={audioLevel === lv.id}
                  onClick={() => {
                    stopSpeech();
                    setAudioLevel(lv.id);
                    setAudioIdx(0);
                    setAudioChoices({});
                    setTranscriptRevealed(false);
                  }}
                  className={`px-2.5 py-1 rounded-full text-xs font-bold border cursor-pointer ${
                    audioLevel === lv.id ? pillActiveCls : pillIdleCls
                  }`}
                >
                  {lv.label}
                </button>
              ))}
            </div>

            {filteredAudioDrills.length > 1 && (
              <div className="w-full">
                <label className="flex flex-col sm:flex-row sm:items-center gap-2 text-xs font-bold text-[var(--muted)]">
                  <span className="shrink-0">Écoute ({filteredAudioDrills.length} disponibles)</span>
                  <select
                    aria-label="Choisir une compréhension orale"
                    value={audioIdx % filteredAudioDrills.length}
                    onChange={(e) => {
                      stopSpeech();
                      setAudioIdx(Number(e.target.value));
                      setAudioChoices({});
                      setTranscriptRevealed(false);
                    }}
                    className={`${selectCls} sm:flex-1`}
                  >
                    {filteredAudioDrills.map((d, idx) => (
                      <option key={d.id} value={idx}>
                        {idx + 1}. {d.title} ({d.level})
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </div>

          {currentAudio ? (
            <div className="space-y-4 min-w-0">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base sm:text-lg font-extrabold m-0">{currentAudio.title}</h3>
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                    {currentAudio.level}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="audio-play-btn"
                    onClick={() =>
                      speakText(currentAudio.speakText, currentAudio.speechLang, {
                        rate: effectiveRate,
                        transcript: currentAudio.transcript,
                        ipa: currentAudio.ipaHint,
                      })
                    }
                    className="cap-btn-primary px-4 py-2 text-xs sm:text-sm"
                  >
                    🔊 Écouter l&apos;audio
                  </button>

                  {filteredAudioDrills.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        stopSpeech();
                        setAudioIdx((i) => (i + 1) % filteredAudioDrills.length);
                        setAudioChoices({});
                        setTranscriptRevealed(false);
                      }}
                      className="cap-btn-soft px-3 py-2 text-xs"
                    >
                      Autre écoute →
                    </button>
                  )}
                </div>
              </div>

              {/* Dual-mode transcript contract */}
              {hasVoice && (
                <div>
                  <button
                    type="button"
                    data-testid="audio-transcript-toggle"
                    aria-expanded={transcriptRevealed}
                    onClick={() => setTranscriptRevealed((v) => !v)}
                    className="cap-btn-soft px-3.5 py-1.5 text-xs font-bold"
                  >
                    {transcriptRevealed
                      ? 'Masquer la transcription'
                      : 'Afficher la transcription (aide)'}
                  </button>
                </div>
              )}

              {showTranscript && (
                <div
                  data-testid="audio-transcript"
                  className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] p-4 text-sm leading-relaxed space-y-2"
                >
                  <div className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
                    {hasVoice ? 'Transcription (aide)' : 'Transcription (repli texte local)'}
                  </div>
                  {!hasVoice && speechStatus?.fallbackMessage && (
                    <p className="text-xs rounded-xl bg-[var(--amber-soft)] text-[var(--amber)] px-3 py-1.5 m-0">
                      {speechStatus.fallbackMessage}
                    </p>
                  )}
                  <p className="m-0">{currentAudio.transcript}</p>
                </div>
              )}

              <div
                data-testid="audio-ipa"
                className="rounded-xl bg-[var(--accent-soft)]/60 border border-[var(--accent)]/20 px-4 py-2.5 text-xs font-mono text-[var(--ink-soft)] break-words"
              >
                <strong>Repère prononciation (IPA) :</strong>{' '}
                {currentAudio.ipaHint || '/ˈlɪs.ən/ — écoute attentive des syllabes accentuées'}
              </div>

              <div className="space-y-3 pt-1">
                {currentAudio.questions.map((q, qIdx) => {
                  const picked = audioChoices[qIdx];
                  const isDone = picked !== undefined;
                  return (
                    <article
                      key={q.id || qIdx}
                      className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 space-y-2"
                    >
                      <div className="text-sm font-bold">{q.q}</div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {q.o.map((opt, oIdx) => {
                          const isCorrectOpt = isDone && oIdx === q.a;
                          const isWrongPicked = isDone && picked === oIdx && oIdx !== q.a;
                          return (
                            <button
                              key={oIdx}
                              type="button"
                              onClick={() => {
                                if (isDone) return;
                                setAudioChoices((p) => ({ ...p, [qIdx]: oIdx }));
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
                            picked === q.a
                              ? 'bg-[var(--emerald-soft)] text-[var(--emerald)] border-[var(--emerald)]/35'
                              : 'bg-[var(--rose-soft)] text-[var(--rose)] border-[var(--rose)]/35'
                          }`}
                        >
                          {picked === q.a ? '✓ Correct ! ' : `✗ Attendu : ${q.o[q.a] ?? ''} — `}
                          {q.x}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 text-sm space-y-2">
              <p className="m-0 text-[var(--ink-soft)]">Aucun audio pour ce niveau.</p>
              <button
                type="button"
                onClick={() => setAudioLevel('all')}
                className="cap-btn-primary px-3.5 py-1.5 text-xs"
              >
                Voir tous les niveaux
              </button>
            </div>
          )}
        </div>
      ) : (
        /* SUB-MODE 2: DICTÉE AUDIO */
        <div className="space-y-4 min-w-0">
          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] p-3">
            <label className="flex flex-col sm:flex-row sm:items-center gap-1 text-xs font-semibold text-[var(--muted)]">
              <span>Source</span>
              <select
                aria-label="Source de la dictée audio"
                value={dictSource}
                onChange={(e) => {
                  stopSpeech();
                  setDictSource(e.target.value as AudioDictationSource);
                  setDictInputs({});
                  setDictChecked({});
                  setDictHintShown({});
                  setDictEmptyNotice({});
                  setDictNonce((n) => n + 1);
                }}
                className={selectCls}
              >
                <option value="vocab">Vocabulaire</option>
                <option value="sentences">Phrases complètes</option>
                {audioLang === 'en' && <option value="irregular">Verbes irréguliers</option>}
                <option value="mixed">Mélange</option>
              </select>
            </label>

            {dictSource !== 'irregular' && (
              <label className="flex flex-col sm:flex-row sm:items-center gap-1 text-xs font-semibold text-[var(--muted)]">
                <span>Thème</span>
                <select
                  aria-label="Thème ou liste de la dictée audio"
                  value={dictTheme}
                  onChange={(e) => {
                    stopSpeech();
                    setDictTheme(e.target.value);
                    setDictInputs({});
                    setDictChecked({});
                    setDictHintShown({});
                    setDictEmptyNotice({});
                    setDictNonce((n) => n + 1);
                  }}
                  className={selectCls}
                >
                  <option value="all">Tous les thèmes</option>
                  {customListsForLang.length > 0 && (
                    <optgroup label="Mes listes perso">
                      {customListsForLang.map((cl) => (
                        <option key={cl.id} value={`custom:${cl.id}`}>
                          📝 {cl.title}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  <optgroup label="Thèmes du programme">
                    {builtInThemes.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.fr}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </label>
            )}

            <label className="flex flex-col sm:flex-row sm:items-center gap-1 text-xs font-semibold text-[var(--muted)]">
              <span>Niveau</span>
              <select
                aria-label="Niveau de la dictée audio"
                value={dictLevel}
                onChange={(e) => {
                  stopSpeech();
                  setDictLevel(e.target.value as LevelChoice);
                  setDictInputs({});
                  setDictChecked({});
                  setDictHintShown({});
                  setDictEmptyNotice({});
                  setDictNonce((n) => n + 1);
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

            <button
              type="button"
              onClick={() => {
                stopSpeech();
                setDictInputs({});
                setDictChecked({});
                setDictHintShown({});
                setDictEmptyNotice({});
                setDictNonce((n) => n + 1);
              }}
              className="cap-btn-soft px-3 py-1.5 text-xs font-bold sm:ml-auto shrink-0"
            >
              ↻ Nouvelle série
            </button>
          </div>

          {dictDrill.length === 0 ? (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 text-sm space-y-2">
              <p className="m-0 text-[var(--ink-soft)]">
                Aucun item de dictée pour ce filtre.
              </p>
              <button
                type="button"
                onClick={() => {
                  setDictLevel('all');
                  setDictTheme('all');
                  setDictNonce((n) => n + 1);
                }}
                className="cap-btn-primary px-3.5 py-1.5 text-xs"
              >
                Voir tous les niveaux
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {dictDrill.map((item, idx) => {
                const key = `${dictNonce}-${item.id}-${idx}`;
                const checked = dictChecked[key];
                const notice = dictEmptyNotice[key];
                const showHint = !hasVoice || Boolean(dictHintShown[key]);

                const handleCheckDict = () => {
                  const raw = (dictInputs[key] ?? '').trim();
                  if (!raw) {
                    setDictEmptyNotice((p) => ({ ...p, [key]: EMPTY_INPUT_MSG }));
                    return;
                  }
                  const ok = item.a.some((ans) => normalizeText(ans) === normalizeText(raw));
                  setDictChecked((p) => ({
                    ...p,
                    [key]: {
                      ok,
                      msg: ok
                        ? `✓ Correct ! ${item.x}`
                        : `✗ Attendu : ${item.expected} — ${item.x}`,
                    },
                  }));
                  setDictEmptyNotice((p) => ({ ...p, [key]: '' }));
                  if (!checked) {
                    mutateLangDb(() => {}, { countActivity: true });
                  }
                };

                return (
                  <article
                    key={key}
                    className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2.5 min-w-0"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs sm:text-sm font-bold text-[var(--ink)]">
                        {idx + 1}. {item.q}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          data-testid="audio-play-btn"
                          onClick={() =>
                            speakText(item.speakText, item.speechLang, {
                              rate: effectiveRate,
                              transcript: item.expected,
                              ipa: item.ipaHint,
                            })
                          }
                          className="cap-btn-primary px-3 py-1.5 text-xs"
                        >
                          🔊 Écouter
                        </button>
                        {hasVoice && (
                          <button
                            type="button"
                            onClick={() =>
                              setDictHintShown((p) => ({ ...p, [key]: !p[key] }))
                            }
                            className="cap-btn-soft px-2.5 py-1.5 text-xs"
                          >
                            {showHint ? 'Masquer indice' : 'Indice (FR / IPA)'}
                          </button>
                        )}
                      </div>
                    </div>

                    {showHint && (item.hintFr || item.ipaHint) && (
                      <div className="rounded-xl bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--ink-soft)]">
                        {item.hintFr && (
                          <span>
                            <strong>Indice FR :</strong> {item.hintFr}
                          </span>
                        )}
                        {item.ipaHint && (
                          <span className="ml-2 font-mono text-[var(--muted)]">{item.ipaHint}</span>
                        )}
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={dictInputs[key] ?? ''}
                        onChange={(e) => {
                          setDictInputs((p) => ({ ...p, [key]: e.target.value }));
                          setDictEmptyNotice((p) => (p[key] ? { ...p, [key]: '' } : p));
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleCheckDict();
                        }}
                        placeholder="Écris ce que tu entends..."
                        aria-label={`Dictée ${idx + 1}`}
                        className={inputCls}
                      />
                      <button
                        type="button"
                        onClick={handleCheckDict}
                        className="cap-btn-primary px-4 py-2 text-xs shrink-0"
                      >
                        Vérifier
                      </button>
                    </div>

                    {notice && (
                      <p className="text-xs font-semibold text-[var(--amber)] m-0">{notice}</p>
                    )}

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

// ============================================================================
// TAB 6 — EXPRESSION ÉCRITE (FR / EN / ES — F18)
// ============================================================================

const WritingAtelierTab: React.FC<SharedTabProps> = ({ activeLang, bank, db, mutateLangDb }) => {
  const { contentIndex, isOffline } = useApp();
  const [writingLevel, setWritingLevel] = useState<'up_to_4e' | '4e' | '3e' | 'all'>('up_to_4e');
  const [selectedPromptId, setSelectedPromptId] = useState<string>('');
  const [writingText, setWritingText] = useState('');
  const [compChoices, setCompChoices] = useState<Record<number, number>>({});
  const [rubricScores, setRubricScores] = useState<Record<number, number>>({});
  const [showModel, setShowModel] = useState(false);
  const [aiGrading, setAiGrading] = useState(false);
  const [aiGradeResult, setAiGradeResult] = useState<AiEssayGradeResult | null>(null);
  const [aiGradeError, setAiGradeError] = useState<string | null>(null);
  const [aiPromptTopic, setAiPromptTopic] = useState('');
  const [aiPromptLoading, setAiPromptLoading] = useState(false);
  const [aiPromptError, setAiPromptError] = useState<string | null>(null);
  const aiLangEnabled = isAiFeatureEnabled(db.settings.ai, 'languages');

  // Reset everything cleanly on activeLang change
  useEffect(() => {
    setWritingLevel('up_to_4e');
    setSelectedPromptId('');
    setWritingText('');
    setCompChoices({});
    setRubricScores({});
    setShowModel(false);
    setAiGradeResult(null);
    setAiGradeError(null);
    setAiPromptError(null);
  }, [activeLang]);

  const prompts = useMemo(() => {
    const builtIn = getWritingPrompts(activeLang, writingLevel);
    const customRaw = (db.langStats.customWritingPrompts ?? []).filter((p) => {
      if (p.lang !== activeLang) return false;
      if (writingLevel === 'all') return true;
      if (writingLevel === 'up_to_4e') return p.level !== '3e';
      return p.level === writingLevel;
    });
    const customEnriched = customRaw.map((p) => ({
      ...p,
      rubricMax: p.rubric.reduce((s, r) => s + r.max, 0),
      modelWordCount: countWords(p.model),
    }));
    return [...customEnriched, ...builtIn];
  }, [activeLang, writingLevel, db.langStats.customWritingPrompts]);

  const currentWriting = useMemo(() => {
    if (prompts.length === 0) return undefined;
    return prompts.find((p) => p.id === selectedPromptId) ?? prompts[0];
  }, [prompts, selectedPromptId]);

  const resetPromptWork = () => {
    setWritingText('');
    setCompChoices({});
    setRubricScores({});
    setShowModel(false);
    setAiGradeResult(null);
    setAiGradeError(null);
  };

  const handleGenerateAiPrompt = async () => {
    if (aiPromptLoading || !aiPromptTopic.trim()) return;
    if (isOffline) {
      setAiPromptError('Mode hors-ligne : reconnecte-toi pour générer un sujet IA.');
      return;
    }
    setAiPromptError(null);
    setAiPromptLoading(true);
    try {
      const targetLv: GradeLevel = writingLevel === '3e' ? '3e' : '4e';
      const res = await generateWritingPromptWithAi({
        db,
        contentIndex,
        lang: activeLang,
        topic: aiPromptTopic.trim(),
        level: targetLv,
        config: db.settings.ai,
      });
      if (!res.ok || !res.promptItem) {
        setAiPromptError(res.error || 'Impossible de générer ce sujet.');
        return;
      }
      const created = res.promptItem;
      mutateLangDb(
        (draft) => {
          const prev = draft.langStats.customWritingPrompts ?? [];
          draft.langStats.customWritingPrompts = [
            created,
            ...prev.filter((p) => p.id !== created.id),
          ];
        },
        { countActivity: true },
      );
      setAiPromptTopic('');
      setSelectedPromptId(created.id);
      resetPromptWork();
    } catch (err) {
      setAiPromptError(err instanceof Error ? err.message : 'Erreur sujet IA.');
    } finally {
      setAiPromptLoading(false);
    }
  };

  const fnLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of bank.vocabSrs.connectors.functions) {
      map.set(f.id, f.label);
    }
    return map;
  }, [bank]);

  const suggestedGroups = useMemo(() => {
    if (!currentWriting) return [];
    return currentWriting.suggestedConnectorFns.map((fnId) => ({
      fnId,
      label: fnLabelMap.get(fnId) ?? fnId,
      items: getConnectors(activeLang, fnId).slice(0, 4),
    }));
  }, [currentWriting, activeLang, fnLabelMap]);

  if (!currentWriting) {
    return (
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 text-sm space-y-2">
        <p className="m-0 text-[var(--ink-soft)]">Aucun sujet disponible pour ce niveau.</p>
        <button
          type="button"
          onClick={() => {
            setWritingLevel('all');
            setSelectedPromptId('');
            resetPromptWork();
          }}
          className="cap-btn-primary px-3.5 py-1.5 text-xs"
        >
          Voir tous les sujets
        </button>
      </div>
    );
  }

  const wordCount = countWords(writingText);
  const wc = evaluateWordCountStatus(wordCount, currentWriting.minWords, currentWriting.maxWords);

  const wcToneCls =
    wc.tone === 'good'
      ? 'bg-[var(--emerald-soft)] text-[var(--emerald)] border-[var(--emerald)]/35'
      : wc.tone === 'warn'
        ? 'bg-[var(--amber-soft)] text-[var(--amber)] border-[var(--amber)]/35'
        : 'bg-[var(--surface-2)] text-[var(--muted)] border-[var(--border)]';

  const earnedPoints = currentWriting.rubric.reduce(
    (sum, _, idx) => sum + (rubricScores[idx] ?? 0),
    0,
  );

  const handleInsertConnector = (connectorText: string) => {
    setWritingText((prev) => {
      if (!prev.trim()) return `${connectorText} `;
      const sep = prev.endsWith(' ') || prev.endsWith('\n') ? '' : ' ';
      return `${prev}${sep}${connectorText} `;
    });
  };

  return (
    <div className="space-y-5 min-w-0">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h2 className="text-lg font-extrabold m-0">Expression écrite</h2>
          <p className="text-xs text-[var(--muted)] m-0">
            Lis le texte support, réutilise les connecteurs en un clic, surveille ton nombre de mots
            et compare avec le corrigé modèle ou l&apos;IA.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Niveau des sujets">
          {WRITING_LEVEL_OPTIONS.map((lv) => (
            <button
              key={lv.id}
              type="button"
              aria-pressed={writingLevel === lv.id}
              onClick={() => {
                setWritingLevel(lv.id);
                setSelectedPromptId('');
                resetPromptWork();
              }}
              className={`px-3 py-1 rounded-full text-xs font-bold border cursor-pointer ${
                writingLevel === lv.id ? pillActiveCls : pillIdleCls
              }`}
            >
              {lv.label}
            </button>
          ))}
        </div>
      </div>

      {/* Optional AI Writing Prompt Generator */}
      {aiLangEnabled && (
        <details className="rounded-2xl border border-[var(--indigo)]/30 bg-[var(--indigo-soft)]/25 p-3">
          <summary className="cursor-pointer text-xs font-extrabold text-[var(--indigo)]">
            ✨ Créer un nouveau sujet de rédaction sur mesure (IA)
          </summary>
          <div className="mt-2.5 flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={aiPromptTopic}
              onChange={(e) => setAiPromptTopic(e.target.value)}
              placeholder={
                activeLang === 'fr'
                  ? 'Ex. Un débat sur les réseaux sociaux, une lettre du XIXe...'
                  : activeLang === 'en'
                    ? 'Ex. A school trip to Scotland, my dream job...'
                    : 'Ex. Un fin de semana en Sevilla, mi deporte favorito...'
              }
              className={inputCls}
            />
            <button
              type="button"
              disabled={aiPromptLoading || isOffline || !aiPromptTopic.trim()}
              onClick={() => void handleGenerateAiPrompt()}
              className="cap-btn-primary px-4 py-2 text-xs font-bold shrink-0"
            >
              {aiPromptLoading ? 'Création…' : '✨ Générer le sujet'}
            </button>
          </div>
          {aiPromptError && (
            <p className="text-xs font-semibold text-[var(--rose)] m-0 mt-2">{aiPromptError}</p>
          )}
        </details>
      )}

      {/* Multi-prompt selector */}
      <div className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] p-3">
        <label className="flex flex-col sm:flex-row sm:items-center gap-2 text-xs font-bold text-[var(--muted)]">
          <span className="shrink-0">Sujet ({prompts.length} disponibles)</span>
          <select
            aria-label="Choisir un sujet d'expression écrite"
            value={currentWriting.id}
            onChange={(e) => {
              setSelectedPromptId(e.target.value);
              resetPromptWork();
            }}
            className={`${selectCls} sm:flex-1`}
          >
            {prompts.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title} ({p.level} · {p.minWords}–{p.maxWords} mots)
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* 1. Source Text */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 space-y-2 min-w-0">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="text-sm sm:text-base font-extrabold m-0">{currentWriting.source.title}</h3>
          <span className="text-xs font-semibold text-[var(--muted)]">
            {currentWriting.source.author} — {currentWriting.source.reference}
          </span>
        </div>
        <blockquote className="m-0 pl-3 border-l-2 border-[var(--accent)] space-y-1 text-xs sm:text-sm leading-relaxed text-[var(--ink-soft)]">
          {currentWriting.source.lines.map((line, i) =>
            line.trim() ? (
              <p key={i} className="m-0">
                {line}
              </p>
            ) : (
              <div key={i} className="h-2" />
            ),
          )}
        </blockquote>
      </div>

      {/* 2. Comprehension Questions */}
      {currentWriting.comprehensionQs.length > 0 && (
        <div className="space-y-2.5 min-w-0">
          <h3 className="text-sm font-extrabold m-0">Compréhension du texte</h3>
          {currentWriting.comprehensionQs.map((q, qIdx) => {
            const picked = compChoices[qIdx];
            const isDone = picked !== undefined;
            return (
              <article
                key={qIdx}
                className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 space-y-2"
              >
                <div className="text-xs sm:text-sm font-bold">{q.q}</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {q.o.map((opt, oIdx) => {
                    const isCorrectOpt = isDone && oIdx === q.a;
                    const isWrongPicked = isDone && picked === oIdx && oIdx !== q.a;
                    return (
                      <button
                        key={oIdx}
                        type="button"
                        onClick={() => {
                          if (isDone) return;
                          setCompChoices((p) => ({ ...p, [qIdx]: oIdx }));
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
                      picked === q.a
                        ? 'bg-[var(--emerald-soft)] text-[var(--emerald)] border-[var(--emerald)]/35'
                        : 'bg-[var(--rose-soft)] text-[var(--rose)] border-[var(--rose)]/35'
                    }`}
                  >
                    {picked === q.a ? '✓ Correct ! ' : `✗ Attendu : ${q.o[q.a] ?? ''} — `}
                    {q.x}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* 3. Prompt + Connectors + Textarea + Live Word Counter */}
      <div className="space-y-3 min-w-0">
        <div className="rounded-2xl border border-[var(--accent)]/30 bg-[var(--accent-soft)]/40 p-4 space-y-1">
          <div className="text-xs font-bold uppercase tracking-wide text-[var(--accent)]">
            Consigne de rédaction ({currentWriting.minWords}–{currentWriting.maxWords} mots)
          </div>
          <p className="text-sm font-semibold text-[var(--ink)] m-0">{currentWriting.prompt}</p>
        </div>

        {suggestedGroups.length > 0 && (
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 space-y-2">
            <div className="text-xs font-bold text-[var(--ink)]">
              Connecteurs conseillés (clique pour insérer dans ton texte)
            </div>
            <div className="space-y-2">
              {suggestedGroups.map((grp) => (
                <div key={grp.fnId} className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-bold text-[var(--muted)]">{grp.label} :</span>
                  {grp.items.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleInsertConnector(c.text)}
                      className="px-2.5 py-1 rounded-full text-xs font-semibold border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-soft)] hover:border-[var(--accent)] cursor-pointer"
                    >
                      + {c.text}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}

        <textarea
          value={writingText}
          onChange={(e) => setWritingText(e.target.value)}
          rows={7}
          placeholder="Rédige ton texte ici..."
          aria-label="Zone de rédaction"
          className="w-full rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] p-3.5 text-sm leading-relaxed"
        />

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div
            data-testid="writing-word-count"
            className={`px-3 py-1.5 rounded-full text-xs font-bold border ${wcToneCls}`}
          >
            {wc.label}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {aiLangEnabled && (
              <button
                type="button"
                data-testid="writing-ai-grade-btn"
                disabled={aiGrading || isOffline || wordCount < 5}
                onClick={async () => {
                  setAiGradeError(null);
                  setAiGrading(true);
                  try {
                    const subj: SubjectId =
                      activeLang === 'en' ? 'en' : activeLang === 'es' ? 'es' : 'fr';
                    const res = await gradeEssayWithAi({
                      db,
                      contentIndex,
                      subjectId: subj,
                      prompt: currentWriting.prompt,
                      studentText: writingText,
                      rubric: currentWriting.rubric,
                      modelAnswer: currentWriting.model,
                      minWords: currentWriting.minWords,
                      maxWords: currentWriting.maxWords,
                      config: db.settings.ai,
                    });
                    if (!res.ok || !res.data) {
                      setAiGradeError(res.error || 'Correction IA indisponible.');
                      return;
                    }
                    setAiGradeResult(res.data);
                    const nextScores: Record<number, number> = {};
                    for (const c of res.data.criteria) {
                      nextScores[c.index] = Math.round(c.earned);
                    }
                    setRubricScores(nextScores);
                    mutateLangDb(() => {}, { countActivity: true });
                  } catch (err) {
                    setAiGradeError(
                      err instanceof Error ? err.message : 'Erreur de correction IA.',
                    );
                  } finally {
                    setAiGrading(false);
                  }
                }}
                className="cap-btn-primary px-3.5 py-1.5 text-xs font-bold"
              >
                {aiGrading ? 'Correction IA…' : '✨ Corriger mon texte avec l’IA'}
              </button>
            )}

            <button
              type="button"
              aria-expanded={showModel}
              onClick={() => setShowModel((v) => !v)}
              className="cap-btn-soft px-3.5 py-1.5 text-xs font-bold"
            >
              {showModel ? 'Masquer le corrigé modèle' : 'Voir le corrigé modèle'}
            </button>
          </div>
        </div>

        {aiGradeError && (
          <div
            role="alert"
            className="rounded-xl bg-[var(--rose-soft)] text-[var(--rose)] border border-[var(--rose)]/30 px-3 py-2 text-xs font-semibold"
          >
            {aiGradeError}
          </div>
        )}

        {aiGradeResult && (
          <div
            data-testid="writing-ai-grade-result"
            className="rounded-2xl border border-[var(--indigo)]/35 bg-[var(--indigo-soft)]/35 p-4 space-y-3 text-xs sm:text-sm"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <strong className="text-[var(--indigo)]">✨ Retour personnalisé IA</strong>
              <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-[var(--surface)] border border-[var(--indigo)]/30 text-[var(--indigo)]">
                Grille suggérée : {aiGradeResult.totalEarned} pts sur {aiGradeResult.totalMax}
              </span>
            </div>
            <p className="m-0 font-semibold text-[var(--ink)]">{aiGradeResult.encouragement}</p>

            {aiGradeResult.strengths.length > 0 && (
              <div className="space-y-1">
                <div className="text-xs font-extrabold text-[var(--emerald)]">Points forts</div>
                <ul className="m-0 pl-5 space-y-0.5 text-xs text-[var(--ink-soft)]">
                  {aiGradeResult.strengths.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>
            )}

            {aiGradeResult.improvements.length > 0 && (
              <div className="space-y-1">
                <div className="text-xs font-extrabold text-[var(--amber)]">
                  Axes d&apos;amélioration ciblés
                </div>
                <ul className="m-0 pl-5 space-y-0.5 text-xs text-[var(--ink-soft)]">
                  {aiGradeResult.improvements.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>
            )}

            {aiGradeResult.improvedSample && (
              <details className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3">
                <summary className="cursor-pointer text-xs font-bold text-[var(--accent)]">
                  Voir une version améliorée de ton texte
                </summary>
                <p className="m-0 mt-2 text-xs sm:text-sm whitespace-pre-line text-[var(--ink)] leading-relaxed">
                  {aiGradeResult.improvedSample}
                </p>
              </details>
            )}
          </div>
        )}
      </div>

      {/* 4. Interactive Self-Evaluation Rubric (ZERO /20 literal!) */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 space-y-3 min-w-0">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="text-sm font-extrabold m-0">Grille d&apos;auto-évaluation</h3>
          <span className="text-xs font-extrabold px-3 py-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
            Total : {earnedPoints} pts sur {currentWriting.rubricMax}
          </span>
        </div>

        <div className="space-y-2.5">
          {currentWriting.rubric.map((crit, idx) => {
            const currentVal = rubricScores[idx] ?? 0;
            const steps = Array.from({ length: crit.max + 1 }, (_, n) => n);
            return (
              <div
                key={idx}
                className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="text-xs sm:text-sm font-semibold text-[var(--ink)]">
                    {crit.label}{' '}
                    <span className="text-[var(--muted)] font-normal">(max {crit.max} pts)</span>
                  </div>
                  {crit.detail && (
                    <div className="text-[11px] text-[var(--muted)]">{crit.detail}</div>
                  )}
                </div>
                <div className="flex flex-wrap gap-1">
                  {steps.map((pt) => (
                    <button
                      key={pt}
                      type="button"
                      aria-pressed={currentVal === pt}
                      onClick={() => setRubricScores((p) => ({ ...p, [idx]: pt }))}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer ${
                        currentVal === pt ? pillActiveCls : pillIdleCls
                      }`}
                    >
                      {pt} pt{pt > 1 ? 's' : ''}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 5. Toggleable Model + Analysis + Common Errors */}
      {showModel && (
        <div className="rounded-2xl border border-[var(--emerald)]/35 bg-[var(--surface-2)] p-4 space-y-3 min-w-0">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-sm sm:text-base font-extrabold m-0">Corrigé modèle</h3>
            <span className="text-xs font-semibold text-[var(--muted)]">
              {currentWriting.modelWordCount} mots
            </span>
          </div>

          <p className="text-xs sm:text-sm leading-relaxed text-[var(--ink)] whitespace-pre-line m-0">
            {currentWriting.model}
          </p>

          {currentWriting.analysis.length > 0 && (
            <div className="space-y-1">
              <div className="text-xs font-extrabold text-[var(--emerald)]">Analyse du modèle</div>
              <ul className="list-disc pl-5 m-0 text-xs sm:text-sm text-[var(--ink-soft)] space-y-1">
                {currentWriting.analysis.map((pt, i) => (
                  <li key={i}>{pt}</li>
                ))}
              </ul>
            </div>
          )}

          {currentWriting.errors.length > 0 && (
            <div className="space-y-1 rounded-xl bg-[var(--rose-soft)]/50 border border-[var(--rose)]/30 p-3">
              <div className="text-xs font-extrabold text-[var(--rose)]">Erreurs à éviter</div>
              <ul className="list-disc pl-5 m-0 text-xs sm:text-sm text-[var(--ink-soft)] space-y-1">
                {currentWriting.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// ============================================================================
// MAIN SHELL — LanguageAteliersView
// ============================================================================

const TABS: readonly {
  id: LangTab;
  label: string;
  testId: string;
  langs: readonly LanguageCode[];
}[] = [
  { id: 'verbs', label: 'Verbes irréguliers', testId: 'lang-tab-verbs', langs: ['en'] },
  { id: 'grammar', label: 'Grammaire', testId: 'lang-tab-grammar', langs: ['en', 'es', 'fr'] },
  { id: 'conjugation', label: 'Conjugaison', testId: 'lang-tab-conjugation', langs: ['es', 'fr'] },
  { id: 'vocab', label: 'Vocabulaire', testId: 'lang-tab-vocab', langs: ['en', 'es', 'fr'] },
  { id: 'audio', label: 'Écoute & Audio', testId: 'lang-tab-audio', langs: ['en', 'es'] },
  { id: 'writing', label: 'Expression écrite', testId: 'lang-tab-writing', langs: ['en', 'es', 'fr'] },
];

const getVisibleTabs = (lang: LanguageCode) => TABS.filter((t) => t.langs.includes(lang));

const LANGUAGES: readonly { id: LanguageCode; label: string }[] = [
  { id: 'en', label: '🇬🇧 Anglais' },
  { id: 'es', label: '🇪🇸 Espagnol' },
  { id: 'fr', label: '🇫🇷 Français' },
];

export const LanguageAteliersView: React.FC = () => {
  const { db, mutateLangDb, navigate } = useApp();
  const [{ activeLang, tab }, setAtelierState] = useState<{
    activeLang: LanguageCode;
    tab: LangTab;
  }>({ activeLang: 'en', tab: 'vocab' });
  const [voicesVersion, setVoicesVersion] = useState(0);
  const [vocabCoachLaunch, setVocabCoachLaunch] = useState<AiLanguageCoachVocabLaunch | null>(null);
  const [pendingDictTheme, setPendingDictTheme] = useState<string | null>(null);

  const bank = useMemo(() => getLanguageBank(), []);
  const visibleTabs = useMemo(() => getVisibleTabs(activeLang), [activeLang]);
  const effectiveTab: LangTab = visibleTabs.some((t) => t.id === tab)
    ? tab
    : (visibleTabs[0]?.id ?? 'grammar');

  useEffect(() => {
    const unsub = onVoicesChanged(() => setVoicesVersion((v) => v + 1));
    return () => {
      unsub();
      stopSpeech();
    };
  }, []);

  const handleSelectLang = (nextLang: LanguageCode) => {
    stopSpeech();
    setAtelierState((prev) => {
      const nextVisible = getVisibleTabs(nextLang);
      return {
        activeLang: nextLang,
        tab: nextVisible.some((t) => t.id === prev.tab)
          ? prev.tab
          : (nextVisible[0]?.id ?? 'grammar'),
      };
    });
  };

  const handleSelectTab = (nextTab: LangTab) => {
    stopSpeech();
    setAtelierState((prev) => {
      const allowed = getVisibleTabs(prev.activeLang);
      return {
        activeLang: prev.activeLang,
        tab: allowed.some((t) => t.id === nextTab)
          ? nextTab
          : (allowed.some((t) => t.id === prev.tab)
              ? prev.tab
              : (allowed[0]?.id ?? 'grammar')),
      };
    });
  };

  const handleLaunchCoach = (lang: 'en' | 'es', themeLabel: string, targetWords: string[]) => {
    setVocabCoachLaunch({
      lang,
      themeLabel,
      targetWords,
      nonce: Date.now(),
    });
  };

  const handleLaunchDictation = (themeId: string) => {
    setPendingDictTheme(themeId);
    handleSelectTab('audio');
  };

  const sharedProps: SharedTabProps = {
    activeLang,
    db,
    mutateLangDb,
    bank,
    voicesVersion,
    onSelectLang: handleSelectLang,
    onSelectTab: handleSelectTab,
    onLaunchCoach: handleLaunchCoach,
    onLaunchDictation: handleLaunchDictation,
    initialDictTheme: pendingDictTheme,
    onConsumeDictTheme: () => setPendingDictTheme(null),
  };

  return (
    <div data-testid="langues-view" className="max-w-4xl mx-auto space-y-5 cap-fade-in min-w-0">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => {
              stopSpeech();
              navigate('#/explorer');
            }}
            className="text-xs font-bold text-[var(--accent)] bg-transparent border-0 p-0 mb-1 cursor-pointer hover:underline"
          >
            ← Retour à Explorer
          </button>
          <h1 className="text-2xl font-extrabold m-0">Ateliers Langues (4e)</h1>
          <p className="text-sm text-[var(--muted)] m-0">
            {visibleTabs.length} ateliers guidés : commence par les fiches et listes pour apprendre,
            puis teste-toi avec suivi automatique de maîtrise.
          </p>
        </div>

        {/* Language switcher — MUST stay first matching Anglais/Espagnol/Français buttons in DOM */}
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Choisir la langue">
          {LANGUAGES.map((l) => (
            <button
              key={l.id}
              type="button"
              aria-pressed={activeLang === l.id}
              onClick={() => handleSelectLang(l.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
                activeLang === l.id ? pillActiveCls : pillIdleCls
              }`}
            >
              {l.label}
            </button>
          ))}
        </div>
      </div>

      {/* Relevant Atelier Tabs filtered by active language */}
      <div className="flex flex-wrap gap-1.5">
        {visibleTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            data-testid={t.testId}
            aria-pressed={effectiveTab === t.id}
            aria-selected={effectiveTab === t.id}
            onClick={() => handleSelectTab(t.id)}
            className={`px-3.5 py-2 rounded-full text-xs sm:text-sm font-semibold border cursor-pointer transition-colors ${
              effectiveTab === t.id ? pillActiveCls : pillIdleCls
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Optional AI Oral & Conversation Coach (hidden/null when AI is OFF) */}
      <AiLanguageCoach
        activeLang={activeLang}
        vocabLaunch={vocabCoachLaunch}
        onClearVocabLaunch={() => setVocabCoachLaunch(null)}
      />

      {/* Active Tab Panel */}
      <section role="tabpanel" className="cap-card-elevated p-4 sm:p-6 space-y-4 min-w-0">
        {effectiveTab === 'verbs' && <IrregularVerbsTab {...sharedProps} />}
        {effectiveTab === 'grammar' && <GrammarAtelierTab key={activeLang} {...sharedProps} />}
        {effectiveTab === 'conjugation' && (
          <ConjugationAtelierTab key={activeLang} {...sharedProps} />
        )}
        {effectiveTab === 'vocab' && <VocabAtelierTab key={activeLang} {...sharedProps} />}
        {effectiveTab === 'audio' && <AudioAtelierTab key={activeLang} {...sharedProps} />}
        {effectiveTab === 'writing' && <WritingAtelierTab key={activeLang} {...sharedProps} />}
      </section>
    </div>
  );
};
