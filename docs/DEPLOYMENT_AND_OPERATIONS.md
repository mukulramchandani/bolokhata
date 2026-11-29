# BoloKhata Deployment & Operations Guide

This guide covers environment configuration, Google Cloud (`gcloud`) setup, Cloudflare Workers + D1 deployment, verification commands, and troubleshooting.

---

## 1. Environment Configuration Files

| File | Tracked in Git | Purpose |
|---|---|---|
| `.dev.vars.example` | Yes | Template showing `GEMINI_API_KEY` and `GCP_TTS_API_KEY` |
| `.dev.vars` | **No** (`.gitignore`) | Local Worker secrets loaded automatically by `wrangler dev --local` |
| `.env.example` | Yes | Template showing Cloudflare deployment credentials & GCP project metadata |
| `.env` | **No** (`.gitignore`) | Local placeholders for `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_D1_DATABASE_ID` |
| `wrangler.jsonc` | Yes | Worker entrypoint, Static Assets config, D1 binding, non-secret `vars` (`GEMINI_MODEL`, `GEMINI_TTS_MODEL`, `TTS_PRIMARY_PROVIDER`) |

> **Security Rule:** Never prefix `GEMINI_API_KEY` or `GCP_TTS_API_KEY` with `VITE_`. Vite only injects `VITE_*` variables into browser JS bundles.

---

## 2. Google Cloud & Gemini Provisioning (`gcloud`)

BoloKhata uses two Google APIs via standard REST + API keys:
1. **Gemini API (`generativelanguage.googleapis.com`):** Powers `gemini-3-flash-preview` (audio-to-JSON) and Tier 2 TTS (`gemini-3.1-flash-tts-preview`).
2. **Cloud Text-to-Speech API (`texttospeech.googleapis.com`):** Powers Tier 1 `Chirp 3 HD` MP3 voices (`hi-IN`, `kn-IN`, `ta-IN`, `mr-IN`, `en-IN`).

To provision or rotate keys using `gcloud`:

```bash
# Set target billing-enabled GCP project
export GCP_PROJECT="YOUR_GCP_PROJECT_ID"

# Enable APIs
gcloud services enable \
  generativelanguage.googleapis.com \
  texttospeech.googleapis.com \
  apikeys.googleapis.com \
  --project="$GCP_PROJECT"

# Create restricted API keys
gcloud services api-keys create \
  --project="$GCP_PROJECT" \
  --display-name="BoloKhata Gemini API Key" \
  --api-target=service=generativelanguage.googleapis.com

gcloud services api-keys create \
  --project="$GCP_PROJECT" \
  --display-name="BoloKhata Cloud TTS Key" \
  --api-target=service=texttospeech.googleapis.com
```

Copy the returned `keyString` values into `.dev.vars`:
```env
GEMINI_API_KEY=...
GCP_TTS_API_KEY=...
```

> **Note on Quotas:** Free-tier Gemini API projects are subject to daily request caps (e.g., 20 requests/day on `gemini-3-flash` free tier). Link an active billing account / AI Studio credits to your Gemini project for uninterrupted demos and production traffic.

---

## 3. Cloudflare Workers & D1 Deployment

### 3.1 Authenticate Wrangler
Either run interactive OAuth login:
```bash
npx wrangler login
```
Or populate `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` inside `.env` and export them in your shell before running Wrangler commands:
```bash
set -a && source .env && set +a
```

### 3.2 Provision & Migrate Remote D1 Database
```bash
# 1. Create production D1 database
npx wrangler d1 create bolokhata-db

# 2. Paste the returned database_id into wrangler.jsonc (replace REPLACE_WITH_D1_DATABASE_ID)
#    and optionally record it in .env under CLOUDFLARE_D1_DATABASE_ID

# 3. Apply D1 schema and demo seed remotely
npm run db:migrate:remote
```

### 3.3 Upload Secrets & Deploy Unified Worker
```bash
# Upload Worker secrets (reads interactively or via stdin)
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put GCP_TTS_API_KEY   # Optional if relying on Gemini TTS Tier 2

# Build React PWA (./dist) and deploy single Worker + Static Assets
npm run deploy
```

---

## 4. Verification & Smoke Tests

```bash
# 1. Typecheck client + worker and build production SPA
npm run typecheck && npm run build

# 2. Confirm no secrets leaked into frontend bundle
grep -rnE "AIza|GEMINI_API_KEY|GCP_TTS_API_KEY" dist/ || echo "Clean"

# 3. Start local stack (Worker :8787 + Vite :5173)
npm run dev

# 4. Smoke-test bootstrap & demo presets
curl -s "http://127.0.0.1:8787/api/bootstrap?shopId=demo_shop_1"
curl -s -X POST http://127.0.0.1:8787/api/voice/preset \
  -H "Content-Type: application/json" \
  -d '{"shopId":"demo_shop_1","presetId":"hinglish_udhaar"}'
curl -s -X POST http://127.0.0.1:8787/api/voice/preset \
  -H "Content-Type: application/json" \
  -d '{"shopId":"demo_shop_1","presetId":"spoken_correction"}'
```

---

## 5. Troubleshooting

| Symptom | Cause & Resolution |
|---|---|
| `HTTP 429` (`GenerateRequestsPerDayPerProjectPerModel-FreeTier`) | Free-tier daily quota exhausted on `GEMINI_API_KEY`. Wait for daily reset or replace `GEMINI_API_KEY` in `.dev.vars` / Cloudflare Secrets with a billed AI Studio key. |
| `HTTP 402` (`Your prepayment credits are depleted`) | AI Studio project prepay credits are empty; top up billing in Google AI Studio or use a different funded key. |
| Microphone unavailable in browser | `navigator.mediaDevices.getUserMedia` requires a secure context (`https://` or `http://localhost`). Deploy to Cloudflare Workers (`*.workers.dev` HTTPS) for mobile phone testing. |
| Audio doesn't play automatically on iOS Safari | Verify `unlockAudio()` runs synchronously inside `VoiceDock`'s click handler; `useAudioPlayer.ts` automatically falls back to `window.speechSynthesis` if playback is blocked. |
| `npm run dev` says port `8787` in use | Stop any prior `wrangler dev` process (`pkill -f wrangler`) and re-run `npm run dev`. |
