# BoloKhata Architecture & Low-Level Design

This document details the High-Level Design (HLD), Low-Level Design (LLD), runtime safety guardrails, database schema, and backend orchestration powering **BoloKhata**.

---

## 1. Repository Layout

```text
bolokhata/
├── migrations/
│   ├── 0001_init.sql                # D1 relational schema + indexes
│   └── 0002_seed_demo.sql           # Seeded "Sharma Auto & Hardware" demo shop
├── public/
│   ├── icon.svg                     # High-contrast BoloKhata vector emblem
│   └── manifest.json                # Standalone portrait PWA manifest
├── src/
│   ├── shared/                      # Isomorphic pure TypeScript (zero DOM/Node imports)
│   │   ├── types.ts                 # DTOs, VoiceIntent, VoiceTurnState, GeminiExtractedTurn
│   │   ├── languages.ts             # Locale metadata & localized noise/silence strings
│   │   ├── date.ts                  # UTC+05:30 IST date arithmetic
│   │   └── whatsapp.ts              # INR formatting, UPI URI & wa.me deep-link builders
│   ├── worker/                      # Cloudflare Worker (Hono)
│   │   ├── index.ts                 # Route mounting, error handler, ASSETS fallback
│   │   ├── env.ts                   # Typed Worker bindings & secrets
│   │   ├── db/
│   │   │   ├── queries.ts           # D1 prepared SQL statements & DTO mappers
│   │   │   └── seed.ts              # ensureDemoShopSeeded & resetShopToDemo
│   │   ├── routes/
│   │   │   ├── bootstrap.ts         # GET /api/bootstrap, POST /api/demo/reset, PATCH /api/shop
│   │   │   ├── voice.ts             # POST /api/voice/turn, /clarify-chip, /preset
│   │   │   └── transactions.ts      # POST /api/transactions/:id/undo, PATCH /api/transactions/:id
│   │   ├── services/
│   │   │   ├── prompts.ts           # VOICE_TURN_SCHEMA & buildSystemPrompt
│   │   │   ├── gemini.ts            # Gemini 3 Flash REST client
│   │   │   ├── tts.ts               # 3-tier resilient speech synthesis
│   │   │   ├── presets.ts           # 4 judge demo scenarios
│   │   │   └── orchestrator.ts      # Central voice turn state machine
│   │   └── utils/
│   │       ├── encoding.ts          # Chunked base64, MIME sanitizer, PCM16 -> WAV
│   │       └── fuzzy.ts             # Indian phonetic normalizer & Levenshtein matcher
│   └── client/                      # React 19 + Vite 6 + Tailwind CSS v4 PWA
│       ├── App.tsx
│       ├── index.css
│       ├── lib/                     # Typed fetch client + IndexedDB offline queue
│       ├── hooks/                   # Mic recorder, audio player, offline sync
│       └── components/              # 11 mobile-first UI components
├── wrangler.jsonc                   # Worker entrypoint, Assets binding, D1 binding
├── vite.config.ts                   # Vite build & /api proxy to :8787
└── package.json                     # Dev, build, typecheck, migrate & deploy scripts
```

---

## 2. Single-Worker Deployment Topology

Both the frontend bundle (`./dist`) and the backend API (`/api/*`) execute inside a single Cloudflare Worker configured in `wrangler.jsonc`:

- **`assets.directory`:** `./dist`
- **`assets.not_found_handling`:** `single-page-application`
- **`assets.run_worker_first`:** `["/api/*"]`

In production, static files are served directly at the edge without invoking the Worker script, while `/api/*` requests route straight into the Hono router in `src/worker/index.ts`. In local development, Vite runs on `:5173` and proxies `/api/*` to `wrangler dev --local` on `:8787`.

---

## 3. Core Sequence Flows

### 3.1 Happy-Path Voice Transaction & WhatsApp Bill

```mermaid
sequenceDiagram
    autonumber
    actor User as Mechanic / Shopkeeper
    participant PWA as React PWA
    participant Worker as Hono Worker
    participant D1 as Cloudflare D1
    participant Gemini as Gemini 3 Flash
    participant TTS as 3-Tier TTS

    User->>PWA: Taps hero Mic button
    PWA->>PWA: Unlock HTMLAudioElement synchronously; start MediaRecorder + RMS ring
    User->>PWA: Speaks Hinglish / Kanglish / Tamil / Marathi / English
    User->>PWA: Taps stop (or 1.8s silence auto-stop)
    PWA->>Worker: POST /api/voice/turn (multipart audio + shopId)
    Worker->>D1: Load shop, top 25 customers, IST stats, recent tx
    Worker->>Worker: Chunked base64 + strip MIME codec parameters
    Worker->>Gemini: generateContent (inline_data audio + VOICE_TURN_SCHEMA)
    Gemini-->>Worker: Extracted JSON (intent, customer, amount, due_date, spoken_reply)
    Worker->>D1: INSERT transaction + voice_turn (COMMITTED)
    Worker->>TTS: Synthesize spoken_reply
    TTS-->>Worker: MP3 (Chirp 3 HD) or WAV (Gemini TTS) or null
    Worker-->>PWA: VoiceTurnResponse (200 OK)
    PWA->>User: Plays audio confirmation + shows 10s Undo bar + WhatsApp link
```

### 3.2 Clarification Loop & Single-Field Voice Patch

```mermaid
sequenceDiagram
    autonumber
    actor User as Shopkeeper
    participant PWA as React PWA
    participant Worker as Hono Worker
    participant D1 as Cloudflare D1
    participant Gemini as Gemini 3 Flash

    User->>PWA: "Sharma ji ka 300 likh de" (missing cash vs udhaar)
    PWA->>Worker: POST /api/voice/turn
    Worker->>Gemini: Audio + prompt
    Gemini-->>Worker: CLARIFY_NEEDED (confidence 0.65, options: Cash mila / UPI aaya / Udhaar likho)
    Worker->>D1: INSERT voice_turns (AWAITING_CLARIFICATION)
    Worker-->>PWA: ClarificationCard + spoken question
    User->>PWA: Taps "Udhaar likho" chip (or replies by voice)
    PWA->>Worker: POST /api/voice/clarify-chip (pendingTurnId, chipValue)
    Worker->>D1: Load pendingTurn.extracted_json
    Worker->>Gemini: Merge answer with pending context
    Gemini-->>Worker: LOG_TRANSACTION (UDHAAR_GIVEN, 300)
    Worker->>D1: INSERT transaction + mark parent turn RESOLVED
    Worker-->>PWA: COMMITTED card + 10s Undo toast
    User->>PWA: Speaks "Nahi, amount galat hai, 550 rupaye kar de"
    PWA->>Worker: POST /api/voice/turn
    Worker->>Gemini: Audio + lastActiveTx context
    Gemini-->>Worker: CORRECT_LAST (patch_fields: ["total_amount"], 550)
    Worker->>D1: UPDATE transaction amount + regenerate whatsapp_text
    Worker-->>PWA: Patched ₹550 card + updated WhatsApp link
```

### 3.3 Resilient 3-Tier TTS Execution

```mermaid
flowchart LR
    S["spoken_reply + locale"] --> T1{"GCP_TTS_API_KEY set\n& mode != gemini_tts?"}
    T1 -- Yes --> GCP["GCP Chirp 3 HD\n(3.5s timeout -> MP3)"]
    GCP -- OK --> R1["Return audio/mp3\n(gcp_chirp3)"]
    GCP -- "Timeout / Error" --> T2
    T1 -- No --> T2{"GEMINI_API_KEY set?"}
    T2 -- Yes --> GEM["Gemini 3.1 Flash TTS\n(6.0s timeout -> PCM16)"]
    GEM -- OK --> WAV["Prepend 44-byte RIFF/WAV header\nReturn audio/wav (gemini_tts)"]
    GEM -- "Timeout / Error" --> T3
    T2 -- No --> T3["Return ttsAudioBase64: null\n(browser_fallback -> speechSynthesis)"]
```

---

## 4. Database Design (Cloudflare D1 SQLite)

### 4.1 Relational Tables (`migrations/0001_init.sql`)
- **`shops`:** Shop profile (`id`, `name`, `owner_name`, `upi_id`, `default_language`, `created_at`).
- **`customers`:** Customer roster (`id`, `shop_id`, `display_name`, `normalized_name`, `aliases_json`, `phone`, `preferred_language`, `created_at`). Indexed on `(shop_id, normalized_name)`.
- **`transactions`:** Ledger entries (`id`, `shop_id`, `customer_id`, `customer_name_snapshot`, `type` in `SALE_CASH | SALE_UPI | UDHAAR_GIVEN | UDHAAR_SETTLED`, `items_json`, `total_amount > 0`, `status` in `ACTIVE | SETTLED | UNDONE`, `due_date`, `business_date`, `detected_language`, `whatsapp_text`, `source_turn_id`, `settled_by_tx_id`, `created_at`, `updated_at`).
- **`voice_turns`:** Audit trail & multi-turn clarification state (`id`, `shop_id`, `parent_turn_id`, `transcript`, `detected_language`, `intent`, `confidence`, `noise_flag`, `extracted_json`, `spoken_reply`, `state` in `COMMITTED | AWAITING_CLARIFICATION | RESOLVED | NOISE_RETRY | INFO_ONLY`, `linked_tx_id`, `latency_ms`, `created_at`).

### 4.2 IST Stats Computation (`getShopStats`)
All daily counters filter strictly on `business_date = todayIst` (computed in `UTC+05:30`) and exclude `UNDONE` rows:
- **`todayCash`:** `SUM(total_amount)` for `type = 'SALE_CASH'` on `todayIst`.
- **`todayUpi`:** `SUM(total_amount)` for `type IN ('SALE_UPI', 'UDHAAR_SETTLED')` on `todayIst`.
- **`todayNewUdhaar`:** `SUM(total_amount)` for `type = 'UDHAAR_GIVEN'` on `todayIst`.
- **`totalPendingUdhaar`:** `SUM(total_amount)` across all dates where `type = 'UDHAAR_GIVEN' AND status = 'ACTIVE'`.
- **`dueTodayCount`:** `COUNT(*)` where `type = 'UDHAAR_GIVEN' AND status = 'ACTIVE' AND due_date IS NOT NULL AND due_date <= todayIst`.

### 4.3 Zero-Crash Boot Seeding
`GET /api/bootstrap` calls `ensureDemoShopSeeded(db, shopId)`. When `demo_shop_1` is absent (for example on a freshly created remote D1 database right after applying `0001_init.sql`), `resetShopToDemo` automatically seeds **Sharma Auto & Hardware**, 5 customers, and 4 transactions anchored to `todayIst`.

---

## 5. Phonetic Customer Matching (`src/worker/utils/fuzzy.ts`)

1. **`normalizeIndianName(raw)`**:
   - Lowercases and strips punctuation.
   - Removes common Indian honorific tokens (`bhai`, `bhaiya`, `ji`, `anna`, `saheb`, `sahab`, `sir`, `dada`, `didi`, `garu`, `avare`, `kaka`, `chacha`, `mama`).
   - Applies phonetic equivalences (`ksh -> x`, `sh -> s`, `ph -> f`, `v -> w`, `z -> j`) and collapses duplicate consecutive letters (`rajju -> raju`, `sarmma -> sarma`).
2. **`matchCustomer(spokenName, customers)`**:
   - Computes Levenshtein similarity + 3-char prefix boost (`>= 0.72`) across both raw and normalized forms of `displayName` and `aliases`.
   - **Exact match:** top score `>= 0.86` with lead `>= 0.12` (or runner-up `< 0.65`).
   - **Ambiguous disambiguation:** top two both score `>= 0.65` with gap `< 0.12` (e.g., `"Raj"` matching `Raju Bhai` and `Rajesh Verma`) → triggers `CLARIFY_NEEDED`.
   - **No match:** auto-creates a new `customers` row on transaction commit.

---

## 6. Critical Edge Runtime Guardrails (`src/worker/utils/encoding.ts`)

1. **Chunked Base64 Encoding (`arrayBufferToBase64`):** Iterates in `8192`-byte slices to avoid `RangeError: Maximum call stack size exceeded` from spreading large audio buffers in Workers.
2. **MIME Codec Stripping (`sanitizeAudioMimeType`):** Strips `;codecs=opus` / `;codecs=mp4a.40.2` and maps `audio/x-m4a` → `audio/mp4` before calling Gemini `inline_data`.
3. **RIFF/WAVE Wrapping (`pcm16ToWavBase64`):** Gemini TTS emits lowercase `audio/l16; rate=24000; channels=1` raw PCM. The Worker parses the sample rate and prepends a standard 44-byte RIFF/WAVE header so browsers play it natively in `<audio>`.
4. **Server-Only Secrets:** `GEMINI_API_KEY` and `GCP_TTS_API_KEY` exist only in Worker `Env` (`.dev.vars` / Cloudflare Worker Secrets), never prefixed with `VITE_`.
