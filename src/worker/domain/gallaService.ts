// src/worker/domain/gallaService.ts
// Deterministic IST Evening Galla Cash Drawer Math, Expenses & CA Export Queries

import { generateUlid } from '@shared/ulid';
import { addDaysIst, getCurrentIstDate, resolveGallaEffectiveDateIst } from '@shared/istDate';
import type {
  CaExportPackDto,
  ExpenseDto,
  GallaSummaryDto,
  ShopProfileDto,
} from '@shared/contracts';
import { getTransactionCardById, listShopParties } from './ledgerService';
import { buildExpenseDeltaRollupStatement } from './analyticsRollupService';

export async function resolveEffectiveGallaDate(db: D1Database, shopId: string): Promise<{
  effectiveDateIst: string;
  isLateNightCarryover: boolean;
}> {
  const nowMs = Date.now();
  const todayIst = getCurrentIstDate(nowMs);
  const yesterdayIst = addDaysIst(todayIst, -1);

  const [yestRow, todaySalesRow] = await Promise.all([
    db
      .prepare(
        `SELECT reconciliation_status FROM galla_reconciliations
         WHERE shop_id = ?1 AND business_date_ist = ?2 LIMIT 1`
      )
      .bind(shopId, yesterdayIst)
      .first<{ reconciliation_status: string }>(),
    db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM transactions
         WHERE shop_id = ?1 AND business_date_ist = ?2 AND status = 'COMMITTED'`
      )
      .bind(shopId, todayIst)
      .first<{ cnt: number }>(),
  ]);

  return resolveGallaEffectiveDateIst(
    nowMs,
    yestRow?.reconciliation_status ?? null,
    todaySalesRow?.cnt ?? 0
  );
}

export async function computeLiveGallaSummary(
  db: D1Database,
  shopId: string,
  businessDateIst: string,
  isLateNightCarryover: boolean = false
): Promise<GallaSummaryDto> {
  const [txAgg, jobAdvRow, expAgg, existingRow] = await Promise.all([
    db
      .prepare(
        `SELECT
          COALESCE(SUM(CASE WHEN tx_type IN ('SALE_BILL', 'JOB_CARD_INVOICE') THEN cash_paid_paise ELSE 0 END), 0) AS cash_sales_in,
          COALESCE(SUM(CASE WHEN tx_type = 'UDHAAR_RECEIVED' THEN cash_paid_paise ELSE 0 END), 0) AS cash_udhaar_in,
          COALESCE(SUM(CASE WHEN tx_type IN ('SUPPLIER_PURCHASE', 'SUPPLIER_PAID') THEN cash_paid_paise ELSE 0 END), 0) AS cash_supplier_out,
          COALESCE(SUM(CASE WHEN tx_type IN ('SALE_BILL', 'UDHAAR_RECEIVED', 'JOB_CARD_INVOICE') THEN upi_paid_paise ELSE 0 END), 0) AS upi_in,
          COALESCE(SUM(CASE WHEN tx_type IN ('SALE_BILL', 'UDHAAR_GIVEN', 'JOB_CARD_INVOICE') THEN udhaar_balance_paise ELSE 0 END), 0) AS new_udhaar
         FROM transactions
         WHERE shop_id = ?1 AND business_date_ist = ?2 AND status = 'COMMITTED'`
      )
      .bind(shopId, businessDateIst)
      .first<{
        cash_sales_in: number;
        cash_udhaar_in: number;
        cash_supplier_out: number;
        upi_in: number;
        new_udhaar: number;
      }>(),
    db
      .prepare(
        `SELECT
          COALESCE(SUM(CASE WHEN advance_payment_mode = 'CASH' THEN advance_paid_paise ELSE 0 END), 0) AS cash_adv,
          COALESCE(SUM(CASE WHEN advance_payment_mode = 'UPI' THEN advance_paid_paise ELSE 0 END), 0) AS upi_adv
         FROM job_cards
         WHERE shop_id = ?1 AND advance_business_date_ist = ?2 AND status != 'CANCELLED'`
      )
      .bind(shopId, businessDateIst)
      .first<{ cash_adv: number; upi_adv: number }>(),
    db
      .prepare(
        `SELECT COALESCE(SUM(CASE WHEN payment_mode = 'CASH' THEN amount_paise ELSE 0 END), 0) AS cash_exp
         FROM expenses
         WHERE shop_id = ?1 AND business_date_ist = ?2 AND status = 'COMMITTED'`
      )
      .bind(shopId, businessDateIst)
      .first<{ cash_exp: number }>(),
    db
      .prepare(
        `SELECT opening_cash_paise, actual_counted_cash_paise, reconciliation_status
         FROM galla_reconciliations
         WHERE shop_id = ?1 AND business_date_ist = ?2 LIMIT 1`
      )
      .bind(shopId, businessDateIst)
      .first<{
        opening_cash_paise: number;
        actual_counted_cash_paise: number | null;
        reconciliation_status: 'OPEN' | 'MATCHED' | 'MISMATCH_SHORT' | 'MISMATCH_EXCESS';
      }>(),
  ]);

  const openingCashPaise = existingRow?.opening_cash_paise ?? 0;
  const cashSalesInPaise = txAgg?.cash_sales_in ?? 0;
  const cashUdhaarCollectedPaise = txAgg?.cash_udhaar_in ?? 0;
  const cashJobAdvancesInPaise = jobAdvRow?.cash_adv ?? 0;
  const cashExpensesOutPaise = expAgg?.cash_exp ?? 0;
  const cashSupplierPaidOutPaise = txAgg?.cash_supplier_out ?? 0;

  const expectedClosingCashPaise =
    openingCashPaise +
    cashSalesInPaise +
    cashUdhaarCollectedPaise +
    cashJobAdvancesInPaise -
    cashExpensesOutPaise -
    cashSupplierPaidOutPaise;

  const actualCountedCashPaise = existingRow?.actual_counted_cash_paise ?? null;
  const variancePaise =
    actualCountedCashPaise !== null ? actualCountedCashPaise - expectedClosingCashPaise : null;

  let reconciliationStatus: GallaSummaryDto['reconciliationStatus'] =
    existingRow?.reconciliation_status ?? 'OPEN';
  if (actualCountedCashPaise !== null && variancePaise !== null) {
    reconciliationStatus =
      variancePaise === 0 ? 'MATCHED' : variancePaise < 0 ? 'MISMATCH_SHORT' : 'MISMATCH_EXCESS';
  }

  return {
    businessDateIst,
    openingCashPaise,
    cashSalesInPaise,
    cashUdhaarCollectedPaise,
    cashJobAdvancesInPaise,
    cashExpensesOutPaise,
    cashSupplierPaidOutPaise,
    expectedClosingCashPaise,
    actualCountedCashPaise,
    variancePaise,
    reconciliationStatus,
    upiTotalInPaise: (txAgg?.upi_in ?? 0) + (jobAdvRow?.upi_adv ?? 0),
    newUdhaarGivenPaise: txAgg?.new_udhaar ?? 0,
    isLateNightCarryover,
  };
}

export async function reconcileGalla(params: {
  db: D1Database;
  shopId: string;
  sessionId: string;
  businessDateIst: string;
  checkKind: 'OPENING_CASH' | 'CLOSING_COUNT';
  amountPaise: number;
  closingNote?: string;
}): Promise<GallaSummaryDto> {
  const nowMs = Date.now();
  const live = await computeLiveGallaSummary(params.db, params.shopId, params.businessDateIst);
  const existing = await params.db
    .prepare(`SELECT id FROM galla_reconciliations WHERE shop_id = ?1 AND business_date_ist = ?2`)
    .bind(params.shopId, params.businessDateIst)
    .first<{ id: string }>();

  const opening = params.checkKind === 'OPENING_CASH' ? params.amountPaise : live.openingCashPaise;
  const expected =
    opening +
    live.cashSalesInPaise +
    live.cashUdhaarCollectedPaise +
    live.cashJobAdvancesInPaise -
    live.cashExpensesOutPaise -
    live.cashSupplierPaidOutPaise;

  const actual = params.checkKind === 'CLOSING_COUNT' ? params.amountPaise : live.actualCountedCashPaise;
  const variance = actual !== null ? actual - expected : null;
  const status: GallaSummaryDto['reconciliationStatus'] =
    actual === null || variance === null
      ? 'OPEN'
      : variance === 0
        ? 'MATCHED'
        : variance < 0
          ? 'MISMATCH_SHORT'
          : 'MISMATCH_EXCESS';

  const rowId = existing?.id ?? generateUlid(nowMs);
  const statements: D1PreparedStatement[] = [];

  if (existing) {
    statements.push(
      params.db
        .prepare(
          `UPDATE galla_reconciliations
           SET opening_cash_paise = ?1,
               cash_sales_in_paise = ?2,
               cash_udhaar_collected_paise = ?3,
               cash_job_advances_in_paise = ?4,
               cash_expenses_out_paise = ?5,
               cash_supplier_paid_out_paise = ?6,
               expected_closing_cash_paise = ?7,
               actual_counted_cash_paise = ?8,
               variance_paise = ?9,
               reconciliation_status = ?10,
               closing_note = COALESCE(?11, closing_note),
               reconciled_at_ms = CASE WHEN ?8 IS NOT NULL THEN ?12 ELSE reconciled_at_ms END,
               updated_at_ms = ?12
           WHERE shop_id = ?13 AND id = ?14`
        )
        .bind(
          opening,
          live.cashSalesInPaise,
          live.cashUdhaarCollectedPaise,
          live.cashJobAdvancesInPaise,
          live.cashExpensesOutPaise,
          live.cashSupplierPaidOutPaise,
          expected,
          actual,
          variance,
          status,
          params.closingNote ?? null,
          nowMs,
          params.shopId,
          existing.id
        )
    );
  } else {
    statements.push(
      params.db
        .prepare(
          `INSERT INTO galla_reconciliations (
            id, shop_id, business_date_ist, opening_cash_paise, cash_sales_in_paise,
            cash_udhaar_collected_paise, cash_job_advances_in_paise, cash_expenses_out_paise,
            cash_supplier_paid_out_paise, expected_closing_cash_paise, actual_counted_cash_paise,
            variance_paise, reconciliation_status, closing_note, reconciled_at_ms,
            created_at_ms, updated_at_ms
          ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?16)`
        )
        .bind(
          rowId,
          params.shopId,
          params.businessDateIst,
          opening,
          live.cashSalesInPaise,
          live.cashUdhaarCollectedPaise,
          live.cashJobAdvancesInPaise,
          live.cashExpensesOutPaise,
          live.cashSupplierPaidOutPaise,
          expected,
          actual,
          variance,
          status,
          params.closingNote ?? null,
          actual !== null ? nowMs : null,
          nowMs
        )
    );
  }

  statements.push(
    params.db
      .prepare(
        `INSERT INTO audit_logs (
          id, shop_id, actor_session_id, action_type, entity_type, entity_id,
          before_snapshot_json, after_snapshot_json, created_at_ms
        ) VALUES (?1, ?2, ?3, 'GALLA_RECONCILED', 'GALLA', ?4, NULL, ?5, ?6)`
      )
      .bind(
        generateUlid(nowMs),
        params.shopId,
        params.sessionId,
        rowId,
        JSON.stringify({ checkKind: params.checkKind, expected, actual, variance, status }),
        nowMs
      )
  );

  await params.db.batch(statements);
  return computeLiveGallaSummary(params.db, params.shopId, params.businessDateIst);
}

export async function listExpenses(
  db: D1Database,
  shopId: string,
  businessDateIst: string
): Promise<ExpenseDto[]> {
  const res = await db
    .prepare(
      `SELECT id, category, description, amount_paise, payment_mode, business_date_ist,
              status, undo_expires_at_ms, created_at_ms
       FROM expenses
       WHERE shop_id = ?1 AND business_date_ist = ?2 AND status = 'COMMITTED'
       ORDER BY created_at_ms DESC LIMIT 40`
    )
    .bind(shopId, businessDateIst)
    .all<{
      id: string;
      category: ExpenseDto['category'];
      description: string;
      amount_paise: number;
      payment_mode: 'CASH' | 'UPI';
      business_date_ist: string;
      status: 'COMMITTED' | 'UNDONE';
      undo_expires_at_ms: number;
      created_at_ms: number;
    }>();

  return (res.results ?? []).map((r) => ({
    id: r.id,
    category: r.category,
    description: r.description,
    amountPaise: r.amount_paise,
    paymentMode: r.payment_mode,
    businessDateIst: r.business_date_ist,
    status: r.status,
    undoExpiresAtMs: r.undo_expires_at_ms,
    createdAtMs: r.created_at_ms,
  }));
}

export async function createExpense(params: {
  db: D1Database;
  shopId: string;
  idempotencyKey: string;
  category: ExpenseDto['category'];
  description: string;
  amountPaise: number;
  paymentMode: 'CASH' | 'UPI';
  businessDateIst: string;
  voiceTurnId?: string | null;
  undoGraceMs?: number;
}): Promise<{ expense: ExpenseDto; deduplicated: boolean }> {
  const existing = await params.db
    .prepare(
      `SELECT id, category, description, amount_paise, payment_mode, business_date_ist,
              status, undo_expires_at_ms, created_at_ms
       FROM expenses WHERE shop_id = ?1 AND idempotency_key = ?2 LIMIT 1`
    )
    .bind(params.shopId, params.idempotencyKey)
    .first<{
      id: string;
      category: ExpenseDto['category'];
      description: string;
      amount_paise: number;
      payment_mode: 'CASH' | 'UPI';
      business_date_ist: string;
      status: 'COMMITTED' | 'UNDONE';
      undo_expires_at_ms: number;
      created_at_ms: number;
    }>();
  if (existing) {
    return {
      expense: {
        id: existing.id,
        category: existing.category,
        description: existing.description,
        amountPaise: existing.amount_paise,
        paymentMode: existing.payment_mode,
        businessDateIst: existing.business_date_ist,
        status: existing.status,
        undoExpiresAtMs: existing.undo_expires_at_ms,
        createdAtMs: existing.created_at_ms,
      },
      deduplicated: true,
    };
  }

  const nowMs = Date.now();
  const id = generateUlid(nowMs);
  const undoExpiresAtMs = nowMs + (params.undoGraceMs ?? 10_000);

  await params.db.batch([
    params.db
      .prepare(
        `INSERT INTO expenses (
          id, shop_id, idempotency_key, category, description, amount_paise,
          payment_mode, business_date_ist, voice_turn_id, status, undo_expires_at_ms,
          created_at_ms, updated_at_ms
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'COMMITTED', ?10, ?11, ?11)`
      )
      .bind(
        id,
        params.shopId,
        params.idempotencyKey,
        params.category,
        params.description.trim(),
        params.amountPaise,
        params.paymentMode,
        params.businessDateIst,
        params.voiceTurnId ?? null,
        undoExpiresAtMs,
        nowMs
      ),
    buildExpenseDeltaRollupStatement({
      db: params.db,
      shopId: params.shopId,
      businessDateIst: params.businessDateIst,
      deltaPaise: params.amountPaise,
      nowMs,
    }),
  ]);

  return {
    expense: {
      id,
      category: params.category,
      description: params.description.trim(),
      amountPaise: params.amountPaise,
      paymentMode: params.paymentMode,
      businessDateIst: params.businessDateIst,
      status: 'COMMITTED',
      undoExpiresAtMs,
      createdAtMs: nowMs,
    },
    deduplicated: false,
  };
}

export async function undoExpense(params: {
  db: D1Database;
  shopId: string;
  expenseId: string;
  enforceWindow?: boolean;
}): Promise<ExpenseDto> {
  const nowMs = Date.now();
  const row = await params.db
    .prepare(
      `SELECT id, category, description, amount_paise, payment_mode, business_date_ist, status, undo_expires_at_ms, created_at_ms
       FROM expenses WHERE shop_id = ?1 AND id = ?2 LIMIT 1`
    )
    .bind(params.shopId, params.expenseId)
    .first<{
      id: string;
      category: ExpenseDto['category'];
      description: string;
      amount_paise: number;
      payment_mode: 'CASH' | 'UPI';
      business_date_ist: string;
      status: 'COMMITTED' | 'UNDONE';
      undo_expires_at_ms: number;
      created_at_ms: number;
    }>();

  if (!row) throw new Error('ENTITY_NOT_FOUND');
  if (row.status === 'UNDONE') {
    return {
      id: row.id,
      category: row.category,
      description: row.description,
      amountPaise: row.amount_paise,
      paymentMode: row.payment_mode,
      businessDateIst: row.business_date_ist,
      status: 'UNDONE',
      undoExpiresAtMs: row.undo_expires_at_ms,
      createdAtMs: row.created_at_ms,
    };
  }
  if (params.enforceWindow && nowMs > row.undo_expires_at_ms + 5_000) {
    throw new Error('UNDO_WINDOW_EXPIRED');
  }

  await params.db.batch([
    params.db
      .prepare(`UPDATE expenses SET status = 'UNDONE', updated_at_ms = ?1 WHERE shop_id = ?2 AND id = ?3`)
      .bind(nowMs, params.shopId, row.id),
    buildExpenseDeltaRollupStatement({
      db: params.db,
      shopId: params.shopId,
      businessDateIst: row.business_date_ist,
      deltaPaise: -row.amount_paise,
      nowMs,
    }),
  ]);

  return {
    id: row.id,
    category: row.category,
    description: row.description,
    amountPaise: row.amount_paise,
    paymentMode: row.payment_mode,
    businessDateIst: row.business_date_ist,
    status: 'UNDONE',
    undoExpiresAtMs: row.undo_expires_at_ms,
    createdAtMs: row.created_at_ms,
  };
}

export async function patchExpense(params: {
  db: D1Database;
  shopId: string;
  expenseId: string;
  paymentMode: 'CASH' | 'UPI';
}): Promise<ExpenseDto> {
  const nowMs = Date.now();
  const row = await params.db
    .prepare(
      `SELECT id, category, description, amount_paise, payment_mode, business_date_ist, status, undo_expires_at_ms, created_at_ms
       FROM expenses WHERE shop_id = ?1 AND id = ?2 LIMIT 1`
    )
    .bind(params.shopId, params.expenseId)
    .first<{
      id: string;
      category: ExpenseDto['category'];
      description: string;
      amount_paise: number;
      payment_mode: 'CASH' | 'UPI';
      business_date_ist: string;
      status: 'COMMITTED' | 'UNDONE';
      undo_expires_at_ms: number;
      created_at_ms: number;
    }>();

  if (!row || row.status !== 'COMMITTED') {
    throw new Error('ENTITY_NOT_FOUND');
  }

  await params.db
    .prepare(`UPDATE expenses SET payment_mode = ?1, updated_at_ms = ?2 WHERE shop_id = ?3 AND id = ?4`)
    .bind(params.paymentMode, nowMs, params.shopId, row.id)
    .run();

  return {
    id: row.id,
    category: row.category,
    description: row.description,
    amountPaise: row.amount_paise,
    paymentMode: params.paymentMode,
    businessDateIst: row.business_date_ist,
    status: row.status,
    undoExpiresAtMs: row.undo_expires_at_ms,
    createdAtMs: row.created_at_ms,
  };
}

export async function buildCaExportPack(params: {
  db: D1Database;
  shop: ShopProfileDto;
  fromIst: string;
  toIst: string;
}): Promise<CaExportPackDto> {
  const [txIdsRes, expRes, parties] = await Promise.all([
    params.db
      .prepare(
        `SELECT id, tx_type FROM transactions
         WHERE shop_id = ?1 AND business_date_ist >= ?2 AND business_date_ist <= ?3 AND status = 'COMMITTED'
         ORDER BY business_date_ist ASC, created_at_ms ASC LIMIT 500`
      )
      .bind(params.shop.id, params.fromIst, params.toIst)
      .all<{ id: string; tx_type: string }>(),
    params.db
      .prepare(
        `SELECT id, category, description, amount_paise, payment_mode, business_date_ist,
                status, undo_expires_at_ms, created_at_ms
         FROM expenses
         WHERE shop_id = ?1 AND business_date_ist >= ?2 AND business_date_ist <= ?3 AND status = 'COMMITTED'
         ORDER BY business_date_ist ASC, created_at_ms ASC LIMIT 500`
      )
      .bind(params.shop.id, params.fromIst, params.toIst)
      .all<{
        id: string;
        category: ExpenseDto['category'];
        description: string;
        amount_paise: number;
        payment_mode: 'CASH' | 'UPI';
        business_date_ist: string;
        status: 'COMMITTED' | 'UNDONE';
        undo_expires_at_ms: number;
        created_at_ms: number;
      }>(),
    listShopParties(params.db, params.shop.id),
  ]);

  const salesRegister: CaExportPackDto['salesRegister'] = [];
  const purchaseRegister: CaExportPackDto['purchaseRegister'] = [];

  for (const row of txIdsRes.results ?? []) {
    const tc = await getTransactionCardById(params.db, params.shop.id, row.id);
    if (!tc) continue;
    if (tc.txType === 'SUPPLIER_PURCHASE') {
      purchaseRegister.push(tc);
    } else if (
      tc.txType === 'SALE_BILL' ||
      tc.txType === 'JOB_CARD_INVOICE' ||
      tc.txType === 'UDHAAR_GIVEN'
    ) {
      salesRegister.push(tc);
    }
  }

  return {
    shopName: params.shop.shopName,
    gstin: params.shop.gstin,
    fromIst: params.fromIst,
    toIst: params.toIst,
    salesRegister,
    purchaseRegister,
    expenses: (expRes.results ?? []).map((e) => ({
      id: e.id,
      category: e.category,
      description: e.description,
      amountPaise: e.amount_paise,
      paymentMode: e.payment_mode,
      businessDateIst: e.business_date_ist,
      status: e.status,
      undoExpiresAtMs: e.undo_expires_at_ms,
      createdAtMs: e.created_at_ms,
    })),
    partyUdhaar: parties.filter((p) => p.receivablePaise > 0 || p.payablePaise > 0),
  };
}
