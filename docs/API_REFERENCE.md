# BoloKhata V1.0 — Backend API Reference

All endpoints are served under same-origin `/api/*` by Hono (`src/worker/app.ts`) and return standardized envelopes defined in [src/shared/contracts.ts](../src/shared/contracts.ts):

- **Success:** `{ ok: true, requestId: string, serverTimeMs: number, deduplicated?: boolean, data: T }`
- **Error:** `{ ok: false, requestId: string, error: { code: ErrorCode, message: string, localizedPrompt?: string, retryAfterSeconds?: number } }`

## Middleware Chain
1. `requestContextMiddleware` — Generates ULID `requestId`, measures latency, hashes client IP (`SHA-256`), emits structured JSON logs.
2. `securityHeadersMiddleware` — Sets HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, CSP, and `Origin` / `Sec-Fetch-Site` CSRF validation on state-mutating verbs.
3. `sessionAuthMiddleware` — Resolves `__Host-bk_sess` (or `bk_sess_dev` on non-HTTPS local dev) against `users_sessions JOIN shops`.

---

## Endpoint Catalog

### Health
- `GET /api/health` *(Public)* — Returns `{ service: 'bolokhata-edge', status: 'healthy' }`.

### Auth (`/api/auth/*`)
- `POST /api/auth/guest` *(Public + Turnstile)* — Body: `GuestStartReqSchema`. Creates `shops(is_guest=1)` + `users_sessions(GUEST_ACTIVE)` + `GUEST_TRIAL` quota; sets session cookie.
- `POST /api/auth/send-otp` *(Public/Guest + Turnstile)* — Body: `SendOtpReqSchema` (`+91XXXXXXXXXX`, `WHATSAPP` | `SMS_DLT`). Enforces D1 sliding-window rate limits (max 3/phone/15m, max 8/IP/hr). Dispatches 4-digit OTP via `Msg91OtpProvider` (or `FirebaseStandbyOtpProvider`), including `\n@bolokhata.in #XXXX` WebOTP suffix on SMS.
- `POST /api/auth/verify-otp` *(Session)* — Body: `VerifyOtpReqSchema`. Verifies OTP; promotes guest shop in-place (`is_guest=0`) or merges `< 24h` guest trial records atomically into an existing verified shop matching `phone_e164`.
- `POST /api/auth/logout` *(Optional Session)* — Revokes session in D1 and clears session cookie.

### Onboarding & Bootstrap
- `POST /api/onboarding/consent` *(Auth)* — Body: `DpdpConsentReqSchema`. Verifies canonical `noticeTextSha256`, records `dpdp_consents`, advances `onboarding_step` to `SPOKEN_SETUP`.
- `PATCH /api/onboarding/shop-profile` *(Auth)* — Body: `UpdateShopSetupReqSchema`. Updates shop name, trade category (`SERVICE_JOB_CARDS` vs `RETAIL_STOCK`), UPI VPA, GST settings, and module toggles.
- `GET /api/bootstrap?dateIst=YYYY-MM-DD` *(Auth)* — Batched D1 read returning `BootstrapDto` (`shop`, `quota`, `parties`, `todayTransactions`, `todayExpenses`, `openJobCards`, `inventoryItems`, `pendingStaging`, `todayGalla`, `totalReceivablePaise`, `lowStockCount`).

### Voice AI (`/api/voice/*`)
- `POST /api/voice/turn` *(Auth + Quota)* — `multipart/form-data` (`audio`, `meta: VoiceTurnMetaSchema`, optional `intakeImage`). Executes adaptive hybrid extraction, deterministic guardrails, transactional commit, and 3-tier TTS. Deduplicates on `(shop_id, idempotency_key)`.
- `POST /api/voice/clarify` *(Auth)* — Body: `ClarifyReplyReqSchema`. Resolves a pending `CLARIFICATION_ASKED` turn from a 2-chip tap without re-recording audio.

### Snap-to-Khata (`/api/snap/*`)
- `POST /api/snap/analyze` *(Auth + Quota)* — `multipart/form-data` (`image <= 358,400 bytes` WebP/JPEG verified by magic bytes, optional `audio`, `meta`). Stores proof in R2, extracts items via multimodal Gemini, runs `auditBillArithmetic`, and either returns customer parchi review (`SnapAnalyzeResponseDto`) or stages supplier bill into `stock_in_staging(PENDING_VERIFY)`.
- `POST /api/snap/commit-bill` *(Auth)* — Body: `CommitSnapBillReqSchema`. Commits reviewed customer bill with explicit math resolution choice (`EXACT_MATCH` | `USED_COMPUTED` | `USED_HANDWRITTEN` | `MANUAL_OVERRIDE`).

### Ledger & Parties
- `GET /api/transactions?dateIst=&partyId=&limit=40` *(Auth)* — Lists committed transactions with items and split legs.
- `POST /api/transactions` *(Auth)* — Body: `ManualTransactionReqSchema`. Manual creation of `SALE_BILL`, `UDHAAR_GIVEN`, `UDHAAR_RECEIVED`, `SUPPLIER_PURCHASE`, `SUPPLIER_PAID`.
- `PATCH /api/transactions/:id` *(Auth)* — Body: `PatchTransactionReqSchema`. Patches amount, payment split, party, or due date with atomic party balance adjustments and `TX_PATCHED` audit entry.
- `POST /api/transactions/:id/undo` *(Auth)* — Body: `UndoReqSchema`. Reverses transaction, party receivable/payable delta, and inventory movements (`UNDO_RESTORE`).
- `GET /api/parties?type=&filter=DUE_TODAY|OVERDUE` *(Auth)* — Lists customer/supplier balances and due filters.
- `POST /api/parties` *(Auth)* — Body: `UpsertPartyReqSchema`. Creates/matches party with optional `disambiguatorTag`.
- `GET /api/parties/:id/ledger?limit=50` *(Auth)* — Chronological statement + R2 proof URLs + localized WhatsApp reminder text & UPI URI.
- `POST /api/parties/:id/mark-reminded` *(Auth)* — Stamps `last_reminder_sent_at_ms`.

### Job Cards (`/api/job-cards/*`)
- `GET /api/job-cards?status=OPEN,IN_PROGRESS,READY&dueIst=` *(Auth)* — Lists job cards ordered by status & promised pickup.
- `POST /api/job-cards` *(Auth)* — JSON (`CreateJobCardReqSchema`) or `multipart/form-data` (`meta` + optional `intakeImage`). Stage-1 intake + advance payment tracking.
- `POST /api/job-cards/:id/items` *(Auth)* — Body: `AddJobItemReqSchema`. Stage-2 mid-job spare part / labor addition + automatic spare part stock deduction.
- `POST /api/job-cards/:id/ready` *(Auth)* — Stage-3 flips status to `READY` and generates regional pickup WhatsApp copy & UPI link for `balanceDuePaise`.
- `POST /api/job-cards/:id/settle` *(Auth)* — Body: `SettleJobCardReqSchema`. Stage-4 records `JOB_CARD_INVOICE` (adjusting advance) and marks `DELIVERED`.

### Inventory (`/api/inventory/*`)
- `GET /api/inventory?lowStockOnly=0|1` *(Auth)* — Returns progressive SKU catalog and pending `stock_in_staging` queue.
- `POST /api/inventory/walk-talk-photo` *(Auth)* — `multipart/form-data` (`image`, optional `audio`, `businessDateIst`). Uploads shelf photo to R2 and sets tracked stock counts (`WALK_TALK_SET_COUNT`).
- `POST /api/inventory/staging/:id/approve` *(Auth)* — Body: `ApproveStockInReqSchema`. Mandatory Owner Verify Stock-In gate: updates stock, writes `VERIFIED_STOCK_IN` movements, and logs `SUPPLIER_PURCHASE`.
- `POST /api/inventory/staging/:id/discard` *(Auth)* — Marks staged supplier invoice `DISCARDED`.
- `POST /api/inventory/merge` *(Auth)* — Body: `MergeSkuReqSchema`. Merges duplicate SKUs, combining aliases & stock counts.

### Expenses, Galla & Exports
- `POST /api/expenses` *(Auth)* — Body: `CreateExpenseReqSchema`.
- `POST /api/expenses/:id/undo` *(Auth)* — Body: `UndoReqSchema`.
- `GET /api/galla/today?dateIst=` *(Auth)* — Live cash drawer breakdown with 00:00–03:59 AM IST carryover check.
- `POST /api/galla/reconcile` *(Auth)* — Body: `ReconcileGallaReqSchema` (`OPENING_CASH` | `CLOSING_COUNT`).
- `GET /api/exports/ca-pack?fromIst=&toIst=` *(Auth)* — Returns structured `CaExportPackDto` for client-side `XLSX`/`CSV`/`PDF` generation.

### Media & India DPDP Privacy
- `GET /api/media/*` *(Auth)* — Tenant-isolated R2 media streaming proxy.
- `GET /api/privacy/export` *(Auth)* — Full DPDP JSON data archive + media URL manifest + `DPDP_DATA_EXPORTED` audit entry.
- `POST /api/privacy/erase` *(Auth)* — Body: `{ confirmText: "DELETE" }`. Paginated R2 purge (`shops/{shopId}/`), cascading D1 shop deletion, anonymized `DPDP_ACCOUNT_ERASED` audit tombstone, and session cookie clearance.
