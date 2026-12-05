// src/worker/routes/auth.ts
import { Hono } from 'hono';
import {
  GuestStartReqSchema,
  SendOtpReqSchema,
  VerifyOtpReqSchema,
} from '@shared/contracts';
import { generateUlid } from '@shared/ulid';
import type { HonoAppEnv } from '../env';
import { sha256Hex } from '../middleware/requestContext';
import {
  clearSessionCookie,
  generateRandomSessionToken,
  resolveSessionFromRequest,
  SESSION_MAX_AGE_SEC,
  setSessionCookie,
} from '../middleware/sessionAuth';
import { verifyTurnstileToken } from '../middleware/turnstile';
import { checkOtpSlidingRateLimit, getOrInitShopQuota } from '../middleware/quotaGuard';
import { FirebaseStandbyOtpProvider, Msg91OtpProvider } from '../auth/otpProviders';

function generate4DigitOtp(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String((arr[0]! % 9000) + 1000);
}

export const authRoutes = new Hono<HonoAppEnv>();

authRoutes.get('/config', (c) =>
  c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: {
      turnstileSiteKey: c.env.TURNSTILE_SITE_KEY || '1x00000000000000000000AA',
      appEnv: c.env.APP_ENV || 'development',
    },
  })
);

authRoutes.post('/guest', async (c) => {
  const body = GuestStartReqSchema.parse(await c.req.json());
  const turnstile = await verifyTurnstileToken(c, body.turnstileToken);
  if (!turnstile.success) {
    return c.json(
      {
        ok: false,
        requestId: c.get('requestId'),
        error: {
          code: 'TURNSTILE_FAILED',
          message: 'Bot verification failed.',
          localizedPrompt: 'Kripya dubara try karein.',
        },
      },
      403
    );
  }

  const nowMs = Date.now();
  const shopId = generateUlid(nowMs);
  const sessionId = generateUlid(nowMs);
  const rawToken = generateRandomSessionToken();
  const tokenSha = await sha256Hex(rawToken);
  const expiresAtMs = nowMs + SESSION_MAX_AGE_SEC * 1000;

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO shops (
        id, phone_e164, is_guest, shop_name, trade_category, primary_vertical_mode,
        enable_job_cards, enable_inventory, preferred_locale, onboarding_step,
        voice_pipeline_flag, created_at_ms, updated_at_ms
      ) VALUES (?1, NULL, 1, 'Meri Dukaan', 'GENERAL_RETAIL', 'RETAIL_STOCK', 0, 1, ?2, 'CONSENT', ?3, ?4, ?4)`
    ).bind(shopId, body.preferredLocale, c.env.DEFAULT_VOICE_PIPELINE || 'HYBRID_ESCALATION', nowMs),
    c.env.DB.prepare(
      `INSERT INTO users_sessions (
        id, shop_id, token_sha256, session_state, client_ip_hash, user_agent_short,
        expires_at_ms, last_seen_at_ms, created_at_ms
      ) VALUES (?1, ?2, ?3, 'GUEST_ACTIVE', ?4, ?5, ?6, ?7, ?7)`
    ).bind(
      sessionId,
      shopId,
      tokenSha,
      c.get('clientIpHash'),
      c.get('userAgentShort'),
      expiresAtMs,
      nowMs
    ),
  ]);

  await getOrInitShopQuota(c, shopId, true);
  setSessionCookie(c, rawToken);

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: nowMs,
    data: {
      shopId,
      isGuest: true,
      preferredLocale: body.preferredLocale,
      onboardingStep: 'CONSENT',
    },
  });
});

authRoutes.post('/send-otp', async (c) => {
  const body = SendOtpReqSchema.parse(await c.req.json());
  const turnstile = await verifyTurnstileToken(c, body.turnstileToken);
  if (!turnstile.success) {
    return c.json(
      {
        ok: false,
        requestId: c.get('requestId'),
        error: { code: 'TURNSTILE_FAILED', message: 'Security check failed.' },
      },
      403
    );
  }

  const clientIpHash = c.get('clientIpHash');
  const rate = await checkOtpSlidingRateLimit(c.env.DB, body.phoneE164, clientIpHash);
  if (!rate.allowed) {
    return c.json(
      {
        ok: false,
        requestId: c.get('requestId'),
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many OTP requests. Please wait before retrying.',
          localizedPrompt: 'Bahut zyada OTP bheje gaye — thodi der baad try karein.',
          retryAfterSeconds: rate.retryAfterSeconds,
        },
      },
      429
    );
  }

  const nowMs = Date.now();
  const otpCode = generate4DigitOtp();
  const otpSecret = c.env.SESSION_HMAC_SECRET ?? 'bolokhata-local-dev-salt';
  const otpSha = await sha256Hex(`${otpSecret}:${body.phoneE164}:${otpCode}`);
  const otpExpiresAtMs = nowMs + 10 * 60 * 1000;

  const existingAuth = await resolveSessionFromRequest(c);
  if (existingAuth) {
    await c.env.DB.prepare(
      `UPDATE users_sessions
       SET session_state = 'OTP_PENDING',
           pending_phone_e164 = ?1,
           otp_code_sha256 = ?2,
           otp_channel = ?3,
           otp_expires_at_ms = ?4,
           otp_attempt_count = 0,
           last_seen_at_ms = ?5
       WHERE id = ?6`
    )
      .bind(body.phoneE164, otpSha, body.channel, otpExpiresAtMs, nowMs, existingAuth.sessionId)
      .run();
  } else {
    const tempShopId = generateUlid(nowMs);
    const sessionId = generateUlid(nowMs);
    const rawToken = generateRandomSessionToken();
    const tokenSha = await sha256Hex(rawToken);
    const expiresAtMs = nowMs + SESSION_MAX_AGE_SEC * 1000;

    await c.env.DB.batch([
      c.env.DB.prepare(
        `INSERT INTO shops (
          id, phone_e164, is_guest, shop_name, trade_category, primary_vertical_mode,
          enable_job_cards, enable_inventory, preferred_locale, onboarding_step,
          voice_pipeline_flag, created_at_ms, updated_at_ms
        ) VALUES (?1, NULL, 1, 'Meri Dukaan', 'GENERAL_RETAIL', 'RETAIL_STOCK', 0, 1, 'hi-IN', 'CONSENT', ?2, ?3, ?3)`
      ).bind(tempShopId, c.env.DEFAULT_VOICE_PIPELINE || 'HYBRID_ESCALATION', nowMs),
      c.env.DB.prepare(
        `INSERT INTO users_sessions (
          id, shop_id, token_sha256, session_state, pending_phone_e164, otp_code_sha256,
          otp_channel, otp_expires_at_ms, otp_attempt_count, client_ip_hash, user_agent_short,
          expires_at_ms, last_seen_at_ms, created_at_ms
        ) VALUES (?1, ?2, ?3, 'OTP_PENDING', ?4, ?5, ?6, ?7, 0, ?8, ?9, ?10, ?11, ?11)`
      ).bind(
        sessionId,
        tempShopId,
        tokenSha,
        body.phoneE164,
        otpSha,
        body.channel,
        otpExpiresAtMs,
        clientIpHash,
        c.get('userAgentShort'),
        expiresAtMs,
        nowMs
      ),
    ]);
    setSessionCookie(c, rawToken);
  }

  const provider =
    c.env.OTP_PRIMARY_PROVIDER === 'FIREBASE'
      ? new FirebaseStandbyOtpProvider(c.env.FIREBASE_WEB_API_KEY)
      : new Msg91OtpProvider({
          authKey: c.env.MSG91_AUTH_KEY,
          dltTemplateId: c.env.MSG91_DLT_TEMPLATE_ID,
          whatsappTemplateName: c.env.MSG91_WHATSAPP_TEMPLATE_NAME,
          whatsappIntegratedNumber: c.env.MSG91_WHATSAPP_INTEGRATED_NUMBER,
          appEnv: c.env.APP_ENV || 'development',
        });

  const delivery = await provider.sendOtp({
    phoneE164: body.phoneE164,
    otpCode,
    channel: body.channel,
  });

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: nowMs,
    data: {
      sent: delivery.delivered,
      channel: body.channel,
      provider: delivery.provider,
      expiresInSeconds: 600,
      ...(delivery.devPreviewOtp ? { devPreviewOtp: delivery.devPreviewOtp } : {}),
    },
  });
});

authRoutes.post('/verify-otp', async (c) => {
  const body = VerifyOtpReqSchema.parse(await c.req.json());
  const auth = await resolveSessionFromRequest(c);
  if (!auth) {
    return c.json(
      {
        ok: false,
        requestId: c.get('requestId'),
        error: { code: 'OTP_INVALID_OR_EXPIRED', message: 'No active OTP session found.' },
      },
      401
    );
  }

  const nowMs = Date.now();
  const sessRow = await c.env.DB.prepare(
    `SELECT id, shop_id, pending_phone_e164, otp_code_sha256, otp_expires_at_ms, otp_attempt_count
     FROM users_sessions WHERE id = ?1 LIMIT 1`
  )
    .bind(auth.sessionId)
    .first<{
      id: string;
      shop_id: string;
      pending_phone_e164: string | null;
      otp_code_sha256: string | null;
      otp_expires_at_ms: number | null;
      otp_attempt_count: number;
    }>();

  if (
    !sessRow ||
    sessRow.pending_phone_e164 !== body.phoneE164 ||
    !sessRow.otp_code_sha256 ||
    !sessRow.otp_expires_at_ms ||
    sessRow.otp_expires_at_ms < nowMs ||
    sessRow.otp_attempt_count >= 5
  ) {
    return c.json(
      {
        ok: false,
        requestId: c.get('requestId'),
        error: {
          code: 'OTP_INVALID_OR_EXPIRED',
          message: 'OTP expired or too many attempts.',
          localizedPrompt: 'OTP galat ya expire ho gaya hai — naya OTP mangwayein.',
        },
      },
      400
    );
  }

  const otpSecret = c.env.SESSION_HMAC_SECRET ?? 'bolokhata-local-dev-salt';
  const candidateSha = await sha256Hex(`${otpSecret}:${body.phoneE164}:${body.otpCode}`);
  if (candidateSha !== sessRow.otp_code_sha256) {
    await c.env.DB.prepare(
      `UPDATE users_sessions SET otp_attempt_count = otp_attempt_count + 1 WHERE id = ?1`
    )
      .bind(sessRow.id)
      .run();
    return c.json(
      {
        ok: false,
        requestId: c.get('requestId'),
        error: {
          code: 'OTP_INVALID_OR_EXPIRED',
          message: 'Incorrect 4-digit OTP.',
          localizedPrompt: '4-digit OTP sahi nahi hai.',
        },
      },
      400
    );
  }

  // Check if a verified shop already exists for this phone number
  const existingVerifiedShop = await c.env.DB.prepare(
    `SELECT id, onboarding_step FROM shops WHERE phone_e164 = ?1 AND deleted_at_ms IS NULL LIMIT 1`
  )
    .bind(body.phoneE164)
    .first<{ id: string; onboarding_step: string }>();

  let finalShopId = sessRow.shop_id;
  let mergedFromGuest = false;

  if (!existingVerifiedShop) {
    // In-place Guest -> Verified promotion (Zero data loss!)
    await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE shops SET phone_e164 = ?1, is_guest = 0, updated_at_ms = ?2 WHERE id = ?3`
      ).bind(body.phoneE164, nowMs, sessRow.shop_id),
      c.env.DB.prepare(
        `UPDATE users_sessions
         SET session_state = 'VERIFIED_ACTIVE', pending_phone_e164 = NULL, otp_code_sha256 = NULL,
             otp_expires_at_ms = NULL, last_seen_at_ms = ?1
         WHERE id = ?2`
      ).bind(nowMs, sessRow.id),
      c.env.DB.prepare(
        `INSERT INTO audit_logs (
          id, shop_id, actor_session_id, action_type, entity_type, entity_id,
          before_snapshot_json, after_snapshot_json, created_at_ms
        ) VALUES (?1, ?2, ?3, 'GUEST_PROMOTED', 'SHOP', ?2, NULL, ?4, ?5)`
      ).bind(
        generateUlid(nowMs),
        sessRow.shop_id,
        sessRow.id,
        JSON.stringify({ mode: 'IN_PLACE', phoneE164: body.phoneE164 }),
        nowMs
      ),
    ]);
  } else if (existingVerifiedShop.id !== sessRow.shop_id) {
    // Re-parent any <24h guest trial records atomically to existing verified shop
    finalShopId = existingVerifiedShop.id;
    mergedFromGuest = true;
    const guestCutoffMs = nowMs - 24 * 60 * 60 * 1000;
    const guestShopId = sessRow.shop_id;

    const childTables = [
      'dpdp_consents',
      'parties',
      'transactions',
      'transaction_payments',
      'transaction_items',
      'job_cards',
      'job_card_items',
      'inventory_items',
      'inventory_movements',
      'stock_in_staging',
      'expenses',
      'voice_turns',
    ];

    const statements: D1PreparedStatement[] = childTables.map((table) =>
      c.env.DB.prepare(
        `UPDATE ${table} SET shop_id = ?1 WHERE shop_id = ?2 AND created_at_ms >= ?3`
      ).bind(finalShopId, guestShopId, guestCutoffMs)
    );

    statements.push(
      c.env.DB.prepare(
        `UPDATE users_sessions
         SET shop_id = ?1, session_state = 'VERIFIED_ACTIVE', pending_phone_e164 = NULL,
             otp_code_sha256 = NULL, otp_expires_at_ms = NULL, last_seen_at_ms = ?2
         WHERE id = ?3`
      ).bind(finalShopId, nowMs, sessRow.id),
      c.env.DB.prepare(
        `UPDATE shops SET deleted_at_ms = ?1, updated_at_ms = ?1 WHERE id = ?2`
      ).bind(nowMs, guestShopId),
      c.env.DB.prepare(
        `INSERT INTO audit_logs (
          id, shop_id, actor_session_id, action_type, entity_type, entity_id,
          before_snapshot_json, after_snapshot_json, created_at_ms
        ) VALUES (?1, ?2, ?3, 'GUEST_PROMOTED', 'SHOP', ?2, ?4, ?5, ?6)`
      ).bind(
        generateUlid(nowMs),
        finalShopId,
        sessRow.id,
        JSON.stringify({ mergedGuestShopId: guestShopId }),
        JSON.stringify({ mode: 'MERGED_INTO_EXISTING', phoneE164: body.phoneE164 }),
        nowMs
      )
    );

    await c.env.DB.batch(statements);
  } else {
    await c.env.DB.prepare(
      `UPDATE users_sessions
       SET session_state = 'VERIFIED_ACTIVE', pending_phone_e164 = NULL, otp_code_sha256 = NULL,
           otp_expires_at_ms = NULL, last_seen_at_ms = ?1
       WHERE id = ?2`
    )
      .bind(nowMs, sessRow.id)
      .run();
  }

  await getOrInitShopQuota(c, finalShopId, false);

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: nowMs,
    data: {
      shopId: finalShopId,
      isGuest: false,
      phoneE164: body.phoneE164,
      mergedFromGuest,
    },
  });
});

authRoutes.post('/logout', async (c) => {
  const auth = await resolveSessionFromRequest(c);
  if (auth) {
    await c.env.DB.prepare(
      `UPDATE users_sessions SET session_state = 'REVOKED' WHERE id = ?1`
    )
      .bind(auth.sessionId)
      .run();
  }
  clearSessionCookie(c);
  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: { loggedOut: true },
  });
});
