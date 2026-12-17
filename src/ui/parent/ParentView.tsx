import React, { useMemo, useState } from 'react';
import { getAiDailyUsage, isAiReady } from '../../core/ai-connector';
import { plainTitle } from '../../core/sanitize';
import type { ChapterClassStatus, SubjectId } from '../../core/types';
import { computeParentDigest, renderParentPrintableHtml } from '../../engines/parent-analytics';
import { hashPin, verifyPin } from '../../storage/db';
import { useApp } from '../state/AppContext';

export const ParentView: React.FC = () => {
  const { db, contentIndex, parentUnlocked, setParentUnlocked, updateSettings, navigate } = useApp();

  const hasPin = Boolean(db.settings.parentPinHash);
  const locked = hasPin && !parentUnlocked;

  const [pinAttempt, setPinAttempt] = useState('');
  const [pinError, setPinError] = useState('');

  // PIN config panel
  const [showPinConfig, setShowPinConfig] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [pinConfigError, setPinConfigError] = useState('');
  const [classPlanSubject, setClassPlanSubject] = useState<SubjectId>('maths');

  const digest = useMemo(() => computeParentDigest(db, contentIndex), [db, contentIndex]);
  const subjects = useMemo(() => contentIndex.getSubjects(), [contentIndex]);
  const classPlanChapters = useMemo(
    () =>
      contentIndex
        .getChapters({ level: '4e', subjectId: classPlanSubject })
        .filter((c) => !/_5e$/.test(c.id) && !/^m4_annales_/.test(c.id)),
    [contentIndex, classPlanSubject],
  );
  const chapterStatusMap = db.settings.chapterStatus ?? {};

  const handleUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (verifyPin(pinAttempt, db.settings.parentPinHash)) {
      setParentUnlocked(true);
      setPinAttempt('');
      setPinError('');
    } else {
      setPinError('Code PIN incorrect. Réessayez.');
    }
  };

  const handleSavePin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4}$/.test(newPin.trim())) {
      setPinConfigError('Le code PIN doit comporter exactement 4 chiffres.');
      return;
    }
    updateSettings({ parentPinHash: hashPin(newPin.trim()) });
    setParentUnlocked(true);
    setNewPin('');
    setPinConfigError('');
    setShowPinConfig(false);
  };

  const handleClearPin = () => {
    updateSettings({ parentPinHash: undefined });
    setParentUnlocked(true);
    setPinConfigError('');
    setShowPinConfig(false);
  };

  const handleExportHtml = () => {
    const html = renderParentPrintableHtml(digest, db.profile.displayName);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bilan_parent_cap4e_${digest.generatedDate}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div data-testid="parent-view" className="max-w-3xl mx-auto space-y-5 cap-fade-in">
      {locked ? (
        <section
          data-testid="parent-pin-gate"
          className="cap-card-elevated max-w-md mx-auto p-6 sm:p-8 text-center space-y-4"
        >
          <div className="text-3xl">🔒</div>
          <h1 className="text-xl font-extrabold m-0">Espace Parents protégé</h1>
          <p className="text-sm text-[var(--muted)] m-0">
            Saisissez le code PIN à 4 chiffres pour consulter le bilan hebdomadaire.
          </p>

          <form onSubmit={handleUnlock} className="space-y-3">
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              data-testid="parent-pin-input"
              value={pinAttempt}
              onChange={(e) => {
                setPinAttempt(e.target.value);
                setPinError('');
              }}
              placeholder="••••"
              aria-label="Code PIN à 4 chiffres"
              className="w-40 mx-auto block text-center tracking-[0.4em] text-xl font-extrabold rounded-2xl border-2 border-[var(--border)] bg-[var(--surface)] px-4 py-3"
            />
            {pinError && (
              <p
                data-testid="parent-pin-error"
                role="alert"
                className="text-xs font-bold text-[var(--rose)] m-0"
              >
                {pinError}
              </p>
            )}
            <button
              type="submit"
              data-testid="parent-pin-submit"
              className="cap-btn-primary px-6 py-2.5 text-sm"
            >
              Déverrouiller
            </button>
          </form>
        </section>
      ) : (
        <div data-testid="parent-digest" className="space-y-5">
          {/* Header + Export / Print / PIN actions */}
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-[var(--accent)] m-0">
                Espace Parents · Lecture en 30 secondes
              </p>
              <h1 className="text-2xl font-extrabold m-0 mt-0.5">Bilan hebdomadaire Cap 4e</h1>
              <p className="text-xs text-[var(--muted)] m-0 mt-0.5">
                100 % calculé localement sur l&apos;appareil · Mis à jour le {digest.generatedDate}
              </p>
            </div>

            <div className="flex flex-wrap gap-2 no-print">
              <button
                type="button"
                data-testid="parent-export-html-btn"
                onClick={handleExportHtml}
                className="cap-btn-primary px-4 py-2 text-xs"
              >
                Exporter fiche HTML
              </button>
              <button
                type="button"
                data-testid="parent-print-btn"
                onClick={() => window.print()}
                className="cap-btn-soft px-3.5 py-2 text-xs"
              >
                Imprimer
              </button>
              <button
                type="button"
                data-testid="parent-pin-config-btn"
                onClick={() => setShowPinConfig((v) => !v)}
                className="cap-btn-soft px-3.5 py-2 text-xs"
              >
                {hasPin ? '🔒 Code PIN actif' : 'Définir un PIN (optionnel)'}
              </button>
            </div>
          </div>

          {/* Optional PIN Configuration Drawer */}
          {showPinConfig && (
            <section className="cap-card p-4 space-y-3 no-print">
              <div className="text-sm font-bold">Protection facultative par code PIN (4 chiffres)</div>
              <form onSubmit={handleSavePin} className="flex flex-wrap items-center gap-2">
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  data-testid="parent-pin-input"
                  value={newPin}
                  onChange={(e) => {
                    setNewPin(e.target.value);
                    setPinConfigError('');
                  }}
                  placeholder="4 chiffres (ex. 2580)"
                  className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm w-44"
                />
                <button
                  type="submit"
                  data-testid="parent-pin-save-btn"
                  className="cap-btn-primary px-4 py-2 text-xs"
                >
                  Enregistrer le PIN
                </button>
                {hasPin && (
                  <button
                    type="button"
                    data-testid="parent-pin-clear-btn"
                    onClick={handleClearPin}
                    className="cap-btn-soft px-3.5 py-2 text-xs text-[var(--rose)]"
                  >
                    Retirer le PIN
                  </button>
                )}
              </form>
              {pinConfigError && (
                <p data-testid="parent-pin-error" className="text-xs font-bold text-[var(--rose)] m-0">
                  {pinConfigError}
                </p>
              )}
            </section>
          )}

          {/* Optional AI Usage Summary Banner (shown only when AI BYOK is enabled) */}
          {isAiReady(db.settings.ai) && (
            <section
              data-testid="parent-ai-status"
              className="cap-card p-3.5 flex items-center justify-between gap-3 flex-wrap no-print"
            >
              <div className="text-xs text-[var(--ink-soft)]">
                <strong className="text-[var(--indigo)]">⚡ Assistant IA dynamique actif</strong> ·{' '}
                {db.settings.ai.provider === 'gemini' ? 'Gemini BYOK' : db.settings.ai.provider} (
                {db.settings.ai.model || 'modèle par défaut'}) ·{' '}
                <strong>
                  {getAiDailyUsage().count} / {db.settings.ai.dailyQuota ?? 60}
                </strong>{' '}
                requêtes aujourd&apos;hui
              </div>
              <button
                type="button"
                onClick={() => navigate('#/settings')}
                className="cap-btn-soft px-3 py-1 text-xs"
              >
                Régler quota / modules →
              </button>
            </section>
          )}

          {/* 1. Regularity + Parent-only /20 Estimation */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <section data-testid="parent-regularity" className="cap-card p-5 space-y-1">
              <div className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
                Régularité sur 7 jours
              </div>
              <div className="text-2xl font-extrabold text-[var(--ink)]">
                {digest.activeDays7} jour{digest.activeDays7 > 1 ? 's' : ''} actif
                {digest.activeDays7 > 1 ? 's' : ''} · {digest.weeklySessions} séance
                {digest.weeklySessions > 1 ? 's' : ''}
              </div>
              <div className="text-xs text-[var(--muted)]">
                {digest.weeklyMinutes} min de révision active · Série douce : {digest.streak.current} j
              </div>
            </section>

            <section data-testid="parent-score20-estimate" className="cap-card p-5 space-y-1">
              {digest.estimatedScore20 !== null ? (
                <>
                  <div className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
                    Estimation repère /20 (Vue Parent uniquement)
                  </div>
                  <div className="text-2xl font-extrabold text-[var(--accent)]">
                    {`${digest.estimatedScore20.toFixed(1)} / 20`}
                  </div>
                  <div className="text-xs text-[var(--muted)]">
                    {digest.controleBlancCount > 0 && digest.gradedAttempts >= digest.minAttemptsRequired
                      ? `Basée sur ${digest.gradedAttempts} exercices et ${digest.controleBlancCount} contrôle${digest.controleBlancCount > 1 ? 's' : ''} blanc${digest.controleBlancCount > 1 ? 's' : ''}`
                      : digest.controleBlancCount > 0
                        ? `Basée sur ${digest.controleBlancCount} contrôle${digest.controleBlancCount > 1 ? 's' : ''} blanc${digest.controleBlancCount > 1 ? 's' : ''}`
                        : `Basée sur ${digest.gradedAttempts} exercices d'entraînement`}{' '}
                    · non affichée à l&apos;élève au quotidien.
                  </div>
                </>
              ) : (
                <>
                  <div className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
                    Estimation repère (Vue Parent uniquement)
                  </div>
                  <div className="text-2xl font-extrabold text-[var(--muted)]">—</div>
                  <div className="text-xs text-[var(--muted)]">
                    Estimation disponible après {digest.minAttemptsRequired} exercices d&apos;entraînement (
                    {digest.gradedAttempts}/{digest.minAttemptsRequired}) ou 1 contrôle blanc.
                  </div>
                </>
              )}
            </section>
          </div>

          {/* 1b. Independent Accuracy Rate & Programme Coverage */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <section data-testid="parent-accuracy-rate" className="cap-card p-5 space-y-1">
              <div className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
                Taux de réussite
              </div>
              <div className="text-2xl font-extrabold text-[var(--emerald)]">
                {digest.accuracyPercent !== null ? `${digest.accuracyPercent} %` : '—'}
              </div>
              <div className="text-xs text-[var(--muted)]">
                {digest.gradedAttempts > 0
                  ? `Sur ${digest.gradedAttempts} exercice${digest.gradedAttempts > 1 ? 's' : ''} corrigé${digest.gradedAttempts > 1 ? 's' : ''}`
                  : 'Aucun exercice corrigé pour l’instant'}
              </div>
            </section>

            <section data-testid="parent-coverage-rate" className="cap-card p-5 space-y-1">
              <div className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
                Couverture du programme
              </div>
              <div className="text-2xl font-extrabold text-[var(--indigo)]">
                {digest.coveragePercent} %
              </div>
              <div className="text-xs text-[var(--muted)]">
                {digest.seenNotionsCount} / {digest.totalNotionsCount} notions de 4e abordées
              </div>
            </section>
          </div>

          {/* 1c. F29: Per-subject breakdown across all 8 subjects */}
          <section data-testid="parent-subject-breakdown" className="cap-card p-5 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="text-base font-extrabold m-0">
                Ventilation par matière (8 matières de 4e)
              </h2>
              <span className="text-xs text-[var(--muted)]">
                Maîtrise, notions &amp; repères Contrôles blancs
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {digest.subjectBreakdown.map((sub) => {
                const scoreLabel =
                  sub.bestDstScore20 !== null
                    ? `${sub.bestDstScore20.toFixed(1)} / 20`
                    : sub.estimatedScore20 !== null
                      ? `${sub.estimatedScore20.toFixed(1)} / 20`
                      : null;
                return (
                  <div
                    key={sub.subjectId}
                    data-testid={`parent-subject-card-${sub.subjectId}`}
                    className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-3.5 space-y-2 min-w-0"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <strong className="text-sm font-bold text-[var(--ink)] truncate">
                        {sub.subjectName}
                      </strong>
                      {scoreLabel ? (
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-[var(--accent-soft)] text-[var(--accent)] shrink-0">
                          {scoreLabel}
                        </span>
                      ) : (
                        <span className="text-xs font-semibold text-[var(--muted)] shrink-0">
                          —
                        </span>
                      )}
                    </div>
                    <div className="w-full h-2 rounded-full bg-[var(--surface-3)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--emerald)] transition-all"
                        style={{
                          width: `${sub.masteryPercent > 0 ? Math.max(6, sub.masteryPercent) : 0}%`,
                        }}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--muted)] flex-wrap">
                      <span>
                        {sub.seenNotions}/{sub.totalNotions} notions · {sub.masteredNotions}{' '}
                        maîtrisée{sub.masteredNotions > 1 ? 's' : ''}
                      </span>
                      <span>
                        {sub.controleBlancCount > 0
                          ? `${sub.controleBlancCount} DST`
                          : sub.seenNotions > 0
                            ? `${sub.masteryPercent} % maîtrise`
                            : 'À découvrir'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 1d. F29: Contrôles blancs & Ateliers Langues unified summary */}
          <section data-testid="parent-ateliers-dst-summary" className="cap-card p-5 space-y-3">
            <h2 className="text-base font-extrabold m-0">
              Contrôles blancs &amp; Ateliers Langues
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-3.5 space-y-1.5 min-w-0">
                <div className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
                  📝 Contrôles blancs (DST)
                </div>
                <div className="text-lg font-extrabold text-[var(--ink)]">
                  {digest.controleBlancCount} contrôle{digest.controleBlancCount > 1 ? 's' : ''}{' '}
                  blanc{digest.controleBlancCount > 1 ? 's' : ''}
                </div>
                {digest.recentControleBlancs.length > 0 ? (
                  <ul className="list-none p-0 m-0 space-y-1 text-xs text-[var(--ink-soft)]">
                    {digest.recentControleBlancs.slice(0, 3).map((r) => (
                      <li key={r.id} className="flex items-center justify-between gap-2">
                        <span className="truncate">{r.title}</span>
                        <strong className="shrink-0 text-[var(--accent)]">
                          {r.score20.toFixed(1)} / 20
                        </strong>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-[var(--muted)] m-0">
                    Aucun contrôle blanc complété pour l&apos;instant.
                  </p>
                )}
              </div>

              <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-3.5 space-y-1.5 min-w-0">
                <div className="text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
                  🎧 Ateliers Langues (Anglais · Espagnol · Français)
                </div>
                <div className="text-lg font-extrabold text-[var(--indigo)]">
                  {digest.languageSummary.totalExercises} exercice
                  {digest.languageSummary.totalExercises > 1 ? 's' : ''}
                </div>
                <p className="text-xs text-[var(--muted)] m-0 leading-relaxed">
                  Anglais : {digest.languageSummary.enIrrSeen} verbe
                  {digest.languageSummary.enIrrSeen > 1 ? 's' : ''} irrégulier
                  {digest.languageSummary.enIrrSeen > 1 ? 's' : ''} (
                  {digest.languageSummary.enIrrMastered} maîtrisé
                  {digest.languageSummary.enIrrMastered > 1 ? 's' : ''}) · Vocabulaire EN/ES :{' '}
                  {digest.languageSummary.vocabEnSeen + digest.languageSummary.vocabEsSeen} cartes ·
                  Grammaire : {digest.languageSummary.grammarRulesPracticed} règle
                  {digest.languageSummary.grammarRulesPracticed > 1 ? 's' : ''} · Conjugaison FR/ES :{' '}
                  {digest.languageSummary.conjFrAttempts + digest.languageSummary.conjEsAttempts}{' '}
                  essais.
                </p>
              </div>
            </div>
          </section>

          {/* 2. Upcoming Exam Readiness */}
          <section data-testid="parent-exam-readiness" className="cap-card p-5 space-y-3">
            <h2 className="text-base font-extrabold m-0">Préparation aux contrôles à venir</h2>
            {digest.examReadiness.length > 0 ? (
              <div className="space-y-2.5">
                {digest.examReadiness.map((ex) => (
                  <div
                    key={ex.examId}
                    className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-3 flex items-center justify-between gap-3 flex-wrap"
                  >
                    <div>
                      <div className="font-bold text-sm">{ex.title}</div>
                      <div className="text-xs text-[var(--muted)]">
                        Échéance : {ex.examDate} (J-{Math.max(0, ex.daysRemaining)}) ·{' '}
                        {ex.coveredChapters}/{Math.max(1, ex.totalChapters)} chap. révisés
                      </div>
                    </div>
                    <span className="px-3 py-1 rounded-full text-xs font-extrabold bg-[var(--emerald-soft)] text-[var(--emerald)]">
                      {ex.readinessPct} % prêt
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-[var(--muted)] m-0">
                Aucun contrôle planifié actuellement.
              </p>
            )}
          </section>

          {/* 3. Top Human Help Points */}
          <section data-testid="parent-help-points" className="cap-card p-5 space-y-3">
            <h2 className="text-base font-extrabold m-0">
              Où votre aide humaine est la plus utile (Top 3)
            </h2>
            {digest.humanHelpPoints.length > 0 ? (
              <ol className="m-0 pl-5 space-y-2.5 text-sm">
                {digest.humanHelpPoints.map((pt) => (
                  <li key={pt.notionId} className="space-y-0.5">
                    <strong className="text-[var(--ink)]">{pt.title}</strong>
                    <div className="text-xs text-[var(--ink-soft)]">{pt.reason}</div>
                    <div className="text-xs text-[var(--emerald)] font-medium">
                      Piste : {pt.suggestedAction}
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-[var(--muted)] m-0">
                Aucun blocage critique détecté pour l&apos;instant — continuez d&apos;encourager la régularité.
              </p>
            )}
          </section>

          {/* 4. Overconfidence Illusions ("Sûr mais faux") */}
          <section data-testid="parent-illusions-list" className="cap-card p-5 space-y-3">
            <h2 className="text-base font-extrabold m-0">
              Illusions de compétence détectées (« Sûr » puis erreur)
            </h2>
            {digest.overconfidenceAlerts.length > 0 ? (
              <ul className="list-none p-0 m-0 space-y-2">
                {digest.overconfidenceAlerts.map((alert) => (
                  <li
                    key={alert.id}
                    className="rounded-xl bg-[var(--amber-soft)]/70 border border-[var(--amber)]/25 px-3.5 py-2.5 text-sm flex items-center justify-between gap-2"
                  >
                    <span>
                      <strong>{alert.label}</strong> — signalé {alert.count} fois (dernier : {alert.lastSeenDate})
                    </span>
                    <span className="text-xs font-bold text-[var(--amber)] shrink-0">
                      Sûr mais faux
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-[var(--muted)] m-0">
                Aucune illusion de compétence (« Sûr mais faux ») signalée sur les séances récentes.
              </p>
            )}
          </section>

          {/* 5. Programme suivi en classe (4e) — pilotage parent/élève */}
          <section
            data-testid="parent-chapter-status-section"
            className="no-print cap-card p-5 space-y-3"
          >
            <div className="space-y-0.5">
              <h2 className="text-base font-extrabold m-0">
                Programme suivi en classe (4e)
              </h2>
              <p className="text-xs text-[var(--muted)] m-0">
                Indiquez les chapitres déjà vus ou en cours au collège : les séances de 25 min donneront la priorité à ces chapitres et mettront de côté ceux à venir.
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Choisir une matière">
              {subjects.map((sub) => {
                const active = classPlanSubject === sub.id;
                return (
                  <button
                    key={sub.id}
                    type="button"
                    data-testid={`parent-plan-subject-${sub.id}`}
                    aria-pressed={active}
                    onClick={() => setClassPlanSubject(sub.id)}
                    className={`px-3 py-1 rounded-full text-xs font-bold border cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                        : 'bg-[var(--surface-2)] text-[var(--ink-soft)] border-[var(--border)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    {sub.shortName}
                  </button>
                );
              })}
            </div>

            <ul className="list-none p-0 m-0 space-y-2">
              {classPlanChapters.map((ch) => {
                const st: ChapterClassStatus = chapterStatusMap[ch.id] ?? 'upcoming';
                return (
                  <li
                    key={ch.id}
                    data-testid={`parent-chapter-row-${ch.id}`}
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/60 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[var(--ink)]">
                        {plainTitle(ch.title)}
                      </div>
                      <div className="text-[11px] text-[var(--muted)]">{ch.theme}</div>
                    </div>
                    <div
                      role="group"
                      aria-label={`Statut de ${plainTitle(ch.title)}`}
                      className="flex items-center gap-1 shrink-0"
                    >
                      {(
                        [
                          { id: 'current', label: '📍 En cours' },
                          { id: 'done', label: '✓ Vu' },
                          { id: 'upcoming', label: '⏳ À venir' },
                        ] as { id: ChapterClassStatus; label: string }[]
                      ).map((opt) => {
                        const isSelected = st === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            data-testid={`parent-status-${ch.id}-${opt.id}`}
                            aria-pressed={isSelected}
                            onClick={() =>
                              updateSettings({
                                chapterStatus: { [ch.id]: opt.id },
                              })
                            }
                            className={`px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer transition-colors ${
                              isSelected
                                ? opt.id === 'done'
                                  ? 'bg-[var(--emerald-soft)] text-[var(--emerald)] border-[var(--emerald)]/40'
                                  : opt.id === 'current'
                                    ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/40'
                                    : 'bg-[var(--surface)] text-[var(--ink)] border-[var(--border-strong)]'
                                : 'bg-transparent text-[var(--muted)] border-transparent hover:bg-[var(--surface)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
};
