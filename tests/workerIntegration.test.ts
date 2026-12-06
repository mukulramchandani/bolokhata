// tests/workerIntegration.test.ts
import { beforeAll, describe, expect, it } from 'vitest';
import { applyD1Migrations, env, SELF, type D1Migration } from 'cloudflare:test';
import { getCanonicalDpdpNoticeString, DPDP_NOTICE_VERSION } from '../src/shared/contracts';
import { generateUlid } from '../src/shared/ulid';
import { getCurrentIstDate } from '../src/shared/istDate';
import { createStockInStaging } from '../src/worker/domain/inventoryService';
import { VoiceTurnOrchestrator } from '../src/worker/domain/voiceOrchestrator';
import type { IAsrProvider, IMultimodalExtractor, ITtsProvider } from '../src/worker/ai/interfaces';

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
  if (!match?.[1]) throw new Error(`Missing session cookie in header: ${setCookie}`);
  return match[1];
}

async function apiJson<T>(
  path: string,
  opts: { method?: string; cookie?: string; body?: unknown } = {}
): Promise<{ status: number; res: Response; json: { ok: boolean; deduplicated?: boolean; data: T; error?: { code: string; message: string } } }> {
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
  const json = (await res.json()) as {
    ok: boolean;
    deduplicated?: boolean;
    data: T;
    error?: { code: string; message: string };
  };
  return { status: res.status, res, json };
}

beforeAll(async () => {
  await applyD1Migrations(typedEnv.DB, typedEnv.TEST_MIGRATIONS);
});

describe('BoloKhata V1.0 End-to-End Edge Worker + D1 + R2 Integration', () => {
  it('supports Guest start -> DPDP consent -> Phone OTP promotion with zero data loss', async () => {
    const guestRes = await apiJson<{ shopId: string; isGuest: boolean }>('/api/auth/guest', {
      method: 'POST',
      body: { turnstileToken: 'dev-pass-test', preferredLocale: 'hi-IN' },
    });
    expect(guestRes.status).toBe(200);
    expect(guestRes.json.data.isGuest).toBe(true);
    const cookie = extractSessionCookie(guestRes.res);

    const hash = await sha256Hex(getCanonicalDpdpNoticeString('hi-IN'));
    const consentRes = await apiJson<{ onboardingStep: string }>('/api/onboarding/consent', {
      method: 'POST',
      cookie,
      body: {
        noticeVersion: DPDP_NOTICE_VERSION,
        noticeLocale: 'hi-IN',
        noticeTextSha256: hash,
        micEphemeralConsented: true,
        cameraOcrConsented: true,
        dataRightsAcknowledged: true,
      },
    });
    expect(consentRes.status).toBe(200);
    expect(consentRes.json.data.onboardingStep).toBe('SPOKEN_SETUP');

    const setupRes = await apiJson<{ shopName: string; primaryVerticalMode: string }>(
      '/api/onboarding/shop-profile',
      {
        method: 'PATCH',
        cookie,
        body: {
          shopName: 'Ramesh Bike Point',
          tradeCategory: 'MECHANIC_GARAGE',
          upiVpa: 'rameshbike@ybl',
          onboardingStep: 'COMPLETED',
        },
      }
    );
    expect(setupRes.status).toBe(200);
    expect(setupRes.json.data.primaryVerticalMode).toBe('SERVICE_JOB_CARDS');

    // Create a trial transaction as guest before verifying phone
    const todayIst = getCurrentIstDate();
    const trialKey = generateUlid();
    const txRes = await apiJson<{ id: string }>('/api/transactions', {
      method: 'POST',
      cookie,
      body: {
        idempotencyKey: trialKey,
        txType: 'SALE_BILL',
        businessDateIst: todayIst,
        newPartyName: 'Sharma Ji',
        items: [{ itemName: 'Clutch Wire', qtyMilli: 1000, unitLabel: 'pcs', unitPricePaise: 25000 }],
        totalAmountPaise: 25000,
        paymentLegs: [{ paymentMode: 'CASH', amountPaise: 25000 }],
      },
    });
    expect(txRes.status).toBe(200);

    // Promote guest -> verified phone account
    const otpSend = await apiJson<{ sent: boolean; devPreviewOtp?: string }>('/api/auth/send-otp', {
      method: 'POST',
      cookie,
      body: { phoneE164: '+919876543210', channel: 'WHATSAPP', turnstileToken: 'dev-pass-otp' },
    });
    expect(otpSend.status).toBe(200);
    expect(otpSend.json.data.devPreviewOtp).toMatch(/^\d{4}$/);

    const otpVerify = await apiJson<{ isGuest: boolean; shopId: string }>('/api/auth/verify-otp', {
      method: 'POST',
      cookie,
      body: { phoneE164: '+919876543210', otpCode: otpSend.json.data.devPreviewOtp },
    });
    expect(otpVerify.status).toBe(200);
    expect(otpVerify.json.data.isGuest).toBe(false);
    expect(otpVerify.json.data.shopId).toBe(guestRes.json.data.shopId);

    // Verify trial bill survived promotion intact
    const boot = await apiJson<{ todayTransactions: Array<{ id: string }> }>('/api/bootstrap', { cookie });
    expect(boot.status).toBe(200);
    expect(boot.json.data.todayTransactions.some((t) => t.id === txRes.json.data.id)).toBe(true);
  });

  it('enforces idempotency deduplication, split payments, patching, and 10s Undo reversals', async () => {
    const g = await apiJson<{ shopId: string }>('/api/auth/guest', {
      method: 'POST',
      body: { turnstileToken: 'dev-pass-test', preferredLocale: 'hi-IN' },
    });
    const cookie = extractSessionCookie(g.res);
    const todayIst = getCurrentIstDate();
    const idemKey = generateUlid();

    const payload = {
      idempotencyKey: idemKey,
      txType: 'SALE_BILL',
      businessDateIst: todayIst,
      newPartyName: 'Verma Contractor',
      items: [
        { itemName: 'PVC Pipe', qtyMilli: 2000, unitLabel: 'pcs', unitPricePaise: 18000 },
        { itemName: 'Valve', qtyMilli: 1000, unitLabel: 'pcs', unitPricePaise: 9000 },
      ],
      totalAmountPaise: 45000,
      paymentLegs: [
        { paymentMode: 'UPI', amountPaise: 20000 },
        { paymentMode: 'UDHAAR', amountPaise: 25000, dueDateIst: todayIst },
      ],
    };

    const first = await apiJson<{ id: string; partyId: string; udhaarBalancePaise: number }>('/api/transactions', {
      method: 'POST',
      cookie,
      body: payload,
    });
    expect(first.status).toBe(200);
    expect(first.json.data.udhaarBalancePaise).toBe(25000);

    // Retry with identical idempotencyKey -> zero duplicate commit!
    const dup = await apiJson<{ id: string }>('/api/transactions', {
      method: 'POST',
      cookie,
      body: payload,
    });
    expect(dup.status).toBe(200);
    expect(dup.json.deduplicated).toBe(true);
    expect(dup.json.data.id).toBe(first.json.data.id);

    // Patch total amount from ₹450 -> ₹550 (+₹100 Udhaar delta)
    const patched = await apiJson<{ totalAmountPaise: number; udhaarBalancePaise: number }>(
      `/api/transactions/${first.json.data.id}`,
      {
        method: 'PATCH',
        cookie,
        body: { totalAmountPaise: 55000 },
      }
    );
    expect(patched.status).toBe(200);
    expect(patched.json.data.totalAmountPaise).toBe(55000);
    expect(patched.json.data.udhaarBalancePaise).toBe(35000);

    // Undo reverses party receivable back to ₹0
    const undone = await apiJson<{ undone: boolean }>(`/api/transactions/${first.json.data.id}/undo`, {
      method: 'POST',
      cookie,
      body: {},
    });
    expect(undone.status).toBe(200);
    expect(undone.json.data.undone).toBe(true);

    const parties = await apiJson<Array<{ id: string; receivablePaise: number }>>('/api/parties', { cookie });
    const verma = parties.json.data.find((p) => p.id === first.json.data.partyId);
    expect(verma?.receivablePaise).toBe(0);
  });

  it('executes complete 4-Stage Job Card lifecycle and Stock-In staging verification', async () => {
    const g = await apiJson<{ shopId: string }>('/api/auth/guest', {
      method: 'POST',
      body: { turnstileToken: 'dev-pass-test', preferredLocale: 'kn-IN' },
    });
    const cookie = extractSessionCookie(g.res);
    const todayIst = getCurrentIstDate();

    // Stage 1: Intake Job Card (Est ₹1200, Adv ₹300 Cash -> Bal ₹900)
    const created = await apiJson<{ id: string; balanceDuePaise: number; jobCode: string }>(
      '/api/job-cards',
      {
        method: 'POST',
        cookie,
        body: {
          idempotencyKey: generateUlid(),
          customerName: 'Karthik',
          subjectDescription: 'Activa KA-01',
          workInstructions: 'Clutch wire + full service',
          initialEstimatePaise: 120000,
          advancePaidPaise: 30000,
          advancePaymentMode: 'CASH',
          businessDateIst: todayIst,
        },
      }
    );
    expect(created.status).toBe(200);
    expect(created.json.data.balanceDuePaise).toBe(90000);

    // Stage 2: Add ₹280 Spark Plug + ₹150 Brake Shoe -> Effective ₹1630, Bal ₹1330
    await apiJson(`/api/job-cards/${created.json.data.id}/items`, {
      method: 'POST',
      cookie,
      body: {
        idempotencyKey: generateUlid(),
        itemKind: 'SPARE_PART',
        description: 'Spark Plug',
        qtyMilli: 1000,
        unitLabel: 'pcs',
        unitPricePaise: 28000,
        businessDateIst: todayIst,
      },
    });
    const stage2 = await apiJson<{ effectiveTotalPaise: number; balanceDuePaise: number }>(
      `/api/job-cards/${created.json.data.id}/items`,
      {
        method: 'POST',
        cookie,
        body: {
          idempotencyKey: generateUlid(),
          itemKind: 'SPARE_PART',
          description: 'Brake Shoe',
          qtyMilli: 1000,
          unitLabel: 'pcs',
          unitPricePaise: 15000,
          businessDateIst: todayIst,
        },
      }
    );
    expect(stage2.json.data.effectiveTotalPaise).toBe(163000);
    expect(stage2.json.data.balanceDuePaise).toBe(133000);

    // Stage 3: Ready notification
    const ready = await apiJson<{ jobCard: { status: string }; whatsappMessage: string }>(
      `/api/job-cards/${created.json.data.id}/ready`,
      { method: 'POST', cookie, body: {} }
    );
    expect(ready.status).toBe(200);
    expect(ready.json.data.jobCard.status).toBe('READY');
    expect(ready.json.data.whatsappMessage).toContain('₹1,330');

    // Stage 4: Settle pickup via ₹1330 UPI
    const settled = await apiJson<{
      jobCard: { status: string; balanceDuePaise: number };
      transaction: { txType: string; totalAmountPaise: number; advanceAdjustedPaise: number; upiPaidPaise: number };
    }>(`/api/job-cards/${created.json.data.id}/settle`, {
      method: 'POST',
      cookie,
      body: {
        idempotencyKey: generateUlid(),
        businessDateIst: todayIst,
        paymentLegs: [{ paymentMode: 'UPI', amountPaise: 133000 }],
      },
    });
    expect(settled.status).toBe(200);
    expect(settled.json.data.jobCard.status).toBe('DELIVERED');
    expect(settled.json.data.transaction.txType).toBe('JOB_CARD_INVOICE');
    expect(settled.json.data.transaction.advanceAdjustedPaise).toBe(30000);
    expect(settled.json.data.transaction.upiPaidPaise).toBe(133000);

    // Check Galla includes the ₹300 Cash Job Advance!
    const galla = await apiJson<{ cashJobAdvancesInPaise: number; expectedClosingCashPaise: number }>(
      `/api/galla/today?dateIst=${todayIst}`,
      { cookie }
    );
    expect(galla.json.data.cashJobAdvancesInPaise).toBe(30000);
    expect(galla.json.data.expectedClosingCashPaise).toBe(30000);
  });

  it('enforces R2 tenant isolation and full DPDP Export + Cascading Erasure', async () => {
    const shopA = await apiJson<{ shopId: string }>('/api/auth/guest', {
      method: 'POST',
      body: { turnstileToken: 'dev-pass-a', preferredLocale: 'en-IN' },
    });
    const cookieA = extractSessionCookie(shopA.res);

    const shopB = await apiJson<{ shopId: string }>('/api/auth/guest', {
      method: 'POST',
      body: { turnstileToken: 'dev-pass-b', preferredLocale: 'en-IN' },
    });
    const cookieB = extractSessionCookie(shopB.res);

    const r2KeyA = `shops/${shopA.json.data.shopId}/bills/test-proof.webp`;
    await typedEnv.MEDIA_BUCKET.put(r2KeyA, new Uint8Array([1, 2, 3, 4]));

    // Shop B cannot read Shop A's R2 proof
    const forbidden = await SELF.fetch(`https://bolokhata.in/api/media/${r2KeyA}`, {
      headers: { Cookie: cookieB },
    });
    expect(forbidden.status).toBe(403);

    // Shop A can read its own R2 proof
    const allowed = await SELF.fetch(`https://bolokhata.in/api/media/${r2KeyA}`, {
      headers: { Cookie: cookieA },
    });
    expect(allowed.status).toBe(200);

    // DPDP Export
    const exported = await apiJson<{ shop: { id: string }; mediaUrls: string[] }>('/api/privacy/export', {
      cookie: cookieA,
    });
    expect(exported.status).toBe(200);
    expect(exported.json.data.shop.id).toBe(shopA.json.data.shopId);
    expect(exported.json.data.mediaUrls).toContain(`/api/media/${r2KeyA}`);

    // DPDP Erasure deletes R2 object + cascades D1 + writes tombstone
    const erased = await apiJson<{ erased: boolean; tombstoneId: string }>('/api/privacy/erase', {
      method: 'POST',
      cookie: cookieA,
      body: { confirmText: 'DELETE' },
    });
    expect(erased.status).toBe(200);
    expect(erased.json.data.erased).toBe(true);

    const afterObj = await typedEnv.MEDIA_BUCKET.get(r2KeyA);
    expect(afterObj).toBeNull();

    const afterShop = await typedEnv.DB.prepare(`SELECT id FROM shops WHERE id = ?1`)
      .bind(shopA.json.data.shopId)
      .first();
    expect(afterShop).toBeNull();
  });

  it('verifies Stock-In staging gate, SKU merge, Galla variance & CA export', async () => {
    const g = await apiJson<{ shopId: string }>('/api/auth/guest', {
      method: 'POST',
      body: { turnstileToken: 'dev-pass-inv', preferredLocale: 'hi-IN' },
    });
    const cookie = extractSessionCookie(g.res);
    const shopId = g.json.data.shopId;
    const todayIst = getCurrentIstDate();

    const staged = await createStockInStaging({
      db: typedEnv.DB,
      shopId,
      idempotencyKey: generateUlid(),
      supplierNameRaw: 'Mahavir Distributors',
      billDateIst: todayIst,
      billPhotoR2Key: `shops/${shopId}/stock-in/sample.webp`,
      lines: [
        {
          itemName: 'Fortune Oil 1L',
          matchedInventoryItemId: null,
          qtyMilli: 10000,
          unitLabel: 'ltr',
          purchaseUnitPricePaise: 12000,
          lineTotalPaise: 120000,
        },
      ],
      computedSubtotalPaise: 120000,
      extractedTaxPaise: 0,
      computedTotalPaise: 120000,
      printedOrWrittenTotalPaise: 120000,
      mathMismatchPaise: 0,
      suggestedPaymentMode: 'UDHAAR',
    });

    // While PENDING_VERIFY, inventory_items must have 0 tracked Fortune Oil!
    const beforeApprove = await apiJson<{ items: Array<{ canonicalName: string }>; pendingStaging: Array<{ id: string }> }>(
      '/api/inventory',
      { cookie }
    );
    expect(beforeApprove.json.data.items.length).toBe(0);
    expect(beforeApprove.json.data.pendingStaging[0]?.id).toBe(staged.id);

    // Owner edits qty 10 -> 9 and approves on UDHAAR
    const approved = await apiJson<{
      staging: { status: string };
      transaction: { txType: string; udhaarBalancePaise: number };
    }>(`/api/inventory/staging/${staged.id}/approve`, {
      method: 'POST',
      cookie,
      body: {
        idempotencyKey: generateUlid(),
        supplierName: 'Mahavir Distributors',
        businessDateIst: todayIst,
        lines: [
          {
            itemName: 'Fortune Oil 1L',
            qtyMilli: 9000,
            unitLabel: 'ltr',
            purchaseUnitPricePaise: 12000,
          },
        ],
        paymentMode: 'UDHAAR',
        finalTotalPaise: 108000,
      },
    });
    expect(approved.status).toBe(200);
    expect(approved.json.data.staging.status).toBe('APPROVED');
    expect(approved.json.data.transaction.txType).toBe('SUPPLIER_PURCHASE');

    const afterApprove = await apiJson<{
      items: Array<{ id: string; canonicalName: string; currentQtyMilli: number }>;
    }>('/api/inventory', { cookie });
    expect(afterApprove.json.data.items[0]?.currentQtyMilli).toBe(9000);

    // Expense + Galla variance check
    await apiJson('/api/expenses', {
      method: 'POST',
      cookie,
      body: {
        idempotencyKey: generateUlid(),
        category: 'TEA_SNACKS',
        description: 'Chai nashta',
        amountPaise: 12000,
        paymentMode: 'CASH',
        businessDateIst: todayIst,
      },
    });
    await apiJson('/api/transactions', {
      method: 'POST',
      cookie,
      body: {
        idempotencyKey: generateUlid(),
        txType: 'SALE_BILL',
        businessDateIst: todayIst,
        items: [{ itemName: 'Counter Sale', qtyMilli: 1000, unitLabel: 'pcs', unitPricePaise: 100000 }],
        totalAmountPaise: 100000,
        paymentLegs: [{ paymentMode: 'CASH', amountPaise: 100000 }],
      },
    });

    // Expected cash = 1000 - 120 = ₹880 (88000p); counted ₹850 -> variance -₹30 (-3000p)
    const gallaRec = await apiJson<{
      expectedClosingCashPaise: number;
      variancePaise: number;
      reconciliationStatus: string;
    }>('/api/galla/reconcile', {
      method: 'POST',
      cookie,
      body: {
        businessDateIst: todayIst,
        checkKind: 'CLOSING_COUNT',
        amountPaise: 85000,
      },
    });
    expect(gallaRec.json.data.expectedClosingCashPaise).toBe(88000);
    expect(gallaRec.json.data.variancePaise).toBe(-3000);
    expect(gallaRec.json.data.reconciliationStatus).toBe('MISMATCH_SHORT');

    const caPack = await apiJson<{
      salesRegister: unknown[];
      purchaseRegister: unknown[];
      expenses: unknown[];
    }>(`/api/exports/ca-pack?fromIst=${todayIst}&toIst=${todayIst}`, { cookie });
    expect(caPack.status).toBe(200);
    expect(caPack.json.data.salesRegister.length).toBe(1);
    expect(caPack.json.data.purchaseRegister.length).toBe(1);
    expect(caPack.json.data.expenses.length).toBe(1);
  });

  it('orchestrates noisy escalation disagreement clamping -> 2-chip clarification -> commit', async () => {
    const g = await apiJson<{ shopId: string }>('/api/auth/guest', {
      method: 'POST',
      body: { turnstileToken: 'dev-pass-orch', preferredLocale: 'hi-IN' },
    });
    const shopId = g.json.data.shopId;
    const todayIst = getCurrentIstDate();

    const mockExtractor: IMultimodalExtractor = {
      async extractVoiceTurn() {
        return {
          model: 'gemini-3-flash-preview',
          latencyMs: 120,
          result: {
            detected_locale: 'hi-IN',
            acoustic_quality: 'NOISY',
            raw_transcript: 'Raju ka 450 likh do',
            intent: 'LOG_SALE_OR_UDHAAR',
            intent_confidence: 0.94,
            amount_confidence: 0.81,
            party_confidence: 0.9,
            payment_mode_confidence: 0.91,
            items: [],
            explicit_total_inr: 450,
            payment_splits: [{ mode: 'UDHAAR', amount_inr: 450, is_remainder: false }],
            party_ref: { spoken_name: 'Raju', role: 'CUSTOMER' },
            expenses: [],
            clarification_options: [],
            spoken_confirmation_draft: 'Raju ka 450 udhaar.',
          },
        };
      },
      async reconcileTranscript() {
        return {
          model: 'gemini-3-flash-preview+reconcile',
          latencyMs: 90,
          result: {
            detected_locale: 'hi-IN',
            acoustic_quality: 'NOISY',
            raw_transcript: 'Raju ka 550 udhaar likh do',
            intent: 'LOG_SALE_OR_UDHAAR',
            intent_confidence: 0.94,
            amount_confidence: 0.92,
            party_confidence: 0.92,
            payment_mode_confidence: 0.94,
            items: [],
            explicit_total_inr: 550,
            payment_splits: [{ mode: 'UDHAAR', amount_inr: 550, is_remainder: false }],
            party_ref: { spoken_name: 'Raju', role: 'CUSTOMER' },
            expenses: [],
            clarification_options: [],
            spoken_confirmation_draft: 'Raju ka 550 udhaar.',
          },
        };
      },
      async extractSnapBill() {
        throw new Error('not used');
      },
    };

    let asrCalled = false;
    const mockAsr: IAsrProvider = {
      name: 'sarvam-saaras-v3',
      async transcribe() {
        asrCalled = true;
        return {
          provider: 'sarvam-saaras-v3',
          transcript: 'Raju ka 550 udhaar likh do',
          detectedLocale: 'hi-IN',
          confidence: 0.92,
          latencyMs: 110,
        };
      },
    };
    const mockFallbackAsr: IAsrProvider = {
      name: 'gcp-chirp-2',
      async transcribe() {
        return null;
      },
    };
    const mockTts: ITtsProvider = {
      async synthesize({ text, locale }) {
        return {
          latencyMs: 5,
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
      fallbackAsr: mockFallbackAsr,
      tts: mockTts,
    });

    const shopProfile = {
      id: shopId,
      shopName: 'Test Shop',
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
      voicePipelineFlag: 'HYBRID_ESCALATION' as const,
    };

    const turnRes = await orch.processVoiceTurn({
      auth: {
        sessionId: generateUlid(),
        sessionState: 'GUEST_ACTIVE',
        clientIpHash: 'hash',
        userAgentShort: 'vitest',
        shop: shopProfile,
      },
      meta: {
        idempotencyKey: generateUlid(),
        businessDateIst: todayIst,
        clientRecordedAtMs: Date.now(),
        audioDurationMs: 2500,
        audioSnrDb: 5.5,
        activeScreenContext: 'HOME',
        offlineReplayed: false,
      },
      audioBytes: new Uint8Array([1, 2, 3, 4]).buffer,
      audioMimeType: 'audio/webm',
    });

    // Cross-model disagreement (450 vs 550) MUST clamp confidence to 0.65 & block silent commit!
    expect(asrCalled).toBe(true);
    expect(turnRes.response.gateOutcome).toBe('CLARIFICATION_ASKED');
    expect(turnRes.response.confidence).toBe(0.65);
    expect(turnRes.response.clarificationChips).toHaveLength(2);

    // Resolving the chip commits ₹550 Udhaar cleanly
    const resolved = await orch.resolveClarificationChip({
      auth: {
        sessionId: generateUlid(),
        sessionState: 'GUEST_ACTIVE',
        clientIpHash: 'hash',
        userAgentShort: 'vitest',
        shop: shopProfile,
      },
      pendingTurnId: turnRes.response.voiceTurnId,
      idempotencyKey: generateUlid(),
      chosenField: 'explicit_total_inr',
      value: '550',
      businessDateIst: todayIst,
    });
    expect(resolved.gateOutcome).toBe('COMMITTED');
    expect(resolved.committedTransaction?.totalAmountPaise).toBe(55000);

    // Verify deferTts skips blocking server TTS during /api/voice/turn and /api/voice/tts synthesizes on demand
    let ttsCalled = 0;
    const trackingTts: ITtsProvider = {
      async synthesize(args) {
        ttsCalled += 1;
        return mockTts.synthesize(args);
      },
    };
    const fastOrch = new VoiceTurnOrchestrator({
      db: typedEnv.DB,
      mediaBucket: typedEnv.MEDIA_BUCKET,
      extractor: mockExtractor,
      primaryAsr: mockAsr,
      fallbackAsr: mockFallbackAsr,
      tts: trackingTts,
    });
    const deferredOut = await fastOrch.processVoiceTurn({
      auth: {
        sessionId: generateUlid(),
        sessionState: 'GUEST_ACTIVE',
        clientIpHash: 'hash',
        userAgentShort: 'vitest',
        shop: { ...shopProfile, voicePipelineFlag: 'SINGLE_HOP_GEMINI' },
      },
      meta: {
        idempotencyKey: generateUlid(),
        businessDateIst: todayIst,
        clientRecordedAtMs: Date.now(),
        audioDurationMs: 2200,
        audioSnrDb: 18,
        activeScreenContext: 'HOME',
        offlineReplayed: false,
        deferTts: true,
      },
      audioBytes: new Uint8Array([1, 2, 3, 4]).buffer,
      audioMimeType: 'audio/webm',
    });
    expect(ttsCalled).toBe(0);
    expect(deferredOut.response.tts.mode).toBe('CLIENT_SPEECH_SYNTHESIS');

    const ttsApiRes = await apiJson<{ mode: string; spokenText: string }>('/api/voice/tts', {
      method: 'POST',
      cookie: extractSessionCookie(g.res),
      body: { text: deferredOut.response.tts.spokenText, locale: 'hi-IN' },
    });
    expect(ttsApiRes.status).toBe(200);
    expect(ttsApiRes.json.data.spokenText).toBeTruthy();
  });

  it('supports PATCH /api/parties/:id, duplicate-phone lookup/conflict guard, and walk-in bill linking', async () => {
    const guest = await apiJson<{ shopId: string }>('/api/auth/guest', {
      method: 'POST',
      body: { turnstileToken: 'dev-pass-test', preferredLocale: 'hi-IN' },
    });
    const cookie = extractSessionCookie(guest.res);
    const hash = await sha256Hex(getCanonicalDpdpNoticeString('hi-IN'));
    await apiJson('/api/onboarding/consent', {
      method: 'POST',
      cookie,
      body: {
        noticeVersion: DPDP_NOTICE_VERSION,
        noticeLocale: 'hi-IN',
        noticeTextSha256: hash,
        micEphemeralConsented: true,
        cameraOcrConsented: true,
        dataRightsAcknowledged: true,
      },
    });

    // 1. Create Raju without mobile number, then add +919876543210 via PATCH /api/parties/:id
    const rajuCreate = await apiJson<{ id: string; fullLabel: string; phoneE164: string | null }>(
      '/api/parties',
      {
        method: 'POST',
        cookie,
        body: { partyType: 'CUSTOMER', displayName: 'Raju' },
      }
    );
    expect(rajuCreate.status).toBe(200);
    expect(rajuCreate.json.data.phoneE164).toBeNull();

    const rajuPatch = await apiJson<{ id: string; fullLabel: string; phoneE164: string | null }>(
      `/api/parties/${encodeURIComponent(rajuCreate.json.data.id)}`,
      {
        method: 'PATCH',
        cookie,
        body: { displayName: 'Raju Sharma', phoneE164: '+919876543210' },
      }
    );
    expect(rajuPatch.status).toBe(200);
    expect(rajuPatch.json.data.fullLabel).toBe('Raju Sharma');
    expect(rajuPatch.json.data.phoneE164).toBe('+919876543210');

    // 2. Duplicate mobile number check: another party cannot steal an existing number
    const sureshCreate = await apiJson<{ id: string }>('/api/parties', {
      method: 'POST',
      cookie,
      body: { partyType: 'CUSTOMER', displayName: 'Suresh' },
    });
    const dupPatch = await apiJson(`/api/parties/${encodeURIComponent(sureshCreate.json.data.id)}`, {
      method: 'PATCH',
      cookie,
      body: { phoneE164: '+919876543210' },
    });
    expect(dupPatch.status).toBe(400);

    // 3. Creating a party with existing mobile reuses Raju Sharma instead of creating a duplicate
    const reuseCreate = await apiJson<{ id: string; fullLabel: string }>('/api/parties', {
      method: 'POST',
      cookie,
      body: { partyType: 'CUSTOMER', displayName: 'Random Name', phoneE164: '+919876543210' },
    });
    expect(reuseCreate.status).toBe(200);
    expect(reuseCreate.json.data.id).toBe(rajuCreate.json.data.id);
    expect(reuseCreate.json.data.fullLabel).toBe('Raju Sharma');

    // 4. Linking a walk-in Udhaar bill to Raju Sharma updates partyName + party receivable cleanly
    const todayIst = getCurrentIstDate();
    const walkInBill = await apiJson<{ id: string; partyId: string | null }>(
      '/api/transactions',
      {
        method: 'POST',
        cookie,
        body: {
          idempotencyKey: generateUlid(),
          txType: 'SALE_BILL',
          businessDateIst: todayIst,
          partyId: null,
          newPartyName: null,
          items: [{ itemName: 'Tea', qtyMilli: 1000, unitLabel: 'cup', unitPricePaise: 15_000, gstRateBps: 0 }],
          totalAmountPaise: 15_000,
          paymentLegs: [{ paymentMode: 'UDHAAR', amountPaise: 15_000 }],
          isGstInvoice: false,
        },
      }
    );
    expect(walkInBill.status).toBe(200);
    expect(walkInBill.json.data.partyId).toBeNull();

    const linkedTx = await apiJson<{ id: string; partyId: string | null; partyName: string | null }>(
      `/api/transactions/${encodeURIComponent(walkInBill.json.data.id)}`,
      {
        method: 'PATCH',
        cookie,
        body: { partyId: rajuCreate.json.data.id },
      }
    );
    expect(linkedTx.status).toBe(200);
    expect(linkedTx.json.data.partyId).toBe(rajuCreate.json.data.id);
    expect(linkedTx.json.data.partyName).toBe('Raju Sharma');

    const partiesList = await apiJson<Array<{ id: string; receivablePaise: number }>>('/api/parties', {
      cookie,
    });
    expect(
      partiesList.json.data.find((p) => p.id === rajuCreate.json.data.id)?.receivablePaise
    ).toBe(15_000);
  });

  it('auto-commits missing payment mode directly as UPI with 10s quick-switch instead of blocking modal', async () => {
    const g = await apiJson<{ shopId: string }>('/api/auth/guest', {
      method: 'POST',
      body: { turnstileToken: 'dev-pass-clarify', preferredLocale: 'hi-IN' },
    });
    const cookie = extractSessionCookie(g.res);
    const shopId = g.json.data.shopId;
    const todayIst = getCurrentIstDate();

    const mockExtractor: IMultimodalExtractor = {
      async extractVoiceTurn() {
        return {
          model: 'gemini-3-flash-preview',
          latencyMs: 90,
          result: {
            detected_locale: 'hi-IN',
            acoustic_quality: 'CLEAN',
            raw_transcript: 'Raju ka 300 bill',
            intent: 'CLARIFY_NEEDED',
            intent_confidence: 0.94,
            amount_confidence: 0.95,
            party_confidence: 0.92,
            payment_mode_confidence: 0.4,
            items: [],
            explicit_total_inr: 300,
            payment_splits: [],
            party_ref: { spoken_name: 'Raju', role: 'CUSTOMER' },
            expenses: [],
            clarification_question: 'Cash mila ya UPI?',
            clarification_options: [
              { label: 'Cash Mila', field: 'payment_mode', value: 'CASH' },
              { label: 'UPI Mila', field: 'payment_mode', value: 'UPI' },
            ],
            // Stale question draft stored inside pending draft — must NEVER be spoken once clarified!
            spoken_confirmation_draft: 'Cash me karna hai ya UPI me karna hai?',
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
          latencyMs: 4,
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

    const shopProfile = {
      id: shopId,
      shopName: 'Test Store',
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
    };

    const turnRes = await orch.processVoiceTurn({
      auth: {
        sessionId: generateUlid(),
        sessionState: 'GUEST_ACTIVE',
        clientIpHash: 'hash',
        userAgentShort: 'vitest',
        shop: shopProfile,
      },
      meta: {
        idempotencyKey: generateUlid(),
        businessDateIst: todayIst,
        clientRecordedAtMs: Date.now(),
        audioDurationMs: 2100,
        audioSnrDb: 18,
        activeScreenContext: 'HOME',
        offlineReplayed: false,
        deferTts: true,
      },
      audioBytes: new Uint8Array([1, 2, 3, 4]).buffer,
      audioMimeType: 'audio/webm',
    });

    expect(turnRes.response.gateOutcome).toBe('COMMITTED');
    expect(turnRes.response.committedTransaction?.upiPaidPaise).toBe(30_000);
    expect(turnRes.response.committedTransaction?.cashPaidPaise).toBe(0);
    expect(turnRes.response.quickSwitch?.options.map((o) => o.patchValue)).toEqual([
      'UPI',
      'CASH',
      'UDHAAR',
    ]);
    expect(
      turnRes.response.quickSwitch?.options.find((o) => o.patchValue === 'UPI')?.isSelected
    ).toBe(true);
    expect(turnRes.response.tts.spokenText).toContain('UPI');
    expect(turnRes.response.tts.spokenText).not.toContain('?');
    expect(turnRes.response.tts.spokenText.toLowerCase()).not.toContain('karna hai');

    // Quick-switch pill tap (UPI -> CASH within 10s window) patches transaction cleanly
    const txId = turnRes.response.committedTransaction!.id;
    const switched = await apiJson<{ id: string; cashPaidPaise: number; upiPaidPaise: number }>(
      `/api/transactions/${encodeURIComponent(txId)}`,
      {
        method: 'PATCH',
        cookie,
        body: {
          paymentLegs: [{ paymentMode: 'CASH', amountPaise: 30_000 }],
        },
      }
    );
    expect(switched.status).toBe(200);
    expect(switched.json.data.cashPaidPaise).toBe(30_000);
    expect(switched.json.data.upiPaidPaise).toBe(0);
  });
});
