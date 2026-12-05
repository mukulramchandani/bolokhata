// src/worker/app.ts
import { Hono } from 'hono';
import { ZodError } from 'zod';
import type { ErrorCode } from '@shared/contracts';
import type { HonoAppEnv } from './env';
import { requestContextMiddleware } from './middleware/requestContext';
import { securityHeadersMiddleware } from './middleware/securityHeaders';
import { sessionAuthMiddleware } from './middleware/sessionAuth';
import { authRoutes } from './routes/auth';
import { handleBootstrap, onboardingRoutes } from './routes/onboarding';
import { voiceRoutes } from './routes/voice';
import { snapRoutes } from './routes/snap';
import { transactionRoutes } from './routes/transactions';
import { partyRoutes } from './routes/parties';
import { jobCardRoutes } from './routes/jobCards';
import { inventoryRoutes } from './routes/inventory';
import { expenseRoutes, exportRoutes, gallaRoutes } from './routes/expensesAndGalla';
import { mediaRoutes, privacyRoutes } from './routes/mediaAndPrivacy';
import { analyticsRoutes } from './routes/analytics';

export function createWorkerApp(): Hono<HonoAppEnv> {
  const app = new Hono<HonoAppEnv>();

  app.use('*', requestContextMiddleware);
  app.use('*', securityHeadersMiddleware);

  app.get('/api/health', (c) =>
    c.json({
      ok: true,
      requestId: c.get('requestId'),
      serverTimeMs: Date.now(),
      data: { service: 'bolokhata-edge', status: 'healthy' },
    })
  );

  app.route('/api/auth', authRoutes);
  app.route('/api/onboarding', onboardingRoutes);
  app.get('/api/bootstrap', sessionAuthMiddleware, handleBootstrap);
  app.route('/api/voice', voiceRoutes);
  app.route('/api/snap', snapRoutes);
  app.route('/api/transactions', transactionRoutes);
  app.route('/api/parties', partyRoutes);
  app.route('/api/job-cards', jobCardRoutes);
  app.route('/api/inventory', inventoryRoutes);
  app.route('/api/expenses', expenseRoutes);
  app.route('/api/galla', gallaRoutes);
  app.route('/api/analytics', analyticsRoutes);
  app.route('/api/exports', exportRoutes);
  app.route('/api/media', mediaRoutes);
  app.route('/api/privacy', privacyRoutes);

  app.all('/api/*', (c) =>
    c.json(
      {
        ok: false,
        requestId: c.get('requestId'),
        error: { code: 'ENTITY_NOT_FOUND', message: 'API route not found.' },
      },
      404
    )
  );

  // Non-API requests served via Workers Static Assets SPA
  app.all('*', (c) => {
    if (c.env.ASSETS) {
      return c.env.ASSETS.fetch(c.req.raw);
    }
    return c.text('Not found', 404);
  });

  app.onError((err, c) => {
    const requestId = c.get('requestId') || 'unknown';
    let status: 400 | 404 | 409 | 500 | 503 = 500;
    let code: ErrorCode = 'INTERNAL_ERROR';
    let message = err instanceof Error ? err.message : 'Unexpected server error';

    let localizedPrompt: string | undefined;

    if (err instanceof ZodError) {
      status = 400;
      code = 'VALIDATION_ERROR';
      message = err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    } else if (message.startsWith('ENTITY_NOT_FOUND')) {
      status = 404;
      code = 'ENTITY_NOT_FOUND';
    } else if (message.startsWith('UNDO_WINDOW_EXPIRED')) {
      status = 409;
      code = 'UNDO_WINDOW_EXPIRED';
    } else if (message.startsWith('SPLIT_SUM_MISMATCH') || message.startsWith('VALIDATION_ERROR')) {
      status = 400;
      code = 'VALIDATION_ERROR';
    } else if (
      (err instanceof Error && err.name === 'AbortError') ||
      message.includes('NO_GEMINI_CREDENTIALS') ||
      message.includes('Gemini HTTP') ||
      message.includes('AbortError') ||
      message.toLowerCase().includes('operation was aborted')
    ) {
      status = 503;
      code = 'UPSTREAM_AI_UNAVAILABLE';
      localizedPrompt = 'AI jawab dene mein thoda waqt lag raha hai — kripya dubara bolein.';
    }

    console.error(JSON.stringify({ requestId, code, error: message }));
    return c.json(
      {
        ok: false,
        requestId,
        error: { code, message, ...(localizedPrompt ? { localizedPrompt } : {}) },
      },
      status
    );
  });

  return app;
}
