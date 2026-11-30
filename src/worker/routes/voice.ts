import { Hono } from 'hono';
import type { DemoPresetId } from '../../shared/types';
import type { Env } from '../env';
import {
  createNoiseRetryResponse,
  orchestrateVoiceTurn,
} from '../services/orchestrator';
import { DEMO_PRESETS } from '../services/presets';
import { arrayBufferToBase64 } from '../utils/encoding';

export const voiceRoutes = new Hono<{ Bindings: Env }>();

const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
const MIN_AUDIO_BYTES = 100;

voiceRoutes.post('/voice/turn', async (c) => {
  const form = await c.req.formData();
  const audioEntry = form.get('audio');
  const shopIdRaw = form.get('shopId');
  const pendingTurnRaw = form.get('pendingTurnId');
  const browserTranscriptRaw = form.get('browserTranscript');
  const clientNoiseRaw = form.get('clientNoiseDb');

  const shopId =
    typeof shopIdRaw === 'string' && shopIdRaw.trim()
      ? shopIdRaw.trim()
      : 'demo_shop_1';
  const pendingTurnId =
    typeof pendingTurnRaw === 'string' && pendingTurnRaw.trim()
      ? pendingTurnRaw.trim()
      : null;
  const browserTranscript =
    typeof browserTranscriptRaw === 'string' && browserTranscriptRaw.trim()
      ? browserTranscriptRaw.trim()
      : undefined;
  const parsedNoise =
    typeof clientNoiseRaw === 'string' ? Number(clientNoiseRaw) : NaN;
  const clientNoiseDb = Number.isFinite(parsedNoise) ? parsedNoise : undefined;

  if (!audioEntry || typeof audioEntry === 'string') {
    return c.json(
      { error: 'Missing audio file in multipart form data.' },
      400,
    );
  }

  const audioFile = audioEntry as File;
  if (audioFile.size > MAX_AUDIO_BYTES) {
    return c.json({ error: 'Audio recording exceeds 5 MB limit.' }, 413);
  }

  if (audioFile.size < MIN_AUDIO_BYTES && !browserTranscript) {
    const noiseRes = await createNoiseRetryResponse(
      c.env,
      shopId,
      'hi-IN',
      '',
      'Kuch sunai nahi diya, mic dabakar phir se bolo.',
    );
    return c.json(noiseRes);
  }

  const buffer = await audioFile.arrayBuffer();
  const audioBase64 = arrayBufferToBase64(buffer);
  const mimeType = audioFile.type || 'audio/webm';

  const result = await orchestrateVoiceTurn(c.env, {
    shopId,
    pendingTurnId,
    input: {
      mode: 'audio',
      audioBase64,
      mimeType,
      browserTranscript,
      clientNoiseDb,
    },
  });

  return c.json(result);
});

voiceRoutes.post('/voice/text', async (c) => {
  const body = (await c.req.json()) as {
    shopId?: string;
    textInput?: string;
    pendingTurnId?: string | null;
  };

  const shopId = body?.shopId?.trim() || 'demo_shop_1';
  const textInput = body?.textInput?.trim();
  const pendingTurnId = body?.pendingTurnId ?? null;

  if (!textInput) {
    return c.json({ error: 'textInput is required.' }, 400);
  }

  const result = await orchestrateVoiceTurn(c.env, {
    shopId,
    pendingTurnId,
    input: {
      mode: 'text',
      textInput,
    },
  });

  return c.json(result);
});

voiceRoutes.post('/voice/clarify-chip', async (c) => {
  const body = (await c.req.json()) as {
    shopId?: string;
    pendingTurnId?: string;
    chipValue?: string;
  };

  const shopId = body?.shopId?.trim() || 'demo_shop_1';
  const pendingTurnId = body?.pendingTurnId?.trim();
  const chipValue = body?.chipValue?.trim();

  if (!pendingTurnId || !chipValue) {
    return c.json(
      { error: 'pendingTurnId and chipValue are required.' },
      400,
    );
  }

  const result = await orchestrateVoiceTurn(c.env, {
    shopId,
    pendingTurnId,
    input: {
      mode: 'text',
      textInput: chipValue,
    },
  });

  return c.json(result);
});

voiceRoutes.post('/voice/preset', async (c) => {
  const body = (await c.req.json()) as {
    shopId?: string;
    presetId?: DemoPresetId;
    pendingTurnId?: string | null;
  };

  const shopId = body?.shopId?.trim() || 'demo_shop_1';
  const presetId = body?.presetId;
  const pendingTurnId = body?.pendingTurnId ?? null;

  if (!presetId || !(presetId in DEMO_PRESETS)) {
    return c.json({ error: 'Invalid or missing presetId.' }, 400);
  }

  const preset = DEMO_PRESETS[presetId];
  if (preset.mode === 'simulated_noise') {
    const noiseRes = await createNoiseRetryResponse(
      c.env,
      shopId,
      'hi-IN',
      preset.textInput,
      'Shoor zyada hai, phone paas laakar phir se bolo.',
    );
    return c.json(noiseRes);
  }

  const result = await orchestrateVoiceTurn(c.env, {
    shopId,
    pendingTurnId,
    input: {
      mode: 'text',
      textInput: preset.textInput,
    },
  });

  return c.json(result);
});
