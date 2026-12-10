import type { LanguageCode } from './types';
import { DEFAULT_LANG_TAGS } from './speech';

/**
 * Dual-mode browser microphone capture for Cap 4e:
 * 1. Native audio recording via MediaRecorder -> base64 inlineAudio for Gemini multimodal
 *    (lets Gemini hear real pronunciation, accent & intonation in EN / ES / FR!).
 * 2. Web Speech Recognition fallback for instant local dictation into any text box.
 */

export interface VoiceCaptureCapabilities {
  canRecordAudio: boolean;
  canRecognizeSpeech: boolean;
  preferredMimeType: string;
}

export interface RecordedAudioClip {
  mimeType: string;
  base64Data: string;
  durationSec: number;
}

export interface AudioRecorderController {
  stop: () => Promise<RecordedAudioClip>;
  cancel: () => void;
}

export interface SpeechDictationController {
  stop: () => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript?: string;
}

interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  0?: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results?: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

const CANDIDATE_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
];

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function pickSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return 'audio/webm';
  if (typeof MediaRecorder.isTypeSupported !== 'function') return 'audio/webm';
  for (const mime of CANDIDATE_MIME_TYPES) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // ignore
    }
  }
  return 'audio/webm';
}

export function getVoiceCaptureCapabilities(): VoiceCaptureCapabilities {
  const canRecordAudio = Boolean(
    typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function' &&
      typeof MediaRecorder !== 'undefined',
  );
  const canRecognizeSpeech = Boolean(getSpeechRecognitionCtor());
  return {
    canRecordAudio,
    canRecognizeSpeech,
    preferredMimeType: pickSupportedAudioMimeType(),
  };
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let bin = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    bin += String.fromCharCode(...slice);
  }
  return typeof btoa === 'function'
    ? btoa(bin)
    : Buffer.from(bytes).toString('base64');
}

function normalizeGeminiAudioMime(rawMime: string): string {
  const base = (rawMime || 'audio/webm').split(';')[0]?.trim().toLowerCase() || 'audio/webm';
  if (base === 'audio/mp4' || base === 'audio/m4a' || base === 'audio/x-m4a') return 'audio/mp4';
  if (base === 'audio/ogg') return 'audio/ogg';
  if (base === 'audio/wav' || base === 'audio/wave') return 'audio/wav';
  return 'audio/webm';
}

/**
 * Starts recording from the device microphone using MediaRecorder.
 * Automatically stops after `maxDurationSec` (default 45s) to keep payloads fast & compact.
 */
export async function startAudioRecording(opts?: {
  maxDurationSec?: number;
  onAutoStop?: (clip: RecordedAudioClip) => void;
  onError?: (message: string) => void;
}): Promise<AudioRecorderController> {
  const caps = getVoiceCaptureCapabilities();
  if (!caps.canRecordAudio) {
    throw new Error("L'enregistrement micro n'est pas supporté sur ce navigateur.");
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      throw new Error('Accès au micro refusé. Autorise le micro dans ton navigateur pour parler.');
    }
    if (name === 'NotFoundError') {
      throw new Error('Aucun micro détecté sur cet appareil.');
    }
    throw new Error("Impossible d'accéder au micro sur cet appareil.");
  }

  const mimeType = caps.preferredMimeType;
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  const chunks: BlobPart[] = [];
  const startedAt = Date.now();
  let stopped = false;
  let canceled = false;
  let autoTimer: number | null = null;
  let resolveStop: ((clip: RecordedAudioClip) => void) | null = null;
  let rejectStop: ((err: Error) => void) | null = null;

  const cleanupStream = () => {
    if (autoTimer !== null) {
      window.clearTimeout(autoTimer);
      autoTimer = null;
    }
    for (const track of stream.getTracks()) {
      try {
        track.stop();
      } catch {
        // ignore
      }
    }
  };

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      chunks.push(ev.data);
    }
  };

  recorder.onstop = async () => {
    cleanupStream();
    if (canceled) return;
    try {
      const actualMime = normalizeGeminiAudioMime(recorder.mimeType || mimeType);
      const blob = new Blob(chunks, { type: actualMime });
      const buffer = await blob.arrayBuffer();
      const base64Data = arrayBufferToBase64(buffer);
      const durationSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
      const clip: RecordedAudioClip = {
        mimeType: actualMime,
        base64Data,
        durationSec,
      };
      if (resolveStop) {
        resolveStop(clip);
        resolveStop = null;
        rejectStop = null;
      } else {
        opts?.onAutoStop?.(clip);
      }
    } catch {
      const err = new Error("Impossible de préparer l'enregistrement audio.");
      if (rejectStop) {
        rejectStop(err);
        resolveStop = null;
        rejectStop = null;
      } else {
        opts?.onError?.(err.message);
      }
    }
  };

  recorder.onerror = () => {
    cleanupStream();
    const err = new Error("Erreur pendant l'enregistrement micro.");
    if (rejectStop) {
      rejectStop(err);
      resolveStop = null;
      rejectStop = null;
    } else {
      opts?.onError?.(err.message);
    }
  };

  recorder.start(250);

  const maxSec = Math.max(5, Math.min(90, opts?.maxDurationSec ?? 45));
  autoTimer = window.setTimeout(() => {
    if (!stopped && recorder.state !== 'inactive') {
      stopped = true;
      try {
        recorder.stop();
      } catch {
        cleanupStream();
      }
    }
  }, maxSec * 1000);

  return {
    stop: () =>
      new Promise<RecordedAudioClip>((resolve, reject) => {
        if (canceled) {
          reject(new Error('Enregistrement annulé.'));
          return;
        }
        if (stopped || recorder.state === 'inactive') {
          reject(new Error('Enregistrement déjà arrêté.'));
          return;
        }
        stopped = true;
        resolveStop = resolve;
        rejectStop = reject;
        try {
          recorder.stop();
        } catch (err) {
          cleanupStream();
          reject(err instanceof Error ? err : new Error("Arrêt de l'enregistrement impossible."));
        }
      }),
    cancel: () => {
      canceled = true;
      stopped = true;
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // ignore
        }
      }
      cleanupStream();
    },
  };
}

/**
 * Starts live speech-to-text dictation using Web Speech Recognition (fallback / quick voice input).
 */
export function startSpeechDictation(
  lang: LanguageCode,
  callbacks: {
    onTranscript: (text: string, isFinal: boolean) => void;
    onError?: (message: string) => void;
    onEnd?: () => void;
  },
): SpeechDictationController {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    callbacks.onError?.('La dictée vocale navigateur est indisponible sur cet appareil.');
    return { stop: () => {} };
  }

  const recognition = new Ctor();
  recognition.lang = DEFAULT_LANG_TAGS[lang] || 'fr-FR';
  recognition.interimResults = true;
  recognition.continuous = false;

  recognition.onresult = (ev) => {
    const results = ev.results;
    if (!results) return;
    let combined = '';
    let isFinal = false;
    for (let i = 0; i < results.length; i += 1) {
      const r = results[i];
      const txt = r?.[0]?.transcript ?? '';
      if (txt) combined += (combined ? ' ' : '') + txt.trim();
      if (r?.isFinal) isFinal = true;
    }
    if (combined.trim()) {
      callbacks.onTranscript(combined.trim(), isFinal);
    }
  };

  recognition.onerror = (ev) => {
    const code = ev?.error || '';
    if (code === 'not-allowed' || code === 'service-not-allowed') {
      callbacks.onError?.('Accès au micro refusé. Autorise le micro dans ton navigateur.');
    } else if (code === 'no-speech') {
      callbacks.onError?.('Aucune voix détectée. Parle plus près du micro.');
    } else if (code !== 'aborted') {
      callbacks.onError?.(`Erreur reconnaissance vocale (${code || 'inconnue'}).`);
    }
  };

  recognition.onend = () => {
    callbacks.onEnd?.();
  };

  try {
    recognition.start();
  } catch {
    callbacks.onError?.('Impossible de démarrer la dictée vocale.');
  }

  return {
    stop: () => {
      try {
        recognition.stop();
      } catch {
        // ignore
      }
    },
  };
}
