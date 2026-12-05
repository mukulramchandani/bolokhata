# BoloKhata V1.0 (Phase 1 PWA) — Principal Technical Architecture (HLD) & Low-Level Design (LLD) Specification

**Document Status:** Implementation-Ready Production Blueprint (Phase 1 V1.0 Locked Scope)  
**Target Release:** Mobile-First Progressive Web App (PWA) with Zero-Rewrite Capacitor Phase 1.5 Seam  
**Runtime Topology:** Single-Origin Cloudflare Workers + Workers Static Assets + D1 (SQLite) + R2 + Multi-Provider Indic Voice/Vision AI Mesh  
**Date:** December 2026

---

## Table of Contents

1. [Section 1: High-Level Architecture (HLD) & System Context](#section-1-high-level-architecture-hld--system-context)
2. [Section 2: Architecture Decision Records (ADRs)](#section-2-architecture-decision-records-adrs)
3. [Section 3: Complete Database Low-Level Design (Cloudflare D1 SQLite)](#section-3-complete-database-low-level-design-cloudflare-d1-sqlite)
4. [Section 4: Client-Side Storage & Pragmatic Offline Sync LLD](#section-4-client-side-storage--pragmatic-offline-sync-lld)
5. [Section 5: Complete Backend API Specification (Hono on Cloudflare Workers)](#section-5-complete-backend-api-specification-hono-on-cloudflare-workers)
6. [Section 6: Unified Voice & Multimodal AI Orchestrator LLD](#section-6-unified-voice--multimodal-ai-orchestrator-lld)
7. [Section 7: Detailed End-to-End Sequence Diagrams](#section-7-detailed-end-to-end-sequence-diagrams)
8. [Section 8: UI/UX Design System, Screen Architecture & Frontend State Machines](#section-8-uiux-design-system-screen-architecture--frontend-state-machines)
9. [Section 9: Security, Privacy & India DPDP Act Compliance LLD](#section-9-security-privacy--india-dpdp-act-compliance-lld)
10. [Section 10: Complete Repository Structure, DevOps & Unit Economics](#section-10-complete-repository-structure-devops--unit-economics)
11. [Appendix: Architectural Assumptions & Edge-Case Resolutions](#appendix-architectural-assumptions--edge-case-resolutions)

---

## Section 1: High-Level Architecture (HLD) & System Context

BoloKhata V1.0 operates as a single-origin, edge-rendered Progressive Web App (`https://bolokhata.in`) engineered for Indian shop counters characterized by loud ambient vehicle/workshop noise, dusty or greasy hands, budget Android viewports ($360 \times 800$), and intermittent 4G signal dips. Every hardware capability, storage engine, and AI model provider is encapsulated behind strict TypeScript interfaces to achieve $< 2.0\text{s}$ median Push-to-Talk turnaround while maintaining $< \text{₹}25/\text{active shop/month}$ AI COGS and a zero-rewrite migration path to Capacitor in Phase 1.5.

### 1.1 System Architecture Diagram

```mermaid
flowchart TB
    subgraph ClientDevice["Merchant Mobile Browser (Android Chrome / iOS Safari)"]
        UI["React 19 + Tailwind v4 UI\n('Tactile Daylight Counter')"]
        Adapters["Hardware & Platform Adapter Layer\nIAudioRecorder | ICameraBridge | ILocalStore | IPrintBridge | IShareBridge"]
        MediaEngine["Client Media & Export Engine\n• Web Audio RMS Ring + 1.8s Silence Gate\n• OffscreenCanvas WebP/JPEG (<300KB)\n• BarcodeDetector/jsQR Standee Parser\n• Client UPI QR SVG + SheetJS/jsPDF CA Export"]
        SW["Workbox Service Worker\nApp Shell Precache (<1.2s Cold Start)"]
        IDB[("Dexie.js (IndexedDB)\n• Read Cache (Khata, Jobs, Stock, Today)\n• FIFO Outbound Sync Queue (Blobs + ULID)")]
        WebSpeech["Browser Fallback TTS\nwindow.speechSynthesis (hi-IN/kn-IN/ta-IN)"]

        UI --> Adapters
        Adapters --> MediaEngine
        Adapters --> IDB
        UI --> SW
        Adapters -. "Tier-3 Timeout Fallback" .-> WebSpeech
    end

    subgraph ExternalClientLinks["Zero-Cost Device Handoffs (100% Client-Side)"]
        WhatsApp["WhatsApp Deep Links\n(wa.me/?text=... Polite Reminders & Bills)"]
        UPIApps["UPI Payment URI / Dynamic QR\n(upi://pay?pa=...&am=...&cu=INR)"]
        BrowserPrint["Native Print Dialog\n(A4 / 80mm Receipt CSS @media print)"]
    end

    MediaEngine --> WhatsApp
    MediaEngine --> UPIApps
    MediaEngine --> BrowserPrint

    subgraph CloudflareEdge["Cloudflare India Edge (BLR / BOM / DEL / MAA / HYD — Single Origin)"]
        Assets["Workers Static Assets\n(Immutable Vite Bundles + Manifest)"]
        Turnstile["Cloudflare Turnstile\n(Bot & OTP Abuse Shield)"]
        Worker["Cloudflare Worker (Hono v4 API)\n• Auth & Guest Session Middleware\n• Quota & Sliding-Window Rate Guard\n• Unified Voice & Multimodal Orchestrator\n• Deterministic Math & Phonetic Guardrails\n• Ephemeral V8 Audio Buffer (Zero Disk Persistence)"]
        D1[("Cloudflare D1 (SQLite — APAC Primary)\n17 Normalized Tables (Integer Paise)\nTransactional db.batch() Commits")]
        R2[("Cloudflare R2 (Private Bucket)\nbolokhata-media-prod\nCropped Parchi Proofs & Job Photos")]

        Worker --> D1
        Worker --> R2
        Worker --> Turnstile
    end

    SW -- "HTTPS TLS 1.3 (Zero CORS)" --> Assets
    Adapters -- "JSON & Multipart POST\n(Idempotency-Key Header)" --> Worker
    UI -- "Authenticated Media Proxy\nGET /api/media/*" --> Worker

    subgraph AIMesh["Multi-Provider AI & Speech Mesh (Provider-Agnostic Server Adapters)"]
        Gemini["Google Gemini 3 Flash\n(AI Studio / Vertex GCP Credits)\nPrimary Audio->JSON & 'Photo+Bolo' Fusion"]
        SarvamASR["Sarvam AI Saaras v3\n(Shop SKU/Party Keyterm Prompting)\nConfidence/Noise Escalation Indic ASR"]
        GCPChirpASR["GCP Speech-to-Text v2 (Chirp 2)\n(GCP Free Tier / Trial Credits)\nSecondary ASR Failover"]
        ChirpTTS["Tier-1 TTS: GCP Cloud TTS\n(Chirp 3: HD Indian Voices — 1M Free Chars/Mo)"]
        SecondaryTTS["Tier-2 TTS: Sarvam Bulbul v2 /\nGemini Flash TTS (1.2s Failover)"]
    end

    subgraph AuthProviders["Indian Telecom OTP Rails"]
        MSG91["MSG91 WhatsApp OTP + TRAI DLT SMS\n(WebOTP @bolokhata.in Auto-Read)"]
        FirebaseAuth["Firebase Phone Auth Adapter\n(GCP Free Quota Standby)"]
    end

    Worker -- "Primary Single-Hop (<1.0s)" --> Gemini
    Worker -. "Escalation if SNR<8dB or Conf<0.88" .-> SarvamASR
    Worker -. "ASR Failover" .-> GCPChirpASR
    Worker -- "Tier-1 Synthesis (<300ms)" --> ChirpTTS
    Worker -. "Tier-2 Failover" .-> SecondaryTTS
    Worker --> MSG91
    Worker -. "Standby Auth Flag" .-> FirebaseAuth
```

### 1.2 Request Lifecycle & India Edge Topology

1. **Single-Origin Edge Termination (`https://bolokhata.in`):** Both static PWA assets and `/api/*` Hono endpoints are served from a single Cloudflare Worker deployment using Workers Static Assets. This eliminates CORS preflight (`OPTIONS`) round-trips—saving $80\text{–}180\text{ms}$ per mobile 4G mutation—and guarantees a secure context (`HTTPS`) required by browser `navigator.mediaDevices.getUserMedia` and `CredentialsContainer` (`WebOTP`).
2. **India PoP Execution & D1 Placement:** Incoming connections from Tier-1/2/3 Indian towns terminate at local Cloudflare India PoPs (Bengaluru `BLR`, Mumbai `BOM`, New Delhi `DEL`, Chennai `MAA`, Hyderabad `HYD`, Kolkata `CCU`). The Cloudflare D1 database is provisioned with `locationHint = "apac"` (hosted in Mumbai/Singapore APAC region), and Worker Smart Placement remains **disabled** so TLS termination, Turnstile validation, and parallel upstream AI calls (`Gemini` / `GCP asia-south1 Mumbai` / `Sarvam India`) initiate immediately from the nearest Indian edge node while D1 writes execute in a single atomic `env.DB.batch([...])` round-trip.
3. **End-to-End Voice Turn Latency Budget ($< 2,000\text{ms}$ P50 on 4G):**
   - **Client Finalization ($80\text{ms}$):** User releases Mic Orb (or $1.8\text{s}$ post-speech RMS silence gate triggers); `MediaRecorder` flushes final $16\text{kbps}$ Opus/MP4 chunk ($18\text{–}32\text{ KB}$ for a $10\text{s}$ utterance) and attaches acoustic telemetry headers (`X-Audio-Duration-Ms`, `X-Audio-Snr-Db`).
   - **4G Uplink to Indian Cloudflare PoP ($110\text{ms}$):** Multipart `POST /api/voice/turn` over persistent HTTP/3 (`QUIC`) connection.
   - **D1 Context Hydration ($45\text{ms}$):** Single batched read fetches shop settings, top 40 active parties, open job cards, top 60 SKUs, and last committed transaction (for 10s Undo / *"450 nahi 550 tha"* patching).
   - **Adaptive Voice Extraction ($820\text{ms}$ clean / $1,380\text{ms}$ noisy escalation):** Gemini 3 Flash processes compressed audio + compact shop lexicon into strict Structured JSON. If acoustic $\text{SNR} < 8\text{ dB}$ or numeric/party confidence $< 0.88$, the Worker fires a secondary Indic ASR pass (Sarvam AI Saaras with shop keyterms) before finalizing extraction.
   - **Deterministic Guardrails & Atomic D1 Commit ($55\text{ms}$):** Pure TypeScript normalizes colloquial Indian numbers (*sawa sau*, *dhai sau*), audits $\sum(\text{qty} \times \text{unit\_price})$, resolves duplicate party names phonetically, checks the $0.80$ confidence gate, and commits all ledger/stock/audit rows in one `env.DB.batch()` call.
   - **3-Tier Regional TTS ($260\text{ms}$):** GCP Cloud TTS (`Chirp 3: HD` in `asia-south1`) synthesizes the $< 15\text{-word}$ regional confirmation into $24\text{kbps}$ MP3 and returns it inline in the JSON envelope (base64) so the client plays audio immediately via its pre-unlocked `AudioContext` without a second HTTP fetch.
   - **Total Median E2E Turnaround:** **$1,370\text{ms}$** (clean speech) and **$1,930\text{ms}$** (noisy workshop escalation)—strictly inside the $< 2.0\text{s}$ SLA.

---

## Section 2: Architecture Decision Records (ADRs)

### ADR-01: Indic Voice Accuracy Pipeline & 3-Tier TTS Chain

* **Status:** Accepted
* **Context:** In an Indian shop counter, mishearing *"chaar sau pachas"* (₹450) as *"chaar hazaar pachas"* (₹4,050), confusing *Cash* vs. *Udhaar*, or mixing up *Raju Plumber* and *Raju Tailor* permanently destroys merchant trust. Speech inputs contain heavy code-mixing (Hinglish, Kanglish, Tanglish), regional fractional numbers (*dedh sau*, *paune do sau*), trade slang (*klach wire*, *brek shoe*), and $> 75\text{ dBA}$ background traffic or grinder noise. We must maximize financial and entity accuracy while staying under $< 2.0\text{s}$ latency and $< \text{₹}25/\text{shop/month}$ AI COGS.
* **Evaluated Topologies:**

| Topology | E2E Latency (4G P50) | Monthly Cost ($75\text{ min}$ / $750\text{ turns}$) | Noisy Indic Code-Mix & Number Accuracy | Key Tradeoff Analysis |
| :--- | :--- | :--- | :--- | :--- |
| **1. Pure Single-Hop Multimodal** (Audio $\to$ Gemini 3 Flash $\to$ JSON) | $1.25\text{s} - 1.45\text{s}$ | $\approx \text{₹}6.80 / \text{shop}$ | $\approx 90.5\%$ first-try in $> 75\text{ dBA}$ shop noise | Fastest and cheapest; natively handles "Photo + Bolo". However, pure multimodal audio tokenization occasionally drops rapid unstressed syllables in Kanglish/Tanglish or guesses digits under vehicle horn bursts. |
| **2. Pure Two-Hop Specialized Indic ASR + LLM** (Sarvam Saaras / GCP Chirp $\to$ Gemini 3 Flash Text) | $1.85\text{s} - 2.35\text{s}$ | $\approx \text{₹}26.50 - \text{₹}38.00 / \text{shop}$ | $\approx 95.8\%$ first-try (with SKU/party keyterms) | Best raw phonetic recognition on Indian accents and regional numerals, *but* executing two sequential network hops on $100\%$ of turns risks breaching $< 2.0\text{s}$ on jittery 4G and pushes monthly COGS above the $\text{₹}25$ ceiling. |
| **3. Adaptive Confidence-Escalation Hybrid (Selected)** | $1.37\text{s}$ ($85\%$ turns) / $1.93\text{s}$ ($15\%$ turns) | $\approx \text{₹}11.90 / \text{shop}$ | **$\approx 96.4\%$ effective accuracy ($0\%$ silent wrong saves)** | Uses Single-Hop Gemini 3 Flash (seeded with shop lexicon) as the fast path, and automatically escalates to **Sarvam AI Saaras** (with GCP STT v2 Chirp failover) inside the same request whenever acoustic noise is high or numeric/entity confidence dips. |

* **Decision:**
  1. **Implement Topology 3 (Adaptive Confidence-Escalation Hybrid)** behind clean provider-agnostic server interfaces (`IAsrProvider`, `IMultimodalExtractor`, `ITtsProvider`), controlled per-shop or cohort via feature flag `VOICE_PIPELINE_STRATEGY` (`HYBRID_ESCALATION` default, `TWO_HOP_SARVAM`, `SINGLE_HOP_GEMINI`).
  2. **Escalation Triggers (Deterministic Server Rules):** While the raw audio buffer sits in Worker memory, if **any** of the following hold—(a) client `X-Audio-Snr-Db < 8.0`, (b) primary model `amount_confidence < 0.88` or `payment_mode_confidence < 0.88` or `party_confidence < 0.85`, (c) primary model flags `acoustic_quality === "NOISY"`, or (d) colloquial Indian number cross-checker detects an unverified fractional phrase (*paune*, *sawa*, *dhai*, *sade*)—the orchestrator invokes `SarvamSaarasAdapter.transcribe(audioBuffer, shopKeyterms)` (falling back to `GcpChirp2Adapter` on $900\text{ms}$ timeout) and runs a fast text reconciliation pass ($\approx 240\text{ms}$).
  3. **Disagreement Hard-Brake:** If primary audio extraction and secondary Indic ASR disagree on `total_amount_paise` or `payment_mode`, the orchestrator deterministically clamps `effective_confidence = 0.65`, suppressing silent D1 commit and returning a `CLARIFY_NEEDED` response with 2 giant quick-tap chips comparing the two candidates.
  4. **3-Tier Resilient TTS Chain:**
     - **Tier 1 (Primary):** **Google Cloud Text-to-Speech (`Chirp 3: HD`)** in `asia-south1` (`hi-IN`, `kn-IN`, `ta-IN`, `mr-IN`, `gu-IN`, `en-IN`), funded by GCP's **1,000,000 free Chirp 3 HD characters/month** Always-Free quota plus GCP Trial Credits, wrapped in a $1,200\text{ms}$ timeout.
     - **Tier 2 (Expressive Regional Fallback):** **Sarvam AI Bulbul v2** (for pure Indic/Hinglish warmth) or **Gemini 2.5 Flash TTS** (via AI Studio/Vertex), wrapped in an $800\text{ms}$ failover window.
     - **Tier 3 (Zero-Latency Offline/Timeout Fallback):** If cloud TTS exceeds the total $2,000\text{ms}$ budget, the Worker immediately returns `tts_payload: { mode: "CLIENT_SPEECH_SYNTHESIS", text, lang }` so the browser speaks via `window.speechSynthesis` without delaying the ledger card.
* **Consequences:** Delivers Two-Hop Indic ASR precision precisely on the noisy/ambiguous $15\%$ of shop utterances where errors occur, keeps median latency at $1.37\text{s}$, cuts ASR spend by $85\%$, and guarantees $0\%$ silent financial hallucinations.

---

### ADR-02: Authentication — Guest-to-Phone-OTP Promotion & Indian Telecom Delivery

* **Status:** Accepted
* **Context:** Indian micro-merchants abandon onboarding if greeted by email/password forms or slow OTP flows, yet open OTP endpoints attract SMS-pumping bots that burn startup budgets. In India, commercial SMS requires **TRAI DLT** registration, while WhatsApp OTP has near-$100\%$ delivery and lower per-OTP cost.
* **Evaluated Options:**
  - *Option A: Firebase Phone Auth Only.* Free $10\text{k/month}$ tier on GCP/Firebase, *but* injects $\approx 140\text{ KB}$ client SDK, triggers visible reCAPTCHA challenges on budget Android WebViews that confuse non-English shopkeepers, and offers no WhatsApp OTP channel.
  - *Option B: Custom D1 Session + Dual-Channel Indian OTP (`MSG91 WhatsApp Utility OTP` + `TRAI DLT SMS` with WebOTP format) + Invisible Cloudflare Turnstile + Standby Firebase Auth Adapter.*
* **Decision:** Adopt **Option B**.
  1. **Instant Guest Sandbox (`is_guest = 1`):** Tapping "Bina Login Try Karein" (`POST /api/auth/guest`) mints a real `shops` ULID (`is_guest = 1`, capped at 5 voice turns / 2 snaps) and sets an HTTP-only `__Host-bk_sess` cookie backed by a D1 `users_sessions` row.
  2. **Zero-Friction Promotion:** When the merchant verifies their 10-digit Indian mobile number (`+91XXXXXXXXXX`) via a 4-digit OTP:
     - If no existing shop holds `phone_e164`, the existing guest `shops` row is promoted in-place (`is_guest = 0`, `phone_e164 = '+91...'`), preserving their trial bill, shop name, and UPI ID with zero data loss.
     - If an existing verified shop matches `phone_e164`, any unsaved trial transactions created in the current guest session ($< 24\text{h}$ old) are atomically re-parented to the existing `shop_id` inside `env.DB.batch()`, and the temporary guest shop is soft-deleted.
  3. **TRAI DLT & WebOTP Dual Delivery:** OTP screen offers `[WhatsApp pe OTP Paayein]` (Primary, $\approx \text{₹}0.13/\text{msg}$, $99.4\%$ instant delivery) and `[SMS OTP Bhejein]` (DLT-registered template ending with `\n@bolokhata.in #1234` so Android Chrome's `navigator.credentials.get({ otp: { transport: ['sms'] } })` auto-fills with zero typing). All OTP requests require a valid **Cloudflare Turnstile** token and enforce D1 rate limits (max 3 OTPs / phone / $15\text{ min}$; max 8 OTPs / IP / hour).
* **Consequences:** Achieves $< 10\text{s}$ login, eliminates Firebase reCAPTCHA friction, blocks SMS-pumping bots at the Cloudflare edge, and preserves a pluggable `IOtpProvider` interface so Firebase Phone Auth can be enabled via env flag if telecom routes degrade.

---

### ADR-03: Pragmatic PWA Offline Strategy (Dexie.js + FIFO Outbound Queue + Idempotency)

* **Status:** Accepted
* **Context:** Indian urban/semi-urban 4G/5G connectivity covers $> 95\%$ of shop hours, but basement workshops, thick masonry walls, and ISP handoffs cause $30\text{s}$ to $10\text{m}$ blackouts. Meanwhile, iOS Safari does not support the Service Worker `BackgroundSync` API and aggressively evicts unused script-writable storage if not interacted with.
* **Decision:**
  1. **No Heavy Client CRDT / WASM SQLite in Phase 1:** Avoid shipping a $1.8\text{ MB}$ SQLite WASM + CRDT sync engine in V1.0. Use **Dexie.js ($\approx 22\text{ KB}$ gzipped)** over IndexedDB wrapped behind `ILocalStore`.
  2. **Read-Through Snapshot Cache:** `GET /api/bootstrap` populates Dexie stores (`shopProfile`, `parties`, `todayTransactions`, `openJobCards`, `inventoryItems`, `todayGalla`), allowing $100\%$ offline viewing of khata balances, open job cards, stock counts, and today's daybook.
  3. **Strict FIFO `outboundQueue` with Client ULID `idempotencyKey`:** Every offline voice recording (`Blob`), snapped parchi (`Blob`), or tap mutation is written to `db.outboundQueue` with a client-generated ULID `idempotencyKey` and `recordedAtMs`.
  4. **Cross-Platform Flush Triggers:**
     - **Android Chrome:** Registers Service Worker `registration.sync.register('bolokhata-fifo-flush')` AND listens to window `online` + `visibilitychange`.
     - **iOS Safari:** Calls `navigator.storage.persist()` immediately after PWA installation, flushes sequentially on `window.addEventListener('online')`, `document.addEventListener('visibilitychange')`, and app boot, and displays a persistent amber banner (`"2 entries network aate hi save hongi — Safari data clear na karein"`) whenever `outboundQueue.count() > 0`.
  5. **Deferred Safety Gate on Offline Replays:** When a queued offline audio clip flushes 5 minutes later and server extraction yields `confidence < 0.80` or a math mismatch, the server saves it in a `CLARIFY_PENDING` holding state on `voice_turns` / `stock_in_staging` rather than auto-committing to the ledger, lighting up an amber `"1 Bill Check Karein"` card on the Home screen.
* **Consequences:** Zero lost bills during 4G drops, deterministic causal ordering (`Create Bill` $\to$ `Spoken Edit`), zero duplicate ledger commits on flaky TCP retries, and minimal JS bundle size ($< 160\text{ KB}$ initial gzipped).

---

### ADR-04: Cloudflare Workers Free-Tier CPU/Write Protection & Zero-Rewrite Paid Upgrade Path

* **Status:** Accepted
* **Context:** Cloudflare Workers Free tier enforces a hard **$10\text{ms}$ CPU time limit per invocation** (note: async network I/O wait to D1, R2, Gemini, and GCP TTS does **not** count against CPU time), $100,000$ requests/day, D1 limits of $5\text{M}$ rows read/day and $100\text{K}$ rows written/day, and Workers KV limits of just $1,000$ writes/day.
* **Decision:**
  1. **Zero Workers KV Usage:** Never use Workers KV for sessions, OTP challenges, rate limits, or usage quotas ($1,000$ writes/day would exhaust at 35 active shops). Store all session, rate-limit, and monthly quota counters in **Cloudflare D1** using indexed primary-key point lookups/updates ($100,000$ writes/day on Free tier supports $\approx 250$ active pilot shops cleanly).
  2. **Strict $< 3.5\text{ms}$ Worker CPU Budget Engineering:**
     - **Zero Server Image/PDF/Excel Compute:** All camera image resizing/compression ($< 300\text{ KB}$ WebP/JPEG), shop UPI QR decoding, dynamic UPI QR SVG generation, and CA CSV/XLSX/PDF generation run $100\%$ on the client browser.
     - **Native C++ Web Crypto & Streams:** Use `crypto.subtle.digest('SHA-256', ...)` and `crypto.subtle.verify('HMAC', ...)` ($< 0.08\text{ms}$ CPU) for session/OTP hashing. Stream R2 uploads directly via `env.MEDIA_BUCKET.put(key, file.stream())` without parsing image bytes in JS.
     - **Buffer Base64 Encoding:** Enable `nodejs_compat` in `wrangler.jsonc` and use native C++-backed `Buffer.from(arrayBuffer).toString('base64')` ($\approx 0.25\text{ms}$ for $40\text{ KB}$ audio) instead of JS `String.fromCharCode` loops.
     - **Indexed SQLite Queries:** Every D1 query uses covering composite indexes (`shop_id + status` or `shop_id + business_date_ist`) bounded by `LIMIT` clauses so JSON serialization inside the Worker never exceeds $\approx 80$ rows.
  3. **Automated Upgrade Triggers to Workers Paid ($5/month):**
     - **Trigger 1:** Daily Worker requests cross $70,000 / \text{day}$ ($70\%$ of $100\text{K}$ Free cap).
     - **Trigger 2:** Daily D1 row writes cross $70,000 / \text{day}$ ($70\%$ of $100\text{K}$ Free cap — roughly $\approx 180$ daily active shops).
     - **Trigger 3:** Worker P99 CPU time exceeds $7.5\text{ms}$ in Cloudflare observability logs.
     - **Upgrade Action:** Flip Cloudflare account to **Workers Standard Paid ($5/month base)**—increasing CPU limit $3,000\times$ ($10\text{ms} \to 30,000\text{ms}$), requests to $10\text{M/month}$, and D1 to $25\text{B}$ reads / $50\text{M}$ writes with **zero code, schema, or DNS changes**.
* **Consequences:** Runs Stage 1 Closed Field Pilot (15–20 shops) and early Stage 2 Beta at $\$0.00/\text{month}$ Cloudflare infrastructure cost while preventing `Error 1102 (Worker exceeded CPU time limit)` crashes.

---

### ADR-05: Client Adapter Pattern for Phase 1.5 Capacitor Native Migration

* **Status:** Accepted
* **Context:** Phase 1 ships as a pure PWA, explicitly deferring Classic Bluetooth (`SPP`) $58\text{mm}/80\text{mm}$ thermal printers, Android `NotificationListenerService` UPI auto-capture, native background SQLite, and Phase 3 on-device VAD streaming to Phase 1.5/2/3 when wrapped in Capacitor.
* **Decision:** Forbid direct calls to `navigator.mediaDevices`, `MediaRecorder`, `HTMLInputElement[capture]`, `Dexie`, `window.print()`, or `navigator.share` inside React UI components. Inject a typed `PlatformServices` container via React Context exposing five strict interfaces:
  1. `IAudioRecorder`: `WebMediaRecorderAdapter` (Phase 1) $\to$ `CapacitorNativeAudioAdapter` (Phase 1.5/3).
  2. `ICameraBridge`: `WebCameraCanvasAdapter` (Phase 1) $\to$ `CapacitorCameraPluginAdapter` (Phase 1.5).
  3. `ILocalStore`: `DexieIndexedDbAdapter` (Phase 1) $\to$ `CapacitorSqliteStoreAdapter` (Phase 1.5/2).
  4. `IPrintBridge`: `BrowserPrintPdfAdapter` (Phase 1) $\to$ `BluetoothEscPosSppAdapter` (Phase 1.5).
  5. `IShareBridge`: `WhatsAppDeepLinkWebShareAdapter` (Phase 1) $\to$ `CapacitorNativeShareIntentAdapter` (Phase 1.5).
* **Consequences:** $100\%$ of React screens, state machines, Tailwind UI components, and Hono API contracts remain untouched when building the Phase 1.5 Android/iOS Capacitor shell.

---

## Section 3: Complete Database Low-Level Design (Cloudflare D1 SQLite)

### 3.1 Core Data Modeling Conventions

1. **Primary Keys (`ULID`):** Every primary key is a 26-character Crockford Base32 **ULID** (`TEXT PRIMARY KEY`, e.g., `01JEC9Z4K8M2P5Q7R9S1T3V5W7`). ULIDs embed a 48-bit millisecond timestamp prefix, ensuring monotonic B-tree index insertion locality in SQLite while allowing clients to mint offline `idempotency_key` values without server coordination.
2. **Currency Convention (`Integer Paise`):** All monetary columns (`*_paise`) are stored as signed/unsigned 64-bit SQLite integers (`INTEGER NOT NULL`) representing **Indian Paise** ($\text{₹}1.00 = 100\text{ paise}$; $\text{₹}450 = 45000$). Storing integer paise eliminates IEEE-754 floating-point precision bugs when computing fractional quantities ($0.25\text{ kg} \times \text{₹}150 = 3750\text{ paise}$) and split CGST/SGST rates ($2.5\%$ on $\text{₹}125 = 313\text{ paise}$ via deterministic half-even rounding), while the UI formats whole-rupee amounts without trailing `.00` (`₹450`) unless non-zero paise exist (`₹450.50`).
3. **Quantity Convention (`Integer Milli-Units`):** Item quantities (`*_milli`) are stored as integers scaled by $1,000$ ($1\text{ unit} = 1000$, *aadha kilo* $= 500$, *sawa kilo* $= 1250$, *pao* $= 250$). Exact line total arithmetic in integer math is `Math.round((qty_milli * unit_price_paise) / 1000)`.
4. **Timezone & Business Date (`IST`):** Audit timestamps (`*_at_ms`) use UTC Unix epoch milliseconds (`INTEGER NOT NULL`), while ledger, galla, and due-date columns store `business_date_ist TEXT NOT NULL` (`YYYY-MM-DD` computed in `Asia/Kolkata`, UTC+05:30) so a 10:15 PM closing Galla check never crosses UTC midnight boundaries.
5. **Soft-Delete & 10-Second Undo Semantics:** Financial records (`transactions`, `expenses`, `job_cards`) are never hard-deleted during normal operations (except full DPDP account erasure). Commits begin with `status = 'COMMITTED'` and `undo_expires_at_ms = created_at_ms + 10000` (extended to `+15000` on high-latency networks). Executing Undo flips `status = 'UNDONE'`, writes reversing `inventory_movements`, adjusts cached party balances inside a single `db.batch()` transaction, and appends an immutable `audit_logs` record.

### 3.2 Complete Executable SQL DDL (`migrations/0001_initial_schema.sql`)

```sql
-- migrations/0001_initial_schema.sql
-- BoloKhata V1.0 Phase 1 Complete Schema for Cloudflare D1 (SQLite)
PRAGMA foreign_keys = ON;

-- ============================================================================
-- 1. SHOPS (Core Tenant & Progressive Vertical Configuration)
-- ============================================================================
CREATE TABLE shops (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    phone_e164 TEXT UNIQUE, -- NULL while is_guest = 1; '+919876543210' once verified
    is_guest INTEGER NOT NULL DEFAULT 1 CHECK (is_guest IN (0, 1)),
    shop_name TEXT NOT NULL DEFAULT 'Meri Dukaan',
    owner_name TEXT,
    trade_category TEXT NOT NULL DEFAULT 'GENERAL_RETAIL' CHECK (
        trade_category IN (
            'MECHANIC_GARAGE',
            'TAILOR_BOUTIQUE',
            'ELECTRONICS_MOBILE_REPAIR',
            'DRY_CLEAN_OPTICAL_SERVICE',
            'KIRANA_GROCERY',
            'HARDWARE_ELECTRICAL',
            'MEDICAL_CHEMIST',
            'GARMENTS_FOOTWEAR',
            'WHOLESALE_TRADER',
            'GENERAL_RETAIL'
        )
    ),
    primary_vertical_mode TEXT NOT NULL DEFAULT 'RETAIL_STOCK' CHECK (
        primary_vertical_mode IN ('SERVICE_JOB_CARDS', 'RETAIL_STOCK')
    ),
    enable_job_cards INTEGER NOT NULL DEFAULT 0 CHECK (enable_job_cards IN (0, 1)),
    enable_inventory INTEGER NOT NULL DEFAULT 1 CHECK (enable_inventory IN (0, 1)),
    preferred_locale TEXT NOT NULL DEFAULT 'hi-IN' CHECK (
        preferred_locale IN ('hi-IN', 'en-IN', 'kn-IN', 'ta-IN', 'mr-IN', 'gu-IN')
    ),
    city_locality TEXT,
    state_code TEXT, -- 2-digit Indian GST state code e.g. '29' for Karnataka
    upi_vpa TEXT, -- e.g. 'rameshbike@ybl'
    upi_payee_name TEXT,
    gst_enabled INTEGER NOT NULL DEFAULT 0 CHECK (gst_enabled IN (0, 1)),
    gstin TEXT CHECK (gstin IS NULL OR length(gstin) = 15),
    default_gst_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (
        default_gst_rate_bps IN (0, 500, 1200, 1800, 2800)
    ),
    next_invoice_seq INTEGER NOT NULL DEFAULT 1 CHECK (next_invoice_seq >= 1),
    next_job_seq INTEGER NOT NULL DEFAULT 1 CHECK (next_job_seq >= 1),
    onboarding_step TEXT NOT NULL DEFAULT 'CONSENT' CHECK (
        onboarding_step IN ('CONSENT', 'SPOKEN_SETUP', 'UPI_SETUP', 'FIRST_MAGIC', 'COMPLETED')
    ),
    voice_pipeline_flag TEXT NOT NULL DEFAULT 'HYBRID_ESCALATION' CHECK (
        voice_pipeline_flag IN ('HYBRID_ESCALATION', 'TWO_HOP_SARVAM', 'SINGLE_HOP_GEMINI')
    ),
    deleted_at_ms INTEGER,
    created_at_ms INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL
);

CREATE INDEX idx_shops_phone ON shops(phone_e164) WHERE phone_e164 IS NOT NULL;
CREATE INDEX idx_shops_guest_cleanup ON shops(is_guest, created_at_ms) WHERE is_guest = 1;

-- ============================================================================
-- 2. USERS_SESSIONS (Guest & Verified Cookie Sessions + OTP Challenges)
-- ============================================================================
CREATE TABLE users_sessions (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    token_sha256 TEXT NOT NULL UNIQUE,
    session_state TEXT NOT NULL CHECK (
        session_state IN ('GUEST_ACTIVE', 'OTP_PENDING', 'VERIFIED_ACTIVE', 'REVOKED')
    ),
    pending_phone_e164 TEXT,
    otp_code_sha256 TEXT,
    otp_channel TEXT CHECK (otp_channel IS NULL OR otp_channel IN ('WHATSAPP', 'SMS_DLT')),
    otp_expires_at_ms INTEGER,
    otp_attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (otp_attempt_count >= 0),
    client_ip_hash TEXT NOT NULL,
    user_agent_short TEXT,
    expires_at_ms INTEGER NOT NULL,
    last_seen_at_ms INTEGER NOT NULL,
    created_at_ms INTEGER NOT NULL
);

CREATE INDEX idx_sessions_shop ON users_sessions(shop_id, session_state);
CREATE INDEX idx_sessions_phone_rate ON users_sessions(pending_phone_e164, created_at_ms)
    WHERE pending_phone_e164 IS NOT NULL;
CREATE INDEX idx_sessions_ip_rate ON users_sessions(client_ip_hash, created_at_ms);

-- ============================================================================
-- 3. DPDP_CONSENTS (India DPDP Act 2023 / 2027 Enforcement Audit Record)
-- ============================================================================
CREATE TABLE dpdp_consents (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    notice_version TEXT NOT NULL, -- e.g. 'DPDP-V1.0-2026-12'
    notice_locale TEXT NOT NULL CHECK (
        notice_locale IN ('hi-IN', 'en-IN', 'kn-IN', 'ta-IN', 'mr-IN', 'gu-IN')
    ),
    notice_text_sha256 TEXT NOT NULL,
    mic_ephemeral_consented INTEGER NOT NULL CHECK (mic_ephemeral_consented IN (0, 1)),
    camera_ocr_consented INTEGER NOT NULL CHECK (camera_ocr_consented IN (0, 1)),
    data_rights_acknowledged INTEGER NOT NULL CHECK (data_rights_acknowledged IN (0, 1)),
    consented_at_ms INTEGER NOT NULL,
    withdrawn_at_ms INTEGER,
    client_ip_hash TEXT NOT NULL,
    user_agent_short TEXT
);

CREATE INDEX idx_dpdp_shop ON dpdp_consents(shop_id, consented_at_ms DESC);

-- ============================================================================
-- 4. PARTIES (Unified Customers & Suppliers + Duplicate-Name Disambiguation)
-- ============================================================================
CREATE TABLE parties (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    party_type TEXT NOT NULL DEFAULT 'CUSTOMER' CHECK (
        party_type IN ('CUSTOMER', 'SUPPLIER', 'BOTH')
    ),
    display_name TEXT NOT NULL, -- e.g. 'Raju'
    disambiguator_tag TEXT, -- e.g. 'Plumber', 'Tailor', 'Indiranagar'
    full_label TEXT NOT NULL, -- Computed canonical e.g. 'Raju (Plumber)'
    normalized_name TEXT NOT NULL, -- Lowercase ASCII/stripped for exact lookup
    phonetic_primary TEXT NOT NULL, -- Indic phonetic key e.g. 'RJ'
    search_aliases_json TEXT NOT NULL DEFAULT '[]', -- JSON array of spoken variants
    phone_e164 TEXT,
    preferred_locale TEXT CHECK (
        preferred_locale IS NULL OR
        preferred_locale IN ('hi-IN', 'en-IN', 'kn-IN', 'ta-IN', 'mr-IN', 'gu-IN')
    ),
    gstin TEXT CHECK (gstin IS NULL OR length(gstin) = 15),
    receivable_paise INTEGER NOT NULL DEFAULT 0 CHECK (receivable_paise >= 0), -- Lena (Customer owes shop)
    payable_paise INTEGER NOT NULL DEFAULT 0 CHECK (payable_paise >= 0), -- Dena (Shop owes supplier)
    next_due_date_ist TEXT, -- Earliest unpaid 'YYYY-MM-DD'
    last_reminder_sent_at_ms INTEGER,
    interaction_count INTEGER NOT NULL DEFAULT 0 CHECK (interaction_count >= 0),
    last_activity_at_ms INTEGER NOT NULL,
    is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
    created_at_ms INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL
);

CREATE INDEX idx_parties_shop_active ON parties(shop_id, is_archived, last_activity_at_ms DESC);
CREATE INDEX idx_parties_shop_phonetic ON parties(shop_id, phonetic_primary);
CREATE INDEX idx_parties_shop_due ON parties(shop_id, next_due_date_ist)
    WHERE receivable_paise > 0 AND is_archived = 0;

-- ============================================================================
-- 5. TRANSACTIONS (Bills, Purchases, Udhaar Entries & Settlements)
-- ============================================================================
CREATE TABLE transactions (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    idempotency_key TEXT NOT NULL,
    tx_type TEXT NOT NULL CHECK (
        tx_type IN (
            'SALE_BILL',
            'UDHAAR_GIVEN',
            'UDHAAR_RECEIVED',
            'SUPPLIER_PURCHASE',
            'SUPPLIER_PAID',
            'JOB_CARD_INVOICE'
        )
    ),
    invoice_number TEXT, -- e.g. 'BK-2026-0042' for SALE_BILL / JOB_CARD_INVOICE
    party_id TEXT REFERENCES parties(id) ON DELETE RESTRICT,
    party_snapshot_name TEXT, -- Denormalized for fast feed display & walk-in names
    source_channel TEXT NOT NULL CHECK (
        source_channel IN ('VOICE', 'SNAP_TO_KHATA', 'PHOTO_PLUS_BOLO', 'JOB_CARD', 'MANUAL_UI')
    ),
    voice_turn_id TEXT,
    job_card_id TEXT,
    stock_staging_id TEXT,
    business_date_ist TEXT NOT NULL, -- 'YYYY-MM-DD' in IST
    is_gst_invoice INTEGER NOT NULL DEFAULT 0 CHECK (is_gst_invoice IN (0, 1)),
    supply_type TEXT NOT NULL DEFAULT 'INTRA_STATE' CHECK (
        supply_type IN ('INTRA_STATE', 'INTER_STATE')
    ),
    subtotal_paise INTEGER NOT NULL CHECK (subtotal_paise >= 0),
    discount_paise INTEGER NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
    cgst_paise INTEGER NOT NULL DEFAULT 0 CHECK (cgst_paise >= 0),
    sgst_paise INTEGER NOT NULL DEFAULT 0 CHECK (sgst_paise >= 0),
    igst_paise INTEGER NOT NULL DEFAULT 0 CHECK (igst_paise >= 0),
    total_amount_paise INTEGER NOT NULL CHECK (total_amount_paise > 0),
    cash_paid_paise INTEGER NOT NULL DEFAULT 0 CHECK (cash_paid_paise >= 0),
    upi_paid_paise INTEGER NOT NULL DEFAULT 0 CHECK (upi_paid_paise >= 0),
    advance_adjusted_paise INTEGER NOT NULL DEFAULT 0 CHECK (advance_adjusted_paise >= 0),
    udhaar_balance_paise INTEGER NOT NULL DEFAULT 0 CHECK (udhaar_balance_paise >= 0),
    due_date_ist TEXT, -- Optional 'YYYY-MM-DD' reminder date
    handwritten_total_paise INTEGER, -- Populated for Snap-to-Khata audit trail
    math_mismatch_paise INTEGER NOT NULL DEFAULT 0, -- computed - handwritten
    math_resolution_choice TEXT CHECK (
        math_resolution_choice IS NULL OR
        math_resolution_choice IN ('EXACT_MATCH', 'USED_COMPUTED', 'USED_HANDWRITTEN', 'MANUAL_OVERRIDE')
    ),
    proof_photo_r2_key TEXT, -- e.g. 'shops/{shopId}/bills/{txId}.webp'
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'COMMITTED' CHECK (
        status IN ('COMMITTED', 'UNDONE', 'VOIDED')
    ),
    undo_expires_at_ms INTEGER NOT NULL,
    undone_at_ms INTEGER,
    created_at_ms INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL,
    CHECK (
        cash_paid_paise + upi_paid_paise + advance_adjusted_paise + udhaar_balance_paise = total_amount_paise
    ),
    UNIQUE (shop_id, idempotency_key)
);

CREATE INDEX idx_tx_shop_date ON transactions(shop_id, business_date_ist DESC, created_at_ms DESC)
    WHERE status = 'COMMITTED';
CREATE INDEX idx_tx_shop_party ON transactions(shop_id, party_id, created_at_ms DESC)
    WHERE party_id IS NOT NULL AND status = 'COMMITTED';
CREATE INDEX idx_tx_shop_due ON transactions(shop_id, due_date_ist)
    WHERE udhaar_balance_paise > 0 AND status = 'COMMITTED';

-- ============================================================================
-- 6. TRANSACTION_PAYMENTS (Clean Normalized Split Payment Legs: Cash+UPI+Udhaar)
-- ============================================================================
CREATE TABLE transaction_payments (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    payment_mode TEXT NOT NULL CHECK (
        payment_mode IN ('CASH', 'UPI', 'UDHAAR', 'ADVANCE_ADJUSTED')
    ),
    direction TEXT NOT NULL CHECK (direction IN ('INFLOW', 'OUTFLOW', 'CREDIT_EXTENDED', 'PAYABLE_OWED')),
    amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
    upi_reference_note TEXT,
    due_date_ist TEXT,
    business_date_ist TEXT NOT NULL,
    created_at_ms INTEGER NOT NULL
);

CREATE INDEX idx_tx_payments_tx ON transaction_payments(transaction_id);
CREATE INDEX idx_tx_payments_galla ON transaction_payments(shop_id, business_date_ist, payment_mode);

-- ============================================================================
-- 7. TRANSACTION_ITEMS (Itemized Bill / Parchi Lines + Optional GST Split)
-- ============================================================================
CREATE TABLE transaction_items (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    line_index INTEGER NOT NULL CHECK (line_index >= 0),
    inventory_item_id TEXT REFERENCES inventory_items(id) ON DELETE SET NULL,
    item_name TEXT NOT NULL,
    qty_milli INTEGER NOT NULL CHECK (qty_milli > 0), -- 1000 = 1.000
    unit_label TEXT NOT NULL DEFAULT 'pcs', -- 'pcs', 'kg', 'ltr', 'mtr', 'box', 'pair', 'service'
    unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 0),
    gst_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (gst_rate_bps IN (0, 500, 1200, 1800, 2800)),
    taxable_amount_paise INTEGER NOT NULL CHECK (taxable_amount_paise >= 0),
    cgst_paise INTEGER NOT NULL DEFAULT 0 CHECK (cgst_paise >= 0),
    sgst_paise INTEGER NOT NULL DEFAULT 0 CHECK (sgst_paise >= 0),
    igst_paise INTEGER NOT NULL DEFAULT 0 CHECK (igst_paise >= 0),
    line_total_paise INTEGER NOT NULL CHECK (line_total_paise >= 0),
    created_at_ms INTEGER NOT NULL
);

CREATE INDEX idx_tx_items_tx ON transaction_items(transaction_id, line_index);

-- ============================================================================
-- 8. JOB_CARDS (4-Stage Voice Service Lifecycle for Mechanics, Tailors, Repair)
-- ============================================================================
CREATE TABLE job_cards (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    idempotency_key TEXT NOT NULL,
    job_code TEXT NOT NULL, -- e.g. 'JC-104'
    party_id TEXT NOT NULL REFERENCES parties(id) ON DELETE RESTRICT,
    customer_snapshot_name TEXT NOT NULL,
    subject_description TEXT NOT NULL, -- e.g. 'Activa KA-01', '2 Silk Blouses', 'Vivo V29'
    work_instructions TEXT NOT NULL, -- e.g. 'Clutch wire + full service'
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK (
        status IN ('OPEN', 'IN_PROGRESS', 'READY', 'DELIVERED', 'CANCELLED')
    ),
    promised_at_ms INTEGER, -- Optional promised pickup timestamp
    promised_date_ist TEXT, -- 'YYYY-MM-DD' for Due Today filter
    promised_label TEXT, -- Spoken phrase e.g. 'Shaam 6 baje' / 'Friday 5 PM'
    initial_estimate_paise INTEGER NOT NULL DEFAULT 0 CHECK (initial_estimate_paise >= 0),
    parts_labor_running_paise INTEGER NOT NULL DEFAULT 0 CHECK (parts_labor_running_paise >= 0),
    effective_total_paise INTEGER NOT NULL DEFAULT 0 CHECK (effective_total_paise >= 0),
    advance_paid_paise INTEGER NOT NULL DEFAULT 0 CHECK (advance_paid_paise >= 0),
    advance_payment_mode TEXT CHECK (
        advance_payment_mode IS NULL OR advance_payment_mode IN ('CASH', 'UPI')
    ),
    advance_business_date_ist TEXT,
    balance_due_paise INTEGER NOT NULL DEFAULT 0 CHECK (balance_due_paise >= 0),
    intake_photo_r2_key TEXT, -- e.g. 'shops/{shopId}/jobs/{jobId}/intake.webp'
    ready_marked_at_ms INTEGER,
    ready_whatsapp_clicked_at_ms INTEGER,
    delivered_at_ms INTEGER,
    settled_transaction_id TEXT REFERENCES transactions(id) ON DELETE SET NULL,
    undo_expires_at_ms INTEGER NOT NULL,
    created_at_ms INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL,
    UNIQUE (shop_id, idempotency_key),
    UNIQUE (shop_id, job_code)
);

CREATE INDEX idx_jobs_shop_status ON job_cards(shop_id, status, promised_at_ms ASC);
CREATE INDEX idx_jobs_shop_promised ON job_cards(shop_id, promised_date_ist)
    WHERE status IN ('OPEN', 'IN_PROGRESS', 'READY');
CREATE INDEX idx_jobs_shop_party ON job_cards(shop_id, party_id);

-- ============================================================================
-- 9. JOB_CARD_ITEMS (Intake Base Estimate + Mid-Job Spare Parts & Labor)
-- ============================================================================
CREATE TABLE job_card_items (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    job_card_id TEXT NOT NULL REFERENCES job_cards(id) ON DELETE CASCADE,
    item_kind TEXT NOT NULL CHECK (item_kind IN ('BASE_ESTIMATE', 'SPARE_PART', 'LABOR_CHARGE')),
    inventory_item_id TEXT REFERENCES inventory_items(id) ON DELETE SET NULL,
    description TEXT NOT NULL,
    qty_milli INTEGER NOT NULL DEFAULT 1000 CHECK (qty_milli > 0),
    unit_label TEXT NOT NULL DEFAULT 'pcs',
    unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 0),
    line_total_paise INTEGER NOT NULL CHECK (line_total_paise >= 0),
    voice_turn_id TEXT,
    is_removed INTEGER NOT NULL DEFAULT 0 CHECK (is_removed IN (0, 1)),
    created_at_ms INTEGER NOT NULL
);

CREATE INDEX idx_job_items_card ON job_card_items(job_card_id, is_removed, created_at_ms ASC);

-- ============================================================================
-- 10. INVENTORY_ITEMS (Progressive Auto-Catalog + Walk-and-Talk Stock)
-- ============================================================================
CREATE TABLE inventory_items (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    canonical_name TEXT NOT NULL, -- e.g. 'Maggi 14 Wali' / 'Castrol Activ 1L'
    normalized_key TEXT NOT NULL, -- Lowercase stripped dedup key
    phonetic_code TEXT NOT NULL,
    aliases_json TEXT NOT NULL DEFAULT '[]', -- Spoken variants merged here
    unit_label TEXT NOT NULL DEFAULT 'pcs',
    selling_price_paise INTEGER NOT NULL DEFAULT 0 CHECK (selling_price_paise >= 0),
    last_purchase_price_paise INTEGER NOT NULL DEFAULT 0 CHECK (last_purchase_price_paise >= 0),
    mrp_paise INTEGER CHECK (mrp_paise IS NULL OR mrp_paise >= 0),
    gst_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (gst_rate_bps IN (0, 500, 1200, 1800, 2800)),
    track_quantity INTEGER NOT NULL DEFAULT 0 CHECK (track_quantity IN (0, 1)), -- Flips to 1 once shelf count/stock-in logged
    current_qty_milli INTEGER NOT NULL DEFAULT 0, -- Can go negative if sold before stock-in logged
    low_stock_threshold_milli INTEGER NOT NULL DEFAULT 3000, -- Default 3 units
    shelf_photo_r2_key TEXT,
    usage_frequency INTEGER NOT NULL DEFAULT 1 CHECK (usage_frequency >= 0),
    merged_into_item_id TEXT REFERENCES inventory_items(id) ON DELETE SET NULL,
    is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
    created_at_ms INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL
);

CREATE INDEX idx_inv_shop_active ON inventory_items(shop_id, is_archived, usage_frequency DESC);
CREATE INDEX idx_inv_shop_phonetic ON inventory_items(shop_id, phonetic_code) WHERE is_archived = 0;
CREATE INDEX idx_inv_shop_low ON inventory_items(shop_id, track_quantity, current_qty_milli)
    WHERE track_quantity = 1 AND is_archived = 0;

-- ============================================================================
-- 11. INVENTORY_MOVEMENTS (Immutable Stock Ledger for Sales, Jobs, Audits)
-- ============================================================================
CREATE TABLE inventory_movements (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    inventory_item_id TEXT NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
    movement_type TEXT NOT NULL CHECK (
        movement_type IN (
            'SALE_DEDUCTION',
            'JOB_PART_DEDUCTION',
            'VERIFIED_STOCK_IN',
            'WALK_TALK_SET_COUNT',
            'UNDO_RESTORE',
            'MERGE_TRANSFER',
            'MANUAL_ADJUSTMENT'
        )
    ),
    delta_qty_milli INTEGER NOT NULL,
    qty_after_milli INTEGER NOT NULL,
    unit_cost_or_price_paise INTEGER,
    reference_type TEXT CHECK (
        reference_type IS NULL OR
        reference_type IN ('TRANSACTION', 'JOB_CARD', 'STOCK_STAGING', 'VOICE_TURN', 'MANUAL')
    ),
    reference_id TEXT,
    business_date_ist TEXT NOT NULL,
    created_at_ms INTEGER NOT NULL
);

CREATE INDEX idx_inv_mov_item ON inventory_movements(inventory_item_id, created_at_ms DESC);
CREATE INDEX idx_inv_mov_shop_date ON inventory_movements(shop_id, business_date_ist DESC);

-- ============================================================================
-- 12. STOCK_IN_STAGING (Mandatory Owner Verification Gate for Supplier Bills)
-- ============================================================================
CREATE TABLE stock_in_staging (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    idempotency_key TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING_VERIFY' CHECK (
        status IN ('PENDING_VERIFY', 'APPROVED', 'DISCARDED')
    ),
    supplier_party_id TEXT REFERENCES parties(id) ON DELETE SET NULL,
    supplier_name_raw TEXT,
    supplier_invoice_no TEXT,
    bill_date_ist TEXT NOT NULL,
    bill_photo_r2_key TEXT NOT NULL,
    voice_context_transcript TEXT,
    extracted_lines_json TEXT NOT NULL, -- JSON array of StockStagingLine
    computed_subtotal_paise INTEGER NOT NULL CHECK (computed_subtotal_paise >= 0),
    extracted_tax_paise INTEGER NOT NULL DEFAULT 0 CHECK (extracted_tax_paise >= 0),
    computed_total_paise INTEGER NOT NULL CHECK (computed_total_paise >= 0),
    printed_or_written_total_paise INTEGER,
    math_mismatch_paise INTEGER NOT NULL DEFAULT 0,
    suggested_payment_mode TEXT NOT NULL DEFAULT 'UDHAAR' CHECK (
        suggested_payment_mode IN ('CASH', 'UPI', 'UDHAAR')
    ),
    approved_transaction_id TEXT REFERENCES transactions(id) ON DELETE SET NULL,
    approved_at_ms INTEGER,
    created_at_ms INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL,
    UNIQUE (shop_id, idempotency_key)
);

CREATE INDEX idx_staging_shop_pending ON stock_in_staging(shop_id, status, created_at_ms DESC);

-- ============================================================================
-- 13. EXPENSES (3-Second Spoken Shop Expenses — Chai, Tempo Bhada, Bijli, Rent)
-- ============================================================================
CREATE TABLE expenses (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    idempotency_key TEXT NOT NULL,
    category TEXT NOT NULL CHECK (
        category IN ('TEA_SNACKS', 'TRANSPORT_FREIGHT', 'UTILITIES_RENT', 'STAFF_WAGES', 'SUPPLIES_MISC')
    ),
    description TEXT NOT NULL,
    amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
    payment_mode TEXT NOT NULL DEFAULT 'CASH' CHECK (payment_mode IN ('CASH', 'UPI')),
    business_date_ist TEXT NOT NULL,
    voice_turn_id TEXT,
    status TEXT NOT NULL DEFAULT 'COMMITTED' CHECK (status IN ('COMMITTED', 'UNDONE')),
    undo_expires_at_ms INTEGER NOT NULL,
    created_at_ms INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL,
    UNIQUE (shop_id, idempotency_key)
);

CREATE INDEX idx_expenses_shop_date ON expenses(shop_id, business_date_ist DESC)
    WHERE status = 'COMMITTED';

-- ============================================================================
-- 14. GALLA_RECONCILIATIONS (Evening Physical Cash Drawer Check)
-- ============================================================================
CREATE TABLE galla_reconciliations (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    business_date_ist TEXT NOT NULL, -- One primary galla record per IST day (upserted on re-check)
    opening_cash_paise INTEGER NOT NULL DEFAULT 0 CHECK (opening_cash_paise >= 0),
    cash_sales_in_paise INTEGER NOT NULL DEFAULT 0 CHECK (cash_sales_in_paise >= 0),
    cash_udhaar_collected_paise INTEGER NOT NULL DEFAULT 0 CHECK (cash_udhaar_collected_paise >= 0),
    cash_job_advances_in_paise INTEGER NOT NULL DEFAULT 0 CHECK (cash_job_advances_in_paise >= 0),
    cash_expenses_out_paise INTEGER NOT NULL DEFAULT 0 CHECK (cash_expenses_out_paise >= 0),
    cash_supplier_paid_out_paise INTEGER NOT NULL DEFAULT 0 CHECK (cash_supplier_paid_out_paise >= 0),
    expected_closing_cash_paise INTEGER NOT NULL,
    actual_counted_cash_paise INTEGER, -- Populated when owner speaks evening count
    variance_paise INTEGER, -- actual_counted - expected_closing (negative = cash short)
    reconciliation_status TEXT NOT NULL DEFAULT 'OPEN' CHECK (
        reconciliation_status IN ('OPEN', 'MATCHED', 'MISMATCH_SHORT', 'MISMATCH_EXCESS')
    ),
    closing_note TEXT,
    reconciled_at_ms INTEGER,
    created_at_ms INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL,
    UNIQUE (shop_id, business_date_ist)
);

CREATE INDEX idx_galla_shop_date ON galla_reconciliations(shop_id, business_date_ist DESC);

-- ============================================================================
-- 15. VOICE_TURNS (AI Telemetry, Clarification Context & Zero-Audio Metadata)
-- ============================================================================
CREATE TABLE voice_turns (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    idempotency_key TEXT NOT NULL,
    turn_modality TEXT NOT NULL CHECK (
        turn_modality IN ('VOICE_ONLY', 'PHOTO_PLUS_BOLO', 'CLARIFICATION_CHIP_REPLY')
    ),
    audio_duration_ms INTEGER,
    audio_snr_db REAL,
    primary_model TEXT NOT NULL, -- e.g. 'gemini-3-flash'
    escalated_asr_provider TEXT, -- NULL or 'sarvam-saaras-v3' / 'gcp-chirp-2'
    tts_provider_used TEXT NOT NULL, -- 'gcp-chirp3-hd' | 'sarvam-bulbul-v2' | 'gemini-tts' | 'client-webspeech'
    detected_locale TEXT NOT NULL,
    transcript_redacted TEXT NOT NULL,
    detected_intent TEXT NOT NULL,
    overall_confidence REAL NOT NULL CHECK (overall_confidence >= 0.0 AND overall_confidence <= 1.0),
    gate_outcome TEXT NOT NULL CHECK (
        gate_outcome IN ('COMMITTED', 'STAGED_FOR_VERIFY', 'CLARIFICATION_ASKED', 'NOISE_RETRY', 'QUERY_ANSWERED')
    ),
    pending_draft_json TEXT, -- Holds structured partial draft awaiting 2-chip clarification reply
    spoken_reply_text TEXT NOT NULL,
    result_entity_type TEXT,
    result_entity_id TEXT,
    latency_total_ms INTEGER NOT NULL,
    latency_ai_ms INTEGER NOT NULL,
    latency_tts_ms INTEGER NOT NULL,
    estimated_cost_micro_inr INTEGER NOT NULL DEFAULT 0, -- 1 INR = 1,000,000 micro-INR
    created_at_ms INTEGER NOT NULL,
    UNIQUE (shop_id, idempotency_key)
);

CREATE INDEX idx_voice_turns_shop_recent ON voice_turns(shop_id, created_at_ms DESC);

-- ============================================================================
-- 16. AUDIT_LOGS (Immutable Append-Only Financial & Privacy Trail)
-- ============================================================================
CREATE TABLE audit_logs (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL, -- Retained without FK cascade ONLY for anonymized erasure tombstone hash
    actor_session_id TEXT,
    action_type TEXT NOT NULL CHECK (
        action_type IN (
            'SHOP_ONBOARDED',
            'GUEST_PROMOTED',
            'TX_COMMITTED',
            'TX_PATCHED',
            'TX_UNDONE',
            'JOB_STAGE_CHANGED',
            'STOCK_IN_APPROVED',
            'SKU_MERGED',
            'GALLA_RECONCILED',
            'DPDP_DATA_EXPORTED',
            'DPDP_ACCOUNT_ERASED'
        )
    ),
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    before_snapshot_json TEXT,
    after_snapshot_json TEXT,
    created_at_ms INTEGER NOT NULL
);

CREATE INDEX idx_audit_shop_time ON audit_logs(shop_id, created_at_ms DESC);

-- ============================================================================
-- 17. USAGE_QUOTAS (Fair Monthly Free-Tier Metering & Rate Guard)
-- ============================================================================
CREATE TABLE usage_quotas (
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    year_month TEXT NOT NULL CHECK (length(year_month) = 7), -- '2026-12'
    tier_code TEXT NOT NULL DEFAULT 'FREE_V1' CHECK (tier_code IN ('GUEST_TRIAL', 'FREE_V1')),
    voice_turns_used INTEGER NOT NULL DEFAULT 0 CHECK (voice_turns_used >= 0),
    voice_turns_limit INTEGER NOT NULL DEFAULT 200 CHECK (voice_turns_limit > 0),
    snap_scans_used INTEGER NOT NULL DEFAULT 0 CHECK (snap_scans_used >= 0),
    snap_scans_limit INTEGER NOT NULL DEFAULT 50 CHECK (snap_scans_limit > 0),
    tts_chars_used INTEGER NOT NULL DEFAULT 0 CHECK (tts_chars_used >= 0),
    updated_at_ms INTEGER NOT NULL,
    PRIMARY KEY (shop_id, year_month)
);
```

### 3.3 Cloudflare R2 Storage Specification

* **Bucket Name:** `bolokhata-media-prod` (Staging: `bolokhata-media-staging`), bound as `env.MEDIA_BUCKET`, provisioned in APAC with **Public Access Disabled** (zero public `r2.dev` domain).
* **Deterministic Object Key Layout:**
  - Handwritten Kaccha Bills / Parchi Proofs: `shops/{shopId}/bills/{txId}.webp` (or `.jpg`)
  - Supplier Purchase Invoices (Staging $\to$ Permanent): `shops/{shopId}/stock-in/{stagingId}.webp`
  - Job Card Drop-Off Photos: `shops/{shopId}/jobs/{jobId}/intake.webp`
  - Walk-and-Talk Shelf Reference Photos: `shops/{shopId}/inventory/{itemId}/shelf.webp`
  - **Raw Voice Clips:** **NEVER written to R2**—held strictly as an ephemeral `ArrayBuffer` in Worker V8 RAM during `/api/voice/turn` and garbage-collected on response return.
* **Size & Format Enforcement:** Client compresses images to $< 300\text{ KB}$ (`maxWidth/maxHeight = 1440px`, quality `0.76` WebP / `0.78` JPEG fallback). Worker rejects any upload part where `file.size > 358_400` bytes ($350\text{ KB}$ hard ceiling) or magic bytes are not `RIFF....WEBP` or `FF D8 FF` (JPEG).
* **Zero-Egress Authenticated Worker Proxy (`GET /api/media/*`):** Because R2 has $\$0.00$ egress to Cloudflare Workers, the Worker verifies the `__Host-bk_sess` cookie, enforces that the key starts with `shops/${session.shopId}/`, streams `R2ObjectBody.body` directly to the browser, and sets `Cache-Control: private, max-age=2592000, immutable` so Workbox caches viewed bill thumbnails locally on device.
* **DPDP Erasure Rule:** On `POST /api/privacy/erase`, the Worker iterates `env.MEDIA_BUCKET.list({ prefix: 'shops/' + shopId + '/' })` in batches of 500 keys and executes `env.MEDIA_BUCKET.delete(keys)` until `truncated === false` before deleting the `shops` row.

---

## Section 4: Client-Side Storage & Pragmatic Offline Sync LLD

### 4.1 Complete Dexie.js (`IndexedDB`) Schema

```typescript
// src/client/adapters/storage/dexieSchema.ts
import Dexie, { type Table } from 'dexie';
import type {
  ShopProfileDto,
  PartySummaryDto,
  TransactionCardDto,
  JobCardDto,
  InventoryItemDto,
  StockStagingDto,
  GallaSummaryDto,
} from '../../../shared/contracts';

export type OutboundOpType =
  | 'VOICE_TURN'
  | 'SNAP_ANALYZE'
  | 'MANUAL_TRANSACTION'
  | 'JOB_STAGE_TRANSITION'
  | 'APPROVE_STOCK_IN'
  | 'UNDO_ENTITY';

export type QueueItemStatus =
  | 'PENDING'
  | 'IN_FLIGHT'
  | 'FAILED_RETRYABLE'
  | 'NEEDS_USER_CLARIFICATION'
  | 'DEAD_LETTER';

export interface OutboundQueueRecord {
  idempotencyKey: string; // Primary Key (26-char ULID minted at capture time)
  shopId: string;
  opType: OutboundOpType;
  businessDateIst: string; // 'YYYY-MM-DD' captured at moment of utterance
  createdAtMs: number;
  audioBlob?: Blob; // Ephemeral local blob deleted immediately upon 200 OK flush
  audioMimeType?: string;
  audioDurationMs?: number;
  audioSnrDb?: number;
  imageBlob?: Blob;
  imageMimeType?: string;
  jsonPayload: Record<string, unknown>;
  optimisticLabel: string; // Shown in Amber Queued Pill e.g. "Voice Note (6.2s) — 4:18 PM"
  status: QueueItemStatus;
  retryCount: number;
  nextRetryAtMs: number;
  lastHttpStatus?: number;
  lastErrorMessage?: string;
  clarificationDraft?: Record<string, unknown>;
}

export class BoloKhataDexieDB extends Dexie {
  shopProfile!: Table<ShopProfileDto, string>;
  parties!: Table<PartySummaryDto, string>;
  todayTransactions!: Table<TransactionCardDto, string>;
  openJobCards!: Table<JobCardDto, string>;
  inventoryItems!: Table<InventoryItemDto, string>;
  pendingStaging!: Table<StockStagingDto, string>;
  todayGalla!: Table<GallaSummaryDto, string>;
  outboundQueue!: Table<OutboundQueueRecord, string>;

  constructor() {
    super('bolokhata_pwa_v1');
    this.version(1).stores({
      shopProfile: 'id',
      parties: 'id, partyType, normalizedName, receivablePaise, nextDueDateIst, lastActivityAtMs',
      todayTransactions: 'id, businessDateIst, partyId, status, createdAtMs',
      openJobCards: 'id, status, promisedDateIst, partyId, updatedAtMs',
      inventoryItems: 'id, normalizedKey, trackQuantity, currentQtyMilli, usageFrequency',
      pendingStaging: 'id, status, createdAtMs',
      todayGalla: 'businessDateIst',
      outboundQueue: 'idempotencyKey, [shopId+status], createdAtMs, nextRetryAtMs',
    });
  }
}
```

### 4.2 Workbox Service Worker Caching Matrix

| Asset / Route Pattern | Workbox Strategy | Cache Name & TTL | Rationale |
| :--- | :--- | :--- | :--- |
| `/`, `/index.html`, `/assets/*.js`, `/assets/*.css`, `/fonts/*.woff2`, `/audio/earcons/*.mp3` | `PrecacheAndRoute` (Content-hashed) | `bk-app-shell-v1` (Until new deploy) | Guarantees $< 1.2\text{s}$ cold start even in $100\%$ airplane mode. |
| `GET /api/bootstrap`, `GET /api/parties*`, `GET /api/job-cards*`, `GET /api/inventory*`, `GET /api/galla/today` | `NetworkFirst` (`networkTimeoutSeconds: 2.5`) + Dexie Hydration | `bk-api-read-v1` (Max 50 entries, 7 days) | Fresh ledger when on 4G; instant seamless fallback to cached snapshot during network stalls. |
| `GET /api/media/shops/*` (Parchi & Job Card Photos) | `CacheFirst` | `bk-r2-proofs-v1` (Max 150 images, 30 days, `purgeOnQuotaError: true`) | R2 proof keys are immutable per ULID; avoids re-downloading bill photos on repeat khata views. |
| `POST /api/*`, `PATCH /api/*`, `DELETE /api/*` | **Bypass SW Cache** (Managed by `OutboundSyncCoordinator` over Dexie) | None | Prevents opaque multipart Blob cloning bugs in iOS Safari Service Workers and gives React live queue visibility. |

### 4.3 Queue Flush State Machine & Conflict Resolution Rules

1. **Single-Flight Mutex & Strict Causal FIFO:** `OutboundSyncCoordinator` acquires a browser `navigator.locks.request('bk-queue-flush', { ifAvailable: true })` lock (falling back to an in-memory singleton promise on older WebViews) and drains `outboundQueue.orderBy('createdAtMs')` **strictly one item at a time**. This guarantees that if a shopkeeper records *"Raju ka 450 udhaar"* offline and 4 seconds later records *"Nahi 450 nahi 550 tha"*, Turn 1 commits to D1 before Turn 2 evaluates `CORRECT_LAST`.
2. **Exponential Backoff with Jitter:** Transient failures (`NetworkError`, `408`, `429`, `500–504`) increment `retryCount` and schedule $\text{nextRetryAtMs} = \text{now} + \min(60000, 1500 \times 2^{\text{retryCount}}) + \text{random}(0, 500)$. After `retryCount >= 8`, item flips to `DEAD_LETTER` with a 1-tap `[Phir Se Try Karein]` button so audio is never silently deleted.
3. **Idempotent Deduplication:** If the server committed a queued request just as 4G dropped on the response leg, the retry sends the identical `Idempotency-Key` ULID. The Worker looks up `(shop_id, idempotency_key)` in `transactions` / `voice_turns`, detects the existing commit, and returns `200 OK` with `deduplicated: true` and the original receipt card—allowing the client to cleanly purge the `audioBlob` from IndexedDB.
4. **Offline Replay Safety Override:** Every queued upload carries header `X-Offline-Queued: 1`. If `now - createdAtMs > 20_000` (replayed after user moved on to another customer), the server **disables silent commits for $< 0.90$ confidence** and suppresses spontaneous TTS voice playback (preventing the phone from suddenly shouting an old bill confirmation while a new customer stands at the counter!), displaying a crisp silent toast + badge instead.

---

## Section 5: Complete Backend API Specification (Hono on Cloudflare Workers)

### 5.1 Hono Middleware Pipeline (`src/worker/app.ts`)

Every incoming `/api/*` request passes through this ordered middleware chain:
1. `requestContextMiddleware`: Generates `requestId` (ULID), measures wall-clock start time, binds structured JSON logger.
2. `securityHeadersMiddleware`: Enforces `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `X-Content-Type-Options: nosniff`, `Frame-Options: DENY`, and CSRF check (`Origin === 'https://bolokhata.in'` or `Sec-Fetch-Site === 'same-origin'` on all state-mutating verbs).
3. `sessionAuthMiddleware`: Parses `__Host-bk_sess` HTTP-only cookie, computes `SHA-256`, queries `users_sessions JOIN shops` in D1, and injects `c.set('auth', { shop, session })` (rejecting expired/revoked cookies with `401 AUTH_REQUIRED`).
4. `quotaAndRateGuardMiddleware`: Checks monthly `usage_quotas` ($200$ voice turns / $50$ snaps for `FREE_V1`; $5$ voice turns / $2$ snaps for `GUEST_TRIAL`) on AI routes, returning `402 QUOTA_REACHED` (with prompt to verify phone if guest) before invoking paid upstream AI.
5. `globalErrorNormalizer`: Catches `ZodError`, D1 constraint errors, and upstream timeouts, returning a consistent typed `ApiErrorEnvelope`.

### 5.2 Complete REST & Multipart Endpoint Catalog

| Domain | Method & Path | Auth Level | Request Format | Primary Responsibility |
| :--- | :--- | :--- | :--- | :--- |
| **Auth** | `POST /api/auth/guest` | Public + Turnstile | JSON `GuestStartReq` | Creates guest `shops` + `users_sessions` row; sets `__Host-bk_sess` cookie. |
| **Auth** | `POST /api/auth/send-otp` | Public/Guest + Turnstile | JSON `SendOtpReq` | Rate-limits phone/IP, dispatches 4-digit OTP via WhatsApp or TRAI DLT SMS. |
| **Auth** | `POST /api/auth/verify-otp` | Public/Guest | JSON `VerifyOtpReq` | Verifies OTP, promotes guest shop in-place or merges into existing verified shop. |
| **Auth** | `POST /api/auth/logout` | Guest/Verified | Empty JSON | Marks `users_sessions.session_state = 'REVOKED'` and clears cookie. |
| **Onboarding** | `POST /api/onboarding/consent` | Guest/Verified | JSON `DpdpConsentReq` | Logs regional consent in `dpdp_consents`, advances `onboarding_step`. |
| **Onboarding** | `PATCH /api/onboarding/shop-profile` | Guest/Verified | JSON `UpdateShopSetupReq` | Saves shop name, trade, `primary_vertical_mode`, optional `upi_vpa` & GST settings. |
| **Bootstrap** | `GET /api/bootstrap` | Guest/Verified | Query `?dateIst=YYYY-MM-DD` | Single batched D1 read returning shop profile, KPIs, parties, open jobs, stock, today's bills & quota. |
| **Voice AI** | `POST /api/voice/turn` | Guest/Verified | `multipart/form-data` (`audio`, `meta`) | Unified voice orchestrator across all 19 intents + deterministic guardrails + 3-tier TTS. |
| **Voice AI** | `POST /api/voice/clarify` | Guest/Verified | JSON `ClarifyReplyReq` | Resolves a `CLARIFY_NEEDED` 2-chip tap without recording a new audio clip. |
| **Snap OCR** | `POST /api/snap/analyze` | Guest/Verified | `multipart/form-data` (`image`, `audio?`, `meta`) | "Photo + Bolo" fusion for kaccha parchis & supplier bills + Math Auditor + R2 upload. |
| **Snap OCR** | `POST /api/snap/commit-bill` | Guest/Verified | JSON `CommitSnapBillReq` | Commits reviewed parchi (including owner's choice on math mismatch: computed vs written). |
| **Ledger** | `GET /api/transactions` | Guest/Verified | Query `?dateIst=&partyId=&cursor=&limit=40` | Paginated ledger entries with split payment legs and line items. |
| **Ledger** | `POST /api/transactions` | Guest/Verified | JSON `ManualTransactionReq` | Manual tap-to-create/edit fallback for sales, udhaar, or settlements. |
| **Ledger** | `PATCH /api/transactions/:id` | Guest/Verified | JSON `PatchTransactionReq` | Tap-to-edit amount, payment split, party, or due date with audit log. |
| **Ledger** | `POST /api/transactions/:id/undo` | Guest/Verified | JSON `UndoReq` | Reverses transaction, party balance, and stock movements cleanly. |
| **Parties** | `GET /api/parties` | Guest/Verified | Query `?type=&filter=DUE_TODAY\|OVERDUE` | Lists customer/supplier khata balances, tags, and due reminders. |
| **Parties** | `POST /api/parties` | Guest/Verified | JSON `UpsertPartyReq` | Creates party supporting duplicate names via `disambiguatorTag` / phone. |
| **Parties** | `GET /api/parties/:id/ledger` | Guest/Verified | Query `?cursor=&limit=50` | Full chronological statement + attached R2 parchi photo keys + WhatsApp reminder text. |
| **Parties** | `POST /api/parties/:id/mark-reminded` | Guest/Verified | Empty JSON | Stamps `last_reminder_sent_at_ms` when owner taps Send on WhatsApp. |
| **Job Cards** | `GET /api/job-cards` | Guest/Verified | Query `?status=OPEN,READY&dueIst=` | Lists service job cards ordered by promised pickup time. |
| **Job Cards** | `POST /api/job-cards` | Guest/Verified | `multipart/form-data` or JSON | Creates Stage-1 intake job card (+ optional intake photo to R2). |
| **Job Cards** | `POST /api/job-cards/:id/items` | Guest/Verified | JSON `AddJobItemReq` | Stage-2 mid-job spare part / labor addition + progressive stock deduction. |
| **Job Cards** | `POST /api/job-cards/:id/ready` | Guest/Verified | Empty JSON | Stage-3 flips card to `READY`, computes `effectiveTotal - advance`, builds WhatsApp text. |
| **Job Cards** | `POST /api/job-cards/:id/settle` | Guest/Verified | JSON `SettleJobCardReq` | Stage-4 settles pickup into Cash/UPI/Udhaar `JOB_CARD_INVOICE` and marks `DELIVERED`. |
| **Inventory** | `GET /api/inventory` | Guest/Verified | Query `?lowStockOnly=0\|1` | Progressive SKU catalog, current counts, and pending `stock_in_staging` queue. |
| **Inventory** | `POST /api/inventory/walk-talk-photo` | Guest/Verified | `multipart/form-data` (`image`, `audio`) | Shelf photo + voice count extraction for Walk-and-Talk aisle onboarding. |
| **Inventory** | `POST /api/inventory/staging/:id/approve` | Guest/Verified | JSON `ApproveStockInReq` | Mandatory Owner Verify Stock-In gate: updates stock + logs supplier purchase/payable. |
| **Inventory** | `POST /api/inventory/merge` | Guest/Verified | JSON `MergeSkuReq` | Merges duplicate SKUs (`Maggi 14` + `Maggi small`), combining aliases & counts. |
| **Expenses** | `POST /api/expenses` | Guest/Verified | JSON `CreateExpenseReq` | Manual fallback for shop expense entry + `POST /api/expenses/:id/undo`. |
| **Galla** | `GET /api/galla/today` | Guest/Verified | Query `?dateIst=YYYY-MM-DD` | Computes live expected cash drawer formula & daily hisaab metrics. |
| **Galla** | `POST /api/galla/reconcile` | Guest/Verified | JSON `ReconcileGallaReq` | Records opening cash or evening counted cash and flags exact variance. |
| **Exports** | `GET /api/exports/ca-pack` | Guest/Verified | Query `?fromIst=YYYY-MM-DD&toIst=YYYY-MM-DD` | Returns structured JSON dataset for client-side CSV/XLSX/PDF CA generation. |
| **Media** | `GET /api/media/*` | Guest/Verified | Path key | Authenticated zero-egress R2 streaming proxy scoped to `session.shopId`. |
| **Privacy** | `GET /api/privacy/export` | Guest/Verified | None | 1-tap complete DPDP JSON archive of all shop records + signed media manifest. |
| **Privacy** | `POST /api/privacy/erase` | Guest/Verified | JSON `{ confirmText: 'DELETE' }` | Cascading R2 object purge + D1 tenant erasure + anonymized audit tombstone. |

### 5.3 Core TypeScript Contracts & Zod Schemas (`src/shared/contracts.ts`)

```typescript
// src/shared/contracts.ts
import { z } from 'zod';

export const UlidSchema = z.string().length(26).regex(/^[0-9A-HJKMNP-TV-Z]{26}$/);
export const IstDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const IndianPhoneSchema = z.string().regex(/^\+91[6-9]\d{9}$/);
export const LocaleSchema = z.enum(['hi-IN', 'en-IN', 'kn-IN', 'ta-IN', 'mr-IN', 'gu-IN']);
export const PaymentModeSchema = z.enum(['CASH', 'UPI', 'UDHAAR', 'ADVANCE_ADJUSTED']);
export const TradeCategorySchema = z.enum([
  'MECHANIC_GARAGE',
  'TAILOR_BOUTIQUE',
  'ELECTRONICS_MOBILE_REPAIR',
  'DRY_CLEAN_OPTICAL_SERVICE',
  'KIRANA_GROCERY',
  'HARDWARE_ELECTRICAL',
  'MEDICAL_CHEMIST',
  'GARMENTS_FOOTWEAR',
  'WHOLESALE_TRADER',
  'GENERAL_RETAIL',
]);

// Standardized API Envelopes
export type ErrorCode =
  | 'AUTH_REQUIRED'
  | 'OTP_INVALID_OR_EXPIRED'
  | 'RATE_LIMITED'
  | 'TURNSTILE_FAILED'
  | 'QUOTA_REACHED'
  | 'VALIDATION_ERROR'
  | 'MEDIA_TOO_LARGE'
  | 'UNDO_WINDOW_EXPIRED'
  | 'ENTITY_NOT_FOUND'
  | 'UPSTREAM_AI_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export interface ApiSuccessEnvelope<T> {
  ok: true;
  requestId: string;
  serverTimeMs: number;
  deduplicated?: boolean;
  data: T;
}

export interface ApiErrorEnvelope {
  ok: false;
  requestId: string;
  error: {
    code: ErrorCode;
    message: string;
    localizedPrompt?: string;
    retryAfterSeconds?: number;
  };
}

// Auth & Onboarding Schemas
export const GuestStartReqSchema = z.object({
  turnstileToken: z.string().min(10),
  preferredLocale: LocaleSchema.default('hi-IN'),
});

export const SendOtpReqSchema = z.object({
  phoneE164: IndianPhoneSchema,
  channel: z.enum(['WHATSAPP', 'SMS_DLT']).default('WHATSAPP'),
  turnstileToken: z.string().min(10),
});

export const VerifyOtpReqSchema = z.object({
  phoneE164: IndianPhoneSchema,
  otpCode: z.string().regex(/^\d{4}$/),
});

export const DpdpConsentReqSchema = z.object({
  noticeVersion: z.literal('DPDP-V1.0-2026-12'),
  noticeLocale: LocaleSchema,
  noticeTextSha256: z.string().length(64),
  micEphemeralConsented: z.literal(true),
  cameraOcrConsented: z.literal(true),
  dataRightsAcknowledged: z.literal(true),
});

export const UpdateShopSetupReqSchema = z.object({
  shopName: z.string().trim().min(2).max(80),
  ownerName: z.string().trim().max(60).optional(),
  tradeCategory: TradeCategorySchema,
  cityLocality: z.string().trim().max(60).optional(),
  upiVpa: z.string().trim().regex(/^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/).nullable().optional(),
  upiPayeeName: z.string().trim().max(80).nullable().optional(),
  gstEnabled: z.boolean().optional(),
  gstin: z.string().toUpperCase().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/).nullable().optional(),
  defaultGstRateBps: z.union([z.literal(0), z.literal(500), z.literal(1200), z.literal(1800), z.literal(2800)]).optional(),
});

// Voice Turn Metadata & Response Contracts
export const VoiceTurnMetaSchema = z.object({
  idempotencyKey: UlidSchema,
  businessDateIst: IstDateSchema,
  clientRecordedAtMs: z.number().int().positive(),
  audioDurationMs: z.number().int().min(400).max(45000),
  audioSnrDb: z.number().min(-20).max(80),
  activeScreenContext: z.enum(['ONBOARDING', 'HOME', 'JOB_CARDS', 'PARTY_DETAIL', 'INVENTORY', 'GALLA']),
  focusedPartyId: UlidSchema.nullable().optional(),
  focusedJobCardId: UlidSchema.nullable().optional(),
  pendingClarificationTurnId: UlidSchema.nullable().optional(),
  offlineReplayed: z.boolean().default(false),
});

export interface ClarificationChip {
  chipId: string;
  label: string; // e.g. "₹450 Cash Mila" or "Raju (Plumber)"
  patchPayload: Record<string, unknown>;
  semanticTone: 'EMERALD' | 'AMBER' | 'NEUTRAL';
}

export interface TtsResponsePayload {
  mode: 'INLINE_AUDIO_B64' | 'CLIENT_SPEECH_SYNTHESIS' | 'SUPPRESSED_OFFLINE_REPLAY';
  provider: 'gcp-chirp3-hd' | 'sarvam-bulbul-v2' | 'gemini-tts' | 'client-webspeech';
  locale: z.infer<typeof LocaleSchema>;
  spokenText: string; // Strictly <= 15 words
  mimeType?: 'audio/mpeg' | 'audio/wav';
  audioBase64?: string;
}

export interface VoiceTurnResponseDto {
  voiceTurnId: string;
  intent: string;
  gateOutcome: 'COMMITTED' | 'STAGED_FOR_VERIFY' | 'CLARIFICATION_ASKED' | 'NOISE_RETRY' | 'QUERY_ANSWERED';
  transcript: string;
  confidence: number;
  tts: TtsResponsePayload;
  clarificationChips?: [ClarificationChip, ClarificationChip];
  committedTransaction?: TransactionCardDto;
  updatedJobCard?: JobCardDto;
  stagedStockIn?: StockStagingDto;
  reconciledGalla?: GallaSummaryDto;
  undoToken?: {
    entityType: 'TRANSACTION' | 'JOB_CARD' | 'EXPENSE';
    entityId: string;
    expiresAtMs: number;
  };
  whatsappReadyAction?: {
    buttonLabel: string;
    recipientPhoneE164?: string;
    messageBody: string;
    upiUri?: string;
  };
}

// Transaction, Job Card & Snap Contracts
export const PaymentLegInputSchema = z.object({
  paymentMode: z.enum(['CASH', 'UPI', 'UDHAAR']),
  amountPaise: z.number().int().positive(),
  dueDateIst: IstDateSchema.nullable().optional(),
});

export const LineItemInputSchema = z.object({
  inventoryItemId: UlidSchema.nullable().optional(),
  itemName: z.string().trim().min(1).max(120),
  qtyMilli: z.number().int().positive(),
  unitLabel: z.string().trim().min(1).max(16).default('pcs'),
  unitPricePaise: z.number().int().min(0),
  gstRateBps: z.union([z.literal(0), z.literal(500), z.literal(1200), z.literal(1800), z.literal(2800)]).default(0),
});

export const ManualTransactionReqSchema = z.object({
  idempotencyKey: UlidSchema,
  txType: z.enum(['SALE_BILL', 'UDHAAR_GIVEN', 'UDHAAR_RECEIVED', 'SUPPLIER_PURCHASE', 'SUPPLIER_PAID']),
  businessDateIst: IstDateSchema,
  partyId: UlidSchema.nullable().optional(),
  newPartyName: z.string().trim().max(80).nullable().optional(),
  newPartyTag: z.string().trim().max(40).nullable().optional(),
  items: z.array(LineItemInputSchema).max(50).default([]),
  totalAmountPaise: z.number().int().positive(),
  paymentLegs: z.array(PaymentLegInputSchema).min(1).max(3),
  isGstInvoice: z.boolean().default(false),
  notes: z.string().max(240).optional(),
});

export const SettleJobCardReqSchema = z.object({
  idempotencyKey: UlidSchema,
  businessDateIst: IstDateSchema,
  paymentLegs: z.array(PaymentLegInputSchema).min(1).max(3),
});

export const CommitSnapBillReqSchema = z.object({
  idempotencyKey: UlidSchema,
  snapDraftId: UlidSchema,
  documentRole: z.enum(['CUSTOMER_KACCHA_BILL', 'SUPPLIER_STOCK_IN']),
  partyId: UlidSchema.nullable().optional(),
  newPartyName: z.string().trim().max(80).nullable().optional(),
  businessDateIst: IstDateSchema,
  items: z.array(LineItemInputSchema).min(1).max(60),
  chosenTotalSource: z.enum(['EXACT_MATCH', 'USED_COMPUTED', 'USED_HANDWRITTEN', 'MANUAL_OVERRIDE']),
  finalTotalPaise: z.number().int().positive(),
  paymentLegs: z.array(PaymentLegInputSchema).min(1).max(3),
});

export const ApproveStockInReqSchema = z.object({
  idempotencyKey: UlidSchema,
  supplierPartyId: UlidSchema.nullable().optional(),
  supplierName: z.string().trim().max(80).optional(),
  lines: z.array(
    z.object({
      inventoryItemId: UlidSchema.nullable().optional(),
      itemName: z.string().trim().min(1).max(120),
      qtyMilli: z.number().int().positive(),
      unitLabel: z.string().default('pcs'),
      purchaseUnitPricePaise: z.number().int().min(0),
      sellingUnitPricePaise: z.number().int().min(0).optional(),
    })
  ).min(1),
  paymentMode: z.enum(['CASH', 'UPI', 'UDHAAR']),
  finalTotalPaise: z.number().int().positive(),
});

// Client DTO Interfaces
export interface ShopProfileDto {
  id: string;
  shopName: string;
  tradeCategory: z.infer<typeof TradeCategorySchema>;
  primaryVerticalMode: 'SERVICE_JOB_CARDS' | 'RETAIL_STOCK';
  enableJobCards: boolean;
  enableInventory: boolean;
  preferredLocale: z.infer<typeof LocaleSchema>;
  isGuest: boolean;
  phoneE164: string | null;
  upiVpa: string | null;
  gstEnabled: boolean;
  gstin: string | null;
  onboardingStep: 'CONSENT' | 'SPOKEN_SETUP' | 'UPI_SETUP' | 'FIRST_MAGIC' | 'COMPLETED';
}

export interface PartySummaryDto {
  id: string;
  partyType: 'CUSTOMER' | 'SUPPLIER' | 'BOTH';
  displayName: string;
  disambiguatorTag: string | null;
  fullLabel: string;
  normalizedName: string;
  phoneE164: string | null;
  receivablePaise: number;
  payablePaise: number;
  nextDueDateIst: string | null;
  lastActivityAtMs: number;
}

export interface TransactionCardDto {
  id: string;
  txType: string;
  invoiceNumber: string | null;
  partyId: string | null;
  partyName: string | null;
  businessDateIst: string;
  totalAmountPaise: number;
  cashPaidPaise: number;
  upiPaidPaise: number;
  udhaarBalancePaise: number;
  dueDateIst: string | null;
  proofPhotoUrl: string | null;
  itemsSummary: string;
  status: 'COMMITTED' | 'UNDONE' | 'VOIDED';
  createdAtMs: number;
}

export interface JobCardDto {
  id: string;
  jobCode: string;
  partyId: string;
  customerName: string;
  subjectDescription: string;
  workInstructions: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'READY' | 'DELIVERED' | 'CANCELLED';
  promisedDateIst: string | null;
  promisedLabel: string | null;
  effectiveTotalPaise: number;
  advancePaidPaise: number;
  balanceDuePaise: number;
  intakePhotoUrl: string | null;
  items: Array<{ id: string; description: string; qtyMilli: number; lineTotalPaise: number; itemKind: string }>;
  updatedAtMs: number;
}

export interface InventoryItemDto {
  id: string;
  canonicalName: string;
  normalizedKey: string;
  unitLabel: string;
  sellingPricePaise: number;
  lastPurchasePricePaise: number;
  trackQuantity: boolean;
  currentQtyMilli: number;
  lowStockThresholdMilli: number;
  usageFrequency: number;
}

export interface StockStagingDto {
  id: string;
  status: 'PENDING_VERIFY' | 'APPROVED' | 'DISCARDED';
  supplierNameRaw: string | null;
  billDateIst: string;
  billPhotoUrl: string;
  computedTotalPaise: number;
  printedOrWrittenTotalPaise: number | null;
  mathMismatchPaise: number;
  lines: Array<{
    itemName: string;
    matchedInventoryItemId: string | null;
    qtyMilli: number;
    unitLabel: string;
    purchaseUnitPricePaise: number;
    lineTotalPaise: number;
  }>;
  createdAtMs: number;
}

export interface GallaSummaryDto {
  businessDateIst: string;
  openingCashPaise: number;
  cashSalesInPaise: number;
  cashUdhaarCollectedPaise: number;
  cashJobAdvancesInPaise: number;
  cashExpensesOutPaise: number;
  cashSupplierPaidOutPaise: number;
  expectedClosingCashPaise: number;
  actualCountedCashPaise: number | null;
  variancePaise: number | null;
  reconciliationStatus: 'OPEN' | 'MATCHED' | 'MISMATCH_SHORT' | 'MISMATCH_EXCESS';
  upiTotalInPaise: number;
  newUdhaarGivenPaise: number;
}
```

---

## Section 6: Unified Voice & Multimodal AI Orchestrator LLD

### 6.1 Unified 19-Intent Taxonomy (All 7 Functional Modules)

| # | Intent Code | Phase 1 Module | Example Spoken Utterance | Mandatory High-Confidence Slots ($\ge 0.80$) | Target Mutation / Action |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `ONBOARD_SHOP` | Onboarding | *"Meri Ramesh Bike Point hai, two-wheeler mechanic, Bengaluru"* | `shop_name`, `trade_category` | Updates `shops`, enables `SERVICE_JOB_CARDS` or `RETAIL_STOCK`. |
| 2 | `LOG_SALE_OR_UDHAAR` | Voice Billing / Khata | *"Sharma ji ka bill do PVC pipe 180 wala, 200 UPI baaki udhaar"* | `total_amount` (or calculable `items`), `payment_legs`, `party` (if Udhaar $> 0$) | Inserts `transactions`, `transaction_payments`, `transaction_items`, updates `parties` & `inventory_items`. |
| 3 | `SETTLE_UDHAAR` | Udhaar Khata | *"Raju Plumber ne 500 mein se 300 UPI kar diya"* | `party`, `amount_paid`, `payment_mode` (`CASH`/`UPI`) | Inserts `UDHAAR_RECEIVED` / `SUPPLIER_PAID` tx, decrements party receivable/payable. |
| 4 | `CREATE_JOB_CARD` | Job Cards (Stage 1) | *"Karthik ki Activa KA-01 clutch wire aur service, shaam 6 baje, estimate 1200, 300 cash advance"* | `party_name`, `subject_description`, `work_instructions` | Inserts `job_cards` (`OPEN`), `BASE_ESTIMATE` item, updates Galla if cash advance. |
| 5 | `UPDATE_JOB_CARD` | Job Cards (Stage 2) | *"Karthik ki Activa mein 280 ka spark plug aur 150 ka brake shoe daal diya"* | `target_job_card_id`, `added_items` (`price` + `name`) | Inserts `job_card_items`, updates `effective_total_paise`, deducts spare part stock. |
| 6 | `COMPLETE_JOB_CARD` | Job Cards (Stage 3) | *"Karthik ki Activa ready ho gayi"* | `target_job_card_id` | Flips `job_cards.status = 'READY'`, returns 1-tap WhatsApp pickup message + balance QR. |
| 7 | `SETTLE_JOB_CARD` | Job Cards (Stage 4) | *"Karthik ne 1330 UPI kar diya, gaadi de di"* | `target_job_card_id`, `payment_legs` | Creates `JOB_CARD_INVOICE` in `transactions`, sets `job_cards.status = 'DELIVERED'`. |
| 8 | `SNAP_BILL_EXTRACTION` | Snap-to-Khata | *"Yeh Verma contractor ka subah ka udhaar hai"* (paired with photo) | `items` + `total` + Math Audit check | Runs Math Auditor; stages supplier bill or opens parchi review/commit card. |
| 9 | `WALK_TALK_STOCK` | Progressive Inventory | *"Upar shelf pe 20 Parle-G 10 wala aur 12 Tata Namak rakha hai"* | `stock_counts` (`item_name` + `qty`) | Upserts `inventory_items` (`track_quantity = 1`), inserts `WALK_TALK_SET_COUNT` movement. |
| 10 | `VERIFY_STOCK_IN` | Progressive Inventory | *"Haan supplier bill stock mein chadha do"* | `pending_staging_id` | Approves active `stock_in_staging` card into `inventory_items` + supplier payable. |
| 11 | `QUERY_STOCK` | Progressive Inventory | *"Castrol oil kitna bacha hai?"* / *"Kaunsa saaman khatam hone wala hai?"* | Read-only query | Queries `inventory_items` (`current_qty_milli <= low_stock_threshold_milli`), speaks count. |
| 12 | `LOG_EXPENSE` | Expenses & Galla | *"Chai nashta 120 cash aur tempo bhada 350 cash diya"* | `expenses` (`description`, `amount`, `payment_mode`) | Inserts $1..N$ `expenses` rows, updates today's expected closing Galla cash. |
| 13 | `RECONCILE_GALLA` | Evening Galla Check | *"Galla mein 11,450 cash hai, aaj ka hisaab bata"* | `counted_cash_rupees` (or `opening_cash_rupees`) | Computes deterministic Galla formula, persists `galla_reconciliations`, speaks match/farak. |
| 14 | `QUERY_SUMMARY` | Daily Business Brief | *"Aaj ka hisaab batao"* | Read-only query | Aggregates today's Cash, UPI, Udhaar, Expenses, Open Jobs; speaks $20\text{s}$ brief. |
| 15 | `LIST_DUE_REMINDERS` | Udhaar Collections | *"Aaj kiska udhaar due hai?"* | Read-only query | Queries `parties` with `receivable_paise > 0` due `<= todayIst`; prepares WhatsApp cards. |
| 16 | `CORRECT_LAST` | Voice Safety Net | *"Nahi, 450 nahi 550 tha"* / *"Cash nahi udhaar likho"* | `patched_field`, `new_value`, recent target turn ($< 5\text{ min}$) | Atomically patches ONLY the delta field on the last transaction/expense + logs audit. |
| 17 | `UNDO_LAST` | Voice Safety Net | *"Pichhla bill hata do"* / *"Undo karo"* | Recent target turn | Executes transactional Undo reversal and confirms aloud. |
| 18 | `CLARIFY_NEEDED` | Voice Safety Net | *"Raju ka chaar sau pachas likh do"* (missing Cash vs Udhaar) | Triggered when any required slot $< 0.80$ | Holds partial draft in `voice_turns.pending_draft_json`, speaks 1 question + 2 tap chips. |
| 19 | `NOISE_RETRY` | Voice Safety Net | Unintelligible engine burst / clipped speech | Triggered when `acoustic_quality === 'UNINTELLIGIBLE'` | Zero DB writes; speaks *"Shoor zyada hai, phone paas laakar phir se bolo"*. |

### 6.2 Structured Output JSON Schemas (Gemini `responseSchema`)

```typescript
// src/worker/ai/schemas.ts
export const VOICE_EXTRACTION_JSON_SCHEMA = {
  type: 'OBJECT',
  required: [
    'detected_locale',
    'acoustic_quality',
    'raw_transcript',
    'intent',
    'intent_confidence',
    'amount_confidence',
    'party_confidence',
    'payment_mode_confidence',
    'spoken_confirmation_draft',
  ],
  properties: {
    detected_locale: { type: 'STRING', enum: ['hi-IN', 'en-IN', 'kn-IN', 'ta-IN', 'mr-IN', 'gu-IN'] },
    acoustic_quality: { type: 'STRING', enum: ['CLEAN', 'MODERATE_NOISE', 'NOISY', 'UNINTELLIGIBLE'] },
    raw_transcript: { type: 'STRING' },
    intent: {
      type: 'STRING',
      enum: [
        'ONBOARD_SHOP', 'LOG_SALE_OR_UDHAAR', 'SETTLE_UDHAAR',
        'CREATE_JOB_CARD', 'UPDATE_JOB_CARD', 'COMPLETE_JOB_CARD', 'SETTLE_JOB_CARD',
        'WALK_TALK_STOCK', 'VERIFY_STOCK_IN', 'QUERY_STOCK',
        'LOG_EXPENSE', 'RECONCILE_GALLA', 'QUERY_SUMMARY', 'LIST_DUE_REMINDERS',
        'CORRECT_LAST', 'UNDO_LAST', 'CLARIFY_NEEDED', 'NOISE_RETRY',
      ],
    },
    intent_confidence: { type: 'NUMBER' },
    amount_confidence: { type: 'NUMBER' },
    party_confidence: { type: 'NUMBER' },
    payment_mode_confidence: { type: 'NUMBER' },
    onboarding: {
      type: 'OBJECT',
      nullable: true,
      properties: {
        shop_name: { type: 'STRING' },
        trade_category: { type: 'STRING' },
        city_locality: { type: 'STRING', nullable: true },
      },
    },
    party_ref: {
      type: 'OBJECT',
      nullable: true,
      properties: {
        matched_party_id: { type: 'STRING', nullable: true },
        spoken_name: { type: 'STRING' },
        spoken_tag: { type: 'STRING', nullable: true },
        role: { type: 'STRING', enum: ['CUSTOMER', 'SUPPLIER'] },
      },
    },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        required: ['name', 'qty', 'unit'],
        properties: {
          matched_sku_id: { type: 'STRING', nullable: true },
          name: { type: 'STRING' },
          qty: { type: 'NUMBER' },
          unit: { type: 'STRING' },
          unit_price_inr: { type: 'NUMBER', nullable: true },
          line_total_inr: { type: 'NUMBER', nullable: true },
          item_kind: { type: 'STRING', enum: ['PRODUCT', 'SPARE_PART', 'LABOR_CHARGE'] },
        },
      },
    },
    explicit_total_inr: { type: 'NUMBER', nullable: true },
    payment_splits: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        required: ['mode'],
        properties: {
          mode: { type: 'STRING', enum: ['CASH', 'UPI', 'UDHAAR'] },
          amount_inr: { type: 'NUMBER', nullable: true },
          is_remainder: { type: 'BOOLEAN' }, // True for "baaki udhaar likh do"
          due_date_ist: { type: 'STRING', nullable: true },
        },
      },
    },
    job_card: {
      type: 'OBJECT',
      nullable: true,
      properties: {
        matched_job_id: { type: 'STRING', nullable: true },
        subject_description: { type: 'STRING', nullable: true },
        work_instructions: { type: 'STRING', nullable: true },
        promised_date_ist: { type: 'STRING', nullable: true },
        promised_label: { type: 'STRING', nullable: true },
        estimate_inr: { type: 'NUMBER', nullable: true },
        advance_inr: { type: 'NUMBER', nullable: true },
        advance_mode: { type: 'STRING', enum: ['CASH', 'UPI'], nullable: true },
      },
    },
    expenses: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        required: ['category', 'description', 'amount_inr', 'payment_mode'],
        properties: {
          category: {
            type: 'STRING',
            enum: ['TEA_SNACKS', 'TRANSPORT_FREIGHT', 'UTILITIES_RENT', 'STAFF_WAGES', 'SUPPLIES_MISC'],
          },
          description: { type: 'STRING' },
          amount_inr: { type: 'NUMBER' },
          payment_mode: { type: 'STRING', enum: ['CASH', 'UPI'] },
        },
      },
    },
    galla: {
      type: 'OBJECT',
      nullable: true,
      properties: {
        check_kind: { type: 'STRING', enum: ['OPENING_CASH', 'CLOSING_COUNT'] },
        counted_cash_inr: { type: 'NUMBER' },
      },
    },
    correction_patch: {
      type: 'OBJECT',
      nullable: true,
      properties: {
        field: { type: 'STRING', enum: ['TOTAL_AMOUNT', 'PAYMENT_MODE', 'PARTY_NAME', 'ITEM_QTY'] },
        old_value_hint: { type: 'STRING', nullable: true },
        new_amount_inr: { type: 'NUMBER', nullable: true },
        new_payment_mode: { type: 'STRING', enum: ['CASH', 'UPI', 'UDHAAR'], nullable: true },
        new_party_name: { type: 'STRING', nullable: true },
      },
    },
    clarification_question: { type: 'STRING', nullable: true },
    clarification_options: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        required: ['label', 'field', 'value'],
        properties: {
          label: { type: 'STRING' },
          field: { type: 'STRING' },
          value: { type: 'STRING' },
        },
      },
    },
    spoken_confirmation_draft: { type: 'STRING' }, // Strictly <= 15 words in user's regional language
  },
} as const;

export const SNAP_EXTRACTION_JSON_SCHEMA = {
  type: 'OBJECT',
  required: [
    'document_role',
    'legibility',
    'detected_locale',
    'items',
    'payment_status_hint',
    'overall_confidence',
    'spoken_summary_draft',
  ],
  properties: {
    document_role: { type: 'STRING', enum: ['CUSTOMER_KACCHA_BILL', 'SUPPLIER_STOCK_IN'] },
    legibility: { type: 'STRING', enum: ['CLEAR', 'PARTIAL', 'ILLEGIBLE'] },
    detected_locale: { type: 'STRING', enum: ['hi-IN', 'en-IN', 'kn-IN', 'ta-IN', 'mr-IN', 'gu-IN'] },
    voice_note_transcript: { type: 'STRING', nullable: true },
    party_name_extracted: { type: 'STRING', nullable: true },
    matched_party_id: { type: 'STRING', nullable: true },
    invoice_number_extracted: { type: 'STRING', nullable: true },
    bill_date_ist: { type: 'STRING', nullable: true },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        required: ['raw_text', 'normalized_name', 'qty', 'unit', 'confidence'],
        properties: {
          raw_text: { type: 'STRING' },
          matched_sku_id: { type: 'STRING', nullable: true },
          normalized_name: { type: 'STRING' },
          qty: { type: 'NUMBER' },
          unit: { type: 'STRING' },
          unit_price_inr: { type: 'NUMBER', nullable: true },
          written_line_total_inr: { type: 'NUMBER', nullable: true },
          mrp_inr: { type: 'NUMBER', nullable: true },
          confidence: { type: 'NUMBER' },
        },
      },
    },
    written_tax_inr: { type: 'NUMBER', nullable: true },
    written_grand_total_inr: { type: 'NUMBER', nullable: true },
    payment_status_hint: { type: 'STRING', enum: ['CASH', 'UPI', 'UDHAAR', 'UNKNOWN'] },
    overall_confidence: { type: 'NUMBER' },
    spoken_summary_draft: { type: 'STRING' },
  },
} as const;
```

### 6.3 Dynamic Context Injection Budget ($\le 1,050$ Input Tokens)

To keep AI COGS well under $\text{₹}25/\text{shop/month}$ and Time-To-First-Token $< 550\text{ms}$, shop state is serialized into compact pipe-delimited blocks capped at **$1,050$ tokens**:

| Context Block | Query Selection Rule | Compact Wire Format | Hard Token Cap |
| :--- | :--- | :--- | :--- |
| **System Rules & Indian Numeral Table** | Static cached system prompt | Prompt-cached instructions | $\approx 320\text{ tokens}$ ($90\%$ cached discount) |
| **Shop Header & IST Clock** | Current `shops` row + IST day-of-week | `SHOP:Ramesh Bike Point\|MECHANIC_GARAGE\|kn-IN\|GST:0\|NOW:2026-12-05 Sat` | $45\text{ tokens}$ |
| **Active Parties (Top 40)** | `ORDER BY (id = focusedPartyId) DESC, last_activity_at_ms DESC LIMIT 40` | `P:[01J..1\|Raju\|Plumber\|L:550][01J..2\|Raju\|Tailor\|L:0][01J..3\|Verma\|Contractor\|L:1200]` | $280\text{ tokens}$ |
| **Open Job Cards (Top 15)** | `WHERE status IN ('OPEN','IN_PROGRESS','READY') LIMIT 15` | `JC:[01J..9\|JC-104\|Karthik\|Activa KA-01\|OPEN\|Tot:1630\|Adv:300]` | $140\text{ tokens}$ |
| **Top SKUs (Top 50)** | `ORDER BY usage_frequency DESC LIMIT 50` | `SKU:[01J..A\|PVC Pipe 1in\|pcs\|180][01J..B\|Spark Plug\|pcs\|280]` | $190\text{ tokens}$ |
| **Last Committed Turn & Pending Clarification** | Last turn if $< 5\text{ min}$ old + active `pending_draft_json` | `LAST_TX:01J..Z\|Raju(Plumber)\|UDHAAR\|450\|12s_ago` | $75\text{ tokens}$ |

### 6.4 Deterministic Financial Guardrails (`src/worker/domain/guardrails.ts`)

Never trust an LLM alone for Indian fractional numbers, addition, or duplicate-name matching. Every extraction runs through these four deterministic server functions before touching D1:

```typescript
// src/worker/domain/guardrails.ts

// 1. COLLOQUIAL INDIAN NUMBER & FRACTIONAL UNIT NORMALIZER
export interface ColloquialAmountMatch {
  phrase: string;
  expectedValue: number;
}

const COLLOQUIAL_PATTERNS: Array<{ regex: RegExp; compute: (m: RegExpExecArray) => number }> = [
  { regex: /\bsawa\s+sau\b|सवा\s*सौ/gi, compute: () => 125 },
  { regex: /\bdedh\s+sau\b|डेढ़\s*सौ|ஒன்றரை\s*நூறு|ಒಂದೂವರೆ\s*ನೂರು/gi, compute: () => 150 },
  { regex: /\bpaune\s+do\s+sau\b|पौने\s*दो\s*सौ/gi, compute: () => 175 },
  { regex: /\bdhai\s+sau\b|ढाई\s*सौ|अढ़ाई\s*सौ|ಎರಡೂವರೆ\s*ನೂರು/gi, compute: () => 250 },
  { regex: /\bpaune\s+teen\s+sau\b|पौने\s*तीन\s*सौ/gi, compute: () => 275 },
  { regex: /\bsawa\s+do\s+sau\b|सवा\s*दो\s*सौ/gi, compute: () => 225 },
  { regex: /\bsade\s+teen\s+sau\b|साढ़े\s*तीन\s*सौ/gi, compute: () => 350 },
  { regex: /\bsade\s+chaar\s+sau\b|साढ़े\s*चार\s*सौ/gi, compute: () => 450 },
  { regex: /\bsade\s+paanch\s+sau\b|साढ़े\s*पांच\s*सौ/gi, compute: () => 550 },
  { regex: /\bsawa\s+hazaar\b|सवा\s*हज़ार/gi, compute: () => 1250 },
  { regex: /\bdedh\s+hazaar\b|डेढ़\s*हज़ार/gi, compute: () => 1500 },
  { regex: /\bdhai\s+hazaar\b|ढाई\s*हज़ार/gi, compute: () => 2500 },
];

export function detectColloquialIndianNumbers(transcript: string): ColloquialAmountMatch[] {
  const matches: ColloquialAmountMatch[] = [];
  for (const rule of COLLOQUIAL_PATTERNS) {
    rule.regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = rule.regex.exec(transcript)) !== null) {
      matches.push({ phrase: m[0], expectedValue: rule.compute(m) });
    }
  }
  return matches;
}

export function normalizeSpokenUnitAndQty(rawQty: number, rawUnit: string, transcript: string): {
  qtyMilli: number;
  unitLabel: string;
} {
  const lowerUnit = rawUnit.trim().toLowerCase();
  let qty = rawQty;
  if (/\bpao\b|\bpav\b|पाव/i.test(transcript) && qty === 1) qty = 0.25;
  if (/\baadha\b|\bardha\b|आधा|ಅರ್ಧ|அரை/i.test(transcript) && qty === 1) qty = 0.5;
  if (/\bsawa\s+(kilo|kg|litre|liter|meter)\b/i.test(transcript) && qty === 1) qty = 1.25;
  if (/\bdedh\s+(kilo|kg|litre|liter|meter)\b/i.test(transcript) && qty === 1) qty = 1.5;

  const unitMap: Record<string, string> = {
    kilo: 'kg', kilogram: 'kg', kg: 'kg',
    gram: 'gm', gm: 'gm', g: 'gm',
    litre: 'ltr', liter: 'ltr', ltr: 'ltr', l: 'ltr',
    peti: 'box', crate: 'box', box: 'box', carton: 'box',
    darjan: 'doz', dozen: 'doz',
    piece: 'pcs', pc: 'pcs', pcs: 'pcs', nag: 'pcs', packet: 'pkt', pkt: 'pkt',
    meter: 'mtr', mtr: 'mtr', pair: 'pair', jodi: 'pair',
  };
  return {
    qtyMilli: Math.max(1, Math.round(qty * 1000)),
    unitLabel: unitMap[lowerUnit] ?? (lowerUnit.slice(0, 12) || 'pcs'),
  };
}

// 2. DETERMINISTIC MATH AUDITOR (Voice Bills & Snap-to-Khata Parchis)
export interface AuditedLineInput {
  name: string;
  qtyMilli: number;
  unitPricePaise: number | null;
  writtenLineTotalPaise: number | null;
}

export interface MathAuditResult {
  computedSubtotalPaise: number;
  computedGrandTotalPaise: number;
  statedTotalPaise: number | null;
  mismatchPaise: number; // computedGrandTotalPaise - statedTotalPaise
  hasLineLevelMismatch: boolean;
  hasGrandTotalMismatch: boolean;
  normalizedLines: Array<{
    name: string;
    qtyMilli: number;
    unitPricePaise: number;
    computedLineTotalPaise: number;
  }>;
}

export function auditBillArithmetic(
  lines: AuditedLineInput[],
  taxPaise: number,
  discountPaise: number,
  statedGrandTotalPaise: number | null
): MathAuditResult {
  let computedSubtotalPaise = 0;
  let hasLineLevelMismatch = false;

  const normalizedLines = lines.map((line) => {
    let unitPrice = line.unitPricePaise ?? 0;
    let computedLineTotal = Math.round((line.qtyMilli * unitPrice) / 1000);

    if (line.unitPricePaise === null && line.writtenLineTotalPaise !== null) {
      computedLineTotal = line.writtenLineTotalPaise;
      unitPrice = Math.round((computedLineTotal * 1000) / line.qtyMilli);
    } else if (line.unitPricePaise !== null && line.writtenLineTotalPaise !== null) {
      if (Math.abs(computedLineTotal - line.writtenLineTotalPaise) >= 100) {
        hasLineLevelMismatch = true;
      }
    }
    computedSubtotalPaise += computedLineTotal;
    return {
      name: line.name,
      qtyMilli: line.qtyMilli,
      unitPricePaise: unitPrice,
      computedLineTotalPaise: computedLineTotal,
    };
  });

  const computedGrandTotalPaise = Math.max(0, computedSubtotalPaise + taxPaise - discountPaise);
  const effectiveStated = statedGrandTotalPaise;
  const mismatchPaise =
    effectiveStated !== null && normalizedLines.length > 0
      ? computedGrandTotalPaise - effectiveStated
      : 0;

  // Flag any discrepancy >= ₹1.00 (100 paise)
  const hasGrandTotalMismatch = effectiveStated !== null && Math.abs(mismatchPaise) >= 100;

  return {
    computedSubtotalPaise,
    computedGrandTotalPaise: normalizedLines.length > 0 ? computedGrandTotalPaise : (effectiveStated ?? 0),
    statedTotalPaise: effectiveStated,
    mismatchPaise,
    hasLineLevelMismatch,
    hasGrandTotalMismatch,
    normalizedLines,
  };
}

// 3. INDIC PHONETIC & DUPLICATE-NAME PARTY RESOLVER
export function computeIndicPhoneticCode(input: string): string {
  return input
    .toLowerCase()
    .replace(/\b(ji|bhai|anna|akka|sir|uncle|garu|avaru|saheb|ustad)\b/g, '')
    .replace(/[^a-z0-9]/g, '')
    // Collapse aspirated & retroflex Romanized Indic variants (bh->b, kh->k, ph->f, sh->s, th->t, dh->d, v->w)
    .replace(/bh/g, 'b')
    .replace(/kh/g, 'k')
    .replace(/gh/g, 'g')
    .replace(/chh|ch/g, 'c')
    .replace(/jh/g, 'j')
    .replace(/th/g, 't')
    .replace(/dh/g, 'd')
    .replace(/ph/g, 'f')
    .replace(/sh/g, 's')
    .replace(/v/g, 'w')
    .replace(/z/g, 'j')
    // Collapse elongated vowels ('raajuu' -> 'raju') and strip non-leading vowels
    .replace(/([aeiou])\1+/g, '$1')
    .replace(/(?!^)[aeiou]/g, '')
    .replace(/(.)\1+/g, '$1')
    .slice(0, 10)
    .toUpperCase();
}

export interface PartyCandidate {
  id: string;
  displayName: string;
  disambiguatorTag: string | null;
  fullLabel: string;
  normalizedName: string;
  phoneticPrimary: string;
  receivablePaise: number;
}

export type PartyResolutionOutcome =
  | { status: 'MATCHED_SINGLE'; party: PartyCandidate; score: number }
  | { status: 'AMBIGUOUS_DUPLICATE'; candidates: [PartyCandidate, PartyCandidate] }
  | { status: 'NEW_PARTY'; suggestedName: string; suggestedTag: string | null };

export function resolveShopParty(
  spokenName: string,
  spokenTag: string | null,
  parties: PartyCandidate[]
): PartyResolutionOutcome {
  const cleanSpoken = spokenName
    .replace(/\b(ji|bhai|anna|akka|avaru|avara)\b/gi, '')
    .trim();
  const targetNorm = cleanSpoken.toLowerCase();
  const targetPhonetic = computeIndicPhoneticCode(cleanSpoken);
  const tagLower = spokenTag?.trim().toLowerCase() ?? null;

  const scored = parties
    .map((p) => {
      let score = 0;
      if (p.normalizedName === targetNorm) score = 0.96;
      else if (p.phoneticPrimary === targetPhonetic && targetPhonetic.length >= 2) score = 0.88;
      else if (p.normalizedName.startsWith(targetNorm) || targetNorm.startsWith(p.normalizedName)) score = 0.82;

      if (score > 0 && tagLower && p.disambiguatorTag) {
        if (p.disambiguatorTag.toLowerCase().includes(tagLower)) score += 0.12;
        else score -= 0.18;
      }
      return { party: p, score: Math.min(1.0, score) };
    })
    .filter((x) => x.score >= 0.80)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) {
    return { status: 'NEW_PARTY', suggestedName: cleanSpoken, suggestedTag: spokenTag };
  }
  // Duplicate-name disambiguation: e.g. 'Raju (Plumber)' vs 'Raju (Tailor)' when user only said 'Raju'
  if (scored.length >= 2 && Math.abs(scored[0].score - scored[1].score) < 0.08) {
    return { status: 'AMBIGUOUS_DUPLICATE', candidates: [scored[0].party, scored[1].party] };
  }
  return { status: 'MATCHED_SINGLE', party: scored[0].party, score: scored[0].score };
}
```

### 6.5 Resilient 3-Tier TTS Adapter Specification (`src/worker/ai/ttsChain.ts`)

| Locale | Tier 1: GCP Cloud TTS (`Chirp 3: HD` — $1,200\text{ms}$ Timeout) | Tier 2: Regional Failover ($800\text{ms}$ Timeout) | Tier 3: Zero-Latency Client Fallback |
| :--- | :--- | :--- | :--- |
| `hi-IN` (Hindi / Hinglish) | `hi-IN-Chirp3-HD-Aoede` ($24\text{kHz}$ MP3) | Sarvam AI `bulbul:v2` (`anushka`, `hi-IN`) | `window.speechSynthesis` (`hi-IN`) |
| `kn-IN` (Kannada / Kanglish) | `kn-IN-Chirp3-HD-Aoede` ($24\text{kHz}$ MP3) | Sarvam AI `bulbul:v2` (`anushka`, `kn-IN`) | `window.speechSynthesis` (`kn-IN`) |
| `ta-IN` (Tamil / Tanglish) | `ta-IN-Chirp3-HD-Aoede` ($24\text{kHz}$ MP3) | Sarvam AI `bulbul:v2` (`anushka`, `ta-IN`) | `window.speechSynthesis` (`ta-IN`) |
| `mr-IN` (Marathi) | `mr-IN-Chirp3-HD-Aoede` ($24\text{kHz}$ MP3) | Sarvam AI `bulbul:v2` (`anushka`, `mr-IN`) | `window.speechSynthesis` (`mr-IN`) |
| `gu-IN` (Gujarati) | `gu-IN-Chirp3-HD-Aoede` ($24\text{kHz}$ MP3) | Sarvam AI `bulbul:v2` (`anushka`, `gu-IN`) | `window.speechSynthesis` (`gu-IN`) |
| `en-IN` (Indian English) | `en-IN-Chirp3-HD-Aoede` ($24\text{kHz}$ MP3) | Gemini Flash TTS (`Kore`, `en-IN`) | `window.speechSynthesis` (`en-IN`) |

**Stack-Safe Binary/Base64 Handling inside Cloudflare Workers:** Never invoke `btoa(String.fromCharCode(...new Uint8Array(buf)))` on audio buffers $> 32\text{ KB}$, as spreading `Uint8Array` into function arguments throws `RangeError: Maximum call stack size exceeded` in V8. GCP TTS and Sarvam Bulbul natively return `audioContent` as a Base64 string, which is passed directly through into `tts.audioBase64` with zero re-encoding CPU overhead; for raw binary streams, use `Buffer.from(arrayBuffer).toString('base64')` under `nodejs_compat`.

---

## Section 7: Detailed End-to-End Sequence Diagrams

### 7.1 Flow 1: 60-Second Onboarding (In-App Browser Rescue $\to$ OTP/Guest $\to$ DPDP $\to$ Spoken Setup $\to$ UPI Standee Scan)

```mermaid
sequenceDiagram
    autonumber
    actor Owner as Shopkeeper (Ramesh)
    participant WebView as WhatsApp WebView
    participant PWA as Chrome PWA (Client)
    participant Worker as Hono Worker (Edge)
    participant D1 as Cloudflare D1
    participant AI as Gemini 3 Flash + Chirp 3 HD

    Owner->>WebView: Taps bolokhata.in link in WhatsApp
    WebView->>WebView: Detects UA (/WhatsApp|Instagram|FBAN/)
    WebView-->>Owner: Shows Regional Card: "Chrome mein kholein" (intent:// scheme)
    Owner->>PWA: One-tap opens in Android Chrome
    Owner->>PWA: Taps "Phone OTP Login" (+9198XXXXXX10)
    PWA->>Worker: POST /api/auth/send-otp (Turnstile + WHATSAPP)
    Worker->>D1: Insert OTP challenge + check IP/phone rate limit
    Worker-->>Owner: Sends 4-digit OTP (auto-read via WebOTP or WhatsApp)
    Owner->>PWA: Auto-submits OTP -> POST /api/auth/verify-otp
    Worker->>D1: Upsert shops(is_guest=0) + users_sessions; set __Host-bk_sess
    PWA-->>Owner: Step 1: Visual Language Tile + 3-Bullet Regional DPDP Notice
    Owner->>PWA: Taps "Samajh gaya — Shuru Karein"
    PWA->>Worker: POST /api/onboarding/consent (noticeTextSha256)
    Worker->>D1: Insert dpdp_consents + advance onboarding_step='SPOKEN_SETUP'
    PWA-->>Owner: Step 2: Glowing Mic prompts "Apni dukaan ka naam aur kaam boliye"
    Owner->>PWA: Holds Mic (unlocks AudioContext): "Meri Ramesh Bike Point hai, bike mechanic, Bengaluru"
    PWA->>Worker: POST /api/voice/turn (Opus 4.2s + ONBOARDING context)
    Worker->>AI: Single-hop Audio -> ONBOARD_SHOP JSON + Chirp 3 HD kn/hi TTS
    Worker->>D1: UPDATE shops SET shop_name='Ramesh Bike Point', trade_category='MECHANIC_GARAGE', primary_vertical_mode='SERVICE_JOB_CARDS', enable_job_cards=1
    Worker-->>PWA: 200 OK (ShopProfile + inline MP3 confirmation)
    PWA-->>Owner: Plays: "Badhiya! Ramesh Bike Point set ho gaya. Job Cards aur Billing on hain."
    Owner->>PWA: Taps "Shop QR Scan Karein" & points camera at PhonePe counter standee
    PWA->>PWA: Client BarcodeDetector extracts upi://pay?pa=rameshbike@ybl&pn=Ramesh
    PWA->>Worker: PATCH /api/onboarding/shop-profile { upiVpa: "rameshbike@ybl" }
    Worker->>D1: Save upi_vpa, onboarding_step='FIRST_MAGIC'
    Note over Owner,PWA: Deferred PWA Install Banner triggers ONLY after first bill/job is saved!
```

### 7.2 Flow 2: Voice Billing with Split Payment (Cash/UPI + Udhaar) $\to$ Stock Deduction $\to$ WhatsApp & Dynamic UPI QR

```mermaid
sequenceDiagram
    autonumber
    actor Owner as Gupta Hardware
    participant PWA as Client PWA
    participant Worker as Hono Worker
    participant AI as Gemini 3 Flash + Guardrails
    participant D1 as Cloudflare D1
    participant TTS as GCP Chirp 3: HD

    Owner->>PWA: Holds Mic: "Sharma ji ka bill do PVC pipe 180 wala, ek valve 90. 200 UPI aaya, baaki udhaar, Monday ko yaad dilana"
    PWA->>Worker: POST /api/voice/turn (audioBlob + idempotencyKey)
    Worker->>D1: Fetch Shop Context (Parties, SKUs, Quota)
    Worker->>AI: Extract LOG_SALE_OR_UDHAAR
    AI-->>Worker: items:[2x180, 1x90], splits:[UPI:200, UDHAAR:remainder, due:'2026-12-07'], conf:0.96
    Worker->>Worker: Deterministic Math Audit: (2*18000)+(1*9000)=45000p; Udhaar=45000-20000=25000p
    Worker->>Worker: Resolve Party 'Sharma Ji' + Match SKUs ('PVC Pipe', 'Valve')
    Worker->>D1: db.batch([INSERT transactions, INSERT 2 transaction_payments, INSERT 2 transaction_items, UPDATE parties +25000p, UPDATE inventory_items -2000m/-1000m, INSERT inventory_movements, INSERT voice_turns, INSERT audit_logs])
    Worker->>TTS: Synthesize "Done! Sharma ji ka 450 ka bill — 200 UPI, 250 udhaar. Monday ka reminder set."
    Worker-->>PWA: 200 OK (TransactionCardDto + UndoToken 10s + TTS Base64)
    PWA->>PWA: Update Dexie cache, play TTS, render ₹450 Split Card + Client SVG QR (upi://pay?pa=gupta@okaxis&am=250.00)
    Owner->>PWA: Taps [WhatsApp Bill Bhejein]
    PWA-->>Owner: Opens wa.me/?text=Itemized Receipt + ₹250 Balance UPI Pay Link
```

### 7.3 Flow 3: Low-Confidence Clarification ($< 0.80$) + Single-Field Spoken Patching + 10-Second Undo

```mermaid
sequenceDiagram
    autonumber
    actor Owner as Shopkeeper
    participant PWA as Client PWA
    participant Worker as Hono Worker
    participant AI as Gemini + Sarvam Saaras Escalation
    participant D1 as Cloudflare D1

    Owner->>PWA: Speaks amid traffic: "Raju ka chaar sau pachas likh do" (No payment mode!)
    PWA->>Worker: POST /api/voice/turn (SNR=6.2dB)
    Worker->>AI: Gemini extracts amount=450, payment_mode_confidence=0.35 + Sarvam verifies "450"
    Worker->>Worker: Gate check: payment_mode_confidence (0.35) < 0.80 -> Block ledger commit!
    Worker->>D1: INSERT voice_turns(gate_outcome='CLARIFICATION_ASKED', pending_draft_json='{party:Raju,amt:45000}')
    Worker-->>PWA: 200 OK (CLARIFICATION_ASKED + TTS: "Raju bhai ka 450 cash mila ya udhaar?" + 2 Chips)
    PWA-->>Owner: Renders 2 Giant Chips: [₹450 Cash Mila] | [₹450 Udhaar Likho]
    Owner->>PWA: Taps [₹450 Udhaar Likho] (or speaks "Udhaar likho")
    PWA->>Worker: POST /api/voice/clarify { pendingTurnId, chosenField: "payment_mode", value: "UDHAAR" }
    Worker->>D1: Commit transactions(total=45000, udhaar=45000) + update Raju receivable +45000
    Worker-->>PWA: Committed ₹450 Udhaar + starts 10s Undo Countdown Bar
    Note over Owner,PWA: 5 seconds later, Owner realizes price was ₹550
    Owner->>PWA: Speaks: "Nahi, 450 nahi 550 tha"
    PWA->>Worker: POST /api/voice/turn (CORRECT_LAST)
    Worker->>D1: db.batch([UPDATE transactions SET total=55000, udhaar=55000, UPDATE transaction_payments, UPDATE parties +10000p delta, INSERT audit_logs(TX_PATCHED)])
    Worker-->>PWA: Plays: "Theek hai, Raju bhai ka udhaar 550 kar diya."
    Note over Owner,PWA: If Owner instead taps [Undo] within 10s -> POST /api/transactions/:id/undo reverses full ₹550!
```

### 7.4 Flow 4: Full 4-Stage Voice Job Card Lifecycle (Intake $\to$ Mid-Job Spare Part $\to$ Ready Alert $\to$ Pickup Settlement)

```mermaid
sequenceDiagram
    autonumber
    actor Mechanic as Ramesh Bike Point
    participant PWA as Client PWA
    participant Worker as Hono Worker
    participant R2 as Cloudflare R2
    participant D1 as Cloudflare D1

    Note over Mechanic,D1: STAGE 1 — Drop-Off Intake + Scooter Photo (10:15 AM)
    Mechanic->>PWA: Snaps scooter photo (<240KB WebP) + holds Mic: "Karthik ki Activa KA-01 clutch wire aur service, shaam 6 baje, estimate 1200, 300 cash advance"
    PWA->>Worker: POST /api/voice/turn (audio + intakeImage)
    Worker->>R2: PUT shops/{shopId}/jobs/{jobId}/intake.webp
    Worker->>D1: db.batch([INSERT job_cards(JC-104, OPEN, est=120000, adv=30000, bal=90000), INSERT job_card_items(BASE_ESTIMATE), UPDATE galla cash_job_advances_in +30000])
    Worker-->>PWA: TTS: "Job card ban gaya! Karthik ki Activa, shaam 6 baje, 300 advance jama."

    Note over Mechanic,D1: STAGE 2 — Mid-Job Spare Parts Addition (2:30 PM, Greasy Hands)
    Mechanic->>PWA: Holds Mic: "Karthik ki Activa mein 280 ka spark plug aur 150 ka brake shoe bhi daal diya"
    PWA->>Worker: POST /api/voice/turn (UPDATE_JOB_CARD)
    Worker->>D1: db.batch([INSERT 2 job_card_items(SPARE_PART), UPDATE job_cards(effective=163000, bal=133000), UPDATE inventory_items(-1 Spark Plug, -1 Brake Shoe)])
    Worker-->>PWA: TTS: "Add kar diya! Ab total 1,630 ho gaya."

    Note over Mechanic,D1: STAGE 3 — Voice Completion & WhatsApp Pickup Notification (5:30 PM)
    Mechanic->>PWA: Holds Mic: "Karthik ki Activa ready ho gayi"
    PWA->>Worker: POST /api/voice/turn (COMPLETE_JOB_CARD)
    Worker->>D1: UPDATE job_cards SET status='READY', ready_marked_at_ms=now
    Worker-->>PWA: TTS: "Karthik ko WhatsApp ready hai — 300 advance kaat ke 1,330 baaki hai."
    Mechanic->>PWA: Taps [Send Pickup WhatsApp] -> Opens wa.me with itemized ₹1,630 summary & ₹1,330 UPI link

    Note over Mechanic,D1: STAGE 4 — Pickup Settlement (6:10 PM)
    Mechanic->>PWA: Holds Mic: "Karthik ne 1,330 UPI kar diya, gaadi de di"
    PWA->>Worker: POST /api/voice/turn (SETTLE_JOB_CARD)
    Worker->>D1: db.batch([INSERT transactions(JOB_CARD_INVOICE, total=163000, adv_adj=30000, upi=133000), INSERT transaction_payments, UPDATE job_cards(status='DELIVERED', bal=0)])
    Worker-->>PWA: TTS: "Done! Karthik ka bill clear aur job card close ho gaya."
```

### 7.5 Flow 5: Snap-to-Khata "Photo + Bolo" Multimodal Fusion + Deterministic Math Mismatch Catch + R2 Proof

```mermaid
sequenceDiagram
    autonumber
    actor Owner as Electrical Shopkeeper
    participant PWA as Client PWA
    participant Worker as Hono Worker
    participant Gemini as Gemini 3 Flash Multimodal
    participant R2 as Cloudflare R2
    participant D1 as Cloudflare D1

    Owner->>PWA: Snaps handwritten parchi ("3x LED 110=330, 2x Holder 40=80, Total=390")
    PWA->>PWA: OffscreenCanvas crops & compresses to 195 KB WebP
    Owner->>PWA: Holds 3s "Bolo" button on preview: "Yeh Verma contractor ka subah ka udhaar hai"
    PWA->>Worker: POST /api/snap/analyze (image + 3s audio + idempotencyKey)
    Worker->>R2: PUT shops/{shopId}/bills/{draftId}.webp
    Worker->>Gemini: Single Multimodal Call (Parchi Image + 3s Audio + Shop Lexicon)
    Gemini-->>Worker: role=CUSTOMER_KACCHA_BILL, party='Verma (Contractor)', mode=UDHAAR, items:[3x110=330, 2x40=80], written_grand_total=390
    Worker->>Worker: auditBillArithmetic(): (3*11000)+(2*4000) = 41000p vs written 39000p -> MISMATCH +2000p (₹20)!
    Worker-->>PWA: 200 OK (SnapAnalysisResult + MathMismatch=₹20 + Amber TTS Warning)
    PWA-->>Owner: Speaks: "Dhyan dein! Parchi pe 390 likha hai, par sahi jor 410 hota hai. 410 save karoon ya 390?"
    PWA-->>Owner: Displays Parchi Photo + Amber Banner + [Save ₹410 (Sahi Jor)] | [Save ₹390 (Parchi Total)]
    Owner->>PWA: Taps [Save ₹410 (Sahi Jor)]
    PWA->>Worker: POST /api/snap/commit-bill (chosenTotalSource='USED_COMPUTED', finalTotalPaise=41000)
    Worker->>D1: db.batch([INSERT transactions(proof_photo_r2_key, handwritten=39000, total=41000, mismatch=2000), INSERT items, UPDATE Verma receivable +41000])
    Worker-->>PWA: Saved ₹410 Udhaar with permanent R2 parchi proof attached!
```

### 7.6 Flow 6: Progressive Inventory — Walk-and-Talk Shelf Audit & Supplier Bill $\to$ Mandatory Owner Verify Stock-In Gate

```mermaid
sequenceDiagram
    autonumber
    actor Suresh as Suresh Kirana
    participant PWA as Client PWA
    participant Worker as Hono Worker
    participant R2 as Cloudflare R2
    participant D1 as Cloudflare D1

    Note over Suresh,D1: Part A — Walk-and-Talk Aisle Onboarding
    Suresh->>PWA: Walks rack & speaks: "Upar shelf pe 20 packet Parle-G 10 wala aur 12 Tata Namak rakha hai"
    PWA->>Worker: POST /api/voice/turn (WALK_TALK_STOCK)
    Worker->>D1: db.batch([UPSERT inventory_items(track_quantity=1, qty=20000m / 12000m), INSERT 2 inventory_movements(WALK_TALK_SET_COUNT)])
    Worker-->>PWA: TTS: "Update ho gaya — Parle-G 20 aur Tata Namak 12 stock mein save hain."

    Note over Suresh,D1: Part B — Distributor Purchase Bill -> Mandatory Owner Verify Gate
    Suresh->>PWA: Snaps distributor printed invoice (6 items)
    PWA->>Worker: POST /api/snap/analyze (image)
    Worker->>R2: PUT shops/{shopId}/stock-in/{stagingId}.webp
    Worker->>D1: INSERT stock_in_staging(status='PENDING_VERIFY', extracted_lines_json) — ZERO inventory mutation yet!
    Worker-->>PWA: Opens "Owner Verify Stock-In" Sheet (6 items, quantities, purchase rates)
    Suresh->>PWA: Notices 1 oil carton short: taps Oil qty 10 -> 9, selects 'UDHAAR', taps [Approve & Add to Stock]
    PWA->>Worker: POST /api/inventory/staging/:id/approve (editedLines, paymentMode='UDHAAR')
    Worker->>D1: db.batch([UPDATE stock_in_staging='APPROVED', UPSERT 6 inventory_items(+qty, last_purchase_price), INSERT 6 inventory_movements(VERIFIED_STOCK_IN), INSERT transactions(SUPPLIER_PURCHASE), UPDATE supplier payable_paise])
    Worker-->>PWA: Stock counts & Supplier Payable updated atomically!
```

### 7.7 Flow 7: Evening Galla (Cash Drawer) Reconciliation & Mismatch Drill-Down

```mermaid
sequenceDiagram
    autonumber
    actor Owner as Shopkeeper (9:30 PM Closing)
    participant PWA as Client PWA
    participant Worker as Hono Worker
    participant D1 as Cloudflare D1

    Owner->>PWA: Counts physical notes in drawer & speaks: "Galla mein 11,050 cash hai, aaj ka hisaab bata"
    PWA->>Worker: POST /api/voice/turn (RECONCILE_GALLA, counted_cash_inr=11050)
    Worker->>D1: Aggregate IST day cash movements (Opening: 0 + CashSales: 1180000 + CashUdhaarIn: 0 + CashJobAdv: 0 - CashExpenses: 35000 - CashSupplierOut: 0)
    Worker->>Worker: Deterministic Expected = 1,145,000p (₹11,450); Variance = 1,105,000 - 1,145,000 = -40,000p (-₹400 SHORT)
    Worker->>D1: UPSERT galla_reconciliations(expected=1145000, actual=1105000, variance=-40000, status='MISMATCH_SHORT')
    Worker-->>PWA: TTS: "Hisaab se 11,450 hona chahiye — 400 rupaye kam hai. Cash entries check karein."
    PWA-->>Owner: Shows Crimson Variance Card (-₹400 Fark) + Today's Cash In/Out Timeline + 1-Tap [+ Kharcha Bhool Gaye?] quick button
```

### 7.8 Flow 8: Offline 4G Drop $\to$ IndexedDB Queue $\to$ Reconnect Auto-Flush with Idempotency Deduplication

```mermaid
sequenceDiagram
    autonumber
    actor Owner as Shopkeeper
    participant PWA as Client PWA + SyncCoordinator
    participant IDB as Dexie.js (IndexedDB)
    participant Worker as Hono Worker
    participant D1 as Cloudflare D1

    Note over Owner,IDB: 4G Tower Drops (navigator.onLine === false)
    Owner->>PWA: Records voice bill ("Manju 285 cash")
    PWA->>IDB: Insert outboundQueue { idempotencyKey: "01JEC9A...", opType: "VOICE_TURN", audioBlob, status: "PENDING" }
    PWA-->>Owner: Plays crisp "Queued" chime + shows Amber Pill: "1 bill network aate hi save hoga"
    Note over PWA,D1: 90 Seconds Later — 4G Restores (online event / SW BackgroundSync)
    PWA->>IDB: Acquire navigator.locks('bk-queue-flush') & fetch oldest PENDING item
    PWA->>Worker: POST /api/voice/turn (Idempotency-Key: 01JEC9A..., X-Offline-Queued: 1)
    Worker->>D1: Commit transaction (idempotency_key='01JEC9A...')
    Note over PWA,Worker: TCP socket resets mid-response before client receives 200 OK!
    PWA->>PWA: Backoff 1.5s -> Retries POST /api/voice/turn with SAME Idempotency-Key: 01JEC9A...
    Worker->>D1: SELECT FROM voice_turns WHERE shop_id=? AND idempotency_key='01JEC9A...' -> Hit!
    Worker-->>PWA: 200 OK { deduplicated: true, committedTransaction } (Zero duplicate ledger entry!)
    PWA->>IDB: Delete "01JEC9A..." (purging local audioBlob) + refresh Dexie readCache
    PWA-->>Owner: Amber pill turns Emerald for 3s: "1 queued bill save ho gaya (₹285)"
```

---

## Section 8: UI/UX Design System, Screen Architecture & Frontend State Machines

### 8.1 "Tactile Daylight Counter" Design Tokens & Tailwind v4 Config

Engineered for **direct overhead Indian sunlight ($> 10,000\text{ lux}$)**, dusty fingers, and $360 \times 800$ Android IPS screens, BoloKhata uses a warm, high-contrast ledger aesthetic inspired by classic Indian bahi-khata paper paired with bold, zero-clutter financial badges. All foreground/background pairs for rupee amounts and status badges meet **WCAG AAA ($\ge 7.2:1$)**.

* **Multi-Script Typography & Anti-Clipping Rules:**
  - **Numerals & Latin:** `'Inter Variable'`, `'Plus Jakarta Sans'`, system-ui with mandatory `font-variant-numeric: tabular-nums lining-nums` on every rupee amount so columns never jitter.
  - **Indic Scripts:** `'Noto Sans Devanagari'` (Hindi/Marathi), `'Noto Sans Kannada'`, `'Noto Sans Tamil'`, `'Noto Sans Gujarati'`.
  - **Vertical Matra Protection:** Budget Android WebViews clip Devanagari *matras* (`ी`, `ै`, `ु`) and Kannada/Tamil *ottaksharas* when Tailwind's default `leading-tight` ($1.25$) is applied. Every text class in BoloKhata enforces $\text{line-height} \ge 1.45$ and $\text{padding-block} \ge 2\text{px}$ on badges and buttons.

```css
/* src/client/styles/theme.css — Tailwind CSS v4 @theme Configuration */
@import "tailwindcss";

@theme {
  /* Surface & Ink Palette ("Tactile Daylight Counter") */
  --color-canvas: #F6F4EE;          /* Warm Bahi-Paper Off-White (reduces sunlight glare) */
  --color-surface: #FFFFFF;         /* Crisp Receipt Card White */
  --color-surface-subtle: #EFECE4;  /* Inactive Chip / Divider Tint */
  --color-ink-primary: #111618;     /* Deep Carbon Ink (16.8:1 contrast on white) */
  --color-ink-secondary: #3D474D;   /* High-legibility metadata (9.3:1 contrast) */
  --color-border-strong: #C9C4B8;   /* Visible card borders on low-gamma Android panels */

  /* Unmistakable Semantic Financial Colors (WCAG AAA Badges) */
  --color-emerald-solid: #066E43;   /* Paid / Cash / UPI / Job Ready / Matched */
  --color-emerald-tint: #E3F7ED;
  --color-emerald-ink: #044B2D;     /* 9.6:1 contrast on emerald-tint */

  --color-amber-solid: #B85600;     /* Udhaar / Pending Verify / Queued Offline */
  --color-amber-tint: #FFF2E0;
  --color-amber-ink: #7A3700;       /* 8.1:1 contrast on amber-tint */

  --color-crimson-solid: #B91C1C;   /* Overdue / Math Mismatch / Galla Short / Undo */
  --color-crimson-tint: #FEECEC;
  --color-crimson-ink: #7F1D1D;     /* 8.8:1 contrast on crimson-tint */

  --color-orb-primary: #0A5C36;     /* Signature BoloKhata Voice Orb Deep Emerald */
  --color-orb-listening: #D9480F;   /* Active Recording Warm Vermilion Pulse */

  /* Multi-Script Font Stack */
  --font-sans: "Inter Variable", "Noto Sans Devanagari", "Noto Sans Kannada",
               "Noto Sans Tamil", "Noto Sans Gujarati", system-ui, sans-serif;

  /* Daylight Financial Typography Scale */
  --text-amount-hero: 1.875rem;     /* 30px / 700 bold — Card & Galla Totals */
  --text-amount-card: 1.375rem;     /* 22px / 700 bold — Ledger Row Amounts */
  --text-body-shop: 1.0625rem;      /* 17px / 500 — Default readable body */
  --text-chip-action: 1.125rem;     /* 18px / 600 — Clarification & WhatsApp buttons */

  /* Ergonomic Touch & Elevation Tokens */
  --spacing-tap-min: 3rem;          /* 48px minimum interactive tap target */
  --spacing-orb: 4.25rem;           /* 68px primary thumb Voice Orb */
  --spacing-cam-btn: 3.375rem;      /* 54px secondary Camera trigger */
  --radius-card: 0.875rem;          /* 14px clean utilitarian corners */
  --shadow-card: 0 1px 3px rgba(17, 22, 24, 0.08), 0 0 0 1px #D5D0C5;
  --shadow-dock: 0 -4px 20px rgba(17, 22, 24, 0.12);
}

.tabular-inr {
  font-variant-numeric: tabular-nums lining-nums;
  letter-spacing: -0.015em;
}
```

### 8.2 Information Architecture & Progressive Vertical Adaptation

During Step 2 spoken onboarding, `shops.primary_vertical_mode` configures the 4-slot bottom navigation bar automatically so neither persona sees irrelevant ERP clutter:

* **Service Trades (`MECHANIC_GARAGE`, `TAILOR_BOUTIQUE`, `ELECTRONICS_MOBILE_REPAIR`, `DRY_CLEAN_OPTICAL_SERVICE`):**  
  `[ 🏠 Aaj (Home) ]  |  [ 🔧 Kaam (Job Cards) ]  |  [ 📒 Khata (Udhaar) ]  |  [ 🗄️ Galla & Stock ]`
* **Retail & Wholesale Trades (`KIRANA_GROCERY`, `HARDWARE_ELECTRICAL`, `MEDICAL_CHEMIST`, `GARMENTS_FOOTWEAR`, `WHOLESALE_TRADER`, `GENERAL_RETAIL`):**  
  `[ 🏠 Aaj (Home) ]  |  [ 📦 Maal (Stock) ]  |  [ 📒 Khata (Udhaar) ]  |  [ 🗄️ Galla & Hisaab ]`

**Screen-by-Screen Wireframe Blueprint ($360 \times 800$ Viewport):**

```text
+--------------------------------------------------+
| [BoloKhata] Ramesh Bike Point   [🟢 Online] [⚙️] | <- 48px Header (Amber pill if Offline Queued)
+--------------------------------------------------+
| +--------------+ +--------------+ +------------+ |
| | AAJ GALA+UPI | | LENA UDHAAR  | | OPEN KAAM  | | <- Max 3 Glanceable Top KPI Tiles (76px)
| | ₹16,900      | | ₹4,850       | | 5 (2 Ready)| |    (Retail swaps tile 3 -> "Low Stock: 3")
| +--------------+ +--------------+ +------------+ |
+--------------------------------------------------+
| [⚠️ 1 Supplier Bill Verify Karein ->]            | <- Conditional Staging Banner (only if >0)
|                                                  |
| TODAY'S STREAM (Bikri, Udhaar, Kaam, Kharcha)    |
| +----------------------------------------------+ |
| | Sharma Ji               ₹450                 | | <- High-Contrast Paper Card
| | 2x PVC Pipe, 1x Valve   [₹200 UPI][₹250 UDH] | |    with 1-Tap WhatsApp & QR trigger
| | 📷 Parchi  [📱 WhatsApp Bill]  [🔳 ₹250 QR]  | |
| +----------------------------------------------+ |
| +----------------------------------------------+ |
| | 🔧 JC-104 • Karthik (Activa KA-01)   [READY] | |
| | Bal: ₹1,330 (Adv ₹300)  [📲 Pickup WhatsApp] | |
| +----------------------------------------------+ |
|                                                  |
+--------------------------------------------------+
| [↩️ Undo ₹450 Bill (7s)]          [✏️ Sudharo]   | <- Ephemeral 10s Undo Bar (slides above dock)
+--------------------------------------------------+
|      [📷 Parchi]    (( 🎙️ BOLO ))               | <- Thumb-Zone Persistent Action Dock (Bottom 35%)
|       (54x54px)       (68x68px)                  |    Hold-to-Talk OR Tap-to-Talk auto-supported
|  🏠 Aaj    🔧 Kaam     📒 Khata    🗄️ Galla     | <- 56px Bottom Tab Bar (>=48px tap targets)
+--------------------------------------------------+
```

**Additional Dedicated Screens & Bottom Sheets:**
1. **Onboarding Flow (4 Full-Height Cards):** (a) In-App Browser Rescue Card (only if WebView detected), (b) Language Tile Grid + 3-Bullet DPDP Consent + `[Bina Login Try Karein]` / `[Phone OTP]`, (c) Single Glowing Mic Spoken Shop Setup + 1-Tap Camera UPI Standee Scanner, (d) Guided First Magic Prompt overlay on Home Screen + post-commit PWA Install Sheet.
2. **Kaam (Job Cards) Tab:** Filter pills (`Sab` | `Open` | `Ready` | `Aaj Dena Hai`), each card displaying Vehicle/Garment title, thumbnail of intake photo, promised pickup badge, running parts list, `[+ Part Bolo]` mic shortcut, and 1-tap stage action (`[Ready Karein]` $\to$ `[Pickup WhatsApp]` $\to$ `[Bill Clear Karein]`).
3. **Udhaar Party Detail Screen:** Header showing `Raju (Plumber)` + locality tag + net `Lena ₹550` badge + `[📲 Polite WhatsApp Reminder]` (with editable regional preview box before opening `wa.me`), chronological statement with inline cropped R2 parchi thumbnails, and bottom `[🎙️ Raju Ka Hisaab Bolo]` scoped voice button.
4. **Snap-to-Khata Review & Math-Mismatch Bottom Sheet:** Split top cropped parchi zoomable image + bottom editable item table. Whenever `mathMismatchPaise !== 0`, renders a high-visibility Amber/Crimson alert banner (`"Parchi Total: ₹390 vs Sahi Jor: ₹410"`) with two $56\text{px}$ decision buttons (`[Save ₹410 (Sahi Jor)]` / `[Save ₹390 (Parchi Total)]`).
5. **Maal (Inventory) & Owner Verify Stock-In Sheet:** Top `[🎙️ Walk & Talk Shelf Count]` launcher + Low-Stock filter + `[Duplicate Merge]` drawer; tapping a pending supplier invoice opens the **Owner Verify Stock-In Sheet** with $+/-$ stepper buttons on each quantity and `[✅ Approve & Add to Stock]`.
6. **Galla & CA Reports Tab:** Live cash-drawer formula breakdown (`Opening + Cash Bikri + Cash Udhaar In - Cash Kharcha = Expected Galla`), `[🎙️ Galla Cash Gin Ke Bolo]` button, `[🎙️ Aaj Ka Hisaab Suno]` audio briefing trigger, and 1-tap client-side `[📄 CA Export (Excel / CSV / PDF)]` generator.
7. **Settings & DPDP Privacy Center:** GST/Non-GST toggle, Shop UPI ID & QR preview, Job Cards / Inventory module toggles, Language preference, `[📥 Sara Data Download Karein (JSON/CSV)]`, and `[🗑️ Dukaan Account Hamesha Ke Liye Delete Karein]`.

### 8.3 Explicit Frontend State Machines & Audio/Haptic Choreography

```typescript
// src/client/state/voiceOrbMachine.ts
export type VoiceOrbState =
  | { phase: 'IDLE' }
  | { phase: 'LISTENING'; startedAtMs: number; rmsDb: number; silenceElapsedMs: number; mode: 'HOLD' | 'TAP_TOGGLE' }
  | { phase: 'THINKING'; idempotencyKey: string; uploadedDurationMs: number }
  | { phase: 'SPEAKING'; turnId: string; spokenText: string; audioSource: 'BUFFER' | 'WEBSPEECH' }
  | { phase: 'CLARIFICATION_CHIPS'; turnId: string; question: string; chips: [ClarificationChip, ClarificationChip] }
  | { phase: 'UNDO_COUNTDOWN_10S'; entityType: 'TRANSACTION' | 'JOB_CARD' | 'EXPENSE'; entityId: string; remainingMs: number }
  | { phase: 'VERIFY_STAGING'; stagingId: string; mismatchPaise: number }
  | { phase: 'OFFLINE_QUEUED'; idempotencyKey: string; pendingCount: number };

export type VoiceOrbEvent =
  | { type: 'POINTER_DOWN'; nowMs: number }
  | { type: 'POINTER_UP'; nowMs: number }
  | { type: 'RMS_TICK'; rmsDb: number; speechDetected: boolean; deltaMs: number }
  | { type: 'SILENCE_AUTO_STOP' }
  | { type: 'ACCIDENTAL_SHORT_TAP' } // < 400ms in HOLD mode -> abort cleanly
  | { type: 'QUEUED_OFFLINE'; idempotencyKey: string; pendingCount: number }
  | { type: 'API_RESOLVED'; response: VoiceTurnResponseDto }
  | { type: 'TTS_ENDED' }
  | { type: 'CHIP_SELECTED'; chip: ClarificationChip }
  | { type: 'UNDO_TAPPED' }
  | { type: 'COUNTDOWN_EXPIRED' }
  | { type: 'DISMISS' };
```

**Multi-Sensory Choreography Matrix (Visual + Synthesized Earcon + Haptics):**

| State | Visual Motion ($60\text{fps}$ CSS Transform/Opacity Only) | Web Audio Earcon (`AudioContext` Oscillator) | Haptic (`navigator.vibrate`) |
| :--- | :--- | :--- | :--- |
| `LISTENING` | Orb turns Vermilion (`#D9480F`); concentric ring scales $1.0 \to 1.45$ proportional to live RMS dB | Crisp ascending two-tone marimba ($440\text{Hz} \to 587\text{Hz}$, $55\text{ms}$) | `vibrate(25)` |
| `THINKING` | Indeterminate emerald orbital spinner + transcript shimmer pill | Soft subtle tick ($320\text{Hz}$, $25\text{ms}$) on upload start | `vibrate(15)` |
| `SPEAKING` (Committed) | Emerald card slides up with bold tabular `₹` amount; orb pulses gently with speech envelope | Warm major triad chord ($523\text{Hz} + 659\text{Hz}$, $90\text{ms}$) before TTS | `vibrate([30, 40, 50])` |
| `CLARIFICATION_CHIPS` | Amber sheet lifts 2 oversized $56\text{px}$ thumb chips above Mic Orb (Mic stays hot for voice reply) | Gentle questioning double-chime ($493\text{Hz} \to 554\text{Hz}$, $80\text{ms}$) | `vibrate([40, 60, 40])` |
| `UNDO_COUNTDOWN_10S` | Linear $10\text{s}$ progress bar drains right-to-left under committed card | None (silent countdown; reverse swoosh if Undo tapped) | `vibrate(60)` on Undo tap |
| `VERIFY_STAGING` | Split photo + amber mismatch highlight (`scale 1.02` attention pulse) | Distinct alert double-beep ($660\text{Hz} \to 520\text{Hz}$, $110\text{ms}$) | `vibrate([60, 50, 80])` |
| `OFFLINE_QUEUED` | Persistent top & dock Amber Pill (`"Queued — Network aate hi save hoga"`) | Soft wooden knock ($280\text{Hz}$, $60\text{ms}$) confirming local save | `vibrate([25, 35, 25])` |

**Camera / "Photo + Bolo" & Offline Sync State Machines:**
- `CameraComposerState`: `'IDLE' -> 'CAMERA_ACTIVE' -> 'PHOTO_CAPTURED_HOLD_MIC_READY' -> 'RECORDING_3S_CONTEXT' -> 'COMPRESSING_IMAGE' -> 'UPLOADING_MULTIMODAL' -> ('MATH_MISMATCH_SHEET' | 'STOCK_IN_VERIFY_SHEET' | 'COMMITTED')`.
- `OfflineSyncBannerState`: `'ONLINE_IDLE' -> 'OFFLINE_STANDBY' -> 'OFFLINE_ITEMS_QUEUED' -> 'ONLINE_FLUSHING_FIFO' -> ('SYNC_COMPLETE_TOAST' | 'SYNC_NEEDS_REVIEW_BADGE')`.

### 8.4 Browser Audio, Silence Gate & $< 300\text{ KB}$ Camera Compression Code Patterns

```typescript
// src/client/adapters/media/webAudioAndCamera.ts

// 1. SYNCHRONOUS iOS SAFARI & ANDROID CHROME AUDIOCONTEXT UNLOCK
// Must be invoked synchronously inside pointerdown/click event handler before any await!
let sharedAudioCtx: AudioContext | null = null;

export function unlockSharedAudioContextSync(): AudioContext {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume();
  }
  // Play 1-frame silent buffer to permanently unlock iOS Safari WebKit audio output
  const silentBuf = sharedAudioCtx.createBuffer(1, 1, 22050);
  const src = sharedAudioCtx.createBufferSource();
  src.buffer = silentBuf;
  src.connect(sharedAudioCtx.destination);
  src.start(0);
  return sharedAudioCtx;
}

// 2. CROSS-BROWSER MEDIARECORDER CODEC NEGOTIATION (16kbps Voice Optimized)
const PREFERRED_AUDIO_MIMES = [
  'audio/webm;codecs=opus', // Android Chrome, Desktop Chrome/Edge/Firefox
  'audio/mp4;codecs=mp4a.40.2', // iOS Safari 16.4+
  'audio/mp4',
  'audio/ogg;codecs=opus',
];

export function negotiateVoiceMimeType(): string {
  for (const mime of PREFERRED_AUDIO_MIMES) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return ''; // Let browser pick default
}

// 3. LIVE RMS DECIBEL RING + SNR ESTIMATOR + 1.8s MID-SENTENCE PAUSE GRACE BUFFER
export function computeRmsDecibels(timeDomainFloat32: Float32Array): number {
  let sumSquares = 0;
  for (let i = 0; i < timeDomainFloat32.length; i++) {
    sumSquares += timeDomainFloat32[i] * timeDomainFloat32[i];
  }
  const rms = Math.sqrt(sumSquares / timeDomainFloat32.length);
  return Math.max(-70, 20 * Math.log10(Math.max(rms, 1e-4)));
}
// Silence Rule: Once speech crosses (noiseFloorDb + 9dB), start tracking trailing silence;
// auto-stop in Tap-to-Talk mode ONLY after 1,800ms of continuous sub-threshold silence.
// Accidental Tap Rule: Discard recording if total duration < 400ms.

// 4. CLIENT CANVAS PARCHI / JOB PHOTO COMPRESSOR (STRICTLY < 300 KB)
export async function compressShopPhotoUnder300KB(file: File | Blob): Promise<{ blob: Blob; mimeType: string }> {
  const bitmap = await createImageBitmap(file);
  const maxDim = 1440;
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');

  // Slight contrast boost (+8%) sharpens faint blue ballpoint ink on lined kaccha paper
  ctx.filter = 'contrast(1.08)';
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const tryEncode = (type: string, quality: number) =>
    new Promise<Blob | null>((res) => canvas.toBlob((b) => res(b), type, quality));

  for (const mimeType of ['image/webp', 'image/jpeg']) {
    for (const quality of [0.78, 0.66, 0.54]) {
      const encoded = await tryEncode(mimeType, quality);
      if (encoded && encoded.size > 0 && encoded.size <= 295_000) {
        return { blob: encoded, mimeType };
      }
    }
  }
  const fallback = await tryEncode('image/jpeg', 0.45);
  if (!fallback) throw new Error('Image compression failed');
  return { blob: fallback, mimeType: 'image/jpeg' };
}
```

---

## Section 9: Security, Privacy & India DPDP Act Compliance LLD

Prepared ahead of India's **Digital Personal Data Protection (DPDP) Act & May 13, 2027 Rules enforcement** and designed to eliminate informal merchant tax/surveillance anxiety:

1. **Standalone Regional DPDP Consent Logging (`dpdp_consents`):**
   - Before unlocking the microphone or camera in Step 1, BoloKhata renders an itemized, plain-language notice in the user's selected script (`hi-IN`, `kn-IN`, `ta-IN`, `mr-IN`, `gu-IN`, `en-IN`) covering: (a) push-to-talk ephemeral voice processing with immediate raw-audio deletion, (b) camera OCR processing for snapped bills/stock, and (c) 1-tap Data Principal download & erasure rights.
   - `POST /api/onboarding/consent` records `notice_version`, `notice_locale`, the `SHA-256` hash of the exact localized notice string shown to the user, and timestamp in `dpdp_consents`.
2. **Ephemeral Raw Voice Lifecycle (Zero Persistent Audio Storage):**
   - Raw audio uploaded to `/api/voice/turn` or `/api/snap/analyze` is parsed into a Worker V8 memory `ArrayBuffer`, passed over TLS 1.3 to Gemini 3 Flash / Sarvam Saaras (configured with zero data-logging API tiers), and explicitly dereferenced inside a `try { ... } finally { audioBytes = null; }` block. Raw audio is **never** written to Cloudflare R2, D1, Worker Logs, or Sentry breadcrumbs.
3. **Session Security & Tenant Isolation:**
   - Authentication uses an HTTP-only cookie `__Host-bk_sess` (`HttpOnly; Secure; Path=/; SameSite=Lax; Max-Age=7776000` — 90-day rolling expiry so merchants aren't logged out mid-rush). Only `SHA-256(rawSessionSecret)` is stored in `users_sessions.token_sha256`.
   - Every single D1 `SELECT`, `UPDATE`, and `DELETE` statement includes `WHERE shop_id = ?1` bound from `c.get('auth').shop.id`—never trusting client-supplied `shopId` parameters.
   - R2 bucket `bolokhata-media-prod` blocks all public access; `/api/media/shops/:shopId/*` asserts `params.shopId === auth.shop.id` in constant time before streaming bytes.
4. **Prompt-Injection & Untrusted OCR Defense:**
   - Handwritten parchi text, supplier invoices, and spoken party names are treated as untrusted user input. In multimodal prompts, extracted OCR or external strings are wrapped inside `<untrusted_shop_document>...</untrusted_shop_document>` tags with explicit system-instruction guards forbidding tool/role overrides.
   - All LLM outputs are validated through `Zod` against `VOICE_EXTRACTION_JSON_SCHEMA` / `SNAP_EXTRACTION_JSON_SCHEMA`, and all D1 persistence uses strictly parameterized prepared statements (`env.DB.prepare('...').bind(...)`)—preventing both prompt-driven schema corruption and SQL injection.
5. **1-Tap Data Portability (`GET /api/privacy/export`) & Cascading Right to Erasure (`POST /api/privacy/erase`):**
   - **Export:** Streams a complete JSON bundle (plus client-convertible CSV sheets) containing `shop`, `parties`, `transactions`, `job_cards`, `inventory`, `expenses`, `galla_reconciliations`, and downloadable URLs for every R2 bill/job photo.
   - **Erasure:** Requires explicit confirmation (`{ confirmText: "DELETE" }`), deletes all R2 objects under `shops/${shopId}/` in paginated batches, executes `DELETE FROM shops WHERE id = ?1` (triggering `ON DELETE CASCADE` across all 15 child tables), writes a single zero-PII cryptographic tombstone `INSERT INTO audit_logs (id, shop_id, action_type, entity_type, entity_id, created_at_ms)` containing `SHA-256(shopId)` for statutory audit proof, clears `__Host-bk_sess`, and instructs the client to run `Dexie.delete('bolokhata_pwa_v1')` + clear Workbox caches.

---

## Section 10: Complete Repository Structure, DevOps & Unit Economics

### 10.1 Exhaustive Repository File Tree

```text
bolokhata/
├── package.json                                  # Monorepo scripts, React 19, Hono v4, Dexie, Zod, Vite, Vitest
├── tsconfig.json                                 # Base strict TypeScript config
├── tsconfig.client.json                          # Browser DOM + WebWorker types for src/client
├── tsconfig.worker.json                          # Cloudflare Workers (@cloudflare/workers-types) for src/worker
├── vite.config.ts                                # Vite + @cloudflare/vite-plugin + Tailwind v4 + Workbox PWA
├── wrangler.jsonc                                # Cloudflare Workers, Static Assets, D1, R2, Turnstile bindings
├── .dev.vars.example                             # Template for local Worker secrets (AI Studio, GCP, Sarvam, MSG91)
├── .github/
│   └── workflows/
│       └── ci-deploy.yml                         # Lint, Typecheck, Golden Voice/OCR Eval Gate, D1 Migrate & Deploy
├── migrations/
│   └── 0001_initial_schema.sql                   # Complete 17-table D1 SQLite DDL & composite indexes
├── public/
│   ├── manifest.webmanifest                      # Regional PWA manifest (standalone, portrait, icons)
│   ├── icons/
│   │   ├── icon-192.png                          # High-contrast BoloKhata Mic+Ledger Android icon
│   │   ├── icon-512-maskable.png                 # Maskable adaptive launcher icon
│   │   └── apple-touch-icon.png                  # iOS Safari Home Screen icon
│   └── fonts/
│       └── inter-latin-tabular.woff2             # Self-hosted variable tabular numerals (<24KB)
├── src/
│   ├── shared/
│   │   ├── contracts.ts                          # Zod schemas & shared TypeScript DTOs across Client & Worker
│   │   ├── ulid.ts                               # Monotonic ULID generator (zero external deps)
│   │   ├── istDate.ts                            # Asia/Kolkata business-date & promised-time math
│   │   ├── currency.ts                           # Integer paise <-> ₹ formatting & half-even GST rounding
│   │   └── whatsappTemplates.ts                  # Culturally polite regional bill, pickup & udhaar reminder builders
│   ├── client/
│   │   ├── index.html                            # Root HTML shell with critical daylight CSS variables
│   │   ├── main.tsx                              # React 19 root mount, SW registration & foreground sync hooks
│   │   ├── sw.ts                                 # Workbox injectManifest Service Worker + BackgroundSync listener
│   │   ├── styles/
│   │   │   └── theme.css                         # Tailwind v4 @theme tokens ('Tactile Daylight Counter')
│   │   ├── adapters/
│   │   │   ├── interfaces.ts                     # IAudioRecorder, ICameraBridge, ILocalStore, IPrintBridge, IShareBridge
│   │   │   ├── PlatformProvider.tsx              # React Context DI container (Phase 1.5 Capacitor seam)
│   │   │   ├── media/
│   │   │   │   ├── webAudioRecorder.ts           # AudioContext unlock, codec negotiation, RMS ring, 1.8s silence gate
│   │   │   │   ├── webCameraBridge.ts            # Camera capture, <300KB WebP/JPEG compressor, UPI standee QR parser
│   │   │   │   └── earconsAndHaptics.ts          # Web Audio oscillator chimes & navigator.vibrate choreography
│   │   │   ├── storage/
│   │   │   │   ├── dexieSchema.ts                # BoloKhataDexieDB readCache + outboundQueue schema
│   │   │   │   └── outboundSyncCoordinator.ts    # Lock-guarded FIFO uploader, exponential backoff & deduplication
│   │   │   └── output/
│   │   │       ├── browserPrintAdapter.ts        # A4 & 80mm thermal CSS @media print + dynamic UPI QR SVG
│   │   │       ├── whatsappShareAdapter.ts       # wa.me deep-link builder & Web Share API bridge
│   │   │       └── caExportBuilder.ts            # Client-side CSV, XLSX (SheetJS) & PDF Sale/Purchase/GST generator
│   │   ├── state/
│   │   │   ├── appStore.ts                       # Lightweight Zustand/useSyncExternalStore reactive Dexie selectors
│   │   │   ├── voiceOrbMachine.ts                # Deterministic Voice Orb & 10s Undo state machine
│   │   │   └── snapComposerMachine.ts            # "Photo + Bolo" & Math Mismatch state machine
│   │   ├── utils/
│   │   │   └── inAppBrowserDetector.ts           # WhatsApp/Instagram/FB WebView detector + Chrome/Safari escape URI
│   │   └── components/
│   │       ├── layout/
│   │       │   ├── AppShell.tsx                  # Header, Offline Sync Pill, 3 KPI Tiles, Vertical Bottom Nav
│   │       │   └── VoiceCameraDock.tsx           # Persistent bottom 68px Voice Orb + 54px Camera trigger + RMS ring
│   │       ├── onboarding/
│   │       │   ├── InAppBrowserRescue.tsx        # Regional 1-tap Open in Chrome/Safari screen
│   │       │   ├── AuthAndConsentScreen.tsx      # Guest Sandbox / Phone WebOTP + 3-bullet DPDP consent
│   │       │   ├── SpokenShopSetupScreen.tsx     # 15s voice shop/trade setup + Camera Shop QR scanner
│   │       │   └── DeferredPwaInstallBanner.tsx  # Post-first-bill Android prompt + iOS 2-step animation
│   │       ├── voice/
│   │       │   ├── ClarificationSheet.tsx        # 2-chip giant thumb disambiguation card
│   │       │   └── UndoCountdownBar.tsx          # 10-second animated Undo / Sudharo bar
│   │       ├── ledger/
│   │       │   ├── HomeStreamScreen.tsx          # Today's unified feed + First Magic Moment starter prompts
│   │       │   ├── TransactionCard.tsx           # High-contrast split badge card + Dynamic UPI QR modal
│   │       │   └── ManualEntrySheet.tsx          # Tap-to-edit / manual fallback form
│   │       ├── khata/
│   │       │   ├── KhataListScreen.tsx           # Lena/Dena filters, Due Today strip, duplicate-tag badges
│   │       │   └── PartyDetailScreen.tsx         # Statement timeline, parchi proof viewer, polite WhatsApp sheet
│   │       ├── jobs/
│   │       │   ├── JobCardsScreen.tsx            # 4-stage service pipeline list (Open / Ready / Due Today)
│   │       │   └── JobCardDetailSheet.tsx        # Intake photo, mid-job parts list, Ready & Settle actions
│   │       ├── snap/
│   │       │   ├── PhotoPlusBoloModal.tsx        # Camera viewfinder + 3-second voice context hold button
│   │       │   └── MathMismatchReviewSheet.tsx   # Cropped parchi + Amber discrepancy banner + 2-choice commit
│   │       ├── inventory/
│   │       │   ├── InventoryScreen.tsx           # Progressive catalog, Walk-and-Talk launcher, SKU merge modal
│   │       │   └── VerifyStockInSheet.tsx        # Mandatory Owner Verification Gate for supplier invoices
│   │       ├── galla/
│   │       │   └── GallaAndReportsScreen.tsx     # Evening cash reconciliation, mismatch drill-down & CA export
│   │       └── settings/
│   │           └── SettingsPrivacyScreen.tsx     # GST toggle, UPI ID, 1-tap DPDP Export & Cascading Delete
│   └── worker/
│       ├── index.ts                              # Cloudflare Worker entrypoint exporting Hono fetch handler
│       ├── env.ts                                # Typed Env bindings (DB, MEDIA_BUCKET, secrets, feature flags)
│       ├── middleware/
│       │   ├── requestContext.ts                 # ULID request ID, timing & structured JSON logger
│       │   ├── securityHeaders.ts                # HSTS, CSP, nosniff & Origin/Sec-Fetch-Site CSRF guard
│       │   ├── sessionAuth.ts                    # __Host-bk_sess SHA-256 D1 resolver
│       │   ├── turnstile.ts                      # Cloudflare Turnstile siteverify validator
│       │   └── quotaGuard.ts                     # Monthly usage_quotas gate & sliding-window OTP rate limiter
│       ├── ai/
│       │   ├── interfaces.ts                     # IMultimodalExtractor, IAsrProvider, ITtsProvider, IOtpProvider
│       │   ├── schemas.ts                        # Strict Structured Output JSON Schemas for Voice & Snap
│       │   ├── contextBuilder.ts                 # Compact <1,050-token shop lexicon serializer
│       │   ├── geminiAdapter.ts                  # Gemini 3 Flash audio/image+audio adapter (AI Studio / Vertex)
│       │   ├── sarvamAsrAdapter.ts               # Sarvam AI Saaras v3 adapter with dynamic shop keyterms
│       │   ├── gcpChirpAsrAdapter.ts             # GCP Speech-to-Text v2 (Chirp 2) failover adapter
│       │   └── ttsChain.ts                       # 3-Tier TTS (GCP Chirp 3 HD -> Sarvam Bulbul / Gemini -> WebSpeech)
│       ├── auth/
│       │   └── otpProviders.ts                   # MSG91 WhatsApp + TRAI DLT SMS adapter & Firebase standby adapter
│       ├── domain/
│       │   ├── guardrails.ts                     # Indian number normalizer, Math Auditor, Indic phonetic matcher
│       │   ├── voiceOrchestrator.ts              # Adaptive escalation router, 0.80 gate & transactional committer
│       │   ├── ledgerService.ts                  # Split-payment, GST rounding, party balance & 10s Undo batch SQL
│       │   ├── jobCardService.ts                 # 4-stage lifecycle state transitions & pickup billing
│       │   ├── inventoryService.ts               # Progressive catalog upsert, Stock-In approval & SKU merge
│       │   └── gallaService.ts                   # Deterministic IST Galla formula & variance calculator
│       └── routes/
│           ├── auth.ts                           # /api/auth/*
│           ├── onboarding.ts                     # /api/onboarding/* & /api/bootstrap
│           ├── voice.ts                          # /api/voice/*
│           ├── snap.ts                           # /api/snap/*
│           ├── transactions.ts                   # /api/transactions/*
│           ├── parties.ts                        # /api/parties/*
│           ├── jobCards.ts                       # /api/job-cards/*
│           ├── inventory.ts                      # /api/inventory/*
│           ├── expensesAndGalla.ts               # /api/expenses/*, /api/galla/*, /api/exports/*
│           └── mediaAndPrivacy.ts                # /api/media/* & /api/privacy/*
└── evals/
    ├── golden_voice_manifest.jsonl               # 250 noisy Indian shop utterances (6 locales + code-mix)
    ├── golden_parchi_manifest.jsonl              # 100 handwritten ballpoint parchis & supplier slips (with math traps)
    └── runEvals.ts                               # Automated pre-release accuracy, WER, numeric-match & math gate runner
```

### 10.2 `wrangler.jsonc` & Secrets / Billing Source Matrix

```jsonc
// wrangler.jsonc
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "bolokhata-prod",
  "main": "src/worker/index.ts",
  "compatibility_date": "2026-11-15",
  "compatibility_flags": ["nodejs_compat"],
  "assets": {
    "directory": "./dist/client",
    "binding": "ASSETS",
    "not_found_handling": "single-page-application",
    "run_worker_first": ["/api/*"]
  },
  "observability": {
    "enabled": true,
    "head_sampling_rate": 1.0
  },
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "bolokhata-d1-prod",
      "database_id": "REPLACE_WITH_PROD_D1_UUID",
      "migrations_dir": "migrations"
    }
  ],
  "r2_buckets": [
    {
      "binding": "MEDIA_BUCKET",
      "bucket_name": "bolokhata-media-prod"
    }
  ],
  "vars": {
    "APP_ENV": "production",
    "APP_ORIGIN": "https://bolokhata.in",
    "DEFAULT_VOICE_PIPELINE": "HYBRID_ESCALATION",
    "OTP_PRIMARY_PROVIDER": "MSG91",
    "GCP_REGION": "asia-south1",
    "FREE_MONTHLY_VOICE_LIMIT": "200",
    "FREE_MONTHLY_SNAP_LIMIT": "50"
  },
  "env": {
    "staging": {
      "name": "bolokhata-staging",
      "vars": {
        "APP_ENV": "staging",
        "APP_ORIGIN": "https://staging.bolokhata.in"
      },
      "d1_databases": [
        {
          "binding": "DB",
          "database_name": "bolokhata-d1-staging",
          "database_id": "REPLACE_WITH_STAGING_D1_UUID",
          "migrations_dir": "migrations"
        }
      ],
      "r2_buckets": [
        {
          "binding": "MEDIA_BUCKET",
          "bucket_name": "bolokhata-media-staging"
        }
      ]
    }
  }
}
```

**`.dev.vars.example` & Billing Pool Separation Matrix:**

| Secret Name | Billing / Credit Pool | Service Consumed | Production Restriction & Hygiene |
| :--- | :--- | :--- | :--- |
| `SESSION_HMAC_SECRET` | Internal (Zero Cost) | 256-bit random hex for cookie/IP hashing | Rotate via dual-key array if ever compromised. |
| `TURNSTILE_SECRET_KEY` | **Cloudflare Free Tier** (Unlimited) | Bot & OTP abuse verification | Scoped strictly to `bolokhata.in` hostname. |
| `GEMINI_API_KEY` | **Google AI Studio / Vertex GCP Credits** | Gemini 3 Flash (Primary Voice, Snap-to-Khata, Tier-2 TTS) | Switchable to `GCP_VERTEX_SERVICE_ACCOUNT_JSON` to draw directly from GCP Free Trial credits first, then paid AI Studio tier. |
| `GCP_SPEECH_SERVICE_ACCOUNT_JSON` | **GCP Always-Free Quota + GCP Trial Credits** | Cloud TTS (`Chirp 3: HD` $1\text{M}$ free chars/mo) + Cloud STT v2 (`Chirp 2` $60$ free min/mo + credits) | IAM Service Account restricted strictly to Speech & TTS APIs only. |
| `SARVAM_API_KEY` | **Sarvam AI Pay-As-You-Go (INR)** | Saaras v3 Indic ASR escalation ($\approx 15\%$ noisy turns) + Bulbul v2 TTS failover | Server-only secret; capped by `usage_quotas` middleware. |
| `MSG91_AUTH_KEY` + `MSG91_DLT_TEMPLATE_ID` | **MSG91 India Prepaid Wallet (INR)** | WhatsApp Utility OTP + TRAI DLT SMS fallback | Protected by Turnstile + 3 OTP/$15\text{m}$ D1 sliding window. |

### 10.3 Deployment & CI/CD Runbook

1. **One-Time Cloud Provisioning:**
   ```bash
   npx wrangler d1 create bolokhata-d1-prod --location=apac
   npx wrangler r2 bucket create bolokhata-media-prod --location=apac
   npx wrangler d1 migrations apply bolokhata-d1-prod --remote
   npx wrangler secret put SESSION_HMAC_SECRET
   npx wrangler secret put TURNSTILE_SECRET_KEY
   npx wrangler secret put GEMINI_API_KEY
   npx wrangler secret put GCP_SPEECH_SERVICE_ACCOUNT_JSON
   npx wrangler secret put SARVAM_API_KEY
   npx wrangler secret put MSG91_AUTH_KEY
   ```
2. **Local Full-Stack Development (`Zero Cloud Dependency Option`):**
   ```bash
   cp .dev.vars.example .dev.vars
   npx wrangler d1 migrations apply bolokhata-d1-prod --local
   npm run dev   # Runs Vite + Miniflare local Worker + local SQLite D1 + local R2 simulator on https://localhost:5173
   ```
3. **GitHub Actions CI/CD Gate (`.github/workflows/ci-deploy.yml`):**
   - **Step 1:** `npm ci && npm run typecheck && npm run lint`
   - **Step 2:** `npm run test:unit` (Vitest testing `guardrails.ts` Indian numbers, Math Auditor, Indic phonetic disambiguation, Galla arithmetic, and D1 batch SQL via `@cloudflare/vitest-pool-workers`).
   - **Step 3 (Prompt/Schema Change Gate):** Runs `npm run eval:golden` against the golden smoke subset; blocks merge if **Silent Wrong-Amount Rate $> 0\%$** or **Math Mismatch Recall $< 100\%$**.
   - **Step 4:** Applies remote D1 migrations (`wrangler d1 migrations apply --remote`) and deploys atomic Worker + Static Assets bundle (`wrangler deploy`).

### 10.4 Worked Phase 1 Monthly Unit Economics (100 / 1,000 / 10,000 Active Shops)

**Workload Baseline per Active Shop / Month:** $\approx 25$ voice turns/day $\times 26$ active shop days $= 650\text{–}750$ voice turns/month ($\approx 75\text{ min}$ audio), **50 Snap-to-Khata / Stock-In compressed photos/month** ($\approx 220\text{ KB}$ avg), and **$\approx 42,000$ TTS characters/month** ($\approx 56\text{ chars}$ per $< 15\text{-word}$ regional reply $\times 750$ turns). *(Exchange rate modeled at $\$1 = \text{₹}86.00$.)*

| Cost Component | 100 Active Shops / Mo (Stage 2 Beta) | 1,000 Active Shops / Mo (Early V1 Scale) | 10,000 Active Shops / Mo (National Scale) | Pricing Basis & Free-Tier Offset |
| :--- | :--- | :--- | :--- | :--- |
| **Cloudflare Workers + Static Assets + D1 + R2** | **₹0** *(Free Tier)* or **₹430** *($5 Paid)* | **₹430** *($5 Workers Paid covers $10\text{M}$ reqs, $25\text{B}$ D1 reads, $50\text{M}$ writes, $10\text{GB}$ R2)* | **₹2,450** *($5 base + R2 storage $\approx 130\text{GB}$ @ $\$0.015/\text{GB}$ + D1 write overage)* | Static assets & R2 egress to Worker are $\$0$. |
| **Gemini 3 Flash (Voice + Snap + Context)** | **₹0** *(Covered by GCP Trial Credits)* / **₹710** raw | **₹7,100** | **₹71,000** | $\approx 750$ turns $\times$ ($450$ cached $+ 600$ live input $+ 140$ output tokens) $+ 50$ images ($\approx \text{₹}7.10/\text{shop/mo}$). |
| **Adaptive Indic ASR Escalation ($15\%$ of turns $\to$ Sarvam Saaras / GCP Chirp)** | **₹380** *(GCP $60\text{m}$ free + Sarvam $\approx 1,125\text{ min}$)* | **₹3,950** *($\approx 11,250$ escalated mins @ $\approx \text{₹}0.35/\text{min}$)* | **₹39,500** | Only noisy ($\text{SNR} < 8\text{dB}$) or $< 0.88$ numeric turns trigger 2nd-hop ASR ($\approx \text{₹}3.95/\text{shop/mo}$). |
| **3-Tier TTS (GCP Chirp 3: HD $\to$ Bulbul Failover)** | **₹0** *($1\text{M}$ Always-Free chars + GCP Credits cover $4.2\text{M}$ chars)* | **₹8,250** *(First $1\text{M}$ chars free; $41\text{M}$ chars covered by GCP Credits first, then HD rate)* | **₹89,800** *(Optimized with common-phrase R2/Edge audio cache hitting $35\%$ of standard confirmations)* | Caching recurring static prefix phrases (*"Shoor zyada hai..."*) cuts net TTS characters by $35\%$ ($\approx \text{₹}8.98/\text{shop/mo}$). |
| **Indian OTP Auth (WhatsApp Primary + DLT SMS)** | **₹25** *($\approx 150$ signups/logins)* | **₹220** *($\approx 1,400$ OTPs @ ₹0.15 blended)* | **₹2,200** *(90-day persistent cookie minimizes repeat OTPs)* | $\text{₹}0.22/\text{shop/mo}$. |
| **Total Monthly Cash Outlay (With GCP Credits Active)** | **₹405 / mo** (`₹4.05 / shop`) | **₹4,600 / mo** (`₹4.60 / shop`) | **N/A (Post-Credits)** | GCP Trial Credits absorb Gemini + Chirp TTS completely during Stage 1 & 2! |
| **Total Steady-State Unsubsidized Run-Rate** | **₹1,545 / mo** (**`₹15.45 / shop`**) | **₹19,950 / mo** (**`₹19.95 / shop`**) | **₹2,04,950 / mo** (**`₹20.50 / shop`**) | **Strictly below the $< \text{₹}25 / \text{active shop / month}$ PRD ceiling at all scales!** |

### 10.5 Voice & OCR Golden Evaluation Harness & 8-Week Launch Sprint Plan

**1. Automated Pre-Launch Evaluation Suite (`evals/runEvals.ts`):**
- **`golden_voice_manifest.jsonl` (250 Real-World Audio Clips):** Recorded across Bengaluru, Pune, Chennai, Ahmedabad, and Jaipur counters ($40$ Hindi/Hinglish, $50$ Kannada/Kanglish, $40$ Tamil/Tanglish, $40$ Marathi, $40$ Gujarati, $40$ Indian English) mixed with real two-wheeler exhaust, ceiling fan, and street horn noise. Each entry specifies `expected_intent`, `expected_amount_paise`, `expected_payment_splits`, `expected_party_resolution`, and `allow_clarification_gate: boolean`.
- **`golden_parchi_manifest.jsonl` (100 Real Bills):** $70$ ballpoint/carbon-copy kaccha slips (including $25$ deliberate human addition mistakes like the ₹390 vs. ₹410 trap) + $30$ printed distributor invoices.
- **Hard CI Release Gates (Go / No-Go Criteria):**
  1. **Silent Wrong-Amount or Wrong-Mode Commit Rate:** **Must equal $0.00\%$** (any uncertain clip must route to `CLARIFY_NEEDED` or `NOISE_RETRY`, never commit wrong paise).
  2. **First-Try End-to-End Voice Slot Exact-Match:** **$\ge 92.0\%$** across amounts, party resolution, and payment mode.
  3. **Intent Macro-F1 Across 19 Intents:** **$\ge 0.95$**.
  4. **Parchi Line-Item Precision:** **$\ge 85.0\%$** and **Deterministic Math Mismatch Recall $= 100.0\%$**.

**2. Concrete 8-Week Engineering Sprint Plan (Empty Repo to Public V1.0):**
- **Sprint 1 (Weeks 1–2 — Core Edge Foundation, Onboarding & Voice Billing):** Scaffold Vite + Hono + D1 (`0001_initial_schema.sql`) + R2; build In-App Browser Rescue, Guest/WebOTP Auth, DPDP regional consent, $15\text{s}$ Spoken Onboarding, Shop QR Standee Scanner, Adaptive Voice Orchestrator (`LOG_SALE_OR_UDHAAR`, `CORRECT_LAST`, `UNDO_LAST`), 3-Tier TTS, and "Tactile Daylight Counter" Home/Orb UI.
- **Sprint 2 (Weeks 3–4 — Khata, 4-Stage Job Cards, Snap-to-Khata, Stock & Galla):** Implement duplicate-safe Party Khata + WhatsApp collections, full 4-Stage Voice Job Cards, "Photo + Bolo" Snap-to-Khata + Math Auditor, Progressive Walk-and-Talk Inventory + Mandatory Owner Verify Stock-In Sheet, Evening Galla Check, CA CSV/XLSX/PDF exports, Dexie FIFO offline sync, and Golden Eval Suite ($250$ audio + $100$ parchis).
- **Sprint 3 (Weeks 5–6 — Stage 1 Closed Field Pilot in Bengaluru, 15–20 Shops):** Shadow real mechanics, tailors, hardware, and kirana shops in Bengaluru; tune Kanglish/Hinglish phonetic aliases, workshop SNR escalation thresholds, and iOS Safari audio edge cases.
- **Sprint 4 (Weeks 7–8 — Stage 2 Multi-State Beta $\to$ Stage 3 Public V1.0 PWA + TWA):** Expand to 150–250 shops across `hi-IN`, `kn-IN`, `ta-IN`, `mr-IN`, `gu-IN`; verify $< 2.0\text{s}$ P50 4G latency and $< \text{₹}21/\text{shop/month}$ COGS; open public V1.0 PWA access and package optional Android Trusted Web Activity (`.aab`) wrapper.

---

## Appendix: Architectural Assumptions & Edge-Case Resolutions

1. **Mixed-GST Rates Across Line Items:** When `shops.gst_enabled = 1`, each `transaction_items` row carries its own `gst_rate_bps` (defaulting to `inventory_items.gst_rate_bps` if matched, else `shops.default_gst_rate_bps`). For intra-state sales (`party.gstin` empty or matching first 2 digits of `shops.gstin`), tax splits evenly into `cgst_paise = Math.round(tax / 2)` and `sgst_paise = tax - cgst_paise` so $\text{cgst} + \text{sgst}$ always equals exact total tax to the single paisa.
2. **Sequential Invoice Numbers Under Offline Queuing:** Official `invoice_number` (`BK-2026-0042`) and `job_code` (`JC-104`) values are assigned server-side inside the atomic D1 `db.batch()` commit (`UPDATE shops SET next_invoice_seq = next_invoice_seq + 1 RETURNING next_invoice_seq`). While an entry sits in Dexie's offline `outboundQueue` during a 2-minute 4G dip, the UI shows `"Bill #Syncing"`, preventing invoice-sequence gaps or collisions when reconnected.
3. **Late-Night Workshop Closing Past Midnight IST:** Because some mechanics or sweet counters reconcile their cash drawer at `12:15 AM IST`, `GET /api/galla/today` defaults to current `IST` date *except* between `00:00` and `03:59 AM IST` if yesterday's `galla_reconciliations.reconciliation_status === 'OPEN'` and today has zero sales—prompting `"Kal raat ka galla check kar rahe hain?"` so post-midnight shutter-down reconciles against the correct business day.
4. **Static TTS Phrase Edge Caching:** Common zero-variable regional prompts (onboarding greeting, noise retry *"Shoor zyada hai, phone paas laakar phir se bolo"*, generic clarification prompts) are synthesized once via `Chirp 3: HD` and cached in R2/Cloudflare Cache API across all shops—cutting monthly TTS character consumption by $\approx 35\%$ with $< 20\text{ms}$ delivery.