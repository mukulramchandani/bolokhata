// src/worker/routes/expensesAndGalla.ts
import { Hono } from 'hono';
import {
  CreateExpenseReqSchema,
  PatchExpenseReqSchema,
  ReconcileGallaReqSchema,
  UndoReqSchema,
} from '@shared/contracts';
import { getCurrentIstDate } from '@shared/istDate';
import { buildMunimAiBriefingText } from '@shared/munimBriefing';
import type { HonoAppEnv } from '../env';
import { sessionAuthMiddleware } from '../middleware/sessionAuth';
import { ResilientTtsChain } from '../ai/ttsChain';
import {
  buildCaExportPack,
  computeLiveGallaSummary,
  createExpense,
  listExpenses,
  patchExpense,
  reconcileGalla,
  resolveEffectiveGallaDate,
  undoExpense,
} from '../domain/gallaService';
import { listShopParties, listTransactions } from '../domain/ledgerService';
import { listJobCards } from '../domain/jobCardService';
import { listInventoryAndStaging } from '../domain/inventoryService';

export const expenseRoutes = new Hono<HonoAppEnv>();
expenseRoutes.use('*', sessionAuthMiddleware);

expenseRoutes.post('/', async (c) => {
  const auth = c.get('auth')!;
  const body = CreateExpenseReqSchema.parse(await c.req.json());

  const { expense, deduplicated } = await createExpense({
    db: c.env.DB,
    shopId: auth.shop.id,
    idempotencyKey: body.idempotencyKey,
    category: body.category,
    description: body.description,
    amountPaise: body.amountPaise,
    paymentMode: body.paymentMode,
    businessDateIst: body.businessDateIst,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    deduplicated,
    data: expense,
  });
});

expenseRoutes.post('/:id/undo', async (c) => {
  const auth = c.get('auth')!;
  const id = c.req.param('id');
  const rawBody = await c.req.text();
  const body = rawBody ? UndoReqSchema.parse(JSON.parse(rawBody)) : {};

  const undone = await undoExpense({
    db: c.env.DB,
    shopId: auth.shop.id,
    expenseId: id,
    enforceWindow: !body.forceWindowOverride,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: undone,
  });
});

expenseRoutes.patch('/:id', async (c) => {
  const auth = c.get('auth')!;
  const id = c.req.param('id');
  const body = PatchExpenseReqSchema.parse(await c.req.json());

  const updated = await patchExpense({
    db: c.env.DB,
    shopId: auth.shop.id,
    expenseId: id,
    paymentMode: body.paymentMode,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: updated,
  });
});

export const gallaRoutes = new Hono<HonoAppEnv>();
gallaRoutes.use('*', sessionAuthMiddleware);

gallaRoutes.get('/today', async (c) => {
  const auth = c.get('auth')!;
  const requestedDate = c.req.query('dateIst');

  const { effectiveDateIst, isLateNightCarryover } = requestedDate
    ? { effectiveDateIst: requestedDate, isLateNightCarryover: false }
    : await resolveEffectiveGallaDate(c.env.DB, auth.shop.id);

  const summary = await computeLiveGallaSummary(
    c.env.DB,
    auth.shop.id,
    effectiveDateIst,
    isLateNightCarryover
  );

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: summary,
  });
});

gallaRoutes.post('/reconcile', async (c) => {
  const auth = c.get('auth')!;
  const body = ReconcileGallaReqSchema.parse(await c.req.json());

  const summary = await reconcileGalla({
    db: c.env.DB,
    shopId: auth.shop.id,
    sessionId: auth.sessionId,
    businessDateIst: body.businessDateIst,
    checkKind: body.checkKind,
    amountPaise: body.amountPaise,
    closingNote: body.closingNote,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: summary,
  });
});

gallaRoutes.get('/briefing', async (c) => {
  const auth = c.get('auth')!;
  const { effectiveDateIst, isLateNightCarryover } = await resolveEffectiveGallaDate(
    c.env.DB,
    auth.shop.id
  );

  const [galla, txs, exps, parties, jobs, inv] = await Promise.all([
    computeLiveGallaSummary(c.env.DB, auth.shop.id, effectiveDateIst, isLateNightCarryover),
    listTransactions({ db: c.env.DB, shopId: auth.shop.id, dateIst: effectiveDateIst, limit: 40 }),
    listExpenses(c.env.DB, auth.shop.id, effectiveDateIst),
    listShopParties(c.env.DB, auth.shop.id),
    listJobCards({ db: c.env.DB, shopId: auth.shop.id }),
    listInventoryAndStaging({ db: c.env.DB, shopId: auth.shop.id }),
  ]);

  const totalReceivablePaise = parties.reduce((sum, p) => sum + p.receivablePaise, 0);
  const lowStockCount = inv.items.filter(
    (i) => i.trackQuantity && i.currentQtyMilli <= i.lowStockThresholdMilli
  ).length;

  const spokenText = buildMunimAiBriefingText({
    locale: auth.shop.preferredLocale,
    shopName: auth.shop.shopName,
    galla,
    billCount: txs.length,
    expenseCount: exps.length,
    totalReceivablePaise,
    openJobCards: jobs,
    lowStockCount,
  });

  const tts = new ResilientTtsChain({
    gcpVertexServiceAccountJson: c.env.GCP_VERTEX_SERVICE_ACCOUNT_JSON,
    gcpSpeechServiceAccountJson: c.env.GCP_SPEECH_SERVICE_ACCOUNT_JSON,
    gcpTtsApiKey: c.env.GCP_TTS_API_KEY,
    sarvamApiKey: c.env.SARVAM_API_KEY,
    geminiApiKey: c.env.GEMINI_API_KEY,
  });
  const ttsOut = await tts.synthesize({
    text: spokenText,
    locale: auth.shop.preferredLocale,
    suppressAudio: false,
    maxWords: 80,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: {
      spokenText,
      locale: auth.shop.preferredLocale,
      tts: ttsOut.payload,
    },
  });
});

export const exportRoutes = new Hono<HonoAppEnv>();
exportRoutes.use('*', sessionAuthMiddleware);

exportRoutes.get('/ca-pack', async (c) => {
  const auth = c.get('auth')!;
  const todayIst = getCurrentIstDate();
  const fromIst = c.req.query('fromIst') || `${todayIst.slice(0, 7)}-01`;
  const toIst = c.req.query('toIst') || todayIst;

  const pack = await buildCaExportPack({
    db: c.env.DB,
    shop: auth.shop,
    fromIst,
    toIst,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: pack,
  });
});
