import { Hono } from 'hono';
import { getTodayIstIso } from '../../shared/date';
import type { BootstrapResponse } from '../../shared/types';
import {
  getCustomersWithPending,
  getDueReminders,
  getRecentTransactions,
  getShopById,
  getShopStats,
  updateShopUpiId,
} from '../db/queries';
import { ensureDemoShopSeeded, resetShopToDemo } from '../db/seed';
import type { Env } from '../env';

export const bootstrapRoutes = new Hono<{ Bindings: Env }>();

async function loadBootstrapData(
  db: D1Database,
  shopId: string,
): Promise<BootstrapResponse> {
  await ensureDemoShopSeeded(db, shopId);
  const shop = await getShopById(db, shopId);
  if (!shop) {
    throw new Error(`Shop "${shopId}" not found.`);
  }

  const todayIst = getTodayIstIso();
  const [stats, transactions, dueReminders, customers] = await Promise.all([
    getShopStats(db, shop.id, todayIst),
    getRecentTransactions(db, shop.id, shop, 60),
    getDueReminders(db, shop.id, shop, todayIst),
    getCustomersWithPending(db, shop.id, 25),
  ]);

  return {
    shop,
    stats,
    transactions,
    dueReminders,
    customers,
  };
}

bootstrapRoutes.get('/bootstrap', async (c) => {
  const shopId = c.req.query('shopId') || 'demo_shop_1';
  const payload = await loadBootstrapData(c.env.DB, shopId);
  return c.json(payload);
});

bootstrapRoutes.post('/demo/reset', async (c) => {
  let shopId = 'demo_shop_1';
  try {
    const body = (await c.req.json()) as { shopId?: string };
    if (body?.shopId) shopId = body.shopId;
  } catch {
    // Allow empty POST body defaulting to demo_shop_1
  }

  await resetShopToDemo(c.env.DB, shopId);
  const payload = await loadBootstrapData(c.env.DB, shopId);
  return c.json(payload);
});

bootstrapRoutes.patch('/shop', async (c) => {
  const body = (await c.req.json()) as { shopId?: string; upiId?: string };
  const shopId = body?.shopId || 'demo_shop_1';
  const upiId = (body?.upiId || '').trim();

  if (!upiId || !upiId.includes('@')) {
    return c.json({ error: 'Please enter a valid UPI ID (e.g. name@bank).' }, 400);
  }

  const updatedShop = await updateShopUpiId(c.env.DB, shopId, upiId);
  if (!updatedShop) {
    return c.json({ error: 'Shop not found.' }, 404);
  }

  const todayIst = getTodayIstIso();
  const [transactions, dueReminders] = await Promise.all([
    getRecentTransactions(c.env.DB, shopId, updatedShop, 60),
    getDueReminders(c.env.DB, shopId, updatedShop, todayIst),
  ]);

  return c.json({
    shop: updatedShop,
    transactions,
    dueReminders,
  });
});
