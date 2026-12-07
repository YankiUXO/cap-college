import type { LanguageCode } from './types';

/**
 * Local-first Web Speech API wrapper with deterministic voice ranking,
 * injectable test/atelier provider, and always-available transcript/IPA fallback.
 */

export const FALLBACK_MESSAGE =
  'Synthèse vocale locale indisponible pour cette langue sur cet appareil';

export const DEFAULT_LANG_TAGS: Readonly<Record<LanguageCode, string>> = Object.freeze({
  en: 'en-GB',
  es: 'es-ES',
  fr: 'fr-FR',
});

export interface SpeechVoiceLike {
  readonly name: string;
  readonly lang: string;
  readonly voiceURI: string;
  readonly localService?: boolean;
  readonly default?: boolean;
}

export interface SpeechUtteranceLike {
  text: string;
  lang: string;
  rate: number;
  pitch: number;
  voice: SpeechVoiceLike | null;
  onend: ((event: unknown) => void) | null;
  onerror: ((event: unknown) => void) | null;
}

export interface SpeechProvider {
  isSupported(): boolean;
  getVoices(): readonly SpeechVoiceLike[];
  speak(utterance: SpeechUtteranceLike): void;
  cancel(): void;
  createUtterance(text: string): SpeechUtteranceLike;
  onVoicesChanged?(cb: () => void): () => void;
}

export interface SpeakOptions {
  rate?: number;
  pitch?: number;
  voiceURI?: string;
  transcript?: string;
  ipa?: string;
  provider?: SpeechProvider | null;
  onEnd?: (event: unknown) => void;
  onError?: (result: SpeakResult) => void;
}

export interface SpeakResult {
  spoken: boolean;
  supported: boolean;
  fallback: boolean;
  fallbackMessage: string;
  transcript: string;
  ipa: string;
  lang: string;
  rate: number;
  pitch: number;
  voice: SpeechVoiceLike | null;
  reason?: string;
}

export interface SpeechStatus {
  supported: boolean;
  hasVoice: boolean;
  voiceCount: number;
  fallbackMessage: string;
}

interface BrowserSynthLike {
  getVoices?: () => readonly SpeechVoiceLike[];
  speak?: (utterance: SpeechUtteranceLike) => void;
  cancel?: () => void;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
  onvoiceschanged?: (() => void) | null;
}

type BrowserUtteranceCtor = new (text: string) => SpeechUtteranceLike;

let activeProvider: SpeechProvider | null = null;
let cachedVoices: SpeechVoiceLike[] = [];
let boundSynth: BrowserSynthLike | null = null;
let boundProviderUnsub: (() => void) | null = null;
let voicesLoaded = false;
const voiceListeners = new Set<(voices: SpeechVoiceLike[]) => void>();

function getBrowserSynth(): BrowserSynthLike | null {
  if (typeof globalThis === 'undefined') return null;
  try {
    const g = globalThis as unknown as {
      speechSynthesis?: BrowserSynthLike;
      window?: { speechSynthesis?: BrowserSynthLike };
    };
    if (g.speechSynthesis) {
      return g.speechSynthesis;
    }
  } catch {
    // Ignore restricted or throwing speechSynthesis getter
  }
  try {
    const g = globalThis as unknown as {
      window?: { speechSynthesis?: BrowserSynthLike };
    };
    if (g.window?.speechSynthesis) {
      return g.window.speechSynthesis;
    }
  } catch {
    // Ignore restricted or throwing window.speechSynthesis getter
  }
  return null;
}

function getBrowserUtteranceCtor(): BrowserUtteranceCtor | null {
  if (typeof globalThis === 'undefined') return null;
  try {
    const g = globalThis as unknown as {
      SpeechSynthesisUtterance?: unknown;
    };
    if (typeof g.SpeechSynthesisUtterance === 'function') {
      return g.SpeechSynthesisUtterance as BrowserUtteranceCtor;
    }
  } catch {
    // Ignore restricted or throwing getter
  }
  try {
    const g = globalThis as unknown as {
      window?: { SpeechSynthesisUtterance?: unknown };
    };
    if (typeof g.window?.SpeechSynthesisUtterance === 'function') {
      return g.window.SpeechSynthesisUtterance as BrowserUtteranceCtor;
    }
  } catch {
    // Ignore restricted or throwing getter
  }
  return null;
}

function detachBrowserVoiceListener(synth: BrowserSynthLike | null): void {
  if (!synth) return;
  try {
    if (typeof synth.removeEventListener === 'function') {
      synth.removeEventListener('voiceschanged', handleVoicesChanged);
    }
    if (synth.onvoiceschanged === handleVoicesChanged) {
      synth.onvoiceschanged = null;
    }
  } catch {
    // Ignore cleanup errors
  }
}

function detachProviderVoiceListener(): void {
  if (!boundProviderUnsub) return;
  try {
    boundProviderUnsub();
  } catch {
    // Ignore cleanup errors
  }
  boundProviderUnsub = null;
}

function handleVoicesChanged(): void {
  refreshVoices();
  voiceListeners.forEach((cb) => {
    try {
      cb(cachedVoices.slice());
    } catch {
      // Ignore listener errors
    }
  });
}

function ensureBrowserVoiceListener(synth: BrowserSynthLike | null): void {
  if (!synth) {
    if (boundSynth) {
      detachBrowserVoiceListener(boundSynth);
      boundSynth = null;
      cachedVoices = [];
      voicesLoaded = false;
    }
    return;
  }
  if (boundSynth === synth) return;
  if (boundSynth) {
    detachBrowserVoiceListener(boundSynth);
    cachedVoices = [];
    voicesLoaded = false;
  }
  boundSynth = synth;
  try {
    if (typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', handleVoicesChanged);
    } else {
      synth.onvoiceschanged = handleVoicesChanged;
    }
  } catch {
    // Ignore listener attachment errors in restricted environments
  }
}

function ensureActiveProviderListener(): void {
  if (activeProvider) {
    if (!boundProviderUnsub && typeof activeProvider.onVoicesChanged === 'function') {
      try {
        boundProviderUnsub = activeProvider.onVoicesChanged(handleVoicesChanged);
      } catch {
        boundProviderUnsub = null;
      }
    }
    return;
  }
  ensureBrowserVoiceListener(getBrowserSynth());
}

function matchesPrimaryLang(vl: string, primary: string): boolean {
  return Boolean(primary) && (vl === primary || vl.startsWith(`${primary}-`));
}

function clampUnitScale(value: unknown, fallback = 1.0): number {
  if (
    value === null ||
    value === undefined ||
    typeof value === 'boolean' ||
    typeof value === 'symbol' ||
    typeof value === 'object' ||
    (typeof value === 'string' && value.trim() === '')
  ) {
    return fallback;
  }
  const num = Number(value);
  return Number.isFinite(num) ? Math.max(0.5, Math.min(2.0, num)) : fallback;
}

function resolveLangTag(lang: string | undefined): string {
  const rawLang = typeof lang === 'string' ? lang.trim() : '';
  const lowerLang = rawLang.toLowerCase();
  if (Object.hasOwn(DEFAULT_LANG_TAGS, lowerLang)) {
    return DEFAULT_LANG_TAGS[lowerLang as LanguageCode];
  }
  return rawLang || 'en-GB';
}

function extractErrorReason(ev: unknown): string {
  if (ev && typeof ev === 'object' && 'error' in ev) {
    const errVal = (ev as { error?: unknown }).error;
    if (typeof errVal === 'string' && errVal.trim()) {
      return errVal.trim();
    }
  }
  return 'synthesis-failed';
}

function readProviderVoices(provider: SpeechProvider): SpeechVoiceLike[] {
  try {
    const list = provider.getVoices();
    return Array.isArray(list) ? list.filter((v): v is SpeechVoiceLike => Boolean(v)) : [];
  } catch {
    return [];
  }
}

function readBrowserVoices(): SpeechVoiceLike[] {
  const synth = getBrowserSynth();
  if (!synth || typeof synth.getVoices !== 'function') {
    return [];
  }
  try {
    const list = synth.getVoices();
    return Array.isArray(list) ? list.filter((v): v is SpeechVoiceLike => Boolean(v)) : [];
  } catch {
    return [];
  }
}

/**
 * Exact V9 voice ranking heuristic:
 * exact region tag (+100), preferred regional variant (+50/+30/+10),
 * localService (+5), quality voice name (+2), default voice (+1).
 */
export function scoreVoice(
  voice: SpeechVoiceLike,
  rawLower: string,
  primary: string
): number {
  const vl = String(voice.lang || '').toLowerCase().replace(/_/g, '-');
  let score = 0;

  if (rawLower.includes('-') && vl === rawLower) {
    score += 100;
  }

  if (primary === 'en') {
    if (vl === 'en-gb') score += 50;
    else if (vl === 'en-us') score += 30;
    else if (matchesPrimaryLang(vl, 'en')) score += 10;
  } else if (primary === 'es') {
    if (vl === 'es-es') score += 50;
    else if (vl === 'es-mx' || vl === 'es-419') score += 30;
    else if (matchesPrimaryLang(vl, 'es')) score += 10;
  } else if (primary === 'fr') {
    if (vl === 'fr-fr') score += 50;
    else if (matchesPrimaryLang(vl, 'fr')) score += 10;
  } else if (matchesPrimaryLang(vl, primary)) {
    score += 10;
  }

  if (voice.localService === true) score += 5;
  if (
    /natural|neural|google|samantha|daniel|thomas|monica|jorge|serena/i.test(
      String(voice.name || '')
    )
  ) {
    score += 2;
  }
  if (voice.default === true) score += 1;

  return score;
}

/**
 * Inject a custom SpeechProvider (or pass null to restore the browser Web Speech API).
 */
export function setSpeechProvider(provider: SpeechProvider | null): void {
  detachBrowserVoiceListener(boundSynth);
  detachProviderVoiceListener();
  boundSynth = null;
  activeProvider = provider;
  cachedVoices = [];
  voicesLoaded = false;
  if (voiceListeners.size > 0) {
    ensureActiveProviderListener();
  }
}

export function getSpeechProvider(): SpeechProvider | null {
  return activeProvider;
}

/**
 * Check whether local Web Speech synthesis is available for the given or active provider.
 */
export function isSpeechSupported(provider?: SpeechProvider | null): boolean {
  const target = provider !== undefined ? provider : activeProvider;
  if (target) {
    try {
      return Boolean(target.isSupported());
    } catch {
      return false;
    }
  }
  return Boolean(getBrowserSynth() && getBrowserUtteranceCtor());
}

/**
 * Refresh speech synthesis voices from the given or active provider.
 */
export function refreshVoices(provider?: SpeechProvider | null): SpeechVoiceLike[] {
  if (provider !== undefined && provider !== activeProvider) {
    return provider ? readProviderVoices(provider) : readBrowserVoices();
  }

  if (activeProvider) {
    ensureActiveProviderListener();
    cachedVoices = readProviderVoices(activeProvider);
    voicesLoaded = cachedVoices.length > 0;
    return cachedVoices.slice();
  }

  const synth = getBrowserSynth();
  ensureBrowserVoiceListener(synth);
  cachedVoices = readBrowserVoices();
  voicesLoaded = cachedVoices.length > 0;
  return cachedVoices.slice();
}

/**
 * Clear cached voice list and listener bindings (useful for tests and resets).
 */
export function resetSpeechCache(): void {
  detachBrowserVoiceListener(boundSynth);
  detachProviderVoiceListener();
  cachedVoices = [];
  boundSynth = null;
  voicesLoaded = false;
  voiceListeners.clear();
}

/**
 * Subscribe to voice list updates; returns an unsubscribe function.
 */
export function onVoicesChanged(
  cb: (voices: SpeechVoiceLike[]) => void,
  provider?: SpeechProvider | null
): () => void {
  if (typeof cb !== 'function') return () => {};
  if (provider !== undefined && provider !== activeProvider) {
    if (provider === null) {
      const synth = getBrowserSynth();
      if (!synth) return () => {};
      const listener = () => {
        try {
          cb(readBrowserVoices());
        } catch {
          // Ignore listener errors
        }
      };
      try {
        if (typeof synth.addEventListener === 'function') {
          synth.addEventListener('voiceschanged', listener);
          return () => {
            try {
              synth.removeEventListener?.('voiceschanged', listener);
            } catch {
              // Ignore cleanup errors
            }
          };
        }
        let active = true;
        const prev = synth.onvoiceschanged;
        const wrapped = () => {
          try {
            prev?.();
          } catch {
            // Ignore previous handler error
          }
          if (active) {
            listener();
          }
        };
        synth.onvoiceschanged = wrapped;
        return () => {
          active = false;
          try {
            if (synth.onvoiceschanged === wrapped) {
              synth.onvoiceschanged = prev ?? null;
            }
          } catch {
            // Ignore cleanup errors
          }
        };
      } catch {
        return () => {};
      }
    }
    if (typeof provider.onVoicesChanged !== 'function') {
      return () => {};
    }
    try {
      return provider.onVoicesChanged(() => {
        try {
          cb(readProviderVoices(provider));
        } catch {
          // Ignore listener errors
        }
      });
    } catch {
      return () => {};
    }
  }
  voiceListeners.add(cb);
  ensureActiveProviderListener();
  return () => {
    voiceListeners.delete(cb);
  };
}

function filterAndRankVoices(
  allVoices: readonly SpeechVoiceLike[],
  langPrefix: string
): SpeechVoiceLike[] {
  const rawLower =
    typeof langPrefix === 'string' ? langPrefix.trim().toLowerCase().replace(/_/g, '-') : '';
  if (!rawLower) return allVoices.slice();
  const primary = rawLower.split('-')[0] ?? '';

  const matching = allVoices.filter((v) => {
    const vl = String(v?.lang || '').toLowerCase().replace(/_/g, '-');
    return matchesPrimaryLang(vl, primary);
  });

  return matching.slice().sort((a, b) => {
    const diff = scoreVoice(b, rawLower, primary) - scoreVoice(a, rawLower, primary);
    if (diff !== 0) return diff;
    return String(a.name || '').localeCompare(String(b.name || ''));
  });
}

function getAllVoicesForTarget(provider?: SpeechProvider | null): SpeechVoiceLike[] {
  if (provider !== undefined && provider !== activeProvider) {
    return provider ? readProviderVoices(provider) : readBrowserVoices();
  }
  ensureActiveProviderListener();
  if (!voicesLoaded || cachedVoices.length === 0) {
    refreshVoices();
  }
  return cachedVoices.slice();
}

/**
 * Return available voices matching a language prefix (e.g. 'en', 'en-GB', 'es', 'fr'),
 * sorted by locale preference (en-GB > en-US > en*, es-ES > es-MX > es*, fr-FR > fr*).
 * Never throws; returns [] when unsupported or empty.
 */
export function getVoicesForLang(
  langPrefix = '',
  provider?: SpeechProvider | null
): SpeechVoiceLike[] {
  if (!isSpeechSupported(provider)) return [];
  const allVoices = getAllVoicesForTarget(provider);
  return filterAndRankVoices(allVoices, langPrefix);
}

/**
 * Report speech synthesis availability and French fallback message for a given language.
 */
export function getSpeechStatus(
  langPrefix = 'en',
  provider?: SpeechProvider | null
): SpeechStatus {
  const supported = isSpeechSupported(provider);
  const voices = supported ? getVoicesForLang(langPrefix, provider) : [];
  const hasVoice = supported && voices.length > 0;
  return {
    supported,
    hasVoice,
    voiceCount: voices.length,
    fallbackMessage: hasVoice ? '' : FALLBACK_MESSAGE,
  };
}

/**
 * Cancel any queued or in-progress speech synthesis utterance safely.
 */
export function stopSpeech(provider?: SpeechProvider | null): void {
  const target = provider !== undefined ? provider : activeProvider;
  if (target) {
    try {
      target.cancel();
    } catch {
      // Never throw on cancel failure
    }
    return;
  }
  const synth = getBrowserSynth();
  if (!synth || typeof synth.cancel !== 'function') return;
  try {
    synth.cancel();
  } catch {
    // Never throw on cancel failure
  }
}

/**
 * Speak text locally using Web Speech API (or injected SpeechProvider) with
 * graceful non-throwing fallback always exposing transcript and IPA.
 */
export function speakText(
  text: string,
  lang = 'en-GB',
  options: SpeakOptions = {}
): SpeakResult {
  const opts = options && typeof options === 'object' ? options : {};
  const cleaned = typeof text === 'string' ? text.trim() : '';
  const transcript =
    typeof opts.transcript === 'string' && opts.transcript.trim()
      ? opts.transcript.trim()
      : cleaned;
  const ipa = typeof opts.ipa === 'string' ? opts.ipa : '';
  const defaultLang = resolveLangTag(lang);
  const clampedRate = clampUnitScale(opts.rate, 1.0);
  const clampedPitch = clampUnitScale(opts.pitch, 1.0);
  const targetProvider = opts.provider !== undefined ? opts.provider : activeProvider;
  const supported = isSpeechSupported(targetProvider);

  if (!cleaned) {
    const res: SpeakResult = {
      spoken: false,
      supported,
      fallback: true,
      fallbackMessage: FALLBACK_MESSAGE,
      transcript,
      ipa,
      lang: defaultLang,
      rate: clampedRate,
      pitch: clampedPitch,
      voice: null,
      reason: 'empty',
    };
    try {
      opts.onError?.(res);
    } catch {
      // Ignore callback error
    }
    return res;
  }

  if (!supported) {
    const res: SpeakResult = {
      spoken: false,
      supported: false,
      fallback: true,
      fallbackMessage: FALLBACK_MESSAGE,
      transcript,
      ipa,
      lang: defaultLang,
      rate: clampedRate,
      pitch: clampedPitch,
      voice: null,
      reason: 'unsupported',
    };
    try {
      opts.onError?.(res);
    } catch {
      // Ignore callback error
    }
    return res;
  }

  const allVoices = getAllVoicesForTarget(targetProvider);
  const voiceFilterLang = typeof lang === 'string' && lang.trim() ? lang : defaultLang;
  const voices = filterAndRankVoices(allVoices, voiceFilterLang);

  let selectedVoice: SpeechVoiceLike | null = null;
  const targetVoiceURI = typeof opts.voiceURI === 'string' ? opts.voiceURI : '';
  if (targetVoiceURI) {
    selectedVoice =
      voices.find((v) => v.voiceURI === targetVoiceURI) ??
      allVoices.find((v) => v.voiceURI === targetVoiceURI) ??
      null;
  }
  if (!selectedVoice && voices.length > 0) {
    selectedVoice = voices[0] ?? null;
  }

  const resolvedLang = selectedVoice?.lang || defaultLang;

  stopSpeech(targetProvider);

  let syncErr: SpeakResult | null = null;

  try {
    let utterance: SpeechUtteranceLike;
    if (targetProvider) {
      utterance = targetProvider.createUtterance(cleaned);
    } else {
      const UtteranceCtor = getBrowserUtteranceCtor();
      if (!UtteranceCtor) {
        const res: SpeakResult = {
          spoken: false,
          supported: false,
          fallback: true,
          fallbackMessage: FALLBACK_MESSAGE,
          transcript,
          ipa,
          lang: resolvedLang,
          rate: clampedRate,
          pitch: clampedPitch,
          voice: null,
          reason: 'unsupported',
        };
        try {
          opts.onError?.(res);
        } catch {
          // Ignore callback error
        }
        return res;
      }
      utterance = new UtteranceCtor(cleaned);
    }

    utterance.lang = resolvedLang;
    utterance.rate = clampedRate;
    utterance.pitch = clampedPitch;
    if (selectedVoice) {
      utterance.voice = selectedVoice;
    }

    utterance.onend = (ev: unknown) => {
      try {
        opts.onEnd?.(ev);
      } catch {
        // Ignore callback error
      }
    };

    utterance.onerror = (ev: unknown) => {
      const reason = extractErrorReason(ev);
      const errRes: SpeakResult = {
        spoken: false,
        supported: true,
        fallback: true,
        fallbackMessage: FALLBACK_MESSAGE,
        transcript,
        ipa,
        lang: utterance.lang || resolvedLang,
        rate: utterance.rate,
        pitch: utterance.pitch,
        voice: selectedVoice,
        reason,
      };
      syncErr = errRes;
      try {
        opts.onError?.(errRes);
      } catch {
        // Ignore callback error
      }
    };

    if (targetProvider) {
      targetProvider.speak(utterance);
    } else {
      const synth = getBrowserSynth();
      if (!synth || typeof synth.speak !== 'function') {
        throw new Error('speechSynthesis.speak unavailable');
      }
      synth.speak(utterance);
    }

    if (syncErr) {
      return syncErr;
    }

    const fallback = !selectedVoice;
    return {
      spoken: true,
      supported: true,
      fallback,
      fallbackMessage: fallback ? FALLBACK_MESSAGE : '',
      transcript,
      ipa,
      lang: utterance.lang || resolvedLang,
      rate: utterance.rate,
      pitch: utterance.pitch,
      voice: selectedVoice,
    };
  } catch {
    if (syncErr) {
      return syncErr;
    }
    const errRes: SpeakResult = {
      spoken: false,
      supported: true,
      fallback: true,
      fallbackMessage: FALLBACK_MESSAGE,
      transcript,
      ipa,
      lang: resolvedLang,
      rate: clampedRate,
      pitch: clampedPitch,
      voice: selectedVoice,
      reason: 'synthesis-failed',
    };
    try {
      opts.onError?.(errRes);
    } catch {
      // Ignore callback error
    }
    return errRes;
  }
}
