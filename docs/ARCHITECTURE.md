# BoloKhata V1.0 — System Architecture

> Complete specification reference: [TECHNICAL_ARCHITECTURE_LLD_V1_0.md](TECHNICAL_ARCHITECTURE_LLD_V1_0.md)

## 1. Single-Origin Cloudflare Edge Topology

Both the React 19 PWA static bundle (`dist/client`) and the Hono v4 API (`src/worker/index.ts`) deploy as a single Cloudflare Worker configured via [wrangler.jsonc](../wrangler.jsonc) (`run_worker_first: ["/api/*"]`, `not_found_handling: "single-page-application"`, `nodejs_compat`).

- **Zero CORS Overhead:** All API calls target same-origin `/api/*`.
- **Zero Workers KV Usage:** Sessions, sliding-window OTP rate limits, and monthly `usage_quotas` are persisted in Cloudflare D1 using indexed point lookups and atomic `env.DB.batch([...])` commits.
- **Zero Worker Image/PDF/XLSX CPU:** Client photo resizing (`< 300 KB` WebP/JPEG), shop UPI standee QR decoding (`BarcodeDetector` + `jsQR`), dynamic UPI QR SVG generation (`qrcode`), and CA `XLSX`/`CSV`/`PDF` exports execute 100% in the browser.
- **Stack-Safe Audio Base64:** Worker binary encoding uses `Buffer.from(bytes).toString('base64')` under `nodejs_compat`.

## 2. Database & Private Media Storage

### Cloudflare D1 (`migrations/0001_initial_schema.sql`)
17 relational tables keyed by monotonic 26-character Crockford ULIDs (`src/shared/ulid.ts`), storing monetary values in integer paise (`*_paise`), quantities in integer milli-units (`*_milli`), and business dates in `Asia/Kolkata` (`IST`, `src/shared/istDate.ts`):

| Domain | Tables |
| :--- | :--- |
| Tenant, Auth & DPDP | `shops`, `users_sessions`, `dpdp_consents`, `usage_quotas` |
| Parties & Ledger | `parties`, `transactions`, `transaction_payments`, `transaction_items` |
| Service Job Cards | `job_cards`, `job_card_items` |
| Progressive Inventory | `inventory_items`, `inventory_movements`, `stock_in_staging` |
| Cash & Telemetry | `expenses`, `galla_reconciliations`, `voice_turns`, `audit_logs` |

### Private Cloudflare R2 (`env.MEDIA_BUCKET`)
- Deterministic tenant-scoped object paths:
  - Kaccha bills / parchi proofs: `shops/{shopId}/bills/{draftOrTxId}.webp`
  - Supplier stock-in invoices: `shops/{shopId}/stock-in/{stagingId}.webp`
  - Job card intake photos: `shops/{shopId}/jobs/{jobId}/intake.webp`
  - Shelf audit photos: `shops/{shopId}/inventory/{shelfId}/shelf.webp`
- **Raw Voice Audio Ephemerality:** Voice bytes uploaded to `/api/voice/turn` or `/api/snap/analyze` remain strictly in Worker RAM (`try { ... } finally { audioRef = null; }`) and are never written to R2, D1, or logs.
- **Authenticated Zero-Egress Proxy:** `GET /api/media/*` validates `__Host-bk_sess`, performs a constant-time prefix check against `shops/${auth.shop.id}/`, and streams `R2ObjectBody.body` with `Cache-Control: private, max-age=2592000, immutable`.

## 3. Adaptive AI Mesh & Deterministic Guardrails

### Voice Orchestration (`src/worker/domain/voiceOrchestrator.ts`)
1. **Context Serialization (`src/worker/ai/contextBuilder.ts`):** Compact pipe-delimited shop lexicon (`<= 1,050` tokens) containing active parties (top 40), open job cards (top 15), top SKUs (top 50), and recent turn/pending clarification state.
2. **Primary Extraction (`src/worker/ai/geminiAdapter.ts`):** Single-hop Gemini 3 Flash (`gemini-3-flash-preview`) producing schema-constrained JSON (`VOICE_EXTRACTION_JSON_SCHEMA`).
3. **Adaptive Escalation (`src/worker/domain/guardrails.ts`):** Escalates within the same request to `SarvamSaarasAsrAdapter` (`saaras:v3`, failing over to `GcpChirp2AsrAdapter`) + text reconciliation whenever `X-Audio-Snr-Db < 8.0`, `acoustic_quality === 'NOISY'`, confidence thresholds dip (`amount < 0.88`, `payment_mode < 0.88`, `party < 0.85`), or unverified colloquial Indian numerals are detected.
4. **Disagreement Brake & Gates:** Disagreement on amount or payment mode clamps confidence to `0.65` and returns a 2-chip `CLARIFICATION_ASKED` response. Normal commits require `>= 0.80`; stale offline replays (`> 20s`) require `>= 0.90` and suppress TTS audio playback.
5. **3-Tier TTS (`src/worker/ai/ttsChain.ts`):** Tier 1 GCP Cloud TTS `Chirp 3: HD` (MP3, static-phrase edge cache) -> Tier 2 Sarvam `bulbul:v2` or Gemini Flash TTS (raw PCM wrapped in 44-byte RIFF/WAV header) -> Tier 3 `CLIENT_SPEECH_SYNTHESIS`.

### Deterministic Financial Math (`src/worker/domain/guardrails.ts` & `src/shared/currency.ts`)
- **Indian Colloquial Numbers & Units:** Deterministic detection of *sawa sau*, *dedh sau*, *paune do sau*, *dhai sau*, *sade teen sau*, *sawa/dedh/dhai hazaar*, and unit conversion (*pao*, *aadha*, *sawa kilo*, *dedh kilo*, *peti*, *darjan*).
- **Math Auditor (`auditBillArithmetic`):** Cross-checks $\sum(\text{qtyMilli} \times \text{unitPricePaise} / 1000) + \text{tax} - \text{discount}$ against stated/handwritten totals (`>= ₹1` triggers mismatch review).
- **Indic Phonetic Party Resolver (`computeIndicPhoneticCode` + `resolveShopParty`):** Strips honorifics, collapses aspirated Romanized Indic variants, and triggers 2-chip disambiguation on duplicate customer names (e.g., *Raju (Plumber)* vs *Raju (Tailor)*).
- **Half-Even GST Split (`computeHalfEvenGstSplit`):** Banker's rounding splitting intra-state tax into `cgstPaise` + `sgstPaise` with exact single-paisa invariant.
