import type { AiConfig, AiFeatureFlags, SocraticPromptContext } from './types';

export const GEMINI_DEFAULT_ENDPOINT = 'https://generativelanguage.googleapis.com';
export const GEMINI_DEFAULT_MODEL = 'gemini-3.8-flash';

export const GEMINI_RECOMMENDED_MODELS: readonly {
  id: string;
  label: string;
  note: string;
}[] = [
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', note: 'Rapide, multimodal audio, recommandé' },
  { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash', note: 'Rapide & équilibré' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', note: 'Ultra-rapide & léger' },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', note: 'Classique (si actif sur le projet)' },
  { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', note: 'Raisonnement avancé' },
];

export interface AiTutorResponse {
  ok: boolean;
  text: string;
  error?: string;
}

export type AiMessagePart =
  | { text: string }
  | { inlineAudio: { mimeType: string; base64Data: string } };

export interface AiChatMessage {
  role: 'user' | 'model';
  parts: AiMessagePart[];
}

export interface AiChatRequest {
  systemPrompt: string;
  messages: AiChatMessage[];
  /** Optional JSON Schema for Gemini Structured Outputs / JSON mode. */
  responseSchema?: Record<string, unknown>;
  /** Request JSON output even without a formal schema. */
  jsonMode?: boolean;
  maxOutputTokens?: number;
  /** Skip incrementing the daily quota (e.g. connection test). */
  skipQuota?: boolean;
}

export interface AiStructuredResponse<T> {
  ok: boolean;
  data?: T;
  rawText: string;
  error?: string;
}

export interface GeminiModelInfo {
  id: string;
  displayName: string;
  description?: string;
}

export interface AiDailyUsage {
  date: string;
  count: number;
}

const USAGE_STORAGE_KEY = 'cap4e_ai_usage_v1';

function todayIsoLocal(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getAiDailyUsage(today = todayIsoLocal()): AiDailyUsage {
  try {
    if (typeof localStorage === 'undefined') return { date: today, count: 0 };
    const raw = localStorage.getItem(USAGE_STORAGE_KEY);
    if (!raw) return { date: today, count: 0 };
    const parsed = JSON.parse(raw) as Partial<AiDailyUsage>;
    if (parsed.date === today && typeof parsed.count === 'number' && Number.isFinite(parsed.count)) {
      return { date: today, count: Math.max(0, Math.trunc(parsed.count)) };
    }
    return { date: today, count: 0 };
  } catch {
    return { date: today, count: 0 };
  }
}

export function incrementAiDailyUsage(today = todayIsoLocal()): AiDailyUsage {
  const current = getAiDailyUsage(today);
  const next: AiDailyUsage = { date: today, count: current.count + 1 };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(USAGE_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function resetAiDailyUsage(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(USAGE_STORAGE_KEY);
    }
  } catch {
    // Ignore
  }
}

export function createDefaultAiConfig(now = Date.now()): AiConfig {
  return {
    enabled: false,
    provider: 'none',
    endpoint: '',
    model: '',
    apiKey: '',
    features: {
      tutor: true,
      languages: true,
      dynamicExercises: true,
    },
    dailyQuota: 60,
    updatedAt: now,
  };
}

export function isAiReady(config: AiConfig | undefined | null): boolean {
  if (!config || config.enabled !== true || config.provider === 'none') return false;
  if (config.provider === 'gemini') {
    return Boolean((config.apiKey || '').trim());
  }
  return Boolean((config.endpoint || '').trim());
}

export function isAiFeatureEnabled(
  config: AiConfig | undefined | null,
  feature: keyof AiFeatureFlags,
): boolean {
  if (!isAiReady(config)) return false;
  if (!config?.features) return true;
  return config.features[feature] !== false;
}

/**
 * Pure local Socratic tutor prompt builder (ZERO network calls).
 * Generates a structured French prompt ready to copy-paste into any AI chat,
 * strictly instructing the AI to guide step-by-step WITHOUT giving away the final answer.
 */
export function buildSocraticPrompt(ctx: SocraticPromptContext): string {
  const lines: string[] = [
    `Tu es un tuteur bienveillant pour un élève de ${ctx.grade} en ${ctx.subjectName}.`,
    `Chapitre : ${ctx.chapterTitle}.`,
  ];

  if (ctx.notionLabel) {
    lines.push(`Notion précise : ${ctx.notionLabel}.`);
  }
  if (ctx.methodIfAsked) {
    lines.push(`Si on demande : ${ctx.methodIfAsked}`);
  }
  if (ctx.methodSteps) {
    lines.push(`Méthode du cours : ${ctx.methodSteps}`);
  }
  if (ctx.commonTrap) {
    lines.push(`Piège fréquent à surveiller : ${ctx.commonTrap}`);
  }

  lines.push('');
  lines.push(`Question / blocage de l'élève : ${ctx.studentQuestion.trim() || ctx.chapterTitle}`);
  if (ctx.studentAttempt && ctx.studentAttempt.trim().length > 0) {
    lines.push(`Ce que l'élève a déjà essayé : ${ctx.studentAttempt.trim()}`);
  }

  lines.push('');
  lines.push('Règles de posture (compagnon pédagogique de 4e) :');
  lines.push('1. NE DONNE PAS la réponse finale toute faite de l’exercice en cours, mais explique d’abord clairement le principe et le contexte.');
  lines.push('2. Apporte de vraies informations concrètes : donne un exemple parallèle entièrement résolu (avec d’autres valeurs) et décode le vocabulaire technique pour un élève de 13 ans.');
  lines.push("3. Évite de transformer la discussion en interrogatoire : ne termine pas systématiquement par une question, propose plutôt une astuce d'auto-vérification subtile ou un prolongement pour aller plus loin.");
  lines.push('4. Reste structuré, rigoureux sur les termes du programme de 4e et adapté à un collégien curieux.');

  return lines.join('\n');
}

function resolveValidatedEndpoint(config: AiConfig): string {
  const raw =
    (config.endpoint || '').trim() ||
    (config.provider === 'gemini' ? GEMINI_DEFAULT_ENDPOINT : '');
  if (!raw) {
    throw new Error("Aucune adresse d'API (endpoint) configurée.");
  }
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(raw);
  } catch {
    throw new Error("L'URL du serveur IA est invalide.");
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('Protocole non autorisé pour le connecteur IA.');
  }
  return raw.replace(/\/+$/, '');
}

function formatHttpError(provider: AiConfig['provider'], status: number, detail = ''): string {
  const shortDetail = detail.trim().slice(0, 180);
  if (status === 400 && shortDetail) {
    return `Requête refusée (${status}) : ${shortDetail}`;
  }
  if (status === 401 || status === 403) {
    return provider === 'gemini'
      ? `Clé API Gemini refusée (${status}). Vérifie la clé Google AI Studio dans Réglages.`
      : `Clé API refusée (${status}). Vérifie tes identifiants dans Réglages.`;
  }
  if (status === 404) {
    return `Modèle introuvable (404). Clique sur « Charger mes modèles » dans Réglages pour choisir un modèle actif.`;
  }
  if (status === 429) {
    return `Limite de requêtes atteinte (429). Attends quelques secondes ou essaie un modèle Flash-Lite.`;
  }
  if (provider === 'ollama') {
    return `Erreur Ollama (${status})${shortDetail ? ` : ${shortDetail}` : ''}`;
  }
  return `Erreur API (${status})${shortDetail ? ` : ${shortDetail}` : ''}`;
}

async function readErrorMessage(res: Response): Promise<string> {
  try {
    const txt = await res.text();
    if (!txt) return '';
    try {
      const parsed = JSON.parse(txt) as {
        error?: { message?: string } | string;
        message?: string;
      };
      if (typeof parsed.error === 'string') return parsed.error;
      if (parsed.error && typeof parsed.error.message === 'string') return parsed.error.message;
      if (typeof parsed.message === 'string') return parsed.message;
    } catch {
      // plain text body
    }
    return txt;
  } catch {
    return '';
  }
}

function normalizeGeminiModelId(rawModel: string): string {
  const trimmed = (rawModel || '').trim() || GEMINI_DEFAULT_MODEL;
  return trimmed.replace(/^models\//i, '');
}

function flattenPartsToText(parts: readonly AiMessagePart[]): string {
  return parts
    .map((p) => ('text' in p ? p.text : '[Enregistrement vocal]'))
    .filter((s) => s.trim().length > 0)
    .join('\n');
}

/**
 * Unified multi-turn + multimodal + structured-output AI caller.
 * Supports:
 *  - Native Google Gemini REST API (`generativelanguage.googleapis.com`, CORS-ready, audio inlineData, responseJsonSchema)
 *  - OpenAI-compatible endpoints
 *  - Local Ollama endpoints
 */
export async function callAiChat(
  request: AiChatRequest,
  config: AiConfig,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<AiTutorResponse> {
  if (!config || config.enabled !== true || config.provider === 'none') {
    throw new Error(
      "Le connecteur IA optionnel est désactivé. Copie le prompt socratique local ou active l'option dans Réglages > IA avancée.",
    );
  }

  const endpoint = resolveValidatedEndpoint(config);
  const quota = typeof config.dailyQuota === 'number' && config.dailyQuota >= 5 ? config.dailyQuota : 60;
  if (!request.skipQuota) {
    const usage = getAiDailyUsage();
    if (usage.count >= quota) {
      return {
        ok: false,
        text: '',
        error: `Plafond quotidien atteint (${usage.count}/${quota} requêtes aujourd'hui). Un parent peut ajuster ce plafond dans Réglages.`,
      };
    }
  }

  try {
    if (config.provider === 'gemini') {
      const apiKey = (config.apiKey || '').trim();
      if (!apiKey) {
        return {
          ok: false,
          text: '',
          error: 'Clé API Gemini manquante. Ajoute ta clé Google AI Studio dans Réglages.',
        };
      }
      const modelId = normalizeGeminiModelId(config.model);
      const target = endpoint.includes(':generateContent')
        ? endpoint
        : `${endpoint}/v1beta/models/${encodeURIComponent(modelId)}:generateContent`;

      const contents = request.messages.map((m) => ({
        role: m.role === 'model' ? 'model' : 'user',
        parts: m.parts.map((part) => {
          if ('text' in part) return { text: part.text };
          return {
            inlineData: {
              mimeType: part.inlineAudio.mimeType,
              data: part.inlineAudio.base64Data,
            },
          };
        }),
      }));

      const generationConfig: Record<string, unknown> = {};
      if (request.maxOutputTokens && request.maxOutputTokens > 0) {
        // Gemini 2.5+/3.x thinking models count internal reasoning tokens inside maxOutputTokens,
        // so enforce generous headroom to prevent empty text or truncated JSON responses.
        generationConfig['maxOutputTokens'] = Math.max(2048, request.maxOutputTokens);
      }
      if (request.responseSchema) {
        generationConfig['responseMimeType'] = 'application/json';
        generationConfig['responseJsonSchema'] = request.responseSchema;
      } else if (request.jsonMode) {
        generationConfig['responseMimeType'] = 'application/json';
      }

      const payload: Record<string, unknown> = {
        contents,
      };
      if (request.systemPrompt.trim()) {
        payload['systemInstruction'] = {
          parts: [{ text: request.systemPrompt.trim() }],
        };
      }
      if (Object.keys(generationConfig).length > 0) {
        payload['generationConfig'] = generationConfig;
      }

      const res = await fetchImpl(target, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const detail = await readErrorMessage(res);
        return { ok: false, text: '', error: formatHttpError('gemini', res.status, detail) };
      }

      if (!request.skipQuota) {
        incrementAiDailyUsage();
      }

      const data = (await res.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string; thought?: boolean }> };
          finishReason?: string;
        }>;
        promptFeedback?: { blockReason?: string };
      };
      const candidate = data.candidates?.[0];
      const parts = candidate?.content?.parts ?? [];
      const text = parts
        .filter((p) => p.thought !== true)
        .map((p) => (typeof p.text === 'string' ? p.text : ''))
        .join('')
        .trim();
      if (!text) {
        const reason = candidate?.finishReason || data.promptFeedback?.blockReason || '';
        return {
          ok: false,
          text: '',
          error: reason
            ? `Gemini n'a renvoyé aucun texte (${reason}). Essaie un autre modèle Flash ou réessaie.`
            : "Gemini n'a renvoyé aucun texte. Réessaie en reformulant légèrement.",
        };
      }
      return { ok: true, text };
    }

    const model =
      (config.model || '').trim() || (config.provider === 'ollama' ? 'llama3.2' : 'gpt-4o-mini');

    if (config.provider === 'ollama') {
      const useChat = endpoint.endsWith('/api/chat') || request.messages.length > 1;
      const target =
        endpoint.endsWith('/api/generate') || endpoint.endsWith('/api/chat')
          ? endpoint
          : `${endpoint}${useChat ? '/api/chat' : '/api/generate'}`;

      const body = target.endsWith('/api/chat')
        ? {
            model,
            stream: false,
            ...(request.jsonMode || request.responseSchema ? { format: 'json' } : {}),
            messages: [
              ...(request.systemPrompt.trim()
                ? [{ role: 'system', content: request.systemPrompt.trim() }]
                : []),
              ...request.messages.map((m) => ({
                role: m.role === 'model' ? 'assistant' : 'user',
                content: flattenPartsToText(m.parts),
              })),
            ],
          }
        : {
            model,
            prompt:
              request.systemPrompt.trim()
                ? `${request.systemPrompt.trim()}\n\n${flattenPartsToText(request.messages[0]?.parts ?? [])}`
                : flattenPartsToText(request.messages[0]?.parts ?? []),
            stream: false,
            ...(request.jsonMode || request.responseSchema ? { format: 'json' } : {}),
          };

      const res = await fetchImpl(target, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const detail = await readErrorMessage(res);
        return { ok: false, text: '', error: formatHttpError('ollama', res.status, detail) };
      }
      if (!request.skipQuota) {
        incrementAiDailyUsage();
      }
      const data = (await res.json()) as Record<string, unknown>;
      const text =
        typeof data['response'] === 'string'
          ? data['response']
          : typeof (data['message'] as Record<string, unknown> | undefined)?.['content'] === 'string'
            ? String((data['message'] as Record<string, unknown>)['content'])
            : '';
      return { ok: true, text: text.trim() };
    }

    // OpenAI-compatible BYOK
    const target = endpoint.includes('/chat/completions')
      ? endpoint
      : `${endpoint}/v1/chat/completions`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (config.apiKey && config.apiKey.trim()) {
      headers['Authorization'] = `Bearer ${config.apiKey.trim()}`;
    }
    const messages = [
      {
        role: 'system',
        content:
          request.systemPrompt.trim() ||
          'Tu es un tuteur socratique pour collégien. Guide étape par étape sans jamais donner la réponse finale.',
      },
      ...request.messages.map((m) => ({
        role: m.role === 'model' ? 'assistant' : 'user',
        content: flattenPartsToText(m.parts),
      })),
    ];

    const body: Record<string, unknown> = {
      model,
      messages,
      temperature: 0.4,
    };
    if (request.jsonMode || request.responseSchema) {
      body['response_format'] = { type: 'json_object' };
    }
    if (request.maxOutputTokens && request.maxOutputTokens > 0) {
      body['max_tokens'] = request.maxOutputTokens;
    }

    const res = await fetchImpl(target, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const detail = await readErrorMessage(res);
      return { ok: false, text: '', error: formatHttpError('openai_compatible', res.status, detail) };
    }
    if (!request.skipQuota) {
      incrementAiDailyUsage();
    }
    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const text = data.choices?.[0]?.message?.content?.trim() ?? '';
    return { ok: true, text };
  } catch (err) {
    return {
      ok: false,
      text: '',
      error:
        err instanceof Error
          ? err.message
          : 'Erreur réseau IA (vérifie ta connexion internet).',
    };
  }
}

/**
 * Extracts a JSON payload cleanly even if a model wraps it in markdown fences or preamble.
 */
export function extractJsonFromText(raw: string): unknown {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    throw new Error('Réponse IA vide.');
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    // Strip ```json ... ``` fences
    const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
    if (fenced?.[1]) {
      return JSON.parse(fenced[1].trim());
    }
    // Extract first outermost object or array
    const objStart = trimmed.indexOf('{');
    const objEnd = trimmed.lastIndexOf('}');
    if (objStart >= 0 && objEnd > objStart) {
      return JSON.parse(trimmed.slice(objStart, objEnd + 1));
    }
    const arrStart = trimmed.indexOf('[');
    const arrEnd = trimmed.lastIndexOf(']');
    if (arrStart >= 0 && arrEnd > arrStart) {
      return JSON.parse(trimmed.slice(arrStart, arrEnd + 1));
    }
    throw new Error('Impossible de lire le JSON renvoyé par le modèle.');
  }
}

export async function callAiStructured<T>(
  request: AiChatRequest,
  validator: (raw: unknown) => T | null,
  config: AiConfig,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<AiStructuredResponse<T>> {
  const res = await callAiChat({ ...request, jsonMode: true }, config, fetchImpl);
  if (!res.ok) {
    return { ok: false, rawText: res.text, error: res.error || 'Erreur IA' };
  }
  try {
    const parsed = extractJsonFromText(res.text);
    const validated = validator(parsed);
    if (validated === null) {
      return {
        ok: false,
        rawText: res.text,
        error: "La réponse structurée de l'IA n'a pas passé la validation pédagogique. Réessaie.",
      };
    }
    return { ok: true, data: validated, rawText: res.text };
  } catch (err) {
    return {
      ok: false,
      rawText: res.text,
      error:
        err instanceof Error
          ? `Format JSON invalide : ${err.message}`
          : 'Format JSON invalide renvoyé par le modèle.',
    };
  }
}

/**
 * Lists Gemini models accessible by the provided API key that support `generateContent`.
 */
export async function listGeminiModels(
  apiKey: string,
  endpoint = GEMINI_DEFAULT_ENDPOINT,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<{ ok: boolean; models: GeminiModelInfo[]; error?: string }> {
  const key = (apiKey || '').trim();
  if (!key) {
    return { ok: false, models: [], error: 'Saisis d’abord ta clé API Gemini.' };
  }
  const base = (endpoint || GEMINI_DEFAULT_ENDPOINT)
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/v1beta$/i, '')
    .replace(/\/v1$/i, '');
  try {
    const res = await fetchImpl(`${base}/v1beta/models?pageSize=100`, {
      method: 'GET',
      headers: { 'x-goog-api-key': key },
    });
    if (!res.ok) {
      const detail = await readErrorMessage(res);
      return { ok: false, models: [], error: formatHttpError('gemini', res.status, detail) };
    }
    const data = (await res.json()) as {
      models?: Array<{
        name?: string;
        displayName?: string;
        description?: string;
        supportedGenerationMethods?: string[];
      }>;
    };
    const list = (data.models ?? [])
      .filter((m) => {
        const methods = m.supportedGenerationMethods ?? [];
        const id = (m.name || '').replace(/^models\//i, '');
        return (
          methods.includes('generateContent') &&
          /gemini/i.test(id) &&
          !/embedding|imagen|veo|tts|aqa/i.test(id)
        );
      })
      .map((m) => ({
        id: (m.name || '').replace(/^models\//i, ''),
        displayName: m.displayName || (m.name || '').replace(/^models\//i, ''),
        description: m.description,
      }));
    return { ok: true, models: list };
  } catch (err) {
    return {
      ok: false,
      models: [],
      error: err instanceof Error ? err.message : 'Erreur réseau lors du chargement des modèles.',
    };
  }
}

/**
 * Lightweight 1-click connection test for SettingsView.
 */
export async function testAiConnection(
  config: AiConfig,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<AiTutorResponse> {
  if (config.provider === 'gemini') {
    return callAiChat(
      {
        systemPrompt: 'Réponds uniquement par "OK Cap 4e" sans autre texte.',
        messages: [{ role: 'user', parts: [{ text: 'Ping' }] }],
        skipQuota: true,
      },
      config,
      fetchImpl,
    );
  }
  return callAiChat(
    {
      systemPrompt: 'Réponds uniquement par "OK Cap 4e".',
      messages: [{ role: 'user', parts: [{ text: 'Ping' }] }],
      maxOutputTokens: 120,
      skipQuota: true,
    },
    config,
    fetchImpl,
  );
}

/**
 * Backwards-compatible single-turn optional opt-in connector (Gemini / OpenAI-compatible / Ollama).
 * Strictly refuses any network call unless `config.enabled === true` AND properly configured.
 */
export async function askOptionalAi(
  prompt: string,
  config: AiConfig,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<AiTutorResponse> {
  if (!config || config.enabled !== true || config.provider === 'none') {
    throw new Error(
      "Le connecteur IA optionnel est désactivé. Copie le prompt socratique local ou active l'option dans Réglages > IA avancée.",
    );
  }
  // Keep endpoint validation throwing synchronously/directly for invalid config contracts
  resolveValidatedEndpoint(config);

  return callAiChat(
    {
      systemPrompt:
        'Tu es un tuteur socratique pour collégien. Guide étape par étape sans jamais donner la réponse finale.',
      messages: [{ role: 'user', parts: [{ text: prompt }] }],
    },
    config,
    fetchImpl,
  );
}
