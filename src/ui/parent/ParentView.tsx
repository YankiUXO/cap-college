import React, { useMemo, useState } from 'react';
import { computeParentDigest, renderParentPrintableHtml } from '../../engines/parent-analytics';
import { hashPin, verifyPin } from '../../storage/db';
import { useApp } from '../state/AppContext';

export const ParentView: React.FC = () => {
  const { db, contentIndex, parentUnlocked, setParentUnlocked, updateSettings } = useApp();

  const hasPin = Boolean(db.settings.parentPinHash);
  const locked = hasPin && !parentUnlocked;

  const [pinAttempt, setPinAttempt] = useState('');
  const [pinError, setPinError] = useState('');

  // PIN config panel
  const [showPinConfig, setShowPinConfig] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [pinConfigError, setPinConfigError] = useState('');

  const digest = useMemo(() => computeParentDigest(db, contentIndex), [db, contentIndex]);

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
        </div>
      )}
    </div>
  );
};
