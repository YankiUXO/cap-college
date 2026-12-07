import React, { useMemo, useState } from 'react';
import { normalizeText } from '../../core/grading';
import { speakText } from '../../core/speech';
import { getLanguageBank } from '../../data/registry';
import {
  buildConjugationDrill,
  buildGrammarDrill,
  countWords,
  evaluateWordCountStatus,
  explainGrammarError,
  getAudioComprehensionDrills,
  getVocabDrill,
  getWritingPrompts,
} from '../../engines/language-ateliers.js';
import { useApp } from '../state/AppContext';

type LangTab = 'verbs' | 'grammar' | 'conjugation' | 'vocab' | 'audio' | 'writing';

export const LanguageAteliersView: React.FC = () => {
  const { db, navigate } = useApp();
  const [tab, setTab] = useState<LangTab>('audio');
  const [activeLang, setActiveLang] = useState<'en' | 'es' | 'fr'>('en');

  const bank = useMemo(() => getLanguageBank(), []);

  // Audio drills state
  const audioDrills = useMemo(
    () =>
      getAudioComprehensionDrills(activeLang === 'es' ? 'es' : 'en') as {
        id: string;
        lang: 'en' | 'es';
        title: string;
        transcript: string;
        ipaHint: string;
        questions: { q: string; o: string[]; a: number; x: string }[];
      }[],
    [activeLang],
  );
  const [audioIdx, setAudioIdx] = useState(0);
  const [audioChoices, setAudioChoices] = useState<Record<number, number>>({});

  // Irregular verbs drill (strongly typed from extracted EnIrregularVerbsBank — zero undefined fields)
  const irrDrill = useMemo(
    () => bank.enIrregularVerbs.verbs.slice(0, 10),
    [bank],
  );
  const [irrInputs, setIrrInputs] = useState<Record<string, string>>({});
  const [irrChecked, setIrrChecked] = useState<Record<string, boolean>>({});

  // Grammar drill
  const grammarDrill = useMemo(
    () =>
      buildGrammarDrill({ lang: activeLang, count: 6 }) as {
        q: string;
        o?: string[];
        a: unknown;
        x: string;
        typicalErrors?: Record<string, string>;
      }[],
    [activeLang],
  );
  const [gramInputs, setGramInputs] = useState<Record<number, string>>({});
  const [gramFeedback, setGramFeedback] = useState<Record<number, { ok: boolean; msg: string }>>({});

  // Conjugation drill
  const conjDrill = useMemo(
    () =>
      buildConjugationDrill(activeLang === 'es' ? 'es' : 'fr', { count: 6 }) as {
        q?: string;
        a?: string | string[];
        x?: string;
        verb?: string;
        tenseLabel?: string;
        pronoun?: string;
        expected?: string;
      }[],
    [activeLang],
  );
  const [conjInputs, setConjInputs] = useState<Record<number, string>>({});
  const [conjChecked, setConjChecked] = useState<Record<number, boolean>>({});

  // Vocab drill
  const vocabDrill = useMemo(
    () =>
      getVocabDrill(activeLang === 'es' ? 'es' : 'en', { count: 8 }) as {
        id: string;
        fr: string;
        target: string;
        example?: string;
      }[],
    [activeLang],
  );
  const [vocabRevealed, setVocabRevealed] = useState<Record<string, boolean>>({});

  // Writing prompts
  const writingPrompts = useMemo(
    () =>
      getWritingPrompts(activeLang) as {
        id: string;
        title: string;
        prompt: string;
        minWords: number;
        maxWords: number;
        model: string;
      }[],
    [activeLang],
  );
  const [writingText, setWritingText] = useState('');
  const [showWritingModel, setShowWritingModel] = useState(false);

  const tabs: { id: LangTab; label: string; testId: string }[] = [
    { id: 'verbs', label: 'Verbes irréguliers', testId: 'lang-tab-verbs' },
    { id: 'grammar', label: 'Grammaire', testId: 'lang-tab-grammar' },
    { id: 'conjugation', label: 'Conjugaison', testId: 'lang-tab-conjugation' },
    { id: 'vocab', label: 'Vocabulaire', testId: 'lang-tab-vocab' },
    { id: 'audio', label: 'Écoute & Audio', testId: 'lang-tab-audio' },
    { id: 'writing', label: 'Expression écrite', testId: 'lang-tab-writing' },
  ];

  const currentAudio = audioDrills[audioIdx % Math.max(1, audioDrills.length)];
  const currentWriting = writingPrompts[0];

  return (
    <div data-testid="langues-view" className="max-w-4xl mx-auto space-y-5 cap-fade-in">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <button
            type="button"
            onClick={() => navigate('#/explorer')}
            className="text-xs font-bold text-[var(--accent)] bg-transparent border-0 p-0 mb-1 cursor-pointer hover:underline"
          >
            ← Retour à Explorer
          </button>
          <h1 className="text-2xl font-extrabold m-0">Ateliers Langues (4e)</h1>
          <p className="text-sm text-[var(--muted)] m-0">
            Audio local + transcription &amp; IPA toujours accessibles, même hors-ligne.
          </p>
        </div>

        <div className="flex gap-1.5">
          {(['en', 'es', 'fr'] as const).map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => {
                setActiveLang(l);
                setAudioIdx(0);
                setAudioChoices({});
              }}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
                activeLang === l
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                  : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)]'
              }`}
            >
              {l === 'en' ? '🇬🇧 Anglais' : l === 'es' ? '🇪🇸 Espagnol' : '🇫🇷 Français'}
            </button>
          ))}
        </div>
      </div>

      {/* 6 Atelier Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            data-testid={t.testId}
            aria-pressed={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-2 rounded-full text-xs sm:text-sm font-semibold border cursor-pointer transition-colors ${
              tab === t.id
                ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)] hover:bg-[var(--surface-2)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB: AUDIO COMPREHENSION & PRONUNCIATION (with ALWAYS-available transcript + IPA) */}
      {tab === 'audio' && currentAudio && (
        <section className="cap-card-elevated p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-lg font-extrabold m-0">{currentAudio.title}</h2>
            <div className="flex gap-2">
              <button
                type="button"
                data-testid="audio-play-btn"
                onClick={() =>
                  speakText(currentAudio.transcript, currentAudio.lang, {
                    rate: db.settings.speechRate,
                  })
                }
                className="cap-btn-primary px-4 py-2 text-xs sm:text-sm"
              >
                🔊 Écouter l&apos;audio
              </button>
              {audioDrills.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setAudioIdx((i) => (i + 1) % audioDrills.length);
                    setAudioChoices({});
                  }}
                  className="cap-btn-soft px-3 py-2 text-xs"
                >
                  Autre écoute →
                </button>
              )}
            </div>
          </div>

          <div
            data-testid="audio-transcript"
            className="rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] p-4 text-sm leading-relaxed"
          >
            <div className="text-xs font-bold uppercase tracking-wide text-[var(--muted)] mb-1">
              Transcription (repli texte local)
            </div>
            <p className="m-0">{currentAudio.transcript}</p>
          </div>

          <div
            data-testid="audio-ipa"
            className="rounded-xl bg-[var(--accent-soft)]/60 border border-[var(--accent)]/20 px-4 py-2.5 text-xs font-mono text-[var(--ink-soft)]"
          >
            <strong>Repère prononciation (IPA) :</strong>{' '}
            {currentAudio.ipaHint || '/ˈlɪs.ən/ — écoute attentive des syllabes accentuées'}
          </div>

          <div className="space-y-3 pt-1">
            {currentAudio.questions.map((q, qIdx) => {
              const picked = audioChoices[qIdx];
              return (
                <div key={qIdx} className="rounded-xl border border-[var(--border)] p-3.5 space-y-2">
                  <div className="text-sm font-bold">{q.q}</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {q.o.map((opt, oIdx) => (
                      <button
                        key={oIdx}
                        type="button"
                        onClick={() => setAudioChoices((p) => ({ ...p, [qIdx]: oIdx }))}
                        className={`text-left px-3 py-2 rounded-xl border text-xs sm:text-sm cursor-pointer ${
                          picked === oIdx
                            ? oIdx === q.a
                              ? 'bg-[var(--emerald-soft)] border-[var(--emerald)] font-bold'
                              : 'bg-[var(--rose-soft)] border-[var(--rose)] font-bold'
                            : 'bg-[var(--surface)] border-[var(--border)]'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                  {picked !== undefined && (
                    <div className="text-xs text-[var(--muted)]">{q.x}</div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* TAB: IRREGULAR VERBS (EN) */}
      {tab === 'verbs' && (
        <section className="cap-card p-5 space-y-3">
          <h2 className="text-lg font-extrabold m-0">Verbes irréguliers anglais (115 verbes)</h2>
          <div className="space-y-2.5">
            {irrDrill.map((v) => {
              const val = irrInputs[v.id] ?? '';
              const checked = Boolean(irrChecked[v.id]);
              const ok = normalizeText(val) === normalizeText(v.pret);
              return (
                <div
                  key={v.id}
                  className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div>
                    <div className="font-bold text-sm">
                      {v.base} <span className="text-[var(--muted)] font-normal">({v.fr})</span>
                    </div>
                    {v.ipa && (
                      <div data-testid="audio-ipa" className="text-xs font-mono text-[var(--muted)]">
                        {v.ipa.join(' · ')}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      data-testid="audio-play-btn"
                      onClick={() => speakText(`${v.base}, ${v.pret}, ${v.pp}`, 'en', { rate: db.settings.speechRate })}
                      className="cap-btn-soft px-2.5 py-1.5 text-xs"
                    >
                      🔊
                    </button>
                    <input
                      type="text"
                      value={val}
                      onChange={(e) => setIrrInputs((p) => ({ ...p, [v.id]: e.target.value }))}
                      placeholder="Prétérit..."
                      className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs w-32"
                    />
                    <button
                      type="button"
                      onClick={() => setIrrChecked((p) => ({ ...p, [v.id]: true }))}
                      className="cap-btn-soft px-3 py-1.5 text-xs"
                    >
                      Vérifier
                    </button>
                    {checked && (
                      <span className={`text-xs font-bold ${ok ? 'text-[var(--emerald)]' : 'text-[var(--rose)]'}`}>
                        {ok ? `✓ ${v.pret} / ${v.pp}` : `→ ${v.pret} / ${v.pp}`}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* TAB: GRAMMAR (with typicalErrors preserved!) */}
      {tab === 'grammar' && (
        <section className="cap-card p-5 space-y-3">
          <h2 className="text-lg font-extrabold m-0">
            Grammaire ciblée ({bank.grammarRules.rules.filter((r) => r.lang === activeLang).length} règles)
          </h2>
          <div className="space-y-3">
            {grammarDrill.map((ex, i) => {
              const val = gramInputs[i] ?? '';
              const fb = gramFeedback[i];
              return (
                <div key={i} className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4 space-y-2">
                  <div className="text-sm font-bold">{ex.q}</div>
                  {ex.o && ex.o.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {ex.o.map((opt, oi) => (
                        <button
                          key={oi}
                          type="button"
                          onClick={() => {
                            const ok = oi === Number(ex.a);
                            const hint = !ok ? explainGrammarError(ex, opt) : null;
                            setGramFeedback((p) => ({
                              ...p,
                              [i]: { ok, msg: hint || ex.x },
                            }));
                          }}
                          className="cap-btn-soft px-3 py-1.5 text-xs"
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={val}
                        onChange={(e) => setGramInputs((p) => ({ ...p, [i]: e.target.value }))}
                        placeholder="Ta réponse..."
                        className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs flex-1"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const expected = Array.isArray(ex.a) ? ex.a.map(String) : [String(ex.a)];
                          const ok = expected.some((e) => normalizeText(e) === normalizeText(val));
                          const hint = !ok ? explainGrammarError(ex, val) : null;
                          setGramFeedback((p) => ({
                            ...p,
                            [i]: { ok, msg: hint || `Attendu : ${expected[0]}. ${ex.x}` },
                          }));
                        }}
                        className="cap-btn-soft px-3 py-1.5 text-xs"
                      >
                        Vérifier
                      </button>
                    </div>
                  )}
                  {fb && (
                    <div
                      className={`text-xs rounded-lg p-2 ${
                        fb.ok
                          ? 'bg-[var(--emerald-soft)] text-[var(--emerald)]'
                          : 'bg-[var(--amber-soft)] text-[var(--amber)]'
                      }`}
                    >
                      {fb.ok ? '✓ ' : '💡 '}
                      {fb.msg}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* TAB: CONJUGATION */}
      {tab === 'conjugation' && (
        <section className="cap-card p-5 space-y-3">
          <h2 className="text-lg font-extrabold m-0">
            Conjugaison ({activeLang === 'es' ? 'Espagnol' : 'Français'})
          </h2>
          <div className="space-y-2.5">
            {conjDrill.map((item, i) => {
              const val = conjInputs[i] ?? '';
              const checked = Boolean(conjChecked[i]);
              const expectedStr = Array.isArray(item.a)
                ? String(item.a[0] ?? '')
                : String(item.expected ?? item.a ?? '');
              const ok =
                val.trim().length > 0 &&
                normalizeText(val) === normalizeText(expectedStr);
              return (
                <div
                  key={i}
                  className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="text-sm">
                    {item.q ? (
                      <span>{item.q}</span>
                    ) : (
                      <>
                        <strong>{item.verb ?? ''}</strong> — {item.tenseLabel ?? 'Présent'} ({item.pronoun ?? 'je'})
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={val}
                      onChange={(e) => setConjInputs((p) => ({ ...p, [i]: e.target.value }))}
                      placeholder="Forme conjuguée..."
                      className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs w-36"
                    />
                    <button
                      type="button"
                      onClick={() => setConjChecked((p) => ({ ...p, [i]: true }))}
                      className="cap-btn-soft px-3 py-1.5 text-xs"
                    >
                      Vérifier
                    </button>
                    {checked && (
                      <span className={`text-xs font-bold ${ok ? 'text-[var(--emerald)]' : 'text-[var(--rose)]'}`}>
                        {ok ? '✓' : expectedStr}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* TAB: VOCABULARY */}
      {tab === 'vocab' && (
        <section className="cap-card p-5 space-y-3">
          <h2 className="text-lg font-extrabold m-0">
            Vocabulaire actif ({activeLang === 'es' ? 'Espagnol' : 'Anglais'})
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {vocabDrill.map((w) => {
              const rev = Boolean(vocabRevealed[w.id]);
              return (
                <div key={w.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <strong className="text-sm">{w.fr}</strong>
                    <button
                      type="button"
                      data-testid="audio-play-btn"
                      onClick={() =>
                        speakText(w.target, activeLang === 'es' ? 'es' : 'en', {
                          rate: db.settings.speechRate,
                        })
                      }
                      className="cap-btn-soft px-2.5 py-1 text-xs"
                    >
                      🔊
                    </button>
                  </div>
                  {rev ? (
                    <div className="text-sm text-[var(--accent)] font-bold">
                      {w.target}
                      {w.example && (
                        <div className="text-xs font-normal text-[var(--muted)] mt-0.5">{w.example}</div>
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setVocabRevealed((p) => ({ ...p, [w.id]: true }))}
                      className="cap-btn-soft px-3 py-1 text-xs"
                    >
                      Voir la traduction
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* TAB: WRITING EXPRESSION */}
      {tab === 'writing' && currentWriting && (
        <section className="cap-card p-5 space-y-3">
          <h2 className="text-lg font-extrabold m-0">{currentWriting.title}</h2>
          <p className="text-sm text-[var(--ink-soft)] m-0">{currentWriting.prompt}</p>
          <textarea
            rows={5}
            value={writingText}
            onChange={(e) => setWritingText(e.target.value)}
            placeholder="Rédige ton paragraphe ici..."
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm"
          />
          <div className="flex items-center justify-between text-xs text-[var(--muted)]">
            <span>
              {countWords(writingText)} mots (objectif : {currentWriting.minWords}–{currentWriting.maxWords} mots ·{' '}
              {evaluateWordCountStatus(writingText, currentWriting.minWords, currentWriting.maxWords).status === 'ok'
                ? 'Parfait'
                : 'En cours'}
              )
            </span>
            <button
              type="button"
              onClick={() => setShowWritingModel((v) => !v)}
              className="cap-btn-soft px-3 py-1 text-xs"
            >
              {showWritingModel ? 'Masquer le corrigé' : 'Voir un modèle rédigé'}
            </button>
          </div>
          {showWritingModel && (
            <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-3.5 text-sm">
              {currentWriting.model}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
