# BoloKhata — Voice-First Billing & Udhaar Assistant

**BoloKhata** is a mobile-first, voice-first billing and credit (*udhaar*) Progressive Web App built for hands-on Indian micro-entrepreneurs—two-wheeler mechanics, plumbers, electricians, tailors, hardware shops, and mandi vendors—whose hands are busy during customer jobs.

Instead of typing into spreadsheets or fighting English-only menus, a shopkeeper taps or speaks naturally in their regional code-mixed language and BoloKhata logs the entry, speaks confirmation back in the same language, provides a 10-second Undo/Voice-Patch window, and generates a ready-to-send WhatsApp bill or UPI payment reminder.

---

## Core Capabilities

- **Zero-Switch Multilingual Voice AI (`gemini-3-flash-preview`)**
  Auto-detects language on every turn directly from raw browser audio (single-hop Audio → Structured JSON):
  - **Hindi / Hinglish (`hi-IN`):** *"Raju bhai ka 450 udhaar likh de, do PVC pipe aur ek valve, Monday ko yaad dilana"*
  - **Kannada / Kanglish (`kn-IN`):** *"Suresh-ge dedh sau cash vandhilla, 250 udhaar haaku, spark plug change, nalle reminder set maadu"*
  - **Tamil / Tanglish (`ta-IN`):** *"Murugan-ku 350 cash vandhuchu, brake shoe change"*
  - **Marathi (`mr-IN`):** *"Patil sahebancha 500 udhaar liha, oil change"*
  - **Indian English (`en-IN`):** *"Add 250 cash from Amit for puncture repair"*
- **3-Tier Resilient Regional TTS:**
  1. **Google Cloud Text-to-Speech (`Chirp 3 HD` MP3)** for ultra-natural regional pronunciation (`hi-IN`, `kn-IN`, `ta-IN`, `mr-IN`, `en-IN`).
  2. **Gemini 3.1 Flash TTS (`gemini-3.1-flash-tts-preview`)** wrapped on-edge with a 44-byte RIFF/WAV header.
  3. **Browser `window.speechSynthesis`** zero-silence client fallback.
- **Safety & Error-Recovery Guardrails:**
  - **Clarification Loop (`CLARIFY_NEEDED`):** Ambiguous payment modes (e.g. *"Sharma ji ka 300 likh de"*), missing amounts, or ambiguous names (*Raju* vs *Rajesh*) ask one concise spoken question + quick-tap chips.
  - **Single-Field Spoken Patch (`CORRECT_LAST`):** *"Nahi, amount galat hai, 550 rupaye kar de"* updates only the changed field on the latest transaction and regenerates the WhatsApp message.
  - **10-Second Undo (`UNDO_LAST`):** Marks entries `UNDONE` and restores any settled *udhaar* back to `ACTIVE`.
  - **Workshop Noise Guard (`NOISE_RETRY`):** Client RMS noise check + Gemini intelligibility gate prevent corrupted ledger writes.
- **Polite WhatsApp Bills & UPI Reminders:** Generates `https://wa.me/...` deep links and `upi://pay?...` URIs, plus a slide-up **Reminder Sheet** with an inline editable Shop UPI ID that live-updates every reminder link.
- **Offline Audio Queue:** Records clips offline into IndexedDB (`bolokhata_offline_v1`) and auto-syncs chronologically when connectivity returns.
- **Zero-Auth Instant Demo:** Boots straight into **Sharma Auto & Hardware** (`demo_shop_1`) with dynamic IST (`UTC+05:30`) dates, a 4-button **Judge Demo Presets** bar, and one-tap **Reset**.

---

## System Architecture

```mermaid
flowchart TB
    subgraph Browser["Mobile-First React 19 PWA"]
        PTT["Mic Controller\n(MediaRecorder + Web Audio RMS)"]
        IDB["IndexedDB Offline Queue"]
        PLAY["Unlocked Audio Player\n(MP3/WAV + WebSpeech Fallback)"]
        WA["WhatsApp Deep Links + UPI URI"]
    end

    subgraph CF["Single Cloudflare Worker Deployment"]
        ASSETS["Workers Static Assets (./dist)"]
        HONO["Hono REST API (/api/*)"]
        ORCH["Voice Turn Orchestrator"]
        TTS["3-Tier TTS Adapter"]
        D1[("Cloudflare D1 SQLite")]
    end

    subgraph Google["Google AI & Cloud"]
        GEM["Gemini 3 Flash\n(gemini-3-flash-preview)"]
        GTTS1["GCP Cloud TTS\n(Chirp 3 HD MP3)"]
        GTTS2["Gemini 3.1 Flash TTS\n(PCM16 -> WAV)"]
    end

    PTT --> HONO
    PTT -. "Offline" .-> IDB
    IDB -. "Online" .-> HONO
    HONO --> ORCH
    ORCH <--> D1
    ORCH <--> GEM
    ORCH --> TTS
    TTS --> GTTS1
    TTS --> GTTS2
    HONO --> PLAY
    HONO --> WA
    ASSETS --> Browser
```

---

## Tech Stack

| Layer | Technology | Details |
|---|---|---|
| **Edge Host & API** | Cloudflare Workers + Static Assets + Hono | Single deployment (`run_worker_first: ["/api/*"]`), zero CORS |
| **Database** | Cloudflare D1 (SQLite) | Relational ledger, phonetic customer aliases, turn audit log |
| **Multimodal Voice AI** | Gemini REST API (`gemini-3-flash-preview`) | Direct audio-to-JSON extraction with `VOICE_TURN_SCHEMA` |
| **Speech Output** | GCP Chirp 3 HD + Gemini 3.1 Flash TTS + WebSpeech | Resilient 3-tier Indian regional audio synthesis |
| **Frontend PWA** | React 19 + TypeScript + Vite 6 + Tailwind CSS v4 | Daylight-readable 460px mobile frame, thumb-first controls |

---

## Quick Start (Local Development)

> **Prerequisites:** Node.js (v20+ recommended; tested on Node v26.13.0) and a `GEMINI_API_KEY` (optionally `GCP_TTS_API_KEY` for Tier 1 Chirp 3 HD voices).

```bash
# 1. Install dependencies
npm install

# 2. Configure local Worker secrets
cp .dev.vars.example .dev.vars
# Add GEMINI_API_KEY (and optionally GCP_TTS_API_KEY) into .dev.vars

# 3. Apply D1 SQLite migrations locally
npm run db:migrate:local

# 4. Start Wrangler Worker (:8787) and Vite React PWA (:5173)
npm run dev
```

Open `http://localhost:5173` in Chrome (or `http://127.0.0.1:8787` after `npm run build` to test the unified Worker + Static Assets bundle).

---

## Deploying to Cloudflare

```bash
# 1. Authenticate Wrangler (or export CLOUDFLARE_API_TOKEN & CLOUDFLARE_ACCOUNT_ID from .env)
npx wrangler login

# 2. Create production D1 database & copy database_id into wrangler.jsonc
npx wrangler d1 create bolokhata-db

# 3. Apply schema & demo seed migrations remotely
npm run db:migrate:remote

# 4. Upload production secrets to Cloudflare Worker
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put GCP_TTS_API_KEY

# 5. Build SPA & deploy single Cloudflare Worker
npm run deploy
```

---

## Documentation Index

| Document | Description |
|---|---|
| [Architecture & Low-Level Design](docs/ARCHITECTURE.md) | HLD/LLD, sequence diagrams, D1 schema, phonetic matcher, IST date math, and edge runtime guardrails. |
| [REST API & Schema Reference](docs/API_REFERENCE.md) | Complete specification of all `/api/*` endpoints, payloads, error codes, and `VOICE_TURN_SCHEMA`. |
| [Frontend PWA & Voice Guide](docs/FRONTEND_GUIDE.md) | UI component structure, voice state machine, `MediaRecorder` silence detection, audio unlock, and offline sync. |
| [Deployment & Operations Guide](docs/DEPLOYMENT_AND_OPERATIONS.md) | Google Cloud (`gcloud`) setup, Cloudflare Workers/D1 provisioning, environment files, testing, and troubleshooting. |
