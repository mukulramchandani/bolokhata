// src/worker/routes/onboarding.ts
import { Hono } from 'hono';
import {
  DpdpConsentReqSchema,
  getCanonicalDpdpNoticeString,
  TRADE_VERTICAL_CONFIG,
  UpdateShopSetupReqSchema,
  type BootstrapDto,
  type ShopProfileDto,
} from '@shared/contracts';
import { generateUlid } from '@shared/ulid';
import { getCurrentIstDate } from '@shared/istDate';
import type { HonoAppEnv } from '../env';
import { sha256Hex } from '../middleware/requestContext';
import { sessionAuthMiddleware } from '../middleware/sessionAuth';
import { getOrInitShopQuota } from '../middleware/quotaGuard';
import { listShopParties, listTransactions } from '../domain/ledgerService';
import { listJobCards } from '../domain/jobCardService';
import { listInventoryAndStaging } from '../domain/inventoryService';
import { computeLiveGallaSummary, listExpenses, resolveEffectiveGallaDate } from '../domain/gallaService';

export const onboardingRoutes = new Hono<HonoAppEnv>();

onboardingRoutes.use('*', sessionAuthMiddleware);

onboardingRoutes.post('/consent', async (c) => {
  const auth = c.get('auth')!;
  const body = DpdpConsentReqSchema.parse(await c.req.json());

  const expectedHash = await sha256Hex(getCanonicalDpdpNoticeString(body.noticeLocale));
  if (body.noticeTextSha256 !== expectedHash) {
    return c.json(
      {
        ok: false,
        requestId: c.get('requestId'),
        error: { code: 'VALIDATION_ERROR', message: 'DPDP notice text digest mismatch.' },
      },
      400
    );
  }

  const nowMs = Date.now();
  const consentId = generateUlid(nowMs);
  const nextStep = auth.shop.onboardingStep === 'CONSENT' ? 'SPOKEN_SETUP' : auth.shop.onboardingStep;

  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO dpdp_consents (
        id, shop_id, notice_version, notice_locale, notice_text_sha256,
        mic_ephemeral_consented, camera_ocr_consented, data_rights_acknowledged,
        consented_at_ms, withdrawn_at_ms, client_ip_hash, user_agent_short
      ) VALUES (?1, ?2, ?3, ?4, ?5, 1, 1, 1, ?6, NULL, ?7, ?8)`
    ).bind(
      consentId,
      auth.shop.id,
      body.noticeVersion,
      body.noticeLocale,
      body.noticeTextSha256,
      nowMs,
      c.get('clientIpHash'),
      c.get('userAgentShort')
    ),
    c.env.DB.prepare(
      `UPDATE shops
       SET preferred_locale = ?1, onboarding_step = ?2, updated_at_ms = ?3
       WHERE id = ?4`
    ).bind(body.noticeLocale, nextStep, nowMs, auth.shop.id),
  ]);

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: nowMs,
    data: {
      consentId,
      onboardingStep: nextStep,
      preferredLocale: body.noticeLocale,
    },
  });
});

onboardingRoutes.patch('/shop-profile', async (c) => {
  const auth = c.get('auth')!;
  const body = UpdateShopSetupReqSchema.parse(await c.req.json());
  const nowMs = Date.now();

  const nextTrade = body.tradeCategory ?? auth.shop.tradeCategory;
  const verticalCfg = TRADE_VERTICAL_CONFIG[nextTrade];
  const nextVerticalMode = body.tradeCategory ? verticalCfg.primaryVerticalMode : auth.shop.primaryVerticalMode;
  const nextEnableJobs =
    body.enableJobCards !== undefined
      ? body.enableJobCards
      : body.tradeCategory
        ? verticalCfg.enableJobCards
        : auth.shop.enableJobCards;
  const nextEnableInv =
    body.enableInventory !== undefined
      ? body.enableInventory
      : body.tradeCategory
        ? verticalCfg.enableInventory
        : auth.shop.enableInventory;

  const nextGstin = body.gstin !== undefined ? body.gstin : auth.shop.gstin;
  const nextStateCode =
    body.stateCode !== undefined
      ? body.stateCode
      : nextGstin
        ? nextGstin.slice(0, 2)
        : auth.shop.stateCode;

  const nextStep =
    body.onboardingStep ??
    (auth.shop.onboardingStep === 'SPOKEN_SETUP' && body.shopName ? 'UPI_SETUP' : auth.shop.onboardingStep);

  await c.env.DB.prepare(
    `UPDATE shops
     SET shop_name = ?1,
         owner_name = ?2,
         trade_category = ?3,
         primary_vertical_mode = ?4,
         enable_job_cards = ?5,
         enable_inventory = ?6,
         preferred_locale = ?7,
         city_locality = ?8,
         state_code = ?9,
         upi_vpa = ?10,
         upi_payee_name = ?11,
         gst_enabled = ?12,
         gstin = ?13,
         default_gst_rate_bps = ?14,
         onboarding_step = ?15,
         updated_at_ms = ?16
     WHERE id = ?17`
  )
    .bind(
      body.shopName ?? auth.shop.shopName,
      body.ownerName !== undefined ? body.ownerName : auth.shop.ownerName,
      nextTrade,
      nextVerticalMode,
      nextEnableJobs ? 1 : 0,
      nextEnableInv ? 1 : 0,
      body.preferredLocale ?? auth.shop.preferredLocale,
      body.cityLocality !== undefined ? body.cityLocality : auth.shop.cityLocality,
      nextStateCode,
      body.upiVpa !== undefined ? body.upiVpa : auth.shop.upiVpa,
      body.upiPayeeName !== undefined ? body.upiPayeeName : auth.shop.upiPayeeName,
      (body.gstEnabled ?? auth.shop.gstEnabled) ? 1 : 0,
      nextGstin,
      body.defaultGstRateBps ?? auth.shop.defaultGstRateBps,
      nextStep,
      nowMs,
      auth.shop.id
    )
    .run();

  const updated: ShopProfileDto = {
    id: auth.shop.id,
    shopName: body.shopName ?? auth.shop.shopName,
    ownerName: body.ownerName !== undefined ? body.ownerName : auth.shop.ownerName,
    tradeCategory: nextTrade,
    primaryVerticalMode: nextVerticalMode,
    enableJobCards: nextEnableJobs,
    enableInventory: nextEnableInv,
    preferredLocale: body.preferredLocale ?? auth.shop.preferredLocale,
    cityLocality: body.cityLocality !== undefined ? body.cityLocality : auth.shop.cityLocality,
    stateCode: nextStateCode,
    isGuest: auth.shop.isGuest,
    phoneE164: auth.shop.phoneE164,
    upiVpa: body.upiVpa !== undefined ? body.upiVpa : auth.shop.upiVpa,
    upiPayeeName: body.upiPayeeName !== undefined ? body.upiPayeeName : auth.shop.upiPayeeName,
    gstEnabled: body.gstEnabled ?? auth.shop.gstEnabled,
    gstin: nextGstin,
    defaultGstRateBps: body.defaultGstRateBps ?? auth.shop.defaultGstRateBps,
    onboardingStep: nextStep,
  };

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: nowMs,
    data: updated,
  });
});

export async function handleBootstrap(c: import('hono').Context<HonoAppEnv>) {
  const auth = c.get('auth')!;
  const requestedDate = c.req.query('dateIst');
  const todayIst = requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate)
    ? requestedDate
    : getCurrentIstDate();

  const gallaDateInfo = requestedDate
    ? { effectiveDateIst: todayIst, isLateNightCarryover: false }
    : await resolveEffectiveGallaDate(c.env.DB, auth.shop.id);

  const [quota, parties, todayTransactions, todayExpenses, openJobCards, invData, todayGalla] =
    await Promise.all([
      getOrInitShopQuota(c, auth.shop.id, auth.shop.isGuest),
      listShopParties(c.env.DB, auth.shop.id),
      listTransactions({ db: c.env.DB, shopId: auth.shop.id, dateIst: todayIst, limit: 40 }),
      listExpenses(c.env.DB, auth.shop.id, todayIst),
      listJobCards({ db: c.env.DB, shopId: auth.shop.id }),
      listInventoryAndStaging({ db: c.env.DB, shopId: auth.shop.id }),
      computeLiveGallaSummary(
        c.env.DB,
        auth.shop.id,
        gallaDateInfo.effectiveDateIst,
        gallaDateInfo.isLateNightCarryover
      ),
    ]);

  const totalReceivablePaise = parties.reduce((acc, p) => acc + p.receivablePaise, 0);
  const lowStockCount = invData.items.filter(
    (i) => i.trackQuantity && i.currentQtyMilli <= i.lowStockThresholdMilli
  ).length;

  const payload: BootstrapDto = {
    shop: {
      id: auth.shop.id,
      shopName: auth.shop.shopName,
      ownerName: auth.shop.ownerName,
      tradeCategory: auth.shop.tradeCategory,
      primaryVerticalMode: auth.shop.primaryVerticalMode,
      enableJobCards: auth.shop.enableJobCards,
      enableInventory: auth.shop.enableInventory,
      preferredLocale: auth.shop.preferredLocale,
      cityLocality: auth.shop.cityLocality,
      stateCode: auth.shop.stateCode,
      isGuest: auth.shop.isGuest,
      phoneE164: auth.shop.phoneE164,
      upiVpa: auth.shop.upiVpa,
      upiPayeeName: auth.shop.upiPayeeName,
      gstEnabled: auth.shop.gstEnabled,
      gstin: auth.shop.gstin,
      defaultGstRateBps: auth.shop.defaultGstRateBps,
      onboardingStep: auth.shop.onboardingStep,
    },
    quota,
    parties,
    todayTransactions,
    todayExpenses,
    openJobCards,
    inventoryItems: invData.items,
    pendingStaging: invData.pendingStaging,
    todayGalla,
    totalReceivablePaise,
    lowStockCount,
  };

  return c.json({
    ok: true,
    requestId: c.get('requestId'),
    serverTimeMs: Date.now(),
    data: payload,
  });
}
