// src/worker/routes/voice.ts
import { Hono } from 'hono';
import {
  ClarifyReplyReqSchema,
  SynthesizeTtsReqSchema,
  VoiceTurnMetaSchema,
} from '@shared/contracts';
import type { HonoAppEnv } from '../env';
import { sessionAuthMiddleware } from '../middleware/sessionAuth';
import { enforceAndIncrementQuota, recordQuotaUsage } from '../middleware/quotaGuard';
import { getGcpAccessToken } from '../ai/gcpAuth';
import { GeminiMultimodalAdapter } from '../ai/geminiAdapter';
import { SarvamSaarasAsrAdapter } from '../ai/sarvamAsrAdapter';
import { GcpChirp2AsrAdapter } from '../ai/gcpChirpAsrAdapter';
import { ResilientTtsChain } from '../ai/ttsChain';
import { VoiceTurnOrchestrator } from '../domain/voiceOrchestrator';

function createOrchestrator(env: HonoAppEnv['Bindings']): VoiceTurnOrchestrator {
  return new VoiceTurnOrchestrator({
    db: env.DB,
    mediaBucket: env.MEDIA_BUCKET,
    extractor: new GeminiMultimodalAdapter({
      geminiApiKey: env.GEMINI_API_KEY,
      gcpVertexServiceAccountJson: env.GCP_VERTEX_SERVICE_ACCOUNT_JSON,
      gcpRegion: env.GCP_REGION || 'asia-south1',
    }),
    primaryAsr: new SarvamSaarasAsrAdapter(env.SARVAM_API_KEY),
    fallbackAsr: new GcpChirp2AsrAdapter({
      serviceAccountJson: env.GCP_SPEECH_SERVICE_ACCOUNT_JSON,
      region: env.GCP_REGION || 'asia-south1',
    }),
    tts: new ResilientTtsChain({
      gcpVertexServiceAccountJson: env.GCP_VERTEX_SERVICE_ACCOUNT_JSON,
      gcpSpeechServiceAccountJson: env.GCP_SPEECH_SERVICE_ACCOUNT_JSON,
      gcpTtsApiKey: env.GCP_TTS_API_KEY,
      sarvamApiKey: env.SARVAM_API_KEY,
      geminiApiKey: env.GEMINI_API_KEY,
    }),
  });
}

export const voiceRoutes = new Hono<HonoAppEnv>();

voiceRoutes.use('*', sessionAuthMiddleware);

voiceRoutes.post('/turn', async (c) => {
  const auth = c.get('auth')!;

  // Run quota lookup, multipart body parse, and cold WIF token warm-up concurrently
  const [quotaCheck, formData] = await Promise.all([
    enforceAndIncrementQuota(c, auth.shop.id, auth.shop.isGuest, 'VOICE'),
    c.req.formData(),
    c.env.GCP_VERTEX_SERVICE_ACCOUNT_JSON && !c.env.GEMINI_API_KEY
      ? getGcpAccessToken(c.env.GCP_VERTEX_SERVICE_ACCOUNT_JSON).catch(() => null)
      : Promise.resolve(null),
  ]);

  if (!quotaCheck.allowed) {
    return c.json(
      {
        ok: false,
        requestId: c.get('requestId'),
        error: {
          code: 'QUOTA_REACHED',
          message: auth.shop.isGuest
            ? `Guest trial voice limit reached (${quotaCheck.quota.voiceTurnsUsed}/${quotaCheck.quota.voiceTurnsLimit}). Verify your phone number to unlock ${c.env.FREE_MONTHLY_VOICE_LIMIT || '200'} monthly turns.`
            : 'Monthly free voice turn limit reached.',
          localizedPrompt: auth.shop.isGuest
            ? `Trial ke ${quotaCheck.quota.voiceTurnsLimit} voice bill poore ho gaye — ${c.env.FREE_MONTHLY_VOICE_LIMIT || '200'} monthly bills ke liye phone verify karein.`
            : 'Is mahine ki free voice limit poori ho gayi hai.',
        },
      },
      402
    );
  }

  const audioPart = formData.get('audio');
  const metaPart = formData.get('meta');
  const intakeImagePart = formData.get('intakeImage');

  if (!(audioPart instanceof File) || typeof metaPart !== 'string') {
    return c.json(
      {
        ok: false,
        requestId: c.get('requestId'),
        error: { code: 'VALIDATION_ERROR', message: 'Multipart audio file and meta JSON required.' },
      },
      400
    );
  }

  if (audioPart.size === 0 || audioPart.size > 2_000_000) {
    return c.json(
      {
        ok: false,
        requestId: c.get('requestId'),
        error: { code: 'MEDIA_TOO_LARGE', message: 'Audio clip must be under 2 MB.' },
      },
      413
    );
  }

  const meta = VoiceTurnMetaSchema.parse(JSON.parse(metaPart));
  const audioBytes = await audioPart.arrayBuffer();
  let intakeBytes: ArrayBuffer | null = null;
  let intakeMime: string | null = null;

  if (intakeImagePart instanceof File && intakeImagePart.size > 0) {
    if (intakeImagePart.size > 358_400) {
      return c.json(
        {
          ok: false,
          requestId: c.get('requestId'),
          error: { code: 'MEDIA_TOO_LARGE', message: 'Intake image exceeds 350 KB limit.' },
        },
        413
      );
    }
    intakeBytes = await intakeImagePart.arrayBuffer();
    intakeMime = intakeImagePart.type || 'image/webp';
  }

  const orchestrator = createOrchestrator(c.env);
  const { response, deduplicated, ttsChars } = await orchestrator.processVoiceTurn({
    auth,
    meta,
    audioBytes,
    audioMimeType: audioPart.type || 'audio/webm',
    intakeImageBytes: intakeBytes,
    intakeImageMimeType: intakeMime,
  });

  if (!deduplicated) {
    const quotaPromise = recordQuotaUsage(c.env.DB, auth.shop.id, 'VOICE', ttsChars);
    try {
      c.executionCtx.waitUntil(quotaPromise);
    } catch {
      await quotaPromise;
    }
  }

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    deduplicated,
    data: response,
  });
});

voiceRoutes.post('/tts', async (c) => {
  const body = SynthesizeTtsReqSchema.parse(await c.req.json());
  const tts = new ResilientTtsChain({
    gcpVertexServiceAccountJson: c.env.GCP_VERTEX_SERVICE_ACCOUNT_JSON,
    gcpSpeechServiceAccountJson: c.env.GCP_SPEECH_SERVICE_ACCOUNT_JSON,
    gcpTtsApiKey: c.env.GCP_TTS_API_KEY,
    sarvamApiKey: c.env.SARVAM_API_KEY,
    geminiApiKey: c.env.GEMINI_API_KEY,
  });
  const out = await tts.synthesize({
    text: body.text,
    locale: body.locale,
    suppressAudio: false,
  });
  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: out.payload,
  });
});

voiceRoutes.post('/clarify', async (c) => {
  const auth = c.get('auth')!;
  const body = ClarifyReplyReqSchema.parse(await c.req.json());

  const orchestrator = createOrchestrator(c.env);
  const response = await orchestrator.resolveClarificationChip({
    auth,
    pendingTurnId: body.pendingTurnId,
    idempotencyKey: body.idempotencyKey,
    chosenField: body.chosenField,
    value: body.value,
    businessDateIst: body.businessDateIst,
    deferTts: body.deferTts,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: response,
  });
});
