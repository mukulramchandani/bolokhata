// src/worker/middleware/securityHeaders.ts
import { createMiddleware } from 'hono/factory';
import type { HonoAppEnv } from '../env';

const STATE_MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export const securityHeadersMiddleware = createMiddleware<HonoAppEnv>(async (c, next) => {
  const method = c.req.method.toUpperCase();
  if (STATE_MUTATING_METHODS.has(method)) {
    const origin = c.req.header('origin');
    const secFetchSite = c.req.header('sec-fetch-site');
    const appOrigin = c.env.APP_ORIGIN || 'https://bolokhata.in';
    const isProd = c.env.APP_ENV === 'production';

    if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
      return c.json(
        {
          ok: false,
          requestId: c.get('requestId'),
          error: { code: 'AUTH_REQUIRED', message: 'Cross-site request blocked.' },
        },
        403
      );
    }

    if (origin) {
      const reqUrl = new URL(c.req.url);
      const allowedOrigins = new Set<string>([appOrigin, reqUrl.origin]);
      if (!isProd) {
        allowedOrigins.add('http://localhost:5173');
        allowedOrigins.add('https://localhost:5173');
        allowedOrigins.add('http://127.0.0.1:5173');
        allowedOrigins.add('http://localhost:8787');
      }
      if (!allowedOrigins.has(origin)) {
        return c.json(
          {
            ok: false,
            requestId: c.get('requestId'),
            error: { code: 'AUTH_REQUIRED', message: 'Invalid request origin.' },
          },
          403
        );
      }
    }
  }

  await next();

  const reqPath = new URL(c.req.url).pathname;
  if (method === 'GET' && reqPath.startsWith('/api/') && !reqPath.startsWith('/api/media/')) {
    c.header('Cache-Control', 'no-store');
  }

  c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; object-src 'none'; base-uri 'self'"
  );
});
