// tests/analytics.spec.ts
import { beforeAll, describe, expect, it } from 'vitest';
import { applyD1Migrations, env, SELF, type D1Migration } from 'cloudflare:test';
import {
  DPDP_NOTICE_VERSION,
  getCanonicalDpdpNoticeString,
  type ItemVelocityMetricDto,
  type PartiesAgingAnalyticsDto,
  type ReorderDraftGroupDto,
  type StoreAnalyticsOverviewDto,
  type TransactionCardDto,
} from '../src/shared/contracts';
import { addDaysIst, getCurrentIstDate } from '../src/shared/istDate';
import { generateUlid } from '../src/shared/ulid';
import { createStockInStaging } from '../src/worker/domain/inventoryService';
import { VoiceTurnOrchestrator } from '../src/worker/domain/voiceOrchestrator';
import type { IAsrProvider, IMultimodalExtractor, ITtsProvider } from '../src/worker/ai/interfaces';
import type { VoiceExtractionResult } from '../src/worker/ai/schemas';
import { appStore } from '../src/client/state/appStore';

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
): Promise<{
  status: number;
  res: Response;
  json: { ok: boolean; data: T; error?: { code: string; message: string } };
}> {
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
    data: T;
    error?: { code: string; message: string };
  };
  return { status: res.status, res, json };
}

async function createOnboardedShop(opts: {
  shopName: string;
  tradeCategory: 'GENERAL_RETAIL' | 'MECHANIC_GARAGE';
  tokenSuffix: string;
}): Promise<{ shopId: string; cookie: string }> {
  const guestRes = await apiJson<{ shopId: string }>('/api/auth/guest', {
    method: 'POST',
    body: { turnstileToken: `dev-pass-${opts.tokenSuffix}`, preferredLocale: 'hi-IN' },
  });
  expect(guestRes.status).toBe(200);
  const cookie = extractSessionCookie(guestRes.res);
  const shopId = guestRes.json.data.shopId;

  const hash = await sha256Hex(getCanonicalDpdpNoticeString('hi-IN'));
  const consentRes = await apiJson('/api/onboarding/consent', {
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

  const profileRes = await apiJson('/api/onboarding/shop-profile', {
    method: 'PATCH',
    cookie,
    body: {
      shopName: opts.shopName,
      tradeCategory: opts.tradeCategory,
      enableInventory: true,
      preferredLocale: 'hi-IN',
    },
  });
  expect(profileRes.status).toBe(200);

  return { shopId, cookie };
}

beforeAll(async () => {
  await applyD1Migrations(typedEnv.DB, typedEnv.TEST_MIGRATIONS);
});

describe('Store-Level Analytics ("Dukaan Ka Hisaab & Bikri Insights")', () => {
  it('tracks split Cash/UPI/Udhaar rollups, honest margin, 7-day cost backfill, patch & 10s undo reversals', async () => {
    const { shopId, cookie } = await createOnboardedShop({
      shopName: 'Sharma Kirana Insights',
      tradeCategory: 'GENERAL_RETAIL',
      tokenSuffix: 'anl-1',
    });
    const todayIst = getCurrentIstDate();
    const nowMs = Date.now();

    // Seed Inventory Item A (known purchase cost ₹80, sell ₹100) and Item B (cost 0 unknown initially, sell ₹250)
    const itemAId = generateUlid(nowMs);
    const itemBId = generateUlid(nowMs + 1);
    await typedEnv.DB.batch([
      typedEnv.DB
        .prepare(
          `INSERT INTO inventory_items (
            id, shop_id, canonical_name, normalized_key, phonetic_code, unit_label, track_quantity,
            current_qty_milli, low_stock_threshold_milli, selling_price_paise,
            last_purchase_price_paise, usage_frequency, created_at_ms, updated_at_ms
          ) VALUES (?1, ?2, 'Toor Dal', 'toor dal', 'TRDL', 'kg', 1, 25000, 10000, 10000, 8000, 3, ?3, ?3)`
        )
        .bind(itemAId, shopId, nowMs),
      typedEnv.DB
        .prepare(
          `INSERT INTO inventory_items (
            id, shop_id, canonical_name, normalized_key, phonetic_code, unit_label, track_quantity,
            current_qty_milli, low_stock_threshold_milli, selling_price_paise,
            last_purchase_price_paise, usage_frequency, created_at_ms, updated_at_ms
          ) VALUES (?1, ?2, 'Fortune Oil', 'fortune oil', 'FRTN', 'pcs', 1, 3000, 10000, 25000, 0, 2, ?3, ?3)`
        )
        .bind(itemBId, shopId, nowMs),
    ]);

    // Commit split bill: 5kg Toor Dal (₹500, costed) + 2pcs Fortune Oil (₹500, uncosted) = ₹1000
    // Paid: ₹500 Cash + ₹300 UPI + ₹200 Udhaar
    const billRes = await apiJson<TransactionCardDto>('/api/transactions', {
      method: 'POST',
      cookie,
      body: {
        idempotencyKey: generateUlid(),
        txType: 'SALE_BILL',
        businessDateIst: todayIst,
        newPartyName: 'Vikram Ji',
        items: [
          {
            inventoryItemId: itemAId,
            itemName: 'Toor Dal',
            qtyMilli: 5000,
            unitLabel: 'kg',
            unitPricePaise: 10000,
            itemKind: 'PRODUCT',
          },
          {
            inventoryItemId: itemBId,
            itemName: 'Fortune Oil',
            qtyMilli: 2000,
            unitLabel: 'pcs',
            unitPricePaise: 25000,
            itemKind: 'PRODUCT',
          },
        ],
        totalAmountPaise: 100000,
        paymentLegs: [
          { paymentMode: 'CASH', amountPaise: 50000 },
          { paymentMode: 'UPI', amountPaise: 30000 },
          { paymentMode: 'UDHAAR', amountPaise: 20000 },
        ],
      },
    });
    expect(billRes.status).toBe(200);
    const txId = billRes.json.data.id;

    // Verify honest margin: only Toor Dal (₹500 rev, ₹400 cost => ₹100 profit) counted; Fortune Oil in topUncostedItems
    const ov1 = await apiJson<StoreAnalyticsOverviewDto>('/api/analytics/overview?range=TODAY', { cookie });
    expect(ov1.status).toBe(200);
    expect(ov1.json.data.salesSummary.grossSalesPaise).toBe(100000);
    expect(ov1.json.data.salesSummary.cashInPaise).toBe(50000);
    expect(ov1.json.data.salesSummary.upiInPaise).toBe(30000);
    expect(ov1.json.data.salesSummary.newUdhaarPaise).toBe(20000);
    expect(ov1.json.data.marginSummary.costedRevenuePaise).toBe(50000);
    expect(ov1.json.data.marginSummary.uncostedRevenuePaise).toBe(50000);
    expect(ov1.json.data.marginSummary.coveragePct).toBe(50);
    expect(ov1.json.data.marginSummary.verifiedGrossProfitPaise).toBe(10000);
    expect(ov1.json.data.marginSummary.topUncostedItems.some((u) => u.inventoryItemId === itemBId)).toBe(true);

    // Quick-set Fortune Oil purchase cost = ₹200 -> 7-day backfill must promote cost coverage to 100% and profit to ₹200
    const costPatch = await apiJson(`/api/inventory/${itemBId}/cost`, {
      method: 'PATCH',
      cookie,
      body: { purchaseUnitPricePaise: 20000 },
    });
    expect(costPatch.status).toBe(200);

    const ov2 = await apiJson<StoreAnalyticsOverviewDto>('/api/analytics/overview?range=TODAY', { cookie });
    expect(ov2.json.data.marginSummary.coveragePct).toBe(100);
    expect(ov2.json.data.marginSummary.costedRevenuePaise).toBe(100000);
    expect(ov2.json.data.marginSummary.uncostedRevenuePaise).toBe(0);
    expect(ov2.json.data.marginSummary.verifiedGrossProfitPaise).toBe(20000);

    // Test Patch + 10s Undo reversal & zero negative underflow
    const bill2 = await apiJson<TransactionCardDto>('/api/transactions', {
      method: 'POST',
      cookie,
      body: {
        idempotencyKey: generateUlid(),
        txType: 'SALE_BILL',
        businessDateIst: todayIst,
        items: [],
        totalAmountPaise: 40000,
        paymentLegs: [{ paymentMode: 'CASH', amountPaise: 40000 }],
      },
    });
    expect(bill2.status).toBe(200);
    const bill2Id = bill2.json.data.id;

    const patchRes = await apiJson<TransactionCardDto>(`/api/transactions/${bill2Id}`, {
      method: 'PATCH',
      cookie,
      body: {
        totalAmountPaise: 60000,
        paymentLegs: [{ paymentMode: 'CASH', amountPaise: 60000 }],
      },
    });
    expect(patchRes.status).toBe(200);

    const ovAfterPatch = await apiJson<StoreAnalyticsOverviewDto>('/api/analytics/overview?range=TODAY', { cookie });
    expect(ovAfterPatch.json.data.salesSummary.grossSalesPaise).toBe(160000);
    expect(ovAfterPatch.json.data.salesSummary.cashInPaise).toBe(110000);

    const undoBill2 = await apiJson(`/api/transactions/${bill2Id}/undo`, {
      method: 'POST',
      cookie,
      body: { reason: '10s_bar_undo' },
    });
    expect(undoBill2.status).toBe(200);

    // Also test Expense + Expense Undo reversal
    const expRes = await apiJson<{ id: string }>('/api/expenses', {
      method: 'POST',
      cookie,
      body: {
        idempotencyKey: generateUlid(),
        category: 'TEA_SNACKS',
        description: 'Chai',
        amountPaise: 5000,
        paymentMode: 'CASH',
        businessDateIst: todayIst,
      },
    });
    expect(expRes.status).toBe(200);

    const ovWithExp = await apiJson<StoreAnalyticsOverviewDto>('/api/analytics/overview?range=TODAY', { cookie });
    expect(ovWithExp.json.data.salesSummary.grossSalesPaise).toBe(100000);
    expect(ovWithExp.json.data.salesSummary.expensesPaise).toBe(5000);

    const undoExp = await apiJson(`/api/expenses/${expRes.json.data.id}/undo`, {
      method: 'POST',
      cookie,
      body: { reason: '10s_bar_undo' },
    });
    expect(undoExp.status).toBe(200);

    const ovFinal = await apiJson<StoreAnalyticsOverviewDto>('/api/analytics/overview?range=TODAY', { cookie });
    expect(ovFinal.json.data.salesSummary.grossSalesPaise).toBe(100000);
    expect(ovFinal.json.data.salesSummary.expensesPaise).toBe(0);
    expect(ovFinal.json.data.salesSummary.billCount).toBe(1);
    expect(txId.length).toBe(26);
  });

  it('links Stock-In supplier, backfills 7d costs, computes 14d reorder draft, slow/dead stock & merges SKU history', async () => {
    const { shopId, cookie } = await createOnboardedShop({
      shopName: 'Patel Superstore',
      tradeCategory: 'GENERAL_RETAIL',
      tokenSuffix: 'anl-2',
    });
    const todayIst = getCurrentIstDate();
    const fortyFiveDaysAgoIst = addDaysIst(todayIst, -45);
    const fortyFiveDaysAgoMs = Date.now() - 45 * 86_400_000;
    const nowMs = Date.now();

    const maggiId = generateUlid(nowMs);
    const maggiDupId = generateUlid(nowMs + 1);
    const deadSkuId = generateUlid(nowMs + 2);

    await typedEnv.DB.batch([
      typedEnv.DB
        .prepare(
          `INSERT INTO inventory_items (
            id, shop_id, canonical_name, normalized_key, phonetic_code, unit_label, track_quantity,
            current_qty_milli, low_stock_threshold_milli, selling_price_paise,
            last_purchase_price_paise, usage_frequency, created_at_ms, updated_at_ms
          ) VALUES (?1, ?2, 'Maggi Pack', 'maggi pack', 'MGPK', 'pcs', 1, 2000, 10000, 1500, 0, 5, ?3, ?3)`
        )
        .bind(maggiId, shopId, nowMs),
      typedEnv.DB
        .prepare(
          `INSERT INTO inventory_items (
            id, shop_id, canonical_name, normalized_key, phonetic_code, unit_label, track_quantity,
            current_qty_milli, low_stock_threshold_milli, selling_price_paise,
            last_purchase_price_paise, usage_frequency, created_at_ms, updated_at_ms
          ) VALUES (?1, ?2, 'Maggi Small', 'maggi small', 'MGSM', 'pcs', 1, 1000, 5000, 1500, 1000, 2, ?3, ?3)`
        )
        .bind(maggiDupId, shopId, nowMs),
      typedEnv.DB
        .prepare(
          `INSERT INTO inventory_items (
            id, shop_id, canonical_name, normalized_key, phonetic_code, unit_label, track_quantity,
            current_qty_milli, low_stock_threshold_milli, selling_price_paise,
            last_purchase_price_paise, last_sold_at_ms, last_sold_date_ist,
            usage_frequency, created_at_ms, updated_at_ms
          ) VALUES (?1, ?2, 'Purana Kettle', 'purana kettle', 'PRKT', 'pcs', 1, 10000, 2000, 20000, 15000, ?3, ?4, 1, ?3, ?3)`
        )
        .bind(deadSkuId, shopId, fortyFiveDaysAgoMs, fortyFiveDaysAgoIst),
    ]);

    // Sell 14 Maggi Pack yesterday/today (uncosted initially) + 6 Maggi Small
    const saleMaggi = await apiJson('/api/transactions', {
      method: 'POST',
      cookie,
      body: {
        idempotencyKey: generateUlid(),
        txType: 'SALE_BILL',
        businessDateIst: todayIst,
        items: [
          {
            inventoryItemId: maggiId,
            itemName: 'Maggi Pack',
            qtyMilli: 14000,
            unitLabel: 'pcs',
            unitPricePaise: 1500,
          },
          {
            inventoryItemId: maggiDupId,
            itemName: 'Maggi Small',
            qtyMilli: 6000,
            unitLabel: 'pcs',
            unitPricePaise: 1500,
          },
        ],
        totalAmountPaise: 30000,
        paymentLegs: [{ paymentMode: 'CASH', amountPaise: 30000 }],
      },
    });
    expect(saleMaggi.status).toBe(200);

    // Stage & approve Stock-In from supplier Gupta Distributors -> links preferred supplier & backfills Maggi cost
    const stg = await createStockInStaging({
      db: typedEnv.DB,
      shopId,
      idempotencyKey: generateUlid(),
      supplierNameRaw: 'Gupta Distributors',
      billDateIst: todayIst,
      billPhotoR2Key: `shops/${shopId}/stock-in/sample-maggi.webp`,
      lines: [
        {
          itemName: 'Maggi Pack',
          matchedInventoryItemId: maggiId,
          qtyMilli: 2000,
          unitLabel: 'pcs',
          purchaseUnitPricePaise: 1000,
          lineTotalPaise: 2000,
        },
      ],
      computedSubtotalPaise: 2000,
      extractedTaxPaise: 0,
      computedTotalPaise: 2000,
      printedOrWrittenTotalPaise: 2000,
      mathMismatchPaise: 0,
      suggestedPaymentMode: 'CASH',
    });

    const approveRes = await apiJson(`/api/inventory/staging/${stg.id}/approve`, {
      method: 'POST',
      cookie,
      body: {
        idempotencyKey: generateUlid(),
        supplierName: 'Gupta Distributors',
        businessDateIst: todayIst,
        lines: [
          {
            inventoryItemId: maggiId,
            itemName: 'Maggi Pack',
            qtyMilli: 2000,
            unitLabel: 'pcs',
            purchaseUnitPricePaise: 1000,
            sellingUnitPricePaise: 1500,
          },
        ],
        paymentMode: 'CASH',
        finalTotalPaise: 2000,
      },
    });
    expect(approveRes.status).toBe(200);

    // Merge duplicate Maggi Small -> Maggi Pack
    const mergeRes = await apiJson('/api/inventory/merge', {
      method: 'POST',
      cookie,
      body: {
        sourceItemId: maggiDupId,
        targetItemId: maggiId,
        businessDateIst: todayIst,
      },
    });
    expect(mergeRes.status).toBe(200);

    // Verify SLOW_DEAD detects Purana Kettle with 10 * ₹150 = ₹1500 stuck capital
    const slowItems = await apiJson<ItemVelocityMetricDto[]>('/api/analytics/items?range=30D&lens=SLOW_DEAD', {
      cookie,
    });
    expect(slowItems.status).toBe(200);
    const deadFound = slowItems.json.data.find((i) => i.inventoryItemId === deadSkuId);
    expect(deadFound).toBeDefined();
    expect(deadFound?.stuckCapitalPaise).toBe(150000);
    expect((deadFound?.daysSinceLastSale ?? 0) >= 44).toBe(true);

    // Verify merged FAST_QTY sums 14 + 6 = 20 pcs on Maggi Pack cleanly and cost coverage is 100%
    const fastItems = await apiJson<ItemVelocityMetricDto[]>('/api/analytics/items?range=30D&lens=FAST_QTY', {
      cookie,
    });
    const mergedMaggi = fastItems.json.data.find((i) => i.inventoryItemId === maggiId);
    expect(mergedMaggi?.qtySoldMilli).toBe(20000);
    expect(mergedMaggi?.verifiedProfitPaise).toBe(10000);

    // Verify Reorder Draft groups Maggi Pack under Gupta Distributors with 14-day target WhatsApp order
    const reorderRes = await apiJson<ReorderDraftGroupDto[]>('/api/analytics/reorder-draft?coverDaysTarget=14', {
      cookie,
    });
    expect(reorderRes.status).toBe(200);
    const guptaGroup = reorderRes.json.data.find((g) => g.supplierName.includes('Gupta Distributors'));
    expect(guptaGroup).toBeDefined();
    expect(guptaGroup?.items.some((it) => it.inventoryItemId === maggiId)).toBe(true);
    expect(guptaGroup?.whatsappOrderMessage).toContain('Maggi Pack');
  });

  it('tracks service Job Card SPARE_PART vs LABOR_CHARGE profit, on-time SLA & FIFO Udhaar aging', async () => {
    const { shopId, cookie } = await createOnboardedShop({
      shopName: 'Raju Auto Garage',
      tradeCategory: 'MECHANIC_GARAGE',
      tokenSuffix: 'anl-3',
    });
    const todayIst = getCurrentIstDate();
    const tomorrowIst = addDaysIst(todayIst, 1);
    const old35dIst = addDaysIst(todayIst, -35);
    const nowMs = Date.now();

    const oilId = generateUlid(nowMs);
    await typedEnv.DB.prepare(
      `INSERT INTO inventory_items (
        id, shop_id, canonical_name, normalized_key, phonetic_code, unit_label, track_quantity,
        current_qty_milli, low_stock_threshold_milli, selling_price_paise,
        last_purchase_price_paise, usage_frequency, created_at_ms, updated_at_ms
      ) VALUES (?1, ?2, 'Castrol Oil', 'castrol oil', 'CSTL', 'ltr', 1, 10000, 3000, 35000, 25000, 1, ?3, ?3)`
    )
      .bind(oilId, shopId, nowMs)
      .run();

    const jcRes = await apiJson<{ id: string }>('/api/job-cards', {
      method: 'POST',
      cookie,
      body: {
        idempotencyKey: generateUlid(),
        customerName: 'Amit Verma',
        subjectDescription: 'Hero Splendor Servicing',
        workInstructions: 'Oil change and tuning',
        promisedDateIst: tomorrowIst,
        businessDateIst: todayIst,
      },
    });
    expect(jcRes.status).toBe(200);
    const jobId = jcRes.json.data.id;

    const addPartRes = await apiJson(`/api/job-cards/${jobId}/items`, {
      method: 'POST',
      cookie,
      body: {
        idempotencyKey: generateUlid(),
        itemKind: 'SPARE_PART',
        inventoryItemId: oilId,
        description: 'Castrol Oil',
        qtyMilli: 1000,
        unitLabel: 'ltr',
        unitPricePaise: 35000,
        businessDateIst: todayIst,
      },
    });
    expect(addPartRes.status).toBe(200);
    const addLaborRes = await apiJson(`/api/job-cards/${jobId}/items`, {
      method: 'POST',
      cookie,
      body: {
        idempotencyKey: generateUlid(),
        itemKind: 'LABOR_CHARGE',
        description: 'Full Service Labor',
        qtyMilli: 1000,
        unitLabel: 'job',
        unitPricePaise: 50000,
        businessDateIst: todayIst,
      },
    });
    expect(addLaborRes.status).toBe(200);

    await apiJson(`/api/job-cards/${jobId}/ready`, { method: 'POST', cookie, body: {} });
    const settleRes = await apiJson(`/api/job-cards/${jobId}/settle`, {
      method: 'POST',
      cookie,
      body: {
        idempotencyKey: generateUlid(),
        businessDateIst: todayIst,
        paymentLegs: [{ paymentMode: 'UPI', amountPaise: 85000 }],
      },
    });
    expect(settleRes.status).toBe(200);

    const ov = await apiJson<StoreAnalyticsOverviewDto>('/api/analytics/overview?range=TODAY', { cookie });
    expect(ov.json.data.serviceJobSummary?.jobsOpened).toBe(1);
    expect(ov.json.data.serviceJobSummary?.jobsDelivered).toBe(1);
    expect(ov.json.data.serviceJobSummary?.onTimeDeliveryPct).toBe(100);
    expect(ov.json.data.serviceJobSummary?.partsRevenuePaise).toBe(35000);
    expect(ov.json.data.serviceJobSummary?.laborRevenuePaise).toBe(50000);
    // Oil profit ₹100 + Labor 100% margin ₹500 = ₹600
    expect(ov.json.data.marginSummary.verifiedGrossProfitPaise).toBe(60000);
    expect(ov.json.data.marginSummary.coveragePct).toBe(100);

    // FIFO Udhaar aging reconciliation: create ₹1000 credit 35d ago + ₹700 repayment => net ₹300 in 30+d bucket
    const oldSale = await apiJson<{ partyId: string | null }>('/api/transactions', {
      method: 'POST',
      cookie,
      body: {
        idempotencyKey: generateUlid(),
        txType: 'UDHAAR_GIVEN',
        businessDateIst: old35dIst,
        newPartyName: 'Suresh Old',
        items: [],
        totalAmountPaise: 100000,
        paymentLegs: [{ paymentMode: 'UDHAAR', amountPaise: 100000 }],
      },
    });
    expect(oldSale.status).toBe(200);
    const oldPartyId = oldSale.json.data.partyId!;

    const partialPay = await apiJson('/api/transactions', {
      method: 'POST',
      cookie,
      body: {
        idempotencyKey: generateUlid(),
        txType: 'UDHAAR_RECEIVED',
        businessDateIst: todayIst,
        partyId: oldPartyId,
        items: [],
        totalAmountPaise: 70000,
        paymentLegs: [{ paymentMode: 'CASH', amountPaise: 70000 }],
      },
    });
    expect(partialPay.status).toBe(200);

    // Plus fresh Udhaar today ₹500
    const freshCredit = await apiJson('/api/transactions', {
      method: 'POST',
      cookie,
      body: {
        idempotencyKey: generateUlid(),
        txType: 'UDHAAR_GIVEN',
        businessDateIst: todayIst,
        newPartyName: 'Fresh Ramesh',
        items: [],
        totalAmountPaise: 50000,
        paymentLegs: [{ paymentMode: 'UDHAAR', amountPaise: 50000 }],
      },
    });
    expect(freshCredit.status).toBe(200);

    const agingRes = await apiJson<PartiesAgingAnalyticsDto>('/api/analytics/parties-aging?range=30D', { cookie });
    expect(agingRes.status).toBe(200);
    expect(agingRes.json.data.agingBuckets.stuckOver30DaysPaise).toBe(30000);
    expect(agingRes.json.data.agingBuckets.fresh0To7DaysPaise).toBe(50000);
    expect(agingRes.json.data.agingBuckets.stuckPartiesCount).toBe(1);
    expect(agingRes.json.data.oldestOverdueParties[0]?.fullLabel).toBe('Suresh Old');
  });

  it('answers spoken QUERY_STORE_ANALYTICS with <15-word regional TTS, highlight card & appStore hydration', async () => {
    const { shopId } = await createOnboardedShop({
      shopName: 'Kiran General Store',
      tradeCategory: 'GENERAL_RETAIL',
      tokenSuffix: 'anl-4',
    });
    const todayIst = getCurrentIstDate();
    const nowMs = Date.now();
    const sugarId = generateUlid(nowMs);

    await typedEnv.DB.batch([
      typedEnv.DB
        .prepare(
          `INSERT INTO inventory_items (
            id, shop_id, canonical_name, normalized_key, phonetic_code, unit_label, track_quantity,
            current_qty_milli, low_stock_threshold_milli, selling_price_paise,
            last_purchase_price_paise, usage_frequency, created_at_ms, updated_at_ms
          ) VALUES (?1, ?2, 'Sugar', 'sugar', 'SHGR', 'kg', 1, 2000, 10000, 4500, 4000, 4, ?3, ?3)`
        )
        .bind(sugarId, shopId, nowMs),
      typedEnv.DB
        .prepare(
          `INSERT INTO daily_shop_metrics (
            shop_id, business_date_ist, sale_bills_count, gross_sales_paise, cash_sales_paise, upi_sales_paise,
            udhaar_extended_paise, costed_revenue_paise, costed_cogs_paise, uncosted_revenue_paise,
            bills_evening_count, updated_at_ms
          ) VALUES (?1, ?2, 3, 45000, 25000, 20000, 0, 45000, 40000, 0, 3, ?3)`
        )
        .bind(shopId, todayIst, nowMs),
      typedEnv.DB
        .prepare(
          `INSERT INTO daily_item_metrics (
            shop_id, business_date_ist, item_key, inventory_item_id, display_name,
            item_kind, unit_label, tx_occurrences, qty_sold_milli, gross_revenue_paise,
            costed_revenue_paise, costed_cogs_paise, cost_known_lines, total_lines, updated_at_ms
          ) VALUES (?1, ?2, ?3, ?3, 'Sugar', 'PRODUCT', 'kg', 3, 10000, 45000, 45000, 40000, 3, 3, ?4)`
        )
        .bind(shopId, todayIst, sugarId, nowMs),
    ]);

    const makeMockExtractor = (
      focus: NonNullable<VoiceExtractionResult['analytics_query']>['focus']
    ): IMultimodalExtractor => ({
      async extractVoiceTurn() {
        return {
          model: 'gemini-3-flash-preview',
          latencyMs: 80,
          result: {
            detected_locale: 'hi-IN',
            acoustic_quality: 'CLEAR',
            raw_transcript: 'Aaj ka hisaab aur top item batao',
            intent: 'QUERY_STORE_ANALYTICS',
            intent_confidence: 0.96,
            amount_confidence: 1,
            party_confidence: 1,
            payment_mode_confidence: 1,
            items: [],
            payment_splits: [],
            expenses: [],
            clarification_options: [],
            analytics_query: { focus, time_range: 'TODAY' },
            spoken_confirmation_draft: 'Aaj ka hisaab dekh rahe hain.',
          },
        };
      },
      async reconcileTranscript() {
        throw new Error('not needed');
      },
      async extractSnapBill() {
        throw new Error('not needed');
      },
    });

    const mockAsr: IAsrProvider = {
      name: 'mock',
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

    const shopRow = {
      id: shopId,
      shopName: 'Kiran General Store',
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

    for (const focus of ['TOP_SELLERS', 'PROFIT_MUNAFA', 'REORDER_NEEDED', 'SALES_TREND'] as const) {
      const orch = new VoiceTurnOrchestrator({
        db: typedEnv.DB,
        mediaBucket: typedEnv.MEDIA_BUCKET,
        extractor: makeMockExtractor(focus),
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
          shop: shopRow,
        },
        meta: {
          idempotencyKey: generateUlid(),
          businessDateIst: todayIst,
          clientRecordedAtMs: Date.now(),
          audioDurationMs: 1200,
          audioSnrDb: 20,
          activeScreenContext: 'HOME',
          offlineReplayed: false,
        },
        audioBytes: new Uint8Array([1, 2, 3, 4]).buffer,
        audioMimeType: 'audio/webm',
      });

      expect(out.response.gateOutcome).toBe('QUERY_ANSWERED');
      expect(out.response.intent).toBe('QUERY_STORE_ANALYTICS');
      expect(out.response.analyticsHighlightCard).toBeDefined();
      expect(out.response.analyticsHighlightCard?.focus).toBe(focus);
      const wordCount = out.response.tts.spokenText.trim().split(/\s+/).filter(Boolean).length;
      expect(wordCount).toBeGreaterThan(0);
      expect(wordCount).toBeLessThan(15);

      if (focus === 'TOP_SELLERS') {
        const key = generateUlid();
        appStore.applyVoiceTurnResolved(key, out.response);
        expect(appStore.getState().latestAnalyticsHighlight?.focus).toBe('TOP_SELLERS');
      }
    }

    appStore.openAnalyticsInsights({ focus: 'REORDER_NEEDED', range: '30D' });
    expect(appStore.getState().activeTab).toBe('GALLA');
    expect(appStore.getState().gallaSubTab).toBe('INSIGHTS');
    expect(appStore.getState().analyticsFocus).toBe('REORDER_NEEDED');
  });

  it('rescues Aaj ka Hisaab kitna in ANALYTICS context even if NLU returned CLARIFY_NEEDED with 0 amount', async () => {
    const { shopId } = await createOnboardedShop({
      shopName: 'Hisaab Query Store',
      tradeCategory: 'GENERAL_RETAIL',
      tokenSuffix: 'anl-5',
    });
    const todayIst = getCurrentIstDate();
    const nowMs = Date.now();
    await typedEnv.DB
      .prepare(
        `INSERT INTO daily_shop_metrics (
          shop_id, business_date_ist, sale_bills_count, gross_sales_paise, cash_sales_paise, upi_sales_paise,
          udhaar_extended_paise, costed_revenue_paise, costed_cogs_paise, uncosted_revenue_paise,
          bills_evening_count, updated_at_ms
        ) VALUES (?1, ?2, 4, 120000, 70000, 50000, 0, 0, 0, 120000, 4, ?3)`
      )
      .bind(shopId, todayIst, nowMs)
      .run();

    const shopRow = {
      id: shopId,
      shopName: 'Hisaab Query Store',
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

    const mockExtractor: IMultimodalExtractor = {
      async extractVoiceTurn() {
        return {
          model: 'gemini-3-flash-preview',
          latencyMs: 60,
          result: {
            detected_locale: 'hi-IN',
            acoustic_quality: 'CLEAN',
            raw_transcript: 'Aaj ka hisaab kitna?',
            intent: 'CLARIFY_NEEDED',
            intent_confidence: 0.65,
            amount_confidence: 0,
            party_confidence: 0,
            payment_mode_confidence: 0,
            items: [],
            explicit_total_inr: null,
            payment_splits: [],
            expenses: [],
            clarification_options: [],
            spoken_confirmation_draft: 'Confirm karein.',
          },
        };
      },
      async reconcileTranscript() {
        return this.extractVoiceTurn({
          audioBytes: new ArrayBuffer(0),
          mimeType: 'audio/webm',
          shopContext: { compactContextBlock: '', keyterms: [] },
          shopLocale: 'hi-IN',
          activeScreenContext: 'ANALYTICS',
        });
      },
      async extractSnapBill() {
        throw new Error('not needed');
      },
    };

    const mockAsr: IAsrProvider = {
      name: 'mock',
      async transcribe() {
        return { provider: 'mock', transcript: 'Aaj ka hisaab kitna?', latencyMs: 10 };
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

    const out = await orch.processVoiceTurn({
      auth: {
        sessionId: generateUlid(),
        sessionState: 'GUEST_ACTIVE',
        clientIpHash: 'hash',
        userAgentShort: 'vitest',
        shop: shopRow,
      },
      meta: {
        idempotencyKey: generateUlid(),
        businessDateIst: todayIst,
        clientRecordedAtMs: Date.now(),
        audioDurationMs: 1200,
        audioSnrDb: 20,
        activeScreenContext: 'ANALYTICS',
        offlineReplayed: false,
      },
      audioBytes: new Uint8Array([1, 2, 3, 4]).buffer,
      audioMimeType: 'audio/webm',
    });

    expect(out.response.gateOutcome).toBe('QUERY_ANSWERED');
    expect(out.response.intent).toBe('QUERY_STORE_ANALYTICS');
    expect(out.response.analyticsHighlightCard).toBeDefined();
    expect(out.response.analyticsHighlightCard?.metricPrimary).toContain('1,200');
  });
});
