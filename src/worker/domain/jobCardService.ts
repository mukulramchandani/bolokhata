// src/worker/domain/jobCardService.ts
// Full 4-Stage Voice Service Lifecycle: Intake -> Mid-Job Parts -> Ready Alert -> Pickup Settlement

import { generateUlid } from '@shared/ulid';
import { computeLineTotalPaise } from '@shared/currency';
import { parseIstDateToUtcMidnightMs } from '@shared/istDate';
import { buildUpiUri, buildWhatsAppJobReadyMessage } from '@shared/whatsappTemplates';
import type { JobCardDto, ShopProfileDto, TransactionCardDto } from '@shared/contracts';
import { resolveInventorySku, type InventoryCandidate } from './guardrails';
import { commitTransaction, findOrCreateParty } from './ledgerService';
import { buildJobDeliveredRollupStatement, buildJobOpenedRollupStatement } from './analyticsRollupService';

interface JobRow {
  id: string;
  job_code: string;
  party_id: string;
  customer_snapshot_name: string;
  subject_description: string;
  work_instructions: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'READY' | 'DELIVERED' | 'CANCELLED';
  promised_at_ms?: number | null;
  promised_date_ist: string | null;
  promised_label: string | null;
  initial_estimate_paise: number;
  parts_labor_running_paise: number;
  effective_total_paise: number;
  advance_paid_paise: number;
  balance_due_paise: number;
  intake_photo_r2_key: string | null;
  updated_at_ms: number;
  created_at_ms: number;
  customer_phone_e164?: string | null;
}

interface JobItemRow {
  id: string;
  inventory_item_id: string | null;
  description: string;
  qty_milli: number;
  unit_label: string;
  unit_price_paise: number;
  line_total_paise: number;
  item_kind: string;
}

export async function getJobCardById(
  db: D1Database,
  shopId: string,
  jobCardId: string
): Promise<JobCardDto | null> {
  const row = await db
    .prepare(
      `SELECT jc.id, jc.job_code, jc.party_id, jc.customer_snapshot_name, jc.subject_description,
              jc.work_instructions, jc.status, jc.promised_at_ms, jc.promised_date_ist, jc.promised_label,
              jc.initial_estimate_paise, jc.parts_labor_running_paise, jc.effective_total_paise,
              jc.advance_paid_paise, jc.balance_due_paise, jc.intake_photo_r2_key,
              jc.updated_at_ms, jc.created_at_ms, p.phone_e164 AS customer_phone_e164
       FROM job_cards jc
       LEFT JOIN parties p ON p.id = jc.party_id
       WHERE jc.shop_id = ?1 AND jc.id = ?2
       LIMIT 1`
    )
    .bind(shopId, jobCardId)
    .first<JobRow>();
  if (!row) return null;

  const itemsRes = await db
    .prepare(
      `SELECT id, inventory_item_id, description, qty_milli, unit_label, unit_price_paise, line_total_paise, item_kind
       FROM job_card_items
       WHERE shop_id = ?1 AND job_card_id = ?2 AND is_removed = 0
       ORDER BY created_at_ms ASC`
    )
    .bind(shopId, jobCardId)
    .all<JobItemRow>();

  return {
    id: row.id,
    jobCode: row.job_code,
    partyId: row.party_id,
    customerName: row.customer_snapshot_name,
    customerPhoneE164: row.customer_phone_e164 ?? null,
    subjectDescription: row.subject_description,
    workInstructions: row.work_instructions,
    status: row.status,
    promisedDateIst: row.promised_date_ist,
    promisedLabel: row.promised_label,
    initialEstimatePaise: row.initial_estimate_paise,
    effectiveTotalPaise: row.effective_total_paise,
    advancePaidPaise: row.advance_paid_paise,
    balanceDuePaise: row.balance_due_paise,
    intakePhotoUrl: row.intake_photo_r2_key ? `/api/media/${row.intake_photo_r2_key}` : null,
    items: (itemsRes.results ?? []).map((it) => ({
      id: it.id,
      inventoryItemId: it.inventory_item_id,
      description: it.description,
      qtyMilli: it.qty_milli,
      unitLabel: it.unit_label,
      unitPricePaise: it.unit_price_paise,
      lineTotalPaise: it.line_total_paise,
      itemKind: it.item_kind,
    })),
    updatedAtMs: row.updated_at_ms,
    createdAtMs: row.created_at_ms,
  };
}

export async function listJobCards(params: {
  db: D1Database;
  shopId: string;
  statuses?: string[];
  dueIst?: string;
}): Promise<JobCardDto[]> {
  const statuses =
    params.statuses && params.statuses.length > 0
      ? params.statuses
      : ['OPEN', 'IN_PROGRESS', 'READY'];
  const placeholders = statuses.map((_, i) => `?${i + 2}`).join(',');
  const binds: Array<string | number> = [params.shopId, ...statuses];
  let sql = `SELECT id FROM job_cards WHERE shop_id = ?1 AND status IN (${placeholders})`;
  if (params.dueIst) {
    binds.push(params.dueIst);
    sql += ` AND promised_date_ist = ?${binds.length}`;
  }
  sql += ` ORDER BY CASE status WHEN 'READY' THEN 0 WHEN 'IN_PROGRESS' THEN 1 ELSE 2 END, COALESCE(promised_at_ms, 9999999999999) ASC, updated_at_ms DESC LIMIT 40`;

  const rows = await params.db.prepare(sql).bind(...binds).all<{ id: string }>();
  const out: JobCardDto[] = [];
  for (const r of rows.results ?? []) {
    const card = await getJobCardById(params.db, params.shopId, r.id);
    if (card) out.push(card);
  }
  return out;
}

export async function createJobCard(params: {
  db: D1Database;
  shop: ShopProfileDto & { nextJobSeq: number };
  sessionId: string;
  idempotencyKey: string;
  partyId?: string | null;
  customerName: string;
  customerTag?: string | null;
  customerPhoneE164?: string | null;
  subjectDescription: string;
  workInstructions: string;
  promisedDateIst?: string | null;
  promisedLabel?: string | null;
  initialEstimatePaise: number;
  advancePaidPaise: number;
  advancePaymentMode?: 'CASH' | 'UPI' | null;
  businessDateIst: string;
  intakePhotoR2Key?: string | null;
  voiceTurnId?: string | null;
}): Promise<{ jobCard: JobCardDto; deduplicated: boolean }> {
  const existing = await params.db
    .prepare(`SELECT id FROM job_cards WHERE shop_id = ?1 AND idempotency_key = ?2 LIMIT 1`)
    .bind(params.shop.id, params.idempotencyKey)
    .first<{ id: string }>();
  if (existing) {
    const card = await getJobCardById(params.db, params.shop.id, existing.id);
    if (card) return { jobCard: card, deduplicated: true };
  }

  const nowMs = Date.now();
  let partyId = params.partyId ?? null;
  let customerSnapshotName = params.customerName.trim();

  if (!partyId) {
    const party = await findOrCreateParty({
      db: params.db,
      shopId: params.shop.id,
      displayName: customerSnapshotName,
      disambiguatorTag: params.customerTag ?? null,
      partyType: 'CUSTOMER',
      phoneE164: params.customerPhoneE164 ?? null,
    });
    partyId = party.id;
    customerSnapshotName = party.fullLabel;
  } else {
    const pRow = await params.db
      .prepare(`SELECT full_label FROM parties WHERE shop_id = ?1 AND id = ?2`)
      .bind(params.shop.id, partyId)
      .first<{ full_label: string }>();
    if (pRow) customerSnapshotName = pRow.full_label;
  }

  const seqRow = await params.db
    .prepare(`SELECT next_job_seq FROM shops WHERE id = ?1`)
    .bind(params.shop.id)
    .first<{ next_job_seq: number }>();
  const jobSeq = seqRow?.next_job_seq ?? params.shop.nextJobSeq;
  const jobCode = `JC-${100 + jobSeq}`;
  const jobId = generateUlid(nowMs);

  const effectiveTotal = Math.max(0, params.initialEstimatePaise);
  const advancePaid = Math.max(0, params.advancePaidPaise);
  const balanceDue = Math.max(0, effectiveTotal - advancePaid);
  const advMode = advancePaid > 0 ? (params.advancePaymentMode ?? 'CASH') : null;
  const promisedAtMs = params.promisedDateIst
    ? parseIstDateToUtcMidnightMs(params.promisedDateIst) + 18 * 60 * 60 * 1000
    : null;

  const statements: D1PreparedStatement[] = [
    params.db
      .prepare(`UPDATE shops SET next_job_seq = next_job_seq + 1, updated_at_ms = ?1 WHERE id = ?2`)
      .bind(nowMs, params.shop.id),
    params.db
      .prepare(
        `INSERT INTO job_cards (
          id, shop_id, idempotency_key, job_code, party_id, customer_snapshot_name,
          subject_description, work_instructions, status, promised_at_ms, promised_date_ist,
          promised_label, initial_estimate_paise, parts_labor_running_paise, effective_total_paise,
          advance_paid_paise, advance_payment_mode, advance_business_date_ist, balance_due_paise,
          intake_photo_r2_key, ready_marked_at_ms, ready_whatsapp_clicked_at_ms, delivered_at_ms,
          settled_transaction_id, undo_expires_at_ms, created_at_ms, updated_at_ms
        ) VALUES (
          ?1, ?2, ?3, ?4, ?5, ?6,
          ?7, ?8, 'OPEN', ?9, ?10,
          ?11, ?12, 0, ?12,
          ?13, ?14, ?15, ?16,
          ?17, NULL, NULL, NULL,
          NULL, ?18, ?19, ?19
        )`
      )
      .bind(
        jobId,
        params.shop.id,
        params.idempotencyKey,
        jobCode,
        partyId,
        customerSnapshotName,
        params.subjectDescription.trim(),
        params.workInstructions.trim(),
        promisedAtMs,
        params.promisedDateIst ?? null,
        params.promisedLabel ?? null,
        effectiveTotal,
        advancePaid,
        advMode,
        advancePaid > 0 ? params.businessDateIst : null,
        balanceDue,
        params.intakePhotoR2Key ?? null,
        nowMs + 10_000,
        nowMs
      ),
  ];

  if (effectiveTotal > 0) {
    statements.push(
      params.db
        .prepare(
          `INSERT INTO job_card_items (
            id, shop_id, job_card_id, item_kind, inventory_item_id, description,
            qty_milli, unit_label, unit_price_paise, line_total_paise, voice_turn_id,
            is_removed, created_at_ms
          ) VALUES (?1, ?2, ?3, 'BASE_ESTIMATE', NULL, ?4, 1000, 'service', ?5, ?5, ?6, 0, ?7)`
        )
        .bind(
          generateUlid(nowMs),
          params.shop.id,
          jobId,
          params.workInstructions.trim(),
          effectiveTotal,
          params.voiceTurnId ?? null,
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
        ) VALUES (?1, ?2, ?3, 'JOB_STAGE_CHANGED', 'JOB_CARD', ?4, NULL, ?5, ?6)`
      )
      .bind(
        generateUlid(nowMs),
        params.shop.id,
        params.sessionId,
        jobId,
        JSON.stringify({ status: 'OPEN', jobCode, effectiveTotal, advancePaid }),
        nowMs
      )
  );

  statements.push(
    buildJobOpenedRollupStatement({
      db: params.db,
      shopId: params.shop.id,
      businessDateIst: params.businessDateIst,
      nowMs,
    })
  );

  await params.db.batch(statements);
  const created = await getJobCardById(params.db, params.shop.id, jobId);
  return { jobCard: created!, deduplicated: false };
}

export async function addJobCardItems(params: {
  db: D1Database;
  shopId: string;
  sessionId: string;
  jobCardId: string;
  businessDateIst: string;
  voiceTurnId?: string | null;
  items: Array<{
    itemKind: 'SPARE_PART' | 'LABOR_CHARGE';
    inventoryItemId?: string | null;
    description: string;
    qtyMilli: number;
    unitLabel: string;
    unitPricePaise: number;
  }>;
}): Promise<JobCardDto> {
  const nowMs = Date.now();
  const card = await params.db
    .prepare(
      `SELECT id, status, initial_estimate_paise, parts_labor_running_paise, advance_paid_paise
       FROM job_cards WHERE shop_id = ?1 AND id = ?2 LIMIT 1`
    )
    .bind(params.shopId, params.jobCardId)
    .first<{
      id: string;
      status: string;
      initial_estimate_paise: number;
      parts_labor_running_paise: number;
      advance_paid_paise: number;
    }>();

  if (!card || card.status === 'DELIVERED' || card.status === 'CANCELLED') {
    throw new Error('ENTITY_NOT_FOUND');
  }

  const invRes = await params.db
    .prepare(
      `SELECT id, canonical_name, normalized_key, phonetic_code, aliases_json, unit_label, selling_price_paise, current_qty_milli
       FROM inventory_items WHERE shop_id = ?1 AND is_archived = 0`
    )
    .bind(params.shopId)
    .all<{
      id: string;
      canonical_name: string;
      normalized_key: string;
      phonetic_code: string;
      aliases_json: string;
      unit_label: string;
      selling_price_paise: number;
      current_qty_milli: number;
    }>();
  const invCandidates: InventoryCandidate[] = (invRes.results ?? []).map((r) => ({
    id: r.id,
    canonicalName: r.canonical_name,
    normalizedKey: r.normalized_key,
    phoneticCode: r.phonetic_code,
    aliases: JSON.parse(r.aliases_json || '[]') as string[],
    unitLabel: r.unit_label,
    sellingPricePaise: r.selling_price_paise,
    currentQtyMilli: r.current_qty_milli,
  }));

  let addedTotalPaise = 0;
  const statements: D1PreparedStatement[] = [];

  for (const item of params.items) {
    const lineTotal = computeLineTotalPaise(item.qtyMilli, item.unitPricePaise);
    addedTotalPaise += lineTotal;

    const matchedInv =
      item.itemKind === 'SPARE_PART'
        ? (item.inventoryItemId
            ? invCandidates.find((c) => c.id === item.inventoryItemId)
            : resolveInventorySku(item.description, invCandidates))
        : null;

    statements.push(
      params.db
        .prepare(
          `INSERT INTO job_card_items (
            id, shop_id, job_card_id, item_kind, inventory_item_id, description,
            qty_milli, unit_label, unit_price_paise, line_total_paise, voice_turn_id,
            is_removed, created_at_ms
          ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 0, ?12)`
        )
        .bind(
          generateUlid(nowMs),
          params.shopId,
          params.jobCardId,
          item.itemKind,
          matchedInv?.id ?? null,
          item.description.trim(),
          item.qtyMilli,
          item.unitLabel,
          item.unitPricePaise,
          lineTotal,
          params.voiceTurnId ?? null,
          nowMs
        )
    );

    if (matchedInv) {
      const nextQty = matchedInv.currentQtyMilli - item.qtyMilli;
      matchedInv.currentQtyMilli = nextQty;
      statements.push(
        params.db
          .prepare(
            `UPDATE inventory_items
             SET current_qty_milli = current_qty_milli - ?1,
                 usage_frequency = usage_frequency + 1,
                 updated_at_ms = ?2
             WHERE shop_id = ?3 AND id = ?4`
          )
          .bind(item.qtyMilli, nowMs, params.shopId, matchedInv.id)
      );
      statements.push(
        params.db
          .prepare(
            `INSERT INTO inventory_movements (
              id, shop_id, inventory_item_id, movement_type, delta_qty_milli, qty_after_milli,
              unit_cost_or_price_paise, reference_type, reference_id, business_date_ist, created_at_ms
            ) VALUES (?1, ?2, ?3, 'JOB_PART_DEDUCTION', ?4, ?5, ?6, 'JOB_CARD', ?7, ?8, ?9)`
          )
          .bind(
            generateUlid(nowMs),
            params.shopId,
            matchedInv.id,
            -item.qtyMilli,
            nextQty,
            item.unitPricePaise,
            params.jobCardId,
            params.businessDateIst,
            nowMs
          )
      );
    }
  }

  const nextPartsRunning = card.parts_labor_running_paise + addedTotalPaise;
  const nextEffectiveTotal = card.initial_estimate_paise + nextPartsRunning;
  const nextBalanceDue = Math.max(0, nextEffectiveTotal - card.advance_paid_paise);

  statements.push(
    params.db
      .prepare(
        `UPDATE job_cards
         SET status = CASE WHEN status = 'OPEN' THEN 'IN_PROGRESS' ELSE status END,
             parts_labor_running_paise = ?1,
             effective_total_paise = ?2,
             balance_due_paise = ?3,
             updated_at_ms = ?4
         WHERE shop_id = ?5 AND id = ?6`
      )
      .bind(nextPartsRunning, nextEffectiveTotal, nextBalanceDue, nowMs, params.shopId, params.jobCardId)
  );

  statements.push(
    params.db
      .prepare(
        `INSERT INTO audit_logs (
          id, shop_id, actor_session_id, action_type, entity_type, entity_id,
          before_snapshot_json, after_snapshot_json, created_at_ms
        ) VALUES (?1, ?2, ?3, 'JOB_STAGE_CHANGED', 'JOB_CARD', ?4, NULL, ?5, ?6)`
      )
      .bind(
        generateUlid(nowMs),
        params.shopId,
        params.sessionId,
        params.jobCardId,
        JSON.stringify({ addedTotalPaise, nextEffectiveTotal, nextBalanceDue }),
        nowMs
      )
  );

  await params.db.batch(statements);
  return (await getJobCardById(params.db, params.shopId, params.jobCardId))!;
}

export async function markJobCardReady(params: {
  db: D1Database;
  shop: ShopProfileDto;
  sessionId: string;
  jobCardId: string;
}): Promise<{
  jobCard: JobCardDto;
  whatsappMessage: string;
  upiUri?: string;
}> {
  const nowMs = Date.now();
  const card = await getJobCardById(params.db, params.shop.id, params.jobCardId);
  if (!card || card.status === 'DELIVERED' || card.status === 'CANCELLED') {
    throw new Error('ENTITY_NOT_FOUND');
  }

  await params.db.batch([
    params.db
      .prepare(
        `UPDATE job_cards
         SET status = 'READY', ready_marked_at_ms = COALESCE(ready_marked_at_ms, ?1), updated_at_ms = ?1
         WHERE shop_id = ?2 AND id = ?3`
      )
      .bind(nowMs, params.shop.id, card.id),
    params.db
      .prepare(
        `INSERT INTO audit_logs (
          id, shop_id, actor_session_id, action_type, entity_type, entity_id,
          before_snapshot_json, after_snapshot_json, created_at_ms
        ) VALUES (?1, ?2, ?3, 'JOB_STAGE_CHANGED', 'JOB_CARD', ?4, ?5, ?6, ?7)`
      )
      .bind(
        generateUlid(nowMs),
        params.shop.id,
        params.sessionId,
        card.id,
        JSON.stringify({ status: card.status }),
        JSON.stringify({ status: 'READY', balanceDuePaise: card.balanceDuePaise }),
        nowMs
      ),
  ]);

  const updated = (await getJobCardById(params.db, params.shop.id, card.id))!;
  const upiUri =
    params.shop.upiVpa && updated.balanceDuePaise > 0
      ? buildUpiUri({
          upiVpa: params.shop.upiVpa,
          payeeName: params.shop.upiPayeeName || params.shop.shopName,
          amountPaise: updated.balanceDuePaise,
          note: `${updated.jobCode} ${updated.subjectDescription}`,
        })
      : undefined;

  const whatsappMessage = buildWhatsAppJobReadyMessage({
    locale: params.shop.preferredLocale,
    shopName: params.shop.shopName,
    customerName: updated.customerName,
    jobCode: updated.jobCode,
    subjectDescription: updated.subjectDescription,
    items: updated.items.map((it) => ({
      description: it.description,
      qtyMilli: it.qtyMilli,
      unitLabel: it.unitLabel,
      lineTotalPaise: it.lineTotalPaise,
    })),
    effectiveTotalPaise: updated.effectiveTotalPaise,
    advancePaidPaise: updated.advancePaidPaise,
    balanceDuePaise: updated.balanceDuePaise,
    upiUri,
  });

  return { jobCard: updated, whatsappMessage, upiUri };
}

export async function settleJobCard(params: {
  db: D1Database;
  shop: ShopProfileDto & { nextInvoiceSeq: number };
  sessionId: string;
  jobCardId: string;
  idempotencyKey: string;
  businessDateIst: string;
  paymentLegs: Array<{
    paymentMode: 'CASH' | 'UPI' | 'UDHAAR';
    amountPaise: number;
    dueDateIst?: string | null;
  }>;
}): Promise<{ jobCard: JobCardDto; transaction: TransactionCardDto | null }> {
  const card = await getJobCardById(params.db, params.shop.id, params.jobCardId);
  if (!card) throw new Error('ENTITY_NOT_FOUND');

  if (card.status === 'DELIVERED') {
    const existingRow = await params.db
      .prepare(`SELECT settled_transaction_id FROM job_cards WHERE shop_id = ?1 AND id = ?2`)
      .bind(params.shop.id, card.id)
      .first<{ settled_transaction_id: string | null }>();
    return {
      jobCard: card,
      transaction: existingRow?.settled_transaction_id
        ? null
        : null,
    };
  }

  const legsSum = params.paymentLegs.reduce((acc, l) => acc + l.amountPaise, 0);
  if (card.balanceDuePaise > 0 && legsSum !== card.balanceDuePaise) {
    throw new Error(`SPLIT_SUM_MISMATCH: balanceDue (${card.balanceDuePaise}) != legs (${legsSum})`);
  }

  const nowMs = Date.now();
  let committedTx: TransactionCardDto | null = null;

  if (card.effectiveTotalPaise > 0) {
    const allLegs: Array<{
      paymentMode: 'CASH' | 'UPI' | 'UDHAAR' | 'ADVANCE_ADJUSTED';
      amountPaise: number;
      dueDateIst?: string | null;
    }> = [...params.paymentLegs];
    if (card.advancePaidPaise > 0) {
      allLegs.push({
        paymentMode: 'ADVANCE_ADJUSTED',
        amountPaise: card.advancePaidPaise,
      });
    }

    const res = await commitTransaction(params.db, {
      shop: params.shop,
      sessionId: params.sessionId,
      idempotencyKey: params.idempotencyKey,
      txType: 'JOB_CARD_INVOICE',
      sourceChannel: 'JOB_CARD',
      businessDateIst: params.businessDateIst,
      partyId: card.partyId,
      partyName: card.customerName,
      items: card.items.map((it) => ({
        inventoryItemId: it.inventoryItemId ?? null,
        itemName: it.description,
        qtyMilli: it.qtyMilli,
        unitLabel: it.unitLabel,
        unitPricePaise: it.unitPricePaise,
        itemKind: it.itemKind === 'SPARE_PART' ? ('SPARE_PART' as const) : ('LABOR_CHARGE' as const),
      })),
      totalAmountPaise: card.effectiveTotalPaise,
      paymentLegs: allLegs,
      jobCardId: card.id,
      skipStockDeduction: true, // Spare parts already deducted in Stage 2!
    });
    committedTx = res.transaction;
  }

  const jobTiming = await params.db
    .prepare(`SELECT promised_at_ms, promised_date_ist FROM job_cards WHERE shop_id = ?1 AND id = ?2 LIMIT 1`)
    .bind(params.shop.id, card.id)
    .first<{ promised_at_ms: number | null; promised_date_ist: string | null }>();
  const deliveredOnTime = jobTiming?.promised_at_ms
    ? nowMs <= jobTiming.promised_at_ms
    : jobTiming?.promised_date_ist
      ? params.businessDateIst <= jobTiming.promised_date_ist
      : true;

  await params.db.batch([
    params.db
      .prepare(
        `UPDATE job_cards
         SET status = 'DELIVERED', balance_due_paise = 0, delivered_at_ms = ?1,
             settled_transaction_id = ?2, updated_at_ms = ?1
         WHERE shop_id = ?3 AND id = ?4`
      )
      .bind(nowMs, committedTx?.id ?? null, params.shop.id, card.id),
    params.db
      .prepare(
        `INSERT INTO audit_logs (
          id, shop_id, actor_session_id, action_type, entity_type, entity_id,
          before_snapshot_json, after_snapshot_json, created_at_ms
        ) VALUES (?1, ?2, ?3, 'JOB_STAGE_CHANGED', 'JOB_CARD', ?4, ?5, ?6, ?7)`
      )
      .bind(
        generateUlid(nowMs),
        params.shop.id,
        params.sessionId,
        card.id,
        JSON.stringify({ status: card.status }),
        JSON.stringify({ status: 'DELIVERED', settledTransactionId: committedTx?.id ?? null }),
        nowMs
      ),
    buildJobDeliveredRollupStatement({
      db: params.db,
      shopId: params.shop.id,
      businessDateIst: params.businessDateIst,
      deliveredOnTime,
      nowMs,
    }),
  ]);

  const updated = (await getJobCardById(params.db, params.shop.id, card.id))!;
  return { jobCard: updated, transaction: committedTx };
}
