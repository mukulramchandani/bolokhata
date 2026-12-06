// src/worker/domain/voiceOrchestrator.ts
// Unified Adaptive Confidence-Escalation Voice Orchestrator across all 19 Phase 1 Intents

import { generateUlid } from '@shared/ulid';
import { formatInr, formatQtyMilli, rupeesToPaise } from '@shared/currency';
import { resolveRelativeIstDate } from '@shared/istDate';
import { buildPaymentModeQuickSwitch } from '@shared/quickSwitch';
import {
  buildUpiUri,
  buildWhatsAppBillMessage,
  buildWhatsAppUdhaarReminder,
} from '@shared/whatsappTemplates';
import {
  AnalyticsRangeSchema,
  TRADE_VERTICAL_CONFIG,
  TradeCategorySchema,
  type AnalyticsFocus,
  type AnalyticsRange,
  type ClarificationChip,
  type ClarificationDraftPreview,
  type ShopProfileDto,
  type SupportedLocale,
  type TradeCategory,
  type TransactionCardDto,
  type TtsResponsePayload,
  type VoiceTurnMetaSchema,
  type VoiceTurnResponseDto,
} from '@shared/contracts';
import type { z } from 'zod';
import type { AuthenticatedSession } from '../env';
import type { IAsrProvider, IMultimodalExtractor, ITtsProvider, ShopPromptContext } from '../ai/interfaces';
import { buildCompactShopContext } from '../ai/contextBuilder';
import type { VoiceExtractionResult } from '../ai/schemas';
import {
  auditBillArithmetic,
  computeEffectiveConfidence,
  computeIndicPhoneticCode,
  detectCrossModelDisagreement,
  inferStoreQueryFromTranscript,
  normalizeSpokenUnitAndQty,
  resolveShopParty,
  shouldEscalateToIndicAsr,
  type PartyCandidate,
} from './guardrails';
import {
  commitTransaction,
  findOrCreateParty,
  getTransactionCardById,
  listShopParties,
  patchTransaction,
  undoTransaction,
} from './ledgerService';
import {
  addJobCardItems,
  createJobCard,
  listJobCards,
  markJobCardReady,
  settleJobCard,
} from './jobCardService';
import {
  approveStockInStaging,
  listInventoryAndStaging,
  listInventoryItemsByIds,
  upsertWalkTalkStock,
} from './inventoryService';
import { computeLiveGallaSummary, createExpense, reconcileGalla, undoExpense } from './gallaService';
import {
  getPartiesAgingAnalytics,
  getReorderDraftGroups,
  getStoreAnalyticsItems,
  getStoreAnalyticsOverview,
} from './analyticsQueryService';

export type VoiceTurnMeta = z.infer<typeof VoiceTurnMetaSchema>;

interface VoiceTurnRow {
  id: string;
  detected_intent: string;
  detected_locale: SupportedLocale;
  transcript_redacted: string;
  overall_confidence: number;
  gate_outcome: VoiceTurnResponseDto['gateOutcome'];
  pending_draft_json: string | null;
  spoken_reply_text: string;
  result_entity_type: string | null;
  result_entity_id: string | null;
}

function buildPaymentSplits(
  totalPaise: number,
  splits: VoiceExtractionResult['payment_splits'],
  baseDateIst: string
): Array<{ paymentMode: 'CASH' | 'UPI' | 'UDHAAR'; amountPaise: number; dueDateIst?: string | null }> {
  if (splits.length === 0) return [];
  const resolved: Array<{
    paymentMode: 'CASH' | 'UPI' | 'UDHAAR';
    amountPaise: number;
    dueDateIst?: string | null;
  }> = [];

  let fixedSum = 0;
  let remainderIndex = -1;

  for (let i = 0; i < splits.length; i++) {
    const s = splits[i]!;
    const due = s.due_date_ist ? (resolveRelativeIstDate(s.due_date_ist, baseDateIst) ?? s.due_date_ist) : null;
    if (s.is_remainder || s.amount_inr == null) {
      remainderIndex = i;
      resolved.push({ paymentMode: s.mode, amountPaise: 0, dueDateIst: due });
    } else {
      const p = rupeesToPaise(s.amount_inr);
      fixedSum += p;
      resolved.push({ paymentMode: s.mode, amountPaise: p, dueDateIst: due });
    }
  }

  if (remainderIndex >= 0 && totalPaise > fixedSum) {
    resolved[remainderIndex]!.amountPaise = totalPaise - fixedSum;
  } else if (resolved.length === 1 && resolved[0]!.amountPaise === 0 && totalPaise > 0) {
    resolved[0]!.amountPaise = totalPaise;
  } else if (fixedSum !== totalPaise && resolved.length === 1) {
    resolved[0]!.amountPaise = totalPaise;
  }

  return resolved.filter((r) => r.amountPaise > 0);
}

function normalizeItemsAndAudit(
  extraction: VoiceExtractionResult
): {
  items: Array<{
    inventoryItemId?: string | null;
    itemName: string;
    itemKind?: 'PRODUCT' | 'SPARE_PART' | 'LABOR_CHARGE';
    qtyMilli: number;
    unitLabel: string;
    unitPricePaise: number;
  }>;
  totalPaise: number;
  hasAuditMismatch: boolean;
} {
  const normalized = extraction.items.map((it) => {
    const { qtyMilli, unitLabel } = normalizeSpokenUnitAndQty(it.qty, it.unit, extraction.raw_transcript);
    const unitPricePaise = it.unit_price_inr != null ? rupeesToPaise(it.unit_price_inr) : null;
    const writtenLineTotalPaise = it.line_total_inr != null ? rupeesToPaise(it.line_total_inr) : null;
    return {
      inventoryItemId: it.matched_sku_id ?? null,
      name: it.name,
      itemKind: it.item_kind ?? 'PRODUCT',
      qtyMilli,
      unitLabel,
      unitPricePaise,
      writtenLineTotalPaise,
    };
  });

  const explicitTotalPaise =
    extraction.explicit_total_inr != null && extraction.explicit_total_inr > 0
      ? rupeesToPaise(extraction.explicit_total_inr)
      : null;

  const audit = auditBillArithmetic(
    normalized.map((n) => ({
      name: n.name,
      qtyMilli: n.qtyMilli,
      unitPricePaise: n.unitPricePaise,
      writtenLineTotalPaise: n.writtenLineTotalPaise,
    })),
    0,
    0,
    explicitTotalPaise
  );

  const items = audit.normalizedLines.map((al, idx) => ({
    inventoryItemId: normalized[idx]?.inventoryItemId ?? null,
    itemName: al.name,
    itemKind: normalized[idx]?.itemKind ?? 'PRODUCT',
    qtyMilli: al.qtyMilli,
    unitLabel: normalized[idx]?.unitLabel ?? 'pcs',
    unitPricePaise: al.unitPricePaise,
  }));

  return {
    items,
    totalPaise: audit.computedGrandTotalPaise || explicitTotalPaise || 0,
    hasAuditMismatch: audit.hasGrandTotalMismatch,
  };
}

function buildNoiseRetryReply(locale: SupportedLocale): string {
  switch (locale) {
    case 'kn-IN':
      return 'ಶಬ್ದ ಜಾಸ್ತಿ ಇದೆ, ಫೋನ್ ಹತ್ತಿರ ಹಿಡಿದು ಮತ್ತೆ ಹೇಳಿ.';
    case 'ta-IN':
      return 'சத்தம் அதிகமாக உள்ளது, போனை அருகில் வைத்து மீண்டும் சொல்லுங்கள்.';
    case 'mr-IN':
      return 'आवाज जास्त आहे, फोन जवळ धरून पुन्हा बोला.';
    case 'gu-IN':
      return 'અવાજ વધારે છે, ફોન નજીક રાખીને ફરી બોલો.';
    case 'en-IN':
      return 'Too much noise — please hold the phone closer and speak again.';
    case 'hi-IN':
    default:
      return 'Shoor zyada hai, phone paas laakar phir se boliye.';
  }
}

function clampSpokenWords(text: string, maxWords: number = 14): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return words.join(' ');
  return `${words.slice(0, maxWords).join(' ')}.`;
}

function localizedRangeLabel(range: AnalyticsRange, locale: SupportedLocale): string {
  if (locale === 'en-IN') {
    if (range === 'TODAY') return 'Today';
    if (range === '7D') return 'Last 7 days';
    if (range === 'MONTH') return 'This month';
    return 'Last 30 days';
  }
  if (range === 'TODAY') return 'Aaj';
  if (range === '7D') return '7 din';
  if (range === 'MONTH') return 'Is mahine';
  return '30 din';
}

function localizedFocusSpeech(params: {
  locale: SupportedLocale;
  focus: AnalyticsFocus;
  range: AnalyticsRange;
  hi: string;
  en: string;
  kn?: string;
  ta?: string;
  mr?: string;
  gu?: string;
}): string {
  const raw =
    params.locale === 'en-IN'
      ? params.en
      : params.locale === 'kn-IN'
        ? params.kn ?? params.hi
        : params.locale === 'ta-IN'
          ? params.ta ?? params.hi
          : params.locale === 'mr-IN'
            ? params.mr ?? params.hi
            : params.locale === 'gu-IN'
              ? params.gu ?? params.hi
              : params.hi;
  return clampSpokenWords(raw, 14);
}

function buildCommittedTransactionReply(params: {
  locale: SupportedLocale;
  tx: TransactionCardDto;
  action: 'SAVE' | 'SETTLE' | 'PATCH' | 'UNDO';
}): string {
  const { locale, tx, action } = params;
  const amt = formatInr(tx.totalAmountPaise);
  const who = tx.partyName ? `${tx.partyName} ` : '';
  const hasCash = tx.cashPaidPaise > 0;
  const hasUpi = tx.upiPaidPaise > 0;
  const hasUdhaar = tx.udhaarBalancePaise > 0;

  let modeText = 'Cash';
  if (hasCash && hasUpi) modeText = locale === 'en-IN' ? 'Cash and UPI' : 'Cash aur UPI';
  else if (hasUpi && hasUdhaar) modeText = locale === 'en-IN' ? 'UPI and Udhaar' : 'UPI aur Udhaar';
  else if (hasCash && hasUdhaar) modeText = locale === 'en-IN' ? 'Cash and Udhaar' : 'Cash aur Udhaar';
  else if (hasUpi) modeText = 'UPI';
  else if (hasUdhaar) modeText = 'Udhaar';

  if (action === 'UNDO') {
    if (locale === 'en-IN') return clampSpokenWords(`Undid ${who}${amt} bill.`);
    if (locale === 'kn-IN') return clampSpokenWords(`${who}${amt} ಬಿಲ್ಲು ವಾಪಸ್ ತೆಗೆದುಕೊಳ್ಳಲಾಗಿದೆ.`);
    if (locale === 'ta-IN') return clampSpokenWords(`${who}${amt} பில் ரத்து செய்யப்பட்டது.`);
    if (locale === 'mr-IN') return clampSpokenWords(`${who}${amt} चे बिल मागे घेतले.`);
    if (locale === 'gu-IN') return clampSpokenWords(`${who}${amt} નું બિલ રદ થયું.`);
    return clampSpokenWords(`${who}${amt} ka bill hata diya gaya.`);
  }
  if (action === 'PATCH') {
    if (locale === 'en-IN') return clampSpokenWords(`Updated ${who}${amt} ${modeText} entry.`);
    return clampSpokenWords(`${who}${amt} ${modeText} bill update ho gaya.`);
  }
  if (action === 'SETTLE') {
    if (locale === 'en-IN') return clampSpokenWords(`Recorded ${who}${amt} ${modeText} received.`);
    if (locale === 'kn-IN') return clampSpokenWords(`${who}${amt} ${modeText} ಜಮಾ ಆಯಿತು.`);
    if (locale === 'ta-IN') return clampSpokenWords(`${who}${amt} ${modeText} வரவு சேர்க்கப்பட்டது.`);
    if (locale === 'mr-IN') return clampSpokenWords(`${who}${amt} ${modeText} जमा झाले.`);
    if (locale === 'gu-IN') return clampSpokenWords(`${who}${amt} ${modeText} જમા થયા.`);
    return clampSpokenWords(`${who}${amt} ${modeText} jama ho gaya.`);
  }
  if (locale === 'en-IN') {
    return clampSpokenWords(`Saved ${who}${amt} ${modeText} bill.`);
  }
  if (locale === 'kn-IN') return clampSpokenWords(`${who}${amt} ${modeText} ಬಿಲ್ಲು ಸೇವ್ ಆಯಿತು.`);
  if (locale === 'ta-IN') return clampSpokenWords(`${who}${amt} ${modeText} பில் சேமிக்கப்பட்டது.`);
  if (locale === 'mr-IN') return clampSpokenWords(`${who}${amt} ${modeText} बिल सेव्ह झाले.`);
  if (locale === 'gu-IN') return clampSpokenWords(`${who}${amt} ${modeText} બિલ સેવ થયું.`);
  return clampSpokenWords(`${who}${amt} ${modeText} bill save ho gaya.`);
}

export class VoiceTurnOrchestrator {
  constructor(
    private readonly deps: {
      db: D1Database;
      mediaBucket: R2Bucket;
      extractor: IMultimodalExtractor;
      primaryAsr: IAsrProvider;
      fallbackAsr: IAsrProvider;
      tts: ITtsProvider;
    }
  ) {}

  async processVoiceTurn(params: {
    auth: AuthenticatedSession;
    meta: VoiceTurnMeta;
    audioBytes: ArrayBuffer;
    audioMimeType: string;
    intakeImageBytes?: ArrayBuffer | null;
    intakeImageMimeType?: string | null;
  }): Promise<{ response: VoiceTurnResponseDto; deduplicated: boolean; ttsChars: number }> {
    let audioRef: ArrayBuffer | null = params.audioBytes;
    const startedAtMs = Date.now();
    const { shop } = params.auth;

    try {
      // 1 & 2. Run idempotency check and compact shop context fetch in parallel to minimize pre-AI D1 latency
      const [existing, shopContext] = await Promise.all([
        this.deps.db
          .prepare(
            `SELECT id, detected_intent, detected_locale, transcript_redacted, overall_confidence,
                    gate_outcome, pending_draft_json, spoken_reply_text, result_entity_type, result_entity_id
             FROM voice_turns WHERE shop_id = ?1 AND idempotency_key = ?2 LIMIT 1`
          )
          .bind(shop.id, params.meta.idempotencyKey)
          .first<VoiceTurnRow>(),
        buildCompactShopContext({
          db: this.deps.db,
          shop,
          focusedPartyId: params.meta.focusedPartyId ?? null,
          focusedJobCardId: params.meta.focusedJobCardId ?? null,
          pendingClarificationTurnId: params.meta.pendingClarificationTurnId ?? null,
        }),
      ]);

      if (existing) {
        const committedTx =
          existing.result_entity_type === 'TRANSACTION' && existing.result_entity_id
            ? await getTransactionCardById(this.deps.db, shop.id, existing.result_entity_id)
            : undefined;
        const ttsOut = await this.deps.tts.synthesize({
          text: existing.spoken_reply_text,
          locale: existing.detected_locale,
          suppressAudio: true,
        });
        return {
          deduplicated: true,
          ttsChars: 0,
          response: {
            voiceTurnId: existing.id,
            intent: existing.detected_intent,
            gateOutcome: existing.gate_outcome,
            transcript: existing.transcript_redacted,
            confidence: existing.overall_confidence,
            tts: ttsOut.payload,
            committedTransaction: committedTx ?? undefined,
          },
        };
      }

      const aiStartMs = Date.now();
      let extraction: VoiceExtractionResult;
      let primaryModel = 'gemini-3-flash-preview';
      let escalatedAsrProvider: string | null = null;
      let disagreementChips: [ClarificationChip, ClarificationChip] | undefined;
      let disagreementQuestion: string | undefined;
      let forceClarifyConfidence: number | null = null;

      if (shop.voicePipelineFlag === 'TWO_HOP_SARVAM') {
        const asr =
          (await this.deps.primaryAsr.transcribe({
            audioBytes: audioRef,
            mimeType: params.audioMimeType,
            keyterms: shopContext.keyterms,
            localeHint: shop.preferredLocale,
            timeoutMs: 3000,
          })) ??
          (await this.deps.fallbackAsr.transcribe({
            audioBytes: audioRef,
            mimeType: params.audioMimeType,
            keyterms: shopContext.keyterms,
            localeHint: shop.preferredLocale,
            timeoutMs: 3000,
          }));
        if (asr) {
          escalatedAsrProvider = asr.provider;
          const rec = await this.deps.extractor.reconcileTranscript({
            asrTranscript: asr.transcript,
            primaryDraft: null,
            shopContext,
            shopLocale: shop.preferredLocale,
            activeScreenContext: params.meta.activeScreenContext,
          });
          extraction = rec.result;
          primaryModel = rec.model;
        } else {
          const prim = await this.deps.extractor.extractVoiceTurn({
            audioBytes: audioRef,
            mimeType: params.audioMimeType,
            shopContext,
            shopLocale: shop.preferredLocale,
            activeScreenContext: params.meta.activeScreenContext,
          });
          extraction = prim.result;
          primaryModel = prim.model;
        }
      } else {
        // Primary single-hop Gemini 3 Flash
        const prim = await this.deps.extractor.extractVoiceTurn({
          audioBytes: audioRef,
          mimeType: params.audioMimeType,
          shopContext,
          shopLocale: shop.preferredLocale,
          activeScreenContext: params.meta.activeScreenContext,
        });
        extraction = prim.result;
        primaryModel = prim.model;

        // Deterministic Adaptive Escalation Triggers
        if (
          shouldEscalateToIndicAsr({
            strategy: shop.voicePipelineFlag,
            snrDb: params.meta.audioSnrDb,
            extraction,
          })
        ) {
          const asr =
            (await this.deps.primaryAsr.transcribe({
              audioBytes: audioRef,
              mimeType: params.audioMimeType,
              keyterms: shopContext.keyterms,
              localeHint: extraction.detected_locale,
              timeoutMs: 2500,
            })) ??
            (await this.deps.fallbackAsr.transcribe({
              audioBytes: audioRef,
              mimeType: params.audioMimeType,
              keyterms: shopContext.keyterms,
              localeHint: extraction.detected_locale,
              timeoutMs: 2500,
            }));

          if (asr) {
            escalatedAsrProvider = asr.provider;
            const reconciled = await this.deps.extractor.reconcileTranscript({
              asrTranscript: asr.transcript,
              primaryDraft: extraction,
              shopContext,
              shopLocale: extraction.detected_locale,
              activeScreenContext: params.meta.activeScreenContext,
            });
            const disagreement = detectCrossModelDisagreement(extraction, reconciled.result);
            extraction = reconciled.result;
            primaryModel = `${primaryModel}+${asr.provider}`;
            if (disagreement.hasDisagreement) {
              forceClarifyConfidence = disagreement.clampedConfidence; // 0.65 (< 0.80)
              disagreementChips = disagreement.disagreementChips;
              disagreementQuestion = disagreement.clarificationQuestion;
            }
          }
        }
      }

      const aiLatencyMs = Date.now() - aiStartMs;
      const voiceTurnId = generateUlid(startedAtMs);
      const ageMs = Math.max(0, startedAtMs - params.meta.clientRecordedAtMs);
      const suppressTtsAudio = params.meta.offlineReplayed && ageMs > 20_000;

      // 3. Noise retry fast exit (zero ledger mutations)
      const shouldDeferTts = Boolean(params.meta.deferTts && !suppressTtsAudio);
      if (extraction.acoustic_quality === 'UNINTELLIGIBLE' || extraction.intent === 'NOISE_RETRY') {
        const reply = buildNoiseRetryReply(extraction.detected_locale);
        const ttsRes = shouldDeferTts
          ? this.buildDeferredTtsPayload(reply, extraction.detected_locale)
          : await this.deps.tts.synthesize({
              text: reply,
              locale: extraction.detected_locale,
              suppressAudio: suppressTtsAudio,
            });
        await this.persistVoiceTurn({
          id: voiceTurnId,
          shopId: shop.id,
          idempotencyKey: params.meta.idempotencyKey,
          durationMs: params.meta.audioDurationMs,
          snrDb: params.meta.audioSnrDb,
          primaryModel,
          escalatedAsrProvider,
          ttsProvider: ttsRes.payload.provider,
          locale: extraction.detected_locale,
          transcript: extraction.raw_transcript || '[noisy]',
          intent: 'NOISE_RETRY',
          confidence: 0.2,
          gateOutcome: 'NOISE_RETRY',
          pendingDraft: null,
          spokenReply: ttsRes.payload.spokenText,
          entityType: null,
          entityId: null,
          latencyTotalMs: Date.now() - startedAtMs,
          latencyAiMs: aiLatencyMs,
          latencyTtsMs: ttsRes.latencyMs,
        });
        return {
          deduplicated: false,
          ttsChars: ttsRes.payload.spokenText.length,
          response: {
            voiceTurnId,
            intent: 'NOISE_RETRY',
            gateOutcome: 'NOISE_RETRY',
            transcript: extraction.raw_transcript || '',
            confidence: 0.2,
            tts: ttsRes.payload,
          },
        };
      }

      // 3.5 Deterministic rescue for misclassified analytics/hisaab/stock queries with no amount/items
      const rawHasBillPayload =
        (extraction.explicit_total_inr != null && extraction.explicit_total_inr > 0) ||
        extraction.items.length > 0;
      if (
        !rawHasBillPayload &&
        ['CLARIFY_NEEDED', 'LOG_SALE_OR_UDHAAR', 'SETTLE_UDHAAR', 'LOG_EXPENSE'].includes(
          extraction.intent,
        )
      ) {
        const rescuedQuery = inferStoreQueryFromTranscript({
          transcript: extraction.raw_transcript,
          activeScreenContext: params.meta.activeScreenContext,
        });
        if (rescuedQuery) {
          extraction.intent = rescuedQuery.intent;
          extraction.intent_confidence = Math.max(0.92, extraction.intent_confidence);
          if (rescuedQuery.intent === 'QUERY_STORE_ANALYTICS') {
            extraction.analytics_query = {
              focus: rescuedQuery.focus,
              time_range: rescuedQuery.timeRange,
            };
          }
          disagreementChips = undefined;
          disagreementQuestion = undefined;
          forceClarifyConfidence = null;
        }
      }

      // 4. Optimistic UPI Payment Default + Confidence & Disagreement Gate Check
      let assumedPaymentDefaultMode: 'UPI' | null = null;
      const hasUsableAmount =
        (extraction.explicit_total_inr != null && extraction.explicit_total_inr > 0) ||
        extraction.items.length > 0;
      const clarifyOpts = extraction.clarification_options ?? [];
      const isPaymentClarifyOnly =
        clarifyOpts.length === 0 || clarifyOpts.every((o) => o.field === 'payment_mode');
      const eligibleForUpiAutoDefault = [
        'LOG_SALE_OR_UDHAAR',
        'SETTLE_UDHAAR',
        'SETTLE_JOB_CARD',
        'LOG_EXPENSE',
        'LOG_RETURN_REFUND',
        'CLARIFY_NEEDED',
      ].includes(extraction.intent);

      const { gateThreshold } = computeEffectiveConfidence(
        extraction,
        params.meta.offlineReplayed,
        ageMs
      );

      if (
        !disagreementChips &&
        eligibleForUpiAutoDefault &&
        hasUsableAmount &&
        extraction.payment_splits.length === 0 &&
        extraction.amount_confidence >= gateThreshold &&
        (extraction.intent === 'CLARIFY_NEEDED'
          ? isPaymentClarifyOnly && extraction.intent_confidence >= 0.7
          : extraction.intent_confidence >= gateThreshold) &&
        (extraction.intent === 'SETTLE_UDHAAR' ? extraction.party_confidence >= gateThreshold : true)
      ) {
        if (extraction.intent === 'CLARIFY_NEEDED') {
          extraction.intent = 'LOG_SALE_OR_UDHAAR';
          extraction.intent_confidence = Math.max(0.92, extraction.intent_confidence);
        }
        extraction.payment_splits = [
          {
            mode: 'UPI',
            amount_inr: extraction.explicit_total_inr ?? null,
            is_remainder: true,
          },
        ];
        extraction.payment_mode_confidence = 0.92;
        assumedPaymentDefaultMode = 'UPI';
      }

      const { effectiveConfidence: computedConf } = computeEffectiveConfidence(
        extraction,
        params.meta.offlineReplayed,
        ageMs
      );
      const effectiveConfidence =
        forceClarifyConfidence !== null
          ? Math.min(computedConf, forceClarifyConfidence)
          : computedConf;

      if (
        disagreementChips ||
        extraction.intent === 'CLARIFY_NEEDED' ||
        effectiveConfidence < gateThreshold
      ) {
        const chips =
          disagreementChips ??
          this.buildClarificationChipsFromExtraction(extraction);
        const question =
          disagreementQuestion ??
          extraction.clarification_question ??
          (extraction.explicit_total_inr
            ? `${formatInr(rupeesToPaise(extraction.explicit_total_inr))} Cash mila, UPI ya Udhaar likhna hai?`
            : 'Kripya confirm karein — yeh Cash tha, UPI ya Udhaar?');

        return this.emitClarificationResponse({
          voiceTurnId,
          shopId: shop.id,
          idempotencyKey: params.meta.idempotencyKey,
          meta: params.meta,
          primaryModel,
          escalatedAsrProvider,
          extraction,
          effectiveConfidence,
          question,
          chips,
          aiLatencyMs,
          startedAtMs,
          suppressTtsAudio,
          businessDateIst: params.meta.businessDateIst,
        });
      }

      // 4.5 Spoken correction patch on a pending (uncommitted) clarification draft (e.g. "450 nahi 550 tha")
      if (
        extraction.intent === 'CORRECT_LAST' &&
        extraction.correction_patch &&
        shopContext.lastVoiceTurn &&
        !shopContext.lastVoiceTurn.resultEntityId &&
        shopContext.pendingClarificationDraft &&
        typeof shopContext.pendingClarificationDraft === 'object' &&
        'extraction' in shopContext.pendingClarificationDraft
      ) {
        const patch = extraction.correction_patch;
        const patchedExtraction = structuredClone(
          shopContext.pendingClarificationDraft.extraction as VoiceExtractionResult
        );
        patchedExtraction.detected_locale = extraction.detected_locale;
        patchedExtraction.raw_transcript = extraction.raw_transcript;

        if (patch.field === 'TOTAL_AMOUNT' && patch.new_amount_inr != null) {
          patchedExtraction.explicit_total_inr = patch.new_amount_inr;
          patchedExtraction.amount_confidence = 1.0;
          if (patchedExtraction.payment_splits.length === 1) {
            patchedExtraction.payment_splits[0]!.amount_inr = patch.new_amount_inr;
          }
        } else if (patch.field === 'PARTY_NAME' && patch.new_party_name) {
          patchedExtraction.party_ref = {
            matched_party_id: null,
            spoken_name: patch.new_party_name,
            role: patchedExtraction.party_ref?.role ?? 'CUSTOMER',
          };
          patchedExtraction.party_confidence = 1.0;
        } else if (patch.field === 'PAYMENT_MODE' && patch.new_payment_mode) {
          patchedExtraction.payment_splits = [
            {
              mode: patch.new_payment_mode,
              amount_inr: patchedExtraction.explicit_total_inr ?? null,
              is_remainder: true,
            },
          ];
          patchedExtraction.payment_mode_confidence = 1.0;
        }

        await this.deps.db
          .prepare(`UPDATE voice_turns SET pending_draft_json = NULL WHERE shop_id = ?1 AND id = ?2`)
          .bind(shop.id, shopContext.lastVoiceTurn.id)
          .run();

        if (patchedExtraction.explicit_total_inr || patchedExtraction.items.length > 0) {
          let patchDefaultedUpi: 'UPI' | null = null;
          if (patchedExtraction.payment_splits.length === 0) {
            patchedExtraction.payment_splits = [
              {
                mode: 'UPI',
                amount_inr: patchedExtraction.explicit_total_inr ?? null,
                is_remainder: true,
              },
            ];
            patchedExtraction.payment_mode_confidence = 0.92;
            patchDefaultedUpi = 'UPI';
          }
          patchedExtraction.intent =
            patchedExtraction.intent === 'CLARIFY_NEEDED'
              ? 'LOG_SALE_OR_UDHAAR'
              : patchedExtraction.intent;
          patchedExtraction.intent_confidence = 0.96;
          const committed = await this.executeIntentAction({
            voiceTurnId,
            auth: params.auth,
            meta: params.meta,
            shopContext,
            extraction: patchedExtraction,
            effectiveConfidence: 0.96,
            primaryModel,
            escalatedAsrProvider,
            aiLatencyMs,
            startedAtMs,
            suppressTtsAudio,
            intakeImageBytes: params.intakeImageBytes ?? null,
            intakeImageMimeType: params.intakeImageMimeType ?? null,
            assumedPaymentDefaultMode: patchDefaultedUpi,
          });
          committed.response.replacesPendingTurnId = shopContext.lastVoiceTurn.id;
          return committed;
        }

        const patchedChips = this.buildClarificationChipsFromExtraction(patchedExtraction);
        const patchedAmtLabel = patchedExtraction.explicit_total_inr
          ? `${formatInr(rupeesToPaise(patchedExtraction.explicit_total_inr))} `
          : '';
        const patchedPartyLabel = patchedExtraction.party_ref?.spoken_name
          ? `${patchedExtraction.party_ref.spoken_name} ka `
          : '';
        const patchedQuestion = `${patchedPartyLabel}${patchedAmtLabel}Cash mila, UPI ya Udhaar likhna hai?`.trim();

        const clarifyRes = await this.emitClarificationResponse({
          voiceTurnId,
          shopId: shop.id,
          idempotencyKey: params.meta.idempotencyKey,
          meta: params.meta,
          primaryModel,
          escalatedAsrProvider,
          extraction: patchedExtraction,
          effectiveConfidence: 0.72,
          question: patchedQuestion,
          chips: patchedChips,
          aiLatencyMs,
          startedAtMs,
          suppressTtsAudio,
          businessDateIst: params.meta.businessDateIst,
        });
        clarifyRes.response.replacesPendingTurnId = shopContext.lastVoiceTurn.id;
        return clarifyRes;
      }

      // 5. Execute Intent Domain Action
      return await this.executeIntentAction({
        voiceTurnId,
        auth: params.auth,
        meta: params.meta,
        shopContext,
        extraction,
        effectiveConfidence,
        primaryModel,
        escalatedAsrProvider,
        aiLatencyMs,
        startedAtMs,
        suppressTtsAudio,
        intakeImageBytes: params.intakeImageBytes ?? null,
        intakeImageMimeType: params.intakeImageMimeType ?? null,
        assumedPaymentDefaultMode,
      });
    } finally {
      // Zero persistent voice audio storage invariant
      audioRef = null;
      void audioRef;
    }
  }

  private buildDeferredTtsPayload(
    text: string,
    locale: SupportedLocale
  ): { payload: TtsResponsePayload; latencyMs: number } {
    const words = (text || 'Ho gaya!').trim().split(/\s+/).filter(Boolean);
    const spokenText = words.length <= 15 ? words.join(' ') : words.slice(0, 15).join(' ');
    return {
      payload: {
        mode: 'CLIENT_SPEECH_SYNTHESIS',
        provider: 'client-webspeech',
        locale,
        spokenText,
      },
      latencyMs: 0,
    };
  }

  private buildClarificationChipsFromExtraction(
    extraction: VoiceExtractionResult
  ): ClarificationChip[] {
    const opts = extraction.clarification_options ?? [];
    const isPaymentAmbiguity =
      opts.length === 0 ||
      opts.some((o) => o.field === 'payment_mode');

    if (opts.length >= 2 && !isPaymentAmbiguity) {
      const c1 = opts[0]!;
      const c2 = opts[1]!;
      return [
        {
          chipId: 'opt_1',
          label: c1.label,
          patchPayload: { field: c1.field, value: c1.value },
          semanticTone: c1.value === 'UDHAAR' ? 'AMBER' : 'EMERALD',
        },
        {
          chipId: 'opt_2',
          label: c2.label,
          patchPayload: { field: c2.field, value: c2.value },
          semanticTone: c2.value === 'UDHAAR' ? 'AMBER' : 'EMERALD',
        },
      ];
    }

    const amt = extraction.explicit_total_inr
      ? `${formatInr(rupeesToPaise(extraction.explicit_total_inr))} `
      : '';
    return [
      {
        chipId: 'cash_chip',
        label: `${amt}Cash Mila`,
        patchPayload: { field: 'payment_mode', value: 'CASH' },
        semanticTone: 'EMERALD',
      },
      {
        chipId: 'upi_chip',
        label: `${amt}UPI Mila`,
        patchPayload: { field: 'payment_mode', value: 'UPI' },
        semanticTone: 'EMERALD',
      },
      {
        chipId: 'udhaar_chip',
        label: `${amt}Udhaar Likho`,
        patchPayload: { field: 'payment_mode', value: 'UDHAAR' },
        semanticTone: 'AMBER',
      },
    ];
  }

  private buildClarificationDraftPreview(
    extraction: VoiceExtractionResult,
    businessDateIst: string
  ): ClarificationDraftPreview {
    const { items, totalPaise } = normalizeItemsAndAudit(extraction);
    const firstMode = extraction.payment_splits[0]?.mode ?? null;
    const summary =
      items.length > 0
        ? items.map((i) => `${i.itemName} (${i.qtyMilli / 1000} ${i.unitLabel})`).join(', ')
        : extraction.intent === 'SETTLE_UDHAAR'
          ? 'Udhaar Jama'
          : 'Counter Bill';
    return {
      partyId: extraction.party_ref?.matched_party_id ?? null,
      partyName: extraction.party_ref?.spoken_name ?? null,
      totalAmountPaise: totalPaise,
      itemsSummary: summary.slice(0, 120),
      txType: extraction.intent === 'SETTLE_UDHAAR' ? 'UDHAAR_RECEIVED' : 'SALE_BILL',
      businessDateIst,
      paymentMode: firstMode,
    };
  }

  private async emitClarificationResponse(params: {
    voiceTurnId: string;
    shopId: string;
    idempotencyKey: string;
    meta: VoiceTurnMeta;
    primaryModel: string;
    escalatedAsrProvider: string | null;
    extraction: VoiceExtractionResult;
    effectiveConfidence: number;
    question: string;
    chips: ClarificationChip[];
    aiLatencyMs: number;
    startedAtMs: number;
    suppressTtsAudio: boolean;
    businessDateIst: string;
    extraDraftFields?: Record<string, unknown>;
  }): Promise<{ response: VoiceTurnResponseDto; deduplicated: boolean; ttsChars: number }> {
    const shouldDeferTts = Boolean(params.meta.deferTts && !params.suppressTtsAudio);
    const ttsRes = shouldDeferTts
      ? this.buildDeferredTtsPayload(params.question, params.extraction.detected_locale)
      : await this.deps.tts.synthesize({
          text: params.question,
          locale: params.extraction.detected_locale,
          suppressAudio: params.suppressTtsAudio,
        });

    const pendingDraft = {
      extraction: params.extraction,
      businessDateIst: params.businessDateIst,
      ...(params.extraDraftFields ?? {}),
    };

    await this.persistVoiceTurn({
      id: params.voiceTurnId,
      shopId: params.shopId,
      idempotencyKey: params.idempotencyKey,
      durationMs: params.meta.audioDurationMs,
      snrDb: params.meta.audioSnrDb,
      primaryModel: params.primaryModel,
      escalatedAsrProvider: params.escalatedAsrProvider,
      ttsProvider: ttsRes.payload.provider,
      locale: params.extraction.detected_locale,
      transcript: params.extraction.raw_transcript,
      intent: params.extraction.intent,
      confidence: params.effectiveConfidence,
      gateOutcome: 'CLARIFICATION_ASKED',
      pendingDraft,
      spokenReply: ttsRes.payload.spokenText,
      entityType: null,
      entityId: null,
      latencyTotalMs: Date.now() - params.startedAtMs,
      latencyAiMs: params.aiLatencyMs,
      latencyTtsMs: ttsRes.latencyMs,
    });

    return {
      deduplicated: false,
      ttsChars: ttsRes.payload.spokenText.length,
      response: {
        voiceTurnId: params.voiceTurnId,
        intent: params.extraction.intent,
        gateOutcome: 'CLARIFICATION_ASKED',
        transcript: params.extraction.raw_transcript,
        confidence: params.effectiveConfidence,
        tts: ttsRes.payload,
        clarificationQuestion: params.question,
        clarificationChips: params.chips,
        clarificationDraftPreview: this.buildClarificationDraftPreview(
          params.extraction,
          params.businessDateIst
        ),
      },
    };
  }

  private async executeIntentAction(params: {
    voiceTurnId: string;
    auth: AuthenticatedSession;
    meta: VoiceTurnMeta;
    shopContext: ShopPromptContext;
    extraction: VoiceExtractionResult;
    effectiveConfidence: number;
    primaryModel: string;
    escalatedAsrProvider: string | null;
    aiLatencyMs: number;
    startedAtMs: number;
    suppressTtsAudio: boolean;
    intakeImageBytes: ArrayBuffer | null;
    intakeImageMimeType: string | null;
    assumedPaymentDefaultMode?: 'UPI' | null;
  }): Promise<{ response: VoiceTurnResponseDto; deduplicated: boolean; ttsChars: number }> {
    const { auth, extraction, meta, voiceTurnId } = params;
    const { shop, sessionId } = auth;
    const parties = await listShopParties(this.deps.db, shop.id);
    const partyCandidates: PartyCandidate[] = parties.map((p) => ({
      id: p.id,
      displayName: p.displayName,
      disambiguatorTag: p.disambiguatorTag,
      fullLabel: p.fullLabel,
      normalizedName: p.normalizedName,
      phoneticPrimary: computeIndicPhoneticCode(p.displayName),
      receivablePaise: p.receivablePaise,
      payablePaise: p.payablePaise,
    }));

    // Helper for duplicate-safe party resolution
    const resolveOrAskParty = async (
      partyRef: VoiceExtractionResult['party_ref']
    ): Promise<
      | { ok: true; partyId: string | null; partyLabel: string | null; phoneE164: string | null; gstin: string | null }
      | { ok: false; chips: [ClarificationChip, ClarificationChip]; question: string }
    > => {
      if (meta.focusedPartyId && (!partyRef || !partyRef.spoken_name)) {
        const fp = parties.find((p) => p.id === meta.focusedPartyId);
        if (fp) {
          return {
            ok: true,
            partyId: fp.id,
            partyLabel: fp.fullLabel,
            phoneE164: fp.phoneE164,
            gstin: fp.gstin,
          };
        }
      }
      if (!partyRef) {
        return { ok: true, partyId: null, partyLabel: null, phoneE164: null, gstin: null };
      }
      if (partyRef.matched_party_id) {
        const direct = parties.find((p) => p.id === partyRef.matched_party_id);
        if (direct) {
          return {
            ok: true,
            partyId: direct.id,
            partyLabel: direct.fullLabel,
            phoneE164: direct.phoneE164,
            gstin: direct.gstin,
          };
        }
      }
      const res = resolveShopParty(partyRef.spoken_name, partyRef.spoken_tag ?? null, partyCandidates);
      if (res.status === 'AMBIGUOUS_DUPLICATE') {
        const [a, b] = res.candidates;
        return {
          ok: false,
          question: `${a.fullLabel} ya ${b.fullLabel}?`,
          chips: [
            {
              chipId: 'party_a',
              label: a.fullLabel,
              patchPayload: { field: 'party_id', value: a.id },
              semanticTone: 'NEUTRAL',
            },
            {
              chipId: 'party_b',
              label: b.fullLabel,
              patchPayload: { field: 'party_id', value: b.id },
              semanticTone: 'NEUTRAL',
            },
          ],
        };
      }
      if (res.status === 'MATCHED_SINGLE') {
        const matched = parties.find((p) => p.id === res.party.id)!;
        return {
          ok: true,
          partyId: matched.id,
          partyLabel: matched.fullLabel,
          phoneE164: matched.phoneE164,
          gstin: matched.gstin,
        };
      }
      const created = await findOrCreateParty({
        db: this.deps.db,
        shopId: shop.id,
        displayName: res.suggestedName,
        disambiguatorTag: res.suggestedTag,
        partyType: partyRef.role === 'SUPPLIER' ? 'SUPPLIER' : 'CUSTOMER',
      });
      return {
        ok: true,
        partyId: created.id,
        partyLabel: created.fullLabel,
        phoneE164: created.phoneE164,
        gstin: created.gstin,
      };
    };

    const replyText = extraction.spoken_confirmation_draft || 'Ho gaya!';
    let gateOutcome: VoiceTurnResponseDto['gateOutcome'] = 'COMMITTED';
    let entityType: string | null = null;
    let entityId: string | null = null;
    let committedTransaction: VoiceTurnResponseDto['committedTransaction'];
    let updatedJobCard: VoiceTurnResponseDto['updatedJobCard'];
    let stagedStockIn: VoiceTurnResponseDto['stagedStockIn'];
    let reconciledGalla: VoiceTurnResponseDto['reconciledGalla'];
    let createdExpense: VoiceTurnResponseDto['createdExpense'];
    let updatedShopProfile: ShopProfileDto | undefined;
    let dueReminders: VoiceTurnResponseDto['dueReminders'];
    let stockQueryItems: VoiceTurnResponseDto['stockQueryItems'];
    let updatedInventoryItems: VoiceTurnResponseDto['updatedInventoryItems'];
    let analyticsHighlightCard: VoiceTurnResponseDto['analyticsHighlightCard'];
    let undoToken: VoiceTurnResponseDto['undoToken'];
    let quickSwitch: VoiceTurnResponseDto['quickSwitch'];
    let whatsappReadyAction: VoiceTurnResponseDto['whatsappReadyAction'];
    let spokenReply = replyText;
    let assumedMode = params.assumedPaymentDefaultMode ?? null;

    switch (extraction.intent) {
      case 'ONBOARD_SHOP': {
        const ob = extraction.onboarding;
        const parsedTrade = TradeCategorySchema.safeParse(ob?.trade_category);
        const tradeCategory: TradeCategory = parsedTrade.success ? parsedTrade.data : 'GENERAL_RETAIL';
        const cfg = TRADE_VERTICAL_CONFIG[tradeCategory];
        const shopName = ob?.shop_name?.trim() || shop.shopName;
        const city = ob?.city_locality?.trim() || shop.cityLocality;
        const nowMs = Date.now();

        await this.deps.db.batch([
          this.deps.db
            .prepare(
              `UPDATE shops
               SET shop_name = ?1, trade_category = ?2, primary_vertical_mode = ?3,
                   enable_job_cards = ?4, enable_inventory = ?5, city_locality = ?6,
                   preferred_locale = ?7, onboarding_step = 'UPI_SETUP', updated_at_ms = ?8
               WHERE id = ?9`
            )
            .bind(
              shopName,
              tradeCategory,
              cfg.primaryVerticalMode,
              cfg.enableJobCards ? 1 : 0,
              cfg.enableInventory ? 1 : 0,
              city,
              extraction.detected_locale,
              nowMs,
              shop.id
            ),
          this.deps.db
            .prepare(
              `INSERT INTO audit_logs (
                id, shop_id, actor_session_id, action_type, entity_type, entity_id,
                before_snapshot_json, after_snapshot_json, created_at_ms
              ) VALUES (?1, ?2, ?3, 'SHOP_ONBOARDED', 'SHOP', ?2, NULL, ?4, ?5)`
            )
            .bind(
              generateUlid(nowMs),
              shop.id,
              sessionId,
              JSON.stringify({ shopName, tradeCategory, mode: cfg.primaryVerticalMode }),
              nowMs
            ),
        ]);

        updatedShopProfile = {
          ...shop,
          shopName,
          tradeCategory,
          primaryVerticalMode: cfg.primaryVerticalMode,
          enableJobCards: cfg.enableJobCards,
          enableInventory: cfg.enableInventory,
          cityLocality: city,
          preferredLocale: extraction.detected_locale,
          onboardingStep: 'UPI_SETUP',
        };
        entityType = 'SHOP';
        entityId = shop.id;
        break;
      }

      case 'LOG_SALE_OR_UDHAAR': {
        const partyRes = await resolveOrAskParty(extraction.party_ref);
        if (!partyRes.ok) {
          return this.emitClarificationResponse({
            voiceTurnId,
            shopId: shop.id,
            idempotencyKey: meta.idempotencyKey,
            meta,
            primaryModel: params.primaryModel,
            escalatedAsrProvider: params.escalatedAsrProvider,
            extraction,
            effectiveConfidence: 0.72,
            question: partyRes.question,
            chips: partyRes.chips,
            aiLatencyMs: params.aiLatencyMs,
            startedAtMs: params.startedAtMs,
            suppressTtsAudio: params.suppressTtsAudio,
            businessDateIst: meta.businessDateIst,
          });
        }

        const { items, totalPaise } = normalizeItemsAndAudit(extraction);
        if (totalPaise <= 0) {
          return this.emitClarificationResponse({
            voiceTurnId,
            shopId: shop.id,
            idempotencyKey: meta.idempotencyKey,
            meta,
            primaryModel: params.primaryModel,
            escalatedAsrProvider: params.escalatedAsrProvider,
            extraction,
            effectiveConfidence: 0.65,
            question: 'Kitne rupaye ka bill likhna hai?',
            chips: [
              { chipId: 'amt_100', label: '₹100 Cash', patchPayload: { field: 'explicit_total_inr', value: '100' }, semanticTone: 'EMERALD' },
              { chipId: 'amt_200', label: '₹200 Cash', patchPayload: { field: 'explicit_total_inr', value: '200' }, semanticTone: 'EMERALD' },
            ],
            aiLatencyMs: params.aiLatencyMs,
            startedAtMs: params.startedAtMs,
            suppressTtsAudio: params.suppressTtsAudio,
            businessDateIst: meta.businessDateIst,
          });
        }

        let legs = buildPaymentSplits(totalPaise, extraction.payment_splits, meta.businessDateIst);
        if (legs.length === 0) {
          legs = [{ paymentMode: 'UPI', amountPaise: totalPaise }];
          assumedMode = 'UPI';
        }

        const hasUdhaar = legs.some((l) => l.paymentMode === 'UDHAAR');
        let resolvedPartyId = partyRes.partyId;
        let resolvedPartyLabel = partyRes.partyLabel;
        if (hasUdhaar && !resolvedPartyId) {
          const walkIn = await findOrCreateParty({
            db: this.deps.db,
            shopId: shop.id,
            displayName: 'Walk-in Customer',
            partyType: 'CUSTOMER',
          });
          resolvedPartyId = walkIn.id;
          resolvedPartyLabel = walkIn.fullLabel;
        }

        const txType = items.length === 0 && hasUdhaar && legs.length === 1 ? 'UDHAAR_GIVEN' : 'SALE_BILL';
        const { transaction } = await commitTransaction(this.deps.db, {
          shop,
          sessionId,
          idempotencyKey: meta.idempotencyKey,
          txType,
          sourceChannel: 'VOICE',
          businessDateIst: meta.businessDateIst,
          partyId: resolvedPartyId,
          partyName: resolvedPartyLabel,
          partyGstin: partyRes.gstin,
          items,
          totalAmountPaise: totalPaise,
          paymentLegs: legs,
          voiceTurnId,
        });

        committedTransaction = transaction;
        entityType = 'TRANSACTION';
        entityId = transaction.id;
        if (shop.enableInventory && transaction.items && transaction.items.length > 0) {
          const txItemIds = transaction.items
            .map((it) => it.inventoryItemId)
            .filter((id): id is string => Boolean(id));
          if (txItemIds.length > 0) {
            updatedInventoryItems = await listInventoryItemsByIds(this.deps.db, shop.id, txItemIds);
          }
        }
        undoToken = { entityType: 'TRANSACTION', entityId: transaction.id, expiresAtMs: transaction.undoExpiresAtMs };
        if (assumedMode === 'UPI') {
          quickSwitch = buildPaymentModeQuickSwitch({
            entityType: 'TRANSACTION',
            entityId: transaction.id,
            selectedMode: 'UPI',
            includeUdhaar: true,
            assumedReason: 'UPI default save hua • Badlein',
          });
        }
        spokenReply = buildCommittedTransactionReply({
          locale: extraction.detected_locale,
          tx: transaction,
          action: 'SAVE',
        });

        const upiUri =
          shop.upiVpa && transaction.udhaarBalancePaise > 0
            ? buildUpiUri({
                upiVpa: shop.upiVpa,
                payeeName: shop.upiPayeeName || shop.shopName,
                amountPaise: transaction.udhaarBalancePaise,
                note: transaction.invoiceNumber ?? 'BoloKhata Bill',
              })
            : undefined;
        whatsappReadyAction = {
          buttonLabel: 'WhatsApp Bill Bhejein',
          recipientPhoneE164: partyRes.phoneE164 ?? undefined,
          upiUri,
          messageBody: buildWhatsAppBillMessage({
            locale: extraction.detected_locale,
            shopName: shop.shopName,
            partyName: partyRes.partyLabel,
            invoiceNumber: transaction.invoiceNumber,
            itemsSummary: transaction.itemsSummary,
            totalPaise: transaction.totalAmountPaise,
            paidPaise: transaction.cashPaidPaise + transaction.upiPaidPaise,
            udhaarBalancePaise: transaction.udhaarBalancePaise,
            upiUri,
          }),
        };
        break;
      }

      case 'SETTLE_UDHAAR': {
        const partyRes = await resolveOrAskParty(extraction.party_ref);
        if (!partyRes.ok) {
          return this.emitClarificationResponse({
            voiceTurnId,
            shopId: shop.id,
            idempotencyKey: meta.idempotencyKey,
            meta,
            primaryModel: params.primaryModel,
            escalatedAsrProvider: params.escalatedAsrProvider,
            extraction,
            effectiveConfidence: 0.72,
            question: partyRes.question,
            chips: partyRes.chips,
            aiLatencyMs: params.aiLatencyMs,
            startedAtMs: params.startedAtMs,
            suppressTtsAudio: params.suppressTtsAudio,
            businessDateIst: meta.businessDateIst,
          });
        }
        const totalPaise = rupeesToPaise(extraction.explicit_total_inr ?? 0);
        if (!partyRes.partyId || totalPaise <= 0) {
          spokenReply = 'Customer ka naam aur jama rakam dobara boliye.';
          gateOutcome = 'QUERY_ANSWERED';
          break;
        }
        const isSupplier = extraction.party_ref?.role === 'SUPPLIER';
        const explicitMode = extraction.payment_splits[0]?.mode;
        const mode: 'CASH' | 'UPI' = explicitMode === 'CASH' ? 'CASH' : 'UPI';
        const modeWasAssumed = !explicitMode;
        const { transaction } = await commitTransaction(this.deps.db, {
          shop,
          sessionId,
          idempotencyKey: meta.idempotencyKey,
          txType: isSupplier ? 'SUPPLIER_PAID' : 'UDHAAR_RECEIVED',
          sourceChannel: 'VOICE',
          businessDateIst: meta.businessDateIst,
          partyId: partyRes.partyId,
          partyName: partyRes.partyLabel,
          items: [],
          totalAmountPaise: totalPaise,
          paymentLegs: [{ paymentMode: mode, amountPaise: totalPaise }],
          voiceTurnId,
        });
        committedTransaction = transaction;
        entityType = 'TRANSACTION';
        entityId = transaction.id;
        if (shop.enableInventory && transaction.items && transaction.items.length > 0) {
          const txItemIds = transaction.items
            .map((it) => it.inventoryItemId)
            .filter((id): id is string => Boolean(id));
          if (txItemIds.length > 0) {
            updatedInventoryItems = await listInventoryItemsByIds(this.deps.db, shop.id, txItemIds);
          }
        }
        undoToken = { entityType: 'TRANSACTION', entityId: transaction.id, expiresAtMs: transaction.undoExpiresAtMs };
        if (modeWasAssumed || assumedMode === 'UPI') {
          quickSwitch = buildPaymentModeQuickSwitch({
            entityType: 'TRANSACTION',
            entityId: transaction.id,
            selectedMode: mode,
            includeUdhaar: false,
            assumedReason: 'UPI jama default • Badlein',
          });
        }
        spokenReply = buildCommittedTransactionReply({
          locale: extraction.detected_locale,
          tx: transaction,
          action: 'SETTLE',
        });
        break;
      }

      case 'CREATE_JOB_CARD': {
        const jc = extraction.job_card;
        const partyName = extraction.party_ref?.spoken_name || 'Customer';
        const subject = jc?.subject_description || 'Service Item';
        const work = jc?.work_instructions || extraction.raw_transcript;
        const promisedIst = jc?.promised_date_ist
          ? (resolveRelativeIstDate(jc.promised_date_ist, meta.businessDateIst) ?? jc.promised_date_ist)
          : jc?.promised_label
            ? resolveRelativeIstDate(jc.promised_label, meta.businessDateIst)
            : null;
        const jobIdHint = generateUlid(params.startedAtMs);
        let intakePhotoKey: string | null = null;
        if (params.intakeImageBytes && params.intakeImageMimeType) {
          const ext = params.intakeImageMimeType.includes('webp') ? 'webp' : 'jpg';
          intakePhotoKey = `shops/${shop.id}/jobs/${jobIdHint}/intake.${ext}`;
          await this.deps.mediaBucket.put(intakePhotoKey, params.intakeImageBytes, {
            httpMetadata: { contentType: params.intakeImageMimeType },
          });
        }
        const { jobCard } = await createJobCard({
          db: this.deps.db,
          shop,
          sessionId,
          idempotencyKey: meta.idempotencyKey,
          customerName: partyName,
          customerTag: extraction.party_ref?.spoken_tag ?? null,
          subjectDescription: subject,
          workInstructions: work,
          promisedDateIst: promisedIst,
          promisedLabel: jc?.promised_label ?? null,
          initialEstimatePaise: rupeesToPaise(jc?.estimate_inr ?? extraction.explicit_total_inr ?? 0),
          advancePaidPaise: rupeesToPaise(jc?.advance_inr ?? 0),
          advancePaymentMode: jc?.advance_mode ?? 'UPI',
          businessDateIst: meta.businessDateIst,
          intakePhotoR2Key: intakePhotoKey,
          voiceTurnId,
        });
        updatedJobCard = jobCard;
        entityType = 'JOB_CARD';
        entityId = jobCard.id;
        break;
      }

      case 'UPDATE_JOB_CARD':
      case 'COMPLETE_JOB_CARD':
      case 'SETTLE_JOB_CARD': {
        const openJobs = await listJobCards({ db: this.deps.db, shopId: shop.id });
        const targetId =
          extraction.job_card?.matched_job_id ??
          meta.focusedJobCardId ??
          this.findMatchingJobCardId(openJobs, extraction);

        if (!targetId) {
          gateOutcome = 'QUERY_ANSWERED';
          spokenReply = 'Kaunsa job card? Customer ya gaadi ka naam boliye.';
          break;
        }

        if (extraction.intent === 'UPDATE_JOB_CARD') {
          const added = extraction.items.map((it) => {
            const { qtyMilli, unitLabel } = normalizeSpokenUnitAndQty(it.qty, it.unit, extraction.raw_transcript);
            return {
              itemKind: (it.item_kind === 'LABOR_CHARGE' ? 'LABOR_CHARGE' : 'SPARE_PART') as
                | 'SPARE_PART'
                | 'LABOR_CHARGE',
              inventoryItemId: it.matched_sku_id ?? null,
              description: it.name,
              qtyMilli,
              unitLabel,
              unitPricePaise: rupeesToPaise(it.unit_price_inr ?? it.line_total_inr ?? 0),
            };
          });
          updatedJobCard = await addJobCardItems({
            db: this.deps.db,
            shopId: shop.id,
            sessionId,
            jobCardId: targetId,
            businessDateIst: meta.businessDateIst,
            voiceTurnId,
            items: added,
          });
          entityType = 'JOB_CARD';
          entityId = updatedJobCard.id;
        } else if (extraction.intent === 'COMPLETE_JOB_CARD') {
          const ready = await markJobCardReady({
            db: this.deps.db,
            shop,
            sessionId,
            jobCardId: targetId,
          });
          updatedJobCard = ready.jobCard;
          entityType = 'JOB_CARD';
          entityId = ready.jobCard.id;
          whatsappReadyAction = {
            buttonLabel: 'Send Pickup WhatsApp',
            recipientPhoneE164: ready.jobCard.customerPhoneE164 ?? undefined,
            messageBody: ready.whatsappMessage,
            upiUri: ready.upiUri,
          };
        } else {
          const targetJob = openJobs.find((j) => j.id === targetId);
          const duePaise = targetJob?.balanceDuePaise ?? rupeesToPaise(extraction.explicit_total_inr ?? 0);
          const jobModeWasAssumed = extraction.payment_splits.length === 0;
          const legs =
            duePaise > 0
              ? buildPaymentSplits(
                  duePaise,
                  extraction.payment_splits.length > 0
                    ? extraction.payment_splits
                    : [{ mode: 'UPI', amount_inr: duePaise / 100, is_remainder: true }],
                  meta.businessDateIst
                )
              : [];
          const settled = await settleJobCard({
            db: this.deps.db,
            shop,
            sessionId,
            jobCardId: targetId,
            idempotencyKey: meta.idempotencyKey,
            businessDateIst: meta.businessDateIst,
            paymentLegs: legs,
          });
          updatedJobCard = settled.jobCard;
          committedTransaction = settled.transaction ?? undefined;
          entityType = 'JOB_CARD';
          entityId = settled.jobCard.id;
          if (settled.transaction && (jobModeWasAssumed || assumedMode === 'UPI')) {
            quickSwitch = buildPaymentModeQuickSwitch({
              entityType: 'TRANSACTION',
              entityId: settled.transaction.id,
              selectedMode: 'UPI',
              includeUdhaar: true,
              assumedReason: 'Job bill UPI default • Badlein',
            });
          }
        }
        break;
      }

      case 'WALK_TALK_STOCK': {
        let walkSupplierId: string | null = null;
        if (extraction.party_ref?.spoken_name) {
          const supRes = await resolveOrAskParty({
            ...extraction.party_ref,
            role: 'SUPPLIER',
          });
          if (supRes.ok) {
            walkSupplierId = supRes.partyId;
          }
        }
        const counts = extraction.items.map((it) => {
          const { qtyMilli, unitLabel } = normalizeSpokenUnitAndQty(it.qty, it.unit, extraction.raw_transcript);
          return {
            itemName: it.name,
            qtyMilli,
            unitLabel,
            sellingPricePaise: it.unit_price_inr != null ? rupeesToPaise(it.unit_price_inr) : undefined,
          };
        });
        stockQueryItems = await upsertWalkTalkStock({
          db: this.deps.db,
          shopId: shop.id,
          businessDateIst: meta.businessDateIst,
          voiceTurnId,
          preferredSupplierPartyId: walkSupplierId,
          counts,
        });
        updatedInventoryItems = stockQueryItems;
        entityType = 'INVENTORY';
        entityId = stockQueryItems[0]?.id ?? null;
        if ((!extraction.spoken_confirmation_draft || extraction.spoken_confirmation_draft === 'Ho gaya!') && stockQueryItems[0]) {
          spokenReply = `${stockQueryItems[0].canonicalName} ${formatQtyMilli(stockQueryItems[0].currentQtyMilli)} ${stockQueryItems[0].unitLabel} stock mein save ho gaya.`;
        }
        break;
      }

      case 'VERIFY_STOCK_IN': {
        const { pendingStaging } = await listInventoryAndStaging({ db: this.deps.db, shopId: shop.id });
        const target = pendingStaging[0];
        if (!target) {
          gateOutcome = 'QUERY_ANSWERED';
          spokenReply = 'Koi pending supplier bill verify ke liye nahi hai.';
          break;
        }
        const approved = await approveStockInStaging({
          db: this.deps.db,
          shop,
          sessionId,
          stagingId: target.id,
          idempotencyKey: meta.idempotencyKey,
          businessDateIst: meta.businessDateIst,
          supplierPartyId: target.supplierPartyId,
          supplierName: target.supplierNameRaw ?? 'Supplier',
          lines: target.lines.map((l) => ({
            inventoryItemId: l.matchedInventoryItemId,
            itemName: l.itemName,
            qtyMilli: l.qtyMilli,
            unitLabel: l.unitLabel,
            purchaseUnitPricePaise: l.purchaseUnitPricePaise,
          })),
          paymentMode: target.suggestedPaymentMode,
          finalTotalPaise: target.computedTotalPaise,
        });
        stagedStockIn = approved.staging;
        committedTransaction = approved.transaction;
        const afterInv = await listInventoryAndStaging({ db: this.deps.db, shopId: shop.id });
        const approvedNames = new Set(target.lines.map((l) => l.itemName.trim().toLowerCase()));
        updatedInventoryItems = afterInv.items.filter((it) =>
          approvedNames.has(it.canonicalName.toLowerCase()) ||
          target.lines.some((l) => l.matchedInventoryItemId === it.id)
        );
        entityType = 'STOCK_STAGING';
        entityId = approved.staging.id;
        break;
      }

      case 'QUERY_STOCK': {
        gateOutcome = 'QUERY_ANSWERED';
        const { items } = await listInventoryAndStaging({ db: this.deps.db, shopId: shop.id });
        const askedName = extraction.items[0]?.name?.toLowerCase();
        if (askedName) {
          const matches = items.filter((i) => i.canonicalName.toLowerCase().includes(askedName));
          stockQueryItems = matches;
          if (matches[0]) {
            spokenReply = `${matches[0].canonicalName} ${formatQtyMilli(matches[0].currentQtyMilli)} ${matches[0].unitLabel} stock mein hai.`;
            analyticsHighlightCard = {
              focus: 'REORDER_NEEDED',
              range: 'TODAY',
              title: 'Stock Check',
              metricPrimary: `${matches[0].canonicalName}: ${formatQtyMilli(matches[0].currentQtyMilli)} ${matches[0].unitLabel}`,
              metricSecondary:
                matches.length > 1
                  ? `${matches.length} matching SKUs mile`
                  : matches[0].preferredSupplierName
                    ? `Supplier: ${matches[0].preferredSupplierName}`
                    : 'Live inventory balance',
              deepLinkTab: 'GALLA_INSIGHTS',
            };
          } else {
            spokenReply = `${extraction.items[0]?.name} stock mein nahi mila.`;
            analyticsHighlightCard = {
              focus: 'REORDER_NEEDED',
              range: 'TODAY',
              title: 'Stock Check',
              metricPrimary: `${extraction.items[0]?.name} catalog mein nahi mila`,
              metricSecondary: 'Maal tab mein Add SKU se jodein',
              deepLinkTab: 'GALLA_INSIGHTS',
            };
          }
        } else {
          const low = items.filter((i) => i.trackQuantity && i.currentQtyMilli <= i.lowStockThresholdMilli);
          stockQueryItems = low;
          spokenReply =
            low.length > 0
              ? `${low.length} item low stock hain: ${low.slice(0, 3).map((i) => i.canonicalName).join(', ')}.`
              : 'Sab tracked maal stock mein barabar hai.';
          analyticsHighlightCard = {
            focus: 'REORDER_NEEDED',
            range: 'TODAY',
            title: 'Stock Health Check',
            metricPrimary: low.length > 0 ? `${low.length} Low Stock Items` : 'Stock Barabar Hai',
            metricSecondary:
              low.length > 0
                ? low
                    .slice(0, 3)
                    .map((i) => `${i.canonicalName} (${formatQtyMilli(i.currentQtyMilli)})`)
                    .join(' • ')
                : `${items.length} tracked items ready`,
            deepLinkTab: 'GALLA_INSIGHTS',
          };
        }
        break;
      }

      case 'LOG_EXPENSE': {
        const expList = extraction.expenses;
        let expModeAssumed = false;
        if (expList.length === 0 && extraction.explicit_total_inr) {
          expModeAssumed = true;
          expList.push({
            category: 'SUPPLIES_MISC',
            description: extraction.raw_transcript.slice(0, 60) || 'Dukaan kharcha',
            amount_inr: extraction.explicit_total_inr,
            payment_mode: 'UPI',
          });
        }
        for (let idx = 0; idx < expList.length; idx++) {
          const exp = expList[idx]!;
          if (assumedMode === 'UPI' || extraction.payment_mode_confidence < 0.7) {
            exp.payment_mode = 'UPI';
            expModeAssumed = true;
          }
          const res = await createExpense({
            db: this.deps.db,
            shopId: shop.id,
            idempotencyKey: `${meta.idempotencyKey.slice(0, 24)}${String(idx).padStart(2, '0')}`,
            category: exp.category,
            description: exp.description,
            amountPaise: rupeesToPaise(exp.amount_inr),
            paymentMode: exp.payment_mode,
            businessDateIst: meta.businessDateIst,
            voiceTurnId,
          });
          createdExpense = res.expense;
          entityType = 'EXPENSE';
          entityId = res.expense.id;
          undoToken = { entityType: 'EXPENSE', entityId: res.expense.id, expiresAtMs: res.expense.undoExpiresAtMs };
          if (expModeAssumed && idx === expList.length - 1) {
            quickSwitch = buildPaymentModeQuickSwitch({
              entityType: 'EXPENSE',
              entityId: res.expense.id,
              selectedMode: res.expense.paymentMode,
              includeUdhaar: false,
              assumedReason: 'Kharcha UPI default • Badlein',
            });
          }
        }
        break;
      }

      case 'LOG_RETURN_REFUND': {
        const partyRes = await resolveOrAskParty(extraction.party_ref);
        if (!partyRes.ok) {
          return this.emitClarificationResponse({
            voiceTurnId,
            shopId: shop.id,
            idempotencyKey: meta.idempotencyKey,
            meta,
            primaryModel: params.primaryModel,
            escalatedAsrProvider: params.escalatedAsrProvider,
            extraction,
            effectiveConfidence: 0.72,
            question: partyRes.question,
            chips: partyRes.chips,
            aiLatencyMs: params.aiLatencyMs,
            startedAtMs: params.startedAtMs,
            suppressTtsAudio: params.suppressTtsAudio,
            businessDateIst: meta.businessDateIst,
          });
        }

        const { items: returnItems, totalPaise: itemSumPaise } = normalizeItemsAndAudit(extraction);
        const refundPaise =
          itemSumPaise > 0 ? itemSumPaise : rupeesToPaise(extraction.explicit_total_inr ?? 0);

        if (refundPaise <= 0) {
          return this.emitClarificationResponse({
            voiceTurnId,
            shopId: shop.id,
            idempotencyKey: meta.idempotencyKey,
            meta,
            primaryModel: params.primaryModel,
            escalatedAsrProvider: params.escalatedAsrProvider,
            extraction,
            effectiveConfidence: 0.65,
            question: 'Wapsi / refund kitne rupaye ka hai?',
            chips: [
              { chipId: 'ret_100', label: '₹100 Cash', patchPayload: { field: 'explicit_total_inr', value: '100' }, semanticTone: 'EMERALD' },
              { chipId: 'ret_500', label: '₹500 Cash', patchPayload: { field: 'explicit_total_inr', value: '500' }, semanticTone: 'EMERALD' },
            ],
            aiLatencyMs: params.aiLatencyMs,
            startedAtMs: params.startedAtMs,
            suppressTtsAudio: params.suppressTtsAudio,
            businessDateIst: meta.businessDateIst,
          });
        }

        // Restore any tracked inventory SKU quantities returned cleanly
        if (returnItems.length > 0 && shop.enableInventory) {
          const { items: invCatalog } = await listInventoryAndStaging({ db: this.deps.db, shopId: shop.id });
          const restoreStmts: D1PreparedStatement[] = [];
          const restoredIds: string[] = [];
          const nowMs = Date.now();
          for (const ret of returnItems) {
            const matchedInv =
              (ret.inventoryItemId ? invCatalog.find((i) => i.id === ret.inventoryItemId) : undefined) ??
              invCatalog.find((i) => i.canonicalName.toLowerCase() === ret.itemName.toLowerCase());
            if (matchedInv && matchedInv.trackQuantity) {
              const nextQty = matchedInv.currentQtyMilli + ret.qtyMilli;
              restoredIds.push(matchedInv.id);
              restoreStmts.push(
                this.deps.db
                  .prepare(
                    `UPDATE inventory_items SET current_qty_milli = current_qty_milli + ?1, updated_at_ms = ?2 WHERE shop_id = ?3 AND id = ?4`
                  )
                  .bind(ret.qtyMilli, nowMs, shop.id, matchedInv.id),
                this.deps.db
                  .prepare(
                    `INSERT INTO inventory_movements (
                      id, shop_id, inventory_item_id, movement_type, delta_qty_milli, qty_after_milli,
                      unit_cost_or_price_paise, reference_type, reference_id, business_date_ist, created_at_ms
                    ) VALUES (?1, ?2, ?3, 'MANUAL_ADJUSTMENT', ?4, ?5, ?6, 'VOICE_TURN', ?7, ?8, ?9)`
                  )
                  .bind(
                    generateUlid(nowMs),
                    shop.id,
                    matchedInv.id,
                    ret.qtyMilli,
                    nextQty,
                    ret.unitPricePaise,
                    voiceTurnId,
                    meta.businessDateIst,
                    nowMs
                  )
              );
            }
          }
          if (restoreStmts.length > 0) {
            await this.deps.db.batch(restoreStmts);
            updatedInventoryItems = await listInventoryItemsByIds(this.deps.db, shop.id, restoredIds);
          }
        }

        const primarySplitMode = extraction.payment_splits[0]?.mode;
        const resolvedParty = partyRes.partyId ? parties.find((p) => p.id === partyRes.partyId) : undefined;
        if (primarySplitMode === 'UDHAAR' && resolvedParty && resolvedParty.receivablePaise > 0) {
          const adjPaise = Math.min(resolvedParty.receivablePaise, refundPaise);
          const nowMs = Date.now();
          await this.deps.db
            .prepare(
              `UPDATE parties
               SET receivable_paise = MAX(0, receivable_paise - ?1),
                   last_activity_at_ms = ?2,
                   updated_at_ms = ?2
               WHERE shop_id = ?3 AND id = ?4`
            )
            .bind(adjPaise, nowMs, shop.id, resolvedParty.id)
            .run();
          entityType = 'PARTY';
          entityId = resolvedParty.id;
          spokenReply = `${resolvedParty.fullLabel} ke udhaar se ${formatInr(adjPaise)} wapsi adjust ho gaya.`;
        } else {
          const refundPayMode: 'CASH' | 'UPI' = primarySplitMode === 'CASH' ? 'CASH' : 'UPI';
          const returnLabel = partyRes.partyLabel
            ? `Wapsi Refund: ${partyRes.partyLabel}`
            : returnItems[0]
              ? `Wapsi Refund: ${returnItems[0].itemName}`
              : 'Grahak Wapsi Refund';
          const res = await createExpense({
            db: this.deps.db,
            shopId: shop.id,
            idempotencyKey: `${meta.idempotencyKey.slice(0, 24)}RF`,
            category: 'SUPPLIES_MISC',
            description: returnLabel.slice(0, 120),
            amountPaise: refundPaise,
            paymentMode: refundPayMode,
            businessDateIst: meta.businessDateIst,
            voiceTurnId,
          });
          createdExpense = res.expense;
          entityType = 'EXPENSE';
          entityId = res.expense.id;
          undoToken = {
            entityType: 'EXPENSE',
            entityId: res.expense.id,
            expiresAtMs: res.expense.undoExpiresAtMs,
          };
          if (assumedMode === 'UPI' || extraction.payment_mode_confidence < 0.7) {
            quickSwitch = buildPaymentModeQuickSwitch({
              entityType: 'EXPENSE',
              entityId: res.expense.id,
              selectedMode: refundPayMode,
              includeUdhaar: false,
              assumedReason: 'Wapsi refund UPI default • Badlein',
            });
          }
          spokenReply = `${partyRes.partyLabel ? `${partyRes.partyLabel} ko ` : ''}${formatInr(refundPaise)} ${refundPayMode} wapsi likh liya.`;
        }
        break;
      }

      case 'RECONCILE_GALLA': {
        const countedPaise = rupeesToPaise(
          extraction.galla?.counted_cash_inr ?? extraction.explicit_total_inr ?? 0
        );
        const kind = extraction.galla?.check_kind ?? 'CLOSING_COUNT';
        reconciledGalla = await reconcileGalla({
          db: this.deps.db,
          shopId: shop.id,
          sessionId,
          businessDateIst: meta.businessDateIst,
          checkKind: kind,
          amountPaise: countedPaise,
        });
        entityType = 'GALLA';
        entityId = reconciledGalla.businessDateIst;
        if (kind === 'CLOSING_COUNT' && reconciledGalla.variancePaise !== null) {
          if (reconciledGalla.variancePaise === 0) {
            spokenReply = `Bilkul barabar! Galla mein ${formatInr(reconciledGalla.expectedClosingCashPaise)} match ho gaya.`;
          } else if (reconciledGalla.variancePaise < 0) {
            spokenReply = `Hisaab se ${formatInr(reconciledGalla.expectedClosingCashPaise)} hona chahiye — ${formatInr(Math.abs(reconciledGalla.variancePaise))} kam hai.`;
          } else {
            spokenReply = `Hisaab se ${formatInr(reconciledGalla.expectedClosingCashPaise)} hona chahiye — ${formatInr(reconciledGalla.variancePaise)} zyada hai.`;
          }
        }
        break;
      }

      case 'QUERY_SUMMARY': {
        gateOutcome = 'QUERY_ANSWERED';
        const summary = await computeLiveGallaSummary(this.deps.db, shop.id, meta.businessDateIst);
        reconciledGalla = summary;
        analyticsHighlightCard = {
          focus: 'SALES_TREND',
          range: 'TODAY',
          title: 'Aaj Ka Hisaab & Galla',
          metricPrimary: `Cash Galla ${formatInr(summary.expectedClosingCashPaise)} • UPI ${formatInr(summary.upiTotalInPaise)}`,
          metricSecondary: `Cash Bikri ${formatInr(summary.cashSalesInPaise)} • Naya Udhaar ${formatInr(summary.newUdhaarGivenPaise)}`,
          deepLinkTab: 'GALLA_INSIGHTS',
        };
        spokenReply = `Aaj cash galla ${formatInr(summary.expectedClosingCashPaise)}, UPI ${formatInr(summary.upiTotalInPaise)}, aur naya udhaar ${formatInr(summary.newUdhaarGivenPaise)} hua.`;
        break;
      }

      case 'QUERY_STORE_ANALYTICS': {
        gateOutcome = 'QUERY_ANSWERED';
        const focus: AnalyticsFocus = extraction.analytics_query?.focus ?? 'SALES_TREND';
        const parsedRange = AnalyticsRangeSchema.safeParse(extraction.analytics_query?.time_range);
        const defaultRange: AnalyticsRange =
          focus === 'TOP_SELLERS' || focus === 'SLOW_DEAD_STOCK' || focus === 'AGING_UDHAAR'
            ? '30D'
            : focus === 'SALES_TREND' || focus === 'JOB_PERFORMANCE'
              ? '7D'
              : 'TODAY';
        const range: AnalyticsRange = parsedRange.success ? parsedRange.data : defaultRange;
        const locale = extraction.detected_locale || shop.preferredLocale;
        const rLabel = localizedRangeLabel(range, locale);

        if (focus === 'TOP_SELLERS') {
          const items = await getStoreAnalyticsItems({
            db: this.deps.db,
            shopId: shop.id,
            range,
            lens: 'FAST_QTY',
            referenceDateIst: meta.businessDateIst,
          });
          const top = items[0];
          const second = items[1];
          if (top) {
            const topQty = `${formatQtyMilli(top.qtySoldMilli)} ${top.unitLabel}`;
            const topRev = formatInr(top.revenuePaise);
            analyticsHighlightCard = {
              focus,
              range,
              title: `${rLabel} Sabse Tez Item`,
              metricPrimary: `${top.displayName} • ${topQty} (${topRev})`,
              metricSecondary: second
                ? `#2 ${second.displayName} (${formatInr(second.revenuePaise)})`
                : `${top.txOccurrences} bills`,
              deepLinkTab: 'GALLA_INSIGHTS',
            };
            spokenReply = localizedFocusSpeech({
              locale,
              focus,
              range,
              hi: `${rLabel} sabse zyada ${top.displayName} bika, ${topQty} aur ${topRev}.`,
              en: `Top seller is ${top.displayName}, ${topQty} for ${topRev}.`,
              kn: `${top.displayName} ಅತಿ ಹೆಚ್ಚು ಮಾರಾಟವಾಗಿದೆ, ${topQty}, ${topRev}.`,
              ta: `அதிகம் விற்றது ${top.displayName}, ${topQty}, ${topRev}.`,
              mr: `सर्वाधिक ${top.displayName} विकले गेले, ${topQty}, ${topRev}.`,
              gu: `સૌથી વધુ ${top.displayName} વેચાયું, ${topQty}, ${topRev}.`,
            });
          } else {
            analyticsHighlightCard = {
              focus,
              range,
              title: `${rLabel} Sabse Tez Item`,
              metricPrimary: 'Abhi koi item bikri nahi hui',
              metricSecondary: 'Bill bolte hi top items dikhenge',
              deepLinkTab: 'GALLA_INSIGHTS',
            };
            spokenReply = localizedFocusSpeech({
              locale,
              focus,
              range,
              hi: `${rLabel} abhi koi item bikri darj nahi hui.`,
              en: 'No item sales recorded in this period yet.',
            });
          }
          break;
        }

        if (focus === 'PROFIT_MUNAFA') {
          const overview = await getStoreAnalyticsOverview({
            db: this.deps.db,
            shop,
            range,
            referenceDateIst: meta.businessDateIst,
          });
          const ms = overview.marginSummary;
          if (ms.costedRevenuePaise > 0) {
            const pctStr = `${(ms.verifiedMarginBps / 100).toFixed(1).replace(/\.0$/, '')}%`;
            analyticsHighlightCard = {
              focus,
              range,
              title: `${rLabel} Verify Munafa`,
              metricPrimary: `${formatInr(ms.verifiedGrossProfitPaise)} (${pctStr})`,
              metricSecondary:
                ms.coveragePct < 100 && ms.topUncostedItems[0]
                  ? `${ms.coveragePct}% par • ${ms.topUncostedItems[0].canonicalName} ka bhav daalein`
                  : `${ms.coveragePct}% bikri par khareed bhav darj`,
              deepLinkTab: 'GALLA_INSIGHTS',
            };
            spokenReply = localizedFocusSpeech({
              locale,
              focus,
              range,
              hi: `${rLabel} verify munafa ${formatInr(ms.verifiedGrossProfitPaise)} (${pctStr}) raha.`,
              en: `Verified profit is ${formatInr(ms.verifiedGrossProfitPaise)} at ${pctStr} margin.`,
              kn: `ದೃಢಪಟ್ಟ ಲಾಭ ${formatInr(ms.verifiedGrossProfitPaise)}, ಶೇ ${pctStr}.`,
              ta: `உறுதிப்படுத்தப்பட்ட லாபம் ${formatInr(ms.verifiedGrossProfitPaise)} (${pctStr}).`,
              mr: `खात्रीचा नफा ${formatInr(ms.verifiedGrossProfitPaise)} (${pctStr}) झाला.`,
              gu: `ચોક્કસ નફો ${formatInr(ms.verifiedGrossProfitPaise)} (${pctStr}) થયો.`,
            });
          } else {
            analyticsHighlightCard = {
              focus,
              range,
              title: `${rLabel} Verify Munafa`,
              metricPrimary: 'Khareed bhav daalein',
              metricSecondary: `${overview.salesSummary.billCount} bills • ${formatInr(overview.salesSummary.grossSalesPaise)} bikri`,
              deepLinkTab: 'GALLA_INSIGHTS',
            };
            spokenReply = localizedFocusSpeech({
              locale,
              focus,
              range,
              hi: 'Purchase bhav daalein tab sahi munafa dikhega.',
              en: 'Add purchase cost on items to see profit margin.',
            });
          }
          break;
        }

        if (focus === 'REORDER_NEEDED') {
          const groups = await getReorderDraftGroups({
            db: this.deps.db,
            shop,
            coverDaysTarget: 14,
            referenceDateIst: meta.businessDateIst,
          });
          const flatCount = groups.reduce((acc, g) => acc + g.items.length, 0);
          const topGroup = groups[0];
          const topItem = topGroup?.items[0];
          if (flatCount > 0 && topGroup && topItem) {
            analyticsHighlightCard = {
              focus,
              range,
              title: 'Mangwana Zaroori Maal',
              metricPrimary: `${flatCount} items mangwane ke liye`,
              metricSecondary: `Sabse zaroori: ${topItem.canonicalName} (+${formatQtyMilli(topItem.suggestedOrderQtyMilli)} ${topItem.unitLabel})`,
              deepLinkTab: 'GALLA_INSIGHTS',
              reorderWhatsappAction: {
                buttonLabel: `WhatsApp ${topGroup.supplierName}`,
                messageBody: topGroup.whatsappOrderMessage,
                supplierPhoneE164: topGroup.supplierPhoneE164,
              },
            };
            whatsappReadyAction = {
              buttonLabel: `WhatsApp ${topGroup.supplierName}`,
              recipientPhoneE164: topGroup.supplierPhoneE164 ?? undefined,
              messageBody: topGroup.whatsappOrderMessage,
            };
            spokenReply = localizedFocusSpeech({
              locale,
              focus,
              range,
              hi: `${flatCount} item khatam ho rahe hain, ${topItem.canonicalName} mangwayein.`,
              en: `${flatCount} items need reorder, starting with ${topItem.canonicalName}.`,
              kn: `${flatCount} ವಸ್ತುಗಳು ಕಡಿಮೆಯಿವೆ, ${topItem.canonicalName} ಆರ್ಡರ್ ಮಾಡಿ.`,
              ta: `${flatCount} பொருள் குறைந்துள்ளது, ${topItem.canonicalName} ஆர்டர் செய்யுங்கள்.`,
              mr: `${flatCount} वस्तू संपत आल्या आहेत, ${topItem.canonicalName} मागवा.`,
              gu: `${flatCount} વસ્તુ ખૂટે છે, ${topItem.canonicalName} મંગાવો.`,
            });
          } else {
            analyticsHighlightCard = {
              focus,
              range,
              title: 'Mangwana Zaroori Maal',
              metricPrimary: 'Sab stock paryapt hai',
              metricSecondary: 'Agle 14 din tak reorder ki zaroorat nahi',
              deepLinkTab: 'GALLA_INSIGHTS',
            };
            spokenReply = localizedFocusSpeech({
              locale,
              focus,
              range,
              hi: 'Sabhi stock items abhi paryapt maatra mein hain.',
              en: 'All tracked inventory items are well stocked right now.',
            });
          }
          break;
        }

        if (focus === 'SLOW_DEAD_STOCK') {
          const items = await getStoreAnalyticsItems({
            db: this.deps.db,
            shopId: shop.id,
            range,
            lens: 'SLOW_DEAD',
            referenceDateIst: meta.businessDateIst,
          });
          const stuck = items.filter(
            (i) => i.stuckCapitalPaise > 0 && (i.daysSinceLastSale == null || i.daysSinceLastSale >= 15)
          );
          const totalStuckPaise = stuck.reduce((acc, i) => acc + i.stuckCapitalPaise, 0);
          const topStuck = stuck[0];
          if (stuck.length > 0 && topStuck) {
            analyticsHighlightCard = {
              focus,
              range,
              title: 'Fasa / Dheema Maal',
              metricPrimary: `${formatInr(totalStuckPaise)} fasa (${stuck.length} items)`,
              metricSecondary: `${topStuck.displayName}: ${formatInr(topStuck.stuckCapitalPaise)}`,
              deepLinkTab: 'GALLA_INSIGHTS',
            };
            spokenReply = localizedFocusSpeech({
              locale,
              focus,
              range,
              hi: `${stuck.length} item mein ${formatInr(totalStuckPaise)} fasa hai, jaise ${topStuck.displayName}.`,
              en: `${formatInr(totalStuckPaise)} tied in ${stuck.length} slow items like ${topStuck.displayName}.`,
              kn: `${stuck.length} ವಸ್ತುಗಳಲ್ಲಿ ${formatInr(totalStuckPaise)} ಬಾಕಿ ನಿಂತಿದೆ.`,
              ta: `${stuck.length} மெதுவான பொருட்களில் ${formatInr(totalStuckPaise)} முடங்கியுள்ளது.`,
              mr: `${stuck.length} वस्तूंमध्ये ${formatInr(totalStuckPaise)} अडकले आहेत.`,
              gu: `${stuck.length} ધીમી વસ્તુમાં ${formatInr(totalStuckPaise)} રોકાયેલા છે.`,
            });
          } else {
            analyticsHighlightCard = {
              focus,
              range,
              title: 'Fasa / Dheema Maal',
              metricPrimary: 'Koi dead stock nahi',
              metricSecondary: 'Saara maal regular ghoom raha hai',
              deepLinkTab: 'GALLA_INSIGHTS',
            };
            spokenReply = localizedFocusSpeech({
              locale,
              focus,
              range,
              hi: 'Abhi koi purana maal fasa hua nahi hai.',
              en: 'No dead stock capital is tied up right now.',
            });
          }
          break;
        }

        if (focus === 'JOB_PERFORMANCE') {
          const overview = await getStoreAnalyticsOverview({
            db: this.deps.db,
            shop,
            range,
            referenceDateIst: meta.businessDateIst,
          });
          const jc = overview.serviceJobSummary;
          if (jc && (jc.jobsOpened > 0 || jc.jobsDelivered > 0 || jc.unclaimedReadyCount > 0)) {
            const onTimePct = jc.onTimeDeliveryPct ?? 100;
            analyticsHighlightCard = {
              focus,
              range,
              title: `${rLabel} Repair & Job Cards`,
              metricPrimary: `${jc.jobsDelivered}/${jc.jobsOpened} kaam poora (${onTimePct}% on-time)`,
              metricSecondary: `Labor ${formatInr(jc.laborRevenuePaise)} • Ready baki ${jc.unclaimedReadyCount}`,
              deepLinkTab: 'GALLA_INSIGHTS',
            };
            spokenReply = localizedFocusSpeech({
              locale,
              focus,
              range,
              hi: `${rLabel} ${jc.jobsDelivered} kaam deliver hue, ${onTimePct}% samay par.`,
              en: `${jc.jobsDelivered} jobs delivered, ${onTimePct} percent on time.`,
              kn: `${jc.jobsDelivered} ಕೆಲಸ ಪೂರ್ಣಗೊಂಡಿವೆ, ಶೇ ${onTimePct} ಸಮಯಕ್ಕೆ ಸರಿಯಾಗಿ.`,
              ta: `${jc.jobsDelivered} வேலை முடிந்தது, ${onTimePct}% நேரத்திற்கு.`,
              mr: `${jc.jobsDelivered} कामे पूर्ण झाली, ${onTimePct}% वेळेवर.`,
              gu: `${jc.jobsDelivered} કામ પૂરા થયા, ${onTimePct}% સમયસર.`,
            });
          } else {
            analyticsHighlightCard = {
              focus,
              range,
              title: `${rLabel} Repair & Job Cards`,
              metricPrimary: 'Koi job card activity nahi',
              metricSecondary: 'Naya repair card bol kar kholein',
              deepLinkTab: 'GALLA_INSIGHTS',
            };
            spokenReply = localizedFocusSpeech({
              locale,
              focus,
              range,
              hi: `${rLabel} koi service job card record nahi hai.`,
              en: 'No service job card activity in this period.',
            });
          }
          break;
        }

        if (focus === 'AGING_UDHAAR') {
          const aging = await getPartiesAgingAnalytics({
            db: this.deps.db,
            shop,
            range,
            referenceDateIst: meta.businessDateIst,
          });
          const ab = aging.agingBuckets;
          const totalDue =
            ab.fresh0To7DaysPaise + ab.aging8To30DaysPaise + ab.stuckOver30DaysPaise;
          const topOverdue = aging.oldestOverdueParties[0];
          if (topOverdue) {
            analyticsHighlightCard = {
              focus,
              range,
              title: 'Atka Udhaar (Aging)',
              metricPrimary: `30+ din: ${formatInr(ab.stuckOver30DaysPaise)} (${ab.stuckPartiesCount} log)`,
              metricSecondary: `Kul udhaar ${formatInr(totalDue)} • Top: ${topOverdue.fullLabel}`,
              deepLinkTab: 'GALLA_INSIGHTS',
            };
            whatsappReadyAction = {
              buttonLabel: `Remind ${topOverdue.fullLabel}`,
              recipientPhoneE164: topOverdue.phoneE164 ?? undefined,
              messageBody: topOverdue.whatsappReminderBody,
            };
            spokenReply = localizedFocusSpeech({
              locale,
              focus,
              range,
              hi: `30 din se zyada ${formatInr(ab.stuckOver30DaysPaise)} baaki, sabse purana ${topOverdue.fullLabel}.`,
              en: `${formatInr(ab.stuckOver30DaysPaise)} overdue over 30 days, led by ${topOverdue.fullLabel}.`,
              kn: `30 ದಿನ ಮೀರಿದ ಬಾಕಿ ${formatInr(ab.stuckOver30DaysPaise)}, ${topOverdue.fullLabel} ಪ್ರಮುಖ.`,
              ta: `30 நாள் கடந்த பாக்கி ${formatInr(ab.stuckOver30DaysPaise)}, ${topOverdue.fullLabel}.`,
              mr: `30 दिवसांपेक्षा जुनी उधारी ${formatInr(ab.stuckOver30DaysPaise)}, ${topOverdue.fullLabel}.`,
              gu: `30 દિવસથી વધુ ઉધાર ${formatInr(ab.stuckOver30DaysPaise)}, ${topOverdue.fullLabel}.`,
            });
          } else {
            analyticsHighlightCard = {
              focus,
              range,
              title: 'Atka Udhaar (Aging)',
              metricPrimary: `Kul baaki ${formatInr(totalDue)}`,
              metricSecondary: '30+ din purana koi udhaar nahi hai',
              deepLinkTab: 'GALLA_INSIGHTS',
            };
            spokenReply = localizedFocusSpeech({
              locale,
              focus,
              range,
              hi: `Kul udhaar ${formatInr(totalDue)} hai, 30 din purana koi nahi.`,
              en: `Total credit is ${formatInr(totalDue)}, none over 30 days.`,
            });
          }
          break;
        }

        // Default / SALES_TREND
        const overview = await getStoreAnalyticsOverview({
          db: this.deps.db,
          shop,
          range,
          referenceDateIst: meta.businessDateIst,
        });
        const ss = overview.salesSummary;
        const growthTag =
          ss.growthPctPoints == null
            ? ''
            : ss.growthPctPoints >= 0
              ? ` • +${ss.growthPctPoints}% pichhle se`
              : ` • ${ss.growthPctPoints}% pichhle se`;
        analyticsHighlightCard = {
          focus: 'SALES_TREND',
          range,
          title: `${rLabel} Bikri & Hisaab`,
          metricPrimary: `${formatInr(ss.grossSalesPaise)} (${ss.billCount} bills)`,
          metricSecondary: `Cash+UPI ${formatInr(ss.cashInPaise + ss.upiInPaise)}${growthTag}`,
          deepLinkTab: 'GALLA_INSIGHTS',
        };
        spokenReply = localizedFocusSpeech({
          locale,
          focus: 'SALES_TREND',
          range,
          hi: `${rLabel} kul bikri ${formatInr(ss.grossSalesPaise)} aur ${ss.billCount} bill bane.`,
          en: `${rLabel} sales hit ${formatInr(ss.grossSalesPaise)} across ${ss.billCount} bills.`,
          kn: `${rLabel} ಒಟ್ಟು ಮಾರಾಟ ${formatInr(ss.grossSalesPaise)}, ${ss.billCount} ಬಿಲ್.`,
          ta: `${rLabel} மொத்த விற்பனை ${formatInr(ss.grossSalesPaise)}, ${ss.billCount} பில்.`,
          mr: `${rLabel} एकूण विक्री ${formatInr(ss.grossSalesPaise)}, ${ss.billCount} बिले.`,
          gu: `${rLabel} કુલ વેચાણ ${formatInr(ss.grossSalesPaise)}, ${ss.billCount} બિલ.`,
        });
        break;
      }

      case 'LIST_DUE_REMINDERS': {
        gateOutcome = 'QUERY_ANSWERED';
        const due = parties.filter(
          (p) => p.receivablePaise > 0 && (!p.nextDueDateIst || p.nextDueDateIst <= meta.businessDateIst)
        );
        dueReminders = due.slice(0, 10);
        if (due[0]) {
          const top = due[0];
          const upiUri = shop.upiVpa
            ? buildUpiUri({
                upiVpa: shop.upiVpa,
                payeeName: shop.upiPayeeName || shop.shopName,
                amountPaise: top.receivablePaise,
                note: 'Udhaar payment',
              })
            : undefined;
          whatsappReadyAction = {
            buttonLabel: `WhatsApp ${top.displayName}`,
            recipientPhoneE164: top.phoneE164 ?? undefined,
            messageBody: buildWhatsAppUdhaarReminder({
              locale: top.preferredLocale ?? shop.preferredLocale,
              shopName: shop.shopName,
              partyName: top.fullLabel,
              receivablePaise: top.receivablePaise,
              dueDateIst: top.nextDueDateIst,
              upiUri,
            }),
            upiUri,
          };
          spokenReply = `${due.length} customer ka udhaar due hai — sabse upar ${top.fullLabel} ${formatInr(top.receivablePaise)}.`;
          analyticsHighlightCard = {
            focus: 'AGING_UDHAAR',
            range: '30D',
            title: 'Udhaar Vasooli Due',
            metricPrimary: `${due.length} Customers • Top: ${top.fullLabel} (${formatInr(top.receivablePaise)})`,
            metricSecondary: due
              .slice(0, 3)
              .map((p) => `${p.displayName} ${formatInr(p.receivablePaise)}`)
              .join(' • '),
            deepLinkTab: 'GALLA_INSIGHTS',
          };
        } else {
          spokenReply = 'Aaj kisi ka udhaar due nahi hai.';
          analyticsHighlightCard = {
            focus: 'AGING_UDHAAR',
            range: '30D',
            title: 'Udhaar Vasooli Due',
            metricPrimary: 'Aaj koi overdue udhaar nahi hai',
            metricSecondary: 'Sab accounts clear hain',
            deepLinkTab: 'GALLA_INSIGHTS',
          };
        }
        break;
      }

      case 'CORRECT_LAST': {
        const target = params.shopContext.lastVoiceTurn;
        const patch = extraction.correction_patch;
        if (!target || target.resultEntityType !== 'TRANSACTION' || !target.resultEntityId || !patch) {
          gateOutcome = 'QUERY_ANSWERED';
          spokenReply = 'Koi haal hi ka bill badalne ke liye nahi mila.';
          break;
        }
        const patchArgs: Parameters<typeof patchTransaction>[0]['patch'] = {};
        if (patch.field === 'TOTAL_AMOUNT' && patch.new_amount_inr != null) {
          patchArgs.totalAmountPaise = rupeesToPaise(patch.new_amount_inr);
        } else if (patch.field === 'PAYMENT_MODE' && patch.new_payment_mode) {
          const current = await getTransactionCardById(this.deps.db, shop.id, target.resultEntityId);
          if (current) {
            patchArgs.paymentLegs = [{ paymentMode: patch.new_payment_mode, amountPaise: current.totalAmountPaise }];
          }
        } else if (patch.field === 'PARTY_NAME' && patch.new_party_name) {
          const p = await findOrCreateParty({
            db: this.deps.db,
            shopId: shop.id,
            displayName: patch.new_party_name,
          });
          patchArgs.partyId = p.id;
        }

        committedTransaction = await patchTransaction({
          db: this.deps.db,
          shopId: shop.id,
          sessionId,
          transactionId: target.resultEntityId,
          patch: patchArgs,
        });
        entityType = 'TRANSACTION';
        entityId = committedTransaction.id;
        undoToken = {
          entityType: 'TRANSACTION',
          entityId: committedTransaction.id,
          expiresAtMs: committedTransaction.undoExpiresAtMs,
        };
        spokenReply = buildCommittedTransactionReply({
          locale: extraction.detected_locale,
          tx: committedTransaction,
          action: 'PATCH',
        });
        break;
      }

      case 'UNDO_LAST': {
        const target = params.shopContext.lastVoiceTurn;
        if (!target || !target.resultEntityId) {
          gateOutcome = 'QUERY_ANSWERED';
          spokenReply = 'Undo karne ke liye pichhli entry nahi mili.';
          break;
        }
        if (target.resultEntityType === 'TRANSACTION') {
          const res = await undoTransaction({
            db: this.deps.db,
            shopId: shop.id,
            sessionId,
            transactionId: target.resultEntityId,
            enforceWindow: false,
          });
          committedTransaction = res.card;
          entityType = 'TRANSACTION';
          entityId = res.card.id;
          if (shop.enableInventory && res.card.items && res.card.items.length > 0) {
            const undoneItemIds = res.card.items
              .map((it) => it.inventoryItemId)
              .filter((id): id is string => Boolean(id));
            if (undoneItemIds.length > 0) {
              updatedInventoryItems = await listInventoryItemsByIds(this.deps.db, shop.id, undoneItemIds);
            }
          }
          spokenReply = buildCommittedTransactionReply({
            locale: extraction.detected_locale,
            tx: res.card,
            action: 'UNDO',
          });
        } else if (target.resultEntityType === 'EXPENSE') {
          createdExpense = await undoExpense({
            db: this.deps.db,
            shopId: shop.id,
            expenseId: target.resultEntityId,
            enforceWindow: false,
          });
          entityType = 'EXPENSE';
          entityId = createdExpense.id;
        }
        break;
      }

      default:
        gateOutcome = 'QUERY_ANSWERED';
        break;
    }

    const shouldDeferTts = Boolean(meta.deferTts && !params.suppressTtsAudio);
    const ttsRes = shouldDeferTts
      ? this.buildDeferredTtsPayload(spokenReply, extraction.detected_locale)
      : await this.deps.tts.synthesize({
          text: spokenReply,
          locale: extraction.detected_locale,
          suppressAudio: params.suppressTtsAudio,
        });

    await this.persistVoiceTurn({
      id: voiceTurnId,
      shopId: shop.id,
      idempotencyKey: meta.idempotencyKey,
      durationMs: meta.audioDurationMs,
      snrDb: meta.audioSnrDb,
      primaryModel: params.primaryModel,
      escalatedAsrProvider: params.escalatedAsrProvider,
      ttsProvider: ttsRes.payload.provider,
      locale: extraction.detected_locale,
      transcript: extraction.raw_transcript,
      intent: extraction.intent,
      confidence: params.effectiveConfidence,
      gateOutcome,
      pendingDraft: null,
      spokenReply: ttsRes.payload.spokenText,
      entityType,
      entityId,
      latencyTotalMs: Date.now() - params.startedAtMs,
      latencyAiMs: params.aiLatencyMs,
      latencyTtsMs: ttsRes.latencyMs,
    });

    return {
      deduplicated: false,
      ttsChars: ttsRes.payload.spokenText.length,
      response: {
        voiceTurnId,
        intent: extraction.intent,
        gateOutcome,
        transcript: extraction.raw_transcript,
        confidence: params.effectiveConfidence,
        tts: ttsRes.payload,
        committedTransaction,
        updatedJobCard,
        stagedStockIn,
        reconciledGalla,
        createdExpense,
        updatedShopProfile,
        dueReminders,
        stockQueryItems,
        updatedInventoryItems,
        analyticsHighlightCard,
        undoToken,
        quickSwitch,
        whatsappReadyAction,
      },
    };
  }

  private findMatchingJobCardId(
    openJobs: Array<{ id: string; customerName: string; subjectDescription: string }>,
    extraction: VoiceExtractionResult
  ): string | null {
    const spokenName = extraction.party_ref?.spoken_name?.toLowerCase();
    const spokenSubj = extraction.job_card?.subject_description?.toLowerCase();
    for (const j of openJobs) {
      if (spokenName && j.customerName.toLowerCase().includes(spokenName)) return j.id;
      if (spokenSubj && j.subjectDescription.toLowerCase().includes(spokenSubj)) return j.id;
    }
    return openJobs.length === 1 ? openJobs[0]!.id : null;
  }

  async resolveClarificationChip(params: {
    auth: AuthenticatedSession;
    pendingTurnId: string;
    idempotencyKey: string;
    chosenField: string;
    value: string;
    businessDateIst: string;
    deferTts?: boolean;
  }): Promise<VoiceTurnResponseDto> {
    const turn = await this.deps.db
      .prepare(
        `SELECT id, pending_draft_json, detected_locale, transcript_redacted
         FROM voice_turns WHERE shop_id = ?1 AND id = ?2 LIMIT 1`
      )
      .bind(params.auth.shop.id, params.pendingTurnId)
      .first<{
        id: string;
        pending_draft_json: string | null;
        detected_locale: SupportedLocale;
        transcript_redacted: string;
      }>();

    if (!turn || !turn.pending_draft_json) {
      throw new Error('ENTITY_NOT_FOUND');
    }

    const parsed = JSON.parse(turn.pending_draft_json) as {
      extraction: VoiceExtractionResult;
      businessDateIst?: string;
    };
    const extraction = parsed.extraction;

    if (params.chosenField === 'payment_mode') {
      const mode = params.value as 'CASH' | 'UPI' | 'UDHAAR';
      const amt = extraction.explicit_total_inr ?? null;
      extraction.payment_splits = [{ mode, amount_inr: amt, is_remainder: true }];
      extraction.payment_mode_confidence = 1.0;
    } else if (params.chosenField === 'explicit_total_inr') {
      extraction.explicit_total_inr = Number(params.value);
      extraction.amount_confidence = 1.0;
    } else if (params.chosenField === 'party_id') {
      extraction.party_ref = {
        matched_party_id: params.value,
        spoken_name: extraction.party_ref?.spoken_name ?? 'Customer',
        role: extraction.party_ref?.role ?? 'CUSTOMER',
      };
      extraction.party_confidence = 1.0;
    } else if (params.chosenField === 'party_name') {
      extraction.party_ref = {
        matched_party_id: null,
        spoken_name: params.value,
        role: 'CUSTOMER',
      };
      extraction.party_confidence = 1.0;
    }

    if (extraction.intent === 'CLARIFY_NEEDED') {
      extraction.intent = 'LOG_SALE_OR_UDHAAR';
      extraction.intent_confidence = 0.95;
    }

    const ctx = await buildCompactShopContext({ db: this.deps.db, shop: params.auth.shop });
    const result = await this.executeIntentAction({
      voiceTurnId: generateUlid(),
      auth: params.auth,
      meta: {
        idempotencyKey: params.idempotencyKey,
        businessDateIst: params.businessDateIst || parsed.businessDateIst || params.businessDateIst,
        clientRecordedAtMs: Date.now(),
        audioDurationMs: 1000,
        audioSnrDb: 20,
        activeScreenContext: 'HOME',
        offlineReplayed: false,
        deferTts: Boolean(params.deferTts),
      },
      shopContext: ctx,
      extraction,
      effectiveConfidence: 0.96,
      primaryModel: 'clarification-chip',
      escalatedAsrProvider: null,
      aiLatencyMs: 0,
      startedAtMs: Date.now(),
      suppressTtsAudio: false,
      intakeImageBytes: null,
      intakeImageMimeType: null,
    });

    await this.deps.db
      .prepare(`UPDATE voice_turns SET pending_draft_json = NULL WHERE shop_id = ?1 AND id = ?2`)
      .bind(params.auth.shop.id, turn.id)
      .run();

    return result.response;
  }

  private async persistVoiceTurn(params: {
    id: string;
    shopId: string;
    idempotencyKey: string;
    durationMs: number;
    snrDb: number;
    primaryModel: string;
    escalatedAsrProvider: string | null;
    ttsProvider: string;
    locale: SupportedLocale;
    transcript: string;
    intent: string;
    confidence: number;
    gateOutcome: VoiceTurnResponseDto['gateOutcome'];
    pendingDraft: Record<string, unknown> | null;
    spokenReply: string;
    entityType: string | null;
    entityId: string | null;
    latencyTotalMs: number;
    latencyAiMs: number;
    latencyTtsMs: number;
  }): Promise<void> {
    const nowMs = Date.now();
    await this.deps.db
      .prepare(
        `INSERT OR IGNORE INTO voice_turns (
          id, shop_id, idempotency_key, turn_modality, audio_duration_ms, audio_snr_db,
          primary_model, escalated_asr_provider, tts_provider_used, detected_locale,
          transcript_redacted, detected_intent, overall_confidence, gate_outcome,
          pending_draft_json, spoken_reply_text, result_entity_type, result_entity_id,
          latency_total_ms, latency_ai_ms, latency_tts_ms, estimated_cost_micro_inr, created_at_ms
        ) VALUES (
          ?1, ?2, ?3, 'VOICE_ONLY', ?4, ?5,
          ?6, ?7, ?8, ?9,
          ?10, ?11, ?12, ?13,
          ?14, ?15, ?16, ?17,
          ?18, ?19, ?20, ?21, ?22
        )`
      )
      .bind(
        params.id,
        params.shopId,
        params.idempotencyKey,
        params.durationMs,
        params.snrDb,
        params.primaryModel,
        params.escalatedAsrProvider,
        params.ttsProvider,
        params.locale,
        params.transcript.slice(0, 400),
        params.intent,
        params.confidence,
        params.gateOutcome,
        params.pendingDraft ? JSON.stringify(params.pendingDraft) : null,
        params.spokenReply.slice(0, 240),
        params.entityType,
        params.entityId,
        params.latencyTotalMs,
        params.latencyAiMs,
        params.latencyTtsMs,
        params.escalatedAsrProvider ? 18_000 : 9_500,
        nowMs
      )
      .run();
  }
}
