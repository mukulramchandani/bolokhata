// src/worker/env.ts
import type { ShopProfileDto } from '@shared/contracts';

export interface Env {
  DB: D1Database;
  MEDIA_BUCKET: R2Bucket;
  ASSETS: Fetcher;

  // Vars
  APP_ENV: string;
  APP_ORIGIN: string;
  TURNSTILE_SITE_KEY?: string;
  DEFAULT_VOICE_PIPELINE: 'HYBRID_ESCALATION' | 'TWO_HOP_SARVAM' | 'SINGLE_HOP_GEMINI';
  OTP_PRIMARY_PROVIDER: 'MSG91' | 'FIREBASE';
  GCP_REGION: string;
  GUEST_TRIAL_VOICE_LIMIT?: string;
  GUEST_TRIAL_SNAP_LIMIT?: string;
  FREE_MONTHLY_VOICE_LIMIT: string;
  FREE_MONTHLY_SNAP_LIMIT: string;

  // Secrets (optional in local/test mode, required in production)
  SESSION_HMAC_SECRET?: string;
  TURNSTILE_SECRET_KEY?: string;
  GEMINI_API_KEY?: string;
  GCP_VERTEX_SERVICE_ACCOUNT_JSON?: string;
  GCP_SPEECH_SERVICE_ACCOUNT_JSON?: string;
  GCP_TTS_API_KEY?: string;
  GCP_PROJECT_ID?: string;
  SARVAM_API_KEY?: string;
  MSG91_AUTH_KEY?: string;
  MSG91_DLT_TEMPLATE_ID?: string;
  MSG91_WHATSAPP_TEMPLATE_NAME?: string;
  MSG91_WHATSAPP_INTEGRATED_NUMBER?: string;
  FIREBASE_WEB_API_KEY?: string;
}

export interface AuthenticatedSession {
  sessionId: string;
  sessionState: 'GUEST_ACTIVE' | 'OTP_PENDING' | 'VERIFIED_ACTIVE' | 'REVOKED';
  clientIpHash: string;
  userAgentShort: string;
  shop: ShopProfileDto & {
    nextInvoiceSeq: number;
    nextJobSeq: number;
    voicePipelineFlag: 'HYBRID_ESCALATION' | 'TWO_HOP_SARVAM' | 'SINGLE_HOP_GEMINI';
  };
}

export interface AppVariables {
  requestId: string;
  requestStartMs: number;
  clientIpHash: string;
  userAgentShort: string;
  auth?: AuthenticatedSession;
}

export interface HonoAppEnv {
  Bindings: Env;
  Variables: AppVariables;
}
