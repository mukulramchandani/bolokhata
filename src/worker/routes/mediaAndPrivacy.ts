// src/worker/routes/mediaAndPrivacy.ts
import { Hono } from 'hono';
import { z } from 'zod';
import { generateUlid } from '@shared/ulid';
import type { AiUsageSummaryDto } from '@shared/contracts';
import type { HonoAppEnv } from '../env';
import { getOrInitShopQuota } from '../middleware/quotaGuard';
import { sha256Hex } from '../middleware/requestContext';
import { clearSessionCookie, sessionAuthMiddleware } from '../middleware/sessionAuth';

function constantTimePrefixMatch(fullKey: string, requiredPrefix: string): boolean {
  if (fullKey.length < requiredPrefix.length) return false;
  let diff = 0;
  for (let i = 0; i < requiredPrefix.length; i++) {
    diff |= fullKey.charCodeAt(i) ^ requiredPrefix.charCodeAt(i);
  }
  return diff === 0;
}

export const mediaRoutes = new Hono<HonoAppEnv>();
mediaRoutes.use('*', sessionAuthMiddleware);

mediaRoutes.get('/*', async (c) => {
  const auth = c.get('auth')!;
  const prefix = '/api/media/';
  const rawPath = new URL(c.req.url).pathname;
  const key = rawPath.startsWith(prefix) ? decodeURIComponent(rawPath.slice(prefix.length)) : '';
  const allowedPrefix = `shops/${auth.shop.id}/`;

  if (!key || !constantTimePrefixMatch(key, allowedPrefix) || key.includes('..')) {
    return c.json(
      {
        ok: false,
        requestId: c.get('requestId'),
        error: { code: 'AUTH_REQUIRED', message: 'Forbidden media path.' },
      },
      403
    );
  }

  const obj = await c.env.MEDIA_BUCKET.get(key);
  if (!obj) {
    return c.json(
      {
        ok: false,
        requestId: c.get('requestId'),
        error: { code: 'ENTITY_NOT_FOUND', message: 'Media object not found.' },
      },
      404
    );
  }

  const headers = new Headers();
  headers.set('Content-Type', obj.httpMetadata?.contentType ?? 'image/webp');
  headers.set('Cache-Control', 'private, max-age=2592000, immutable');
  headers.set('X-Content-Type-Options', 'nosniff');

  return new Response(obj.body, { status: 200, headers });
});

export const privacyRoutes = new Hono<HonoAppEnv>();
privacyRoutes.use('*', sessionAuthMiddleware);

privacyRoutes.get('/ai-usage', async (c) => {
  const auth = c.get('auth')!;
  const [quota, stats, latest] = await Promise.all([
    getOrInitShopQuota(c, auth.shop.id, auth.shop.isGuest),
    c.env.DB.prepare(
      `SELECT
         COUNT(*) AS total_turns,
         ROUND(AVG(latency_ai_ms)) AS avg_ai_ms,
         SUM(CASE WHEN escalated_asr_provider IS NOT NULL THEN 1 ELSE 0 END) AS asr_count
       FROM voice_turns
       WHERE shop_id = ?1`
    )
      .bind(auth.shop.id)
      .first<{
        total_turns: number | null;
        avg_ai_ms: number | null;
        asr_count: number | null;
      }>(),
    c.env.DB.prepare(
      `SELECT primary_model, tts_provider_used
       FROM voice_turns
       WHERE shop_id = ?1
       ORDER BY created_at_ms DESC
       LIMIT 1`
    )
      .bind(auth.shop.id)
      .first<{
        primary_model: string | null;
        tts_provider_used: string | null;
      }>(),
  ]);

  const data: AiUsageSummaryDto = {
    quota,
    voiceTurnsTotal: Number(stats?.total_turns ?? 0),
    avgAiLatencyMs:
      stats?.avg_ai_ms !== null && stats?.avg_ai_ms !== undefined
        ? Number(stats.avg_ai_ms)
        : null,
    asrEscalationsCount: Number(stats?.asr_count ?? 0),
    lastPrimaryModel: latest?.primary_model ?? null,
    lastTtsProvider: latest?.tts_provider_used ?? null,
  };

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data,
  });
});

privacyRoutes.get('/export', async (c) => {
  const auth = c.get('auth')!;
  const shopId = auth.shop.id;
  const nowMs = Date.now();

  const [
    shopRow,
    consents,
    parties,
    transactions,
    transactionItems,
    jobCards,
    jobCardItems,
    inventoryItems,
    expenses,
    gallaReconciliations,
  ] = await Promise.all([
    c.env.DB.prepare(`SELECT * FROM shops WHERE id = ?1`).bind(shopId).first(),
    c.env.DB.prepare(`SELECT * FROM dpdp_consents WHERE shop_id = ?1`).bind(shopId).all(),
    c.env.DB.prepare(`SELECT * FROM parties WHERE shop_id = ?1`).bind(shopId).all(),
    c.env.DB.prepare(`SELECT * FROM transactions WHERE shop_id = ?1`).bind(shopId).all(),
    c.env.DB.prepare(`SELECT * FROM transaction_items WHERE shop_id = ?1`).bind(shopId).all(),
    c.env.DB.prepare(`SELECT * FROM job_cards WHERE shop_id = ?1`).bind(shopId).all(),
    c.env.DB.prepare(`SELECT * FROM job_card_items WHERE shop_id = ?1`).bind(shopId).all(),
    c.env.DB.prepare(`SELECT * FROM inventory_items WHERE shop_id = ?1`).bind(shopId).all(),
    c.env.DB.prepare(`SELECT * FROM expenses WHERE shop_id = ?1`).bind(shopId).all(),
    c.env.DB.prepare(`SELECT * FROM galla_reconciliations WHERE shop_id = ?1`).bind(shopId).all(),
  ]);

  const mediaKeys: string[] = [];
  let cursor: string | undefined;
  do {
    const listed = await c.env.MEDIA_BUCKET.list({
      prefix: `shops/${shopId}/`,
      limit: 500,
      cursor,
    });
    for (const o of listed.objects) {
      mediaKeys.push(`/api/media/${o.key}`);
    }
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);

  await c.env.DB.prepare(
    `INSERT INTO audit_logs (
      id, shop_id, actor_session_id, action_type, entity_type, entity_id,
      before_snapshot_json, after_snapshot_json, created_at_ms
    ) VALUES (?1, ?2, ?3, 'DPDP_DATA_EXPORTED', 'SHOP', ?2, NULL, ?4, ?5)`
  )
    .bind(
      generateUlid(nowMs),
      shopId,
      auth.sessionId,
      JSON.stringify({ mediaCount: mediaKeys.length }),
      nowMs
    )
    .run();

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: nowMs,
    data: {
      exportedAtIso: new Date(nowMs).toISOString(),
      dpdpNoticeVersion: 'DPDP-V1.0-2026-12',
      shop: shopRow,
      dpdpConsents: consents.results ?? [],
      parties: parties.results ?? [],
      transactions: transactions.results ?? [],
      transactionItems: transactionItems.results ?? [],
      jobCards: jobCards.results ?? [],
      jobCardItems: jobCardItems.results ?? [],
      inventoryItems: inventoryItems.results ?? [],
      expenses: expenses.results ?? [],
      gallaReconciliations: gallaReconciliations.results ?? [],
      mediaUrls: mediaKeys,
    },
  });
});

const EraseBodySchema = z.object({
  confirmText: z.literal('DELETE'),
});

privacyRoutes.post('/erase', async (c) => {
  const auth = c.get('auth')!;
  EraseBodySchema.parse(await c.req.json());

  const shopId = auth.shop.id;
  const nowMs = Date.now();
  const anonymizedShopHash = await sha256Hex(shopId);

  // 1. Delete all R2 objects under shops/{shopId}/ in batches of 500
  let cursor: string | undefined;
  do {
    const listed = await c.env.MEDIA_BUCKET.list({
      prefix: `shops/${shopId}/`,
      limit: 500,
      cursor,
    });
    const keys = listed.objects.map((o) => o.key);
    if (keys.length > 0) {
      await c.env.MEDIA_BUCKET.delete(keys);
    }
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);

  // 2. Delete shop (cascades across all child tables) + write zero-PII audit tombstone
  await c.env.DB.batch([
    c.env.DB.prepare(`DELETE FROM audit_logs WHERE shop_id = ?1`).bind(shopId),
    c.env.DB.prepare(`DELETE FROM shops WHERE id = ?1`).bind(shopId),
    c.env.DB.prepare(
      `INSERT INTO audit_logs (
        id, shop_id, actor_session_id, action_type, entity_type, entity_id,
        before_snapshot_json, after_snapshot_json, created_at_ms
      ) VALUES (?1, ?2, NULL, 'DPDP_ACCOUNT_ERASED', 'SHOP_TOMBSTONE', ?2, NULL, ?3, ?4)`
    ).bind(
      generateUlid(nowMs),
      anonymizedShopHash.slice(0, 26),
      JSON.stringify({ erasedAtMs: nowMs, standard: 'DPDP_2026' }),
      nowMs
    ),
  ]);

  clearSessionCookie(c);

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: nowMs,
    data: {
      erased: true,
      tombstoneId: anonymizedShopHash.slice(0, 26),
      clearLocalStores: true,
    },
  });
});
