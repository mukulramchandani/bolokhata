// src/worker/domain/inventoryService.ts
// Progressive Auto-Catalog, Walk-and-Talk Stock Counts, Mandatory Owner Verify Stock-In & SKU Merge

import { generateUlid } from '@shared/ulid';
import { computeLineTotalPaise } from '@shared/currency';
import type {
  InventoryItemDto,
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
  gst_rate_bps: number;
  track_quantity: number;
  current_qty_milli: number;
  low_stock_threshold_milli: number;
  shelf_photo_r2_key: string | null;
  usage_frequency: number;
}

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
    gstRateBps: r.gst_rate_bps,
    trackQuantity: r.track_quantity === 1,
    currentQtyMilli: r.current_qty_milli,
    lowStockThresholdMilli: r.low_stock_threshold_milli,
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
    ? `SELECT id, canonical_name, normalized_key, phonetic_code, aliases_json, unit_label,
              selling_price_paise, last_purchase_price_paise, gst_rate_bps, track_quantity,
              current_qty_milli, low_stock_threshold_milli, shelf_photo_r2_key, usage_frequency
       FROM inventory_items
       WHERE shop_id = ?1 AND is_archived = 0 AND track_quantity = 1 AND current_qty_milli <= low_stock_threshold_milli
       ORDER BY current_qty_milli ASC LIMIT 80`
    : `SELECT id, canonical_name, normalized_key, phonetic_code, aliases_json, unit_label,
              selling_price_paise, last_purchase_price_paise, gst_rate_bps, track_quantity,
              current_qty_milli, low_stock_threshold_milli, shelf_photo_r2_key, usage_frequency
       FROM inventory_items
       WHERE shop_id = ?1 AND is_archived = 0
       ORDER BY usage_frequency DESC, updated_at_ms DESC LIMIT 80`;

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

export async function upsertWalkTalkStock(params: {
  db: D1Database;
  shopId: string;
  businessDateIst: string;
  voiceTurnId?: string | null;
  shelfPhotoR2Key?: string | null;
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
            matched.id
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
              shelf_photo_r2_key, usage_frequency, merged_into_item_id, is_archived,
              created_at_ms, updated_at_ms
            ) VALUES (?1, ?2, ?3, ?4, ?5, '[]', ?6, ?7, 0, NULL, 0, 1, ?8, 3000, ?9, 1, NULL, 0, ?10, ?10)`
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
            nowMs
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
    .prepare(
      `SELECT id, canonical_name, normalized_key, phonetic_code, aliases_json, unit_label,
              selling_price_paise, last_purchase_price_paise, gst_rate_bps, track_quantity,
              current_qty_milli, low_stock_threshold_milli, shelf_photo_r2_key, usage_frequency
       FROM inventory_items WHERE shop_id = ?1 AND id = ?2`
    )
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
    .prepare(
      `SELECT id, canonical_name, normalized_key, phonetic_code, aliases_json, unit_label,
              selling_price_paise, last_purchase_price_paise, gst_rate_bps, track_quantity,
              current_qty_milli, low_stock_threshold_milli, shelf_photo_r2_key, usage_frequency
       FROM inventory_items WHERE shop_id = ?1 AND id = ?2`
    )
    .bind(params.shopId, existing.id)
    .first<InvRow>();
  return mapInventoryRow(updated!);
}
