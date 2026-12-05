// src/worker/routes/transactions.ts
import { Hono } from 'hono';
import {
  ManualTransactionReqSchema,
  PatchTransactionReqSchema,
  UndoReqSchema,
} from '@shared/contracts';
import type { HonoAppEnv } from '../env';
import { sessionAuthMiddleware } from '../middleware/sessionAuth';
import {
  commitTransaction,
  findOrCreateParty,
  listTransactions,
  patchTransaction,
  undoTransaction,
} from '../domain/ledgerService';

export const transactionRoutes = new Hono<HonoAppEnv>();

transactionRoutes.use('*', sessionAuthMiddleware);

transactionRoutes.get('/', async (c) => {
  const auth = c.get('auth')!;
  const dateIst = c.req.query('dateIst');
  const partyId = c.req.query('partyId');
  const limit = Number(c.req.query('limit') || '40');

  const items = await listTransactions({
    db: c.env.DB,
    shopId: auth.shop.id,
    dateIst: dateIst || undefined,
    partyId: partyId || undefined,
    limit: Number.isFinite(limit) ? limit : 40,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: items,
  });
});

transactionRoutes.post('/', async (c) => {
  const auth = c.get('auth')!;
  const body = ManualTransactionReqSchema.parse(await c.req.json());

  let partyId = body.partyId ?? null;
  let partyName = body.newPartyName ?? null;
  let partyGstin: string | null = null;

  if (!partyId && partyName) {
    const p = await findOrCreateParty({
      db: c.env.DB,
      shopId: auth.shop.id,
      displayName: partyName,
      disambiguatorTag: body.newPartyTag ?? null,
      partyType:
        body.txType === 'SUPPLIER_PURCHASE' || body.txType === 'SUPPLIER_PAID'
          ? 'SUPPLIER'
          : 'CUSTOMER',
    });
    partyId = p.id;
    partyName = p.fullLabel;
    partyGstin = p.gstin;
  } else if (partyId) {
    const pRow = await c.env.DB.prepare(
      `SELECT full_label, gstin FROM parties WHERE shop_id = ?1 AND id = ?2`
    )
      .bind(auth.shop.id, partyId)
      .first<{ full_label: string; gstin: string | null }>();
    if (!pRow) {
      return c.json(
        {
          ok: false,
          requestId: c.get('requestId'),
          error: { code: 'ENTITY_NOT_FOUND', message: 'Party not found.' },
        },
        404
      );
    }
    partyName = pRow.full_label;
    partyGstin = pRow.gstin;
  }

  const { transaction, deduplicated } = await commitTransaction(c.env.DB, {
    shop: auth.shop,
    sessionId: auth.sessionId,
    idempotencyKey: body.idempotencyKey,
    txType: body.txType,
    sourceChannel: 'MANUAL_UI',
    businessDateIst: body.businessDateIst,
    partyId,
    partyName,
    partyGstin,
    items: body.items.map((it) => ({
      inventoryItemId: it.inventoryItemId,
      itemName: it.itemName,
      qtyMilli: it.qtyMilli,
      unitLabel: it.unitLabel,
      unitPricePaise: it.unitPricePaise,
      gstRateBps: it.gstRateBps,
    })),
    totalAmountPaise: body.totalAmountPaise,
    paymentLegs: body.paymentLegs,
    isGstInvoice: body.isGstInvoice,
    notes: body.notes,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    deduplicated,
    data: transaction,
  });
});

transactionRoutes.patch('/:id', async (c) => {
  const auth = c.get('auth')!;
  const id = c.req.param('id');
  const body = PatchTransactionReqSchema.parse(await c.req.json());

  const updated = await patchTransaction({
    db: c.env.DB,
    shopId: auth.shop.id,
    sessionId: auth.sessionId,
    transactionId: id,
    patch: body,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: updated,
  });
});

transactionRoutes.post('/:id/undo', async (c) => {
  const auth = c.get('auth')!;
  const id = c.req.param('id');
  const rawBody = await c.req.text();
  const body = rawBody ? UndoReqSchema.parse(JSON.parse(rawBody)) : {};

  const result = await undoTransaction({
    db: c.env.DB,
    shopId: auth.shop.id,
    sessionId: auth.sessionId,
    transactionId: id,
    enforceWindow: !body.forceWindowOverride,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: result,
  });
});
