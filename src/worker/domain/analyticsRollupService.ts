// src/worker/domain/analyticsRollupService.ts
// Synchronous atomic D1 rollup SQL builders & 7-day progressive cost backfill (ADR-06)

import { addDaysIst, getIstHour } from '@shared/istDate';
import { normalizeLookupKey } from './guardrails';

export type ItemKind = 'PRODUCT' | 'SPARE_PART' | 'LABOR_CHARGE';

export function buildAnalyticsItemKey(inventoryItemId: string | null, itemName: string): string {
  if (inventoryItemId) return inventoryItemId;
  const norm = normalizeLookupKey(itemName) || itemName.trim().toLowerCase() || 'item';
  return `adhoc:${norm}`;
}

export function getRushHourIncrements(utcMs: number): {
  morning: number;
  afternoon: number;
  evening: number;
} {
  const hour = getIstHour(utcMs);
  if (hour < 12) return { morning: 1, afternoon: 0, evening: 0 };
  if (hour < 17) return { morning: 0, afternoon: 1, evening: 0 };
  return { morning: 0, afternoon: 0, evening: 1 };
}

export interface LineCostSnapshot {
  unitCostSnapshotPaise: number;
  costKnown: 0 | 1;
  lineCogsPaise: number;
}

export function computeLineCostSnapshot(params: {
  itemKind: ItemKind;
  lastPurchasePricePaise: number;
  qtyMilli: number;
}): LineCostSnapshot {
  if (params.itemKind === 'LABOR_CHARGE') {
    return { unitCostSnapshotPaise: 0, costKnown: 1, lineCogsPaise: 0 };
  }
  if (params.lastPurchasePricePaise > 0) {
    return {
      unitCostSnapshotPaise: params.lastPurchasePricePaise,
      costKnown: 1,
      lineCogsPaise: Math.round((params.qtyMilli * params.lastPurchasePricePaise) / 1000),
    };
  }
  return { unitCostSnapshotPaise: 0, costKnown: 0, lineCogsPaise: 0 };
}

export interface PreparedAnalyticsLine {
  inventoryItemId: string | null;
  itemName: string;
  itemKind: ItemKind;
  unitLabel: string;
  qtyMilli: number;
  taxablePaise: number;
  unitCostSnapshotPaise: number;
  costKnown: 0 | 1;
  lineCogsPaise: number;
}

export function buildCommitTransactionRollupStatements(params: {
  db: D1Database;
  shopId: string;
  businessDateIst: string;
  txType: string;
  totalAmountPaise: number;
  netTaxPaise: number;
  cashPaidPaise: number;
  upiPaidPaise: number;
  udhaarBalancePaise: number;
  discountPaise: number;
  items: PreparedAnalyticsLine[];
  nowMs: number;
}): D1PreparedStatement[] {
  const {
    db,
    shopId,
    businessDateIst,
    txType,
    totalAmountPaise,
    netTaxPaise,
    cashPaidPaise,
    upiPaidPaise,
    udhaarBalancePaise,
    discountPaise,
    items,
    nowMs,
  } = params;

  const isSale = txType === 'SALE_BILL' || txType === 'UDHAAR_GIVEN' || txType === 'JOB_CARD_INVOICE';
  const statements: D1PreparedStatement[] = [];

  if (isSale) {
    let costedRevenue = 0;
    let costedCogs = 0;
    let uncostedRevenue = 0;
    let laborRevenue = 0;
    let partsRevenue = 0;

    if (items.length === 0) {
      uncostedRevenue = Math.max(0, totalAmountPaise - netTaxPaise);
    } else {
      for (const line of items) {
        if (line.costKnown === 1) {
          costedRevenue += line.taxablePaise;
          costedCogs += line.lineCogsPaise;
        } else {
          uncostedRevenue += line.taxablePaise;
        }
        if (txType === 'JOB_CARD_INVOICE' || line.itemKind !== 'PRODUCT') {
          if (line.itemKind === 'LABOR_CHARGE') laborRevenue += line.taxablePaise;
          else if (line.itemKind === 'SPARE_PART') partsRevenue += line.taxablePaise;
        }
      }
      // Allocate invoice-level discount cleanly without dipping negative
      if (discountPaise > 0) {
        if (uncostedRevenue >= discountPaise) {
          uncostedRevenue -= discountPaise;
        } else {
          const rem = discountPaise - uncostedRevenue;
          uncostedRevenue = 0;
          costedRevenue = Math.max(0, costedRevenue - rem);
        }
      }
    }

    const rush = getRushHourIncrements(nowMs);
    statements.push(
      db
        .prepare(
          `INSERT INTO daily_shop_metrics (
            shop_id, business_date_ist, sale_bills_count, gross_sales_paise, net_tax_paise,
            cash_sales_paise, upi_sales_paise, udhaar_extended_paise,
            costed_revenue_paise, costed_cogs_paise, uncosted_revenue_paise,
            service_labor_revenue_paise, service_parts_revenue_paise,
            bills_morning_count, bills_afternoon_count, bills_evening_count, updated_at_ms
          ) VALUES (?1, ?2, 1, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
          ON CONFLICT(shop_id, business_date_ist) DO UPDATE SET
            sale_bills_count = sale_bills_count + 1,
            gross_sales_paise = gross_sales_paise + excluded.gross_sales_paise,
            net_tax_paise = net_tax_paise + excluded.net_tax_paise,
            cash_sales_paise = cash_sales_paise + excluded.cash_sales_paise,
            upi_sales_paise = upi_sales_paise + excluded.upi_sales_paise,
            udhaar_extended_paise = udhaar_extended_paise + excluded.udhaar_extended_paise,
            costed_revenue_paise = costed_revenue_paise + excluded.costed_revenue_paise,
            costed_cogs_paise = costed_cogs_paise + excluded.costed_cogs_paise,
            uncosted_revenue_paise = uncosted_revenue_paise + excluded.uncosted_revenue_paise,
            service_labor_revenue_paise = service_labor_revenue_paise + excluded.service_labor_revenue_paise,
            service_parts_revenue_paise = service_parts_revenue_paise + excluded.service_parts_revenue_paise,
            bills_morning_count = bills_morning_count + excluded.bills_morning_count,
            bills_afternoon_count = bills_afternoon_count + excluded.bills_afternoon_count,
            bills_evening_count = bills_evening_count + excluded.bills_evening_count,
            updated_at_ms = excluded.updated_at_ms`
        )
        .bind(
          shopId,
          businessDateIst,
          totalAmountPaise,
          netTaxPaise,
          cashPaidPaise,
          upiPaidPaise,
          udhaarBalancePaise,
          costedRevenue,
          costedCogs,
          uncostedRevenue,
          laborRevenue,
          partsRevenue,
          rush.morning,
          rush.afternoon,
          rush.evening,
          nowMs
        )
    );

    const seenKeysInTx = new Set<string>();
    const touchedInvIds = new Set<string>();
    for (const line of items) {
      const itemKey = buildAnalyticsItemKey(line.inventoryItemId, line.itemName);
      const txOccIncrement = seenKeysInTx.has(itemKey) ? 0 : 1;
      seenKeysInTx.add(itemKey);

      statements.push(
        db
          .prepare(
            `INSERT INTO daily_item_metrics (
              shop_id, business_date_ist, item_key, inventory_item_id, display_name,
              item_kind, unit_label, tx_occurrences, qty_sold_milli, gross_revenue_paise,
              costed_revenue_paise, costed_cogs_paise, cost_known_lines, total_lines, updated_at_ms
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 1, ?14)
            ON CONFLICT(shop_id, business_date_ist, item_key) DO UPDATE SET
              inventory_item_id = COALESCE(daily_item_metrics.inventory_item_id, excluded.inventory_item_id),
              tx_occurrences = tx_occurrences + excluded.tx_occurrences,
              qty_sold_milli = qty_sold_milli + excluded.qty_sold_milli,
              gross_revenue_paise = gross_revenue_paise + excluded.gross_revenue_paise,
              costed_revenue_paise = costed_revenue_paise + excluded.costed_revenue_paise,
              costed_cogs_paise = costed_cogs_paise + excluded.costed_cogs_paise,
              cost_known_lines = cost_known_lines + excluded.cost_known_lines,
              total_lines = total_lines + 1,
              updated_at_ms = excluded.updated_at_ms`
          )
          .bind(
            shopId,
            businessDateIst,
            itemKey,
            line.inventoryItemId,
            line.itemName,
            line.itemKind,
            line.unitLabel,
            txOccIncrement,
            line.qtyMilli,
            line.taxablePaise,
            line.costKnown === 1 ? line.taxablePaise : 0,
            line.costKnown === 1 ? line.lineCogsPaise : 0,
            line.costKnown === 1 ? 1 : 0,
            nowMs
          )
      );

      if (line.inventoryItemId && !touchedInvIds.has(line.inventoryItemId)) {
        touchedInvIds.add(line.inventoryItemId);
        statements.push(
          db
            .prepare(
              `UPDATE inventory_items
               SET last_sold_at_ms = ?1, last_sold_date_ist = ?2
               WHERE shop_id = ?3 AND id = ?4`
            )
            .bind(nowMs, businessDateIst, shopId, line.inventoryItemId)
        );
      }
    }
    return statements;
  }

  if (txType === 'UDHAAR_RECEIVED') {
    const recovered = cashPaidPaise + upiPaidPaise;
    if (recovered > 0) {
      statements.push(
        db
          .prepare(
            `INSERT INTO daily_shop_metrics (
              shop_id, business_date_ist, udhaar_collected_paise, updated_at_ms
            ) VALUES (?1, ?2, ?3, ?4)
            ON CONFLICT(shop_id, business_date_ist) DO UPDATE SET
              udhaar_collected_paise = udhaar_collected_paise + excluded.udhaar_collected_paise,
              updated_at_ms = excluded.updated_at_ms`
          )
          .bind(shopId, businessDateIst, recovered, nowMs)
      );
    }
    return statements;
  }

  if (txType === 'SUPPLIER_PURCHASE') {
    statements.push(
      db
        .prepare(
          `INSERT INTO daily_shop_metrics (
            shop_id, business_date_ist, purchases_total_paise, updated_at_ms
          ) VALUES (?1, ?2, ?3, ?4)
          ON CONFLICT(shop_id, business_date_ist) DO UPDATE SET
            purchases_total_paise = purchases_total_paise + excluded.purchases_total_paise,
            updated_at_ms = excluded.updated_at_ms`
        )
        .bind(shopId, businessDateIst, totalAmountPaise, nowMs)
    );
  }

  return statements;
}

export interface UndoTxItemRow {
  inventory_item_id: string | null;
  item_name: string;
  qty_milli: number;
  taxable_amount_paise: number;
  item_kind: ItemKind;
  unit_cost_snapshot_paise: number;
  cost_known: number;
}

export function buildUndoTransactionRollupStatements(params: {
  db: D1Database;
  shopId: string;
  tx: {
    tx_type: string;
    business_date_ist: string;
    total_amount_paise: number;
    discount_paise: number;
    cgst_paise: number;
    sgst_paise: number;
    igst_paise: number;
    cash_paid_paise: number;
    upi_paid_paise: number;
    udhaar_balance_paise: number;
    created_at_ms: number;
  };
  items: UndoTxItemRow[];
  nowMs: number;
}): D1PreparedStatement[] {
  const { db, shopId, tx, items, nowMs } = params;
  const statements: D1PreparedStatement[] = [];
  const isSale =
    tx.tx_type === 'SALE_BILL' || tx.tx_type === 'UDHAAR_GIVEN' || tx.tx_type === 'JOB_CARD_INVOICE';

  if (isSale) {
    const netTax = tx.cgst_paise + tx.sgst_paise + tx.igst_paise;
    let costedRevenue = 0;
    let costedCogs = 0;
    let uncostedRevenue = 0;
    let laborRevenue = 0;
    let partsRevenue = 0;

    if (items.length === 0) {
      uncostedRevenue = Math.max(0, tx.total_amount_paise - netTax);
    } else {
      for (const it of items) {
        if (it.cost_known === 1) {
          costedRevenue += it.taxable_amount_paise;
          costedCogs += Math.round((it.qty_milli * it.unit_cost_snapshot_paise) / 1000);
        } else {
          uncostedRevenue += it.taxable_amount_paise;
        }
        if (tx.tx_type === 'JOB_CARD_INVOICE' || it.item_kind !== 'PRODUCT') {
          if (it.item_kind === 'LABOR_CHARGE') laborRevenue += it.taxable_amount_paise;
          else if (it.item_kind === 'SPARE_PART') partsRevenue += it.taxable_amount_paise;
        }
      }
      if (tx.discount_paise > 0) {
        if (uncostedRevenue >= tx.discount_paise) {
          uncostedRevenue -= tx.discount_paise;
        } else {
          const rem = tx.discount_paise - uncostedRevenue;
          uncostedRevenue = 0;
          costedRevenue = Math.max(0, costedRevenue - rem);
        }
      }
    }

    const rush = getRushHourIncrements(tx.created_at_ms);
    statements.push(
      db
        .prepare(
          `UPDATE daily_shop_metrics
           SET sale_bills_count = MAX(0, sale_bills_count - 1),
               gross_sales_paise = MAX(0, gross_sales_paise - ?1),
               net_tax_paise = MAX(0, net_tax_paise - ?2),
               cash_sales_paise = MAX(0, cash_sales_paise - ?3),
               upi_sales_paise = MAX(0, upi_sales_paise - ?4),
               udhaar_extended_paise = MAX(0, udhaar_extended_paise - ?5),
               costed_revenue_paise = MAX(0, costed_revenue_paise - ?6),
               costed_cogs_paise = MAX(0, costed_cogs_paise - ?7),
               uncosted_revenue_paise = MAX(0, uncosted_revenue_paise - ?8),
               service_labor_revenue_paise = MAX(0, service_labor_revenue_paise - ?9),
               service_parts_revenue_paise = MAX(0, service_parts_revenue_paise - ?10),
               bills_morning_count = MAX(0, bills_morning_count - ?11),
               bills_afternoon_count = MAX(0, bills_afternoon_count - ?12),
               bills_evening_count = MAX(0, bills_evening_count - ?13),
               updated_at_ms = ?14
           WHERE shop_id = ?15 AND business_date_ist = ?16`
        )
        .bind(
          tx.total_amount_paise,
          netTax,
          tx.cash_paid_paise,
          tx.upi_paid_paise,
          tx.udhaar_balance_paise,
          costedRevenue,
          costedCogs,
          uncostedRevenue,
          laborRevenue,
          partsRevenue,
          rush.morning,
          rush.afternoon,
          rush.evening,
          nowMs,
          shopId,
          tx.business_date_ist
        )
    );

    const seenKeys = new Set<string>();
    for (const it of items) {
      const itemKey = buildAnalyticsItemKey(it.inventory_item_id, it.item_name);
      const occDec = seenKeys.has(itemKey) ? 0 : 1;
      seenKeys.add(itemKey);
      const cogs = it.cost_known === 1 ? Math.round((it.qty_milli * it.unit_cost_snapshot_paise) / 1000) : 0;
      statements.push(
        db
          .prepare(
            `UPDATE daily_item_metrics
             SET tx_occurrences = MAX(0, tx_occurrences - ?1),
                 qty_sold_milli = MAX(0, qty_sold_milli - ?2),
                 gross_revenue_paise = MAX(0, gross_revenue_paise - ?3),
                 costed_revenue_paise = MAX(0, costed_revenue_paise - ?4),
                 costed_cogs_paise = MAX(0, costed_cogs_paise - ?5),
                 cost_known_lines = MAX(0, cost_known_lines - ?6),
                 total_lines = MAX(0, total_lines - 1),
                 updated_at_ms = ?7
             WHERE shop_id = ?8 AND business_date_ist = ?9 AND item_key = ?10`
          )
          .bind(
            occDec,
            it.qty_milli,
            it.taxable_amount_paise,
            it.cost_known === 1 ? it.taxable_amount_paise : 0,
            cogs,
            it.cost_known === 1 ? 1 : 0,
            nowMs,
            shopId,
            tx.business_date_ist,
            itemKey
          )
      );
    }
    return statements;
  }

  if (tx.tx_type === 'UDHAAR_RECEIVED') {
    const recovered = tx.cash_paid_paise + tx.upi_paid_paise;
    if (recovered > 0) {
      statements.push(
        db
          .prepare(
            `UPDATE daily_shop_metrics
             SET udhaar_collected_paise = MAX(0, udhaar_collected_paise - ?1),
                 updated_at_ms = ?2
             WHERE shop_id = ?3 AND business_date_ist = ?4`
          )
          .bind(recovered, nowMs, shopId, tx.business_date_ist)
      );
    }
    return statements;
  }

  if (tx.tx_type === 'SUPPLIER_PURCHASE') {
    statements.push(
      db
        .prepare(
          `UPDATE daily_shop_metrics
           SET purchases_total_paise = MAX(0, purchases_total_paise - ?1),
               updated_at_ms = ?2
           WHERE shop_id = ?3 AND business_date_ist = ?4`
        )
        .bind(tx.total_amount_paise, nowMs, shopId, tx.business_date_ist)
    );
  }
  return statements;
}

export function buildPatchTransactionRollupStatements(params: {
  db: D1Database;
  shopId: string;
  businessDateIst: string;
  txType: string;
  prev: {
    totalAmountPaise: number;
    cashPaidPaise: number;
    upiPaidPaise: number;
    udhaarBalancePaise: number;
  };
  next: {
    totalAmountPaise: number;
    cashPaidPaise: number;
    upiPaidPaise: number;
    udhaarBalancePaise: number;
  };
  hasLineItems: boolean;
  nowMs: number;
}): D1PreparedStatement[] {
  const { db, shopId, businessDateIst, txType, prev, next, hasLineItems, nowMs } = params;
  const grossDelta = next.totalAmountPaise - prev.totalAmountPaise;
  const cashDelta = next.cashPaidPaise - prev.cashPaidPaise;
  const upiDelta = next.upiPaidPaise - prev.upiPaidPaise;
  const udhaarDelta = next.udhaarBalancePaise - prev.udhaarBalancePaise;

  if (txType === 'SALE_BILL' || txType === 'UDHAAR_GIVEN' || txType === 'JOB_CARD_INVOICE') {
    if (grossDelta === 0 && cashDelta === 0 && upiDelta === 0 && udhaarDelta === 0) return [];
    const uncostedDelta = hasLineItems ? 0 : grossDelta;
    return [
      db
        .prepare(
          `UPDATE daily_shop_metrics
           SET gross_sales_paise = MAX(0, gross_sales_paise + ?1),
               cash_sales_paise = MAX(0, cash_sales_paise + ?2),
               upi_sales_paise = MAX(0, upi_sales_paise + ?3),
               udhaar_extended_paise = MAX(0, udhaar_extended_paise + ?4),
               uncosted_revenue_paise = MAX(0, uncosted_revenue_paise + ?5),
               updated_at_ms = ?6
           WHERE shop_id = ?7 AND business_date_ist = ?8`
        )
        .bind(grossDelta, cashDelta, upiDelta, udhaarDelta, uncostedDelta, nowMs, shopId, businessDateIst),
    ];
  }

  if (txType === 'UDHAAR_RECEIVED') {
    const recoveredDelta = next.cashPaidPaise + next.upiPaidPaise - (prev.cashPaidPaise + prev.upiPaidPaise);
    if (recoveredDelta === 0) return [];
    return [
      db
        .prepare(
          `UPDATE daily_shop_metrics
           SET udhaar_collected_paise = MAX(0, udhaar_collected_paise + ?1),
               updated_at_ms = ?2
           WHERE shop_id = ?3 AND business_date_ist = ?4`
        )
        .bind(recoveredDelta, nowMs, shopId, businessDateIst),
    ];
  }

  if (txType === 'SUPPLIER_PURCHASE' && grossDelta !== 0) {
    return [
      db
        .prepare(
          `UPDATE daily_shop_metrics
           SET purchases_total_paise = MAX(0, purchases_total_paise + ?1),
               updated_at_ms = ?2
           WHERE shop_id = ?3 AND business_date_ist = ?4`
        )
        .bind(grossDelta, nowMs, shopId, businessDateIst),
    ];
  }

  return [];
}

export function buildExpenseDeltaRollupStatement(params: {
  db: D1Database;
  shopId: string;
  businessDateIst: string;
  deltaPaise: number;
  nowMs: number;
}): D1PreparedStatement {
  if (params.deltaPaise >= 0) {
    return params.db
      .prepare(
        `INSERT INTO daily_shop_metrics (
          shop_id, business_date_ist, expenses_total_paise, updated_at_ms
        ) VALUES (?1, ?2, ?3, ?4)
        ON CONFLICT(shop_id, business_date_ist) DO UPDATE SET
          expenses_total_paise = expenses_total_paise + excluded.expenses_total_paise,
          updated_at_ms = excluded.updated_at_ms`
      )
      .bind(params.shopId, params.businessDateIst, params.deltaPaise, params.nowMs);
  }
  return params.db
    .prepare(
      `UPDATE daily_shop_metrics
       SET expenses_total_paise = MAX(0, expenses_total_paise + ?1),
           updated_at_ms = ?2
       WHERE shop_id = ?3 AND business_date_ist = ?4`
    )
    .bind(params.deltaPaise, params.nowMs, params.shopId, params.businessDateIst);
}

export function buildJobOpenedRollupStatement(params: {
  db: D1Database;
  shopId: string;
  businessDateIst: string;
  nowMs: number;
}): D1PreparedStatement {
  return params.db
    .prepare(
      `INSERT INTO daily_shop_metrics (
        shop_id, business_date_ist, jobs_opened_count, updated_at_ms
      ) VALUES (?1, ?2, 1, ?3)
      ON CONFLICT(shop_id, business_date_ist) DO UPDATE SET
        jobs_opened_count = jobs_opened_count + 1,
        updated_at_ms = excluded.updated_at_ms`
    )
    .bind(params.shopId, params.businessDateIst, params.nowMs);
}

export function buildJobDeliveredRollupStatement(params: {
  db: D1Database;
  shopId: string;
  businessDateIst: string;
  deliveredOnTime: boolean;
  nowMs: number;
}): D1PreparedStatement {
  const onTimeInc = params.deliveredOnTime ? 1 : 0;
  return params.db
    .prepare(
      `INSERT INTO daily_shop_metrics (
        shop_id, business_date_ist, jobs_delivered_count, jobs_delivered_on_time_count, updated_at_ms
      ) VALUES (?1, ?2, 1, ?3, ?4)
      ON CONFLICT(shop_id, business_date_ist) DO UPDATE SET
        jobs_delivered_count = jobs_delivered_count + 1,
        jobs_delivered_on_time_count = jobs_delivered_on_time_count + excluded.jobs_delivered_on_time_count,
        updated_at_ms = excluded.updated_at_ms`
    )
    .bind(params.shopId, params.businessDateIst, onTimeInc, params.nowMs);
}

/**
 * Progressive 7-Day Uncosted Sales Backfill:
 * Updates historical `cost_known = 0` sale lines over the past 7 IST days
 * once an SKU acquires a purchase cost via Stock-In approval or 1-tap Quick Cost.
 */
export async function build7DayCostBackfillStatements(params: {
  db: D1Database;
  shopId: string;
  inventoryItemId: string;
  purchaseUnitPricePaise: number;
  referenceDateIst: string;
  nowMs: number;
}): Promise<D1PreparedStatement[]> {
  if (params.purchaseUnitPricePaise <= 0) return [];
  const startDateIst = addDaysIst(params.referenceDateIst, -6);

  const uncosted = await params.db
    .prepare(
      `SELECT ti.id AS item_row_id, t.business_date_ist, ti.qty_milli, ti.taxable_amount_paise
       FROM transaction_items ti
       JOIN transactions t ON t.id = ti.transaction_id
       WHERE ti.shop_id = ?1
         AND ti.inventory_item_id = ?2
         AND ti.cost_known = 0
         AND ti.item_kind != 'LABOR_CHARGE'
         AND t.status = 'COMMITTED'
         AND t.tx_type IN ('SALE_BILL', 'UDHAAR_GIVEN', 'JOB_CARD_INVOICE')
         AND t.business_date_ist >= ?3
         AND t.business_date_ist <= ?4`
    )
    .bind(params.shopId, params.inventoryItemId, startDateIst, params.referenceDateIst)
    .all<{
      item_row_id: string;
      business_date_ist: string;
      qty_milli: number;
      taxable_amount_paise: number;
    }>();

  const rows = uncosted.results ?? [];
  if (rows.length === 0) return [];

  const statements: D1PreparedStatement[] = [];
  const byDate = new Map<string, { rev: number; cogs: number; lines: number }>();

  for (const row of rows) {
    const cogs = Math.round((row.qty_milli * params.purchaseUnitPricePaise) / 1000);
    statements.push(
      params.db
        .prepare(
          `UPDATE transaction_items
           SET unit_cost_snapshot_paise = ?1, cost_known = 1
           WHERE id = ?2 AND shop_id = ?3 AND cost_known = 0`
        )
        .bind(params.purchaseUnitPricePaise, row.item_row_id, params.shopId)
    );

    const cur = byDate.get(row.business_date_ist) ?? { rev: 0, cogs: 0, lines: 0 };
    cur.rev += row.taxable_amount_paise;
    cur.cogs += cogs;
    cur.lines += 1;
    byDate.set(row.business_date_ist, cur);
  }

  for (const [dateIst, delta] of byDate.entries()) {
    statements.push(
      params.db
        .prepare(
          `UPDATE daily_item_metrics
           SET costed_revenue_paise = costed_revenue_paise + ?1,
               costed_cogs_paise = costed_cogs_paise + ?2,
               cost_known_lines = cost_known_lines + ?3,
               updated_at_ms = ?4
           WHERE shop_id = ?5 AND business_date_ist = ?6 AND item_key = ?7`
        )
        .bind(delta.rev, delta.cogs, delta.lines, params.nowMs, params.shopId, dateIst, params.inventoryItemId)
    );
    statements.push(
      params.db
        .prepare(
          `UPDATE daily_shop_metrics
           SET costed_revenue_paise = costed_revenue_paise + ?1,
               costed_cogs_paise = costed_cogs_paise + ?2,
               uncosted_revenue_paise = MAX(0, uncosted_revenue_paise - ?1),
               updated_at_ms = ?3
           WHERE shop_id = ?4 AND business_date_ist = ?5`
        )
        .bind(delta.rev, delta.cogs, params.nowMs, params.shopId, dateIst)
    );
  }

  return statements;
}

export async function buildSkuMergeAnalyticsStatements(params: {
  db: D1Database;
  shopId: string;
  sourceItemId: string;
  targetItemId: string;
  targetDisplayName: string;
  nowMs: number;
}): Promise<D1PreparedStatement[]> {
  const srcRows = await params.db
    .prepare(
      `SELECT business_date_ist, item_kind, unit_label, tx_occurrences, qty_sold_milli,
              gross_revenue_paise, costed_revenue_paise, costed_cogs_paise,
              cost_known_lines, total_lines
       FROM daily_item_metrics
       WHERE shop_id = ?1 AND item_key = ?2`
    )
    .bind(params.shopId, params.sourceItemId)
    .all<{
      business_date_ist: string;
      item_kind: ItemKind;
      unit_label: string;
      tx_occurrences: number;
      qty_sold_milli: number;
      gross_revenue_paise: number;
      costed_revenue_paise: number;
      costed_cogs_paise: number;
      cost_known_lines: number;
      total_lines: number;
    }>();

  const statements: D1PreparedStatement[] = [
    params.db
      .prepare(
        `UPDATE transaction_items
         SET inventory_item_id = ?1
         WHERE shop_id = ?2 AND inventory_item_id = ?3`
      )
      .bind(params.targetItemId, params.shopId, params.sourceItemId),
  ];

  for (const r of srcRows.results ?? []) {
    statements.push(
      params.db
        .prepare(
          `INSERT INTO daily_item_metrics (
            shop_id, business_date_ist, item_key, inventory_item_id, display_name,
            item_kind, unit_label, tx_occurrences, qty_sold_milli, gross_revenue_paise,
            costed_revenue_paise, costed_cogs_paise, cost_known_lines, total_lines, updated_at_ms
          ) VALUES (?1, ?2, ?3, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
          ON CONFLICT(shop_id, business_date_ist, item_key) DO UPDATE SET
            tx_occurrences = tx_occurrences + excluded.tx_occurrences,
            qty_sold_milli = qty_sold_milli + excluded.qty_sold_milli,
            gross_revenue_paise = gross_revenue_paise + excluded.gross_revenue_paise,
            costed_revenue_paise = costed_revenue_paise + excluded.costed_revenue_paise,
            costed_cogs_paise = costed_cogs_paise + excluded.costed_cogs_paise,
            cost_known_lines = cost_known_lines + excluded.cost_known_lines,
            total_lines = total_lines + excluded.total_lines,
            updated_at_ms = excluded.updated_at_ms`
        )
        .bind(
          params.shopId,
          r.business_date_ist,
          params.targetItemId,
          params.targetDisplayName,
          r.item_kind,
          r.unit_label,
          r.tx_occurrences,
          r.qty_sold_milli,
          r.gross_revenue_paise,
          r.costed_revenue_paise,
          r.costed_cogs_paise,
          r.cost_known_lines,
          r.total_lines,
          params.nowMs
        )
    );
    statements.push(
      params.db
        .prepare(
          `DELETE FROM daily_item_metrics
           WHERE shop_id = ?1 AND business_date_ist = ?2 AND item_key = ?3`
        )
        .bind(params.shopId, r.business_date_ist, params.sourceItemId)
    );
  }

  return statements;
}
