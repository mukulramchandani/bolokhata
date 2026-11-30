import { Hono } from 'hono';
import { getTodayIstIso } from '../../shared/date';
import type {
  BootstrapResponse,
  MemorySnapshotDTO,
  RuntimeCapabilities,
} from '../../shared/types';
import { getLedgerRepository, type LedgerRepository } from '../db';
import {
  type Env,
  hasConfiguredApiKey,
  isLiveGeminiEnabled,
} from '../env';

export const bootstrapRoutes = new Hono<{ Bindings: Env }>();

function buildCapabilities(
  env: Env,
  repo: LedgerRepository,
): RuntimeCapabilities {
  const geminiKeyConfigured = hasConfiguredApiKey(env.GEMINI_API_KEY);
  const gcpTtsKeyConfigured = hasConfiguredApiKey(env.GCP_TTS_API_KEY);
  const aiMode = isLiveGeminiEnabled(env) ? 'gemini_live' : 'prototype_demo';

  const statusMessage =
    aiMode === 'gemini_live'
      ? 'Gemini Live Voice AI active'
      : 'GEMINI_API_KEY not set — running full Prototype Demo Engine locally';

  return {
    aiMode,
    storageMode: repo.storageMode,
    geminiKeyConfigured,
    gcpTtsKeyConfigured,
    statusMessage,
  };
}

async function loadBootstrapData(
  env: Env,
  repo: LedgerRepository,
  shopId: string,
): Promise<BootstrapResponse> {
  await repo.ensureDemoShopSeeded(shopId);
  const shop = await repo.getShopById(shopId);
  if (!shop) {
    throw new Error(`Shop "${shopId}" not found.`);
  }

  const todayIst = getTodayIstIso();
  const [stats, transactions, dueReminders, customers, demoSamples, snapshot] =
    await Promise.all([
      repo.getShopStats(shop.id, todayIst),
      repo.getRecentTransactions(shop.id, shop, 60),
      repo.getDueReminders(shop.id, shop, todayIst),
      repo.getCustomersWithPending(shop.id, 25),
      repo.getDemoVoiceSamples(shop.id),
      repo.storageMode === 'memory' && repo.exportSnapshot
        ? repo.exportSnapshot(shop.id)
        : Promise.resolve(undefined),
    ]);

  return {
    shop,
    stats,
    transactions,
    dueReminders,
    customers,
    demoSamples,
    capabilities: buildCapabilities(env, repo),
    ...(snapshot ? { memorySnapshot: snapshot } : {}),
  };
}

bootstrapRoutes.get('/bootstrap', async (c) => {
  const shopId = c.req.query('shopId') || 'demo_shop_1';
  const repo = getLedgerRepository(c.env);
  const payload = await loadBootstrapData(c.env, repo, shopId);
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

  const repo = getLedgerRepository(c.env);
  await repo.resetShopToDemo(shopId);
  const payload = await loadBootstrapData(c.env, repo, shopId);
  return c.json(payload);
});

bootstrapRoutes.post('/demo/hydrate', async (c) => {
  const body = (await c.req.json()) as {
    shopId?: string;
    snapshot?: MemorySnapshotDTO;
  };
  const shopId = body?.shopId?.trim() || 'demo_shop_1';
  const repo = getLedgerRepository(c.env);

  if (repo.storageMode === 'memory' && repo.importSnapshot && body?.snapshot) {
    await repo.importSnapshot(shopId, body.snapshot);
  }

  const payload = await loadBootstrapData(c.env, repo, shopId);
  return c.json(payload);
});

bootstrapRoutes.get('/demo/samples', async (c) => {
  const shopId = c.req.query('shopId') || 'demo_shop_1';
  const repo = getLedgerRepository(c.env);
  await repo.ensureDemoShopSeeded(shopId);
  const samples = await repo.getDemoVoiceSamples(shopId);
  return c.json({ samples });
});

bootstrapRoutes.patch('/shop', async (c) => {
  const body = (await c.req.json()) as { shopId?: string; upiId?: string };
  const shopId = body?.shopId || 'demo_shop_1';
  const upiId = (body?.upiId || '').trim();

  if (!upiId || !upiId.includes('@')) {
    return c.json(
      { error: 'Please enter a valid UPI ID (e.g. name@bank).' },
      400,
    );
  }

  const repo = getLedgerRepository(c.env);
  await repo.ensureDemoShopSeeded(shopId);
  const updatedShop = await repo.updateShopUpiId(shopId, upiId);
  if (!updatedShop) {
    return c.json({ error: 'Shop not found.' }, 404);
  }

  const todayIst = getTodayIstIso();
  const [transactions, dueReminders, snapshot] = await Promise.all([
    repo.getRecentTransactions(shopId, updatedShop, 60),
    repo.getDueReminders(shopId, updatedShop, todayIst),
    repo.storageMode === 'memory' && repo.exportSnapshot
      ? repo.exportSnapshot(shopId)
      : Promise.resolve(undefined),
  ]);

  return c.json({
    shop: updatedShop,
    transactions,
    dueReminders,
    ...(snapshot ? { memorySnapshot: snapshot } : {}),
  });
});
