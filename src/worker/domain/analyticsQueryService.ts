// src/worker/domain/analyticsQueryService.ts
// High-efficiency Cloudflare D1 analytics queries backed by daily_shop_metrics & daily_item_metrics

import {
  addDaysIst,
  getCurrentIstDate,
  getIstDayOfWeekShort,
  parseIstDateToUtcMidnightMs,
  toIstDateString,
} from '@shared/istDate';
import {
  buildSupplierReorderWhatsappMessage,
  buildUpiUri,
  buildWhatsAppUdhaarReminder,
} from '@shared/whatsappTemplates';
import type {
  AnalyticsRange,
  ItemAnalyticsLens,
  ItemVelocityMetricDto,
  PartiesAgingAnalyticsDto,
  ReorderDraftGroupDto,
  ShopProfileDto,
  StoreAnalyticsOverviewDto,
} from '@shared/contracts';
import type { ItemKind } from './analyticsRollupService';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function diffDaysIst(earlierDateIst: string, laterDateIst: string): number {
  const msA = parseIstDateToUtcMidnightMs(earlierDateIst);
  const msB = parseIstDateToUtcMidnightMs(laterDateIst);
  return Math.max(0, Math.round((msB - msA) / MS_PER_DAY));
}

export function resolveAnalyticsWindow(
  range: AnalyticsRange,
  month?: string,
  referenceDateIst: string = getCurrentIstDate()
): {
  fromDateIst: string;
  toDateIst: string;
  prevFromDateIst: string;
  prevToDateIst: string;
} {
  if (range === 'TODAY') {
    const prev = addDaysIst(referenceDateIst, -1);
    return {
      fromDateIst: referenceDateIst,
      toDateIst: referenceDateIst,
      prevFromDateIst: prev,
      prevToDateIst: prev,
    };
  }
  if (range === '7D') {
    return {
      fromDateIst: addDaysIst(referenceDateIst, -6),
      toDateIst: referenceDateIst,
      prevFromDateIst: addDaysIst(referenceDateIst, -13),
      prevToDateIst: addDaysIst(referenceDateIst, -7),
    };
  }
  if (range === 'MONTH') {
    const ym = month && /^\d{4}-\d{2}$/.test(month) ? month : referenceDateIst.slice(0, 7);
    const year = Number(ym.slice(0, 4));
    const mon = Number(ym.slice(5, 7));
    const lastDay = new Date(Date.UTC(year, mon, 0)).getUTCDate();
    const fromDateIst = `${ym}-01`;
    const toDateIst = `${ym}-${String(lastDay).padStart(2, '0')}`;

    const prevYear = mon === 1 ? year - 1 : year;
    const prevMon = mon === 1 ? 12 : mon - 1;
    const prevLastDay = new Date(Date.UTC(prevYear, prevMon, 0)).getUTCDate();
    const prevYm = `${prevYear}-${String(prevMon).padStart(2, '0')}`;
    return {
      fromDateIst,
      toDateIst,
      prevFromDateIst: `${prevYm}-01`,
      prevToDateIst: `${prevYm}-${String(prevLastDay).padStart(2, '0')}`,
    };
  }

  // 30D
  return {
    fromDateIst: addDaysIst(referenceDateIst, -29),
    toDateIst: referenceDateIst,
    prevFromDateIst: addDaysIst(referenceDateIst, -59),
    prevToDateIst: addDaysIst(referenceDateIst, -30),
  };
}

interface DailyShopRow {
  business_date_ist: string;
  sale_bills_count: number;
  gross_sales_paise: number;
  net_tax_paise: number;
  cash_sales_paise: number;
  upi_sales_paise: number;
  udhaar_extended_paise: number;
  udhaar_collected_paise: number;
  expenses_total_paise: number;
  purchases_total_paise: number;
  costed_revenue_paise: number;
  costed_cogs_paise: number;
  uncosted_revenue_paise: number;
  jobs_opened_count: number;
  jobs_delivered_count: number;
  jobs_delivered_on_time_count: number;
  service_labor_revenue_paise: number;
  service_parts_revenue_paise: number;
  bills_morning_count: number;
  bills_afternoon_count: number;
  bills_evening_count: number;
}

interface InventoryHealthRow {
  id: string;
  canonical_name: string;
  unit_label: string;
  selling_price_paise: number;
  last_purchase_price_paise: number;
  track_quantity: number;
  current_qty_milli: number;
  low_stock_threshold_milli: number;
  last_sold_at_ms: number | null;
  last_sold_date_ist: string | null;
  preferred_supplier_party_id: string | null;
  created_at_ms: number;
}

async function computeVelocityMap14d(params: {
  db: D1Database;
  shopId: string;
  referenceDateIst: string;
  shopCreatedDateIst: string;
}): Promise<{
  qty14dByItemKey: Map<string, number>;
  divisorDays: number;
}> {
  const from14d = addDaysIst(params.referenceDateIst, -13);
  const [rows14, earliestRow] = await Promise.all([
    params.db
      .prepare(
        `SELECT item_key, SUM(qty_sold_milli) AS qty_milli
         FROM daily_item_metrics
         WHERE shop_id = ?1 AND business_date_ist >= ?2 AND business_date_ist <= ?3
         GROUP BY item_key`
      )
      .bind(params.shopId, from14d, params.referenceDateIst)
      .all<{ item_key: string; qty_milli: number }>(),
    params.db
      .prepare(
        `SELECT MIN(business_date_ist) AS min_date
         FROM daily_item_metrics
         WHERE shop_id = ?1 AND business_date_ist >= ?2 AND business_date_ist <= ?3`
      )
      .bind(params.shopId, from14d, params.referenceDateIst)
      .first<{ min_date: string | null }>(),
  ]);

  const earliest =
    earliestRow?.min_date && earliestRow.min_date < params.shopCreatedDateIst
      ? earliestRow.min_date
      : params.shopCreatedDateIst;
  const spanDays = diffDaysIst(earliest, params.referenceDateIst) + 1;
  const divisorDays = Math.max(1, Math.min(14, spanDays));

  const map = new Map<string, number>();
  for (const r of rows14.results ?? []) {
    map.set(r.item_key, r.qty_milli);
  }
  return { qty14dByItemKey: map, divisorDays };
}

function isDeadStockItem(params: {
  inv: InventoryHealthRow;
  qtySold30dMilli: number;
  referenceDateIst: string;
}): { isDead: boolean; daysSinceLastSale: number | null; stuckCapitalPaise: number } {
  const { inv, qtySold30dMilli, referenceDateIst } = params;
  if (inv.track_quantity !== 1 || inv.current_qty_milli <= 0) {
    return { isDead: false, daysSinceLastSale: null, stuckCapitalPaise: 0 };
  }
  const daysSinceLastSale = inv.last_sold_date_ist
    ? diffDaysIst(inv.last_sold_date_ist, referenceDateIst)
    : null;
  const daysSinceCreated = diffDaysIst(toIstDateString(inv.created_at_ms), referenceDateIst);
  const neverSoldAged = inv.last_sold_at_ms === null && daysSinceCreated >= 14;
  const staleSold = daysSinceLastSale !== null && daysSinceLastSale >= 30;
  const verySlowRatio = qtySold30dMilli * 6 < inv.current_qty_milli && (neverSoldAged || daysSinceLastSale !== null && daysSinceLastSale >= 14 || daysSinceCreated >= 30);

  const isDead = neverSoldAged || staleSold || verySlowRatio;
  const unitValPaise =
    inv.last_purchase_price_paise > 0 ? inv.last_purchase_price_paise : inv.selling_price_paise;
  const stuckCapitalPaise = Math.round((inv.current_qty_milli * unitValPaise) / 1000);
  return { isDead, daysSinceLastSale, stuckCapitalPaise };
}

export async function getStoreAnalyticsOverview(params: {
  db: D1Database;
  shop: ShopProfileDto;
  range: AnalyticsRange;
  month?: string;
  referenceDateIst?: string;
}): Promise<StoreAnalyticsOverviewDto> {
  const refDate = params.referenceDateIst ?? getCurrentIstDate();
  const win = resolveAnalyticsWindow(params.range, params.month, refDate);
  const from30d = addDaysIst(refDate, -29);

  const [
    shopMetaRow,
    currRowsRes,
    prevAggRow,
    uncostedTopRes,
    invRowsRes,
    vel14,
    sold30dRes,
    unclaimedReadyRow,
  ] = await Promise.all([
    params.db
      .prepare(`SELECT created_at_ms FROM shops WHERE id = ?1 LIMIT 1`)
      .bind(params.shop.id)
      .first<{ created_at_ms: number }>(),
    params.db
      .prepare(
        `SELECT business_date_ist, sale_bills_count, gross_sales_paise, net_tax_paise,
                cash_sales_paise, upi_sales_paise, udhaar_extended_paise, udhaar_collected_paise,
                expenses_total_paise, purchases_total_paise, costed_revenue_paise, costed_cogs_paise,
                uncosted_revenue_paise, jobs_opened_count, jobs_delivered_count,
                jobs_delivered_on_time_count, service_labor_revenue_paise, service_parts_revenue_paise,
                bills_morning_count, bills_afternoon_count, bills_evening_count
         FROM daily_shop_metrics
         WHERE shop_id = ?1 AND business_date_ist >= ?2 AND business_date_ist <= ?3
         ORDER BY business_date_ist ASC`
      )
      .bind(params.shop.id, win.fromDateIst, win.toDateIst)
      .all<DailyShopRow>(),
    params.db
      .prepare(
        `SELECT COALESCE(SUM(gross_sales_paise), 0) AS prev_gross
         FROM daily_shop_metrics
         WHERE shop_id = ?1 AND business_date_ist >= ?2 AND business_date_ist <= ?3`
      )
      .bind(params.shop.id, win.prevFromDateIst, win.prevToDateIst)
      .first<{ prev_gross: number }>(),
    params.db
      .prepare(
        `SELECT ii.id AS inventory_item_id, ii.canonical_name, ii.unit_label, ii.selling_price_paise,
                SUM(dim.gross_revenue_paise) AS period_rev_paise
         FROM daily_item_metrics dim
         JOIN inventory_items ii ON ii.id = dim.inventory_item_id
         WHERE dim.shop_id = ?1
           AND dim.business_date_ist >= ?2
           AND dim.business_date_ist <= ?3
           AND ii.last_purchase_price_paise = 0
           AND ii.is_archived = 0
           AND dim.item_kind != 'LABOR_CHARGE'
         GROUP BY ii.id
         ORDER BY period_rev_paise DESC
         LIMIT 3`
      )
      .bind(params.shop.id, win.fromDateIst, win.toDateIst)
      .all<{
        inventory_item_id: string;
        canonical_name: string;
        unit_label: string;
        selling_price_paise: number;
        period_rev_paise: number;
      }>(),
    params.db
      .prepare(
        `SELECT id, canonical_name, unit_label, selling_price_paise, last_purchase_price_paise,
                track_quantity, current_qty_milli, low_stock_threshold_milli,
                last_sold_at_ms, last_sold_date_ist, preferred_supplier_party_id, created_at_ms
         FROM inventory_items
         WHERE shop_id = ?1 AND is_archived = 0`
      )
      .bind(params.shop.id)
      .all<InventoryHealthRow>(),
    computeVelocityMap14d({
      db: params.db,
      shopId: params.shop.id,
      referenceDateIst: refDate,
      shopCreatedDateIst: refDate,
    }),
    params.db
      .prepare(
        `SELECT item_key, SUM(qty_sold_milli) AS qty_milli
         FROM daily_item_metrics
         WHERE shop_id = ?1 AND business_date_ist >= ?2 AND business_date_ist <= ?3
         GROUP BY item_key`
      )
      .bind(params.shop.id, from30d, refDate)
      .all<{ item_key: string; qty_milli: number }>(),
    params.shop.enableJobCards
      ? params.db
          .prepare(
            `SELECT COUNT(*) AS cnt, COALESCE(SUM(balance_due_paise), 0) AS bal
             FROM job_cards
             WHERE shop_id = ?1 AND status = 'READY'`
          )
          .bind(params.shop.id)
          .first<{ cnt: number; bal: number }>()
      : Promise.resolve(null),
  ]);

  // Adjust 14d velocity divisor if shop created earlier
  const shopCreatedDateIst = shopMetaRow?.created_at_ms
    ? toIstDateString(shopMetaRow.created_at_ms)
    : refDate;
  const effectiveDivisor = Math.max(
    vel14.divisorDays,
    Math.min(14, diffDaysIst(shopCreatedDateIst, refDate) + 1)
  );

  const rows = currRowsRes.results ?? [];
  const rowByDate = new Map(rows.map((r) => [r.business_date_ist, r]));

  let grossSalesPaise = 0;
  let netTaxPaise = 0;
  let billCount = 0;
  let cashInPaise = 0;
  let upiInPaise = 0;
  let newUdhaarPaise = 0;
  let udhaarRecoveredPaise = 0;
  let expensesPaise = 0;
  let costedRevenuePaise = 0;
  let costedCogsPaise = 0;
  let uncostedRevenuePaise = 0;
  let jobsOpened = 0;
  let jobsDelivered = 0;
  let jobsDeliveredOnTime = 0;
  let laborRevenuePaise = 0;
  let partsRevenuePaise = 0;
  let morningBills = 0;
  let afternoonBills = 0;
  let eveningBills = 0;

  for (const r of rows) {
    grossSalesPaise += r.gross_sales_paise;
    netTaxPaise += r.net_tax_paise;
    billCount += r.sale_bills_count;
    cashInPaise += r.cash_sales_paise;
    upiInPaise += r.upi_sales_paise;
    newUdhaarPaise += r.udhaar_extended_paise;
    udhaarRecoveredPaise += r.udhaar_collected_paise;
    expensesPaise += r.expenses_total_paise;
    costedRevenuePaise += r.costed_revenue_paise;
    costedCogsPaise += r.costed_cogs_paise;
    uncostedRevenuePaise += r.uncosted_revenue_paise;
    jobsOpened += r.jobs_opened_count;
    jobsDelivered += r.jobs_delivered_count;
    jobsDeliveredOnTime += r.jobs_delivered_on_time_count;
    laborRevenuePaise += r.service_labor_revenue_paise;
    partsRevenuePaise += r.service_parts_revenue_paise;
    morningBills += r.bills_morning_count;
    afternoonBills += r.bills_afternoon_count;
    eveningBills += r.bills_evening_count;
  }

  const prevPeriodGrossSalesPaise = prevAggRow?.prev_gross ?? 0;
  const growthPctPoints =
    prevPeriodGrossSalesPaise > 0
      ? Number(
          (((grossSalesPaise - prevPeriodGrossSalesPaise) * 100) / prevPeriodGrossSalesPaise).toFixed(1)
        )
      : null;

  const netCashSurplusPaise = cashInPaise + upiInPaise + udhaarRecoveredPaise - expensesPaise;
  const verifiedGrossProfitPaise = costedRevenuePaise - costedCogsPaise;
  const verifiedMarginBps =
    costedRevenuePaise > 0 ? Math.round((verifiedGrossProfitPaise * 10000) / costedRevenuePaise) : 0;
  const totalExTaxRev = costedRevenuePaise + uncostedRevenuePaise;
  const coveragePct = totalExTaxRev > 0 ? Math.round((costedRevenuePaise * 100) / totalExTaxRev) : 100;

  const sold30Map = new Map((sold30dRes.results ?? []).map((s) => [s.item_key, s.qty_milli]));
  let fastMoversAtRiskCount = 0;
  let lowOrOutCount = 0;
  let deadStockItemCount = 0;
  let deadStockCapitalPaise = 0;

  for (const inv of invRowsRes.results ?? []) {
    if (inv.track_quantity !== 1) continue;
    if (inv.current_qty_milli <= inv.low_stock_threshold_milli) {
      lowOrOutCount += 1;
    }
    const q14 = vel14.qty14dByItemKey.get(inv.id) ?? 0;
    const avgDaily = Math.round(q14 / effectiveDivisor);
    if (avgDaily > 0) {
      const cover = Math.max(0, Number((inv.current_qty_milli / avgDaily).toFixed(1)));
      if (cover <= 3) fastMoversAtRiskCount += 1;
    }
    const dead = isDeadStockItem({
      inv,
      qtySold30dMilli: sold30Map.get(inv.id) ?? 0,
      referenceDateIst: refDate,
    });
    if (dead.isDead) {
      deadStockItemCount += 1;
      deadStockCapitalPaise += dead.stuckCapitalPaise;
    }
  }

  let peakWindowLabel: 'SUBAH' | 'DOPAHAR' | 'SHAAM' = 'SHAAM';
  if (morningBills >= afternoonBills && morningBills >= eveningBills) peakWindowLabel = 'SUBAH';
  else if (afternoonBills >= morningBills && afternoonBills >= eveningBills) peakWindowLabel = 'DOPAHAR';

  // Continuous daily trend series for crisp CSS bars
  const dailyTrend: StoreAnalyticsOverviewDto['dailyTrend'] = [];
  const totalDays = diffDaysIst(win.fromDateIst, win.toDateIst) + 1;
  const renderDays = Math.min(totalDays, 31);
  for (let i = 0; i < renderDays; i++) {
    const d = addDaysIst(win.fromDateIst, i);
    const r = rowByDate.get(d);
    const shortLabel =
      params.range === '7D' || params.range === 'TODAY'
        ? getIstDayOfWeekShort(d)
        : d.slice(8, 10);
    dailyTrend.push({
      dateIst: d,
      shortLabel,
      grossSalesPaise: r?.gross_sales_paise ?? 0,
      realizedCashUpiPaise: (r?.cash_sales_paise ?? 0) + (r?.upi_sales_paise ?? 0),
      udhaarPaise: r?.udhaar_extended_paise ?? 0,
    });
  }

  return {
    range: params.range,
    fromDateIst: win.fromDateIst,
    toDateIst: win.toDateIst,
    salesSummary: {
      grossSalesPaise,
      prevPeriodGrossSalesPaise,
      growthPctPoints,
      billCount,
      cashInPaise,
      upiInPaise,
      newUdhaarPaise,
      udhaarRecoveredPaise,
      expensesPaise,
      netCashSurplusPaise,
      netTaxPaise,
    },
    marginSummary: {
      verifiedGrossProfitPaise,
      verifiedMarginBps,
      costedRevenuePaise,
      uncostedRevenuePaise,
      coveragePct,
      topUncostedItems: (uncostedTopRes.results ?? []).map((u) => ({
        inventoryItemId: u.inventory_item_id,
        canonicalName: u.canonical_name,
        unitLabel: u.unit_label,
        sellingPricePaise: u.selling_price_paise,
        periodRevenuePaise: u.period_rev_paise,
      })),
    },
    stockHealthSnapshot: {
      fastMoversAtRiskCount,
      lowOrOutCount,
      deadStockItemCount,
      deadStockCapitalPaise,
    },
    serviceJobSummary: params.shop.enableJobCards
      ? {
          jobsOpened,
          jobsDelivered,
          onTimeDeliveryPct:
            jobsDelivered > 0 ? Math.round((jobsDeliveredOnTime * 100) / jobsDelivered) : null,
          laborRevenuePaise,
          partsRevenuePaise,
          unclaimedReadyCount: unclaimedReadyRow?.cnt ?? 0,
          unclaimedReadyBalancePaise: unclaimedReadyRow?.bal ?? 0,
        }
      : null,
    rushBuckets: {
      morningBills,
      afternoonBills,
      eveningBills,
      peakWindowLabel,
    },
    dailyTrend,
  };
}

export async function getStoreAnalyticsItems(params: {
  db: D1Database;
  shopId: string;
  range: AnalyticsRange;
  lens: ItemAnalyticsLens;
  month?: string;
  referenceDateIst?: string;
}): Promise<ItemVelocityMetricDto[]> {
  const refDate = params.referenceDateIst ?? getCurrentIstDate();
  const win = resolveAnalyticsWindow(params.range, params.month, refDate);
  const from30d = addDaysIst(refDate, -29);

  const [shopRow, invRes, vel14] = await Promise.all([
    params.db
      .prepare(`SELECT created_at_ms FROM shops WHERE id = ?1 LIMIT 1`)
      .bind(params.shopId)
      .first<{ created_at_ms: number }>(),
    params.db
      .prepare(
        `SELECT id, canonical_name, unit_label, selling_price_paise, last_purchase_price_paise,
                track_quantity, current_qty_milli, low_stock_threshold_milli,
                last_sold_at_ms, last_sold_date_ist, preferred_supplier_party_id, created_at_ms
         FROM inventory_items
         WHERE shop_id = ?1 AND is_archived = 0`
      )
      .bind(params.shopId)
      .all<InventoryHealthRow>(),
    computeVelocityMap14d({
      db: params.db,
      shopId: params.shopId,
      referenceDateIst: refDate,
      shopCreatedDateIst: refDate,
    }),
  ]);

  const shopCreatedDate = shopRow?.created_at_ms ? toIstDateString(shopRow.created_at_ms) : refDate;
  const effectiveDivisor = Math.max(
    vel14.divisorDays,
    Math.min(14, diffDaysIst(shopCreatedDate, refDate) + 1)
  );
  const invById = new Map((invRes.results ?? []).map((r) => [r.id, r]));

  if (params.lens === 'SLOW_DEAD') {
    const sold30Res = await params.db
      .prepare(
        `SELECT item_key, SUM(qty_sold_milli) AS qty_milli, SUM(tx_occurrences) AS occ,
                SUM(gross_revenue_paise) AS rev_paise
         FROM daily_item_metrics
         WHERE shop_id = ?1 AND business_date_ist >= ?2 AND business_date_ist <= ?3
         GROUP BY item_key`
      )
      .bind(params.shopId, from30d, refDate)
      .all<{ item_key: string; qty_milli: number; occ: number; rev_paise: number }>();

    const soldMap = new Map((sold30Res.results ?? []).map((r) => [r.item_key, r]));
    const out: ItemVelocityMetricDto[] = [];

    for (const inv of invRes.results ?? []) {
      const s30 = soldMap.get(inv.id);
      const qty30 = s30?.qty_milli ?? 0;
      const dead = isDeadStockItem({
        inv,
        qtySold30dMilli: qty30,
        referenceDateIst: refDate,
      });
      if (!dead.isDead) continue;

      const avgDaily = Math.round((vel14.qty14dByItemKey.get(inv.id) ?? 0) / effectiveDivisor);
      out.push({
        itemKey: inv.id,
        inventoryItemId: inv.id,
        displayName: inv.canonical_name,
        itemKind: 'PRODUCT',
        unitLabel: inv.unit_label,
        qtySoldMilli: qty30,
        txOccurrences: s30?.occ ?? 0,
        revenuePaise: s30?.rev_paise ?? 0,
        verifiedProfitPaise: null,
        marginBps: null,
        costKnown: inv.last_purchase_price_paise > 0,
        currentQtyMilli: inv.current_qty_milli,
        avgDailyVelocityMilli: avgDaily,
        daysOfCover:
          avgDaily > 0 ? Math.max(0, Number((inv.current_qty_milli / avgDaily).toFixed(1))) : null,
        daysSinceLastSale: dead.daysSinceLastSale,
        stuckCapitalPaise: dead.stuckCapitalPaise,
      });
    }

    return out.sort((a, b) => b.stuckCapitalPaise - a.stuckCapitalPaise).slice(0, 25);
  }

  const aggRes = await params.db
    .prepare(
      `SELECT item_key,
              MAX(inventory_item_id) AS inventory_item_id,
              MAX(display_name) AS display_name,
              MAX(item_kind) AS item_kind,
              MAX(unit_label) AS unit_label,
              SUM(tx_occurrences) AS tx_occurrences,
              SUM(qty_sold_milli) AS qty_sold_milli,
              SUM(gross_revenue_paise) AS revenue_paise,
              SUM(costed_revenue_paise) AS costed_revenue_paise,
              SUM(costed_cogs_paise) AS costed_cogs_paise,
              SUM(cost_known_lines) AS cost_known_lines
       FROM daily_item_metrics
       WHERE shop_id = ?1 AND business_date_ist >= ?2 AND business_date_ist <= ?3
       GROUP BY item_key
       HAVING SUM(qty_sold_milli) > 0`
    )
    .bind(params.shopId, win.fromDateIst, win.toDateIst)
    .all<{
      item_key: string;
      inventory_item_id: string | null;
      display_name: string;
      item_kind: ItemKind;
      unit_label: string;
      tx_occurrences: number;
      qty_sold_milli: number;
      revenue_paise: number;
      costed_revenue_paise: number;
      costed_cogs_paise: number;
      cost_known_lines: number;
    }>();

  const list: ItemVelocityMetricDto[] = (aggRes.results ?? []).map((r) => {
    const inv = r.inventory_item_id ? invById.get(r.inventory_item_id) : undefined;
    const costKnown = r.cost_known_lines > 0;
    const verifiedProfitPaise = costKnown ? r.costed_revenue_paise - r.costed_cogs_paise : null;
    const marginBps =
      costKnown && r.costed_revenue_paise > 0
        ? Math.round(((r.costed_revenue_paise - r.costed_cogs_paise) * 10000) / r.costed_revenue_paise)
        : null;
    const qty14d = vel14.qty14dByItemKey.get(r.item_key) ?? 0;
    const avgDaily = Math.round(qty14d / effectiveDivisor);
    const trackedQty = inv && inv.track_quantity === 1 ? inv.current_qty_milli : null;
    const daysOfCover =
      trackedQty !== null && avgDaily > 0
        ? Math.max(0, Number((trackedQty / avgDaily).toFixed(1)))
        : trackedQty !== null && trackedQty <= 0
          ? 0
          : null;
    const daysSinceLastSale = inv?.last_sold_date_ist
      ? diffDaysIst(inv.last_sold_date_ist, refDate)
      : null;

    return {
      itemKey: r.item_key,
      inventoryItemId: r.inventory_item_id,
      displayName: inv?.canonical_name ?? r.display_name,
      itemKind: r.item_kind,
      unitLabel: inv?.unit_label ?? r.unit_label,
      qtySoldMilli: r.qty_sold_milli,
      txOccurrences: r.tx_occurrences,
      revenuePaise: r.revenue_paise,
      verifiedProfitPaise,
      marginBps,
      costKnown,
      currentQtyMilli: trackedQty,
      avgDailyVelocityMilli: avgDaily,
      daysOfCover,
      daysSinceLastSale,
      stuckCapitalPaise: 0,
    };
  });

  if (params.lens === 'FAST_QTY') {
    list.sort((a, b) => b.qtySoldMilli - a.qtySoldMilli || b.revenuePaise - a.revenuePaise);
  } else if (params.lens === 'FAST_REVENUE') {
    list.sort((a, b) => b.revenuePaise - a.revenuePaise || b.qtySoldMilli - a.qtySoldMilli);
  } else {
    list.sort((a, b) => {
      if (a.costKnown !== b.costKnown) return a.costKnown ? -1 : 1;
      const pA = a.verifiedProfitPaise ?? -Infinity;
      const pB = b.verifiedProfitPaise ?? -Infinity;
      return pB - pA || b.revenuePaise - a.revenuePaise;
    });
  }

  return list.slice(0, 25);
}

export async function getReorderDraftGroups(params: {
  db: D1Database;
  shop: ShopProfileDto;
  coverDaysTarget?: number;
  referenceDateIst?: string;
}): Promise<ReorderDraftGroupDto[]> {
  const refDate = params.referenceDateIst ?? getCurrentIstDate();
  const coverDaysTarget = Math.max(1, Math.min(60, params.coverDaysTarget ?? 14));

  const [shopRow, invRes, suppliersRes, vel14] = await Promise.all([
    params.db
      .prepare(`SELECT created_at_ms FROM shops WHERE id = ?1 LIMIT 1`)
      .bind(params.shop.id)
      .first<{ created_at_ms: number }>(),
    params.db
      .prepare(
        `SELECT id, canonical_name, unit_label, selling_price_paise, last_purchase_price_paise,
                track_quantity, current_qty_milli, low_stock_threshold_milli,
                last_sold_at_ms, last_sold_date_ist, preferred_supplier_party_id, created_at_ms
         FROM inventory_items
         WHERE shop_id = ?1 AND track_quantity = 1 AND is_archived = 0`
      )
      .bind(params.shop.id)
      .all<InventoryHealthRow>(),
    params.db
      .prepare(
        `SELECT id, full_label, phone_e164
         FROM parties
         WHERE shop_id = ?1 AND is_archived = 0`
      )
      .bind(params.shop.id)
      .all<{ id: string; full_label: string; phone_e164: string | null }>(),
    computeVelocityMap14d({
      db: params.db,
      shopId: params.shop.id,
      referenceDateIst: refDate,
      shopCreatedDateIst: refDate,
    }),
  ]);

  const shopCreatedDate = shopRow?.created_at_ms ? toIstDateString(shopRow.created_at_ms) : refDate;
  const effectiveDivisor = Math.max(
    vel14.divisorDays,
    Math.min(14, diffDaysIst(shopCreatedDate, refDate) + 1)
  );
  const supplierById = new Map((suppliersRes.results ?? []).map((s) => [s.id, s]));

  const groups = new Map<
    string,
    {
      supplierPartyId: string | null;
      supplierName: string;
      supplierPhoneE164: string | null;
      items: ReorderDraftGroupDto['items'];
    }
  >();

  for (const inv of invRes.results ?? []) {
    const qty14 = vel14.qty14dByItemKey.get(inv.id) ?? 0;
    const avgDaily = Math.round(qty14 / effectiveDivisor);
    const daysOfCover =
      avgDaily > 0 ? Math.max(0, Number((inv.current_qty_milli / avgDaily).toFixed(1))) : null;
    const isLow = inv.current_qty_milli <= inv.low_stock_threshold_milli;
    const isAtRisk = daysOfCover !== null && daysOfCover <= 4;
    if (!isLow && !isAtRisk) continue;

    const targetNeed =
      Math.max(inv.low_stock_threshold_milli, avgDaily * coverDaysTarget) -
      Math.max(0, inv.current_qty_milli);
    const suggestedOrderQtyMilli = Math.max(1000, Math.ceil(targetNeed / 1000) * 1000);

    const sup = inv.preferred_supplier_party_id
      ? supplierById.get(inv.preferred_supplier_party_id)
      : undefined;
    const key = sup?.id ?? '__UNASSIGNED__';
    const grp = groups.get(key) ?? {
      supplierPartyId: sup?.id ?? null,
      supplierName: sup?.full_label ?? 'Wholesale Mandi List',
      supplierPhoneE164: sup?.phone_e164 ?? null,
      items: [],
    };

    grp.items.push({
      inventoryItemId: inv.id,
      canonicalName: inv.canonical_name,
      unitLabel: inv.unit_label,
      currentQtyMilli: inv.current_qty_milli,
      suggestedOrderQtyMilli,
      daysOfCover,
      lastPurchasePricePaise: inv.last_purchase_price_paise,
    });
    groups.set(key, grp);
  }

  return Array.from(groups.values())
    .map((g) => {
      const estimatedOrderCostPaise = g.items.reduce(
        (acc, it) => acc + Math.round((it.suggestedOrderQtyMilli * it.lastPurchasePricePaise) / 1000),
        0
      );
      const whatsappOrderMessage = buildSupplierReorderWhatsappMessage({
        locale: params.shop.preferredLocale,
        shopName: params.shop.shopName,
        supplierName: g.supplierName,
        items: g.items.map((it) => ({
          canonicalName: it.canonicalName,
          orderQtyMilli: it.suggestedOrderQtyMilli,
          unitLabel: it.unitLabel,
        })),
      });
      return {
        supplierPartyId: g.supplierPartyId,
        supplierName: g.supplierName,
        supplierPhoneE164: g.supplierPhoneE164,
        estimatedOrderCostPaise,
        whatsappOrderMessage,
        items: g.items.sort((a, b) => (a.daysOfCover ?? 999) - (b.daysOfCover ?? 999)),
      };
    })
    .sort((a, b) => b.items.length - a.items.length || b.estimatedOrderCostPaise - a.estimatedOrderCostPaise);
}

export async function getPartiesAgingAnalytics(params: {
  db: D1Database;
  shop: ShopProfileDto;
  range: AnalyticsRange;
  month?: string;
  referenceDateIst?: string;
}): Promise<PartiesAgingAnalyticsDto> {
  const refDate = params.referenceDateIst ?? getCurrentIstDate();
  const win = resolveAnalyticsWindow(params.range, params.month, refDate);

  const [partiesRes, unpaidTxRes, periodCustRes] = await Promise.all([
    params.db
      .prepare(
        `SELECT id, full_label, phone_e164, preferred_locale, receivable_paise, payable_paise, next_due_date_ist, last_activity_at_ms
         FROM parties
         WHERE shop_id = ?1 AND is_archived = 0`
      )
      .bind(params.shop.id)
      .all<{
        id: string;
        full_label: string;
        phone_e164: string | null;
        preferred_locale: ShopProfileDto['preferredLocale'] | null;
        receivable_paise: number;
        payable_paise: number;
        next_due_date_ist: string | null;
        last_activity_at_ms: number;
      }>(),
    params.db
      .prepare(
        `SELECT party_id, business_date_ist, udhaar_balance_paise
         FROM transactions
         WHERE shop_id = ?1
           AND status = 'COMMITTED'
           AND udhaar_balance_paise > 0
           AND tx_type IN ('SALE_BILL', 'UDHAAR_GIVEN', 'JOB_CARD_INVOICE')
           AND party_id IS NOT NULL
         ORDER BY business_date_ist DESC, created_at_ms DESC`
      )
      .bind(params.shop.id)
      .all<{ party_id: string; business_date_ist: string; udhaar_balance_paise: number }>(),
    params.db
      .prepare(
        `SELECT party_id,
                SUM(total_amount_paise) AS period_sales_paise,
                SUM(cash_paid_paise + upi_paid_paise + advance_adjusted_paise) AS period_paid_paise
         FROM transactions
         WHERE shop_id = ?1
           AND status = 'COMMITTED'
           AND party_id IS NOT NULL
           AND business_date_ist >= ?2
           AND business_date_ist <= ?3
           AND tx_type IN ('SALE_BILL', 'UDHAAR_GIVEN', 'JOB_CARD_INVOICE')
         GROUP BY party_id
         ORDER BY period_sales_paise DESC
         LIMIT 10`
      )
      .bind(params.shop.id, win.fromDateIst, win.toDateIst)
      .all<{ party_id: string; period_sales_paise: number; period_paid_paise: number }>(),
  ]);

  const partyById = new Map((partiesRes.results ?? []).map((p) => [p.id, p]));
  const txsByParty = new Map<string, Array<{ business_date_ist: string; udhaar_balance_paise: number }>>();
  for (const row of unpaidTxRes.results ?? []) {
    const arr = txsByParty.get(row.party_id) ?? [];
    arr.push({ business_date_ist: row.business_date_ist, udhaar_balance_paise: row.udhaar_balance_paise });
    txsByParty.set(row.party_id, arr);
  }

  let fresh0To7DaysPaise = 0;
  let aging8To30DaysPaise = 0;
  let stuckOver30DaysPaise = 0;
  let stuckPartiesCount = 0;
  const overdueParties: PartiesAgingAnalyticsDto['oldestOverdueParties'] = [];

  for (const p of partiesRes.results ?? []) {
    if (p.receivable_paise <= 0) continue;
    let remaining = p.receivable_paise;
    let maxDays = 0;
    let hasStuck30 = false;

    for (const tx of txsByParty.get(p.id) ?? []) {
      if (remaining <= 0) break;
      const alloc = Math.min(remaining, tx.udhaar_balance_paise);
      remaining -= alloc;
      const ageDays = diffDaysIst(tx.business_date_ist, refDate);
      if (ageDays > maxDays) maxDays = ageDays;

      if (ageDays <= 7) fresh0To7DaysPaise += alloc;
      else if (ageDays <= 30) aging8To30DaysPaise += alloc;
      else {
        stuckOver30DaysPaise += alloc;
        hasStuck30 = true;
      }
    }

    // Any residual receivable (e.g., seeded balance without itemized tx) aged by last_activity_at_ms
    if (remaining > 0) {
      const ageDays = diffDaysIst(toIstDateString(p.last_activity_at_ms), refDate);
      if (ageDays > maxDays) maxDays = ageDays;
      if (ageDays <= 7) fresh0To7DaysPaise += remaining;
      else if (ageDays <= 30) aging8To30DaysPaise += remaining;
      else {
        stuckOver30DaysPaise += remaining;
        hasStuck30 = true;
      }
    }

    if (hasStuck30) stuckPartiesCount += 1;

    const upiUri = params.shop.upiVpa
      ? buildUpiUri({
          upiVpa: params.shop.upiVpa,
          payeeName: params.shop.upiPayeeName || params.shop.shopName,
          amountPaise: p.receivable_paise,
          note: 'Udhaar payment',
        })
      : undefined;

    overdueParties.push({
      partyId: p.id,
      fullLabel: p.full_label,
      phoneE164: p.phone_e164,
      receivablePaise: p.receivable_paise,
      oldestUnpaidDays: maxDays,
      whatsappReminderBody: buildWhatsAppUdhaarReminder({
        locale: p.preferred_locale ?? params.shop.preferredLocale,
        shopName: params.shop.shopName,
        partyName: p.full_label,
        receivablePaise: p.receivable_paise,
        dueDateIst: p.next_due_date_ist,
        upiUri,
      }),
    });
  }

  overdueParties.sort(
    (a, b) => b.oldestUnpaidDays - a.oldestUnpaidDays || b.receivablePaise - a.receivablePaise
  );

  const topCustomersBySales = (periodCustRes.results ?? [])
    .map((r) => {
      const p = partyById.get(r.party_id);
      if (!p) return null;
      const paidOnTimePct =
        r.period_sales_paise > 0
          ? Math.min(100, Math.round((r.period_paid_paise * 100) / r.period_sales_paise))
          : 100;
      return {
        partyId: p.id,
        fullLabel: p.full_label,
        periodSalesPaise: r.period_sales_paise,
        paidOnTimePct,
        currentReceivablePaise: p.receivable_paise,
      };
    })
    .filter((v): v is NonNullable<typeof v> => v !== null);

  const payableSuppliers = (partiesRes.results ?? [])
    .filter((p) => p.payable_paise > 0)
    .sort((a, b) => b.payable_paise - a.payable_paise)
    .map((p) => ({
      partyId: p.id,
      fullLabel: p.full_label,
      phoneE164: p.phone_e164,
      payablePaise: p.payable_paise,
    }));

  return {
    agingBuckets: {
      fresh0To7DaysPaise,
      aging8To30DaysPaise,
      stuckOver30DaysPaise,
      stuckPartiesCount,
    },
    oldestOverdueParties: overdueParties.slice(0, 10),
    topCustomersBySales,
    payableSummary: {
      totalPayablePaise: payableSuppliers.reduce((s, p) => s + p.payablePaise, 0),
      suppliersCount: payableSuppliers.length,
      suppliers: payableSuppliers.slice(0, 10),
    },
  };
}
