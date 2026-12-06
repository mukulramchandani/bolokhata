// src/worker/routes/analytics.ts
import { Hono } from 'hono';
import { AnalyticsRangeSchema, ItemAnalyticsLensSchema } from '@shared/contracts';
import type { HonoAppEnv } from '../env';
import { sessionAuthMiddleware } from '../middleware/sessionAuth';
import {
  getPartiesAgingAnalytics,
  getReorderDraftGroups,
  getStoreAnalyticsItems,
  getStoreAnalyticsOverview,
} from '../domain/analyticsQueryService';

export const analyticsRoutes = new Hono<HonoAppEnv>();

analyticsRoutes.use('*', sessionAuthMiddleware);

analyticsRoutes.get('/overview', async (c) => {
  const auth = c.get('auth')!;
  const range = AnalyticsRangeSchema.parse(c.req.query('range') || '7D');
  const month = c.req.query('month');

  const data = await getStoreAnalyticsOverview({
    db: c.env.DB,
    shop: auth.shop,
    range,
    month: month || undefined,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data,
  });
});

analyticsRoutes.get('/items', async (c) => {
  const auth = c.get('auth')!;
  const range = AnalyticsRangeSchema.parse(c.req.query('range') || '30D');
  const lens = ItemAnalyticsLensSchema.parse(c.req.query('lens') || 'FAST_QTY');
  const month = c.req.query('month');

  const data = await getStoreAnalyticsItems({
    db: c.env.DB,
    shopId: auth.shop.id,
    range,
    lens,
    month: month || undefined,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data,
  });
});

analyticsRoutes.get('/reorder-draft', async (c) => {
  const auth = c.get('auth')!;
  const rawCover = Number(c.req.query('coverDaysTarget') || '14');
  const coverDaysTarget = Number.isFinite(rawCover) ? rawCover : 14;

  const data = await getReorderDraftGroups({
    db: c.env.DB,
    shop: auth.shop,
    coverDaysTarget,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data,
  });
});

analyticsRoutes.get('/parties-aging', async (c) => {
  const auth = c.get('auth')!;
  const range = AnalyticsRangeSchema.parse(c.req.query('range') || '30D');
  const month = c.req.query('month');

  const data = await getPartiesAgingAnalytics({
    db: c.env.DB,
    shop: auth.shop,
    range,
    month: month || undefined,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data,
  });
});
