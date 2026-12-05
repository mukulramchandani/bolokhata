// src/worker/middleware/requestContext.ts
import { createMiddleware } from 'hono/factory';
import { generateUlid } from '@shared/ulid';
import type { HonoAppEnv } from '../env';

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export const requestContextMiddleware = createMiddleware<HonoAppEnv>(async (c, next) => {
  const requestId = generateUlid();
  const startMs = Date.now();
  c.set('requestId', requestId);
  c.set('requestStartMs', startMs);

  const clientIp =
    c.req.header('cf-connecting-ip') ??
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
    '127.0.0.1';
  const hmacSalt = c.env.SESSION_HMAC_SECRET ?? 'bolokhata-local-dev-salt';
  const clientIpHash = await sha256Hex(`${hmacSalt}:${clientIp}`);
  const ua = (c.req.header('user-agent') ?? 'unknown').slice(0, 80);

  c.set('clientIpHash', clientIpHash);
  c.set('userAgentShort', ua);
  c.header('X-Request-Id', requestId);

  await next();

  const durationMs = Date.now() - startMs;
  const auth = c.get('auth');
  console.log(
    JSON.stringify({
      ts: new Date().toISOString(),
      requestId,
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      durationMs,
      shopId: auth?.shop.id ?? null,
    })
  );
});
