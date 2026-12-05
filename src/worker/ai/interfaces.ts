// src/worker/ai/interfaces.ts
import type { SupportedLocale, TtsResponsePayload } from '@shared/contracts';
import type { SnapExtractionResult, VoiceExtractionResult } from './schemas';

export interface ShopPromptContext {
  compactContextBlock: string;
  keyterms: string[];
  focusedPartyId: string | null;
  focusedJobCardId: string | null;
  lastVoiceTurn: {
    id: string;
    intent: string;
    resultEntityType: string | null;
    resultEntityId: string | null;
    createdAtMs: number;
  } | null;
  pendingClarificationDraft: Record<string, unknown> | null;
  latestPendingStagingId: string | null;
}

export interface AsrTranscriptionResult {
  provider: 'sarvam-saaras-v3' | 'gcp-chirp-2';
  transcript: string;
  detectedLocale: SupportedLocale;
  confidence: number;
  latencyMs: number;
}

export interface IMultimodalExtractor {
  extractVoiceTurn(params: {
    audioBytes: ArrayBuffer;
    mimeType: string;
    shopContext: ShopPromptContext;
    shopLocale: SupportedLocale;
    activeScreenContext: string;
  }): Promise<{ result: VoiceExtractionResult; model: string; latencyMs: number }>;

  reconcileTranscript(params: {
    asrTranscript: string;
    primaryDraft: VoiceExtractionResult | null;
    shopContext: ShopPromptContext;
    shopLocale: SupportedLocale;
    activeScreenContext: string;
  }): Promise<{ result: VoiceExtractionResult; model: string; latencyMs: number }>;

  extractSnapBill(params: {
    imageBytes: ArrayBuffer;
    imageMimeType: string;
    audioBytes: ArrayBuffer | null;
    audioMimeType: string | null;
    shopContext: ShopPromptContext;
    shopLocale: SupportedLocale;
    documentRoleHint: 'AUTO' | 'CUSTOMER_KACCHA_BILL' | 'SUPPLIER_STOCK_IN';
  }): Promise<{ result: SnapExtractionResult; model: string; latencyMs: number }>;
}

export interface IAsrProvider {
  readonly name: 'sarvam-saaras-v3' | 'gcp-chirp-2';
  transcribe(params: {
    audioBytes: ArrayBuffer;
    mimeType: string;
    keyterms: string[];
    localeHint: SupportedLocale;
    timeoutMs: number;
  }): Promise<AsrTranscriptionResult | null>;
}

export interface ITtsProvider {
  synthesize(params: {
    text: string;
    locale: SupportedLocale;
    suppressAudio: boolean;
    maxWords?: number;
  }): Promise<{ payload: TtsResponsePayload; latencyMs: number }>;
}

export interface IOtpProvider {
  sendOtp(params: {
    phoneE164: string;
    otpCode: string;
    channel: 'WHATSAPP' | 'SMS_DLT';
  }): Promise<{ delivered: boolean; provider: string; devPreviewOtp?: string }>;
}
