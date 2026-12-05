// src/worker/ai/gcpChirpAsrAdapter.ts
// GCP Speech-to-Text v2 (Chirp 2) secondary ASR failover adapter

import type { SupportedLocale } from '@shared/contracts';
import type { AsrTranscriptionResult, IAsrProvider } from './interfaces';
import { getGcpAccessToken } from './gcpAuth';

export class GcpChirp2AsrAdapter implements IAsrProvider {
  readonly name = 'gcp-chirp-2' as const;

  constructor(
    private readonly config: {
      serviceAccountJson?: string;
      region: string;
    }
  ) {}

  async transcribe(params: {
    audioBytes: ArrayBuffer;
    mimeType: string;
    keyterms: string[];
    localeHint: SupportedLocale;
    timeoutMs: number;
  }): Promise<AsrTranscriptionResult | null> {
    if (!this.config.serviceAccountJson) return null;

    const startMs = Date.now();
    let controller: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    try {
      const { accessToken, projectId } = await getGcpAccessToken(this.config.serviceAccountJson);
      if (!projectId) return null;

      controller = new AbortController();
      timer = setTimeout(() => controller?.abort(), params.timeoutMs);

      // Speech-to-Text v2 `chirp_2` is hosted in asia-southeast1, us-central1, and europe-west4
      // (asia-south1 does not host chirp_2), so route APAC defaults to asia-southeast1.
      const chirp2Regions = new Set(['asia-southeast1', 'us-central1', 'europe-west4']);
      const location = chirp2Regions.has(this.config.region)
        ? this.config.region
        : 'asia-southeast1';
      const url = `https://${location}-speech.googleapis.com/v2/projects/${projectId}/locations/${location}/recognizers/_:recognize`;

      const audioBase64 = Buffer.from(params.audioBytes).toString('base64');
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          config: {
            autoDecodingConfig: {},
            languageCodes: [params.localeHint, 'hi-IN', 'en-IN'],
            model: 'chirp_2',
            adaptation:
              params.keyterms.length > 0
                ? {
                    phraseSets: [
                      {
                        inlinePhraseSet: {
                          phrases: params.keyterms.slice(0, 30).map((value) => ({ value, boost: 12 })),
                        },
                      },
                    ],
                  }
                : undefined,
          },
          content: audioBase64,
        }),
        signal: controller.signal,
      });

      if (!res.ok) return null;
      const data = (await res.json()) as {
        results?: Array<{
          alternatives?: Array<{ transcript?: string; confidence?: number }>;
          languageCode?: string;
        }>;
      };

      const best = data.results?.[0]?.alternatives?.[0];
      if (!best?.transcript?.trim()) return null;

      return {
        provider: this.name,
        transcript: best.transcript.trim(),
        detectedLocale: params.localeHint,
        confidence: best.confidence ?? 0.88,
        latencyMs: Date.now() - startMs,
      };
    } catch {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
