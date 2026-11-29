import { getLocaleConfig, normalizeLocale } from '../../shared/languages';
import type { SupportedLocale } from '../../shared/types';
import type { Env } from '../env';
import { pcm16ToWavBase64 } from '../utils/encoding';

export interface TtsResult {
  audioBase64: string | null;
  mimeType: 'audio/mp3' | 'audio/wav' | null;
  provider: 'gcp_chirp3' | 'gemini_tts' | 'browser_fallback';
  ttsMs: number;
}

const GCP_TIMEOUT_MS = 3500;
const GEMINI_TTS_TIMEOUT_MS = 6000;

async function synthesizeWithGcpChirp3(
  apiKey: string,
  text: string,
  locale: SupportedLocale,
): Promise<{ audioBase64: string; mimeType: 'audio/mp3' } | null> {
  const cfg = getLocaleConfig(locale);
  const endpoint = `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`;

  const requestSynthesis = async (
    voiceSpec: Record<string, string>,
  ): Promise<{ ok: boolean; status: number; audioContent?: string }> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), GCP_TIMEOUT_MS);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: { text },
          voice: voiceSpec,
          audioConfig: {
            audioEncoding: 'MP3',
            speakingRate: 1.05,
          },
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        return { ok: false, status: res.status };
      }
      const json = (await res.json()) as { audioContent?: string };
      return { ok: true, status: res.status, audioContent: json.audioContent };
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    let res = await requestSynthesis({
      languageCode: cfg.locale,
      name: cfg.chirpVoiceName,
    });

    if (!res.ok && res.status === 400) {
      res = await requestSynthesis({
        languageCode: cfg.locale,
        ssmlGender: 'FEMALE',
      });
    }

    if (!res.ok || !res.audioContent) {
      return null;
    }

    return {
      audioBase64: res.audioContent,
      mimeType: 'audio/mp3',
    };
  } catch {
    return null;
  }
}

async function synthesizeWithGeminiTts(
  env: Env,
  text: string,
  locale: SupportedLocale,
): Promise<{ audioBase64: string; mimeType: 'audio/wav' | 'audio/mp3' } | null> {
  if (!env.GEMINI_API_KEY) return null;

  const cfg = getLocaleConfig(locale);
  const model = env.GEMINI_TTS_MODEL || 'gemini-3.1-flash-tts-preview';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TTS_TIMEOUT_MS);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: `Speak warmly and briskly like a helpful Indian shop assistant: ${text}`,
              },
            ],
          },
        ],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: cfg.geminiVoiceName,
              },
            },
          },
        },
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      return null;
    }

    const json = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            inlineData?: { mimeType?: string; data?: string };
          }>;
        };
      }>;
    };

    const inline = json.candidates?.[0]?.content?.parts?.find(
      (p) => p.inlineData?.data,
    )?.inlineData;

    if (!inline?.data) {
      return null;
    }

    const rawMime = (inline.mimeType || '').toLowerCase();
    if (rawMime.startsWith('audio/l16') || rawMime.startsWith('audio/pcm')) {
      const rateMatch = /rate=(\d+)/.exec(rawMime);
      const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
      const wavBase64 = pcm16ToWavBase64(inline.data, sampleRate, 1, 16);
      return {
        audioBase64: wavBase64,
        mimeType: 'audio/wav',
      };
    }

    if (rawMime.includes('mp3') || rawMime.includes('mpeg')) {
      return {
        audioBase64: inline.data,
        mimeType: 'audio/mp3',
      };
    }

    // Wrap unknown linear/raw audio safely as 24kHz WAV
    return {
      audioBase64: pcm16ToWavBase64(inline.data, 24000, 1, 16),
      mimeType: 'audio/wav',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function synthesizeSpeech(
  env: Env,
  rawText: string,
  rawLocale: SupportedLocale,
): Promise<TtsResult> {
  const startedAt = Date.now();
  const text = (rawText || '').trim();
  const locale = normalizeLocale(rawLocale);
  const mode = env.TTS_PRIMARY_PROVIDER || 'auto';

  if (!text || mode === 'none') {
    return {
      audioBase64: null,
      mimeType: null,
      provider: 'browser_fallback',
      ttsMs: Date.now() - startedAt,
    };
  }

  const shouldTryGcpFirst =
    Boolean(env.GCP_TTS_API_KEY && env.GCP_TTS_API_KEY.trim().length > 0) &&
    mode !== 'gemini_tts';

  if (shouldTryGcpFirst && env.GCP_TTS_API_KEY) {
    const gcpRes = await synthesizeWithGcpChirp3(
      env.GCP_TTS_API_KEY.trim(),
      text,
      locale,
    );
    if (gcpRes) {
      return {
        audioBase64: gcpRes.audioBase64,
        mimeType: gcpRes.mimeType,
        provider: 'gcp_chirp3',
        ttsMs: Date.now() - startedAt,
      };
    }
  }

  if (env.GEMINI_API_KEY && env.GEMINI_API_KEY.trim().length > 0) {
    const gemRes = await synthesizeWithGeminiTts(env, text, locale);
    if (gemRes) {
      return {
        audioBase64: gemRes.audioBase64,
        mimeType: gemRes.mimeType,
        provider: 'gemini_tts',
        ttsMs: Date.now() - startedAt,
      };
    }
  }

  return {
    audioBase64: null,
    mimeType: null,
    provider: 'browser_fallback',
    ttsMs: Date.now() - startedAt,
  };
}
