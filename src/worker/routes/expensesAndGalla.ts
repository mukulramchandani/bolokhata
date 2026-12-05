// src/worker/routes/expensesAndGalla.ts
import { Hono } from 'hono';
import {
  CreateExpenseReqSchema,
  ReconcileGallaReqSchema,
  UndoReqSchema,
} from '@shared/contracts';
import { getCurrentIstDate } from '@shared/istDate';
import type { HonoAppEnv } from '../env';
import { sessionAuthMiddleware } from '../middleware/sessionAuth';
import {
  buildCaExportPack,
  computeLiveGallaSummary,
  createExpense,
  reconcileGalla,
  resolveEffectiveGallaDate,
  undoExpense,
} from '../domain/gallaService';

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
