import { Hono } from 'hono';
import { getTodayIstIso } from '../../shared/date';
import { normalizeLocale } from '../../shared/languages';
import type { LineItem, TransactionType } from '../../shared/types';
import { buildFallbackBillMessage, formatInr } from '../../shared/whatsapp';
import { getLedgerRepository } from '../db';
import type { Env } from '../env';
import { synthesizeSpeech } from '../services/tts';
import { matchCustomer, normalizeIndianName } from '../utils/fuzzy';

export const transactionRoutes = new Hono<{ Bindings: Env }>();

const VALID_TYPES = new Set<TransactionType>([
  'SALE_CASH',
  'SALE_UPI',
  'UDHAAR_GIVEN',
  'UDHAAR_SETTLED',
]);

transactionRoutes.post('/transactions/:id/undo', async (c) => {
  const txId = c.req.param('id');
  let shopId = 'demo_shop_1';
  try {
    const body = (await c.req.json()) as { shopId?: string };
    if (body?.shopId) shopId = body.shopId;
  } catch {
    // Default to demo_shop_1
  }

  const repo = getLedgerRepository(c.env);
  await repo.ensureDemoShopSeeded(shopId);
  const shop = await repo.getShopById(shopId);
  if (!shop) {
    return c.json({ error: 'Shop not found.' }, 404);
  }

  const undone = await repo.undoTransactionInDb(shopId, txId, Date.now());
  if (!undone) {
    return c.json({ error: 'Transaction not found.' }, 404);
  }

  const todayIst = getTodayIstIso();
  const locale = normalizeLocale(undone.detected_language);
  const spokenReply = `${undone.customer_name_snapshot} ki ${formatInr(undone.total_amount)} wali entry wapas le li hai.`;

  const [stats, transactions, dueReminders, tts, snapshot] = await Promise.all([
    repo.getShopStats(shopId, todayIst),
    repo.getRecentTransactions(shopId, shop, 60),
    repo.getDueReminders(shopId, shop, todayIst),
    synthesizeSpeech(c.env, spokenReply, locale),
    repo.storageMode === 'memory' && repo.exportSnapshot
      ? repo.exportSnapshot(shopId)
      : Promise.resolve(undefined),
  ]);

  return c.json({
    ok: true,
    stats,
    transactions,
    dueReminders,
    spokenReply,
    ttsAudioBase64: tts.audioBase64,
    ttsMimeType: tts.mimeType,
    ttsProvider: tts.provider,
    ...(snapshot ? { memorySnapshot: snapshot } : {}),
  });
});

transactionRoutes.patch('/transactions/:id', async (c) => {
  const txId = c.req.param('id');
  const body = (await c.req.json()) as {
    shopId?: string;
    customerName?: string;
    totalAmount?: number;
    type?: TransactionType;
    dueDate?: string | null;
    items?: LineItem[];
  };

  const shopId = body?.shopId || 'demo_shop_1';
  const repo = getLedgerRepository(c.env);
  await repo.ensureDemoShopSeeded(shopId);
  const shop = await repo.getShopById(shopId);
  if (!shop) {
    return c.json({ error: 'Shop not found.' }, 404);
  }

  const existing = await repo.getTransactionById(shopId, txId, shop);
  if (!existing) {
    return c.json({ error: 'Transaction not found.' }, 404);
  }

  const nowMs = Date.now();
  let customerId = existing.customerId;
  let customerName = existing.customerName;

  if (
    typeof body.customerName === 'string' &&
    body.customerName.trim().length > 0
  ) {
    const cleanName = body.customerName.trim();
    if (cleanName !== existing.customerName) {
      const customers = await repo.getCustomersWithPending(shopId, 50);
      const matched = matchCustomer(cleanName, customers);
      if (matched.exactMatch) {
        customerId = matched.exactMatch.id;
        customerName = matched.exactMatch.displayName;
      } else {
        const newCustId = `cust_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
        const created = await repo.createCustomer({
          id: newCustId,
          shopId,
          displayName: cleanName,
          normalizedName:
            normalizeIndianName(cleanName) || cleanName.toLowerCase(),
          aliases: [],
          phone: null,
          preferredLanguage: existing.detectedLanguage,
          createdAt: nowMs,
        });
        customerId = created.id;
        customerName = created.displayName;
      }
    }
  }

  const totalAmount =
    typeof body.totalAmount === 'number' &&
    Number.isFinite(body.totalAmount) &&
    body.totalAmount > 0
      ? Math.round(body.totalAmount)
      : existing.totalAmount;

  const txType =
    body.type && VALID_TYPES.has(body.type) ? body.type : existing.type;

  const dueDate =
    txType !== 'UDHAAR_GIVEN'
      ? null
      : body.dueDate !== undefined
        ? body.dueDate || null
        : existing.dueDate;

  const items = Array.isArray(body.items) ? body.items : existing.items;

  const whatsappText = buildFallbackBillMessage({
    shopName: shop.name,
    upiId: shop.upiId,
    customerName,
    type: txType,
    totalAmount,
    items,
    dueDate,
    locale: existing.detectedLanguage,
  });

  await repo.updateTransactionFields(shopId, txId, {
    customer_id: customerId,
    customer_name_snapshot: customerName,
    type: txType,
    items_json: JSON.stringify(items),
    total_amount: totalAmount,
    due_date: dueDate,
    whatsapp_text: whatsappText,
    updated_at: nowMs,
  });

  const todayIst = getTodayIstIso();
  const [transaction, stats, transactions, dueReminders, snapshot] =
    await Promise.all([
      repo.getTransactionById(shopId, txId, shop),
      repo.getShopStats(shopId, todayIst),
      repo.getRecentTransactions(shopId, shop, 60),
      repo.getDueReminders(shopId, shop, todayIst),
      repo.storageMode === 'memory' && repo.exportSnapshot
        ? repo.exportSnapshot(shopId)
        : Promise.resolve(undefined),
    ]);

  return c.json({
    transaction,
    stats,
    transactions,
    dueReminders,
    ...(snapshot ? { memorySnapshot: snapshot } : {}),
  });
});
