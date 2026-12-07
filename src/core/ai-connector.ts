import type { AiConfig, SocraticPromptContext } from './types';

export interface AiTutorResponse {
  ok: boolean;
  text: string;
  error?: string;
}

export function createDefaultAiConfig(now = Date.now()): AiConfig {
  return {
    enabled: false,
    provider: 'none',
    endpoint: '',
    model: '',
    apiKey: '',
    updatedAt: now,
  };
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
  lines.push('Règles strictes de réponse (méthode socratique) :');
  lines.push('1. NE DONNE PAS la réponse finale ni la solution complète.');
  lines.push("2. Commence par valider ce qui est juste ou rassurer l'élève en une phrase courte.");
  lines.push("3. Donne un seul petit indice concret, puis pose UNE seule question simple pour l'aider à trouver l'étape suivante par lui-même.");
  lines.push('4. Utilise un langage clair, court et adapté à un collégien (pas de mur de texte).');

  return lines.join('\n');
}

/**
 * Optional opt-in BYOK (OpenAI-compatible) or local Ollama connector.
 * Strictly refuses any network call unless `config.enabled === true` AND an endpoint is configured.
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

  const endpoint = (config.endpoint || '').trim();
  if (!endpoint) {
    throw new Error("Aucune adresse d'API (endpoint) configurée.");
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(endpoint);
  } catch {
    throw new Error("L'URL du serveur IA est invalide.");
  }

  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('Protocole non autorisé pour le connecteur IA.');
  }

  const model = (config.model || '').trim() || (config.provider === 'ollama' ? 'llama3.2' : 'gpt-4o-mini');

  try {
    if (config.provider === 'ollama') {
      const target = endpoint.endsWith('/api/generate') || endpoint.endsWith('/api/chat')
        ? endpoint
        : `${endpoint.replace(/\/+$/, '')}/api/generate`;
      const res = await fetchImpl(target, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, prompt, stream: false }),
      });
      if (!res.ok) {
        return { ok: false, text: '', error: `Erreur Ollama (${res.status})` };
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
      : `${endpoint.replace(/\/+$/, '')}/v1/chat/completions`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (config.apiKey && config.apiKey.trim()) {
      headers['Authorization'] = `Bearer ${config.apiKey.trim()}`;
    }
    const res = await fetchImpl(target, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: 'Tu es un tuteur socratique pour collégien. Guide étape par étape sans jamais donner la réponse finale.' },
          { role: 'user', content: prompt },
        ],
        temperature: 0.4,
      }),
    });
    if (!res.ok) {
      return { ok: false, text: '', error: `Erreur API (${res.status})` };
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
      error: err instanceof Error ? err.message : 'Erreur réseau IA',
    };
  }
}
