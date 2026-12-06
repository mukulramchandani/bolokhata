// src/worker/domain/inventoryService.ts
// Progressive Auto-Catalog, Walk-and-Talk Stock Counts, Mandatory Owner Verify Stock-In & SKU Merge

import { generateUlid } from '@shared/ulid';
import { computeLineTotalPaise } from '@shared/currency';
import type {
  InventoryItemDto,
  InventoryMovementDto,
  ShopProfileDto,
  StockStagingDto,
  StockStagingLineDto,
  TransactionCardDto,
} from '@shared/contracts';
import { computeIndicPhoneticCode, normalizeLookupKey, resolveInventorySku, type InventoryCandidate } from './guardrails';
import { commitTransaction, findOrCreateParty } from './ledgerService';
import { build7DayCostBackfillStatements, buildSkuMergeAnalyticsStatements } from './analyticsRollupService';

interface InvRow {
  id: string;
  canonical_name: string;
  normalized_key: string;
  phonetic_code: string;
  aliases_json: string;
  unit_label: string;
  selling_price_paise: number;
  last_purchase_price_paise: number;
  mrp_paise: number | null;
  gst_rate_bps: number;
  track_quantity: number;
  current_qty_milli: number;
  low_stock_threshold_milli: number;
  shelf_photo_r2_key: string | null;
  preferred_supplier_party_id: string | null;
  preferred_supplier_name: string | null;
  usage_frequency: number;
}

const INV_SELECT_SQL = `
  SELECT i.id, i.canonical_name, i.normalized_key, i.phonetic_code, i.aliases_json, i.unit_label,
         i.selling_price_paise, i.last_purchase_price_paise, i.mrp_paise, i.gst_rate_bps,
         i.track_quantity, i.current_qty_milli, i.low_stock_threshold_milli,
         i.shelf_photo_r2_key, i.preferred_supplier_party_id,
         p.full_label AS preferred_supplier_name, i.usage_frequency
  FROM inventory_items i
  LEFT JOIN parties p ON p.id = i.preferred_supplier_party_id AND p.shop_id = i.shop_id AND p.is_archived = 0
`;

interface StagingRow {
  id: string;
  status: 'PENDING_VERIFY' | 'APPROVED' | 'DISCARDED';
  supplier_party_id: string | null;
  supplier_name_raw: string | null;
  bill_date_ist: string;
  bill_photo_r2_key: string;
  extracted_lines_json: string;
  computed_subtotal_paise: number;
  extracted_tax_paise: number;
  computed_total_paise: number;
  printed_or_written_total_paise: number | null;
  math_mismatch_paise: number;
  suggested_payment_mode: 'CASH' | 'UPI' | 'UDHAAR';
  created_at_ms: number;
}

export function mapInventoryRow(r: InvRow): InventoryItemDto {
  return {
    id: r.id,
    canonicalName: r.canonical_name,
    normalizedKey: r.normalized_key,
    aliases: JSON.parse(r.aliases_json || '[]') as string[],
    unitLabel: r.unit_label,
    sellingPricePaise: r.selling_price_paise,
    lastPurchasePricePaise: r.last_purchase_price_paise,
    mrpPaise: r.mrp_paise ?? null,
    gstRateBps: r.gst_rate_bps,
    trackQuantity: r.track_quantity === 1,
    currentQtyMilli: r.current_qty_milli,
    lowStockThresholdMilli: r.low_stock_threshold_milli,
    preferredSupplierPartyId: r.preferred_supplier_party_id ?? null,
    preferredSupplierName: r.preferred_supplier_name ?? null,
    shelfPhotoUrl: r.shelf_photo_r2_key ? `/api/media/${r.shelf_photo_r2_key}` : null,
    usageFrequency: r.usage_frequency,
  };
}

export function mapStagingRow(r: StagingRow): StockStagingDto {
  return {
    id: r.id,
    status: r.status,
    supplierPartyId: r.supplier_party_id,
    supplierNameRaw: r.supplier_name_raw,
    billDateIst: r.bill_date_ist,
    billPhotoUrl: `/api/media/${r.bill_photo_r2_key}`,
    computedSubtotalPaise: r.computed_subtotal_paise,
    extractedTaxPaise: r.extracted_tax_paise,
    computedTotalPaise: r.computed_total_paise,
    printedOrWrittenTotalPaise: r.printed_or_written_total_paise,
    mathMismatchPaise: r.math_mismatch_paise,
    suggestedPaymentMode: r.suggested_payment_mode,
    lines: JSON.parse(r.extracted_lines_json || '[]') as StockStagingLineDto[],
    createdAtMs: r.created_at_ms,
  };
}

export async function listInventoryAndStaging(params: {
  db: D1Database;
  shopId: string;
  lowStockOnly?: boolean;
}): Promise<{ items: InventoryItemDto[]; pendingStaging: StockStagingDto[] }> {
  const sql = params.lowStockOnly
    ? `${INV_SELECT_SQL}
       WHERE i.shop_id = ?1 AND i.is_archived = 0 AND i.track_quantity = 1 AND i.current_qty_milli <= i.low_stock_threshold_milli
       ORDER BY i.current_qty_milli ASC LIMIT 250`
    : `${INV_SELECT_SQL}
       WHERE i.shop_id = ?1 AND i.is_archived = 0
       ORDER BY i.usage_frequency DESC, i.updated_at_ms DESC LIMIT 250`;

  const [invRes, stgRes] = await Promise.all([
    params.db.prepare(sql).bind(params.shopId).all<InvRow>(),
    params.db
      .prepare(
        `SELECT id, status, supplier_party_id, supplier_name_raw, bill_date_ist, bill_photo_r2_key,
                extracted_lines_json, computed_subtotal_paise, extracted_tax_paise,
                computed_total_paise, printed_or_written_total_paise, math_mismatch_paise,
                suggested_payment_mode, created_at_ms
         FROM stock_in_staging
         WHERE shop_id = ?1 AND status = 'PENDING_VERIFY'
         ORDER BY created_at_ms DESC LIMIT 20`
      )
      .bind(params.shopId)
      .all<StagingRow>(),
  ]);

  return {
    items: (invRes.results ?? []).map(mapInventoryRow),
    pendingStaging: (stgRes.results ?? []).map(mapStagingRow),
  };
}

export async function listInventoryItemsByIds(
  db: D1Database,
  shopId: string,
  itemIds: string[]
): Promise<InventoryItemDto[]> {
  const uniqueIds = Array.from(new Set(itemIds.filter(Boolean)));
  if (uniqueIds.length === 0) return [];
  const { items } = await listInventoryAndStaging({ db, shopId });
  const wanted = new Set(uniqueIds);
  return items.filter((it) => wanted.has(it.id));
}

export async function upsertWalkTalkStock(params: {
  db: D1Database;
  shopId: string;
  businessDateIst: string;
  voiceTurnId?: string | null;
  shelfPhotoR2Key?: string | null;
  preferredSupplierPartyId?: string | null;
  counts: Array<{
    itemName: string;
    qtyMilli: number;
    unitLabel: string;
    sellingPricePaise?: number;
  }>;
}): Promise<InventoryItemDto[]> {
  const nowMs = Date.now();
  const { items: existingItems } = await listInventoryAndStaging({ db: params.db, shopId: params.shopId });
  const invCandidates: InventoryCandidate[] = existingItems.map((it) => ({
    id: it.id,
    canonicalName: it.canonicalName,
    normalizedKey: it.normalizedKey,
    phoneticCode: computeIndicPhoneticCode(it.canonicalName),
    aliases: it.aliases,
    unitLabel: it.unitLabel,
    sellingPricePaise: it.sellingPricePaise,
    currentQtyMilli: it.currentQtyMilli,
  }));

  const statements: D1PreparedStatement[] = [];
  const touchedIds: string[] = [];

  for (const entry of params.counts) {
    const matched = resolveInventorySku(entry.itemName, invCandidates);
    if (matched) {
      const delta = entry.qtyMilli - matched.currentQtyMilli;
      matched.currentQtyMilli = entry.qtyMilli;
      touchedIds.push(matched.id);
      statements.push(
        params.db
          .prepare(
            `UPDATE inventory_items
             SET track_quantity = 1,
                 current_qty_milli = ?1,
                 selling_price_paise = CASE WHEN ?2 > 0 THEN ?2 ELSE selling_price_paise END,
                 shelf_photo_r2_key = COALESCE(?3, shelf_photo_r2_key),
                 preferred_supplier_party_id = COALESCE(?7, preferred_supplier_party_id),
                 usage_frequency = usage_frequency + 1,
                 updated_at_ms = ?4
             WHERE shop_id = ?5 AND id = ?6`
          )
          .bind(
            entry.qtyMilli,
            entry.sellingPricePaise ?? 0,
            params.shelfPhotoR2Key ?? null,
            nowMs,
            params.shopId,
            matched.id,
            params.preferredSupplierPartyId ?? null
          )
      );
      statements.push(
        params.db
          .prepare(
            `INSERT INTO inventory_movements (
              id, shop_id, inventory_item_id, movement_type, delta_qty_milli, qty_after_milli,
              unit_cost_or_price_paise, reference_type, reference_id, business_date_ist, created_at_ms
            ) VALUES (?1, ?2, ?3, 'WALK_TALK_SET_COUNT', ?4, ?5, ?6, 'VOICE_TURN', ?7, ?8, ?9)`
          )
          .bind(
            generateUlid(nowMs),
            params.shopId,
            matched.id,
            delta,
            entry.qtyMilli,
            entry.sellingPricePaise ?? null,
            params.voiceTurnId ?? null,
            params.businessDateIst,
            nowMs
          )
      );
    } else {
      const newId = generateUlid(nowMs);
      touchedIds.push(newId);
      const normKey = normalizeLookupKey(entry.itemName) || entry.itemName.toLowerCase();
      const phonetic = computeIndicPhoneticCode(entry.itemName) || 'SKU';
      invCandidates.push({
        id: newId,
        canonicalName: entry.itemName.trim(),
        normalizedKey: normKey,
        phoneticCode: phonetic,
        aliases: [],
        unitLabel: entry.unitLabel,
        sellingPricePaise: entry.sellingPricePaise ?? 0,
        currentQtyMilli: entry.qtyMilli,
      });

      statements.push(
        params.db
          .prepare(
            `INSERT INTO inventory_items (
              id, shop_id, canonical_name, normalized_key, phonetic_code, aliases_json,
              unit_label, selling_price_paise, last_purchase_price_paise, mrp_paise,
              gst_rate_bps, track_quantity, current_qty_milli, low_stock_threshold_milli,
              shelf_photo_r2_key, preferred_supplier_party_id, usage_frequency, merged_into_item_id, is_archived,
              created_at_ms, updated_at_ms
            ) VALUES (?1, ?2, ?3, ?4, ?5, '[]', ?6, ?7, 0, NULL, 0, 1, ?8, 3000, ?9, ?11, 1, NULL, 0, ?10, ?10)`
          )
          .bind(
            newId,
            params.shopId,
            entry.itemName.trim(),
            normKey,
            phonetic,
            entry.unitLabel,
            entry.sellingPricePaise ?? 0,
            entry.qtyMilli,
            params.shelfPhotoR2Key ?? null,
            nowMs,
            params.preferredSupplierPartyId ?? null
          )
      );
      statements.push(
        params.db
          .prepare(
            `INSERT INTO inventory_movements (
              id, shop_id, inventory_item_id, movement_type, delta_qty_milli, qty_after_milli,
              unit_cost_or_price_paise, reference_type, reference_id, business_date_ist, created_at_ms
            ) VALUES (?1, ?2, ?3, 'WALK_TALK_SET_COUNT', ?4, ?4, ?5, 'VOICE_TURN', ?6, ?7, ?8)`
          )
          .bind(
            generateUlid(nowMs),
            params.shopId,
            newId,
            entry.qtyMilli,
            entry.sellingPricePaise ?? null,
            params.voiceTurnId ?? null,
            params.businessDateIst,
            nowMs
          )
      );
    }
  }

  if (statements.length > 0) {
    await params.db.batch(statements);
  }
  const refreshed = await listInventoryAndStaging({ db: params.db, shopId: params.shopId });
  return refreshed.items.filter((it) => touchedIds.includes(it.id));
}

export async function createStockInStaging(params: {
  db: D1Database;
  shopId: string;
  idempotencyKey: string;
  supplierPartyId?: string | null;
  supplierNameRaw?: string | null;
  supplierInvoiceNo?: string | null;
  billDateIst: string;
  billPhotoR2Key: string;
  voiceContextTranscript?: string | null;
  lines: StockStagingLineDto[];
  computedSubtotalPaise: number;
  extractedTaxPaise: number;
  computedTotalPaise: number;
  printedOrWrittenTotalPaise: number | null;
  mathMismatchPaise: number;
  suggestedPaymentMode: 'CASH' | 'UPI' | 'UDHAAR';
}): Promise<StockStagingDto> {
  const existing = await params.db
    .prepare(
      `SELECT id, status, supplier_party_id, supplier_name_raw, bill_date_ist, bill_photo_r2_key,
              extracted_lines_json, computed_subtotal_paise, extracted_tax_paise,
              computed_total_paise, printed_or_written_total_paise, math_mismatch_paise,
              suggested_payment_mode, created_at_ms
       FROM stock_in_staging
       WHERE shop_id = ?1 AND idempotency_key = ?2 LIMIT 1`
    )
    .bind(params.shopId, params.idempotencyKey)
    .first<StagingRow>();
  if (existing) return mapStagingRow(existing);

  const nowMs = Date.now();
  const id = generateUlid(nowMs);
  await params.db
    .prepare(
      `INSERT INTO stock_in_staging (
        id, shop_id, idempotency_key, status, supplier_party_id, supplier_name_raw,
        supplier_invoice_no, bill_date_ist, bill_photo_r2_key, voice_context_transcript,
        extracted_lines_json, computed_subtotal_paise, extracted_tax_paise,
        computed_total_paise, printed_or_written_total_paise, math_mismatch_paise,
        suggested_payment_mode, approved_transaction_id, approved_at_ms, created_at_ms, updated_at_ms
      ) VALUES (
        ?1, ?2, ?3, 'PENDING_VERIFY', ?4, ?5,
        ?6, ?7, ?8, ?9,
        ?10, ?11, ?12,
        ?13, ?14, ?15,
        ?16, NULL, NULL, ?17, ?17
      )`
    )
    .bind(
      id,
      params.shopId,
      params.idempotencyKey,
      params.supplierPartyId ?? null,
      params.supplierNameRaw ?? null,
      params.supplierInvoiceNo ?? null,
      params.billDateIst,
      params.billPhotoR2Key,
      params.voiceContextTranscript ?? null,
      JSON.stringify(params.lines),
      params.computedSubtotalPaise,
      params.extractedTaxPaise,
      params.computedTotalPaise,
      params.printedOrWrittenTotalPaise,
      params.mathMismatchPaise,
      params.suggestedPaymentMode,
      nowMs
    )
    .run();

  const row = await params.db
    .prepare(
      `SELECT id, status, supplier_party_id, supplier_name_raw, bill_date_ist, bill_photo_r2_key,
              extracted_lines_json, computed_subtotal_paise, extracted_tax_paise,
              computed_total_paise, printed_or_written_total_paise, math_mismatch_paise,
              suggested_payment_mode, created_at_ms
       FROM stock_in_staging WHERE shop_id = ?1 AND id = ?2`
    )
    .bind(params.shopId, id)
    .first<StagingRow>();
  return mapStagingRow(row!);
}

export async function approveStockInStaging(params: {
  db: D1Database;
  shop: ShopProfileDto & { nextInvoiceSeq: number };
  sessionId: string;
  stagingId: string;
  idempotencyKey: string;
  businessDateIst: string;
  supplierPartyId?: string | null;
  supplierName?: string;
  lines: Array<{
    inventoryItemId?: string | null;
    itemName: string;
    qtyMilli: number;
    unitLabel: string;
    purchaseUnitPricePaise: number;
    sellingUnitPricePaise?: number;
  }>;
  paymentMode: 'CASH' | 'UPI' | 'UDHAAR';
  finalTotalPaise: number;
}): Promise<{ staging: StockStagingDto; transaction: TransactionCardDto }> {
  const staging = await params.db
    .prepare(
      `SELECT id, status, supplier_party_id, supplier_name_raw, bill_date_ist, bill_photo_r2_key,
              extracted_lines_json, computed_subtotal_paise, extracted_tax_paise,
              computed_total_paise, printed_or_written_total_paise, math_mismatch_paise,
              suggested_payment_mode, approved_transaction_id, created_at_ms
       FROM stock_in_staging
       WHERE shop_id = ?1 AND id = ?2 LIMIT 1`
    )
    .bind(params.shop.id, params.stagingId)
    .first<StagingRow & { approved_transaction_id: string | null }>();

  if (!staging) throw new Error('ENTITY_NOT_FOUND');

  // Resolve or create supplier party
  let supplierId = params.supplierPartyId ?? staging.supplier_party_id;
  let supplierName = params.supplierName ?? staging.supplier_name_raw ?? 'Supplier';
  if (!supplierId && supplierName) {
    const sup = await findOrCreateParty({
      db: params.db,
      shopId: params.shop.id,
      displayName: supplierName,
      partyType: 'SUPPLIER',
    });
    supplierId = sup.id;
    supplierName = sup.fullLabel;
  }

  // Commit SUPPLIER_PURCHASE transaction first (skips sale deduction; stock-in adds below!)
  const { transaction } = await commitTransaction(params.db, {
    shop: params.shop,
    sessionId: params.sessionId,
    idempotencyKey: params.idempotencyKey,
    txType: 'SUPPLIER_PURCHASE',
    sourceChannel: 'SNAP_TO_KHATA',
    businessDateIst: params.businessDateIst,
    partyId: supplierId,
    partyName: supplierName,
    items: params.lines.map((l) => ({
      inventoryItemId: l.inventoryItemId,
      itemName: l.itemName,
      qtyMilli: l.qtyMilli,
      unitLabel: l.unitLabel,
      unitPricePaise: l.purchaseUnitPricePaise,
    })),
    totalAmountPaise: params.finalTotalPaise,
    paymentLegs: [{ paymentMode: params.paymentMode, amountPaise: params.finalTotalPaise }],
    stockStagingId: staging.id,
    proofPhotoR2Key: staging.bill_photo_r2_key,
    skipStockDeduction: true,
  });

  if (staging.status === 'APPROVED') {
    return { staging: mapStagingRow(staging), transaction };
  }

  const nowMs = Date.now();
  const { items: existingItems } = await listInventoryAndStaging({ db: params.db, shopId: params.shop.id });
  const prevCostById = new Map(existingItems.map((it) => [it.id, it.lastPurchasePricePaise]));
  const invCandidates: InventoryCandidate[] = existingItems.map((it) => ({
    id: it.id,
    canonicalName: it.canonicalName,
    normalizedKey: it.normalizedKey,
    phoneticCode: computeIndicPhoneticCode(it.canonicalName),
    aliases: it.aliases,
    unitLabel: it.unitLabel,
    sellingPricePaise: it.sellingPricePaise,
    currentQtyMilli: it.currentQtyMilli,
  }));

  const statements: D1PreparedStatement[] = [];

  for (const line of params.lines) {
    const matched =
      (line.inventoryItemId ? invCandidates.find((c) => c.id === line.inventoryItemId) : null) ??
      resolveInventorySku(line.itemName, invCandidates);

    if (matched) {
      const nextQty = matched.currentQtyMilli + line.qtyMilli;
      matched.currentQtyMilli = nextQty;
      const prevCost = prevCostById.get(matched.id) ?? 0;
      statements.push(
        params.db
          .prepare(
            `UPDATE inventory_items
             SET track_quantity = 1,
                 current_qty_milli = current_qty_milli + ?1,
                 last_purchase_price_paise = ?2,
                 selling_price_paise = CASE WHEN ?3 > 0 THEN ?3 ELSE selling_price_paise END,
                 preferred_supplier_party_id = COALESCE(?7, preferred_supplier_party_id),
                 usage_frequency = usage_frequency + 1,
                 updated_at_ms = ?4
             WHERE shop_id = ?5 AND id = ?6`
          )
          .bind(
            line.qtyMilli,
            line.purchaseUnitPricePaise,
            line.sellingUnitPricePaise ?? 0,
            nowMs,
            params.shop.id,
            matched.id,
            supplierId ?? null
          )
      );
      if (prevCost <= 0 && line.purchaseUnitPricePaise > 0) {
        prevCostById.set(matched.id, line.purchaseUnitPricePaise);
        const backfillStmts = await build7DayCostBackfillStatements({
          db: params.db,
          shopId: params.shop.id,
          inventoryItemId: matched.id,
          purchaseUnitPricePaise: line.purchaseUnitPricePaise,
          referenceDateIst: params.businessDateIst,
          nowMs,
        });
        statements.push(...backfillStmts);
      }
      statements.push(
        params.db
          .prepare(
            `INSERT INTO inventory_movements (
              id, shop_id, inventory_item_id, movement_type, delta_qty_milli, qty_after_milli,
              unit_cost_or_price_paise, reference_type, reference_id, business_date_ist, created_at_ms
            ) VALUES (?1, ?2, ?3, 'VERIFIED_STOCK_IN', ?4, ?5, ?6, 'STOCK_STAGING', ?7, ?8, ?9)`
          )
          .bind(
            generateUlid(nowMs),
            params.shop.id,
            matched.id,
            line.qtyMilli,
            nextQty,
            line.purchaseUnitPricePaise,
            staging.id,
            params.businessDateIst,
            nowMs
          )
      );
    } else {
      const newId = generateUlid(nowMs);
      const normKey = normalizeLookupKey(line.itemName) || line.itemName.toLowerCase();
      const phonetic = computeIndicPhoneticCode(line.itemName) || 'SKU';
      statements.push(
        params.db
          .prepare(
            `INSERT INTO inventory_items (
              id, shop_id, canonical_name, normalized_key, phonetic_code, aliases_json,
              unit_label, selling_price_paise, last_purchase_price_paise, mrp_paise,
              gst_rate_bps, track_quantity, current_qty_milli, low_stock_threshold_milli,
              shelf_photo_r2_key, preferred_supplier_party_id, usage_frequency, merged_into_item_id, is_archived,
              created_at_ms, updated_at_ms
            ) VALUES (?1, ?2, ?3, ?4, ?5, '[]', ?6, ?7, ?8, NULL, 0, 1, ?9, 3000, NULL, ?11, 1, NULL, 0, ?10, ?10)`
          )
          .bind(
            newId,
            params.shop.id,
            line.itemName.trim(),
            normKey,
            phonetic,
            line.unitLabel,
            line.sellingUnitPricePaise ?? Math.round(line.purchaseUnitPricePaise * 1.15),
            line.purchaseUnitPricePaise,
            line.qtyMilli,
            nowMs,
            supplierId ?? null
          )
      );
      statements.push(
        params.db
          .prepare(
            `INSERT INTO inventory_movements (
              id, shop_id, inventory_item_id, movement_type, delta_qty_milli, qty_after_milli,
              unit_cost_or_price_paise, reference_type, reference_id, business_date_ist, created_at_ms
            ) VALUES (?1, ?2, ?3, 'VERIFIED_STOCK_IN', ?4, ?4, ?5, 'STOCK_STAGING', ?6, ?7, ?8)`
          )
          .bind(
            generateUlid(nowMs),
            params.shop.id,
            newId,
            line.qtyMilli,
            line.purchaseUnitPricePaise,
            staging.id,
            params.businessDateIst,
            nowMs
          )
      );
    }
  }

  const savedLines: StockStagingLineDto[] = params.lines.map((l) => ({
    itemName: l.itemName,
    matchedInventoryItemId: l.inventoryItemId ?? null,
    qtyMilli: l.qtyMilli,
    unitLabel: l.unitLabel,
    purchaseUnitPricePaise: l.purchaseUnitPricePaise,
    lineTotalPaise: computeLineTotalPaise(l.qtyMilli, l.purchaseUnitPricePaise),
  }));

  statements.push(
    params.db
      .prepare(
        `UPDATE stock_in_staging
         SET status = 'APPROVED',
             supplier_party_id = ?1,
             supplier_name_raw = ?2,
             extracted_lines_json = ?3,
             approved_transaction_id = ?4,
             approved_at_ms = ?5,
             updated_at_ms = ?5
         WHERE shop_id = ?6 AND id = ?7`
      )
      .bind(
        supplierId,
        supplierName,
        JSON.stringify(savedLines),
        transaction.id,
        nowMs,
        params.shop.id,
        staging.id
      )
  );

  statements.push(
    params.db
      .prepare(
        `INSERT INTO audit_logs (
          id, shop_id, actor_session_id, action_type, entity_type, entity_id,
          before_snapshot_json, after_snapshot_json, created_at_ms
        ) VALUES (?1, ?2, ?3, 'STOCK_IN_APPROVED', 'STOCK_STAGING', ?4, NULL, ?5, ?6)`
      )
      .bind(
        generateUlid(nowMs),
        params.shop.id,
        params.sessionId,
        staging.id,
        JSON.stringify({ transactionId: transaction.id, finalTotalPaise: params.finalTotalPaise, lineCount: params.lines.length }),
        nowMs
      )
  );

  await params.db.batch(statements);

  const updatedRow = await params.db
    .prepare(
      `SELECT id, status, supplier_party_id, supplier_name_raw, bill_date_ist, bill_photo_r2_key,
              extracted_lines_json, computed_subtotal_paise, extracted_tax_paise,
              computed_total_paise, printed_or_written_total_paise, math_mismatch_paise,
              suggested_payment_mode, created_at_ms
       FROM stock_in_staging WHERE shop_id = ?1 AND id = ?2`
    )
    .bind(params.shop.id, staging.id)
    .first<StagingRow>();

  return { staging: mapStagingRow(updatedRow!), transaction };
}

export async function mergeInventorySkus(params: {
  db: D1Database;
  shopId: string;
  sessionId: string;
  sourceItemId: string;
  targetItemId: string;
  businessDateIst: string;
}): Promise<InventoryItemDto> {
  if (params.sourceItemId === params.targetItemId) {
    throw new Error('VALIDATION_ERROR: Cannot merge item into itself');
  }
  const [src, tgt] = await Promise.all([
    params.db
      .prepare(
        `SELECT id, canonical_name, aliases_json, current_qty_milli, track_quantity, usage_frequency,
                last_purchase_price_paise, last_sold_at_ms, last_sold_date_ist, preferred_supplier_party_id
         FROM inventory_items WHERE shop_id = ?1 AND id = ?2 AND is_archived = 0`
      )
      .bind(params.shopId, params.sourceItemId)
      .first<{
        id: string;
        canonical_name: string;
        aliases_json: string;
        current_qty_milli: number;
        track_quantity: number;
        usage_frequency: number;
        last_purchase_price_paise: number;
        last_sold_at_ms: number | null;
        last_sold_date_ist: string | null;
        preferred_supplier_party_id: string | null;
      }>(),
    params.db
      .prepare(
        `SELECT id, canonical_name, aliases_json, current_qty_milli, track_quantity, usage_frequency,
                last_purchase_price_paise, last_sold_at_ms, last_sold_date_ist, preferred_supplier_party_id
         FROM inventory_items WHERE shop_id = ?1 AND id = ?2 AND is_archived = 0`
      )
      .bind(params.shopId, params.targetItemId)
      .first<{
        id: string;
        canonical_name: string;
        aliases_json: string;
        current_qty_milli: number;
        track_quantity: number;
        usage_frequency: number;
        last_purchase_price_paise: number;
        last_sold_at_ms: number | null;
        last_sold_date_ist: string | null;
        preferred_supplier_party_id: string | null;
      }>(),
  ]);

  if (!src || !tgt) throw new Error('ENTITY_NOT_FOUND');

  const nowMs = Date.now();
  const srcAliases = JSON.parse(src.aliases_json || '[]') as string[];
  const tgtAliases = JSON.parse(tgt.aliases_json || '[]') as string[];
  const mergedAliases = Array.from(new Set([...tgtAliases, src.canonical_name, ...srcAliases])).slice(0, 30);
  const nextQty = tgt.current_qty_milli + src.current_qty_milli;
  const nextTrack = tgt.track_quantity === 1 || src.track_quantity === 1 ? 1 : 0;
  const nextLastSoldMs =
    (src.last_sold_at_ms ?? 0) > (tgt.last_sold_at_ms ?? 0) ? src.last_sold_at_ms : tgt.last_sold_at_ms;
  const nextLastSoldDate =
    (src.last_sold_at_ms ?? 0) > (tgt.last_sold_at_ms ?? 0)
      ? src.last_sold_date_ist
      : tgt.last_sold_date_ist;
  const nextSupplierId = tgt.preferred_supplier_party_id ?? src.preferred_supplier_party_id;
  const nextPurchasePrice =
    tgt.last_purchase_price_paise > 0 ? tgt.last_purchase_price_paise : src.last_purchase_price_paise;

  const mergeAnalyticsStmts = await buildSkuMergeAnalyticsStatements({
    db: params.db,
    shopId: params.shopId,
    sourceItemId: src.id,
    targetItemId: tgt.id,
    targetDisplayName: tgt.canonical_name,
    nowMs,
  });

  await params.db.batch([
    params.db
      .prepare(
        `UPDATE inventory_items
         SET aliases_json = ?1,
             current_qty_milli = ?2,
             track_quantity = ?3,
             usage_frequency = usage_frequency + ?4,
             last_purchase_price_paise = ?8,
             last_sold_at_ms = ?9,
             last_sold_date_ist = ?10,
             preferred_supplier_party_id = ?11,
             updated_at_ms = ?5
         WHERE shop_id = ?6 AND id = ?7`
      )
      .bind(
        JSON.stringify(mergedAliases),
        nextQty,
        nextTrack,
        src.usage_frequency,
        nowMs,
        params.shopId,
        tgt.id,
        nextPurchasePrice,
        nextLastSoldMs,
        nextLastSoldDate,
        nextSupplierId
      ),
    params.db
      .prepare(
        `UPDATE inventory_items
         SET is_archived = 1, merged_into_item_id = ?1, current_qty_milli = 0, updated_at_ms = ?2
         WHERE shop_id = ?3 AND id = ?4`
      )
      .bind(tgt.id, nowMs, params.shopId, src.id),
    params.db
      .prepare(
        `INSERT INTO inventory_movements (
          id, shop_id, inventory_item_id, movement_type, delta_qty_milli, qty_after_milli,
          unit_cost_or_price_paise, reference_type, reference_id, business_date_ist, created_at_ms
        ) VALUES (?1, ?2, ?3, 'MERGE_TRANSFER', ?4, ?5, NULL, 'MANUAL', ?6, ?7, ?8)`
      )
      .bind(
        generateUlid(nowMs),
        params.shopId,
        tgt.id,
        src.current_qty_milli,
        nextQty,
        src.id,
        params.businessDateIst,
        nowMs
      ),
    params.db
      .prepare(
        `INSERT INTO audit_logs (
          id, shop_id, actor_session_id, action_type, entity_type, entity_id,
          before_snapshot_json, after_snapshot_json, created_at_ms
        ) VALUES (?1, ?2, ?3, 'SKU_MERGED', 'INVENTORY_ITEM', ?4, ?5, ?6, ?7)`
      )
      .bind(
        generateUlid(nowMs),
        params.shopId,
        params.sessionId,
        tgt.id,
        JSON.stringify({ sourceId: src.id, sourceName: src.canonical_name }),
        JSON.stringify({ targetId: tgt.id, targetName: tgt.canonical_name, nextQty }),
        nowMs
      ),
    ...mergeAnalyticsStmts,
  ]);

  const row = await params.db
    .prepare(`${INV_SELECT_SQL} WHERE i.shop_id = ?1 AND i.id = ?2`)
    .bind(params.shopId, tgt.id)
    .first<InvRow>();
  return mapInventoryRow(row!);
}

export async function updateInventoryItemCost(params: {
  db: D1Database;
  shopId: string;
  sessionId: string;
  inventoryItemId: string;
  purchaseUnitPricePaise: number;
  sellingUnitPricePaise?: number;
  referenceDateIst: string;
}): Promise<InventoryItemDto> {
  const existing = await params.db
    .prepare(
      `SELECT id, last_purchase_price_paise, selling_price_paise
       FROM inventory_items
       WHERE shop_id = ?1 AND id = ?2 AND is_archived = 0
       LIMIT 1`
    )
    .bind(params.shopId, params.inventoryItemId)
    .first<{ id: string; last_purchase_price_paise: number; selling_price_paise: number }>();

  if (!existing) {
    throw new Error('ENTITY_NOT_FOUND');
  }

  const nowMs = Date.now();
  const backfillStmts = await build7DayCostBackfillStatements({
    db: params.db,
    shopId: params.shopId,
    inventoryItemId: existing.id,
    purchaseUnitPricePaise: params.purchaseUnitPricePaise,
    referenceDateIst: params.referenceDateIst,
    nowMs,
  });

  await params.db.batch([
    params.db
      .prepare(
        `UPDATE inventory_items
         SET last_purchase_price_paise = ?1,
             selling_price_paise = CASE WHEN ?2 > 0 THEN ?2 ELSE selling_price_paise END,
             updated_at_ms = ?3
         WHERE shop_id = ?4 AND id = ?5`
      )
      .bind(
        params.purchaseUnitPricePaise,
        params.sellingUnitPricePaise ?? 0,
        nowMs,
        params.shopId,
        existing.id
      ),
    params.db
      .prepare(
        `INSERT INTO audit_logs (
          id, shop_id, actor_session_id, action_type, entity_type, entity_id,
          before_snapshot_json, after_snapshot_json, created_at_ms
        ) VALUES (?1, ?2, ?3, 'STOCK_IN_APPROVED', 'INVENTORY_ITEM', ?4, ?5, ?6, ?7)`
      )
      .bind(
        generateUlid(nowMs),
        params.shopId,
        params.sessionId,
        existing.id,
        JSON.stringify({ lastPurchasePricePaise: existing.last_purchase_price_paise }),
        JSON.stringify({
          event: 'SKU_COST_UPDATED',
          lastPurchasePricePaise: params.purchaseUnitPricePaise,
        }),
        nowMs
      ),
    ...backfillStmts,
  ]);

  const updated = await params.db
    .prepare(`${INV_SELECT_SQL} WHERE i.shop_id = ?1 AND i.id = ?2`)
    .bind(params.shopId, existing.id)
    .first<InvRow>();
  return mapInventoryRow(updated!);
}

async function resolveSupplierIdForSku(params: {
  db: D1Database;
  shopId: string;
  preferredSupplierPartyId?: string | null;
  supplierName?: string | null;
}): Promise<string | null | undefined> {
  if (params.preferredSupplierPartyId !== undefined && params.preferredSupplierPartyId !== null) {
    return params.preferredSupplierPartyId;
  }
  if (params.supplierName !== undefined) {
    const clean = (params.supplierName ?? '').trim();
    if (!clean) return null;
    const sup = await findOrCreateParty({
      db: params.db,
      shopId: params.shopId,
      displayName: clean,
      partyType: 'SUPPLIER',
    });
    return sup.id;
  }
  if (params.preferredSupplierPartyId === null) return null;
  return undefined;
}

export async function createInventoryItem(params: {
  db: D1Database;
  shopId: string;
  sessionId: string;
  businessDateIst: string;
  input: {
    canonicalName: string;
    unitLabel: string;
    sellingPricePaise: number;
    lastPurchasePricePaise: number;
    mrpPaise?: number | null;
    gstRateBps: number;
    trackQuantity: boolean;
    currentQtyMilli: number;
    lowStockThresholdMilli: number;
    preferredSupplierPartyId?: string | null;
    supplierName?: string | null;
    aliases?: string[];
  };
}): Promise<InventoryItemDto> {
  const cleanName = params.input.canonicalName.trim();
  const normKey = normalizeLookupKey(cleanName) || cleanName.toLowerCase();
  const phonetic = computeIndicPhoneticCode(cleanName) || 'SKU';

  const dup = await params.db
    .prepare(
      `SELECT id FROM inventory_items WHERE shop_id = ?1 AND normalized_key = ?2 AND is_archived = 0 LIMIT 1`
    )
    .bind(params.shopId, normKey)
    .first<{ id: string }>();

  if (dup) {
    throw new Error('VALIDATION_ERROR: Yeh item pehle se Maal list mein hai — usse tap karke edit karein.');
  }

  const nowMs = Date.now();
  const newId = generateUlid(nowMs);
  const supplierId = await resolveSupplierIdForSku({
    db: params.db,
    shopId: params.shopId,
    preferredSupplierPartyId: params.input.preferredSupplierPartyId,
    supplierName: params.input.supplierName,
  });

  const cleanAliases = Array.from(
    new Set((params.input.aliases ?? []).map((a) => a.trim()).filter((a) => a && a.toLowerCase() !== cleanName.toLowerCase()))
  ).slice(0, 20);

  const stmts: D1PreparedStatement[] = [
    params.db
      .prepare(
        `INSERT INTO inventory_items (
          id, shop_id, canonical_name, normalized_key, phonetic_code, aliases_json,
          unit_label, selling_price_paise, last_purchase_price_paise, mrp_paise,
          gst_rate_bps, track_quantity, current_qty_milli, low_stock_threshold_milli,
          shelf_photo_r2_key, preferred_supplier_party_id, usage_frequency, merged_into_item_id, is_archived,
          created_at_ms, updated_at_ms
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, NULL, ?15, 1, NULL, 0, ?16, ?16)`
      )
      .bind(
        newId,
        params.shopId,
        cleanName,
        normKey,
        phonetic,
        JSON.stringify(cleanAliases),
        params.input.unitLabel.trim() || 'pcs',
        params.input.sellingPricePaise,
        params.input.lastPurchasePricePaise,
        params.input.mrpPaise ?? null,
        params.input.gstRateBps,
        params.input.trackQuantity ? 1 : 0,
        params.input.currentQtyMilli,
        params.input.lowStockThresholdMilli,
        supplierId ?? null,
        nowMs
      ),
    params.db
      .prepare(
        `INSERT INTO audit_logs (
          id, shop_id, actor_session_id, action_type, entity_type, entity_id,
          before_snapshot_json, after_snapshot_json, created_at_ms
        ) VALUES (?1, ?2, ?3, 'STOCK_IN_APPROVED', 'INVENTORY_ITEM', ?4, NULL, ?5, ?6)`
      )
      .bind(
        generateUlid(nowMs),
        params.shopId,
        params.sessionId,
        newId,
        JSON.stringify({
          event: 'SKU_CREATED',
          canonicalName: cleanName,
          currentQtyMilli: params.input.currentQtyMilli,
          sellingPricePaise: params.input.sellingPricePaise,
          lastPurchasePricePaise: params.input.lastPurchasePricePaise,
        }),
        nowMs
      ),
  ];

  if (params.input.trackQuantity && params.input.currentQtyMilli !== 0) {
    stmts.push(
      params.db
        .prepare(
          `INSERT INTO inventory_movements (
            id, shop_id, inventory_item_id, movement_type, delta_qty_milli, qty_after_milli,
            unit_cost_or_price_paise, reference_type, reference_id, business_date_ist, created_at_ms
          ) VALUES (?1, ?2, ?3, 'MANUAL_ADJUSTMENT', ?4, ?4, ?5, 'MANUAL', ?3, ?6, ?7)`
        )
        .bind(
          generateUlid(nowMs),
          params.shopId,
          newId,
          params.input.currentQtyMilli,
          params.input.lastPurchasePricePaise > 0
            ? params.input.lastPurchasePricePaise
            : params.input.sellingPricePaise,
          params.businessDateIst,
          nowMs
        )
    );
  }

  await params.db.batch(stmts);
  const created = await params.db
    .prepare(`${INV_SELECT_SQL} WHERE i.shop_id = ?1 AND i.id = ?2`)
    .bind(params.shopId, newId)
    .first<InvRow>();
  return mapInventoryRow(created!);
}

export async function updateInventoryItem(params: {
  db: D1Database;
  shopId: string;
  sessionId: string;
  inventoryItemId: string;
  businessDateIst: string;
  patch: {
    canonicalName?: string;
    unitLabel?: string;
    sellingPricePaise?: number;
    lastPurchasePricePaise?: number;
    mrpPaise?: number | null;
    gstRateBps?: number;
    trackQuantity?: boolean;
    currentQtyMilli?: number;
    lowStockThresholdMilli?: number;
    preferredSupplierPartyId?: string | null;
    supplierName?: string | null;
    aliases?: string[];
  };
}): Promise<InventoryItemDto> {
  const existing = await params.db
    .prepare(
      `SELECT id, canonical_name, normalized_key, phonetic_code, aliases_json, unit_label,
              selling_price_paise, last_purchase_price_paise, mrp_paise, gst_rate_bps,
              track_quantity, current_qty_milli, low_stock_threshold_milli,
              preferred_supplier_party_id
       FROM inventory_items
       WHERE shop_id = ?1 AND id = ?2 AND is_archived = 0
       LIMIT 1`
    )
    .bind(params.shopId, params.inventoryItemId)
    .first<{
      id: string;
      canonical_name: string;
      normalized_key: string;
      phonetic_code: string;
      aliases_json: string;
      unit_label: string;
      selling_price_paise: number;
      last_purchase_price_paise: number;
      mrp_paise: number | null;
      gst_rate_bps: number;
      track_quantity: number;
      current_qty_milli: number;
      low_stock_threshold_milli: number;
      preferred_supplier_party_id: string | null;
    }>();

  if (!existing) throw new Error('ENTITY_NOT_FOUND');

  const nowMs = Date.now();
  const nextName = params.patch.canonicalName ? params.patch.canonicalName.trim() : existing.canonical_name;
  const nextNorm = params.patch.canonicalName
    ? normalizeLookupKey(nextName) || nextName.toLowerCase()
    : existing.normalized_key;
  const nextPhonetic = params.patch.canonicalName
    ? computeIndicPhoneticCode(nextName) || 'SKU'
    : existing.phonetic_code;

  if (params.patch.canonicalName && nextNorm !== existing.normalized_key) {
    const dup = await params.db
      .prepare(
        `SELECT id FROM inventory_items WHERE shop_id = ?1 AND normalized_key = ?2 AND is_archived = 0 AND id != ?3 LIMIT 1`
      )
      .bind(params.shopId, nextNorm, existing.id)
      .first<{ id: string }>();
    if (dup) {
      throw new Error('VALIDATION_ERROR: Yeh item naam pehle se maujood hai.');
    }
  }

  const nextUnit = params.patch.unitLabel ? params.patch.unitLabel.trim() || 'pcs' : existing.unit_label;
  const nextSell = params.patch.sellingPricePaise ?? existing.selling_price_paise;
  const nextCost = params.patch.lastPurchasePricePaise ?? existing.last_purchase_price_paise;
  const nextMrp = params.patch.mrpPaise !== undefined ? params.patch.mrpPaise : existing.mrp_paise;
  const nextGst = params.patch.gstRateBps ?? existing.gst_rate_bps;
  const nextTrack =
    params.patch.trackQuantity !== undefined
      ? params.patch.trackQuantity
        ? 1
        : 0
      : existing.track_quantity;
  const nextQty = params.patch.currentQtyMilli ?? existing.current_qty_milli;
  const nextThreshold = params.patch.lowStockThresholdMilli ?? existing.low_stock_threshold_milli;
  const nextAliasesJson =
    params.patch.aliases !== undefined
      ? JSON.stringify(
          Array.from(
            new Set(
              params.patch.aliases
                .map((a) => a.trim())
                .filter((a) => a && a.toLowerCase() !== nextName.toLowerCase())
            )
          ).slice(0, 20)
        )
      : existing.aliases_json;

  const resolvedSup = await resolveSupplierIdForSku({
    db: params.db,
    shopId: params.shopId,
    preferredSupplierPartyId: params.patch.preferredSupplierPartyId,
    supplierName: params.patch.supplierName,
  });
  const nextSupplierId =
    resolvedSup !== undefined ? resolvedSup : existing.preferred_supplier_party_id;

  const stmts: D1PreparedStatement[] = [
    params.db
      .prepare(
        `UPDATE inventory_items
         SET canonical_name = ?1,
             normalized_key = ?2,
             phonetic_code = ?3,
             aliases_json = ?4,
             unit_label = ?5,
             selling_price_paise = ?6,
             last_purchase_price_paise = ?7,
             mrp_paise = ?8,
             gst_rate_bps = ?9,
             track_quantity = ?10,
             current_qty_milli = ?11,
             low_stock_threshold_milli = ?12,
             preferred_supplier_party_id = ?13,
             updated_at_ms = ?14
         WHERE shop_id = ?15 AND id = ?16`
      )
      .bind(
        nextName,
        nextNorm,
        nextPhonetic,
        nextAliasesJson,
        nextUnit,
        nextSell,
        nextCost,
        nextMrp,
        nextGst,
        nextTrack,
        nextQty,
        nextThreshold,
        nextSupplierId ?? null,
        nowMs,
        params.shopId,
        existing.id
      ),
    params.db
      .prepare(
        `INSERT INTO audit_logs (
          id, shop_id, actor_session_id, action_type, entity_type, entity_id,
          before_snapshot_json, after_snapshot_json, created_at_ms
        ) VALUES (?1, ?2, ?3, 'STOCK_IN_APPROVED', 'INVENTORY_ITEM', ?4, ?5, ?6, ?7)`
      )
      .bind(
        generateUlid(nowMs),
        params.shopId,
        params.sessionId,
        existing.id,
        JSON.stringify({
          canonicalName: existing.canonical_name,
          currentQtyMilli: existing.current_qty_milli,
          sellingPricePaise: existing.selling_price_paise,
          lastPurchasePricePaise: existing.last_purchase_price_paise,
        }),
        JSON.stringify({
          event: 'SKU_UPDATED',
          canonicalName: nextName,
          currentQtyMilli: nextQty,
          sellingPricePaise: nextSell,
          lastPurchasePricePaise: nextCost,
          preferredSupplierPartyId: nextSupplierId ?? null,
        }),
        nowMs
      ),
  ];

  const qtyDelta = nextQty - existing.current_qty_milli;
  if (qtyDelta !== 0) {
    stmts.push(
      params.db
        .prepare(
          `INSERT INTO inventory_movements (
            id, shop_id, inventory_item_id, movement_type, delta_qty_milli, qty_after_milli,
            unit_cost_or_price_paise, reference_type, reference_id, business_date_ist, created_at_ms
          ) VALUES (?1, ?2, ?3, 'MANUAL_ADJUSTMENT', ?4, ?5, ?6, 'MANUAL', ?3, ?7, ?8)`
        )
        .bind(
          generateUlid(nowMs),
          params.shopId,
          existing.id,
          qtyDelta,
          nextQty,
          nextCost > 0 ? nextCost : nextSell,
          params.businessDateIst,
          nowMs
        )
    );
  }

  if (nextCost > 0 && nextCost !== existing.last_purchase_price_paise) {
    const backfillStmts = await build7DayCostBackfillStatements({
      db: params.db,
      shopId: params.shopId,
      inventoryItemId: existing.id,
      purchaseUnitPricePaise: nextCost,
      referenceDateIst: params.businessDateIst,
      nowMs,
    });
    stmts.push(...backfillStmts);
  }

  await params.db.batch(stmts);
  const updated = await params.db
    .prepare(`${INV_SELECT_SQL} WHERE i.shop_id = ?1 AND i.id = ?2`)
    .bind(params.shopId, existing.id)
    .first<InvRow>();
  return mapInventoryRow(updated!);
}

export async function archiveInventoryItem(params: {
  db: D1Database;
  shopId: string;
  sessionId: string;
  inventoryItemId: string;
}): Promise<{ deletedId: string }> {
  const existing = await params.db
    .prepare(
      `SELECT id, canonical_name, current_qty_milli
       FROM inventory_items
       WHERE shop_id = ?1 AND id = ?2 AND is_archived = 0
       LIMIT 1`
    )
    .bind(params.shopId, params.inventoryItemId)
    .first<{ id: string; canonical_name: string; current_qty_milli: number }>();

  if (!existing) throw new Error('ENTITY_NOT_FOUND');

  const nowMs = Date.now();
  await params.db.batch([
    params.db
      .prepare(
        `UPDATE inventory_items SET is_archived = 1, updated_at_ms = ?1 WHERE shop_id = ?2 AND id = ?3`
      )
      .bind(nowMs, params.shopId, existing.id),
    params.db
      .prepare(
        `INSERT INTO audit_logs (
          id, shop_id, actor_session_id, action_type, entity_type, entity_id,
          before_snapshot_json, after_snapshot_json, created_at_ms
        ) VALUES (?1, ?2, ?3, 'STOCK_IN_APPROVED', 'INVENTORY_ITEM', ?4, ?5, ?6, ?7)`
      )
      .bind(
        generateUlid(nowMs),
        params.shopId,
        params.sessionId,
        existing.id,
        JSON.stringify({ canonicalName: existing.canonical_name, currentQtyMilli: existing.current_qty_milli }),
        JSON.stringify({ event: 'SKU_DELETED' }),
        nowMs
      ),
  ]);

  return { deletedId: existing.id };
}

export async function listInventoryMovements(params: {
  db: D1Database;
  shopId: string;
  inventoryItemId: string;
}): Promise<InventoryMovementDto[]> {
  const res = await params.db
    .prepare(
      `SELECT id, movement_type, delta_qty_milli, qty_after_milli,
              unit_cost_or_price_paise, reference_type, business_date_ist, created_at_ms
       FROM inventory_movements
       WHERE shop_id = ?1 AND inventory_item_id = ?2
       ORDER BY created_at_ms DESC
       LIMIT 12`
    )
    .bind(params.shopId, params.inventoryItemId)
    .all<{
      id: string;
      movement_type: string;
      delta_qty_milli: number;
      qty_after_milli: number;
      unit_cost_or_price_paise: number | null;
      reference_type: string | null;
      business_date_ist: string;
      created_at_ms: number;
    }>();

  return (res.results ?? []).map((r) => ({
    id: r.id,
    movementType: r.movement_type,
    deltaQtyMilli: r.delta_qty_milli,
    qtyAfterMilli: r.qty_after_milli,
    unitCostOrPricePaise: r.unit_cost_or_price_paise,
    referenceType: r.reference_type,
    businessDateIst: r.business_date_ist,
    createdAtMs: r.created_at_ms,
  }));
}
