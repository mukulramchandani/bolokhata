export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  GEMINI_API_KEY: string;
  GCP_TTS_API_KEY?: string;
  GEMINI_MODEL: string;
  GEMINI_TTS_MODEL: string;
  TTS_PRIMARY_PROVIDER: 'auto' | 'gcp_chirp3' | 'gemini_tts' | 'none';
}
