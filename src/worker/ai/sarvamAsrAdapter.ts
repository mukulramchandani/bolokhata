// src/worker/ai/sarvamAsrAdapter.ts
// Sarvam AI Saaras v3 Indic ASR escalation adapter seeded with shop keyterms

import type { SupportedLocale } from '@shared/contracts';
import type { AsrTranscriptionResult, IAsrProvider } from './interfaces';
import { stripMimeCodecParams } from './geminiAdapter';

const SARVAM_LANG_MAP: Record<SupportedLocale, string> = {
  'hi-IN': 'hi-IN',
  'en-IN': 'en-IN',
  'kn-IN': 'kn-IN',
  'ta-IN': 'ta-IN',
  'mr-IN': 'mr-IN',
  'gu-IN': 'gu-IN',
};

export class SarvamSaarasAsrAdapter implements IAsrProvider {
  readonly name = 'sarvam-saaras-v3' as const;

  constructor(private readonly apiKey?: string) {}

  async transcribe(params: {
    audioBytes: ArrayBuffer;
    mimeType: string;
    keyterms: string[];
    localeHint: SupportedLocale;
    timeoutMs: number;
  }): Promise<AsrTranscriptionResult | null> {
    if (!this.apiKey) return null;

    const startMs = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), params.timeoutMs);

    try {
      const cleanMime = stripMimeCodecParams(params.mimeType);
      const ext = cleanMime.includes('mp4') ? 'm4a' : cleanMime.includes('ogg') ? 'ogg' : 'webm';
      const blob = new Blob([params.audioBytes], { type: cleanMime });

      const form = new FormData();
      form.append('file', blob, `utterance.${ext}`);
      form.append('model', 'saaras:v3');
      form.append('mode', 'codemix');
      form.append('language_code', SARVAM_LANG_MAP[params.localeHint] ?? 'unknown');
      if (params.keyterms.length > 0) {
        form.append('prompt', `Shop terms: ${params.keyterms.slice(0, 25).join(', ')}`);
      }

      const res = await fetch('https://api.sarvam.ai/speech-to-text', {
        method: 'POST',
        headers: {
          'api-subscription-key': this.apiKey,
        },
        body: form,
        signal: controller.signal,
      });

      if (!res.ok) return null;
      const data = (await res.json()) as {
        transcript?: string;
        language_code?: string;
      };
      if (!data.transcript?.trim()) return null;

      const localeCandidate = (data.language_code ?? params.localeHint) as SupportedLocale;
      const detectedLocale: SupportedLocale =
        localeCandidate in SARVAM_LANG_MAP ? localeCandidate : params.localeHint;

      return {
        provider: this.name,
        transcript: data.transcript.trim(),
        detectedLocale,
        confidence: 0.91,
        latencyMs: Date.now() - startMs,
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
