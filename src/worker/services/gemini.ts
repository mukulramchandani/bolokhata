import { normalizeLocale } from '../../shared/languages';
import type {
  AiMode,
  GeminiExtractedTurn,
  LineItem,
  PatchField,
  TransactionType,
  VoiceIntent,
} from '../../shared/types';
import { type Env, isLiveGeminiEnabled } from '../env';
import { sanitizeAudioMimeType } from '../utils/encoding';
import { extractVoiceTurnWithDemoNlu } from './demoNlu';
import {
  buildSystemPrompt,
  type PromptContext,
  VOICE_TURN_SCHEMA,
} from './prompts';

export type GeminiTurnInput =
  | {
      mode: 'audio';
      audioBase64: string;
      mimeType: string;
      browserTranscript?: string;
      clientNoiseDb?: number;
    }
  | { mode: 'text'; textInput: string };

const VALID_INTENTS = new Set<VoiceIntent>([
  'LOG_TRANSACTION',
  'SETTLE_UDHAAR',
  'CORRECT_LAST',
  'UNDO_LAST',
  'QUERY_SUMMARY',
  'LIST_DUE_REMINDERS',
  'CLARIFY_NEEDED',
  'NOISE_RETRY',
]);

const VALID_TX_TYPES = new Set<TransactionType>([
  'SALE_CASH',
  'SALE_UPI',
  'UDHAAR_GIVEN',
  'UDHAAR_SETTLED',
]);

const VALID_PATCH_FIELDS = new Set<PatchField>([
  'total_amount',
  'customer_name',
  'transaction_type',
  'due_date',
  'items',
]);

function normalizeExtractedTurn(raw: unknown): GeminiExtractedTurn {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;

  const intentRaw = typeof obj.intent === 'string' ? obj.intent : 'CLARIFY_NEEDED';
  const intent: VoiceIntent = VALID_INTENTS.has(intentRaw as VoiceIntent)
    ? (intentRaw as VoiceIntent)
    : 'CLARIFY_NEEDED';

  const txTypeRaw =
    typeof obj.transaction_type === 'string' ? obj.transaction_type : null;
  const transaction_type =
    txTypeRaw && VALID_TX_TYPES.has(txTypeRaw as TransactionType)
      ? (txTypeRaw as TransactionType)
      : null;

  const rawItems = Array.isArray(obj.items) ? obj.items : [];
  const items: LineItem[] = rawItems
    .filter((it) => it && typeof it === 'object' && typeof (it as Record<string, unknown>).name === 'string')
    .map((it) => {
      const rec = it as Record<string, unknown>;
      const qtyNum = typeof rec.qty === 'number' && Number.isFinite(rec.qty) ? Math.round(rec.qty) : null;
      return {
        name: String(rec.name).trim(),
        qty: qtyNum && qtyNum > 0 ? qtyNum : null,
      };
    })
    .filter((it) => it.name.length > 0);

  const patch_fields: PatchField[] = Array.isArray(obj.patch_fields)
    ? obj.patch_fields.filter(
        (f): f is PatchField =>
          typeof f === 'string' && VALID_PATCH_FIELDS.has(f as PatchField),
      )
    : [];

  const clarification_options: string[] = Array.isArray(obj.clarification_options)
    ? obj.clarification_options
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim())
        .slice(0, 4)
    : [];

  const amountRaw = obj.total_amount_inr;
  const total_amount_inr =
    typeof amountRaw === 'number' && Number.isFinite(amountRaw) && amountRaw > 0
      ? Math.round(amountRaw)
      : null;

  const confRaw = typeof obj.confidence === 'number' && Number.isFinite(obj.confidence)
    ? obj.confidence
    : 0.7;
  const confidence = Math.max(0, Math.min(1, confRaw));

  const dueIsoRaw = typeof obj.due_date_iso === 'string' ? obj.due_date_iso.trim() : null;
  const due_date_iso =
    dueIsoRaw && /^\d{4}-\d{2}-\d{2}$/.test(dueIsoRaw) ? dueIsoRaw : null;

  return {
    transcript: typeof obj.transcript === 'string' ? obj.transcript.trim() : '',
    detected_language: normalizeLocale(
      typeof obj.detected_language === 'string' ? obj.detected_language : 'hi-IN',
    ),
    is_too_noisy: Boolean(obj.is_too_noisy),
    confidence,
    intent,
    customer_id:
      typeof obj.customer_id === 'string' && obj.customer_id.trim().length > 0
        ? obj.customer_id.trim()
        : null,
    customer_name:
      typeof obj.customer_name === 'string' && obj.customer_name.trim().length > 0
        ? obj.customer_name.trim()
        : null,
    transaction_type,
    total_amount_inr,
    items,
    due_date_iso,
    patch_fields,
    clarification_options,
    spoken_reply:
      typeof obj.spoken_reply === 'string' ? obj.spoken_reply.trim() : '',
    whatsapp_message:
      typeof obj.whatsapp_message === 'string' && obj.whatsapp_message.trim().length > 0
        ? obj.whatsapp_message.trim()
        : null,
  };
}

export class GeminiApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'GeminiApiError';
    this.status = status;
  }
}

export async function extractVoiceTurnWithGemini(
  env: Env,
  ctx: PromptContext,
  input: GeminiTurnInput,
): Promise<{ extracted: GeminiExtractedTurn; geminiMs: number }> {
  if (!env.GEMINI_API_KEY) {
    throw new GeminiApiError(
      'GEMINI_API_KEY is not configured in worker secrets.',
      500,
    );
  }

  const startedAt = Date.now();
  const model = env.GEMINI_MODEL || 'gemini-3-flash-preview';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const parts =
    input.mode === 'audio'
      ? [
          {
            text: "Listen carefully to the shopkeeper's voice clip and output structured JSON.",
          },
          {
            inline_data: {
              mime_type: sanitizeAudioMimeType(input.mimeType),
              data: input.audioBase64,
            },
          },
        ]
      : [
          {
            text: `Shopkeeper spoke: "${input.textInput}"`,
          },
        ];

  const payload = {
    systemInstruction: {
      parts: [{ text: buildSystemPrompt(ctx) }],
    },
    contents: [
      {
        role: 'user',
        parts,
      },
    ],
    generationConfig: {
      temperature: 0.15,
      responseMimeType: 'application/json',
      responseSchema: VOICE_TURN_SCHEMA,
      thinkingConfig: {
        thinkingLevel: 'minimal',
      },
    },
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': env.GEMINI_API_KEY,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errBody = await res.text();
      if (res.status === 429) {
        throw new GeminiApiError(
          'Gemini API rate limit reached. Please wait a few seconds and try again.',
          429,
        );
      }
      if (res.status === 402 || res.status === 403) {
        throw new GeminiApiError(
          'Gemini API billing or key permissions issue. Check GEMINI_API_KEY in .dev.vars.',
          res.status,
        );
      }
      throw new GeminiApiError(
        `Gemini API returned HTTP ${res.status}: ${errBody.slice(0, 220)}`,
        res.status >= 400 && res.status < 600 ? res.status : 502,
      );
    }

    const json = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{ text?: string }>;
        };
      }>;
    };

    const textPart = json.candidates?.[0]?.content?.parts?.find(
      (p) => typeof p.text === 'string',
    )?.text;

    if (!textPart) {
      throw new Error('Gemini returned an empty response without JSON content.');
    }

    const parsed = JSON.parse(textPart);
    const extracted = normalizeExtractedTurn(parsed);
    if (!extracted.transcript && input.mode === 'text') {
      extracted.transcript = input.textInput;
    }

    return {
      extracted,
      geminiMs: Date.now() - startedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function extractVoiceTurn(
  env: Env,
  ctx: PromptContext,
  input: GeminiTurnInput,
): Promise<{
  extracted: GeminiExtractedTurn;
  geminiMs: number;
  aiProvider: AiMode;
  demoNote: string | null;
}> {
  const demoMode = (env.DEMO_MODE || 'auto').trim().toLowerCase();
  if (isLiveGeminiEnabled(env)) {
    try {
      const res = await extractVoiceTurnWithGemini(env, ctx, input);
      return {
        extracted: res.extracted,
        geminiMs: res.geminiMs,
        aiProvider: 'gemini_live',
        demoNote: null,
      };
    } catch (err) {
      if (demoMode === 'false') {
        throw err;
      }
      const reason =
        err instanceof GeminiApiError
          ? `HTTP ${err.status}`
          : err instanceof Error
            ? err.message
            : 'upstream error';
      console.warn(
        `Gemini Live unavailable (${reason}); falling back to Prototype Demo Engine.`,
      );
      const startedAt = Date.now();
      const demo = extractVoiceTurnWithDemoNlu(ctx, input);
      return {
        extracted: demo.extracted,
        geminiMs: Date.now() - startedAt,
        aiProvider: 'prototype_demo',
        demoNote: `Gemini Live unavailable (${reason}) — using Prototype Demo Engine fallback`,
      };
    }
  }

  const startedAt = Date.now();
  const demo = extractVoiceTurnWithDemoNlu(ctx, input);
  return {
    extracted: demo.extracted,
    geminiMs: Date.now() - startedAt,
    aiProvider: 'prototype_demo',
    demoNote: demo.demoNote,
  };
}
