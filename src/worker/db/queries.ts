import { normalizeLocale } from '../../shared/languages';
import type {
  CustomerDTO,
  ReminderItemDTO,
  ShopDTO,
  ShopStatsDTO,
  SupportedLocale,
  TransactionDTO,
  TransactionType,
} from '../../shared/types';
import {
  type CustomerRow,
  mapReminderRow,
  mapShopRow,
  mapTransactionRow,
  safeJsonArray,
  type ShopRow,
  type TransactionRow,
  type VoiceTurnRow,
} from './repository';

export type { CustomerRow, ShopRow, TransactionRow, VoiceTurnRow };
export { mapShopRow, mapTransactionRow };

export async function getShopById(
  db: D1Database,
  shopId: string,
): Promise<ShopDTO | null> {
  const row = await db
    .prepare(
      'SELECT id, name, owner_name, upi_id, default_language, created_at FROM shops WHERE id = ?',
    )
    .bind(shopId)
    .first<ShopRow>();

  return row ? mapShopRow(row) : null;
}

export async function updateShopUpiId(
  db: D1Database,
  shopId: string,
  upiId: string,
): Promise<ShopDTO | null> {
  await db
    .prepare('UPDATE shops SET upi_id = ? WHERE id = ?')
    .bind(upiId.trim(), shopId)
    .run();
  return getShopById(db, shopId);
}

export async function getCustomersWithPending(
  db: D1Database,
  shopId: string,
  limit = 25,
): Promise<CustomerDTO[]> {
  const { results } = await db
    .prepare(
      `SELECT
         c.id,
         c.shop_id,
         c.display_name,
         c.normalized_name,
         c.aliases_json,
         c.phone,
         c.preferred_language,
         c.created_at,
         COALESCE(SUM(CASE WHEN t.type = 'UDHAAR_GIVEN' AND t.status = 'ACTIVE' THEN t.total_amount ELSE 0 END), 0) AS pending_udhaar
       FROM customers c
       LEFT JOIN transactions t ON t.customer_id = c.id AND t.shop_id = c.shop_id
       WHERE c.shop_id = ?
       GROUP BY c.id
       ORDER BY pending_udhaar DESC, c.created_at DESC
       LIMIT ?`,
    )
    .bind(shopId, limit)
    .all<CustomerRow>();

  return (results ?? []).map((row) => ({
    id: row.id,
    displayName: row.display_name,
    aliases: safeJsonArray<string>(row.aliases_json, []),
    phone: row.phone,
    preferredLanguage: normalizeLocale(row.preferred_language),
    pendingUdhaar: Number(row.pending_udhaar ?? 0),
  }));
}

export async function createCustomer(
  db: D1Database,
  params: {
    id: string;
    shopId: string;
    displayName: string;
    normalizedName: string;
    aliases?: string[];
    phone?: string | null;
    preferredLanguage: SupportedLocale;
    createdAt: number;
  },
): Promise<CustomerDTO> {
  const aliases = params.aliases ?? [];
  await db
    .prepare(
      `INSERT INTO customers (id, shop_id, display_name, normalized_name, aliases_json, phone, preferred_language, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      params.id,
      params.shopId,
      params.displayName,
      params.normalizedName,
      JSON.stringify(aliases),
      params.phone ?? null,
      params.preferredLanguage,
      params.createdAt,
    )
    .run();

  return {
    id: params.id,
    displayName: params.displayName,
    aliases,
    phone: params.phone ?? null,
    preferredLanguage: params.preferredLanguage,
    pendingUdhaar: 0,
  };
}

export async function updateCustomerPhone(
  db: D1Database,
  shopId: string,
  customerId: string,
  phone: string | null,
): Promise<void> {
  await db
    .prepare('UPDATE customers SET phone = ? WHERE shop_id = ? AND id = ?')
    .bind(phone, shopId, customerId)
    .run();
}

export async function getShopStats(
  db: D1Database,
  shopId: string,
  todayIst: string,
): Promise<ShopStatsDTO> {
  const row = await db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN business_date = ? AND status != 'UNDONE' AND type = 'SALE_CASH' THEN total_amount ELSE 0 END), 0) AS today_cash,
         COALESCE(SUM(CASE WHEN business_date = ? AND status != 'UNDONE' AND type IN ('SALE_UPI', 'UDHAAR_SETTLED') THEN total_amount ELSE 0 END), 0) AS today_upi,
         COALESCE(SUM(CASE WHEN business_date = ? AND status != 'UNDONE' AND type = 'UDHAAR_GIVEN' THEN total_amount ELSE 0 END), 0) AS today_new_udhaar,
         COALESCE(SUM(CASE WHEN type = 'UDHAAR_GIVEN' AND status = 'ACTIVE' THEN total_amount ELSE 0 END), 0) AS total_pending_udhaar,
         COALESCE(SUM(CASE WHEN type = 'UDHAAR_GIVEN' AND status = 'ACTIVE' AND due_date IS NOT NULL AND due_date <= ? THEN 1 ELSE 0 END), 0) AS due_today_count
       FROM transactions
       WHERE shop_id = ?`,
    )
    .bind(todayIst, todayIst, todayIst, todayIst, shopId)
    .first<{
      today_cash: number;
      today_upi: number;
      today_new_udhaar: number;
      total_pending_udhaar: number;
      due_today_count: number;
    }>();

  return {
    todayCash: Number(row?.today_cash ?? 0),
    todayUpi: Number(row?.today_upi ?? 0),
    todayNewUdhaar: Number(row?.today_new_udhaar ?? 0),
    totalPendingUdhaar: Number(row?.total_pending_udhaar ?? 0),
    dueTodayCount: Number(row?.due_today_count ?? 0),
    todayIst,
  };
}

export async function getRecentTransactions(
  db: D1Database,
  shopId: string,
  shop: ShopDTO,
  limit = 60,
): Promise<TransactionDTO[]> {
  const { results } = await db
    .prepare(
      `SELECT t.*, c.phone AS customer_phone
       FROM transactions t
       LEFT JOIN customers c ON c.id = t.customer_id
       WHERE t.shop_id = ?
       ORDER BY t.created_at DESC
       LIMIT ?`,
    )
    .bind(shopId, limit)
    .all<TransactionRow>();

  return (results ?? []).map((r) => mapTransactionRow(r, shop));
}

export async function getTransactionById(
  db: D1Database,
  shopId: string,
  txId: string,
  shop: ShopDTO,
): Promise<TransactionDTO | null> {
  const row = await db
    .prepare(
      `SELECT t.*, c.phone AS customer_phone
       FROM transactions t
       LEFT JOIN customers c ON c.id = t.customer_id
       WHERE t.shop_id = ? AND t.id = ?`,
    )
    .bind(shopId, txId)
    .first<TransactionRow>();

  return row ? mapTransactionRow(row, shop) : null;
}

export async function getLatestEditableTransaction(
  db: D1Database,
  shopId: string,
  nowMs: number,
  withinMinutes = 15,
): Promise<TransactionRow | null> {
  const cutoff = nowMs - withinMinutes * 60 * 1000;
  return await db
    .prepare(
      `SELECT t.*, c.phone AS customer_phone
       FROM transactions t
       LEFT JOIN customers c ON c.id = t.customer_id
       WHERE t.shop_id = ? AND t.status = 'ACTIVE' AND t.created_at >= ?
       ORDER BY t.created_at DESC
       LIMIT 1`,
    )
    .bind(shopId, cutoff)
    .first<TransactionRow>();
}

export async function getLatestUndoableTransaction(
  db: D1Database,
  shopId: string,
): Promise<TransactionRow | null> {
  return await db
    .prepare(
      `SELECT t.*, c.phone AS customer_phone
       FROM transactions t
       LEFT JOIN customers c ON c.id = t.customer_id
       WHERE t.shop_id = ? AND t.status != 'UNDONE'
       ORDER BY t.created_at DESC
       LIMIT 1`,
    )
    .bind(shopId)
    .first<TransactionRow>();
}

export async function getActiveUdhaarByCustomer(
  db: D1Database,
  shopId: string,
  customerId: string,
): Promise<TransactionRow[]> {
  const { results } = await db
    .prepare(
      `SELECT t.*, c.phone AS customer_phone
       FROM transactions t
       LEFT JOIN customers c ON c.id = t.customer_id
       WHERE t.shop_id = ? AND t.customer_id = ? AND t.type = 'UDHAAR_GIVEN' AND t.status = 'ACTIVE'
       ORDER BY t.created_at ASC`,
    )
    .bind(shopId, customerId)
    .all<TransactionRow>();

  return results ?? [];
}

export async function getDueReminders(
  db: D1Database,
  shopId: string,
  shop: ShopDTO,
  todayIst: string,
): Promise<ReminderItemDTO[]> {
  const { results } = await db
    .prepare(
      `SELECT t.*, c.phone AS customer_phone
       FROM transactions t
       LEFT JOIN customers c ON c.id = t.customer_id
       WHERE t.shop_id = ? AND t.type = 'UDHAAR_GIVEN' AND t.status = 'ACTIVE'
       ORDER BY
         CASE WHEN t.due_date IS NOT NULL AND t.due_date <= ? THEN 0 ELSE 1 END ASC,
         CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END ASC,
         t.due_date ASC,
         t.created_at DESC`,
    )
    .bind(shopId, todayIst)
    .all<TransactionRow>();

  return (results ?? []).map((row) => mapReminderRow(row, shop, todayIst));
}

export async function insertTransaction(
  db: D1Database,
  row: Omit<TransactionRow, 'customer_phone'>,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO transactions (
         id, shop_id, customer_id, customer_name_snapshot, type, items_json,
         total_amount, status, due_date, business_date, detected_language,
         whatsapp_text, source_turn_id, settled_by_tx_id, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      row.id,
      row.shop_id,
      row.customer_id,
      row.customer_name_snapshot,
      row.type,
      row.items_json,
      row.total_amount,
      row.status,
      row.due_date,
      row.business_date,
      row.detected_language,
      row.whatsapp_text,
      row.source_turn_id,
      row.settled_by_tx_id,
      row.created_at,
      row.updated_at,
    )
    .run();
}

export async function updateTransactionFields(
  db: D1Database,
  shopId: string,
  txId: string,
  fields: {
    customer_id: string | null;
    customer_name_snapshot: string;
    type: TransactionType;
    items_json: string;
    total_amount: number;
    due_date: string | null;
    whatsapp_text: string;
    updated_at: number;
  },
): Promise<void> {
  await db
    .prepare(
      `UPDATE transactions
       SET customer_id = ?,
           customer_name_snapshot = ?,
           type = ?,
           items_json = ?,
           total_amount = ?,
           due_date = ?,
           whatsapp_text = ?,
           updated_at = ?
       WHERE shop_id = ? AND id = ?`,
    )
    .bind(
      fields.customer_id,
      fields.customer_name_snapshot,
      fields.type,
      fields.items_json,
      fields.total_amount,
      fields.due_date,
      fields.whatsapp_text,
      fields.updated_at,
      shopId,
      txId,
    )
    .run();
}

export async function markUdhaarsSettled(
  db: D1Database,
  shopId: string,
  udhaarIds: string[],
  settledByTxId: string,
  nowMs: number,
): Promise<void> {
  if (udhaarIds.length === 0) return;
  const statements = udhaarIds.map((id) =>
    db
      .prepare(
        `UPDATE transactions
         SET status = 'SETTLED', settled_by_tx_id = ?, updated_at = ?
         WHERE shop_id = ? AND id = ?`,
      )
      .bind(settledByTxId, nowMs, shopId, id),
  );
  await db.batch(statements);
}

export async function undoTransactionInDb(
  db: D1Database,
  shopId: string,
  txId: string,
  nowMs: number,
): Promise<TransactionRow | null> {
  const existing = await db
    .prepare(
      `SELECT t.*, c.phone AS customer_phone
       FROM transactions t
       LEFT JOIN customers c ON c.id = t.customer_id
       WHERE t.shop_id = ? AND t.id = ?`,
    )
    .bind(shopId, txId)
    .first<TransactionRow>();

  if (!existing) return null;

  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `UPDATE transactions
         SET status = 'UNDONE', updated_at = ?
         WHERE shop_id = ? AND id = ?`,
      )
      .bind(nowMs, shopId, txId),
  ];

  if (existing.type === 'UDHAAR_SETTLED') {
    statements.push(
      db
        .prepare(
          `UPDATE transactions
           SET status = 'ACTIVE', settled_by_tx_id = NULL, updated_at = ?
           WHERE shop_id = ? AND settled_by_tx_id = ?`,
        )
        .bind(nowMs, shopId, txId),
    );
  }

  await db.batch(statements);

  return {
    ...existing,
    status: 'UNDONE',
    updated_at: nowMs,
  };
}

export async function insertVoiceTurn(
  db: D1Database,
  row: VoiceTurnRow,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO voice_turns (
         id, shop_id, parent_turn_id, transcript, detected_language,
         intent, confidence, noise_flag, extracted_json, spoken_reply,
         state, linked_tx_id, latency_ms, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      row.id,
      row.shop_id,
      row.parent_turn_id,
      row.transcript,
      row.detected_language,
      row.intent,
      row.confidence,
      row.noise_flag,
      row.extracted_json,
      row.spoken_reply,
      row.state,
      row.linked_tx_id,
      row.latency_ms,
      row.created_at,
    )
    .run();
}

export async function getPendingVoiceTurn(
  db: D1Database,
  shopId: string,
  turnId: string,
): Promise<VoiceTurnRow | null> {
  return await db
    .prepare(
      `SELECT *
       FROM voice_turns
       WHERE shop_id = ? AND id = ? AND state = 'AWAITING_CLARIFICATION'
       LIMIT 1`,
    )
    .bind(shopId, turnId)
    .first<VoiceTurnRow>();
}

export async function markVoiceTurnResolved(
  db: D1Database,
  shopId: string,
  turnId: string,
): Promise<void> {
  await db
    .prepare(
      `UPDATE voice_turns
       SET state = 'RESOLVED'
       WHERE shop_id = ? AND id = ?`,
    )
    .bind(shopId, turnId)
    .run();
}
