# BoloKhata V1.0 (Phase 1 PWA)

Voice-first billing, *udhaar khata*, 4-stage job cards, Snap-to-Khata (*Photo + Bolo*), progressive inventory, and evening *galla* reconciliation for Indian micro-merchants — built on **React 19 + Tailwind CSS v4 + Workbox PWA + Hono on Cloudflare Workers + D1 + R2**.

> **Authoritative Blueprint:** See [docs/TECHNICAL_ARCHITECTURE_LLD_V1_0.md](docs/TECHNICAL_ARCHITECTURE_LLD_V1_0.md).

---

## Key Capabilities (Implemented V1.0 Scope)

1. **60-Second Onboarding & Compliance:**
   - WhatsApp / Instagram / Facebook In-App Browser detector with 1-tap Chrome `intent://` & iOS Safari rescue (`src/client/utils/inAppBrowserDetector.ts`).
   - Instant Guest Sandbox (`POST /api/auth/guest`) + zero-data-loss Guest-to-Phone OTP promotion (`MSG91` WhatsApp + TRAI DLT SMS WebOTP format + standby Firebase adapter, guarded by Cloudflare Turnstile and D1 sliding-window rate limits).
   - 6-language visual tile selector (`hi-IN`, `en-IN`, `kn-IN`, `ta-IN`, `mr-IN`, `gu-IN`) with SHA-256-verified regional India DPDP consent logging (`dpdp_consents`).
   - 15-second spoken shop & trade setup configuring dynamic vertical navigation (`SERVICE_JOB_CARDS` vs `RETAIL_STOCK`) + client-side Shop UPI QR standee scanner (`BarcodeDetector` + `jsQR`).
2. **Adaptive Voice Billing & Deterministic Guardrails (`19 Intents`):**
   - Primary single-hop Gemini 3 Flash extraction (`<= 1,050`-token compact shop context) with automatic in-request escalation to **Sarvam AI Saaras v3** (failing over to **GCP Speech-to-Text v2 Chirp 2**) on low SNR (`< 8 dB`), low confidence, noisy acoustic quality, or unverified colloquial Indian numbers.
   - Deterministic server guardrails (`src/worker/domain/guardrails.ts`): colloquial Indian numbers (*sawa sau*, *dedh sau*, *paune do sau*, *dhai sau*, *sade teen sau*, *sawa/dedh/dhai hazaar*), fractional units (*pao*, *aadha*, *peti*, *darjan*), arithmetic auditing, Indic phonetic duplicate-name resolution (*Raju Plumber* vs *Raju Tailor*), confidence gates (`0.80` normal / `0.90` stale offline replay / `0.65` cross-model disagreement clamping), 2-chip clarification, single-field spoken patching (`CORRECT_LAST`), and 10-second transactional `UNDO_LAST`.
   - 3-Tier TTS chain (`GCP Cloud TTS Chirp 3: HD` -> `Sarvam Bulbul v2` / `Gemini Flash TTS` with 44-byte WAV header -> `window.speechSynthesis` fallback).
3. **Udhaar Khata, 4-Stage Voice Job Cards & Snap-to-Khata:**
   - Split payments (`Cash + UPI + Udhaar + Advance Adjusted`), integer-paise & half-even CGST/SGST/IGST math, dynamic amount-locked UPI QR SVGs, A4/80mm `@media print` receipts, and polite regional WhatsApp templates.
   - 4-stage service Job Cards (`OPEN` intake + R2 photo -> `IN_PROGRESS` mid-job parts + stock deduction -> `READY` WhatsApp pickup alert -> `DELIVERED` `JOB_CARD_INVOICE` settlement).
   - Snap-to-Khata (*Photo + Bolo*) with `< 300 KB` client WebP/JPEG compression, R2 private proof storage, Math Mismatch catch (e.g., `₹390` written vs `₹410` computed), Walk-and-Talk shelf inventory, SKU merging, and mandatory Owner Verify Stock-In staging.
4. **Evening Galla, CA Exports & India DPDP Privacy:**
   - Deterministic `Asia/Kolkata` (`IST`) cash-drawer reconciliation formula with 00:00–03:59 AM carryover support, plus 100% client-side CA Pack exports (`XLSX`, `CSV`, `PDF`).
   - 1-tap DPDP full JSON export (`GET /api/privacy/export`) and cascading R2 + D1 erasure with anonymized audit tombstone (`POST /api/privacy/erase`).
5. **Pragmatic Offline Sync & Phase 1.5 Capacitor Seam:**
   - All hardware/storage/output APIs live behind 5 DI interfaces (`IAudioRecorder`, `ICameraBridge`, `ILocalStore`, `IPrintBridge`, `IShareBridge`), backed by Dexie.js IndexedDB + lock-guarded FIFO `OutboundSyncCoordinator` + Workbox `injectManifest` Service Worker.

---

## Documentation Index

- [docs/TECHNICAL_ARCHITECTURE_LLD_V1_0.md](docs/TECHNICAL_ARCHITECTURE_LLD_V1_0.md) — Authoritative HLD/LLD specification.
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Implemented system architecture, D1/R2 data layout, and AI mesh details.
- [docs/API_REFERENCE.md](docs/API_REFERENCE.md) — Complete Hono REST & multipart API specification.
- [docs/FRONTEND_GUIDE.md](docs/FRONTEND_GUIDE.md) — Tactile Daylight Counter design tokens, state machines, DI adapters, and offline sync.
- [docs/DEPLOYMENT_AND_OPERATIONS.md](docs/DEPLOYMENT_AND_OPERATIONS.md) — Cloudflare D1/R2/Worker setup, `.env` & `.dev.vars` secrets, CI/CD, and operations.

---

## Quick Start (Local Development)

```bash
# 1. Install dependencies
npm install

# 2. Configure local Worker secrets
cp .dev.vars.example .dev.vars
# Add GEMINI_API_KEY (and optional GCP / Sarvam / MSG91 keys) into .dev.vars

# 3. Apply the 17-table D1 schema locally
npx wrangler d1 migrations apply bolokhata-d1-prod --local

# 4. Start Vite + Miniflare local Worker + local D1/R2
npm run dev
```

## Verification & Quality Gates

```bash
npm run lint         # ESLint across src, tests, and evals
npm run typecheck    # Strict TypeScript check (tsconfig.client.json + tsconfig.worker.json)
npm test             # Vitest unit + Cloudflare Workers D1/R2 integration tests
npm run eval:golden  # Golden accuracy & math-mismatch release gate (250 voice + 100 parchi cases)
npm run build        # Production Cloudflare Worker + Vite Client SPA + Workbox SW bundle
```
