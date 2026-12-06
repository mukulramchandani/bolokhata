// src/worker/routes/inventory.ts
import { Hono } from 'hono';
import {
  ApproveStockInReqSchema,
  CreateInventoryItemReqSchema,
  MergeSkuReqSchema,
  QuickSetItemCostReqSchema,
  UpdateInventoryItemReqSchema,
} from '@shared/contracts';
import { generateUlid } from '@shared/ulid';
import { getCurrentIstDate } from '@shared/istDate';
import type { HonoAppEnv } from '../env';
import { sessionAuthMiddleware } from '../middleware/sessionAuth';
import {
  approveStockInStaging,
  archiveInventoryItem,
  createInventoryItem,
  listInventoryAndStaging,
  listInventoryMovements,
  mergeInventorySkus,
  updateInventoryItem,
  updateInventoryItemCost,
  upsertWalkTalkStock,
} from '../domain/inventoryService';
import { validateImageMagicBytes } from './snap';
import { GeminiMultimodalAdapter } from '../ai/geminiAdapter';
import { buildCompactShopContext } from '../ai/contextBuilder';
import { normalizeSpokenUnitAndQty } from '../domain/guardrails';
import { rupeesToPaise } from '@shared/currency';

export const inventoryRoutes = new Hono<HonoAppEnv>();

inventoryRoutes.use('*', sessionAuthMiddleware);

inventoryRoutes.get('/', async (c) => {
  const auth = c.get('auth')!;
  const lowStockOnly = c.req.query('lowStockOnly') === '1';

  const data = await listInventoryAndStaging({
    db: c.env.DB,
    shopId: auth.shop.id,
    lowStockOnly,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data,
  });
});

inventoryRoutes.post('/', async (c) => {
  const auth = c.get('auth')!;
  const body = CreateInventoryItemReqSchema.parse(await c.req.json());

  const item = await createInventoryItem({
    db: c.env.DB,
    shopId: auth.shop.id,
    sessionId: auth.sessionId,
    businessDateIst: getCurrentIstDate(),
    input: body,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: item,
  });
});

inventoryRoutes.post('/walk-talk-photo', async (c) => {
  const auth = c.get('auth')!;
  const fd = await c.req.formData();
  const imagePart = fd.get('image');
  const audioPart = fd.get('audio');
  const businessDateIst = (fd.get('businessDateIst') as string | null) || getCurrentIstDate();

  if (!(imagePart instanceof File) || imagePart.size === 0 || imagePart.size > 358_400) {
    return c.json(
      {
        ok: false,
        requestId: c.get('requestId'),
        error: { code: 'MEDIA_TOO_LARGE', message: 'Shelf photo must be <= 350 KB.' },
      },
      413
    );
  }

  const imageBytes = await imagePart.arrayBuffer();
  const mime = validateImageMagicBytes(imageBytes);
  if (!mime) {
    return c.json(
      {
        ok: false,
        requestId: c.get('requestId'),
        error: { code: 'VALIDATION_ERROR', message: 'Only WebP or JPEG shelf photos allowed.' },
      },
      400
    );
  }

  let audioBytes: ArrayBuffer | null = null;
  let audioMime: string | null = null;
  try {
    if (audioPart instanceof File && audioPart.size > 0 && audioPart.size <= 2_000_000) {
      audioBytes = await audioPart.arrayBuffer();
      audioMime = audioPart.type || 'audio/webm';
    }

    const shelfId = generateUlid();
    const ext = mime === 'image/webp' ? 'webp' : 'jpg';
    const r2Key = `shops/${auth.shop.id}/inventory/${shelfId}/shelf.${ext}`;
    await c.env.MEDIA_BUCKET.put(r2Key, imageBytes, { httpMetadata: { contentType: mime } });

    const shopContext = await buildCompactShopContext({ db: c.env.DB, shop: auth.shop });
    const gemini = new GeminiMultimodalAdapter({
      geminiApiKey: c.env.GEMINI_API_KEY,
      gcpVertexServiceAccountJson: c.env.GCP_VERTEX_SERVICE_ACCOUNT_JSON,
      gcpRegion: c.env.GCP_REGION || 'asia-south1',
    });

    const { result } = await gemini.extractSnapBill({
      imageBytes,
      imageMimeType: mime,
      audioBytes,
      audioMimeType: audioMime,
      shopContext,
      shopLocale: auth.shop.preferredLocale,
      documentRoleHint: 'AUTO',
    });

    const updatedItems = await upsertWalkTalkStock({
      db: c.env.DB,
      shopId: auth.shop.id,
      businessDateIst,
      shelfPhotoR2Key: r2Key,
      counts: result.items.map((it) => {
        const { qtyMilli, unitLabel } = normalizeSpokenUnitAndQty(
          it.qty,
          it.unit,
          result.voice_note_transcript ?? ''
        );
        return {
          itemName: it.normalized_name,
          qtyMilli,
          unitLabel,
          sellingPricePaise: it.mrp_inr != null ? rupeesToPaise(it.mrp_inr) : undefined,
        };
      }),
    });

    return c.json({
      ok: true,
      requestId: c.get('requestId'),
      serverTimeMs: Date.now(),
      data: {
        shelfPhotoUrl: `/api/media/${r2Key}`,
        updatedItems,
        transcript: result.voice_note_transcript ?? null,
      },
    });
  } finally {
    audioBytes = null;
    void audioBytes;
  }
});

inventoryRoutes.post('/staging/:id/approve', async (c) => {
  const auth = c.get('auth')!;
  const stagingId = c.req.param('id');
  const body = ApproveStockInReqSchema.parse(await c.req.json());

  const res = await approveStockInStaging({
    db: c.env.DB,
    shop: auth.shop,
    sessionId: auth.sessionId,
    stagingId,
    idempotencyKey: body.idempotencyKey,
    businessDateIst: body.businessDateIst || getCurrentIstDate(),
    supplierPartyId: body.supplierPartyId,
    supplierName: body.supplierName,
    lines: body.lines,
    paymentMode: body.paymentMode,
    finalTotalPaise: body.finalTotalPaise,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: res,
  });
});

inventoryRoutes.post('/staging/:id/discard', async (c) => {
  const auth = c.get('auth')!;
  const stagingId = c.req.param('id');
  const nowMs = Date.now();
  await c.env.DB.prepare(
    `UPDATE stock_in_staging SET status = 'DISCARDED', updated_at_ms = ?1 WHERE shop_id = ?2 AND id = ?3`
  )
    .bind(nowMs, auth.shop.id, stagingId)
    .run();

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: nowMs,
    data: { stagingId, status: 'DISCARDED' },
  });
});

inventoryRoutes.post('/merge', async (c) => {
  const auth = c.get('auth')!;
  const body = MergeSkuReqSchema.parse(await c.req.json());

  const merged = await mergeInventorySkus({
    db: c.env.DB,
    shopId: auth.shop.id,
    sessionId: auth.sessionId,
    sourceItemId: body.sourceItemId,
    targetItemId: body.targetItemId,
    businessDateIst: body.businessDateIst,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: merged,
  });
});

inventoryRoutes.get('/:id/movements', async (c) => {
  const auth = c.get('auth')!;
  const inventoryItemId = c.req.param('id');
  const movements = await listInventoryMovements({
    db: c.env.DB,
    shopId: auth.shop.id,
    inventoryItemId,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: { movements },
  });
});

inventoryRoutes.patch('/:id/cost', async (c) => {
  const auth = c.get('auth')!;
  const inventoryItemId = c.req.param('id');
  const body = QuickSetItemCostReqSchema.parse(await c.req.json());

  const updated = await updateInventoryItemCost({
    db: c.env.DB,
    shopId: auth.shop.id,
    sessionId: auth.sessionId,
    inventoryItemId,
    purchaseUnitPricePaise: body.purchaseUnitPricePaise,
    sellingUnitPricePaise: body.sellingUnitPricePaise,
    referenceDateIst: getCurrentIstDate(),
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: updated,
  });
});

inventoryRoutes.patch('/:id', async (c) => {
  const auth = c.get('auth')!;
  const inventoryItemId = c.req.param('id');
  const body = UpdateInventoryItemReqSchema.parse(await c.req.json());

  const updated = await updateInventoryItem({
    db: c.env.DB,
    shopId: auth.shop.id,
    sessionId: auth.sessionId,
    inventoryItemId,
    businessDateIst: getCurrentIstDate(),
    patch: body,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: updated,
  });
});

inventoryRoutes.delete('/:id', async (c) => {
  const auth = c.get('auth')!;
  const inventoryItemId = c.req.param('id');

  const res = await archiveInventoryItem({
    db: c.env.DB,
    shopId: auth.shop.id,
    sessionId: auth.sessionId,
    inventoryItemId,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: res,
  });
});
