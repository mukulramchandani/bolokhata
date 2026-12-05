// src/worker/domain/ledgerService.ts
// Transactional ledger commits, split-payment validation, GST split, party balance updates & 10s Undo

import { generateUlid } from '@shared/ulid';
import {
  computeHalfEvenGstSplit,
  computeLineTotalPaise,
  type GstRateBps,
  type SupplyType,
} from '@shared/currency';
import { getCurrentIstDate } from '@shared/istDate';
import type {
  PartySummaryDto,
  ShopProfileDto,
  SupportedLocale,
  TransactionCardDto,
  TransactionItemDto,
} from '@shared/contracts';
import { computeIndicPhoneticCode, normalizeLookupKey, resolveInventorySku, resolveShopParty, type InventoryCandidate, type PartyCandidate } from './guardrails';
import {
  buildCommitTransactionRollupStatements,
  buildPatchTransactionRollupStatements,
  buildUndoTransactionRollupStatements,
  computeLineCostSnapshot,
  type ItemKind,
  type UndoTxItemRow,
} from './analyticsRollupService';

interface PartyRow {
  id: string;
  party_type: 'CUSTOMER' | 'SUPPLIER' | 'BOTH';
  display_name: string;
  disambiguator_tag: string | null;
  full_label: string;
  normalized_name: string;
  phonetic_primary: string;
  phone_e164: string | null;
  preferred_locale: SupportedLocale | null;
  gstin: string | null;
  receivable_paise: number;
  payable_paise: number;
  next_due_date_ist: string | null;
  last_reminder_sent_at_ms: number | null;
  last_activity_at_ms: number;
}

export function mapPartyRow(r: PartyRow): PartySummaryDto {
  return {
    id: r.id,
    partyType: r.party_type,
    displayName: r.display_name,
    disambiguatorTag: r.disambiguator_tag,
    fullLabel: r.full_label,
    normalizedName: r.normalized_name,
    phoneE164: r.phone_e164,
    preferredLocale: r.preferred_locale,
    gstin: r.gstin,
    receivablePaise: r.receivable_paise,
    payablePaise: r.payable_paise,
    nextDueDateIst: r.next_due_date_ist,
    lastReminderSentAtMs: r.last_reminder_sent_at_ms,
    lastActivityAtMs: r.last_activity_at_ms,
  };
}

export async function listShopParties(db: D1Database, shopId: string): Promise<PartySummaryDto[]> {
  const res = await db
    .prepare(
      `SELECT id, party_type, display_name, disambiguator_tag, full_label, normalized_name,
              phonetic_primary, phone_e164, preferred_locale, gstin, receivable_paise,
              payable_paise, next_due_date_ist, last_reminder_sent_at_ms, last_activity_at_ms
       FROM parties
       WHERE shop_id = ?1 AND is_archived = 0
       ORDER BY last_activity_at_ms DESC`
    )
    .bind(shopId)
    .all<PartyRow>();
  return (res.results ?? []).map(mapPartyRow);
}

export async function findOrCreateParty(params: {
  db: D1Database;
  shopId: string;
  displayName: string;
  disambiguatorTag?: string | null;
  partyType?: 'CUSTOMER' | 'SUPPLIER' | 'BOTH';
  phoneE164?: string | null;
  preferredLocale?: SupportedLocale | null;
  gstin?: string | null;
}): Promise<PartySummaryDto> {
  const nowMs = Date.now();
  const parties = await listShopParties(params.db, params.shopId);

  // If phone is supplied and already belongs to a party in this shop, match that party directly
  if (params.phoneE164) {
    const byPhone = parties.find((p) => p.phoneE164 === params.phoneE164);
    if (byPhone) {
      if (params.partyType && byPhone.partyType !== params.partyType && byPhone.partyType !== 'BOTH') {
        await params.db
          .prepare(`UPDATE parties SET party_type = 'BOTH', updated_at_ms = ?1 WHERE shop_id = ?2 AND id = ?3`)
          .bind(nowMs, params.shopId, byPhone.id)
          .run();
        byPhone.partyType = 'BOTH';
      }
      return byPhone;
    }
  }

  const candidates: PartyCandidate[] = parties.map((p) => ({
    id: p.id,
    displayName: p.displayName,
    disambiguatorTag: p.disambiguatorTag,
    fullLabel: p.fullLabel,
    normalizedName: p.normalizedName,
    phoneticPrimary: computeIndicPhoneticCode(p.displayName),
    receivablePaise: p.receivablePaise,
    payablePaise: p.payablePaise,
  }));

  const resolved = resolveShopParty(params.displayName, params.disambiguatorTag ?? null, candidates);
  if (resolved.status === 'MATCHED_SINGLE') {
    const matched = parties.find((p) => p.id === resolved.party.id)!;
    const needsTypeUpgrade = Boolean(
      params.partyType && matched.partyType !== params.partyType && matched.partyType !== 'BOTH'
    );
    const needsPhoneAttach = Boolean(params.phoneE164 && !matched.phoneE164);
    if (needsTypeUpgrade || needsPhoneAttach) {
      const nextType = needsTypeUpgrade ? 'BOTH' : matched.partyType;
      const nextPhone = needsPhoneAttach ? params.phoneE164! : matched.phoneE164;
      await params.db
        .prepare(
          `UPDATE parties SET party_type = ?1, phone_e164 = ?2, updated_at_ms = ?3 WHERE shop_id = ?4 AND id = ?5`
        )
        .bind(nextType, nextPhone, nowMs, params.shopId, matched.id)
        .run();
      matched.partyType = nextType;
      matched.phoneE164 = nextPhone;
    }
    return matched;
  }

  const cleanName = params.displayName.trim();
  const tag = params.disambiguatorTag?.trim() || null;
  const fullLabel = tag ? `${cleanName} (${tag})` : cleanName;
  const norm = normalizeLookupKey(cleanName) || cleanName.toLowerCase();
  const phonetic = computeIndicPhoneticCode(cleanName) || 'PRT';
  const id = generateUlid(nowMs);
  const pType = params.partyType ?? 'CUSTOMER';

  await params.db
    .prepare(
      `INSERT INTO parties (
        id, shop_id, party_type, display_name, disambiguator_tag, full_label,
        normalized_name, phonetic_primary, search_aliases_json, phone_e164,
        preferred_locale, gstin, receivable_paise, payable_paise, next_due_date_ist,
        last_reminder_sent_at_ms, interaction_count, last_activity_at_ms, is_archived,
        created_at_ms, updated_at_ms
      ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, '[]', ?9, ?10, ?11, 0, 0, NULL, NULL, 1, ?12, 0, ?12, ?12)`
    )
    .bind(
      id,
      params.shopId,
      pType,
      cleanName,
      tag,
      fullLabel,
      norm,
      phonetic,
      params.phoneE164 ?? null,
      params.preferredLocale ?? null,
      params.gstin ?? null,
      nowMs
    )
    .run();

  return {
    id,
    partyType: pType,
    displayName: cleanName,
    disambiguatorTag: tag,
    fullLabel,
    normalizedName: norm,
    phoneE164: params.phoneE164 ?? null,
    preferredLocale: params.preferredLocale ?? null,
    gstin: params.gstin ?? null,
    receivablePaise: 0,
    payablePaise: 0,
    nextDueDateIst: null,
    lastReminderSentAtMs: null,
    lastActivityAtMs: nowMs,
  };
}

export async function updatePartyProfile(params: {
  db: D1Database;
  shopId: string;
  partyId: string;
  patch: {
    displayName?: string;
    disambiguatorTag?: string | null;
    partyType?: 'CUSTOMER' | 'SUPPLIER' | 'BOTH';
    phoneE164?: string | null;
    preferredLocale?: SupportedLocale | null;
    gstin?: string | null;
  };
}): Promise<PartySummaryDto> {
  const parties = await listShopParties(params.db, params.shopId);
  const existing = parties.find((p) => p.id === params.partyId);
  if (!existing) throw new Error('ENTITY_NOT_FOUND');

  const nextPhone = params.patch.phoneE164 !== undefined ? params.patch.phoneE164 : existing.phoneE164;
  if (nextPhone) {
    const conflict = parties.find((p) => p.id !== existing.id && p.phoneE164 === nextPhone);
    if (conflict) {
      throw new Error(`VALIDATION_ERROR: Mobile number pehle se ${conflict.fullLabel} par saved hai.`);
    }
  }

  const nextName = params.patch.displayName ? params.patch.displayName.trim() : existing.displayName;
  const nextTag =
    params.patch.disambiguatorTag !== undefined
      ? (params.patch.disambiguatorTag?.trim() || null)
      : existing.disambiguatorTag;
  const nextFullLabel = nextTag ? `${nextName} (${nextTag})` : nextName;
  const nextNorm = normalizeLookupKey(nextName) || nextName.toLowerCase();
  const nextPhonetic = computeIndicPhoneticCode(nextName) || 'PRT';
  const nextType = params.patch.partyType ?? existing.partyType;
  const nextLocale =
    params.patch.preferredLocale !== undefined ? params.patch.preferredLocale : existing.preferredLocale;
  const nextGstin = params.patch.gstin !== undefined ? params.patch.gstin : existing.gstin;
  const nowMs = Date.now();

  const statements: D1PreparedStatement[] = [
    params.db
      .prepare(
        `UPDATE parties
         SET party_type = ?1, display_name = ?2, disambiguator_tag = ?3, full_label = ?4,
             normalized_name = ?5, phonetic_primary = ?6, phone_e164 = ?7,
             preferred_locale = ?8, gstin = ?9, updated_at_ms = ?10
         WHERE shop_id = ?11 AND id = ?12`
      )
      .bind(
        nextType,
        nextName,
        nextTag,
        nextFullLabel,
        nextNorm,
        nextPhonetic,
        nextPhone ?? null,
        nextLocale ?? null,
        nextGstin ?? null,
        nowMs,
        params.shopId,
        existing.id
      ),
  ];

  if (nextFullLabel !== existing.fullLabel) {
    statements.push(
      params.db
        .prepare(
          `UPDATE transactions SET party_snapshot_name = ?1, updated_at_ms = ?2 WHERE shop_id = ?3 AND party_id = ?4`
        )
        .bind(nextFullLabel, nowMs, params.shopId, existing.id)
    );
  }

  await params.db.batch(statements);

  return {
    ...existing,
    partyType: nextType,
    displayName: nextName,
    disambiguatorTag: nextTag,
    fullLabel: nextFullLabel,
    normalizedName: nextNorm,
    phoneE164: nextPhone ?? null,
    preferredLocale: nextLocale ?? null,
    gstin: nextGstin ?? null,
    lastActivityAtMs: nowMs,
  };
}

export interface CommitTransactionInput {
  shop: ShopProfileDto & { nextInvoiceSeq: number };
  sessionId: string;
  idempotencyKey: string;
  txType:
    | 'SALE_BILL'
    | 'UDHAAR_GIVEN'
    | 'UDHAAR_RECEIVED'
    | 'SUPPLIER_PURCHASE'
    | 'SUPPLIER_PAID'
    | 'JOB_CARD_INVOICE';
  sourceChannel: 'VOICE' | 'SNAP_TO_KHATA' | 'PHOTO_PLUS_BOLO' | 'JOB_CARD' | 'MANUAL_UI';
  businessDateIst: string;
  partyId?: string | null;
  partyName?: string | null;
  partyGstin?: string | null;
  items: Array<{
    inventoryItemId?: string | null;
    itemName: string;
    qtyMilli: number;
    unitLabel: string;
    unitPricePaise: number;
    gstRateBps?: GstRateBps;
    itemKind?: ItemKind;
  }>;
  totalAmountPaise: number;
  discountPaise?: number;
  paymentLegs: Array<{
    paymentMode: 'CASH' | 'UPI' | 'UDHAAR' | 'ADVANCE_ADJUSTED';
    amountPaise: number;
    dueDateIst?: string | null;
  }>;
  isGstInvoice?: boolean;
  voiceTurnId?: string | null;
  jobCardId?: string | null;
  stockStagingId?: string | null;
  handwrittenTotalPaise?: number | null;
  mathMismatchPaise?: number;
  mathResolutionChoice?: 'EXACT_MATCH' | 'USED_COMPUTED' | 'USED_HANDWRITTEN' | 'MANUAL_OVERRIDE' | null;
  proofPhotoR2Key?: string | null;
  notes?: string | null;
  undoGraceMs?: number;
  skipStockDeduction?: boolean;
}

interface ExistingTxRow {
  id: string;
  tx_type: string;
  invoice_number: string | null;
  party_id: string | null;
  party_snapshot_name: string | null;
  source_channel: string;
  business_date_ist: string;
  is_gst_invoice: number;
  subtotal_paise: number;
  cgst_paise: number;
  sgst_paise: number;
  igst_paise: number;
  total_amount_paise: number;
  cash_paid_paise: number;
  upi_paid_paise: number;
  advance_adjusted_paise: number;
  udhaar_balance_paise: number;
  due_date_ist: string | null;
  proof_photo_r2_key: string | null;
  status: 'COMMITTED' | 'UNDONE' | 'VOIDED';
  undo_expires_at_ms: number;
  created_at_ms: number;
}

export async function getTransactionCardById(
  db: D1Database,
  shopId: string,
  txId: string
): Promise<TransactionCardDto | null> {
  const row = await db
    .prepare(
      `SELECT id, tx_type, invoice_number, party_id, party_snapshot_name, source_channel,
              business_date_ist, is_gst_invoice, subtotal_paise, cgst_paise, sgst_paise,
              igst_paise, total_amount_paise, cash_paid_paise, upi_paid_paise,
              advance_adjusted_paise, udhaar_balance_paise, due_date_ist, proof_photo_r2_key,
              status, undo_expires_at_ms, created_at_ms
       FROM transactions
       WHERE shop_id = ?1 AND id = ?2
       LIMIT 1`
    )
    .bind(shopId, txId)
    .first<ExistingTxRow>();
  if (!row) return null;

  const itemsRes = await db
    .prepare(
      `SELECT id, line_index, inventory_item_id, item_name, qty_milli, unit_label,
              unit_price_paise, gst_rate_bps, taxable_amount_paise, cgst_paise,
              sgst_paise, igst_paise, line_total_paise, item_kind,
              unit_cost_snapshot_paise, cost_known
       FROM transaction_items
       WHERE shop_id = ?1 AND transaction_id = ?2
       ORDER BY line_index ASC`
    )
    .bind(shopId, txId)
    .all<{
      id: string;
      line_index: number;
      inventory_item_id: string | null;
      item_name: string;
      qty_milli: number;
      unit_label: string;
      unit_price_paise: number;
      gst_rate_bps: number;
      taxable_amount_paise: number;
      cgst_paise: number;
      sgst_paise: number;
      igst_paise: number;
      line_total_paise: number;
      item_kind: ItemKind;
      unit_cost_snapshot_paise: number;
      cost_known: number;
    }>();

  const items: TransactionItemDto[] = (itemsRes.results ?? []).map((it) => ({
    id: it.id,
    lineIndex: it.line_index,
    inventoryItemId: it.inventory_item_id,
    itemName: it.item_name,
    qtyMilli: it.qty_milli,
    unitLabel: it.unit_label,
    unitPricePaise: it.unit_price_paise,
    gstRateBps: it.gst_rate_bps,
    taxableAmountPaise: it.taxable_amount_paise,
    cgstPaise: it.cgst_paise,
    sgstPaise: it.sgst_paise,
    igstPaise: it.igst_paise,
    lineTotalPaise: it.line_total_paise,
    itemKind: it.item_kind,
    unitCostSnapshotPaise: it.unit_cost_snapshot_paise,
    costKnown: it.cost_known === 1,
  }));

  const itemsSummary =
    items.length > 0
      ? items.map((i) => `${i.qtyMilli === 1000 ? '' : `${i.qtyMilli / 1000}x `}${i.itemName}`).join(', ')
      : row.tx_type.replace(/_/g, ' ');

  return {
    id: row.id,
    txType: row.tx_type,
    invoiceNumber: row.invoice_number,
    partyId: row.party_id,
    partyName: row.party_snapshot_name,
    sourceChannel: row.source_channel,
    businessDateIst: row.business_date_ist,
    isGstInvoice: row.is_gst_invoice === 1,
    subtotalPaise: row.subtotal_paise,
    cgstPaise: row.cgst_paise,
    sgstPaise: row.sgst_paise,
    igstPaise: row.igst_paise,
    totalAmountPaise: row.total_amount_paise,
    cashPaidPaise: row.cash_paid_paise,
    upiPaidPaise: row.upi_paid_paise,
    advanceAdjustedPaise: row.advance_adjusted_paise,
    udhaarBalancePaise: row.udhaar_balance_paise,
    dueDateIst: row.due_date_ist,
    proofPhotoUrl: row.proof_photo_r2_key ? `/api/media/${row.proof_photo_r2_key}` : null,
    itemsSummary,
    items,
    status: row.status,
    undoExpiresAtMs: row.undo_expires_at_ms,
    createdAtMs: row.created_at_ms,
  };
}

export async function commitTransaction(
  db: D1Database,
  input: CommitTransactionInput
): Promise<{ transaction: TransactionCardDto; deduplicated: boolean }> {
  // 1. Idempotency check
  const existing = await db
    .prepare(`SELECT id FROM transactions WHERE shop_id = ?1 AND idempotency_key = ?2 LIMIT 1`)
    .bind(input.shop.id, input.idempotencyKey)
    .first<{ id: string }>();

  if (existing) {
    const card = await getTransactionCardById(db, input.shop.id, existing.id);
    if (card) return { transaction: card, deduplicated: true };
  }

  const nowMs = Date.now();
  const txId = generateUlid(nowMs);
  const undoExpiresAtMs = nowMs + (input.undoGraceMs ?? 10_000);

  // Validate payment split sum === totalAmountPaise
  let cashPaidPaise = 0;
  let upiPaidPaise = 0;
  let advanceAdjustedPaise = 0;
  let udhaarBalancePaise = 0;
  let dueDateIst: string | null = null;

  for (const leg of input.paymentLegs) {
    if (leg.amountPaise <= 0) continue;
    if (leg.paymentMode === 'CASH') cashPaidPaise += leg.amountPaise;
    else if (leg.paymentMode === 'UPI') upiPaidPaise += leg.amountPaise;
    else if (leg.paymentMode === 'ADVANCE_ADJUSTED') advanceAdjustedPaise += leg.amountPaise;
    else if (leg.paymentMode === 'UDHAAR') {
      udhaarBalancePaise += leg.amountPaise;
      if (leg.dueDateIst) dueDateIst = leg.dueDateIst;
    }
  }

  const splitSum = cashPaidPaise + upiPaidPaise + advanceAdjustedPaise + udhaarBalancePaise;
  if (splitSum !== input.totalAmountPaise) {
    throw new Error(
      `SPLIT_SUM_MISMATCH: payment legs (${splitSum}) != total (${input.totalAmountPaise})`
    );
  }

  // Determine intra vs inter-state GST
  const isGst = input.isGstInvoice ?? input.shop.gstEnabled;
  const shopState = input.shop.gstin?.slice(0, 2) ?? input.shop.stateCode ?? null;
  const partyState = input.partyGstin?.slice(0, 2) ?? null;
  const supplyType: SupplyType =
    shopState && partyState && shopState !== partyState ? 'INTER_STATE' : 'INTRA_STATE';

  // Fetch shop inventory for auto-matching, cost snapshotting & stock deduction
  const invRes = await db
    .prepare(
      `SELECT id, canonical_name, normalized_key, phonetic_code, aliases_json, unit_label,
              selling_price_paise, last_purchase_price_paise, current_qty_milli, gst_rate_bps
       FROM inventory_items
       WHERE shop_id = ?1 AND is_archived = 0`
    )
    .bind(input.shop.id)
    .all<{
      id: string;
      canonical_name: string;
      normalized_key: string;
      phonetic_code: string;
      aliases_json: string;
      unit_label: string;
      selling_price_paise: number;
      last_purchase_price_paise: number;
      current_qty_milli: number;
      gst_rate_bps: GstRateBps;
    }>();

  const invCandidates: Array<InventoryCandidate & { gstRateBps: GstRateBps; lastPurchasePricePaise: number }> = (
    invRes.results ?? []
  ).map((r) => ({
    id: r.id,
    canonicalName: r.canonical_name,
    normalizedKey: r.normalized_key,
    phoneticCode: r.phonetic_code,
    aliases: JSON.parse(r.aliases_json || '[]') as string[],
    unitLabel: r.unit_label,
    sellingPricePaise: r.selling_price_paise,
    lastPurchasePricePaise: r.last_purchase_price_paise,
    currentQtyMilli: r.current_qty_milli,
    gstRateBps: r.gst_rate_bps,
  }));

  // Compute line items, cost snapshots & GST breakdown
  let subtotalPaise = 0;
  let totalCgstPaise = 0;
  let totalSgstPaise = 0;
  let totalIgstPaise = 0;
  const preparedItems: Array<{
    id: string;
    lineIndex: number;
    inventoryItemId: string | null;
    itemName: string;
    itemKind: ItemKind;
    qtyMilli: number;
    unitLabel: string;
    unitPricePaise: number;
    gstRateBps: GstRateBps;
    taxablePaise: number;
    cgstPaise: number;
    sgstPaise: number;
    igstPaise: number;
    lineTotalPaise: number;
    unitCostSnapshotPaise: number;
    costKnown: 0 | 1;
    lineCogsPaise: number;
    isNewAutoCatalog: boolean;
  }> = [];

  for (let idx = 0; idx < input.items.length; idx++) {
    const raw = input.items[idx]!;
    const itemKind: ItemKind = raw.itemKind ?? 'PRODUCT';
    const matchedInv =
      itemKind === 'LABOR_CHARGE'
        ? null
        : (raw.inventoryItemId ? invCandidates.find((c) => c.id === raw.inventoryItemId) : null) ??
          resolveInventorySku(raw.itemName, invCandidates);

    let invId = matchedInv?.id ?? null;
    let isNewAutoCatalog = false;
    if (!invId && itemKind !== 'LABOR_CHARGE' && (input.txType === 'SALE_BILL' || input.txType === 'SUPPLIER_PURCHASE')) {
      invId = generateUlid(nowMs);
      isNewAutoCatalog = true;
      invCandidates.push({
        id: invId,
        canonicalName: raw.itemName,
        normalizedKey: normalizeLookupKey(raw.itemName) || raw.itemName.toLowerCase(),
        phoneticCode: computeIndicPhoneticCode(raw.itemName) || 'SKU',
        aliases: [],
        unitLabel: raw.unitLabel,
        sellingPricePaise: raw.unitPricePaise,
        lastPurchasePricePaise: 0,
        currentQtyMilli: 0,
        gstRateBps: raw.gstRateBps ?? input.shop.defaultGstRateBps,
      });
    }

    const lineTaxable = computeLineTotalPaise(raw.qtyMilli, raw.unitPricePaise);
    const rateBps: GstRateBps = isGst
      ? (raw.gstRateBps ?? matchedInv?.gstRateBps ?? input.shop.defaultGstRateBps)
      : 0;
    const gst = computeHalfEvenGstSplit(lineTaxable, rateBps, supplyType);
    const lineTotal = lineTaxable + gst.totalTaxPaise;
    const costSnap = computeLineCostSnapshot({
      itemKind,
      lastPurchasePricePaise: matchedInv?.lastPurchasePricePaise ?? 0,
      qtyMilli: raw.qtyMilli,
    });

    subtotalPaise += lineTaxable;
    totalCgstPaise += gst.cgstPaise;
    totalSgstPaise += gst.sgstPaise;
    totalIgstPaise += gst.igstPaise;

    preparedItems.push({
      id: generateUlid(nowMs),
      lineIndex: idx,
      inventoryItemId: invId,
      itemName: raw.itemName,
      itemKind,
      qtyMilli: raw.qtyMilli,
      unitLabel: raw.unitLabel,
      unitPricePaise: raw.unitPricePaise,
      gstRateBps: rateBps,
      taxablePaise: lineTaxable,
      cgstPaise: gst.cgstPaise,
      sgstPaise: gst.sgstPaise,
      igstPaise: gst.igstPaise,
      lineTotalPaise: lineTotal,
      unitCostSnapshotPaise: costSnap.unitCostSnapshotPaise,
      costKnown: costSnap.costKnown,
      lineCogsPaise: costSnap.lineCogsPaise,
      isNewAutoCatalog,
    });
  }

  if (preparedItems.length === 0) {
    subtotalPaise = input.totalAmountPaise;
  }

  // Assign official invoice number for SALE_BILL & JOB_CARD_INVOICE
  const needsInvoiceNo = input.txType === 'SALE_BILL' || input.txType === 'JOB_CARD_INVOICE';
  let invoiceNumber: string | null = null;
  const statements: D1PreparedStatement[] = [];

  if (needsInvoiceNo) {
    const seqRow = await db
      .prepare(`SELECT next_invoice_seq FROM shops WHERE id = ?1`)
      .bind(input.shop.id)
      .first<{ next_invoice_seq: number }>();
    const seq = seqRow?.next_invoice_seq ?? input.shop.nextInvoiceSeq;
    const year = input.businessDateIst.slice(0, 4);
    invoiceNumber = `BK-${year}-${String(seq).padStart(4, '0')}`;
    statements.push(
      db
        .prepare(`UPDATE shops SET next_invoice_seq = next_invoice_seq + 1, updated_at_ms = ?1 WHERE id = ?2`)
        .bind(nowMs, input.shop.id)
    );
  }

  // Insert transaction
  statements.push(
    db
      .prepare(
        `INSERT INTO transactions (
          id, shop_id, idempotency_key, tx_type, invoice_number, party_id, party_snapshot_name,
          source_channel, voice_turn_id, job_card_id, stock_staging_id, business_date_ist,
          is_gst_invoice, supply_type, subtotal_paise, discount_paise, cgst_paise, sgst_paise,
          igst_paise, total_amount_paise, cash_paid_paise, upi_paid_paise, advance_adjusted_paise,
          udhaar_balance_paise, due_date_ist, handwritten_total_paise, math_mismatch_paise,
          math_resolution_choice, proof_photo_r2_key, notes, status, undo_expires_at_ms,
          undone_at_ms, created_at_ms, updated_at_ms
        ) VALUES (
          ?1, ?2, ?3, ?4, ?5, ?6, ?7,
          ?8, ?9, ?10, ?11, ?12,
          ?13, ?14, ?15, ?16, ?17, ?18,
          ?19, ?20, ?21, ?22, ?23,
          ?24, ?25, ?26, ?27,
          ?28, ?29, ?30, 'COMMITTED', ?31,
          NULL, ?32, ?32
        )`
      )
      .bind(
        txId,
        input.shop.id,
        input.idempotencyKey,
        input.txType,
        invoiceNumber,
        input.partyId ?? null,
        input.partyName ?? null,
        input.sourceChannel,
        input.voiceTurnId ?? null,
        input.jobCardId ?? null,
        input.stockStagingId ?? null,
        input.businessDateIst,
        isGst ? 1 : 0,
        supplyType,
        subtotalPaise,
        input.discountPaise ?? 0,
        totalCgstPaise,
        totalSgstPaise,
        totalIgstPaise,
        input.totalAmountPaise,
        cashPaidPaise,
        upiPaidPaise,
        advanceAdjustedPaise,
        udhaarBalancePaise,
        dueDateIst,
        input.handwrittenTotalPaise ?? null,
        input.mathMismatchPaise ?? 0,
        input.mathResolutionChoice ?? null,
        input.proofPhotoR2Key ?? null,
        input.notes ?? null,
        undoExpiresAtMs,
        nowMs
      )
  );

  // Insert normalized split payment legs
  for (const leg of input.paymentLegs) {
    if (leg.amountPaise <= 0) continue;
    let direction: 'INFLOW' | 'OUTFLOW' | 'CREDIT_EXTENDED' | 'PAYABLE_OWED' = 'INFLOW';
    if (input.txType === 'SUPPLIER_PURCHASE') {
      direction = leg.paymentMode === 'UDHAAR' ? 'PAYABLE_OWED' : 'OUTFLOW';
    } else if (input.txType === 'SUPPLIER_PAID') {
      direction = 'OUTFLOW';
    } else if (leg.paymentMode === 'UDHAAR') {
      direction = 'CREDIT_EXTENDED';
    }

    statements.push(
      db
        .prepare(
          `INSERT INTO transaction_payments (
            id, shop_id, transaction_id, payment_mode, direction, amount_paise,
            upi_reference_note, due_date_ist, business_date_ist, created_at_ms
          ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, ?7, ?8, ?9)`
        )
        .bind(
          generateUlid(nowMs),
          input.shop.id,
          txId,
          leg.paymentMode,
          direction,
          leg.amountPaise,
          leg.dueDateIst ?? null,
          input.businessDateIst,
          nowMs
        )
    );
  }

  // Insert line items + auto-catalog / stock deduction
  for (const item of preparedItems) {
    if (item.isNewAutoCatalog && item.inventoryItemId) {
      const normKey = normalizeLookupKey(item.itemName) || item.itemName.toLowerCase();
      const phonetic = computeIndicPhoneticCode(item.itemName) || 'SKU';
      statements.push(
        db
          .prepare(
            `INSERT INTO inventory_items (
              id, shop_id, canonical_name, normalized_key, phonetic_code, aliases_json,
              unit_label, selling_price_paise, last_purchase_price_paise, mrp_paise,
              gst_rate_bps, track_quantity, current_qty_milli, low_stock_threshold_milli,
              shelf_photo_r2_key, usage_frequency, merged_into_item_id, is_archived,
              created_at_ms, updated_at_ms
            ) VALUES (?1, ?2, ?3, ?4, ?5, '[]', ?6, ?7, 0, NULL, ?8, 0, 0, 3000, NULL, 1, NULL, 0, ?9, ?9)`
          )
          .bind(
            item.inventoryItemId,
            input.shop.id,
            item.itemName,
            normKey,
            phonetic,
            item.unitLabel,
            item.unitPricePaise,
            item.gstRateBps,
            nowMs
          )
      );
    } else if (item.inventoryItemId && !input.skipStockDeduction && input.txType === 'SALE_BILL') {
      const existingInv = invCandidates.find((c) => c.id === item.inventoryItemId);
      const nextQty = (existingInv?.currentQtyMilli ?? 0) - item.qtyMilli;
      statements.push(
        db
          .prepare(
            `UPDATE inventory_items
             SET current_qty_milli = current_qty_milli - ?1,
                 usage_frequency = usage_frequency + 1,
                 selling_price_paise = CASE WHEN ?2 > 0 THEN ?2 ELSE selling_price_paise END,
                 updated_at_ms = ?3
             WHERE shop_id = ?4 AND id = ?5`
          )
          .bind(item.qtyMilli, item.unitPricePaise, nowMs, input.shop.id, item.inventoryItemId)
      );
      statements.push(
        db
          .prepare(
            `INSERT INTO inventory_movements (
              id, shop_id, inventory_item_id, movement_type, delta_qty_milli, qty_after_milli,
              unit_cost_or_price_paise, reference_type, reference_id, business_date_ist, created_at_ms
            ) VALUES (?1, ?2, ?3, 'SALE_DEDUCTION', ?4, ?5, ?6, 'TRANSACTION', ?7, ?8, ?9)`
          )
          .bind(
            generateUlid(nowMs),
            input.shop.id,
            item.inventoryItemId,
            -item.qtyMilli,
            nextQty,
            item.unitPricePaise,
            txId,
            input.businessDateIst,
            nowMs
          )
      );
    }

    statements.push(
      db
        .prepare(
          `INSERT INTO transaction_items (
            id, shop_id, transaction_id, line_index, inventory_item_id, item_name,
            qty_milli, unit_label, unit_price_paise, gst_rate_bps, taxable_amount_paise,
            cgst_paise, sgst_paise, igst_paise, line_total_paise,
            item_kind, unit_cost_snapshot_paise, cost_known, created_at_ms
          ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19)`
        )
        .bind(
          item.id,
          input.shop.id,
          txId,
          item.lineIndex,
          item.inventoryItemId,
          item.itemName,
          item.qtyMilli,
          item.unitLabel,
          item.unitPricePaise,
          item.gstRateBps,
          item.taxablePaise,
          item.cgstPaise,
          item.sgstPaise,
          item.igstPaise,
          item.lineTotalPaise,
          item.itemKind,
          item.unitCostSnapshotPaise,
          item.costKnown,
          nowMs
        )
    );
  }

  // Update party receivable/payable balance atomically
  if (input.partyId) {
    if (
      (input.txType === 'SALE_BILL' || input.txType === 'UDHAAR_GIVEN' || input.txType === 'JOB_CARD_INVOICE') &&
      udhaarBalancePaise > 0
    ) {
      statements.push(
        db
          .prepare(
            `UPDATE parties
             SET receivable_paise = receivable_paise + ?1,
                 next_due_date_ist = CASE
                   WHEN ?2 IS NOT NULL AND (next_due_date_ist IS NULL OR ?2 < next_due_date_ist) THEN ?2
                   ELSE next_due_date_ist
                 END,
                 interaction_count = interaction_count + 1,
                 last_activity_at_ms = ?3,
                 updated_at_ms = ?3
             WHERE shop_id = ?4 AND id = ?5`
          )
          .bind(udhaarBalancePaise, dueDateIst, nowMs, input.shop.id, input.partyId)
      );
    } else if (input.txType === 'UDHAAR_RECEIVED') {
      const settledAmount = cashPaidPaise + upiPaidPaise;
      statements.push(
        db
          .prepare(
            `UPDATE parties
             SET receivable_paise = MAX(0, receivable_paise - ?1),
                 next_due_date_ist = CASE WHEN MAX(0, receivable_paise - ?1) = 0 THEN NULL ELSE next_due_date_ist END,
                 interaction_count = interaction_count + 1,
                 last_activity_at_ms = ?2,
                 updated_at_ms = ?2
             WHERE shop_id = ?3 AND id = ?4`
          )
          .bind(settledAmount, nowMs, input.shop.id, input.partyId)
      );
    } else if (input.txType === 'SUPPLIER_PURCHASE' && udhaarBalancePaise > 0) {
      statements.push(
        db
          .prepare(
            `UPDATE parties
             SET payable_paise = payable_paise + ?1,
                 interaction_count = interaction_count + 1,
                 last_activity_at_ms = ?2,
                 updated_at_ms = ?2
             WHERE shop_id = ?3 AND id = ?4`
          )
          .bind(udhaarBalancePaise, nowMs, input.shop.id, input.partyId)
      );
    } else if (input.txType === 'SUPPLIER_PAID') {
      const paidAmount = cashPaidPaise + upiPaidPaise;
      statements.push(
        db
          .prepare(
            `UPDATE parties
             SET payable_paise = MAX(0, payable_paise - ?1),
                 interaction_count = interaction_count + 1,
                 last_activity_at_ms = ?2,
                 updated_at_ms = ?2
             WHERE shop_id = ?3 AND id = ?4`
          )
          .bind(paidAmount, nowMs, input.shop.id, input.partyId)
      );
    } else {
      statements.push(
        db
          .prepare(
            `UPDATE parties
             SET interaction_count = interaction_count + 1,
                 last_activity_at_ms = ?1,
                 updated_at_ms = ?1
             WHERE shop_id = ?2 AND id = ?3`
          )
          .bind(nowMs, input.shop.id, input.partyId)
      );
    }
  }

  // Immutable audit log
  statements.push(
    db
      .prepare(
        `INSERT INTO audit_logs (
          id, shop_id, actor_session_id, action_type, entity_type, entity_id,
          before_snapshot_json, after_snapshot_json, created_at_ms
        ) VALUES (?1, ?2, ?3, 'TX_COMMITTED', 'TRANSACTION', ?4, NULL, ?5, ?6)`
      )
      .bind(
        generateUlid(nowMs),
        input.shop.id,
        input.sessionId,
        txId,
        JSON.stringify({
          txType: input.txType,
          totalAmountPaise: input.totalAmountPaise,
          cashPaidPaise,
          upiPaidPaise,
          udhaarBalancePaise,
        }),
        nowMs
      )
  );

  // Synchronous daily store & item analytics rollups
  statements.push(
    ...buildCommitTransactionRollupStatements({
      db,
      shopId: input.shop.id,
      businessDateIst: input.businessDateIst,
      txType: input.txType,
      totalAmountPaise: input.totalAmountPaise,
      netTaxPaise: totalCgstPaise + totalSgstPaise + totalIgstPaise,
      cashPaidPaise,
      upiPaidPaise,
      udhaarBalancePaise,
      discountPaise: input.discountPaise ?? 0,
      items: preparedItems,
      nowMs,
    })
  );

  await db.batch(statements);

  const created = await getTransactionCardById(db, input.shop.id, txId);
  if (!created) throw new Error('Transaction fetch failed after commit');
  return { transaction: created, deduplicated: false };
}

export async function undoTransaction(params: {
  db: D1Database;
  shopId: string;
  sessionId: string;
  transactionId: string;
  enforceWindow?: boolean;
}): Promise<{ undone: boolean; card: TransactionCardDto }> {
  const nowMs = Date.now();
  const tx = await params.db
    .prepare(
      `SELECT id, tx_type, party_id, total_amount_paise, discount_paise, cgst_paise, sgst_paise,
              igst_paise, cash_paid_paise, upi_paid_paise, udhaar_balance_paise,
              business_date_ist, status, undo_expires_at_ms, created_at_ms
       FROM transactions
       WHERE shop_id = ?1 AND id = ?2
       LIMIT 1`
    )
    .bind(params.shopId, params.transactionId)
    .first<{
      id: string;
      tx_type: string;
      party_id: string | null;
      total_amount_paise: number;
      discount_paise: number;
      cgst_paise: number;
      sgst_paise: number;
      igst_paise: number;
      cash_paid_paise: number;
      upi_paid_paise: number;
      udhaar_balance_paise: number;
      business_date_ist: string;
      status: 'COMMITTED' | 'UNDONE' | 'VOIDED';
      undo_expires_at_ms: number;
      created_at_ms: number;
    }>();

  if (!tx) {
    throw new Error('ENTITY_NOT_FOUND');
  }
  if (tx.status === 'UNDONE') {
    const card = await getTransactionCardById(params.db, params.shopId, tx.id);
    return { undone: true, card: card! };
  }
  if (params.enforceWindow && nowMs > tx.undo_expires_at_ms + 5_000) {
    throw new Error('UNDO_WINDOW_EXPIRED');
  }

  const statements: D1PreparedStatement[] = [];
  statements.push(
    params.db
      .prepare(
        `UPDATE transactions
         SET status = 'UNDONE', undone_at_ms = ?1, updated_at_ms = ?1
         WHERE shop_id = ?2 AND id = ?3`
      )
      .bind(nowMs, params.shopId, tx.id)
  );

  // Reverse party balance adjustments
  if (tx.party_id) {
    if (
      (tx.tx_type === 'SALE_BILL' || tx.tx_type === 'UDHAAR_GIVEN' || tx.tx_type === 'JOB_CARD_INVOICE') &&
      tx.udhaar_balance_paise > 0
    ) {
      statements.push(
        params.db
          .prepare(
            `UPDATE parties
             SET receivable_paise = MAX(0, receivable_paise - ?1), updated_at_ms = ?2
             WHERE shop_id = ?3 AND id = ?4`
          )
          .bind(tx.udhaar_balance_paise, nowMs, params.shopId, tx.party_id)
      );
    } else if (tx.tx_type === 'UDHAAR_RECEIVED') {
      const settled = tx.cash_paid_paise + tx.upi_paid_paise;
      statements.push(
        params.db
          .prepare(
            `UPDATE parties
             SET receivable_paise = receivable_paise + ?1, updated_at_ms = ?2
             WHERE shop_id = ?3 AND id = ?4`
          )
          .bind(settled, nowMs, params.shopId, tx.party_id)
      );
    } else if (tx.tx_type === 'SUPPLIER_PURCHASE' && tx.udhaar_balance_paise > 0) {
      statements.push(
        params.db
          .prepare(
            `UPDATE parties
             SET payable_paise = MAX(0, payable_paise - ?1), updated_at_ms = ?2
             WHERE shop_id = ?3 AND id = ?4`
          )
          .bind(tx.udhaar_balance_paise, nowMs, params.shopId, tx.party_id)
      );
    } else if (tx.tx_type === 'SUPPLIER_PAID') {
      const paid = tx.cash_paid_paise + tx.upi_paid_paise;
      statements.push(
        params.db
          .prepare(
            `UPDATE parties
             SET payable_paise = payable_paise + ?1, updated_at_ms = ?2
             WHERE shop_id = ?3 AND id = ?4`
          )
          .bind(paid, nowMs, params.shopId, tx.party_id)
      );
    }
  }

  // Reverse stock deductions
  const movs = await params.db
    .prepare(
      `SELECT m.inventory_item_id, m.delta_qty_milli, i.current_qty_milli
       FROM inventory_movements m
       JOIN inventory_items i ON i.id = m.inventory_item_id
       WHERE m.shop_id = ?1 AND m.reference_type = 'TRANSACTION' AND m.reference_id = ?2`
    )
    .bind(params.shopId, tx.id)
    .all<{ inventory_item_id: string; delta_qty_milli: number; current_qty_milli: number }>();

  for (const m of movs.results ?? []) {
    const reverseDelta = -m.delta_qty_milli;
    const after = m.current_qty_milli + reverseDelta;
    statements.push(
      params.db
        .prepare(
          `UPDATE inventory_items SET current_qty_milli = current_qty_milli + ?1, updated_at_ms = ?2 WHERE shop_id = ?3 AND id = ?4`
        )
        .bind(reverseDelta, nowMs, params.shopId, m.inventory_item_id)
    );
    statements.push(
      params.db
        .prepare(
          `INSERT INTO inventory_movements (
            id, shop_id, inventory_item_id, movement_type, delta_qty_milli, qty_after_milli,
            unit_cost_or_price_paise, reference_type, reference_id, business_date_ist, created_at_ms
          ) VALUES (?1, ?2, ?3, 'UNDO_RESTORE', ?4, ?5, NULL, 'TRANSACTION', ?6, ?7, ?8)`
        )
        .bind(
          generateUlid(nowMs),
          params.shopId,
          m.inventory_item_id,
          reverseDelta,
          after,
          tx.id,
          tx.business_date_ist,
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
        ) VALUES (?1, ?2, ?3, 'TX_UNDONE', 'TRANSACTION', ?4, ?5, ?6, ?7)`
      )
      .bind(
        generateUlid(nowMs),
        params.shopId,
        params.sessionId,
        tx.id,
        JSON.stringify({ status: tx.status, totalAmountPaise: tx.total_amount_paise }),
        JSON.stringify({ status: 'UNDONE' }),
        nowMs
      )
  );

  const undoItemsRes = await params.db
    .prepare(
      `SELECT inventory_item_id, item_name, qty_milli, taxable_amount_paise,
              item_kind, unit_cost_snapshot_paise, cost_known
       FROM transaction_items
       WHERE shop_id = ?1 AND transaction_id = ?2`
    )
    .bind(params.shopId, tx.id)
    .all<UndoTxItemRow>();

  statements.push(
    ...buildUndoTransactionRollupStatements({
      db: params.db,
      shopId: params.shopId,
      tx,
      items: undoItemsRes.results ?? [],
      nowMs,
    })
  );

  await params.db.batch(statements);
  const card = await getTransactionCardById(params.db, params.shopId, tx.id);
  return { undone: true, card: card! };
}

export async function patchTransaction(params: {
  db: D1Database;
  shopId: string;
  sessionId: string;
  transactionId: string;
  patch: {
    totalAmountPaise?: number;
    paymentLegs?: Array<{
      paymentMode: 'CASH' | 'UPI' | 'UDHAAR';
      amountPaise: number;
      dueDateIst?: string | null;
    }>;
    partyId?: string | null;
    dueDateIst?: string | null;
    notes?: string | null;
  };
}): Promise<TransactionCardDto> {
  const nowMs = Date.now();
  const tx = await params.db
    .prepare(
      `SELECT id, tx_type, party_id, party_snapshot_name, business_date_ist,
              total_amount_paise, cash_paid_paise, upi_paid_paise, advance_adjusted_paise,
              udhaar_balance_paise, due_date_ist, notes, status
       FROM transactions
       WHERE shop_id = ?1 AND id = ?2
       LIMIT 1`
    )
    .bind(params.shopId, params.transactionId)
    .first<{
      id: string;
      tx_type: string;
      party_id: string | null;
      party_snapshot_name: string | null;
      business_date_ist: string;
      total_amount_paise: number;
      cash_paid_paise: number;
      upi_paid_paise: number;
      advance_adjusted_paise: number;
      udhaar_balance_paise: number;
      due_date_ist: string | null;
      notes: string | null;
      status: string;
    }>();

  if (!tx || tx.status !== 'COMMITTED') {
    throw new Error('ENTITY_NOT_FOUND');
  }

  const nextTotal = params.patch.totalAmountPaise ?? tx.total_amount_paise;
  let nextCash = tx.cash_paid_paise;
  let nextUpi = tx.upi_paid_paise;
  const nextAdv = tx.advance_adjusted_paise;
  let nextUdhaar = tx.udhaar_balance_paise;
  let nextDue = params.patch.dueDateIst !== undefined ? params.patch.dueDateIst : tx.due_date_ist;

  if (params.patch.paymentLegs) {
    nextCash = 0;
    nextUpi = 0;
    nextUdhaar = 0;
    for (const leg of params.patch.paymentLegs) {
      if (leg.paymentMode === 'CASH') nextCash += leg.amountPaise;
      else if (leg.paymentMode === 'UPI') nextUpi += leg.amountPaise;
      else if (leg.paymentMode === 'UDHAAR') {
        nextUdhaar += leg.amountPaise;
        if (leg.dueDateIst) nextDue = leg.dueDateIst;
      }
    }
  } else if (params.patch.totalAmountPaise !== undefined && params.patch.totalAmountPaise !== tx.total_amount_paise) {
    // Scale primary payment mode when single total field was spoken-patched ("450 nahi 550 tha")
    const remainder = Math.max(0, nextTotal - nextAdv);
    if (tx.udhaar_balance_paise > 0 && tx.cash_paid_paise === 0 && tx.upi_paid_paise === 0) {
      nextUdhaar = remainder;
    } else if (tx.cash_paid_paise > 0 && tx.upi_paid_paise === 0 && tx.udhaar_balance_paise === 0) {
      nextCash = remainder;
    } else if (tx.upi_paid_paise > 0 && tx.cash_paid_paise === 0 && tx.udhaar_balance_paise === 0) {
      nextUpi = remainder;
    } else {
      // Split payment: adjust udhaar or remaining cash
      const paid = nextCash + nextUpi + nextAdv;
      if (nextTotal >= paid) {
        nextUdhaar = nextTotal - paid;
      } else {
        nextCash = Math.max(0, nextTotal - nextUpi - nextAdv);
        nextUdhaar = Math.max(0, nextTotal - nextCash - nextUpi - nextAdv);
      }
    }
  }

  if (nextCash + nextUpi + nextAdv + nextUdhaar !== nextTotal) {
    throw new Error('SPLIT_SUM_MISMATCH');
  }

  const nextPartyId = params.patch.partyId !== undefined ? params.patch.partyId : tx.party_id;
  let nextPartyName = tx.party_snapshot_name;
  if (params.patch.partyId && params.patch.partyId !== tx.party_id) {
    const pRow = await params.db
      .prepare(`SELECT full_label FROM parties WHERE shop_id = ?1 AND id = ?2`)
      .bind(params.shopId, params.patch.partyId)
      .first<{ full_label: string }>();
    if (!pRow) throw new Error('ENTITY_NOT_FOUND');
    nextPartyName = pRow.full_label;
  }

  const statements: D1PreparedStatement[] = [];

  statements.push(
    params.db
      .prepare(
        `UPDATE transactions
         SET party_id = ?1, party_snapshot_name = ?2, total_amount_paise = ?3,
             subtotal_paise = ?3, cash_paid_paise = ?4, upi_paid_paise = ?5,
             udhaar_balance_paise = ?6, due_date_ist = ?7, notes = ?8, updated_at_ms = ?9
         WHERE shop_id = ?10 AND id = ?11`
      )
      .bind(
        nextPartyId,
        nextPartyName,
        nextTotal,
        nextCash,
        nextUpi,
        nextUdhaar,
        nextDue,
        params.patch.notes !== undefined ? params.patch.notes : tx.notes,
        nowMs,
        params.shopId,
        tx.id
      )
  );

  // Replace transaction_payments cleanly
  statements.push(
    params.db
      .prepare(`DELETE FROM transaction_payments WHERE shop_id = ?1 AND transaction_id = ?2`)
      .bind(params.shopId, tx.id)
  );

  const legSpecs: Array<{ mode: 'CASH' | 'UPI' | 'UDHAAR' | 'ADVANCE_ADJUSTED'; amount: number }> = [
    { mode: 'CASH', amount: nextCash },
    { mode: 'UPI', amount: nextUpi },
    { mode: 'ADVANCE_ADJUSTED', amount: nextAdv },
    { mode: 'UDHAAR', amount: nextUdhaar },
  ];
  for (const spec of legSpecs) {
    if (spec.amount <= 0) continue;
    const dir =
      tx.tx_type === 'SUPPLIER_PURCHASE'
        ? spec.mode === 'UDHAAR'
          ? 'PAYABLE_OWED'
          : 'OUTFLOW'
        : tx.tx_type === 'SUPPLIER_PAID'
          ? 'OUTFLOW'
          : spec.mode === 'UDHAAR'
            ? 'CREDIT_EXTENDED'
            : 'INFLOW';
    statements.push(
      params.db
        .prepare(
          `INSERT INTO transaction_payments (
            id, shop_id, transaction_id, payment_mode, direction, amount_paise,
            upi_reference_note, due_date_ist, business_date_ist, created_at_ms
          ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, ?7, ?8, ?9)`
        )
        .bind(
          generateUlid(nowMs),
          params.shopId,
          tx.id,
          spec.mode,
          dir,
          spec.amount,
          spec.mode === 'UDHAAR' ? nextDue : null,
          tx.business_date_ist,
          nowMs
        )
    );
  }

  // Adjust party receivable deltas cleanly
  if (tx.party_id === nextPartyId && tx.party_id) {
    const udhaarDelta = nextUdhaar - tx.udhaar_balance_paise;
    if (udhaarDelta !== 0 && (tx.tx_type === 'SALE_BILL' || tx.tx_type === 'UDHAAR_GIVEN' || tx.tx_type === 'JOB_CARD_INVOICE')) {
      statements.push(
        params.db
          .prepare(
            `UPDATE parties
             SET receivable_paise = MAX(0, receivable_paise + ?1),
                 next_due_date_ist = COALESCE(?2, next_due_date_ist),
                 updated_at_ms = ?3
             WHERE shop_id = ?4 AND id = ?5`
          )
          .bind(udhaarDelta, nextDue, nowMs, params.shopId, tx.party_id)
      );
    } else if (tx.tx_type === 'UDHAAR_RECEIVED') {
      const prevSettled = tx.cash_paid_paise + tx.upi_paid_paise;
      const nextSettled = nextCash + nextUpi;
      const settledDelta = nextSettled - prevSettled;
      if (settledDelta !== 0) {
        statements.push(
          params.db
            .prepare(
              `UPDATE parties SET receivable_paise = MAX(0, receivable_paise - ?1), updated_at_ms = ?2 WHERE shop_id = ?3 AND id = ?4`
            )
            .bind(settledDelta, nowMs, params.shopId, tx.party_id)
        );
      }
    }
  } else {
    // Party changed
    if (tx.party_id && tx.udhaar_balance_paise > 0) {
      statements.push(
        params.db
          .prepare(`UPDATE parties SET receivable_paise = MAX(0, receivable_paise - ?1), updated_at_ms = ?2 WHERE shop_id = ?3 AND id = ?4`)
          .bind(tx.udhaar_balance_paise, nowMs, params.shopId, tx.party_id)
      );
    }
    if (nextPartyId && nextUdhaar > 0) {
      statements.push(
        params.db
          .prepare(`UPDATE parties SET receivable_paise = receivable_paise + ?1, next_due_date_ist = COALESCE(?2, next_due_date_ist), updated_at_ms = ?3 WHERE shop_id = ?4 AND id = ?5`)
          .bind(nextUdhaar, nextDue, nowMs, params.shopId, nextPartyId)
      );
    }
  }

  statements.push(
    params.db
      .prepare(
        `INSERT INTO audit_logs (
          id, shop_id, actor_session_id, action_type, entity_type, entity_id,
          before_snapshot_json, after_snapshot_json, created_at_ms
        ) VALUES (?1, ?2, ?3, 'TX_PATCHED', 'TRANSACTION', ?4, ?5, ?6, ?7)`
      )
      .bind(
        generateUlid(nowMs),
        params.shopId,
        params.sessionId,
        tx.id,
        JSON.stringify({
          totalAmountPaise: tx.total_amount_paise,
          cashPaidPaise: tx.cash_paid_paise,
          upiPaidPaise: tx.upi_paid_paise,
          udhaarBalancePaise: tx.udhaar_balance_paise,
        }),
        JSON.stringify({
          totalAmountPaise: nextTotal,
          cashPaidPaise: nextCash,
          upiPaidPaise: nextUpi,
          udhaarBalancePaise: nextUdhaar,
        }),
        nowMs
      )
  );

  const itemCountRow = await params.db
    .prepare(`SELECT COUNT(*) AS cnt FROM transaction_items WHERE shop_id = ?1 AND transaction_id = ?2`)
    .bind(params.shopId, tx.id)
    .first<{ cnt: number }>();

  statements.push(
    ...buildPatchTransactionRollupStatements({
      db: params.db,
      shopId: params.shopId,
      businessDateIst: tx.business_date_ist,
      txType: tx.tx_type,
      prev: {
        totalAmountPaise: tx.total_amount_paise,
        cashPaidPaise: tx.cash_paid_paise,
        upiPaidPaise: tx.upi_paid_paise,
        udhaarBalancePaise: tx.udhaar_balance_paise,
      },
      next: {
        totalAmountPaise: nextTotal,
        cashPaidPaise: nextCash,
        upiPaidPaise: nextUpi,
        udhaarBalancePaise: nextUdhaar,
      },
      hasLineItems: (itemCountRow?.cnt ?? 0) > 0,
      nowMs,
    })
  );

  await params.db.batch(statements);
  const updated = await getTransactionCardById(params.db, params.shopId, tx.id);
  return updated!;
}

export async function listTransactions(params: {
  db: D1Database;
  shopId: string;
  dateIst?: string;
  partyId?: string;
  limit?: number;
}): Promise<TransactionCardDto[]> {
  const limit = Math.min(80, Math.max(1, params.limit ?? 40));
  let sql = `SELECT id FROM transactions WHERE shop_id = ?1 AND status = 'COMMITTED'`;
  const binds: Array<string | number> = [params.shopId];

  if (params.dateIst) {
    binds.push(params.dateIst);
    sql += ` AND business_date_ist = ?${binds.length}`;
  } else if (params.partyId) {
    binds.push(params.partyId);
    sql += ` AND party_id = ?${binds.length}`;
  } else {
    binds.push(getCurrentIstDate());
    sql += ` AND business_date_ist = ?${binds.length}`;
  }

  binds.push(limit);
  sql += ` ORDER BY created_at_ms DESC LIMIT ?${binds.length}`;

  const idRows = await params.db.prepare(sql).bind(...binds).all<{ id: string }>();
  const cards: TransactionCardDto[] = [];
  for (const row of idRows.results ?? []) {
    const card = await getTransactionCardById(params.db, params.shopId, row.id);
    if (card) cards.push(card);
  }
  return cards;
}
