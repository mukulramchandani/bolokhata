# BoloKhata Frontend PWA & Voice UX Guide

The frontend is a React 19 + TypeScript + Tailwind CSS v4 Progressive Web App built in `src/client/*` for sunlight legibility and one-handed operation inside noisy workshops.

---

## 1. Visual Design System

- **Viewport Frame:** Single-column `max-w-[460px] mx-auto min-h-dvh` centered on a `#E2E8F0` backdrop on desktop for mobile-device presentation, expanding full-width on smartphones.
- **High-Contrast Color Tokens:**
  - Canvas: `#F8FAFC`
  - Elevated Cards: `#FFFFFF` with `1.5px solid #CBD5E1` borders
  - Primary Text: `#0F172A`
  - Hero Mic CTA: `#EA580C` (hover `#C2410C`), recording pulse `#DC2626`
  - Udhaar Accent: `#B45309` / `#FEF3C7`
  - Cash & UPI Paid Accent: `#15803D` / `#DCFCE7`
  - WhatsApp CTA: `#16A34A`
- **Typography:** Google Fonts `Hind` (Devanagari + Latin clarity) and `Inter`, with `tabular-nums` on all rupee totals.
- **Touch Ergonomics:** Minimum `44px–48px` tap height across action controls and an `84px × 84px` centered circular Mic button inside `VoiceDock`.

---

## 2. Client Voice State Machine (`src/client/App.tsx`)

```mermaid
stateDiagram-v2
    [*] --> IDLE
    IDLE --> RECORDING : Mic Pressed (unlockAudio)
    RECORDING --> PROCESSING : Stop Tap / 1.8s Silence / 18s Cap
    RECORDING --> SPEAKING : Too Short (<400ms) or Silent (<-54 dBFS)
    PROCESSING --> SPEAKING : API Returns VoiceTurnResponse
    PROCESSING --> IDLE : Offline Enqueued into IndexedDB
    PROCESSING --> ERROR : Non-network API Error
    SPEAKING --> AWAITING_CLARIFICATION : state == AWAITING_CLARIFICATION
    SPEAKING --> UNDO_WINDOW : state == COMMITTED (10s timer)
    SPEAKING --> IDLE : INFO_ONLY / NOISE_RETRY / UNDO_LAST
    AWAITING_CLARIFICATION --> PROCESSING : Quick Chip Tap or Voice Reply
    UNDO_WINDOW --> IDLE : 10s Elapsed or Undo Clicked
    ERROR --> RECORDING : Mic Pressed
```

---

## 3. Critical Browser Hooks

### 3.1 `useVoiceRecorder.ts`
- **MIME Negotiation:** Checks `MediaRecorder.isTypeSupported` in priority order:
  1. `audio/webm;codecs=opus`
  2. `audio/webm`
  3. `audio/mp4`
  4. `audio/ogg;codecs=opus`
- **Audio Capture:** Requests `{ echoCancellation: true, noiseSuppression: true, autoGainControl: true }`.
- **Live RMS Ring & Auto-Stop:** Connects a Web Audio `AnalyserNode` (`fftSize = 256`) and samples time-domain audio on `requestAnimationFrame`:
  - Computes dBFS (`20 * log10(rms)` clamped to `[-60, 0]`) and normalized `audioLevel` (`0..1`) for the SVG level ring.
  - Once speech crosses `-38 dBFS`, if audio stays below `-44 dBFS` continuously for `1800 ms`, recording stops and submits automatically.
  - Hard clip limit: `18 seconds`.
  - Local silence guard: discards accidental taps `< 400 ms`, `< 100 bytes`, or peak `< -54 dBFS` and speaks a localized retry prompt locally.

### 3.2 `useAudioPlayer.ts`
- **iOS Safari & Mobile Chrome Autoplay Fix:** `unlockAudio()` executes synchronously inside `handleMicPress` (before any `await fetch(...)`), playing a tiny silent WAV data URI on a persistent `HTMLAudioElement` ref.
- **Resilient Playback:** Plays `data:${mimeType};base64,${audioBase64}` (`audio/mp3` or `audio/wav`). If `.play()` rejects or `audioBase64` is `null`, falls back cleanly to `window.speechSynthesis` picking an Indian locale voice (`hi-IN`, `kn-IN`, `ta-IN`, `mr-IN`, `en-IN`).

### 3.3 `useOfflineSync.ts` & `lib/idbQueue.ts`
- Persists failed/offline voice clips in native IndexedDB (`bolokhata_offline_v1` → `pending_clips`) with zero third-party dependencies.
- Displays an offline queue badge in `HeaderBar` (`N Queued` / `Syncing…`).
- Automatically drains queued clips in chronological order on `window` `online` events or manual tap.

---

## 4. Component Inventory

| Component | Responsibility |
|---|---|
| `HeaderBar` | Brand emblem, detected language pill, live Shop UPI subtitle, offline queue pill, due reminders bell with red counter badge, Reset Demo button |
| `StatsStrip` | 3 high-contrast tiles (`Aaj Cash+UPI`, `Pending Udhaar`, clickable `Due Today`) with summary highlight pulse |
| `VoiceTranscriptBanner` | Spoken transcript caption, AI spoken reply, Replay button, and expandable latency/confidence/provider telemetry |
| `ClarificationCard` | Amber disambiguation card displaying the spoken question + large tappable `quickChips` |
| `DemoPresetsBar` | Collapsible 4-button Judge Demo bar for mic-free testing |
| `LedgerList` / `LedgerCard` | Filter tabs (`All`, `Pending Udhaar`, `Paid`), itemized tags, due badges, WhatsApp Bill/Reminder CTA, Edit action |
| `UndoToast` | 10-second shrinking progress bar + `Undo / Sudharo` CTA positioned above `VoiceDock` |
| `ReminderSheet` | Slide-up drawer with live-editable **Shop UPI ID** input, polite regional WhatsApp previews, and one-tap `Send on WhatsApp` |
| `EditTransactionModal` | Fallback manual editor for customer name, amount (`₹`), payment type, and due date |
| `VoiceDock` | Sticky bottom bar housing the `84px` hero Mic button, animated RMS ring, and Hindi/Hinglish state caption |
