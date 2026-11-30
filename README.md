# BoloKhata — Voice-First Billing & Udhaar Assistant

**BoloKhata** is a mobile-first, voice-first billing and credit (*udhaar*) Progressive Web App built for hands-on Indian micro-entrepreneurs—two-wheeler mechanics, plumbers, electricians, tailors, hardware shops, and mandi vendors—whose hands are busy during customer jobs.

Instead of typing into spreadsheets or fighting English-only menus, a shopkeeper taps or speaks naturally in their regional code-mixed language and BoloKhata logs the entry, speaks confirmation back in the same language, provides a 10-second Undo/Voice-Patch window, and generates a ready-to-send WhatsApp bill or UPI payment reminder.

> **Ready-to-Test Prototype (Zero API Keys Required):** BoloKhata starts immediately with **no `.env` file, no API keys, and no external database setup required**. It ships with SQL migrations, seeded shop data (`Sharma Auto & Hardware`), and a built-in multilingual local NLU prototype engine (`src/worker/services/demoNlu.ts`). When `GEMINI_API_KEY` (and optionally `GCP_TTS_API_KEY` / Cloudflare D1) are supplied, it upgrades seamlessly to live multimodal Gemini voice extraction and Chirp 3 HD speech.

---

## Core Capabilities

- **Dual-Mode Multilingual Voice AI (Built-in Prototype Engine + Live Gemini `gemini-3-flash-preview`):**
  Works out of the box across 5 Indian code-mixed locales without API keys (and switches automatically to live Gemini audio-to-JSON when `GEMINI_API_KEY` is configured):
  - **Hindi / Hinglish (`hi-IN`):** *"Raju bhai ka 450 udhaar likh de, do PVC pipe aur ek valve, Monday ko yaad dilana"*
  - **Kannada / Kanglish (`kn-IN`):** *"Suresh-ge dedh sau cash vandhilla, 250 udhaar haaku, spark plug change, nalle reminder set maadu"*
  - **Tamil / Tanglish (`ta-IN`):** *"Murugan-ku 350 cash vandhuchu, brake shoe change"*
  - **Marathi (`mr-IN`):** *"Patil sahebancha 500 udhaar liha, oil change"*
  - **Indian English (`en-IN`):** *"Add 250 cash from Amit for puncture repair"*
- **3-Tier Resilient Regional TTS:**
  1. **Google Cloud Text-to-Speech (`Chirp 3 HD` MP3)** when `GCP_TTS_API_KEY` is set.
  2. **Gemini 3.1 Flash TTS (`gemini-3.1-flash-tts-preview`)** wrapped on-edge with a 44-byte RIFF/WAV header when `GEMINI_API_KEY` is set.
  3. **Browser `window.speechSynthesis`** zero-key client fallback.
- **Safety & Error-Recovery Guardrails:**
  - **Clarification Loop (`CLARIFY_NEEDED`):** Ambiguous payment modes (e.g. *"Sharma ji ka 300 likh de"*), missing amounts, or ambiguous names (*Raju* vs *Rajesh*) ask one concise spoken question + quick-tap chips.
  - **Single-Field Spoken Patch (`CORRECT_LAST`):** *"Nahi, amount galat hai, 550 rupaye kar de"* updates only the changed field on the latest transaction and regenerates the WhatsApp message.
  - **10-Second Undo (`UNDO_LAST`):** Marks entries `UNDONE` and restores any settled *udhaar* back to `ACTIVE`.
  - **Workshop Noise Guard (`NOISE_RETRY`):** Client RMS noise check + server intelligibility gate prevent corrupted ledger writes.
- **Interactive Judge Demo Presets & Voice Command Simulator:**
  Boots directly into **Sharma Auto & Hardware** (`demo_shop_1`) with dynamic IST (`UTC+05:30`) dates, one-tap scenario buttons, a custom **Voice Command Simulator** input, and one-tap **Reset**.
- **Polite WhatsApp Bills & UPI Reminders:** Generates `https://wa.me/...` deep links and `upi://pay?...` URIs, plus a slide-up **Reminder Sheet** with an inline editable Shop UPI ID that live-updates every reminder link.
- **Offline Audio Queue:** Records clips offline into IndexedDB (`bolokhata_offline_v1`) and auto-syncs chronologically when connectivity returns.

---

## Quick Start with Docker (One Command, Zero Keys Needed)

Run BoloKhata with no `.env` file and no external API keys:

```bash
docker compose up --build
```

Open **[http://localhost:3000](http://localhost:3000)** in your browser.

- Exposes port `3000` (`3000:3000`) serving the React PWA and Hono `/api/*` backend together.
- Runs SQLite (`node:sqlite`) initialized automatically from `migrations/0001_init.sql`, `migrations/0002_seed_demo.sql`, and `migrations/0003_demo_scenarios.sql`, persisted in a Docker volume (`bolokhata_data`).
- Runs in **Prototype Demo Mode** by default when `GEMINI_API_KEY` is unset; optionally pass `GEMINI_API_KEY=...` in your shell environment to enable live cloud Gemini voice extraction.

---

## Deploying to Cloudflare Workers & Pages (Zero-Config GitHub Connect)

BoloKhata is ready to deploy straight from GitHub without manual D1 setup or API keys:

- **Cloudflare Workers (Workers Builds):** Connect this GitHub repository in Cloudflare Dashboard → *Workers & Pages* → *Create* → *Import a repository*. `wrangler.jsonc` automatically builds `./dist` (`npm run build:client`) and deploys `src/worker/index.ts` with static assets. When no D1 database is bound, it runs on the edge memory store + browser snapshot persistence (`POST /api/demo/hydrate`).
- **Cloudflare Pages:** Connect the repository with build command `npm run build:client` and output directory `dist`. `functions/api/[[route]].ts` automatically routes `/api/*` requests to the exact same Hono backend.
- **Optional Production Upgrades (D1 + Live Gemini):**
  - Bind a Cloudflare D1 database named `DB` (see `wrangler.d1.example.jsonc`) — schema and demo seed auto-initialize on first request, or run `npm run db:migrate:remote`.
  - Add `GEMINI_API_KEY` (and optionally `GCP_TTS_API_KEY`) as Worker/Pages secrets (`npx wrangler secret put GEMINI_API_KEY`).

---

## Local Development (Without Docker)

```bash
# 1. Install dependencies
npm install

# 2. Typecheck, build client + Node server, and start on http://localhost:3000
npm run typecheck && npm run dev:node

# Or run Vite (:5173) + Wrangler Worker (:8787) side-by-side:
npm run dev
```

Copy `.env.example` to `.env` (or `.dev.vars.example` to `.dev.vars`) only if you want to provide optional `GEMINI_API_KEY` / `GCP_TTS_API_KEY` or Cloudflare deployment credentials; the app starts cleanly without either file.

---

## Tech Stack

| Layer | Technology | Details |
|---|---|---|
| **Runtime & API** | Hono + Cloudflare Workers / Pages / Node 24 | Unified deployment (`run_worker_first: ["/api/*"]`), Pages Functions (`functions/api/[[route]].ts`), Docker Node adapter (`src/server/nodeServer.ts`) |
| **Database** | SQLite (`node:sqlite`) / Cloudflare D1 / Edge Memory Store | Relational ledger (`migrations/*.sql`), phonetic customer aliases, demo voice samples, turn audit log |
| **Voice AI** | Built-in Multilingual Prototype NLU + Gemini 3 Flash | Works offline with zero keys (`src/worker/services/demoNlu.ts`) or live via `gemini-3-flash-preview` |
| **Speech Output** | GCP Chirp 3 HD + Gemini 3.1 Flash TTS + WebSpeech | Resilient 3-tier regional speech output |
| **Frontend PWA** | React 19 + TypeScript + Vite 6 + Tailwind CSS v4 | Daylight-readable 460px mobile frame, thumb-first controls |

---

## Documentation Index

| Document | Description |
|---|---|
| [Architecture & Low-Level Design](docs/ARCHITECTURE.md) | HLD/LLD, sequence diagrams, D1/SQLite schema, phonetic matcher, IST date math, and edge runtime guardrails. |
| [REST API & Schema Reference](docs/API_REFERENCE.md) | Complete specification of all `/api/*` endpoints, payloads, error codes, and `VOICE_TURN_SCHEMA`. |
| [Frontend PWA & Voice Guide](docs/FRONTEND_GUIDE.md) | UI component structure, voice state machine, `MediaRecorder` silence detection, audio unlock, and offline sync. |
| [Deployment & Operations Guide](docs/DEPLOYMENT_AND_OPERATIONS.md) | Docker setup, Cloudflare Workers/Pages Git connect, Google Cloud setup, testing, and troubleshooting. |
