import React, { useState } from 'react';
import {
  GEMINI_DEFAULT_ENDPOINT,
  GEMINI_DEFAULT_MODEL,
  GEMINI_RECOMMENDED_MODELS,
  getAiDailyUsage,
  listGeminiModels,
  testAiConnection,
  type GeminiModelInfo,
} from '../../core/ai-connector';
import type { AiProvider } from '../../core/types';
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
              Durée cible de séance quotidienne
            </span>
            <select
              data-testid="settings-duration-select"
              value={db.settings.sessionDurationMinutes ?? 25}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (v === 15 || v === 25 || v === 35) {
                  updateSettings({ sessionDurationMinutes: v });
                }
              }}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-3 py-2 text-sm"
            >
              <option value={15}>15 min (séance courte · 3 actes)</option>
              <option value={25}>25 min (bloc standard recommandé · 3 actes)</option>
              <option value={35}>35 min (bloc approfondi · révision contrôle)</option>
            </select>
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

      {/* Hidden Collapsible Advanced AI Connector (Gemini BYOK / OpenAI / Local Ollama — OFF by default) */}
      <section className="cap-card p-5 space-y-3">
        <button
          type="button"
          data-testid="settings-ai-advanced-toggle"
          aria-expanded={showAiPanel}
          onClick={() => setShowAiPanel((v) => !v)}
          className="w-full flex items-center justify-between text-left bg-transparent border-0 p-0 cursor-pointer text-[var(--ink)]"
        >
          <span className="text-sm font-extrabold">
            Réglages avancés · Assistant IA dynamique BYOK (Gemini / OpenAI / Ollama)
          </span>
          <span className="text-xs text-[var(--muted)]">{showAiPanel ? 'Masquer ▲' : 'Afficher ▼'}</span>
        </button>

        {showAiPanel && <AiSettingsPanel />}
      </section>
    </div>
  );
};

const AiSettingsPanel: React.FC = () => {
  const { db, updateSettings } = useApp();
  const ai = db.settings.ai;
  const features = ai.features ?? { tutor: true, languages: true, dynamicExercises: true };
  const dailyQuota = ai.dailyQuota ?? 60;
  const usage = getAiDailyUsage();

  const [testing, setTesting] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [discoveredModels, setDiscoveredModels] = useState<GeminiModelInfo[]>([]);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const handleToggleEnabled = (checked: boolean) => {
    const nextProvider: AiProvider = checked
      ? ai.provider === 'none'
        ? 'gemini'
        : ai.provider
      : 'none';
    updateSettings({
      ai: {
        ...ai,
        enabled: checked,
        provider: nextProvider,
        endpoint:
          checked && nextProvider === 'gemini' && !ai.endpoint
            ? GEMINI_DEFAULT_ENDPOINT
            : ai.endpoint,
        model:
          checked && nextProvider === 'gemini' && !ai.model
            ? GEMINI_DEFAULT_MODEL
            : ai.model,
        features,
        dailyQuota,
      },
    });
    setStatusMsg(null);
  };

  const handleProviderChange = (nextProvider: AiProvider) => {
    const isEnabled = nextProvider !== 'none';
    updateSettings({
      ai: {
        ...ai,
        enabled: isEnabled,
        provider: nextProvider,
        endpoint:
          nextProvider === 'gemini'
            ? GEMINI_DEFAULT_ENDPOINT
            : nextProvider === 'ollama'
              ? ai.endpoint || 'http://localhost:11434'
              : ai.endpoint === GEMINI_DEFAULT_ENDPOINT
                ? ''
                : ai.endpoint,
        model:
          nextProvider === 'gemini'
            ? ai.model && /gemini/i.test(ai.model)
              ? ai.model
              : GEMINI_DEFAULT_MODEL
            : nextProvider === 'ollama'
              ? ai.model && !/gemini/i.test(ai.model)
                ? ai.model
                : 'llama3.2'
              : ai.model && !/gemini/i.test(ai.model)
                ? ai.model
                : 'gpt-4o-mini',
        features,
        dailyQuota,
      },
    });
    setStatusMsg(null);
  };

  const handleLoadGeminiModels = async () => {
    setLoadingModels(true);
    setStatusMsg(null);
    const res = await listGeminiModels(ai.apiKey || '', ai.endpoint || GEMINI_DEFAULT_ENDPOINT);
    setLoadingModels(false);
    if (!res.ok) {
      setStatusMsg({ ok: false, text: res.error || 'Impossible de charger les modèles.' });
      return;
    }
    setDiscoveredModels(res.models);
    if (res.models.length > 0 && !res.models.some((m) => m.id === ai.model)) {
      const preferred =
        res.models.find((m) => /3\.8-flash|3\.6-flash|2\.5-flash/i.test(m.id)) ?? res.models[0]!;
      updateSettings({ ai: { ...ai, model: preferred.id } });
    }
    setStatusMsg({
      ok: true,
      text: `${res.models.length} modèle${res.models.length > 1 ? 's' : ''} Gemini détecté${res.models.length > 1 ? 's' : ''} sur ta clé ✓`,
    });
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setStatusMsg(null);
    try {
      const res = await testAiConnection(ai);
      if (res.ok) {
        setStatusMsg({
          ok: true,
          text: `Connexion réussie (${ai.model || GEMINI_DEFAULT_MODEL}) : « ${res.text.slice(0, 40)} » ✓`,
        });
      } else {
        setStatusMsg({ ok: false, text: res.error || 'Échec du test de connexion.' });
      }
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Erreur de configuration IA.',
      });
    } finally {
      setTesting(false);
    }
  };

  const modelChoices =
    discoveredModels.length > 0
      ? discoveredModels.map((m) => ({ id: m.id, label: `${m.displayName} (${m.id})` }))
      : GEMINI_RECOMMENDED_MODELS.map((m) => ({ id: m.id, label: `${m.label} — ${m.note}` }));

  return (
    <div data-testid="settings-ai-panel" className="space-y-4 pt-2 border-t border-[var(--border)]">
      <p className="text-xs text-[var(--muted)] m-0 leading-relaxed">
        Par défaut, Cap 4e n&apos;effectue aucun appel réseau et reste 100 % hors-ligne. Un parent peut
        activer ici l&apos;assistant IA dynamique (tuteur socratique, coach oral Langues avec micro,
        exercices et contrôles blancs inédits). <strong>Ta clé API reste uniquement sur cet appareil</strong>{' '}
        et n&apos;est jamais incluse dans les QR codes ou sauvegardes JSON.
      </p>

      <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
        <input
          type="checkbox"
          data-testid="settings-ai-enabled-checkbox"
          checked={ai.enabled}
          onChange={(e) => handleToggleEnabled(e.target.checked)}
        />
        <span>Activer l&apos;assistant IA dynamique (BYOK Gemini / OpenAI / Ollama)</span>
      </label>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block text-xs">
          <span className="block font-bold text-[var(--muted)] mb-1">Fournisseur IA</span>
          <select
            data-testid="settings-ai-provider-select"
            value={ai.provider}
            onChange={(e) => handleProviderChange(e.target.value as AiProvider)}
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-3 py-2 text-xs font-semibold"
          >
            <option value="none">Désactivé (100 % hors-ligne)</option>
            <option value="gemini">Google Gemini API (recommandé · audio natif)</option>
            <option value="openai_compatible">API OpenAI-compatible (OpenRouter, Mistral…)</option>
            <option value="ollama">Ollama local (PC familial)</option>
          </select>
        </label>

        <label className="block text-xs">
          <span className="block font-bold text-[var(--muted)] mb-1">
            Plafond quotidien doux ({usage.count} / {dailyQuota} aujourd&apos;hui)
          </span>
          <select
            data-testid="settings-ai-quota-select"
            value={dailyQuota}
            onChange={(e) =>
              updateSettings({ ai: { ...ai, dailyQuota: Number(e.target.value) || 60 } })
            }
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-3 py-2 text-xs font-semibold"
          >
            <option value={30}>30 requêtes / jour (modéré)</option>
            <option value={60}>60 requêtes / jour (recommandé)</option>
            <option value={120}>120 requêtes / jour (intensif)</option>
            <option value={250}>250 requêtes / jour (large)</option>
          </select>
        </label>
      </div>

      {ai.provider === 'gemini' && (
        <div className="rounded-xl bg-[var(--indigo-soft)]/50 border border-[var(--indigo)]/25 p-3 text-xs text-[var(--ink-soft)] space-y-1">
          <div className="font-bold text-[var(--indigo)]">
            Clé API Google AI Studio (BYOK)
          </div>
          <p className="m-0">
            Crée une clé gratuite sur <strong>aistudio.google.com/apikey</strong> (les modèles Flash et
            audio bénéficient d&apos;un tier gratuit généreux, ou de ton compte Google Cloud facturé à
            l&apos;usage ; l&apos;abonnement web Gemini Ultra seul ne génère pas de clé REST).
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block text-xs">
          <span className="block font-bold text-[var(--muted)] mb-1">
            {ai.provider === 'gemini' ? 'Clé API Gemini (Google AI Studio)' : 'Clé API (optionnelle pour Ollama)'}
          </span>
          <input
            type="password"
            data-testid="settings-ai-key-input"
            value={ai.apiKey ?? ''}
            onChange={(e) => updateSettings({ ai: { ...ai, apiKey: e.target.value } })}
            placeholder={ai.provider === 'gemini' ? 'AIzaSy...' : 'sk-...'}
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-3 py-2 text-xs"
          />
        </label>

        <label className="block text-xs">
          <span className="block font-bold text-[var(--muted)] mb-1">Modèle IA</span>
          {ai.provider === 'gemini' ? (
            <select
              data-testid="settings-ai-model-select"
              value={ai.model || GEMINI_DEFAULT_MODEL}
              onChange={(e) => updateSettings({ ai: { ...ai, model: e.target.value } })}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-3 py-2 text-xs font-semibold"
            >
              {!modelChoices.some((m) => m.id === (ai.model || GEMINI_DEFAULT_MODEL)) && ai.model && (
                <option value={ai.model}>{ai.model}</option>
              )}
              {modelChoices.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              data-testid="settings-ai-model-input"
              value={ai.model}
              onChange={(e) => updateSettings({ ai: { ...ai, model: e.target.value } })}
              placeholder={ai.provider === 'ollama' ? 'llama3.2' : 'gpt-4o-mini'}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-3 py-2 text-xs"
            />
          )}
        </label>
      </div>

      <label className="block text-xs">
        <span className="block font-bold text-[var(--muted)] mb-1">Endpoint API / Ollama</span>
        <input
          type="url"
          data-testid="settings-ai-endpoint-input"
          value={ai.endpoint}
          onChange={(e) => updateSettings({ ai: { ...ai, endpoint: e.target.value } })}
          placeholder={
            ai.provider === 'gemini'
              ? GEMINI_DEFAULT_ENDPOINT
              : ai.provider === 'ollama'
                ? 'http://localhost:11434'
                : 'https://api.openai.com'
          }
          className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-3 py-2 text-xs"
        />
      </label>

      {/* Granular Parent Feature Controls */}
      <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-3 space-y-2">
        <div className="text-xs font-bold text-[var(--ink)]">Modules IA autorisés</div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={features.tutor}
              onChange={(e) =>
                updateSettings({
                  ai: { ...ai, features: { ...features, tutor: e.target.checked } },
                })
              }
            />
            <span>🤖 Tuteur socratique</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={features.languages}
              onChange={(e) =>
                updateSettings({
                  ai: { ...ai, features: { ...features, languages: e.target.checked } },
                })
              }
            />
            <span>🎙️ Coach Langues &amp; écrit</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={features.dynamicExercises}
              onChange={(e) =>
                updateSettings({
                  ai: { ...ai, features: { ...features, dynamicExercises: e.target.checked } },
                })
              }
            />
            <span>✨ Exercices &amp; DST IA</span>
          </label>
        </div>
      </div>

      {/* Test & Model Discovery Actions */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="settings-ai-test-btn"
          disabled={!ai.enabled || testing}
          onClick={() => void handleTestConnection()}
          className="cap-btn-primary px-4 py-2 text-xs"
        >
          {testing ? 'Test en cours…' : 'Tester la connexion IA'}
        </button>

        {ai.provider === 'gemini' && (
          <button
            type="button"
            data-testid="settings-ai-load-models-btn"
            disabled={!ai.apiKey?.trim() || loadingModels}
            onClick={() => void handleLoadGeminiModels()}
            className="cap-btn-soft px-3.5 py-2 text-xs"
          >
            {loadingModels ? 'Chargement…' : 'Charger mes modèles Gemini'}
          </button>
        )}
      </div>

      {statusMsg && (
        <div
          data-testid="settings-ai-status"
          role="status"
          className={`text-xs font-semibold rounded-xl px-3.5 py-2.5 border ${
            statusMsg.ok
              ? 'bg-[var(--emerald-soft)] text-[var(--emerald)] border-[var(--emerald)]/35'
              : 'bg-[var(--rose-soft)] text-[var(--rose)] border-[var(--rose)]/35'
          }`}
        >
          {statusMsg.text}
        </div>
      )}
    </div>
  );
};

