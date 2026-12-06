// tests/sonicLuminaFeatures.test.ts
import { beforeAll, describe, expect, it } from 'vitest';
import { applyD1Migrations, env, SELF, type D1Migration } from 'cloudflare:test';
import {
  DPDP_NOTICE_VERSION,
  getCanonicalDpdpNoticeString,
  type AiUsageSummaryDto,
  type GallaSummaryDto,
  type InventoryItemDto,
  type JobCardDto,
  type VoiceTurnResponseDto,
} from '../src/shared/contracts';
import { getCurrentIstDate } from '../src/shared/istDate';
import { buildMunimAiBriefingText } from '../src/shared/munimBriefing';
import { generateUlid } from '../src/shared/ulid';
import { appStore } from '../src/client/state/appStore';
import { findPotentialDuplicateSkus } from '../src/client/utils/skuDuplicates';
import type { IAsrProvider, IMultimodalExtractor, ITtsProvider } from '../src/worker/ai/interfaces';
import { VoiceTurnOrchestrator } from '../src/worker/domain/voiceOrchestrator';

interface TestEnv {
  DB: D1Database;
  MEDIA_BUCKET: R2Bucket;
  TEST_MIGRATIONS: D1Migration[];
}

const typedEnv = env as unknown as TestEnv;

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie') || '';
  const match = /((?:__Host-bk_sess|bk_sess_dev)=[^;]+)/.exec(setCookie);
  if (!match?.[1]) throw new Error(`Missing session cookie: ${setCookie}`);
  return match[1];
}

async function apiJson<T>(
  path: string,
  opts: { method?: string; cookie?: string; body?: unknown } = {},
) {
  const headers: Record<string, string> = {
    Origin: 'https://bolokhata.in',
  };
  if (opts.cookie) headers['Cookie'] = opts.cookie;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await SELF.fetch(`https://bolokhata.in${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const json = (await res.json()) as { ok: boolean; data: T };
  return { status: res.status, res, json };
}

beforeAll(async () => {
  await applyD1Migrations(typedEnv.DB, typedEnv.TEST_MIGRATIONS);
});

describe('Sonic Lumina Features & Enhancements', () => {
  it('builds grounded Munim-AI daily briefing summaries across Indic & English locales', () => {
    const sampleGalla: GallaSummaryDto = {
      businessDateIst: '2026-12-05',
      openingCashPaise: 200_000,
      cashSalesInPaise: 450_000,
      cashUdhaarCollectedPaise: 50_000,
      cashJobAdvancesInPaise: 0,
      cashExpensesOutPaise: 25_000,
      cashSupplierPaidOutPaise: 0,
      expectedClosingCashPaise: 675_000,
      actualCountedCashPaise: 675_000,
      variancePaise: 0,
      reconciliationStatus: 'MATCHED',
      upiTotalInPaise: 320_000,
      newUdhaarGivenPaise: 80_000,
    };

    const sampleJobs: JobCardDto[] = [
      {
        id: 'jc-1',
        jobCode: 'JC-101',
        partyId: 'p-1',
        customerName: 'Ramesh',
        customerPhoneE164: '+919876543210',
        subjectDescription: 'Activa',
        workInstructions: 'Service',
        status: 'READY',
        promisedDateIst: null,
        promisedLabel: null,
        initialEstimatePaise: 50_000,
        effectiveTotalPaise: 50_000,
        advancePaidPaise: 10_000,
        balanceDuePaise: 40_000,
        intakePhotoUrl: null,
        items: [],
        updatedAtMs: 1,
        createdAtMs: 1,
      },
    ];

    const hiBrief = buildMunimAiBriefingText({
      locale: 'hi-IN',
      shopName: 'Shree Ganesh Kirana',
      galla: sampleGalla,
      billCount: 14,
      expenseCount: 1,
      totalReceivablePaise: 120_000,
      openJobCards: sampleJobs,
      lowStockCount: 0,
    });
    expect(hiBrief).toContain('Shree Ganesh Kirana');
    expect(hiBrief).toContain('14 bills');
    expect(hiBrief).toContain('Galla bilkul match hai');
    expect(hiBrief).toContain('1 kaam pickup ke liye ready hain');

    const hiLowStockBrief = buildMunimAiBriefingText({
      locale: 'hi-IN',
      shopName: 'Shree Ganesh Kirana',
      galla: sampleGalla,
      billCount: 14,
      expenseCount: 1,
      totalReceivablePaise: 120_000,
      openJobCards: [],
      lowStockCount: 3,
    });
    expect(hiLowStockBrief).toContain('3 maal kam bacha hai');

    const enBrief = buildMunimAiBriefingText({
      locale: 'en-IN',
      shopName: 'City Auto Care',
      galla: { ...sampleGalla, variancePaise: -20_000, reconciliationStatus: 'MISMATCH_SHORT' },
      billCount: 6,
      expenseCount: 0,
      totalReceivablePaise: 40_000,
      openJobCards: sampleJobs,
      lowStockCount: 0,
    });
    expect(enBrief).toContain('City Auto Care');
    expect(enBrief).toContain('Cash is short by');
    expect(enBrief).toContain('1 jobs are ready');
  });

  it('detects potential duplicate SKUs for cleanup merge suggestions without false positives', () => {
    const makeSku = (id: string, canonicalName: string): InventoryItemDto => ({
      id,
      canonicalName,
      normalizedKey: canonicalName.toLowerCase().replace(/[^a-z0-9]/g, ''),
      aliases: [],
      unitLabel: 'pcs',
      sellingPricePaise: 2_800,
      lastPurchasePricePaise: 2_200,
      gstRateBps: 0,
      trackQuantity: true,
      currentQtyMilli: 12_000,
      lowStockThresholdMilli: 3_000,
      shelfPhotoUrl: null,
      usageFrequency: 4,
    });

    const pairs = findPotentialDuplicateSkus([
      makeSku('sku-1', 'Tata Salt 1kg Pack'),
      makeSku('sku-2', 'Tata Salt Pack'),
      makeSku('sku-3', 'Parle G Biscuit'),
    ]);

    expect(pairs).toHaveLength(1);
    expect([pairs[0]!.source.id, pairs[0]!.target.id].sort()).toEqual(['sku-1', 'sku-2']);
  });

  it('replaces superseded pending clarification turn in appStore when replacesPendingTurnId arrives', () => {
    appStore.setState({
      optimisticVoiceTurns: [],
      pendingClarificationTurnId: null,
    });

    const baseMs = Date.now();
    appStore.addOptimisticVoiceTurn({
      idempotencyKey: 'pending-1',
      createdAtMs: baseMs,
      durationMs: 1800,
      status: 'PROCESSING',
      label: 'Bill process...',
    });

    const initialClarify: VoiceTurnResponseDto = {
      voiceTurnId: 'vt-pending-1',
      intent: 'CLARIFY_NEEDED',
      gateOutcome: 'CLARIFICATION_ASKED',
      transcript: 'Raju ko 450 diya',
      confidence: 0.72,
      tts: {
        mode: 'CLIENT_SPEECH_SYNTHESIS',
        provider: 'client-webspeech',
        locale: 'hi-IN',
        spokenText: 'Cash ya Udhaar?',
      },
      clarificationQuestion: 'Cash ya Udhaar?',
      clarificationChips: [
        { label: 'Cash', patchPayload: { field: 'payment_mode', value: 'CASH' } },
      ],
      clarificationDraftPreview: {
        txType: 'SALE_BILL',
        partyName: 'Raju',
        totalAmountPaise: 45_000,
      },
    };
    appStore.applyVoiceTurnResolved('pending-1', initialClarify, baseMs + 500);
    expect(appStore.getState().optimisticVoiceTurns.map((t) => t.voiceTurnId)).toEqual([
      'vt-pending-1',
    ]);

    appStore.addOptimisticVoiceTurn({
      idempotencyKey: 'patch-1',
      createdAtMs: baseMs + 1000,
      durationMs: 1200,
      status: 'PROCESSING',
      label: 'Patching draft...',
    });

    const patchedClarify: VoiceTurnResponseDto = {
      voiceTurnId: 'vt-pending-2',
      replacesPendingTurnId: 'vt-pending-1',
      intent: 'CORRECT_LAST',
      gateOutcome: 'CLARIFICATION_ASKED',
      transcript: '450 nahi 550 tha',
      confidence: 0.9,
      tts: {
        mode: 'CLIENT_SPEECH_SYNTHESIS',
        provider: 'client-webspeech',
        locale: 'hi-IN',
        spokenText: '550 update kar diya. Cash ya Udhaar?',
      },
      clarificationQuestion: 'Cash ya Udhaar?',
      clarificationChips: [
        { label: 'Cash', patchPayload: { field: 'payment_mode', value: 'CASH' } },
      ],
      clarificationDraftPreview: {
        txType: 'SALE_BILL',
        partyName: 'Raju',
        totalAmountPaise: 55_000,
      },
    };
    appStore.applyVoiceTurnResolved('patch-1', patchedClarify, baseMs + 1600);

    const remaining = appStore.getState().optimisticVoiceTurns;
    expect(remaining).toHaveLength(1);
    expect(remaining[0]!.voiceTurnId).toBe('vt-pending-2');
    expect(remaining[0]!.draftPreview?.totalAmountPaise).toBe(55_000);
  });

  it('serves GET /api/galla/briefing with live D1 totals and TTS payload', async () => {
    const guestRes = await apiJson<{ shopId: string }>('/api/auth/guest', {
      method: 'POST',
      body: { turnstileToken: 'dev-pass-test', preferredLocale: 'hi-IN' },
    });
    expect(guestRes.status).toBe(200);
    const cookie = extractSessionCookie(guestRes.res);

    const consentHash = await sha256Hex(getCanonicalDpdpNoticeString('hi-IN'));
    await apiJson('/api/onboarding/consent', {
      method: 'POST',
      cookie,
      body: {
        noticeVersion: DPDP_NOTICE_VERSION,
        noticeLocale: 'hi-IN',
        noticeTextSha256: consentHash,
        micEphemeralConsented: true,
        cameraOcrConsented: true,
        dataRightsAcknowledged: true,
      },
    });
    await apiJson('/api/onboarding/shop-profile', {
      method: 'PATCH',
      cookie,
      body: {
        shopName: 'Lumina Super Mart',
        tradeCategory: 'KIRANA_GROCERY',
      },
    });

    const todayIst = getCurrentIstDate();
    const txRes = await apiJson('/api/transactions', {
      method: 'POST',
      cookie,
      body: {
        idempotencyKey: generateUlid(),
        txType: 'SALE_BILL',
        businessDateIst: todayIst,
        items: [
          {
            itemName: 'Aashirvaad Atta',
            qtyMilli: 1000,
            unitLabel: 'bag',
            unitPricePaise: 42_000,
          },
        ],
        totalAmountPaise: 42_000,
        paymentLegs: [{ paymentMode: 'CASH', amountPaise: 42_000 }],
      },
    });
    expect(txRes.status).toBe(200);

    const briefingRes = await apiJson<{
      spokenText: string;
      locale: string;
      tts: { spokenText: string; mode: string };
    }>('/api/galla/briefing', { cookie });

    expect(briefingRes.status).toBe(200);
    expect(briefingRes.json.ok).toBe(true);
    expect(briefingRes.json.data.locale).toBe('hi-IN');
    expect(briefingRes.json.data.spokenText).toContain('Lumina Super Mart');
    expect(briefingRes.json.data.spokenText).toContain('1 bills');
    expect(briefingRes.json.data.tts.spokenText).toBe(briefingRes.json.data.spokenText);
  });

  it('patches uncommitted clarification draft via CORRECT_LAST and emits replacesPendingTurnId', async () => {
    const shopId = generateUlid();
    const todayIst = getCurrentIstDate();
    let callNum = 0;

    await typedEnv.DB.prepare(
      `INSERT INTO shops (id, shop_name, trade_category, primary_vertical_mode, preferred_locale, next_invoice_seq, next_job_seq, created_at_ms, updated_at_ms)
       VALUES (?1, 'Patch Test Shop', 'GENERAL_RETAIL', 'RETAIL_STOCK', 'hi-IN', 1, 1, ?2, ?2)`,
    )
      .bind(shopId, Date.now())
      .run();

    const mockExtractor: IMultimodalExtractor = {
      async extractVoiceTurn() {
        callNum += 1;
        if (callNum === 1) {
          return {
            model: 'gemini-3-flash-preview',
            latencyMs: 50,
            result: {
              detected_locale: 'hi-IN',
              acoustic_quality: 'CLEAN',
              raw_transcript: 'Raju ko shayad 450 diya',
              intent: 'CLARIFY_NEEDED',
              intent_confidence: 0.9,
              amount_confidence: 0.52,
              party_confidence: 0.9,
              payment_mode_confidence: 0.4,
              items: [],
              explicit_total_inr: 450,
              payment_splits: [],
              party_ref: { spoken_name: 'Raju', role: 'CUSTOMER' },
              expenses: [],
              clarification_question: 'Amount confirm karein: ₹450 ya ₹480?',
              clarification_options: [
                { label: '₹450', field: 'explicit_total_inr', value: '450' },
                { label: '₹480', field: 'explicit_total_inr', value: '480' },
              ],
            },
          };
        }
        return {
          model: 'gemini-3-flash-preview',
          latencyMs: 45,
          result: {
            detected_locale: 'hi-IN',
            acoustic_quality: 'CLEAN',
            raw_transcript: '450 nahi 550 tha',
            intent: 'CORRECT_LAST',
            intent_confidence: 0.95,
            amount_confidence: 0.96,
            party_confidence: 0.9,
            payment_mode_confidence: 0.4,
            items: [],
            explicit_total_inr: 550,
            payment_splits: [],
            expenses: [],
            correction_patch: {
              field: 'TOTAL_AMOUNT',
              new_amount_inr: 550,
            },
          },
        };
      },
      async reconcileTranscript() {
        throw new Error('not used');
      },
      async extractSnapBill() {
        throw new Error('not used');
      },
    };

    const mockAsr: IAsrProvider = {
      name: 'gcp-chirp-2',
      async transcribe() {
        return null;
      },
    };
    const mockTts: ITtsProvider = {
      async synthesize({ text, locale }) {
        return {
          latencyMs: 3,
          payload: {
            mode: 'CLIENT_SPEECH_SYNTHESIS',
            provider: 'client-webspeech',
            locale,
            spokenText: text,
          },
        };
      },
    };

    const orch = new VoiceTurnOrchestrator({
      db: typedEnv.DB,
      mediaBucket: typedEnv.MEDIA_BUCKET,
      extractor: mockExtractor,
      primaryAsr: mockAsr,
      fallbackAsr: mockAsr,
      tts: mockTts,
    });

    const auth = {
      sessionId: generateUlid(),
      sessionState: 'GUEST_ACTIVE' as const,
      clientIpHash: 'hash',
      userAgentShort: 'vitest',
      shop: {
        id: shopId,
        shopName: 'Patch Test Shop',
        ownerName: null,
        tradeCategory: 'GENERAL_RETAIL' as const,
        primaryVerticalMode: 'RETAIL_STOCK' as const,
        enableJobCards: false,
        enableInventory: true,
        preferredLocale: 'hi-IN' as const,
        cityLocality: null,
        stateCode: null,
        isGuest: true,
        phoneE164: null,
        upiVpa: null,
        upiPayeeName: null,
        gstEnabled: false,
        gstin: null,
        defaultGstRateBps: 0 as const,
        onboardingStep: 'COMPLETED' as const,
        nextInvoiceSeq: 1,
        nextJobSeq: 1,
        voicePipelineFlag: 'SINGLE_HOP_GEMINI' as const,
      },
    };

    const first = await orch.processVoiceTurn({
      auth,
      meta: {
        idempotencyKey: generateUlid(),
        businessDateIst: todayIst,
        clientRecordedAtMs: Date.now(),
        audioDurationMs: 1900,
        audioSnrDb: 18,
        activeScreenContext: 'HOME',
        offlineReplayed: false,
        deferTts: true,
      },
      audioBytes: new Uint8Array([1, 2, 3, 4]).buffer,
      audioMimeType: 'audio/webm',
    });

    expect(first.response.gateOutcome).toBe('CLARIFICATION_ASKED');
    expect(first.response.clarificationDraftPreview?.totalAmountPaise).toBe(45_000);

    const second = await orch.processVoiceTurn({
      auth,
      meta: {
        idempotencyKey: generateUlid(),
        businessDateIst: todayIst,
        clientRecordedAtMs: Date.now(),
        audioDurationMs: 1400,
        audioSnrDb: 18,
        activeScreenContext: 'HOME',
        offlineReplayed: false,
        pendingClarificationTurnId: first.response.voiceTurnId,
        deferTts: true,
      },
      audioBytes: new Uint8Array([5, 6, 7, 8]).buffer,
      audioMimeType: 'audio/webm',
    });

    expect(second.response.replacesPendingTurnId).toBe(first.response.voiceTurnId);
    expect(second.response.gateOutcome).toBe('COMMITTED');
    expect(second.response.committedTransaction?.totalAmountPaise).toBe(55_000);
    expect(second.response.committedTransaction?.upiPaidPaise).toBe(55_000);
    expect(second.response.quickSwitch?.options.find((o) => o.patchValue === 'UPI')?.isSelected).toBe(
      true,
    );

    const oldRow = await typedEnv.DB.prepare(
      `SELECT pending_draft_json FROM voice_turns WHERE shop_id = ?1 AND id = ?2`,
    )
      .bind(shopId, first.response.voiceTurnId)
      .first<{ pending_draft_json: string | null }>();
    expect(oldRow?.pending_draft_json).toBeNull();
  });

  it('supports optimistic Snap auto-commit + 10s quick-switch payment mode & slip total swapping in appStore', () => {
    const todayIst = getCurrentIstDate();
    const now = Date.now();
    appStore.setState({
      parties: [
        {
          id: 'party-sharma',
          partyType: 'CUSTOMER',
          displayName: 'Sharma Ji',
          disambiguatorTag: null,
          fullLabel: 'Sharma Ji',
          phoneE164: '+919999988888',
          preferredLocale: 'hi-IN',
          gstin: null,
          receivablePaise: 0,
          payablePaise: 0,
          nextDueDateIst: null,
          lastReminderSentAtMs: null,
          lastActivityAtMs: now,
        },
      ],
      todayTransactions: [],
      todayExpenses: [],
      totalReceivablePaise: 0,
      undoWindowsByEntityId: {},
      quickSwitchWindowsByEntityId: {},
      todayGalla: {
        businessDateIst: todayIst,
        openingCashPaise: 0,
        cashSalesInPaise: 0,
        cashUdhaarCollectedPaise: 0,
        cashJobAdvancesInPaise: 0,
        cashExpensesOutPaise: 0,
        cashSupplierPaidOutPaise: 0,
        expectedClosingCashPaise: 0,
        actualCountedCashPaise: null,
        variancePaise: null,
        reconciliationStatus: 'OPEN',
        upiTotalInPaise: 0,
        newUdhaarGivenPaise: 0,
      },
    });

    appStore.applySnapAutoCommitted(
      {
        snapDraftId: 'snap-1',
        documentRole: 'CUSTOMER_KACCHA_BILL',
        legibility: 'CLEAR',
        detectedLocale: 'hi-IN',
        proofPhotoR2Key: 'shops/s1/bills/snap-1.jpg',
        proofPhotoUrl: '/api/media/shops/s1/bills/snap-1.jpg',
        voiceContextTranscript: 'Sharma ji parchi',
        partyId: 'party-sharma',
        partyNameExtracted: 'Sharma Ji',
        invoiceNumberExtracted: null,
        billDateIst: todayIst,
        paymentStatusHint: 'UNKNOWN',
        items: [
          {
            inventoryItemId: null,
            rawText: 'Atta',
            normalizedName: 'Atta',
            qtyMilli: 1000,
            unitLabel: 'bag',
            unitPricePaise: 41_000,
            writtenLineTotalPaise: 41_000,
            computedLineTotalPaise: 41_000,
            confidence: 0.95,
          },
        ],
        computedSubtotalPaise: 41_000,
        taxPaise: 0,
        computedGrandTotalPaise: 41_000,
        writtenGrandTotalPaise: 39_000,
        mathMismatchPaise: 2_000,
        hasLineLevelMismatch: false,
        hasGrandTotalMismatch: true,
        autoCommitted: true,
        committedTransaction: {
          id: 'tx-snap-1',
          txType: 'SALE_BILL',
          invoiceNumber: 'INV-1',
          partyId: 'party-sharma',
          partyName: 'Sharma Ji',
          sourceChannel: 'PHOTO_PLUS_BOLO',
          businessDateIst: todayIst,
          isGstInvoice: false,
          subtotalPaise: 41_000,
          cgstPaise: 0,
          sgstPaise: 0,
          igstPaise: 0,
          totalAmountPaise: 41_000,
          cashPaidPaise: 0,
          upiPaidPaise: 41_000,
          advanceAdjustedPaise: 0,
          udhaarBalancePaise: 0,
          dueDateIst: null,
          proofPhotoUrl: '/api/media/shops/s1/bills/snap-1.jpg',
          itemsSummary: 'Atta (1 bag)',
          status: 'COMMITTED',
          undoExpiresAtMs: now + 10_000,
          createdAtMs: now,
        },
        undoToken: { entityType: 'TRANSACTION', entityId: 'tx-snap-1', expiresAtMs: now + 10_000 },
        quickSwitch: {
          entityType: 'TRANSACTION',
          entityId: 'tx-snap-1',
          assumedReason: 'Sahi jor ₹410 (UPI) • Badlein',
          expiresAtMs: now + 10_000,
          options: [
            { id: 'mode_upi', label: 'UPI', isSelected: true, tone: 'CYAN', patchKind: 'PAYMENT_MODE', patchValue: 'UPI' },
            { id: 'mode_cash', label: 'Cash', isSelected: false, tone: 'EMERALD', patchKind: 'PAYMENT_MODE', patchValue: 'CASH' },
            { id: 'mode_udhaar', label: 'Udhaar', isSelected: false, tone: 'AMBER', patchKind: 'PAYMENT_MODE', patchValue: 'UDHAAR' },
            { id: 'total_handwritten', label: 'Slip ₹390', isSelected: false, tone: 'AMBER', patchKind: 'TOTAL_AMOUNT', patchValue: '39000' },
          ],
        },
        tts: {
          mode: 'CLIENT_SPEECH_SYNTHESIS',
          provider: 'client-webspeech',
          locale: 'hi-IN',
          spokenText: 'Sahi jor ₹410 UPI save hua.',
        },
      },
      now,
    );

    expect(appStore.getState().todayTransactions[0]?.upiPaidPaise).toBe(41_000);
    expect(appStore.getState().todayGalla?.upiTotalInPaise).toBe(41_000);
    expect(appStore.getState().quickSwitchWindowsByEntityId['tx-snap-1']?.options).toHaveLength(4);

    // Tap quick-switch option: change payment mode from default UPI -> UDHAAR in 0ms
    const udhaarOpt = appStore
      .getState()
      .quickSwitchWindowsByEntityId['tx-snap-1']!.options.find((o) => o.patchValue === 'UDHAAR')!;
    appStore.optimisticApplyQuickSwitchChoice('tx-snap-1', udhaarOpt);

    expect(appStore.getState().todayTransactions[0]?.upiPaidPaise).toBe(0);
    expect(appStore.getState().todayTransactions[0]?.udhaarBalancePaise).toBe(41_000);
    expect(appStore.getState().todayGalla?.upiTotalInPaise).toBe(0);
    expect(appStore.getState().todayGalla?.newUdhaarGivenPaise).toBe(41_000);
    expect(appStore.getState().totalReceivablePaise).toBe(41_000);

    // Tap quick-switch option: swap Sahi Jor (₹410) -> Handwritten Slip Total (₹390)
    const slipOpt = appStore
      .getState()
      .quickSwitchWindowsByEntityId['tx-snap-1']!.options.find((o) => o.patchKind === 'TOTAL_AMOUNT')!;
    appStore.optimisticApplyQuickSwitchChoice('tx-snap-1', slipOpt);
    expect(appStore.getState().todayTransactions[0]?.totalAmountPaise).toBe(39_000);
    expect(appStore.getState().totalReceivablePaise).toBe(39_000);
  });

  it('supports PATCH /api/expenses/:id to flip defaulted UPI expense to CASH with live Galla drawer adjustment', async () => {
    const guestRes = await apiJson<{ shopId: string }>('/api/auth/guest', {
      method: 'POST',
      body: { turnstileToken: 'dev-pass-test', preferredLocale: 'hi-IN' },
    });
    const cookie = extractSessionCookie(guestRes.res);
    const consentHash = await sha256Hex(getCanonicalDpdpNoticeString('hi-IN'));
    await apiJson('/api/onboarding/consent', {
      method: 'POST',
      cookie,
      body: {
        noticeVersion: DPDP_NOTICE_VERSION,
        noticeLocale: 'hi-IN',
        noticeTextSha256: consentHash,
        micEphemeralConsented: true,
        cameraOcrConsented: true,
        dataRightsAcknowledged: true,
      },
    });
    const todayIst = getCurrentIstDate();
    const expRes = await apiJson<{ id: string; paymentMode: string }>('/api/expenses', {
      method: 'POST',
      cookie,
      body: {
        idempotencyKey: generateUlid(),
        category: 'TEA_SNACKS',
        description: 'Chai Nashta',
        amountPaise: 5_000,
        businessDateIst: todayIst,
      },
    });
    expect(expRes.status).toBe(200);
    expect(expRes.json.data.paymentMode).toBe('UPI');

    const switched = await apiJson<{ id: string; paymentMode: string }>(
      `/api/expenses/${encodeURIComponent(expRes.json.data.id)}`,
      {
        method: 'PATCH',
        cookie,
        body: { paymentMode: 'CASH' },
      },
    );
    expect(switched.status).toBe(200);
    expect(switched.json.data.paymentMode).toBe('CASH');

    const gallaRes = await apiJson<{ cashExpensesOutPaise: number }>('/api/galla/today', { cookie });
    expect(gallaRes.status).toBe(200);
    expect(gallaRes.json.data.cashExpensesOutPaise).toBe(5_000);
  });

  it('returns valid 7D overview, array items, array reorder-draft, and aging payloads for Insights page', async () => {
    const guestRes = await apiJson<{ sessionId: string }>('/api/auth/guest', {
      method: 'POST',
      body: {
        deviceInstallId: `insights-dev-${generateUlid()}`,
        preferredLocale: 'hi-IN',
        turnstileToken: 'test-pass',
      },
    });
    const cookie = extractSessionCookie(guestRes.res);
    const consentHash = await sha256Hex(getCanonicalDpdpNoticeString('hi-IN'));
    await apiJson('/api/onboarding/consent', {
      method: 'POST',
      cookie,
      body: {
        noticeVersion: DPDP_NOTICE_VERSION,
        noticeLocale: 'hi-IN',
        noticeTextSha256: consentHash,
        micEphemeralConsented: true,
        cameraOcrConsented: true,
        dataRightsAcknowledged: true,
      },
    });
    await apiJson('/api/onboarding/shop-profile', {
      method: 'PATCH',
      cookie,
      body: {
        shopName: 'Sharma Kirana Insights',
        primaryVerticalMode: 'RETAIL_KIRANA',
        enableJobCards: false,
        enableInventory: true,
      },
    });

    const todayIst = getCurrentIstDate();
    const txRes = await apiJson('/api/transactions', {
      method: 'POST',
      cookie,
      body: {
        idempotencyKey: generateUlid(),
        txType: 'SALE_BILL',
        businessDateIst: todayIst,
        newPartyName: 'Ramesh',
        totalAmountPaise: 45_000,
        paymentLegs: [{ paymentMode: 'UPI', amountPaise: 45_000 }],
        items: [
          {
            itemName: 'Tata Salt',
            qtyMilli: 2_000,
            unitLabel: 'pcs',
            unitPricePaise: 22_500,
            itemKind: 'PRODUCT',
          },
        ],
      },
    });
    expect(txRes.status).toBe(200);

    const [ov, items, aging, reorder, monthItems] = await Promise.all([
      apiJson<{ dailyTrend: Array<{ dateIst: string }>; salesSummary: { grossSalesPaise: number } }>(
        '/api/analytics/overview?range=7D',
        { cookie },
      ),
      apiJson<Array<{ displayName: string; qtySoldMilli: number }>>(
        '/api/analytics/items?range=7D&lens=FAST_QTY',
        { cookie },
      ),
      apiJson<{ agingBuckets: { fresh0To7DaysPaise: number } }>(
        '/api/analytics/parties-aging?range=7D',
        { cookie },
      ),
      apiJson<Array<unknown>>('/api/analytics/reorder-draft?coverDaysTarget=14', { cookie }),
      apiJson<Array<unknown>>(
        `/api/analytics/items?range=MONTH&lens=FAST_QTY&month=${todayIst.slice(0, 7)}`,
        { cookie },
      ),
    ]);

    expect(ov.status).toBe(200);
    expect(ov.json.data.salesSummary.grossSalesPaise).toBe(45_000);
    expect(ov.json.data.dailyTrend).toHaveLength(7);

    expect(items.status).toBe(200);
    expect(Array.isArray(items.json.data)).toBe(true);
    expect(items.json.data.length).toBeGreaterThanOrEqual(1);
    expect(items.json.data[0]?.displayName).toContain('Tata Salt');

    expect(aging.status).toBe(200);
    expect(typeof aging.json.data.agingBuckets.fresh0To7DaysPaise).toBe('number');

    expect(reorder.status).toBe(200);
    expect(Array.isArray(reorder.json.data)).toBe(true);

    expect(monthItems.status).toBe(200);
    expect(Array.isArray(monthItems.json.data)).toBe(true);
  });

  it('handles LOG_RETURN_REFUND by restoring tracked stock quantity and creating UPI refund expense with 10s quickSwitch', async () => {
    const shopId = generateUlid();
    const invId = generateUlid();
    const todayIst = getCurrentIstDate();
    const nowMs = Date.now();

    await typedEnv.DB.batch([
      typedEnv.DB.prepare(
        `INSERT INTO shops (id, shop_name, trade_category, primary_vertical_mode, enable_inventory, preferred_locale, next_invoice_seq, next_job_seq, created_at_ms, updated_at_ms)
         VALUES (?1, 'Return Test Kirana', 'KIRANA_GROCERY', 'RETAIL_STOCK', 1, 'hi-IN', 1, 1, ?2, ?2)`,
      ).bind(shopId, nowMs),
      typedEnv.DB.prepare(
        `INSERT INTO inventory_items (id, shop_id, canonical_name, normalized_key, phonetic_code, aliases_json, unit_label, selling_price_paise, last_purchase_price_paise, track_quantity, current_qty_milli, low_stock_threshold_milli, usage_frequency, is_archived, created_at_ms, updated_at_ms)
         VALUES (?1, ?2, 'Tata Salt', 'tatasalt', 'TSLT', '[]', 'pkt', 2800, 2200, 1, 5000, 2000, 3, 0, ?3, ?3)`,
      ).bind(invId, shopId, nowMs),
    ]);

    const mockExtractor: IMultimodalExtractor = {
      async extractVoiceTurn() {
        return {
          model: 'gemini-3-flash-preview',
          latencyMs: 45,
          result: {
            detected_locale: 'hi-IN',
            acoustic_quality: 'CLEAN',
            raw_transcript: 'Ramesh ne 2 packet Tata Salt wapas kiye 56 rupay',
            intent: 'LOG_RETURN_REFUND',
            intent_confidence: 0.94,
            amount_confidence: 0.96,
            party_confidence: 0.9,
            payment_mode_confidence: 0.4,
            party_ref: { spoken_name: 'Ramesh', role: 'CUSTOMER' },
            items: [{ matched_sku_id: invId, name: 'Tata Salt', qty: 2, unit: 'pkt', unit_price_inr: 28, line_total_inr: 56, item_kind: 'PRODUCT' }],
            explicit_total_inr: 56,
            payment_splits: [],
            expenses: [],
            clarification_options: [],
            spoken_confirmation_draft: 'Ramesh ko ₹56 wapsi likh liya.',
          },
        };
      },
      async reconcileTranscript() {
        throw new Error('not used');
      },
      async extractSnapBill() {
        throw new Error('not used');
      },
    };
    const mockAsr: IAsrProvider = { name: 'gcp-chirp-2', async transcribe() { return null; } };
    const mockTts: ITtsProvider = {
      async synthesize({ text, locale }) {
        return { latencyMs: 2, payload: { mode: 'CLIENT_SPEECH_SYNTHESIS', provider: 'client-webspeech', locale, spokenText: text } };
      },
    };

    const orch = new VoiceTurnOrchestrator({
      db: typedEnv.DB,
      mediaBucket: typedEnv.MEDIA_BUCKET,
      extractor: mockExtractor,
      primaryAsr: mockAsr,
      fallbackAsr: mockAsr,
      tts: mockTts,
    });

    const auth = {
      sessionId: generateUlid(),
      sessionState: 'GUEST_ACTIVE' as const,
      clientIpHash: 'hash',
      userAgentShort: 'vitest',
      shop: {
        id: shopId,
        shopName: 'Return Test Kirana',
        ownerName: null,
        tradeCategory: 'KIRANA_GROCERY' as const,
        primaryVerticalMode: 'RETAIL_STOCK' as const,
        enableJobCards: false,
        enableInventory: true,
        preferredLocale: 'hi-IN' as const,
        cityLocality: null,
        stateCode: null,
        isGuest: true,
        phoneE164: null,
        upiVpa: null,
        upiPayeeName: null,
        gstEnabled: false,
        gstin: null,
        defaultGstRateBps: 0 as const,
        onboardingStep: 'COMPLETED' as const,
        nextInvoiceSeq: 1,
        nextJobSeq: 1,
        voicePipelineFlag: 'SINGLE_HOP_GEMINI' as const,
      },
    };

    const out = await orch.processVoiceTurn({
      auth,
      meta: {
        idempotencyKey: generateUlid(),
        businessDateIst: todayIst,
        clientRecordedAtMs: nowMs,
        audioDurationMs: 1800,
        audioSnrDb: 20,
        activeScreenContext: 'HOME',
        offlineReplayed: false,
        deferTts: true,
      },
      audioBytes: new Uint8Array([1, 2, 3, 4]).buffer,
      mimeType: 'audio/webm',
    });

    expect(out.response.gateOutcome).toBe('COMMITTED');
    expect(out.response.intent).toBe('LOG_RETURN_REFUND');
    expect(out.response.createdExpense?.amountPaise).toBe(5600);
    expect(out.response.createdExpense?.paymentMode).toBe('UPI');
    expect(out.response.quickSwitch?.options.some((o) => o.patchValue === 'CASH')).toBe(true);

    const invRow = await typedEnv.DB.prepare(
      `SELECT current_qty_milli FROM inventory_items WHERE id = ?1`,
    )
      .bind(invId)
      .first<{ current_qty_milli: number }>();
    expect(invRow?.current_qty_milli).toBe(7000);
  });

  it('returns supplier payableSummary (Dena) in /api/analytics/parties-aging and marks reminded cooldown', async () => {
    const guestRes = await apiJson<{ sessionId: string }>('/api/auth/guest', {
      method: 'POST',
      body: {
        deviceInstallId: `dena-dev-${generateUlid()}`,
        preferredLocale: 'hi-IN',
        turnstileToken: 'test-pass',
      },
    });
    const cookie = extractSessionCookie(guestRes.res);
    const consentHash = await sha256Hex(getCanonicalDpdpNoticeString('hi-IN'));
    await apiJson('/api/onboarding/consent', {
      method: 'POST',
      cookie,
      body: {
        noticeVersion: DPDP_NOTICE_VERSION,
        noticeLocale: 'hi-IN',
        noticeTextSha256: consentHash,
        micEphemeralConsented: true,
        cameraOcrConsented: true,
        dataRightsAcknowledged: true,
      },
    });

    const todayIst = getCurrentIstDate();
    const supTx = await apiJson<{ partyId: string }>('/api/transactions', {
      method: 'POST',
      cookie,
      body: {
        idempotencyKey: generateUlid(),
        txType: 'SUPPLIER_PURCHASE',
        businessDateIst: todayIst,
        newPartyName: 'Mahaveer Wholesale',
        totalAmountPaise: 250_000,
        paymentLegs: [{ paymentMode: 'UDHAAR', amountPaise: 250_000 }],
        items: [],
      },
    });
    expect(supTx.status).toBe(200);

    const aging = await apiJson<{
      payableSummary?: { totalPayablePaise: number; suppliersCount: number; suppliers: Array<{ fullLabel: string; payablePaise: number }> };
    }>('/api/analytics/parties-aging?range=30D', { cookie });
    expect(aging.status).toBe(200);
    expect(aging.json.data.payableSummary?.suppliersCount).toBe(1);
    expect(aging.json.data.payableSummary?.totalPayablePaise).toBe(250_000);
    expect(aging.json.data.payableSummary?.suppliers[0]?.fullLabel).toContain('Mahaveer Wholesale');

    const markRes = await apiJson<{ remindedAtMs: number }>(
      `/api/parties/${encodeURIComponent(supTx.json.data.partyId)}/mark-reminded`,
      { method: 'POST', cookie },
    );
    expect(markRes.status).toBe(200);
    expect(markRes.json.data.remindedAtMs).toBeGreaterThan(0);
  });

  it('supports manual SKU add, distributor assignment, edit, movement history, voice stock response & archive delete', async () => {
    const guestRes = await apiJson<{ sessionId: string }>('/api/auth/guest', {
      method: 'POST',
      body: {
        deviceInstallId: `sku-crud-${generateUlid()}`,
        preferredLocale: 'hi-IN',
        turnstileToken: 'test-pass',
      },
    });
    const cookie = extractSessionCookie(guestRes.res);
    const consentHash = await sha256Hex(getCanonicalDpdpNoticeString('hi-IN'));
    await apiJson('/api/onboarding/consent', {
      method: 'POST',
      cookie,
      body: {
        noticeVersion: DPDP_NOTICE_VERSION,
        noticeLocale: 'hi-IN',
        noticeTextSha256: consentHash,
        micEphemeralConsented: true,
        cameraOcrConsented: true,
        dataRightsAcknowledged: true,
      },
    });

    // 1. Create SKU with cost, selling price, MRP, GST, initial stock & new distributor
    const createRes = await apiJson<InventoryItemDto>('/api/inventory', {
      method: 'POST',
      cookie,
      body: {
        canonicalName: 'Ashirvaad Atta 5kg',
        unitLabel: 'bag',
        sellingPricePaise: 26_500,
        lastPurchasePricePaise: 22_000,
        mrpPaise: 28_000,
        gstRateBps: 500,
        trackQuantity: true,
        currentQtyMilli: 12_000,
        lowStockThresholdMilli: 4000,
        supplierName: 'Annapurna Distributors',
        aliases: ['atta', 'ashirvaad'],
      },
    });
    expect(createRes.status).toBe(200);
    expect(createRes.json.data.canonicalName).toBe('Ashirvaad Atta 5kg');
    expect(createRes.json.data.preferredSupplierName).toContain('Annapurna Distributors');
    expect(createRes.json.data.lastPurchasePricePaise).toBe(22_000);
    expect(createRes.json.data.mrpPaise).toBe(28_000);

    const skuId = createRes.json.data.id;

    // 2. Verify GET /api/inventory returns no-store & populated supplier metadata
    const listRes = await apiJson<{ items: InventoryItemDto[] }>('/api/inventory', { cookie });
    expect(listRes.status).toBe(200);
    expect(listRes.res.headers.get('cache-control')).toBe('no-store');
    expect(listRes.json.data.items.some((i) => i.id === skuId && i.preferredSupplierName?.includes('Annapurna'))).toBe(true);

    // 3. Edit SKU (price, cost, stock qty, distributor)
    const patchRes = await apiJson<InventoryItemDto>(`/api/inventory/${encodeURIComponent(skuId)}`, {
      method: 'PATCH',
      cookie,
      body: {
        canonicalName: 'Aashirvaad Shudh Atta 5kg',
        sellingPricePaise: 27_000,
        lastPurchasePricePaise: 22_500,
        currentQtyMilli: 18_000,
        supplierName: 'Bharat Grain Depot',
      },
    });
    expect(patchRes.status).toBe(200);
    expect(patchRes.json.data.canonicalName).toBe('Aashirvaad Shudh Atta 5kg');
    expect(patchRes.json.data.currentQtyMilli).toBe(18_000);
    expect(patchRes.json.data.preferredSupplierName).toContain('Bharat Grain Depot');

    // 4. Verify movements logged for create (+12) and edit (+6)
    const movRes = await apiJson<{ movements: Array<{ deltaQtyMilli: number; qtyAfterMilli: number }> }>(
      `/api/inventory/${encodeURIComponent(skuId)}/movements`,
      { cookie },
    );
    expect(movRes.status).toBe(200);
    expect(movRes.json.data.movements).toHaveLength(2);
    expect(movRes.json.data.movements[0]?.qtyAfterMilli).toBe(18_000);

    // 5. Delete (soft-archive) SKU and verify it disappears from GET /api/inventory
    const delRes = await apiJson<{ deletedId: string }>(`/api/inventory/${encodeURIComponent(skuId)}`, {
      method: 'DELETE',
      cookie,
    });
    expect(delRes.status).toBe(200);
    expect(delRes.json.data.deletedId).toBe(skuId);

    const listAfterDel = await apiJson<{ items: InventoryItemDto[] }>('/api/inventory', { cookie });
    expect(listAfterDel.json.data.items.some((i) => i.id === skuId)).toBe(false);
  });

  it('populates updatedInventoryItems on WALK_TALK_STOCK voice turn responses', async () => {
    const shopId = generateUlid();
    const todayIst = getCurrentIstDate();
    const nowMs = Date.now();

    await typedEnv.DB.prepare(
      `INSERT INTO shops (id, shop_name, trade_category, primary_vertical_mode, enable_inventory, preferred_locale, next_invoice_seq, next_job_seq, created_at_ms, updated_at_ms)
       VALUES (?1, 'Walk Talk Kirana', 'KIRANA_GROCERY', 'RETAIL_STOCK', 1, 'hi-IN', 1, 1, ?2, ?2)`,
    )
      .bind(shopId, nowMs)
      .run();

    const mockExtractor: IMultimodalExtractor = {
      async extractVoiceTurn() {
        return {
          model: 'gemini-3-flash-preview',
          latencyMs: 40,
          result: {
            detected_locale: 'hi-IN',
            acoustic_quality: 'CLEAN',
            raw_transcript: 'Surf Excel 30 packet add karo Mahaveer Distributors se',
            intent: 'WALK_TALK_STOCK',
            intent_confidence: 0.96,
            amount_confidence: 0.95,
            party_confidence: 0.95,
            payment_mode_confidence: 0.95,
            party_ref: { spoken_name: 'Mahaveer Distributors', role: 'SUPPLIER' },
            items: [{ name: 'Surf Excel', qty: 30, unit: 'pkt', unit_price_inr: 20, item_kind: 'PRODUCT' }],
            explicit_total_inr: null,
            payment_splits: [],
            expenses: [],
            clarification_options: [],
            spoken_confirmation_draft: 'Surf Excel 30 packet stock mein save ho gaya.',
          },
        };
      },
      async reconcileTranscript() {
        throw new Error('not used');
      },
      async extractSnapBill() {
        throw new Error('not used');
      },
    };
    const mockAsr: IAsrProvider = { name: 'gcp-chirp-2', async transcribe() { return null; } };
    const mockTts: ITtsProvider = {
      async synthesize({ text, locale }) {
        return { latencyMs: 2, payload: { mode: 'CLIENT_SPEECH_SYNTHESIS', provider: 'client-webspeech', locale, spokenText: text } };
      },
    };

    const orch = new VoiceTurnOrchestrator({
      db: typedEnv.DB,
      mediaBucket: typedEnv.MEDIA_BUCKET,
      extractor: mockExtractor,
      primaryAsr: mockAsr,
      fallbackAsr: mockAsr,
      tts: mockTts,
    });

    const out = await orch.processVoiceTurn({
      auth: {
        sessionId: generateUlid(),
        sessionState: 'GUEST_ACTIVE',
        clientIpHash: 'hash',
        userAgentShort: 'vitest',
        shop: {
          id: shopId,
          shopName: 'Walk Talk Kirana',
          ownerName: null,
          tradeCategory: 'KIRANA_GROCERY',
          primaryVerticalMode: 'RETAIL_STOCK',
          enableJobCards: false,
          enableInventory: true,
          preferredLocale: 'hi-IN',
          cityLocality: null,
          stateCode: null,
          isGuest: true,
          phoneE164: null,
          upiVpa: null,
          upiPayeeName: null,
          gstEnabled: false,
          gstin: null,
          defaultGstRateBps: 0,
          onboardingStep: 'COMPLETED',
          nextInvoiceSeq: 1,
          nextJobSeq: 1,
          voicePipelineFlag: 'SINGLE_HOP_GEMINI',
        },
      },
      meta: {
        idempotencyKey: generateUlid(),
        businessDateIst: todayIst,
        clientRecordedAtMs: nowMs,
        audioDurationMs: 1900,
        audioSnrDb: 22,
        activeScreenContext: 'INVENTORY',
        offlineReplayed: false,
        deferTts: true,
      },
      audioBytes: new Uint8Array([1, 2, 3, 4]).buffer,
      mimeType: 'audio/webm',
    });

    expect(out.response.gateOutcome).toBe('COMMITTED');
    expect(out.response.intent).toBe('WALK_TALK_STOCK');
    expect(out.response.updatedInventoryItems).toHaveLength(1);
    expect(out.response.updatedInventoryItems?.[0]?.canonicalName).toBe('Surf Excel');
    expect(out.response.updatedInventoryItems?.[0]?.currentQtyMilli).toBe(30_000);
    expect(out.response.updatedInventoryItems?.[0]?.preferredSupplierName).toContain('Mahaveer Distributors');
  });

  it('exposes monthly quota, ttsCharsUsed, and voice_turns telemetry via GET /api/privacy/ai-usage', async () => {
    const guestRes = await apiJson<{ sessionId: string }>('/api/auth/guest', {
      method: 'POST',
      body: {
        deviceInstallId: `ai-usage-${generateUlid()}`,
        preferredLocale: 'hi-IN',
        turnstileToken: 'test-pass',
      },
    });
    const cookie = extractSessionCookie(guestRes.res);
    const consentHash = await sha256Hex(getCanonicalDpdpNoticeString('hi-IN'));
    await apiJson('/api/onboarding/consent', {
      method: 'POST',
      cookie,
      body: {
        noticeVersion: DPDP_NOTICE_VERSION,
        noticeLocale: 'hi-IN',
        noticeTextSha256: consentHash,
        micEphemeralConsented: true,
        cameraOcrConsented: true,
        dataRightsAcknowledged: true,
      },
    });
    const bootRes = await apiJson<{ shop: { id: string } }>('/api/bootstrap', { cookie });
    const shopId = bootRes.json.data.shop.id;
    const nowMs = Date.now();

    await typedEnv.DB.batch([
      typedEnv.DB
        .prepare(
          `INSERT INTO voice_turns (
            id, shop_id, idempotency_key, turn_modality, primary_model,
            escalated_asr_provider, tts_provider_used, detected_locale,
            transcript_redacted, detected_intent, overall_confidence, gate_outcome,
            spoken_reply_text, latency_total_ms, latency_ai_ms, latency_tts_ms, created_at_ms
          ) VALUES (?1, ?2, ?3, 'VOICE_ONLY', 'gemini-4-hydrogen', NULL, 'gcp-chirp3-hd', 'hi-IN',
            'Aaj ka hisaab?', 'QUERY_STORE_ANALYTICS', 0.96, 'QUERY_ANSWERED',
            'Aaj bikri ₹1,200', 420, 290, 90, ?4)`
        )
        .bind(generateUlid(nowMs), shopId, generateUlid(nowMs), nowMs),
      typedEnv.DB
        .prepare(
          `INSERT OR REPLACE INTO usage_quotas (
            shop_id, year_month, tier_code, voice_turns_used, voice_turns_limit,
            snap_scans_used, snap_scans_limit, tts_chars_used, updated_at_ms
          ) VALUES (?1, ?2, 'GUEST_TRIAL', 1, 100, 0, 25, 42, ?3)`
        )
        .bind(shopId, getCurrentIstDate().slice(0, 7), nowMs),
    ]);

    const usageRes = await apiJson<AiUsageSummaryDto>('/api/privacy/ai-usage', { cookie });
    expect(usageRes.status).toBe(200);
    expect(usageRes.json.data.quota.voiceTurnsUsed).toBe(1);
    expect(usageRes.json.data.quota.ttsCharsUsed).toBe(42);
    expect(usageRes.json.data.voiceTurnsTotal).toBe(1);
    expect(usageRes.json.data.avgAiLatencyMs).toBe(290);
    expect(usageRes.json.data.lastPrimaryModel).toBe('gemini-4-hydrogen');
    expect(usageRes.json.data.lastTtsProvider).toBe('gcp-chirp3-hd');
  });
});
