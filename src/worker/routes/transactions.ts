import { Hono } from 'hono';
import { getTodayIstIso } from '../../shared/date';
import { normalizeLocale } from '../../shared/languages';
import type {
  LineItem,
  SupportedLocale,
  TransactionType,
} from '../../shared/types';
import {
  buildFallbackBillMessage,
  formatInr,
  hasValidWhatsAppPhone,
} from '../../shared/whatsapp';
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

function normalizeLineItems(raw: unknown): LineItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (it): it is { name: unknown; qty?: unknown } =>
        Boolean(it) && typeof it === 'object' && 'name' in it,
    )
    .map((it) => {
      const name = String(it.name ?? '').trim();
      const qtyNum =
        typeof it.qty === 'number' && Number.isFinite(it.qty)
          ? Math.round(it.qty)
          : null;
      return {
        name,
        qty: qtyNum && qtyNum > 0 ? qtyNum : null,
      };
    })
    .filter((it) => it.name.length > 0);
}

transactionRoutes.post('/transactions', async (c) => {
  const body = (await c.req.json()) as {
    shopId?: string;
    customerName?: string;
    customerPhone?: string | null;
    totalAmount?: number;
    type?: TransactionType;
    dueDate?: string | null;
    items?: LineItem[];
    detectedLanguage?: SupportedLocale;
  };

  const shopId = body?.shopId?.trim() || 'demo_shop_1';
  const cleanName = (body?.customerName || '').trim();
  const totalAmount = Number(body?.totalAmount);
  const txType =
    body?.type && VALID_TYPES.has(body.type) ? body.type : 'SALE_CASH';

  if (!cleanName) {
    return c.json({ error: 'Customer name is required.' }, 400);
  }
  if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
    return c.json({ error: 'Amount must be greater than ₹0.' }, 400);
  }

  const repo = getLedgerRepository(c.env);
  await repo.ensureDemoShopSeeded(shopId);
  const shop = await repo.getShopById(shopId);
  if (!shop) {
    return c.json({ error: 'Shop not found.' }, 404);
  }

  const nowMs = Date.now();
  const todayIst = getTodayIstIso(nowMs);
  const locale = normalizeLocale(body?.detectedLanguage || shop.defaultLanguage);
  const customers = await repo.getCustomersWithPending(shopId, 50);
  const matched = matchCustomer(cleanName, customers);

  const cleanPhone =
    typeof body?.customerPhone === 'string' && body.customerPhone.trim()
      ? body.customerPhone.trim()
      : null;

  let customerId: string | null = null;
  let customerName = cleanName;
  let resolvedPhone: string | null = cleanPhone;
  if (matched.exactMatch) {
    customerId = matched.exactMatch.id;
    customerName = matched.exactMatch.displayName;
    if (body?.customerPhone !== undefined && cleanPhone !== matched.exactMatch.phone) {
      await repo.updateCustomerPhone(shopId, customerId, cleanPhone);
    } else if (body?.customerPhone === undefined) {
      resolvedPhone = matched.exactMatch.phone;
    }
  } else {
    const created = await repo.createCustomer({
      id: `cust_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
      shopId,
      displayName: cleanName,
      normalizedName:
        normalizeIndianName(cleanName) || cleanName.toLowerCase(),
      aliases: [],
      phone: cleanPhone,
      preferredLanguage: locale,
      createdAt: nowMs,
    });
    customerId = created.id;
    customerName = created.displayName;
  }

  const items = normalizeLineItems(body?.items);
  const roundedAmount = Math.round(totalAmount);
  const dueDate =
    txType === 'UDHAAR_GIVEN' ? body?.dueDate?.trim() || null : null;

  const whatsappText = hasValidWhatsAppPhone(resolvedPhone)
    ? buildFallbackBillMessage({
        shopName: shop.name,
        upiId: shop.upiId,
        customerName,
        type: txType,
        totalAmount: roundedAmount,
        items,
        dueDate,
        locale,
      })
    : '';

  const txId = `tx_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  await repo.insertTransaction({
    id: txId,
    shop_id: shopId,
    customer_id: customerId,
    customer_name_snapshot: customerName,
    type: txType,
    items_json: JSON.stringify(items),
    total_amount: roundedAmount,
    status: 'ACTIVE',
    due_date: dueDate,
    business_date: todayIst,
    detected_language: locale,
    whatsapp_text: whatsappText,
    source_turn_id: null,
    settled_by_tx_id: null,
    created_at: nowMs,
    updated_at: nowMs,
  });

  if (txType === 'UDHAAR_SETTLED' && customerId) {
    const activeRows = await repo.getActiveUdhaarByCustomer(shopId, customerId);
    const toSettle = activeRows
      .filter((r) => r.total_amount <= roundedAmount)
      .slice(0, 1)
      .map((r) => r.id);
    if (toSettle.length > 0) {
      await repo.markUdhaarsSettled(shopId, toSettle, txId, nowMs);
    }
  }

  const [transaction, stats, transactions, dueReminders, updatedCustomers, snapshot] =
    await Promise.all([
      repo.getTransactionById(shopId, txId, shop),
      repo.getShopStats(shopId, todayIst),
      repo.getRecentTransactions(shopId, shop, 60),
      repo.getDueReminders(shopId, shop, todayIst),
      repo.getCustomersWithPending(shopId, 25),
      repo.storageMode === 'memory' && repo.exportSnapshot
        ? repo.exportSnapshot(shopId)
        : Promise.resolve(undefined),
    ]);

  return c.json(
    {
      transaction,
      stats,
      transactions,
      dueReminders,
      customers: updatedCustomers,
      ...(snapshot ? { memorySnapshot: snapshot } : {}),
    },
    201,
  );
});

transactionRoutes.post('/transactions/:id/settle', async (c) => {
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

  const existing = await repo.getTransactionById(shopId, txId, shop);
  if (!existing) {
    return c.json({ error: 'Transaction not found.' }, 404);
  }
  if (existing.type !== 'UDHAAR_GIVEN' || existing.status !== 'ACTIVE') {
    return c.json({ error: 'Only active udhaar entries can be settled.' }, 400);
  }

  const nowMs = Date.now();
  const todayIst = getTodayIstIso(nowMs);
  const settledId = `tx_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const whatsappText = hasValidWhatsAppPhone(existing.customerPhone)
    ? buildFallbackBillMessage({
        shopName: shop.name,
        upiId: shop.upiId,
        customerName: existing.customerName,
        type: 'UDHAAR_SETTLED',
        totalAmount: existing.totalAmount,
        items: existing.items,
        dueDate: null,
        locale: existing.detectedLanguage,
      })
    : '';

  await repo.insertTransaction({
    id: settledId,
    shop_id: shopId,
    customer_id: existing.customerId,
    customer_name_snapshot: existing.customerName,
    type: 'UDHAAR_SETTLED',
    items_json: JSON.stringify(existing.items),
    total_amount: existing.totalAmount,
    status: 'ACTIVE',
    due_date: null,
    business_date: todayIst,
    detected_language: existing.detectedLanguage,
    whatsapp_text: whatsappText,
    source_turn_id: null,
    settled_by_tx_id: null,
    created_at: nowMs,
    updated_at: nowMs,
  });

  await repo.markUdhaarsSettled(shopId, [txId], settledId, nowMs);

  const spokenReply = `${existing.customerName} ka ${formatInr(existing.totalAmount)} udhaar jama kar diya.`;
  const [transaction, stats, transactions, dueReminders, customers, tts, snapshot] =
    await Promise.all([
      repo.getTransactionById(shopId, settledId, shop),
      repo.getShopStats(shopId, todayIst),
      repo.getRecentTransactions(shopId, shop, 60),
      repo.getDueReminders(shopId, shop, todayIst),
      repo.getCustomersWithPending(shopId, 25),
      synthesizeSpeech(c.env, spokenReply, existing.detectedLanguage),
      repo.storageMode === 'memory' && repo.exportSnapshot
        ? repo.exportSnapshot(shopId)
        : Promise.resolve(undefined),
    ]);

  return c.json({
    transaction,
    stats,
    transactions,
    dueReminders,
    customers,
    spokenReply,
    ttsAudioBase64: tts.audioBase64,
    ttsMimeType: tts.mimeType,
    ttsProvider: tts.provider,
    ...(snapshot ? { memorySnapshot: snapshot } : {}),
  });
});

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

  const [stats, transactions, dueReminders, customers, tts, snapshot] =
    await Promise.all([
      repo.getShopStats(shopId, todayIst),
      repo.getRecentTransactions(shopId, shop, 60),
      repo.getDueReminders(shopId, shop, todayIst),
      repo.getCustomersWithPending(shopId, 25),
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
    customers,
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
    customerPhone?: string | null;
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
  const cleanPhone =
    typeof body.customerPhone === 'string' && body.customerPhone.trim()
      ? body.customerPhone.trim()
      : body.customerPhone === null || body.customerPhone === ''
        ? null
        : undefined;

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
          phone: cleanPhone ?? null,
          preferredLanguage: existing.detectedLanguage,
          createdAt: nowMs,
        });
        customerId = created.id;
        customerName = created.displayName;
      }
    }
  }

  if (cleanPhone !== undefined) {
    if (customerId) {
      await repo.updateCustomerPhone(shopId, customerId, cleanPhone);
    } else if (cleanPhone) {
      const newCustId = `cust_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
      const created = await repo.createCustomer({
        id: newCustId,
        shopId,
        displayName: customerName,
        normalizedName:
          normalizeIndianName(customerName) || customerName.toLowerCase(),
        aliases: [],
        phone: cleanPhone,
        preferredLanguage: existing.detectedLanguage,
        createdAt: nowMs,
      });
      customerId = created.id;
      customerName = created.displayName;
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

  const items = Array.isArray(body.items)
    ? normalizeLineItems(body.items)
    : existing.items;

  const effectivePhone =
    cleanPhone !== undefined ? cleanPhone : existing.customerPhone;
  const whatsappText = hasValidWhatsAppPhone(effectivePhone)
    ? buildFallbackBillMessage({
        shopName: shop.name,
        upiId: shop.upiId,
        customerName,
        type: txType,
        totalAmount,
        items,
        dueDate,
        locale: existing.detectedLanguage,
      })
    : '';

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
  const [transaction, stats, transactions, dueReminders, customers, snapshot] =
    await Promise.all([
      repo.getTransactionById(shopId, txId, shop),
      repo.getShopStats(shopId, todayIst),
      repo.getRecentTransactions(shopId, shop, 60),
      repo.getDueReminders(shopId, shop, todayIst),
      repo.getCustomersWithPending(shopId, 25),
      repo.storageMode === 'memory' && repo.exportSnapshot
        ? repo.exportSnapshot(shopId)
        : Promise.resolve(undefined),
    ]);

  return c.json({
    transaction,
    stats,
    transactions,
    dueReminders,
    customers,
    ...(snapshot ? { memorySnapshot: snapshot } : {}),
  });
});
