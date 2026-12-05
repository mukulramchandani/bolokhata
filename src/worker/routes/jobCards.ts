// src/worker/routes/jobCards.ts
import { Hono } from 'hono';
import {
  AddJobItemReqSchema,
  CreateJobCardReqSchema,
  SettleJobCardReqSchema,
} from '@shared/contracts';
import { generateUlid } from '@shared/ulid';
import type { HonoAppEnv } from '../env';
import { sessionAuthMiddleware } from '../middleware/sessionAuth';
import {
  addJobCardItems,
  createJobCard,
  listJobCards,
  markJobCardReady,
  settleJobCard,
} from '../domain/jobCardService';
import { validateImageMagicBytes } from './snap';

export const jobCardRoutes = new Hono<HonoAppEnv>();

jobCardRoutes.use('*', sessionAuthMiddleware);

jobCardRoutes.get('/', async (c) => {
  const auth = c.get('auth')!;
  const statusParam = c.req.query('status');
  const dueIst = c.req.query('dueIst');
  const statuses = statusParam ? statusParam.split(',').filter(Boolean) : undefined;

  const cards = await listJobCards({
    db: c.env.DB,
    shopId: auth.shop.id,
    statuses,
    dueIst: dueIst || undefined,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: cards,
  });
});

jobCardRoutes.post('/', async (c) => {
  const auth = c.get('auth')!;
  const contentType = c.req.header('content-type') || '';

  let payloadRaw: unknown;
  let intakePhotoKey: string | null = null;

  if (contentType.includes('multipart/form-data')) {
    const fd = await c.req.formData();
    const metaPart = fd.get('meta');
    const photoPart = fd.get('intakeImage');
    if (typeof metaPart !== 'string') {
      return c.json(
        {
          ok: false,
          requestId: c.get('requestId'),
          error: { code: 'VALIDATION_ERROR', message: 'Missing job card meta payload.' },
        },
        400
      );
    }
    payloadRaw = JSON.parse(metaPart);
    if (photoPart instanceof File && photoPart.size > 0) {
      if (photoPart.size > 358_400) {
        return c.json(
          {
            ok: false,
            requestId: c.get('requestId'),
            error: { code: 'MEDIA_TOO_LARGE', message: 'Job intake photo must be <= 350 KB.' },
          },
          413
        );
      }
      const bytes = await photoPart.arrayBuffer();
      const mime = validateImageMagicBytes(bytes);
      if (!mime) {
        return c.json(
          {
            ok: false,
            requestId: c.get('requestId'),
            error: { code: 'VALIDATION_ERROR', message: 'Invalid image format.' },
          },
          400
        );
      }
      const ext = mime === 'image/webp' ? 'webp' : 'jpg';
      intakePhotoKey = `shops/${auth.shop.id}/jobs/${generateUlid()}/intake.${ext}`;
      await c.env.MEDIA_BUCKET.put(intakePhotoKey, bytes, { httpMetadata: { contentType: mime } });
    }
  } else {
    payloadRaw = await c.req.json();
  }

  const body = CreateJobCardReqSchema.parse(payloadRaw);
  const { jobCard, deduplicated } = await createJobCard({
    db: c.env.DB,
    shop: auth.shop,
    sessionId: auth.sessionId,
    idempotencyKey: body.idempotencyKey,
    partyId: body.partyId,
    customerName: body.customerName,
    customerTag: body.customerTag,
    customerPhoneE164: body.customerPhoneE164,
    subjectDescription: body.subjectDescription,
    workInstructions: body.workInstructions,
    promisedDateIst: body.promisedDateIst,
    promisedLabel: body.promisedLabel,
    initialEstimatePaise: body.initialEstimatePaise,
    advancePaidPaise: body.advancePaidPaise,
    advancePaymentMode: body.advancePaymentMode,
    businessDateIst: body.businessDateIst,
    intakePhotoR2Key: intakePhotoKey,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    deduplicated,
    data: jobCard,
  });
});

jobCardRoutes.post('/:id/items', async (c) => {
  const auth = c.get('auth')!;
  const id = c.req.param('id');
  const body = AddJobItemReqSchema.parse(await c.req.json());

  const updated = await addJobCardItems({
    db: c.env.DB,
    shopId: auth.shop.id,
    sessionId: auth.sessionId,
    jobCardId: id,
    businessDateIst: body.businessDateIst,
    items: [
      {
        itemKind: body.itemKind,
        inventoryItemId: body.inventoryItemId,
        description: body.description,
        qtyMilli: body.qtyMilli,
        unitLabel: body.unitLabel,
        unitPricePaise: body.unitPricePaise,
      },
    ],
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: updated,
  });
});

jobCardRoutes.post('/:id/ready', async (c) => {
  const auth = c.get('auth')!;
  const id = c.req.param('id');

  const ready = await markJobCardReady({
    db: c.env.DB,
    shop: auth.shop,
    sessionId: auth.sessionId,
    jobCardId: id,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: ready,
  });
});

jobCardRoutes.post('/:id/settle', async (c) => {
  const auth = c.get('auth')!;
  const id = c.req.param('id');
  const body = SettleJobCardReqSchema.parse(await c.req.json());

  const settled = await settleJobCard({
    db: c.env.DB,
    shop: auth.shop,
    sessionId: auth.sessionId,
    jobCardId: id,
    idempotencyKey: body.idempotencyKey,
    businessDateIst: body.businessDateIst,
    paymentLegs: body.paymentLegs,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: settled,
  });
});
