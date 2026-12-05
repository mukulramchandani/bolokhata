# BoloKhata V1.0 — Frontend PWA & Adapter Guide

## 1. "Tactile Daylight Counter" Design System
Defined in [src/client/styles/theme.css](../src/client/styles/theme.css) using Tailwind CSS v4 `@theme` tokens:
- **Canvas & Contrast:** Warm bahi-paper canvas (`#F6F4EE`), crisp card white (`#FFFFFF`), carbon ink (`#111618`), and WCAG AAA semantic badges (`Emerald #066E43` for Paid/Ready/Matched, `Amber #B85600` for Udhaar/Pending/Queued, `Crimson #B91C1C` for Overdue/Math Mismatch/Shortage/Undo).
- **Indic Script Protection:** Multi-script stack (`Inter Variable`, `Noto Sans Devanagari`, `Noto Sans Kannada`, `Noto Sans Tamil`, `Noto Sans Gujarati`), `tabular-nums lining-nums` via `.tabular-inr`, and `line-height >= 1.45` across text & buttons so Indic matras never clip.

## 2. Capacitor-Ready Hardware & Storage Adapters (`src/client/adapters/`)
React UI components never invoke browser hardware or IndexedDB APIs directly. All platform capabilities are injected through [PlatformProvider.tsx](../src/client/adapters/PlatformProvider.tsx) implementing the 5 strict interfaces in [interfaces.ts](../src/client/adapters/interfaces.ts):

| Interface | Phase 1 PWA Adapter | Responsibilities |
| :--- | :--- | :--- |
| `IAudioRecorder` | `WebMediaRecorderAdapter` | Synchronous `AudioContext` unlock on `pointerdown`, Opus/MP4 codec negotiation, RMS dB & SNR estimation, `<400ms` tap discard, `1.8s` trailing silence auto-stop, and inline base64 / `window.speechSynthesis` TTS playback. |
| `ICameraBridge` | `WebCameraCanvasAdapter` | `<300 KB` (`<= 295 KB`) WebP/JPEG `canvas` compression with `+8%` ink contrast boost + `BarcodeDetector` / `jsQR` UPI standee scanner. |
| `ILocalStore` | `DexieIndexedDbAdapter` | 8-table `BoloKhataDexieDB` (`bolokhata_pwa_v1`) caching shop profile, parties, today's transactions, open job cards, inventory, staging, galla, and FIFO `outboundQueue`. |
| `IPrintBridge` | `BrowserPrintPdfAdapter` | Dynamic amount-locked UPI QR SVG (`qrcode`), 80mm thermal & A4 `@media print` receipts, and lazy-loaded client `XLSX` (`xlsx`) / `CSV` / `PDF` (`jspdf`) CA exports. |
| `IShareBridge` | `WhatsAppDeepLinkWebShareAdapter` | Regional `wa.me` deep links and Web Share API. |

## 3. State Machines & Offline Sync
- **Voice Orb State Machine (`src/client/state/voiceOrbMachine.ts`):** Handles `IDLE`, `LISTENING` (`HOLD` vs `TAP_TOGGLE`), `THINKING`, `SPEAKING`, `CLARIFICATION_CHIPS` (2 oversized thumb chips), `UNDO_COUNTDOWN_10S`, `VERIFY_STAGING`, and `OFFLINE_QUEUED`, paired with Web Audio oscillator chimes and `navigator.vibrate` haptics (`earconsAndHaptics.ts`).
- **Snap Composer Machine (`src/client/state/snapComposerMachine.ts`):** Coordinates `CAMERA_ACTIVE` -> `PHOTO_CAPTURED_HOLD_MIC_READY` -> `RECORDING_3S_CONTEXT` -> `COMPRESSING_IMAGE` -> `UPLOADING_MULTIMODAL` -> `MATH_MISMATCH_SHEET` / `STOCK_IN_VERIFY_SHEET`.
- **FIFO Offline Sync (`outboundSyncCoordinator.ts` + `sw.ts`):** Uses `navigator.locks.request('bk-queue-flush', { ifAvailable: true })`, client-minted ULID `Idempotency-Key` headers, `X-Offline-Queued: 1`, exponential backoff with jitter (`DEAD_LETTER` after 8 attempts), Workbox `BackgroundSync` on Android, and `online` / `visibilitychange` / `storage.persist()` foreground flush on iOS Safari.
- **Bundle Splitting:** `vite.config.ts` separates client vendor chunks (`vendor-react`, `vendor-data`, `vendor-icons`, `vendor-qr`) and `caExportBuilder.ts` dynamically imports `xlsx` and `jspdf` on demand.
