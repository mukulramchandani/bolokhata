# BoloKhata V1.0 — Deployment & Operations Runbook

## 1. Environment Configuration: `.env` vs `.dev.vars`

BoloKhata separates **Cloudflare deployment CLI credentials** from **Worker runtime secrets**:

### A. `.env` (Cloudflare CLI & Provisioning Metadata — Gitignored)
Copy `.env.example` to `.env` for Wrangler CLI authentication when deploying from your local shell or CI:
- `CLOUDFLARE_API_TOKEN` — Cloudflare API Token created with the **"Edit Cloudflare Workers"** template (plus D1 & R2 edit permissions).
- `CLOUDFLARE_ACCOUNT_ID` — Found on the Cloudflare Dashboard right sidebar (Workers & Pages Overview).
- `CLOUDFLARE_D1_PROD_ID` / `CLOUDFLARE_D1_STAGING_ID` — D1 database UUIDs returned when creating D1 databases (to place into `wrangler.jsonc`).

Load `.env` into your shell session before running remote Wrangler commands:
```bash
set -a && source .env && set +a
npx wrangler whoami
```
*(Alternatively, run `npx wrangler login` interactively in a browser-enabled terminal.)*

### B. `.dev.vars` (Local Miniflare Worker Secrets — Gitignored)
Used automatically by `npm run dev` (`vite` + Miniflare) and `npm test`:
- `SESSION_HMAC_SECRET` — 64-char hex secret for session & IP hashing.
- `TURNSTILE_SECRET_KEY` — Cloudflare Turnstile secret (use `1x0000000000000000000000000000000AA` for always-pass testing).
- `GEMINI_API_KEY` — Google AI Studio key for Gemini 3 Flash (primary voice & Snap-to-Khata) and Tier-2 TTS fallback (or set `GCP_VERTEX_SERVICE_ACCOUNT_JSON` to draw via GCP Vertex AI using either a standard SA JSON or keyless Workload Identity Federation `type: "workload_identity"` config).
- `GCP_SPEECH_SERVICE_ACCOUNT_JSON` (or `GCP_TTS_API_KEY`) — Google Cloud TTS (`Chirp 3: HD`) & STT v2 (`Chirp 2`) credentials (supports both standard SA JSON and `type: "workload_identity"` OIDC WIF JSON when `constraints/iam.disableServiceAccountKeyCreation` is enforced).
- `SARVAM_API_KEY` — Sarvam AI Saaras v3 Indic ASR escalation & Bulbul v2 TTS failover.
- `MSG91_AUTH_KEY`, `MSG91_DLT_TEMPLATE_ID`, `MSG91_WHATSAPP_TEMPLATE_NAME`, `MSG91_WHATSAPP_INTEGRATED_NUMBER` — Production WhatsApp Utility OTP & TRAI DLT SMS delivery (`FIREBASE_WEB_API_KEY` optional standby).

---

## 2. One-Time Cloudflare Production Provisioning

```bash
# 1. Authenticate Wrangler (either via .env CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID or `wrangler login`)
npx wrangler whoami

# 2. Provision APAC D1 Database & Private R2 Bucket
npx wrangler d1 create bolokhata-d1-prod --location=apac
npx wrangler r2 bucket create bolokhata-media-prod --location=apac

# 3. Put the returned D1 database_id into wrangler.jsonc (`d1_databases[0].database_id`),
#    and verify `vars.APP_ORIGIN` matches your production domain or `*.workers.dev` URL!

# 4. Apply remote D1 schema migrations
npx wrangler d1 migrations apply bolokhata-d1-prod --remote

# 5. Push production Worker secrets (targets Worker "bolokhata" defined in wrangler.jsonc)
npx wrangler secret put SESSION_HMAC_SECRET
npx wrangler secret put TURNSTILE_SECRET_KEY
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put GCP_VERTEX_SERVICE_ACCOUNT_JSON
npx wrangler secret put GCP_SPEECH_SERVICE_ACCOUNT_JSON
npx wrangler secret put GCP_TTS_API_KEY
npx wrangler secret put GCP_PROJECT_ID
npx wrangler secret put SARVAM_API_KEY
npx wrangler secret put MSG91_AUTH_KEY
```

*(For staging, create `bolokhata-d1-staging` and `bolokhata-media-staging`, update `env.staging` in `wrangler.jsonc`, and pass `--env staging`.)*

---

## 3. Build, CI Gates & Deploy

Every release passes all gates defined in `.github/workflows/ci-deploy.yml`:

```bash
npm run lint         # ESLint zero-error check
npm run typecheck    # Client & Worker strict TypeScript check
npm test             # Vitest unit + Miniflare D1/R2 integration tests
npm run eval:golden  # Golden voice (250) + parchi (100) accuracy & math recall gates
npm run build        # Builds dist/bolokhata + dist/client + dist/client/sw.js
npm run deploy       # vite build && wrangler deploy (updates bolokhata Worker)
```

## 4. Free-Tier Protection & Upgrade Thresholds
- Cloudflare Workers Free tier caps CPU time at `10ms` per invocation (`100K` reqs/day, `100K` D1 writes/day).
- Upgrade to **Workers Paid ($5/month)** before daily requests cross `70,000/day`, daily D1 writes cross `70,000/day`, or P99 Worker CPU approaches `7.5ms`. Zero code or schema changes are required when upgrading.
