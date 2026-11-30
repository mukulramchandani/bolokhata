export interface Env {
  DB?: D1Database;
  ASSETS?: Fetcher;
  GEMINI_API_KEY?: string;
  GCP_TTS_API_KEY?: string;
  GEMINI_MODEL?: string;
  GEMINI_TTS_MODEL?: string;
  TTS_PRIMARY_PROVIDER?: 'auto' | 'gcp_chirp3' | 'gemini_tts' | 'none';
  DEMO_MODE?: string;
  STORAGE_BACKEND?: 'd1' | 'sqlite' | 'memory';
}

const PLACEHOLDER_RE =
  /^(your[_-]|replace[_-]|placeholder|<[^>]+>|xxx+|changeme|demo[_-]?key)/i;

export function hasConfiguredApiKey(value?: string | null): boolean {
  const trimmed = (value || '').trim();
  if (!trimmed) return false;
  if (PLACEHOLDER_RE.test(trimmed)) return false;
  return trimmed.length >= 12;
}

export function isLiveGeminiEnabled(env: Env): boolean {
  if ((env.DEMO_MODE || '').trim().toLowerCase() === 'true') {
    return false;
  }
  return hasConfiguredApiKey(env.GEMINI_API_KEY);
}
