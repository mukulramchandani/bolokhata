// src/worker/routes/snap.ts
import { Hono } from 'hono';
import {
  CommitSnapBillReqSchema,
  SnapAnalyzeMetaSchema,
  type SnapAnalyzeResponseDto,
  type StockStagingLineDto,
} from '@shared/contracts';
import { generateUlid } from '@shared/ulid';
import { formatInr, rupeesToPaise } from '@shared/currency';
import { buildPaymentModeQuickSwitch } from '@shared/quickSwitch';
import type { HonoAppEnv } from '../env';
import { sessionAuthMiddleware } from '../middleware/sessionAuth';
import { enforceAndIncrementQuota, recordQuotaUsage } from '../middleware/quotaGuard';
import { GeminiMultimodalAdapter } from '../ai/geminiAdapter';
import { buildCompactShopContext } from '../ai/contextBuilder';
import { ResilientTtsChain } from '../ai/ttsChain';
import {
  auditBillArithmetic,
  computeIndicPhoneticCode,
  normalizeSpokenUnitAndQty,
  resolveInventorySku,
  resolveShopParty,
  type InventoryCandidate,
  type PartyCandidate,
} from '../domain/guardrails';
import { commitTransaction, findOrCreateParty, listShopParties } from '../domain/ledgerService';
import { createStockInStaging, listInventoryAndStaging } from '../domain/inventoryService';

export function validateImageMagicBytes(buf: ArrayBuffer): 'image/webp' | 'image/jpeg' | null {
  const bytes = new Uint8Array(buf);
  if (bytes.length < 12) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

export const snapRoutes = new Hono<HonoAppEnv>();

snapRoutes.use('*', sessionAuthMiddleware);

snapRoutes.post('/analyze', async (c) => {
  const auth = c.get('auth')!;
  const quotaCheck = await enforceAndIncrementQuota(c, auth.shop.id, auth.shop.isGuest, 'SNAP');
  if (!quotaCheck.allowed) {
    return c.json(
      {
        ok: false,
        requestId: c.get('requestId'),
        error: {
          code: 'QUOTA_REACHED',
          message: 'Snap-to-Khata monthly scan limit reached.',
          localizedPrompt: 'Snap-to-Khata ki free limit poori ho gayi hai.',
        },
      },
      402
    );
  }

  const formData = await c.req.formData();
  const imagePart = formData.get('image');
  const audioPart = formData.get('audio');
  const metaPart = formData.get('meta');

  if (!(imagePart instanceof File) || typeof metaPart !== 'string') {
    return c.json(
      {
        ok: false,
        requestId: c.get('requestId'),
        error: { code: 'VALIDATION_ERROR', message: 'Image file and meta JSON required.' },
      },
      400
    );
  }

  if (imagePart.size === 0 || imagePart.size > 358_400) {
    return c.json(
      {
        ok: false,
        requestId: c.get('requestId'),
        error: {
          code: 'MEDIA_TOO_LARGE',
          message: 'Compressed image must be <= 350 KB (358,400 bytes).',
        },
      },
      413
    );
  }

  const imageBytes = await imagePart.arrayBuffer();
  const detectedMime = validateImageMagicBytes(imageBytes);
  if (!detectedMime) {
    return c.json(
      {
        ok: false,
        requestId: c.get('requestId'),
        error: { code: 'VALIDATION_ERROR', message: 'Only compressed WebP or JPEG photos are supported.' },
      },
      400
    );
  }

  const meta = SnapAnalyzeMetaSchema.parse(JSON.parse(metaPart));
  const snapDraftId = generateUlid();
  let audioBytes: ArrayBuffer | null = null;
  let audioMime: string | null = null;

  try {
    if (audioPart instanceof File && audioPart.size > 0 && audioPart.size <= 2_000_000) {
      audioBytes = await audioPart.arrayBuffer();
      audioMime = audioPart.type || 'audio/webm';
    }

    const shopContext = await buildCompactShopContext({
      db: c.env.DB,
      shop: auth.shop,
      focusedPartyId: meta.focusedPartyId ?? null,
    });

    const gemini = new GeminiMultimodalAdapter({
      geminiApiKey: c.env.GEMINI_API_KEY,
      gcpVertexServiceAccountJson: c.env.GCP_VERTEX_SERVICE_ACCOUNT_JSON,
      gcpRegion: c.env.GCP_REGION || 'asia-south1',
    });

    const { result } = await gemini.extractSnapBill({
      imageBytes,
      imageMimeType: detectedMime,
      audioBytes,
      audioMimeType: audioMime,
      shopContext,
      shopLocale: auth.shop.preferredLocale,
      documentRoleHint: meta.documentRoleHint,
    });

    const isSupplier = result.document_role === 'SUPPLIER_STOCK_IN';
    const ext = detectedMime === 'image/webp' ? 'webp' : 'jpg';
    const r2Key = isSupplier
      ? `shops/${auth.shop.id}/stock-in/${snapDraftId}.${ext}`
      : `shops/${auth.shop.id}/bills/${snapDraftId}.${ext}`;

    await c.env.MEDIA_BUCKET.put(r2Key, imageBytes, {
      httpMetadata: { contentType: detectedMime },
    });

    const [{ items: invItems }, parties] = await Promise.all([
      listInventoryAndStaging({ db: c.env.DB, shopId: auth.shop.id }),
      listShopParties(c.env.DB, auth.shop.id),
    ]);

    const invCandidates: InventoryCandidate[] = invItems.map((it) => ({
      id: it.id,
      canonicalName: it.canonicalName,
      normalizedKey: it.normalizedKey,
      phoneticCode: computeIndicPhoneticCode(it.canonicalName),
      aliases: it.aliases,
      unitLabel: it.unitLabel,
      sellingPricePaise: it.sellingPricePaise,
      currentQtyMilli: it.currentQtyMilli,
    }));

    const preparedLines = result.items.map((it) => {
      const { qtyMilli, unitLabel } = normalizeSpokenUnitAndQty(
        it.qty,
        it.unit,
        result.voice_note_transcript ?? ''
      );
      const matchedSku =
        (it.matched_sku_id ? invCandidates.find((c) => c.id === it.matched_sku_id) : null) ??
        resolveInventorySku(it.normalized_name, invCandidates);

      return {
        inventoryItemId: matchedSku?.id ?? null,
        rawText: it.raw_text,
        normalizedName: matchedSku?.canonicalName ?? it.normalized_name,
        qtyMilli,
        unitLabel,
        unitPricePaise: it.unit_price_inr != null ? rupeesToPaise(it.unit_price_inr) : null,
        writtenLineTotalPaise:
          it.written_line_total_inr != null ? rupeesToPaise(it.written_line_total_inr) : null,
        confidence: it.confidence,
      };
    });

    const taxPaise = rupeesToPaise(result.written_tax_inr ?? 0);
    const writtenGrandPaise =
      result.written_grand_total_inr != null ? rupeesToPaise(result.written_grand_total_inr) : null;

    const audit = auditBillArithmetic(
      preparedLines.map((l) => ({
        name: l.normalizedName,
        qtyMilli: l.qtyMilli,
        unitPricePaise: l.unitPricePaise,
        writtenLineTotalPaise: l.writtenLineTotalPaise,
      })),
      taxPaise,
      0,
      writtenGrandPaise
    );

    const auditedItems = preparedLines.map((pl, idx) => ({
      inventoryItemId: pl.inventoryItemId,
      rawText: pl.rawText,
      normalizedName: pl.normalizedName,
      qtyMilli: pl.qtyMilli,
      unitLabel: pl.unitLabel,
      unitPricePaise: audit.normalizedLines[idx]?.unitPricePaise ?? 0,
      writtenLineTotalPaise: pl.writtenLineTotalPaise,
      computedLineTotalPaise: audit.normalizedLines[idx]?.computedLineTotalPaise ?? 0,
      confidence: pl.confidence,
    }));

    // Match or auto-create party for named bills
    let partyId: string | null = result.matched_party_id ?? meta.focusedPartyId ?? null;
    let partyNameResolved: string | null = result.party_name_extracted ?? null;
    if (!partyId && result.party_name_extracted) {
      const partyCandidates: PartyCandidate[] = parties.map((p) => ({
        id: p.id,
        displayName: p.displayName,
        disambiguatorTag: p.disambiguatorTag,
        fullLabel: p.fullLabel,
        normalizedName: p.normalizedName,
        phoneticPrimary: computeIndicPhoneticCode(p.displayName),
        receivablePaise: p.receivablePaise,
      }));
      const match = resolveShopParty(result.party_name_extracted, null, partyCandidates);
      if (match.status === 'MATCHED_SINGLE') {
        partyId = match.party.id;
        partyNameResolved = match.party.fullLabel;
      }
    }

    let stagingRecord = undefined;
    let autoCommitted = false;
    let committedTransaction = undefined;
    let undoToken = undefined;
    let quickSwitch = undefined;

    if (isSupplier) {
      const stagingLines: StockStagingLineDto[] = auditedItems.map((it) => ({
        itemName: it.normalizedName,
        matchedInventoryItemId: it.inventoryItemId,
        qtyMilli: it.qtyMilli,
        unitLabel: it.unitLabel,
        purchaseUnitPricePaise: it.unitPricePaise,
        lineTotalPaise: it.computedLineTotalPaise,
      }));
      stagingRecord = await createStockInStaging({
        db: c.env.DB,
        shopId: auth.shop.id,
        idempotencyKey: meta.idempotencyKey,
        supplierPartyId: partyId,
        supplierNameRaw: result.party_name_extracted ?? null,
        supplierInvoiceNo: result.invoice_number_extracted ?? null,
        billDateIst: result.bill_date_ist ?? meta.businessDateIst,
        billPhotoR2Key: r2Key,
        voiceContextTranscript: result.voice_note_transcript ?? null,
        lines: stagingLines,
        computedSubtotalPaise: audit.computedSubtotalPaise,
        extractedTaxPaise: taxPaise,
        computedTotalPaise: audit.computedGrandTotalPaise,
        printedOrWrittenTotalPaise: writtenGrandPaise,
        mathMismatchPaise: audit.mismatchPaise,
        suggestedPaymentMode:
          result.payment_status_hint === 'CASH' || result.payment_status_hint === 'UDHAAR'
            ? result.payment_status_hint
            : 'UPI',
      });
    } else if (audit.computedGrandTotalPaise > 0) {
      // Zero-modal optimistic Customer Parchi commit: default to UPI unless Cash/Udhaar specified,
      // and attach 10s quick-switch pills (mode + optional handwritten slip total if mismatched).
      let initialMode: 'CASH' | 'UPI' | 'UDHAAR' =
        result.payment_status_hint === 'CASH'
          ? 'CASH'
          : result.payment_status_hint === 'UDHAAR'
            ? 'UDHAAR'
            : 'UPI';
      if (initialMode === 'UDHAAR' && !partyId && !partyNameResolved) {
        initialMode = 'UPI';
      }
      if (!partyId && partyNameResolved) {
        const createdParty = await findOrCreateParty({
          db: c.env.DB,
          shopId: auth.shop.id,
          displayName: partyNameResolved,
          partyType: 'CUSTOMER',
        });
        partyId = createdParty.id;
        partyNameResolved = createdParty.fullLabel;
      }

      const lineItemsForCommit =
        auditedItems.length > 0
          ? auditedItems.map((it) => ({
              inventoryItemId: it.inventoryItemId,
              itemName: it.normalizedName,
              qtyMilli: it.qtyMilli,
              unitLabel: it.unitLabel,
              unitPricePaise: it.unitPricePaise,
              gstRateBps: 0 as const,
            }))
          : [
              {
                inventoryItemId: null,
                itemName: partyNameResolved ? `${partyNameResolved} Parchi` : 'Kaccha Parchi Bill',
                qtyMilli: 1000,
                unitLabel: 'pcs',
                unitPricePaise: audit.computedGrandTotalPaise,
                gstRateBps: 0 as const,
              },
            ];

      const committedRes = await commitTransaction(c.env.DB, {
        shop: auth.shop,
        sessionId: auth.sessionId,
        idempotencyKey: meta.idempotencyKey,
        txType: 'SALE_BILL',
        sourceChannel: 'PHOTO_PLUS_BOLO',
        businessDateIst: result.bill_date_ist ?? meta.businessDateIst,
        partyId,
        partyName: partyNameResolved,
        items: lineItemsForCommit,
        totalAmountPaise: audit.computedGrandTotalPaise,
        paymentLegs: [{ paymentMode: initialMode, amountPaise: audit.computedGrandTotalPaise }],
        handwrittenTotalPaise: writtenGrandPaise,
        mathMismatchPaise: audit.mismatchPaise,
        mathResolutionChoice: audit.hasGrandTotalMismatch ? 'USED_COMPUTED' : 'EXACT_MATCH',
        proofPhotoR2Key: r2Key,
      });

      autoCommitted = true;
      committedTransaction = committedRes.transaction;
      undoToken = {
        entityType: 'TRANSACTION' as const,
        entityId: committedRes.transaction.id,
        expiresAtMs: committedRes.transaction.undoExpiresAtMs,
      };
      quickSwitch = buildPaymentModeQuickSwitch({
        entityType: 'TRANSACTION',
        entityId: committedRes.transaction.id,
        selectedMode: initialMode,
        includeUdhaar: true,
        assumedReason:
          audit.hasGrandTotalMismatch && writtenGrandPaise
            ? `Sahi jor ${formatInr(audit.computedGrandTotalPaise)} (${initialMode}) • Badlein`
            : `${initialMode} parchi save • Badlein`,
        extraMismatchTotalPaise:
          audit.hasGrandTotalMismatch && writtenGrandPaise && writtenGrandPaise > 0
            ? writtenGrandPaise
            : null,
      });
    }

    const spokenText = autoCommitted && committedTransaction
      ? audit.hasGrandTotalMismatch && writtenGrandPaise !== null
        ? `Sahi jor ${formatInr(audit.computedGrandTotalPaise)} save hua, parchi pe ${formatInr(writtenGrandPaise)} tha.`
        : `${formatInr(committedTransaction.totalAmountPaise)} ${committedTransaction.upiPaidPaise > 0 ? 'UPI' : committedTransaction.cashPaidPaise > 0 ? 'Cash' : 'Udhaar'} parchi save hui.`
      : audit.hasGrandTotalMismatch && writtenGrandPaise !== null
        ? `Dhyan dein! Parchi pe ${formatInr(writtenGrandPaise)} likha hai, par sahi jor ${formatInr(audit.computedGrandTotalPaise)} hota hai.`
        : result.spoken_summary_draft;

    const tts = new ResilientTtsChain({
      gcpVertexServiceAccountJson: c.env.GCP_VERTEX_SERVICE_ACCOUNT_JSON,
      gcpSpeechServiceAccountJson: c.env.GCP_SPEECH_SERVICE_ACCOUNT_JSON,
      gcpTtsApiKey: c.env.GCP_TTS_API_KEY,
      sarvamApiKey: c.env.SARVAM_API_KEY,
      geminiApiKey: c.env.GEMINI_API_KEY,
    });
    const ttsOut = await tts.synthesize({
      text: spokenText,
      locale: result.detected_locale,
      suppressAudio: meta.offlineReplayed,
    });

    await recordQuotaUsage(c.env.DB, auth.shop.id, 'SNAP', ttsOut.payload.spokenText.length);

    const responseDto: SnapAnalyzeResponseDto = {
      snapDraftId,
      documentRole: result.document_role,
      legibility: result.legibility,
      detectedLocale: result.detected_locale,
      proofPhotoR2Key: r2Key,
      proofPhotoUrl: `/api/media/${r2Key}`,
      voiceContextTranscript: result.voice_note_transcript ?? null,
      partyId,
      partyNameExtracted: result.party_name_extracted ?? null,
      invoiceNumberExtracted: result.invoice_number_extracted ?? null,
      billDateIst: result.bill_date_ist ?? meta.businessDateIst,
      paymentStatusHint: result.payment_status_hint,
      items: auditedItems,
      computedSubtotalPaise: audit.computedSubtotalPaise,
      taxPaise,
      computedGrandTotalPaise: audit.computedGrandTotalPaise,
      writtenGrandTotalPaise: writtenGrandPaise,
      mathMismatchPaise: audit.mismatchPaise,
      hasLineLevelMismatch: audit.hasLineLevelMismatch,
      hasGrandTotalMismatch: audit.hasGrandTotalMismatch,
      stagingRecord,
      autoCommitted,
      committedTransaction,
      undoToken,
      quickSwitch,
      tts: ttsOut.payload,
    };

    return c.json({
      ok: true,
      requestId: c.get('requestId'),
      serverTimeMs: Date.now(),
      data: responseDto,
    });
  } finally {
    audioBytes = null;
    void audioBytes;
  }
});

snapRoutes.post('/commit-bill', async (c) => {
  const auth = c.get('auth')!;
  const body = CommitSnapBillReqSchema.parse(await c.req.json());

  let partyId = body.partyId ?? null;
  let partyName = body.newPartyName ?? null;
  if (!partyId && partyName) {
    const p = await findOrCreateParty({
      db: c.env.DB,
      shopId: auth.shop.id,
      displayName: partyName,
      partyType: body.documentRole === 'SUPPLIER_STOCK_IN' ? 'SUPPLIER' : 'CUSTOMER',
    });
    partyId = p.id;
    partyName = p.fullLabel;
  }

  const { transaction, deduplicated } = await commitTransaction(c.env.DB, {
    shop: auth.shop,
    sessionId: auth.sessionId,
    idempotencyKey: body.idempotencyKey,
    txType: body.documentRole === 'SUPPLIER_STOCK_IN' ? 'SUPPLIER_PURCHASE' : 'SALE_BILL',
    sourceChannel: 'PHOTO_PLUS_BOLO',
    businessDateIst: body.businessDateIst,
    partyId,
    partyName,
    items: body.items.map((it) => ({
      inventoryItemId: it.inventoryItemId,
      itemName: it.itemName,
      qtyMilli: it.qtyMilli,
      unitLabel: it.unitLabel,
      unitPricePaise: it.unitPricePaise,
      gstRateBps: it.gstRateBps,
    })),
    totalAmountPaise: body.finalTotalPaise,
    paymentLegs: body.paymentLegs,
    handwrittenTotalPaise: body.handwrittenTotalPaise ?? null,
    mathMismatchPaise: body.mathMismatchPaise,
    mathResolutionChoice: body.chosenTotalSource,
    proofPhotoR2Key: body.proofPhotoR2Key ?? null,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    deduplicated,
    data: transaction,
  });
});
