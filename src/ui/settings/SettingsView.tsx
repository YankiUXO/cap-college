import React, { useState } from 'react';
import {
  SyncDecodeError,
  decodeSyncCode,
  encodeSyncCode,
  renderQrSvg,
  validateSyncPayload,
} from '../../storage/sync';
import { useApp } from '../state/AppContext';

export const SettingsView: React.FC = () => {
  const {
    db,
    updateSettings,
    getSyncPayload,
    applyRemoteSync,
    importLegacyJson,
    importPackJson,
  } = useApp();

  // Multi-device sync state
  const [generatedCode, setGeneratedCode] = useState('');
  const [qrSvg, setQrSvg] = useState('');
  const [incomingCode, setIncomingCode] = useState('');
  const [syncStatus, setSyncStatus] = useState('');

  // Legacy & pack import status
  const [importStatus, setImportStatus] = useState('');

  // Hidden advanced AI settings toggle
  const [showAiPanel, setShowAiPanel] = useState(false);

  const handleExportJson = () => {
    const payload = getSyncPayload();
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cap4e_sauvegarde_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const validated = validateSyncPayload(parsed);
      applyRemoteSync(validated);
      setSyncStatus('Sauvegarde JSON fusionnée avec succès ✓');
    } catch (err) {
      setSyncStatus(
        err instanceof Error ? `Erreur d'import : ${err.message}` : 'Fichier de sauvegarde invalide.',
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleGenerateSync = () => {
    const payload = getSyncPayload();
    const code = encodeSyncCode(payload);
    setGeneratedCode(code);
    setQrSvg(renderQrSvg(code, 196));
    setSyncStatus('Code de transfert et QR hors-ligne générés.');
  };

  const handleApplySyncCode = () => {
    try {
      const remote = decodeSyncCode(incomingCode);
      applyRemoteSync(remote);
      setIncomingCode('');
      setSyncStatus('Fusion multi-appareils réussie : ta progression a été combinée sans perte ✓');
    } catch (err) {
      setSyncStatus(
        err instanceof SyncDecodeError
          ? err.message
          : 'Code de transfert invalide ou corrompu.',
      );
    }
  };

  const handleLegacyFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = importLegacyJson(text);
      setImportStatus(res.message);
    } catch {
      setImportStatus('Impossible de lire ce fichier de sauvegarde V5–V10.');
    } finally {
      e.target.value = '';
    }
  };

  const handlePackFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = importPackJson(text);
      setImportStatus(res.message);
    } catch {
      setImportStatus('Impossible de lire ce pack JSON.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div data-testid="settings-view" className="max-w-3xl mx-auto space-y-5 cap-fade-in">
      <div>
        <h1 className="text-2xl font-extrabold m-0">Réglages &amp; Transfert</h1>
        <p className="text-sm text-[var(--muted)] m-0">
          100 % local sur ton appareil · Zéro compte, zéro serveur, transfert libre entre PC, tablette et smartphone.
        </p>
      </div>

      {/* Appearance, Study Pace, FSRS daily cap & Audio speech rate */}
      <section className="cap-card p-5 space-y-4">
        <h2 className="text-base font-extrabold m-0">Confort &amp; rythme</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block text-sm">
            <span className="block text-xs font-bold text-[var(--muted)] mb-1">Thème</span>
            <select
              data-testid="settings-theme-select"
              value={db.settings.theme}
              onChange={(e) =>
                updateSettings({ theme: e.target.value as 'light' | 'dark' | 'system' })
              }
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-3 py-2 text-sm"
            >
              <option value="light">Clair (papier chaud)</option>
              <option value="dark">Sombre</option>
              <option value="system">Automatique (système)</option>
            </select>
          </label>

          <label className="block text-sm">
            <span className="block text-xs font-bold text-[var(--muted)] mb-1">
              Rythme de séance (Parcours)
            </span>
            <select
              data-testid="settings-rhythm-select"
              value={db.settings.studyPace === 'fast' ? 'fast' : 'standard'}
              onChange={(e) =>
                updateSettings({
                  studyPace: e.target.value === 'fast' ? 'fast' : 'standard',
                })
              }
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-3 py-2 text-sm"
            >
              <option value="standard">Standard (guidé pas à pas)</option>
              <option value="fast">Rythme rapide / Défi (positionnement direct)</option>
            </select>
            <span className="block text-[11px] text-[var(--muted)] mt-1">
              En rythme rapide, les notions nouvelles démarrent en test de positionnement direct (retour guidé si besoin) avec montée rapide vers les défis.
            </span>
          </label>

          <label className="block text-sm">
            <span className="block text-xs font-bold text-[var(--muted)] mb-1">
              Plafond rappels FSRS / jour
            </span>
            <input
              type="number"
              min={4}
              max={30}
              data-testid="settings-daily-cap-input"
              value={db.settings.dailyReviewCap}
              onChange={(e) =>
                updateSettings({
                  dailyReviewCap: Math.max(4, Math.min(30, Number(e.target.value) || 12)),
                })
              }
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-3 py-2 text-sm"
            />
          </label>

          <label className="block text-sm">
            <span className="block text-xs font-bold text-[var(--muted)] mb-1">
              Vitesse audio Langues ({db.settings.speechRate.toFixed(1)}×)
            </span>
            <input
              type="range"
              min={0.6}
              max={1.4}
              step={0.1}
              data-testid="settings-speech-rate"
              value={db.settings.speechRate}
              onChange={(e) => updateSettings({ speechRate: Number(e.target.value) })}
              className="w-full mt-2"
            />
          </label>
        </div>
      </section>

      {/* Multi-Device Offline Sync: JSON Backup + Compact Code & Offline QR SVG */}
      <section className="cap-card p-5 space-y-4">
        <h2 className="text-base font-extrabold m-0">
          Synchroniser PC ↔ Tablette ↔ Smartphone (hors-ligne)
        </h2>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            data-testid="settings-export-json-btn"
            onClick={handleExportJson}
            className="cap-btn-soft px-4 py-2 text-xs sm:text-sm"
          >
            Télécharger sauvegarde JSON
          </button>

          <label className="cap-btn-soft px-4 py-2 text-xs sm:text-sm cursor-pointer">
            Importer sauvegarde JSON
            <input
              type="file"
              accept=".json,application/json"
              data-testid="settings-import-json-input"
              onChange={handleImportJsonFile}
              className="sr-only"
            />
          </label>

          <button
            type="button"
            data-testid="settings-sync-generate-btn"
            onClick={handleGenerateSync}
            className="cap-btn-primary px-4 py-2 text-xs sm:text-sm"
          >
            Générer un code + QR de transfert
          </button>
        </div>

        {generatedCode && (
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-4 rounded-2xl bg-[var(--surface-2)] border border-[var(--border)] p-4 items-center">
            <div className="space-y-2">
              <div className="text-xs font-bold text-[var(--muted)]">
                Code compact à copier vers ton autre appareil :
              </div>
              <textarea
                data-testid="settings-sync-code-output"
                readOnly
                rows={4}
                value={generatedCode}
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5 text-xs font-mono"
              />
            </div>
            <div
              data-testid="settings-sync-qr-svg"
              className="p-2 rounded-xl bg-white border border-[var(--border)] justify-self-center"
              dangerouslySetInnerHTML={{ __html: qrSvg }}
            />
          </div>
        )}

        <div className="space-y-2 pt-1">
          <label className="block text-xs font-bold text-[var(--muted)]">
            Coller un code CAP4E1 reçu d&apos;un autre appareil (fusion intelligente) :
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              data-testid="settings-sync-code-input"
              value={incomingCode}
              onChange={(e) => setIncomingCode(e.target.value)}
              placeholder="CAP4E1:..."
              className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs font-mono"
            />
            <button
              type="button"
              data-testid="settings-sync-apply-btn"
              onClick={handleApplySyncCode}
              className="cap-btn-primary px-4 py-2 text-xs"
            >
              Fusionner
            </button>
          </div>
        </div>

        {syncStatus && (
          <div
            data-testid="settings-sync-status"
            role="status"
            className="text-xs font-semibold rounded-xl bg-[var(--surface-2)] border border-[var(--border)] px-3.5 py-2.5"
          >
            {syncStatus}
          </div>
        )}
      </section>

      {/* Optional Legacy V5-V10 Migration & Class Pack Importer */}
      <section className="cap-card p-5 space-y-3">
        <h2 className="text-base font-extrabold m-0">
          Migration V5–V10 &amp; Packs de classe JSON
        </h2>
        <p className="text-xs text-[var(--muted)] m-0">
          Importe une ancienne sauvegarde <code>progression_*.json</code> (V5 à V10) ou un pack de classe <code>Pack_*.json</code>.
        </p>

        <div className="flex flex-wrap gap-2.5">
          <label className="cap-btn-soft px-4 py-2 text-xs cursor-pointer">
            Importer progression V5–V10
            <input
              type="file"
              accept=".json,application/json"
              data-testid="settings-legacy-import-input"
              onChange={handleLegacyFile}
              className="sr-only"
            />
          </label>

          <label className="cap-btn-soft px-4 py-2 text-xs cursor-pointer">
            Importer un pack de classe JSON
            <input
              type="file"
              accept=".json,application/json"
              data-testid="settings-pack-import-input"
              onChange={handlePackFile}
              className="sr-only"
            />
          </label>
        </div>

        {importStatus && (
          <div
            data-testid="settings-import-status"
            role="status"
            className="text-xs font-semibold rounded-xl bg-[var(--surface-2)] border border-[var(--border)] px-3.5 py-2.5"
          >
            {importStatus}
          </div>
        )}
      </section>

      {/* Hidden Collapsible Advanced AI Connector (BYOK / Local Ollama — OFF by default) */}
      <section className="cap-card p-5 space-y-3">
        <button
          type="button"
          data-testid="settings-ai-advanced-toggle"
          aria-expanded={showAiPanel}
          onClick={() => setShowAiPanel((v) => !v)}
          className="w-full flex items-center justify-between text-left bg-transparent border-0 p-0 cursor-pointer text-[var(--ink)]"
        >
          <span className="text-sm font-extrabold">
            Réglages avancés · Connecteur IA optionnel (désactivé par défaut)
          </span>
          <span className="text-xs text-[var(--muted)]">{showAiPanel ? 'Masquer ▲' : 'Afficher ▼'}</span>
        </button>

        {showAiPanel && (
          <div data-testid="settings-ai-panel" className="space-y-3 pt-2 border-t border-[var(--border)]">
            <p className="text-xs text-[var(--muted)] m-0">
              Par défaut, Cap 4e n&apos;effectue aucun appel réseau et propose un prompt socratique local 1 clic.
              Un parent peut activer ici son propre serveur local Ollama ou une clé API BYOK.
            </p>

            <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
              <input
                type="checkbox"
                data-testid="settings-ai-enabled-checkbox"
                checked={db.settings.ai.enabled}
                onChange={(e) =>
                  updateSettings({
                    ai: {
                      ...db.settings.ai,
                      enabled: e.target.checked,
                      provider: e.target.checked
                        ? db.settings.ai.provider === 'none'
                          ? 'ollama'
                          : db.settings.ai.provider
                        : 'none',
                    },
                  })
                }
              />
              <span>Activer le connecteur IA (BYOK / Ollama local)</span>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block text-xs">
                <span className="block font-bold text-[var(--muted)] mb-1">Endpoint API / Ollama</span>
                <input
                  type="url"
                  data-testid="settings-ai-endpoint-input"
                  value={db.settings.ai.endpoint}
                  onChange={(e) =>
                    updateSettings({ ai: { ...db.settings.ai, endpoint: e.target.value } })
                  }
                  placeholder="http://localhost:11434"
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs"
                />
              </label>

              <label className="block text-xs">
                <span className="block font-bold text-[var(--muted)] mb-1">Clé API (optionnelle pour Ollama)</span>
                <input
                  type="password"
                  data-testid="settings-ai-key-input"
                  value={db.settings.ai.apiKey ?? ''}
                  onChange={(e) =>
                    updateSettings({ ai: { ...db.settings.ai, apiKey: e.target.value } })
                  }
                  placeholder="sk-..."
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs"
                />
              </label>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
