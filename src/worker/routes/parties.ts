// src/worker/routes/parties.ts
import { Hono } from 'hono';
import { PatchPartyReqSchema, UpsertPartyReqSchema } from '@shared/contracts';
import { getCurrentIstDate } from '@shared/istDate';
import { buildUpiUri, buildWhatsAppUdhaarReminder } from '@shared/whatsappTemplates';
import type { HonoAppEnv } from '../env';
import { sessionAuthMiddleware } from '../middleware/sessionAuth';
import {
  findOrCreateParty,
  listShopParties,
  listTransactions,
  updatePartyProfile,
} from '../domain/ledgerService';

export const partyRoutes = new Hono<HonoAppEnv>();

partyRoutes.use('*', sessionAuthMiddleware);

partyRoutes.get('/', async (c) => {
  const auth = c.get('auth')!;
  const typeFilter = c.req.query('type');
  const dueFilter = c.req.query('filter');
  const todayIst = getCurrentIstDate();

  let parties = await listShopParties(c.env.DB, auth.shop.id);
  if (typeFilter === 'CUSTOMER' || typeFilter === 'SUPPLIER') {
    parties = parties.filter((p) => p.partyType === typeFilter || p.partyType === 'BOTH');
  }
  if (dueFilter === 'DUE_TODAY') {
    parties = parties.filter(
      (p) => p.receivablePaise > 0 && p.nextDueDateIst && p.nextDueDateIst <= todayIst
    );
  } else if (dueFilter === 'OVERDUE') {
    parties = parties.filter(
      (p) => p.receivablePaise > 0 && p.nextDueDateIst && p.nextDueDateIst < todayIst
    );
  }

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: parties,
  });
});

partyRoutes.post('/', async (c) => {
  const auth = c.get('auth')!;
  const body = UpsertPartyReqSchema.parse(await c.req.json());

  const party = await findOrCreateParty({
    db: c.env.DB,
    shopId: auth.shop.id,
    displayName: body.displayName,
    disambiguatorTag: body.disambiguatorTag ?? null,
    partyType: body.partyType,
    phoneE164: body.phoneE164 ?? null,
    preferredLocale: body.preferredLocale ?? null,
    gstin: body.gstin ?? null,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: party,
  });
});

partyRoutes.patch('/:id', async (c) => {
  const auth = c.get('auth')!;
  const partyId = c.req.param('id');
  const body = PatchPartyReqSchema.parse(await c.req.json());

  const party = await updatePartyProfile({
    db: c.env.DB,
    shopId: auth.shop.id,
    partyId,
    patch: {
      displayName: body.displayName,
      disambiguatorTag: body.disambiguatorTag,
      partyType: body.partyType,
      phoneE164: body.phoneE164,
      preferredLocale: body.preferredLocale,
      gstin: body.gstin,
    },
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: party,
  });
});

partyRoutes.get('/:id/ledger', async (c) => {
  const auth = c.get('auth')!;
  const partyId = c.req.param('id');
  const limit = Number(c.req.query('limit') || '50');

  const parties = await listShopParties(c.env.DB, auth.shop.id);
  const party = parties.find((p) => p.id === partyId);
  if (!party) {
    return c.json(
      {
        ok: false,
        requestId: c.get('requestId'),
        error: { code: 'ENTITY_NOT_FOUND', message: 'Party not found.' },
      },
      404
    );
  }

  const transactions = await listTransactions({
    db: c.env.DB,
    shopId: auth.shop.id,
    partyId: party.id,
    limit: Number.isFinite(limit) ? limit : 50,
  });

  const upiUri =
    auth.shop.upiVpa && party.receivablePaise > 0
      ? buildUpiUri({
          upiVpa: auth.shop.upiVpa,
          payeeName: auth.shop.upiPayeeName || auth.shop.shopName,
          amountPaise: party.receivablePaise,
          note: `${auth.shop.shopName} Khata`,
        })
      : undefined;

  const whatsappReminderText =
    party.receivablePaise > 0
      ? buildWhatsAppUdhaarReminder({
          locale: party.preferredLocale ?? auth.shop.preferredLocale,
          shopName: auth.shop.shopName,
          partyName: party.fullLabel,
          receivablePaise: party.receivablePaise,
          dueDateIst: party.nextDueDateIst,
          upiUri,
        })
      : null;

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: {
      party,
      transactions,
      upiUri: upiUri ?? null,
      whatsappReminderText,
    },
  });
});

partyRoutes.post('/:id/mark-reminded', async (c) => {
  const auth = c.get('auth')!;
  const partyId = c.req.param('id');
  const nowMs = Date.now();

  await c.env.DB.prepare(
    `UPDATE parties SET last_reminder_sent_at_ms = ?1, updated_at_ms = ?1 WHERE shop_id = ?2 AND id = ?3`
  )
    .bind(nowMs, auth.shop.id, partyId)
    .run();

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: nowMs,
    data: { partyId, remindedAtMs: nowMs },
  });
});
