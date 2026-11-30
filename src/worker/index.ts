import { Hono } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { getLedgerRepository } from './db';
import { type Env, isLiveGeminiEnabled } from './env';
import { bootstrapRoutes } from './routes/bootstrap';
import { transactionRoutes } from './routes/transactions';
import { voiceRoutes } from './routes/voice';
import { GeminiApiError } from './services/gemini';

const app = new Hono<{ Bindings: Env }>();

app.get('/api/health', (c) => {
  const repo = getLedgerRepository(c.env);
  return c.json({
    ok: true,
    service: 'bolokhata-worker',
    aiMode: isLiveGeminiEnabled(c.env) ? 'gemini_live' : 'prototype_demo',
    storageMode: repo.storageMode,
  });
});

app.route('/api', bootstrapRoutes);
app.route('/api', voiceRoutes);
app.route('/api', transactionRoutes);

app.onError((err, c) => {
  console.error('Worker API Error:', err);
  const status: ContentfulStatusCode =
    err instanceof GeminiApiError
      ? (err.status as ContentfulStatusCode)
      : 500;
  const message =
    err instanceof Error && err.message
      ? err.message
      : 'Unexpected server error';
  return c.json({ error: message }, status);
});

app.notFound((c) => {
  if (c.req.path.startsWith('/api/')) {
    return c.json({ error: `API route not found: ${c.req.path}` }, 404);
  }
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.json({ error: 'Not Found' }, 404);
});

export default app;
