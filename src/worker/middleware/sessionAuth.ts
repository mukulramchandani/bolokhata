// src/worker/middleware/sessionAuth.ts
import { createMiddleware } from 'hono/factory';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { Context } from 'hono';
import type { ShopProfileDto, TradeCategory, SupportedLocale } from '@shared/contracts';
import type { AuthenticatedSession, HonoAppEnv } from '../env';
import { sha256Hex } from './requestContext';

export const PROD_COOKIE_NAME = '__Host-bk_sess';
export const DEV_COOKIE_NAME = 'bk_sess_dev';
export const SESSION_MAX_AGE_SEC = 90 * 24 * 60 * 60; // 7,776,000 seconds (90 days)

export function isHttpsRequest(c: Context<HonoAppEnv>): boolean {
  const url = new URL(c.req.url);
  const proto = c.req.header('x-forwarded-proto') ?? url.protocol.replace(':', '');
  return proto === 'https';
}

export function getActiveCookieName(c: Context<HonoAppEnv>): string {
  return isHttpsRequest(c) || c.env.APP_ENV === 'production' ? PROD_COOKIE_NAME : DEV_COOKIE_NAME;
}

export function setSessionCookie(c: Context<HonoAppEnv>, rawToken: string): void {
  const secure = isHttpsRequest(c) || c.env.APP_ENV === 'production';
  const name = secure ? PROD_COOKIE_NAME : DEV_COOKIE_NAME;
  setCookie(c, name, rawToken, {
    httpOnly: true,
    secure,
    path: '/',
    sameSite: 'Lax',
    maxAge: SESSION_MAX_AGE_SEC,
  });
}

export function clearSessionCookie(c: Context<HonoAppEnv>): void {
  const secure = isHttpsRequest(c) || c.env.APP_ENV === 'production';
  deleteCookie(c, PROD_COOKIE_NAME, { path: '/', secure: true });
  deleteCookie(c, DEV_COOKIE_NAME, { path: '/', secure });
}

export function generateRandomSessionToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

interface JoinedSessionRow {
  session_id: string;
  session_state: 'GUEST_ACTIVE' | 'OTP_PENDING' | 'VERIFIED_ACTIVE' | 'REVOKED';
  client_ip_hash: string;
  user_agent_short: string | null;
  expires_at_ms: number;
  shop_id: string;
  phone_e164: string | null;
  is_guest: number;
  shop_name: string;
  owner_name: string | null;
  trade_category: TradeCategory;
  primary_vertical_mode: 'SERVICE_JOB_CARDS' | 'RETAIL_STOCK';
  enable_job_cards: number;
  enable_inventory: number;
  preferred_locale: SupportedLocale;
  city_locality: string | null;
  state_code: string | null;
  upi_vpa: string | null;
  upi_payee_name: string | null;
  gst_enabled: number;
  gstin: string | null;
  default_gst_rate_bps: 0 | 500 | 1200 | 1800 | 2800;
  next_invoice_seq: number;
  next_job_seq: number;
  onboarding_step: ShopProfileDto['onboardingStep'];
  voice_pipeline_flag: 'HYBRID_ESCALATION' | 'TWO_HOP_SARVAM' | 'SINGLE_HOP_GEMINI';
  deleted_at_ms: number | null;
}

export async function resolveSessionFromRequest(
  c: Context<HonoAppEnv>
): Promise<AuthenticatedSession | null> {
  const rawToken =
    getCookie(c, PROD_COOKIE_NAME) ??
    (!isHttpsRequest(c) && c.env.APP_ENV !== 'production' ? getCookie(c, DEV_COOKIE_NAME) : undefined);

  if (!rawToken || rawToken.length < 16) return null;

  const tokenHash = await sha256Hex(rawToken);
  const nowMs = Date.now();

  const row = await c.env.DB.prepare(
    `SELECT
      us.id AS session_id,
      us.session_state,
      us.client_ip_hash,
      us.user_agent_short,
      us.expires_at_ms,
      s.id AS shop_id,
      s.phone_e164,
      s.is_guest,
      s.shop_name,
      s.owner_name,
      s.trade_category,
      s.primary_vertical_mode,
      s.enable_job_cards,
      s.enable_inventory,
      s.preferred_locale,
      s.city_locality,
      s.state_code,
      s.upi_vpa,
      s.upi_payee_name,
      s.gst_enabled,
      s.gstin,
      s.default_gst_rate_bps,
      s.next_invoice_seq,
      s.next_job_seq,
      s.onboarding_step,
      s.voice_pipeline_flag,
      s.deleted_at_ms
    FROM users_sessions us
    JOIN shops s ON s.id = us.shop_id
    WHERE us.token_sha256 = ?1
    LIMIT 1`
  )
    .bind(tokenHash)
    .first<JoinedSessionRow>();

  if (!row || row.session_state === 'REVOKED' || row.expires_at_ms <= nowMs || row.deleted_at_ms !== null) {
    return null;
  }

  return {
    sessionId: row.session_id,
    sessionState: row.session_state,
    clientIpHash: row.client_ip_hash,
    userAgentShort: row.user_agent_short ?? 'unknown',
    shop: {
      id: row.shop_id,
      shopName: row.shop_name,
      ownerName: row.owner_name,
      tradeCategory: row.trade_category,
      primaryVerticalMode: row.primary_vertical_mode,
      enableJobCards: row.enable_job_cards === 1,
      enableInventory: row.enable_inventory === 1,
      preferredLocale: row.preferred_locale,
      cityLocality: row.city_locality,
      stateCode: row.state_code,
      isGuest: row.is_guest === 1,
      phoneE164: row.phone_e164,
      upiVpa: row.upi_vpa,
      upiPayeeName: row.upi_payee_name,
      gstEnabled: row.gst_enabled === 1,
      gstin: row.gstin,
      defaultGstRateBps: row.default_gst_rate_bps,
      onboardingStep: row.onboarding_step,
      nextInvoiceSeq: row.next_invoice_seq,
      nextJobSeq: row.next_job_seq,
      voicePipelineFlag: row.voice_pipeline_flag,
    },
  };
}

export const sessionAuthMiddleware = createMiddleware<HonoAppEnv>(async (c, next) => {
  const session = await resolveSessionFromRequest(c);
  if (!session) {
    return c.json(
      {
        ok: false,
        requestId: c.get('requestId'),
        error: {
          code: 'AUTH_REQUIRED',
          message: 'Active session required.',
          localizedPrompt: 'Kripya apna shop account kholein ya Bina Login Try Karein.',
        },
      },
      401
    );
  }
  c.set('auth', session);
  await next();
});
