// src/worker/middleware/quotaGuard.ts
import type { Context } from 'hono';
import { getCurrentYearMonthIst } from '@shared/istDate';
import type { UsageQuotaDto } from '@shared/contracts';
import type { HonoAppEnv } from '../env';

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export async function getOrInitShopQuota(
  c: Context<HonoAppEnv>,
  shopId: string,
  isGuest: boolean
): Promise<UsageQuotaDto> {
  const yearMonth = getCurrentYearMonthIst();
  const tierCode = isGuest ? 'GUEST_TRIAL' : 'FREE_V1';
  const voiceLimit = isGuest
    ? parsePositiveInt(c.env.GUEST_TRIAL_VOICE_LIMIT, 100)
    : parsePositiveInt(c.env.FREE_MONTHLY_VOICE_LIMIT, 200);
  const snapLimit = isGuest
    ? parsePositiveInt(c.env.GUEST_TRIAL_SNAP_LIMIT, 25)
    : parsePositiveInt(c.env.FREE_MONTHLY_SNAP_LIMIT, 50);
  const nowMs = Date.now();

  const existing = await c.env.DB.prepare(
    `SELECT year_month, tier_code, voice_turns_used, voice_turns_limit, snap_scans_used, snap_scans_limit, tts_chars_used
     FROM usage_quotas
     WHERE shop_id = ?1 AND year_month = ?2`
  )
    .bind(shopId, yearMonth)
    .first<{
      year_month: string;
      tier_code: 'GUEST_TRIAL' | 'FREE_V1';
      voice_turns_used: number;
      voice_turns_limit: number;
      snap_scans_used: number;
      snap_scans_limit: number;
      tts_chars_used: number;
    }>();

  if (existing) {
    // If guest upgraded to FREE_V1 mid-month, or configured limits increased, sync the row cleanly
    const effectiveVoiceLimit = Math.max(existing.voice_turns_limit, voiceLimit);
    const effectiveSnapLimit = Math.max(existing.snap_scans_limit, snapLimit);
    const tierChanged = !isGuest && existing.tier_code === 'GUEST_TRIAL';

    if (
      tierChanged ||
      effectiveVoiceLimit > existing.voice_turns_limit ||
      effectiveSnapLimit > existing.snap_scans_limit
    ) {
      await c.env.DB.prepare(
        `UPDATE usage_quotas
         SET tier_code = ?1, voice_turns_limit = ?2, snap_scans_limit = ?3, updated_at_ms = ?4
         WHERE shop_id = ?5 AND year_month = ?6`
      )
        .bind(tierCode, effectiveVoiceLimit, effectiveSnapLimit, nowMs, shopId, yearMonth)
        .run();
      return {
        yearMonth,
        tierCode,
        voiceTurnsUsed: existing.voice_turns_used,
        voiceTurnsLimit: effectiveVoiceLimit,
        snapScansUsed: existing.snap_scans_used,
        snapScansLimit: effectiveSnapLimit,
        ttsCharsUsed: existing.tts_chars_used ?? 0,
      };
    }
    return {
      yearMonth: existing.year_month,
      tierCode: existing.tier_code,
      voiceTurnsUsed: existing.voice_turns_used,
      voiceTurnsLimit: existing.voice_turns_limit,
      snapScansUsed: existing.snap_scans_used,
      snapScansLimit: existing.snap_scans_limit,
      ttsCharsUsed: existing.tts_chars_used ?? 0,
    };
  }

  await c.env.DB.prepare(
    `INSERT OR IGNORE INTO usage_quotas
      (shop_id, year_month, tier_code, voice_turns_used, voice_turns_limit, snap_scans_used, snap_scans_limit, tts_chars_used, updated_at_ms)
     VALUES (?1, ?2, ?3, 0, ?4, 0, ?5, 0, ?6)`
  )
    .bind(shopId, yearMonth, tierCode, voiceLimit, snapLimit, nowMs)
    .run();

  return {
    yearMonth,
    tierCode,
    voiceTurnsUsed: 0,
    voiceTurnsLimit: voiceLimit,
    snapScansUsed: 0,
    snapScansLimit: snapLimit,
    ttsCharsUsed: 0,
  };
}

export async function enforceAndIncrementQuota(
  c: Context<HonoAppEnv>,
  shopId: string,
  isGuest: boolean,
  kind: 'VOICE' | 'SNAP'
): Promise<{ allowed: true; quota: UsageQuotaDto } | { allowed: false; quota: UsageQuotaDto }> {
  const quota = await getOrInitShopQuota(c, shopId, isGuest);
  if (kind === 'VOICE' && quota.voiceTurnsUsed >= quota.voiceTurnsLimit) {
    return { allowed: false, quota };
  }
  if (kind === 'SNAP' && quota.snapScansUsed >= quota.snapScansLimit) {
    return { allowed: false, quota };
  }
  return { allowed: true, quota };
}

export async function recordQuotaUsage(
  db: D1Database,
  shopId: string,
  kind: 'VOICE' | 'SNAP',
  ttsChars: number
): Promise<void> {
  const yearMonth = getCurrentYearMonthIst();
  const nowMs = Date.now();
  if (kind === 'VOICE') {
    await db
      .prepare(
        `UPDATE usage_quotas
         SET voice_turns_used = voice_turns_used + 1,
             tts_chars_used = tts_chars_used + ?1,
             updated_at_ms = ?2
         WHERE shop_id = ?3 AND year_month = ?4`
      )
      .bind(Math.max(0, ttsChars), nowMs, shopId, yearMonth)
      .run();
  } else {
    await db
      .prepare(
        `UPDATE usage_quotas
         SET snap_scans_used = snap_scans_used + 1,
             tts_chars_used = tts_chars_used + ?1,
             updated_at_ms = ?2
         WHERE shop_id = ?3 AND year_month = ?4`
      )
      .bind(Math.max(0, ttsChars), nowMs, shopId, yearMonth)
      .run();
  }
}

export async function checkOtpSlidingRateLimit(
  db: D1Database,
  phoneE164: string,
  clientIpHash: string,
  nowMs: number = Date.now()
): Promise<{ allowed: boolean; retryAfterSeconds?: number }> {
  const fifteenMinAgo = nowMs - 15 * 60 * 1000;
  const oneHourAgo = nowMs - 60 * 60 * 1000;

  const [phoneCountRow, ipCountRow] = await Promise.all([
    db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM users_sessions
         WHERE pending_phone_e164 = ?1 AND created_at_ms >= ?2 AND otp_code_sha256 IS NOT NULL`
      )
      .bind(phoneE164, fifteenMinAgo)
      .first<{ cnt: number }>(),
    db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM users_sessions
         WHERE client_ip_hash = ?1 AND created_at_ms >= ?2 AND otp_code_sha256 IS NOT NULL`
      )
      .bind(clientIpHash, oneHourAgo)
      .first<{ cnt: number }>(),
  ]);

  if ((phoneCountRow?.cnt ?? 0) >= 3) {
    return { allowed: false, retryAfterSeconds: 900 };
  }
  if ((ipCountRow?.cnt ?? 0) >= 8) {
    return { allowed: false, retryAfterSeconds: 3600 };
  }
  return { allowed: true };
}
