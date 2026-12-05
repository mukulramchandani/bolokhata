// src/worker/middleware/turnstile.ts
import type { Context } from 'hono';
import type { HonoAppEnv } from '../env';

const CLOUDFLARE_TEST_SECRET = '1x0000000000000000000000000000000AA';

export async function verifyTurnstileToken(
  c: Context<HonoAppEnv>,
  token: string
): Promise<{ success: boolean; reason?: string }> {
  const secret = c.env.TURNSTILE_SECRET_KEY;
  const isProd = c.env.APP_ENV === 'production';

  if (!secret || secret === CLOUDFLARE_TEST_SECRET) {
    if (!isProd) {
      return { success: true };
    }
    if (!secret) {
      return { success: false, reason: 'TURNSTILE_SECRET_KEY missing in production' };
    }
  }

  if (!isProd && token.startsWith('dev-pass-')) {
    return { success: true };
  }

  try {
    const form = new URLSearchParams();
    form.set('secret', secret);
    form.set('response', token);
    const ip = c.req.header('cf-connecting-ip');
    if (ip) form.set('remoteip', ip);

    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    if (!res.ok) {
      return { success: false, reason: `HTTP ${res.status}` };
    }
    const json = (await res.json()) as { success?: boolean; 'error-codes'?: string[] };
    return {
      success: Boolean(json.success),
      reason: json['error-codes']?.join(','),
    };
  } catch (err) {
    return {
      success: false,
      reason: err instanceof Error ? err.message : 'Turnstile verification error',
    };
  }
}
