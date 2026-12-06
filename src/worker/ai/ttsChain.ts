// src/worker/ai/ttsChain.ts
// 3-Tier Resilient TTS Chain: GCP Chirp 3 HD -> Sarvam Bulbul v2 / Gemini TTS -> Client WebSpeech

import type { SupportedLocale, TtsResponsePayload } from '@shared/contracts';
import type { ITtsProvider } from './interfaces';
import { getGcpAccessToken } from './gcpAuth';

const CHIRP3_VOICE_MAP: Record<SupportedLocale, string> = {
  'hi-IN': 'hi-IN-Chirp3-HD-Aoede',
  'kn-IN': 'kn-IN-Chirp3-HD-Aoede',
  'ta-IN': 'ta-IN-Chirp3-HD-Aoede',
  'mr-IN': 'mr-IN-Chirp3-HD-Aoede',
  'gu-IN': 'gu-IN-Chirp3-HD-Aoede',
  'en-IN': 'en-IN-Chirp3-HD-Aoede',
};

// In-memory isolate cache for static recurring confirmations (saves ~35% TTS spend)
const staticPhraseAudioCache = new Map<string, { audioBase64: string; mimeType: 'audio/mpeg' | 'audio/wav'; provider: TtsResponsePayload['provider'] }>();

const STATIC_CACHEABLE_PREFIXES = [
  'shoor zyada hai',
  'cash mila ya udhaar',
  'samajh nahi aaya',
];

function isCacheableStaticPhrase(text: string): boolean {
  const lower = text.trim().toLowerCase();
  return STATIC_CACHEABLE_PREFIXES.some((p) => lower.includes(p)) || text.length <= 45;
}

/**
 * Wraps raw 16-bit signed linear PCM (24kHz, mono) returned by Gemini TTS
 * in a valid 44-byte RIFF/WAV header so mobile browsers can play it cleanly.
 */
export function wrapPcm24kMonoInWavBase64(pcmBase64: string): string {
  const pcmBuf = Buffer.from(pcmBase64, 'base64');
  const header = Buffer.alloc(44);
  const sampleRate = 24000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);

  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcmBuf.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcmBuf.length, 40);

  return Buffer.concat([header, pcmBuf]).toString('base64');
}

function clampSpokenWords(text: string, maxWords: number = 15): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return words.join(' ');
  return words.slice(0, maxWords).join(' ');
}

export class ResilientTtsChain implements ITtsProvider {
  constructor(
    private readonly config: {
      gcpVertexServiceAccountJson?: string;
      gcpSpeechServiceAccountJson?: string;
      gcpTtsApiKey?: string;
      sarvamApiKey?: string;
      geminiApiKey?: string;
    }
  ) {}

  private async callGcpChirp3Tts(
    text: string,
    locale: SupportedLocale,
    timeoutMs: number
  ): Promise<string | null> {
    if (!this.config.gcpSpeechServiceAccountJson && !this.config.gcpTtsApiKey) {
      return null;
    }

    let timer: ReturnType<typeof setTimeout> | null = null;

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      let url = 'https://texttospeech.googleapis.com/v1/text:synthesize';

      // Prefer static API key first (zero WIF OAuth latency) before falling back to service account token
      if (this.config.gcpTtsApiKey) {
        url += `?key=${encodeURIComponent(this.config.gcpTtsApiKey)}`;
      } else if (this.config.gcpSpeechServiceAccountJson) {
        const { accessToken } = await getGcpAccessToken(this.config.gcpSpeechServiceAccountJson);
        headers['Authorization'] = `Bearer ${accessToken}`;
      }

      const controller = new AbortController();
      timer = setTimeout(() => controller.abort(), timeoutMs);

      const voiceName = CHIRP3_VOICE_MAP[locale] ?? 'hi-IN-Chirp3-HD-Aoede';
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          input: { text },
          voice: { languageCode: locale, name: voiceName },
          audioConfig: {
            audioEncoding: 'MP3',
            speakingRate: 1.03,
            sampleRateHertz: 24000,
          },
        }),
        signal: controller.signal,
      });

      if (!res.ok) return null;
      const data = (await res.json()) as { audioContent?: string };
      return data.audioContent ?? null;
    } catch {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async callSarvamBulbulTts(
    text: string,
    locale: SupportedLocale,
    timeoutMs: number
  ): Promise<string | null> {
    if (!this.config.sarvamApiKey || locale === 'en-IN') return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch('https://api.sarvam.ai/text-to-speech', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'api-subscription-key': this.config.sarvamApiKey,
        },
        body: JSON.stringify({
          inputs: [text],
          target_language_code: locale,
          speaker: 'anushka',
          model: 'bulbul:v2',
          speech_sample_rate: 16000,
          enable_preprocessing: true,
        }),
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { audios?: string[] };
      return data.audios?.[0] ?? null;
    } catch {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async callGeminiTts(
    text: string,
    locale: SupportedLocale,
    timeoutMs: number
  ): Promise<string | null> {
    const vertexSaJson =
      this.config.gcpVertexServiceAccountJson || this.config.gcpSpeechServiceAccountJson;
    if (!vertexSaJson && !this.config.geminiApiKey) return null;

    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      let url: string;

      if (vertexSaJson) {
        const { accessToken, projectId } = await getGcpAccessToken(vertexSaJson);
        if (!projectId) return null;
        url = `https://aiplatform.googleapis.com/v1/projects/${projectId}/locations/global/publishers/google/models/gemini-2.5-flash-tts:generateContent`;
        headers['Authorization'] = `Bearer ${accessToken}`;
      } else {
        url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${encodeURIComponent(
          this.config.geminiApiKey!
        )}`;
      }

      const controller = new AbortController();
      timer = setTimeout(() => controller.abort(), timeoutMs);

      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text }] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              languageCode: locale,
              voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } },
            },
          },
        }),
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }>;
          };
        }>;
      };
      const inline = data.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      if (!inline?.data) return null;
      if (inline.mimeType?.includes('pcm') || inline.mimeType?.includes('L16')) {
        return wrapPcm24kMonoInWavBase64(inline.data);
      }
      return inline.data;
    } catch {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async synthesize(params: {
    text: string;
    locale: SupportedLocale;
    suppressAudio: boolean;
    maxWords?: number;
  }): Promise<{ payload: TtsResponsePayload; latencyMs: number }> {
    const startMs = Date.now();
    const spokenText = clampSpokenWords(params.text || 'Done!', params.maxWords ?? 15);

    if (params.suppressAudio) {
      return {
        payload: {
          mode: 'SUPPRESSED_OFFLINE_REPLAY',
          provider: 'client-webspeech',
          locale: params.locale,
          spokenText,
        },
        latencyMs: Date.now() - startMs,
      };
    }

    const cacheKey = `${params.locale}:${spokenText}`;
    const cached = staticPhraseAudioCache.get(cacheKey);
    if (cached) {
      return {
        payload: {
          mode: 'INLINE_AUDIO_B64',
          provider: cached.provider,
          locale: params.locale,
          spokenText,
          mimeType: cached.mimeType,
          audioBase64: cached.audioBase64,
        },
        latencyMs: Date.now() - startMs,
      };
    }

    // Tier 1: GCP Cloud TTS Chirp 3: HD (2,200ms timeout)
    const gcpMp3 = await this.callGcpChirp3Tts(spokenText, params.locale, 2200);
    if (gcpMp3) {
      if (isCacheableStaticPhrase(spokenText) && staticPhraseAudioCache.size < 100) {
        staticPhraseAudioCache.set(cacheKey, {
          audioBase64: gcpMp3,
          mimeType: 'audio/mpeg',
          provider: 'gcp-chirp3-hd',
        });
      }
      return {
        payload: {
          mode: 'INLINE_AUDIO_B64',
          provider: 'gcp-chirp3-hd',
          locale: params.locale,
          spokenText,
          mimeType: 'audio/mpeg',
          audioBase64: gcpMp3,
        },
        latencyMs: Date.now() - startMs,
      };
    }

    // Tier 2: Sarvam Bulbul v2 (regional) or Gemini TTS (800ms timeout)
    const bulbulWav = await this.callSarvamBulbulTts(spokenText, params.locale, 800);
    if (bulbulWav) {
      return {
        payload: {
          mode: 'INLINE_AUDIO_B64',
          provider: 'sarvam-bulbul-v2',
          locale: params.locale,
          spokenText,
          mimeType: 'audio/wav',
          audioBase64: bulbulWav,
        },
        latencyMs: Date.now() - startMs,
      };
    }

    const geminiWav = await this.callGeminiTts(spokenText, params.locale, 1500);
    if (geminiWav) {
      return {
        payload: {
          mode: 'INLINE_AUDIO_B64',
          provider: 'gemini-tts',
          locale: params.locale,
          spokenText,
          mimeType: 'audio/wav',
          audioBase64: geminiWav,
        },
        latencyMs: Date.now() - startMs,
      };
    }

    // Tier 3: Instant Zero-Latency Client Speech Synthesis fallback
    return {
      payload: {
        mode: 'CLIENT_SPEECH_SYNTHESIS',
        provider: 'client-webspeech',
        locale: params.locale,
        spokenText,
      },
      latencyMs: Date.now() - startMs,
    };
  }
}
