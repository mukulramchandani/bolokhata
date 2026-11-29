# BoloKhata REST API & Schema Reference

All backend endpoints are served by the Hono router in `src/worker/index.ts` under `/api/*`. Every error returns clean JSON `{ "error": string }` with an appropriate HTTP status code (`400`, `404`, `413`, `429`, `500`).

---

## 1. Endpoints Overview

| Method & Path | Purpose |
|---|---|
| `GET /api/health` | Lightweight Worker health probe |
| `GET /api/bootstrap?shopId=demo_shop_1` | Load shop profile, IST stats, ledger, due reminders, and customers (auto-seeds `demo_shop_1` if empty) |
| `POST /api/demo/reset` | Reset `demo_shop_1` back to fresh IST demo state |
| `PATCH /api/shop` | Update Shop UPI ID and regenerate transaction/reminder UPI links |
| `POST /api/voice/turn` | Process uploaded browser audio clip (`multipart/form-data`) through Gemini 3 Flash + Orchestrator + TTS |
| `POST /api/voice/clarify-chip` | Resolve an `AWAITING_CLARIFICATION` turn using a tapped quick chip |
| `POST /api/voice/preset` | Run one of the 4 Judge Demo Presets (`hinglish_udhaar`, `kanglish_udhaar`, `noisy_workshop`, `spoken_correction`) |
| `POST /api/transactions/:id/undo` | Mark transaction `UNDONE`, restore any settled *udhaar* rows, recompute stats, and return spoken undo confirmation |
| `PATCH /api/transactions/:id` | Manual fallback edit (`customerName`, `totalAmount`, `type`, `dueDate`, `items`); regenerates `whatsappText` |

---

## 2. Detailed Endpoint Contracts

### `GET /api/bootstrap`
- **Query Params:** `shopId` (optional, defaults to `demo_shop_1`)
- **Response (`200 OK` — `BootstrapResponse`):**
```json
{
  "shop": {
    "id": "demo_shop_1",
    "name": "Sharma Auto & Hardware",
    "ownerName": "Rakesh Sharma",
    "upiId": "sharmaauto@okicici",
    "defaultLanguage": "hi-IN"
  },
  "stats": {
    "todayCash": 350,
    "todayUpi": 1200,
    "todayNewUdhaar": 0,
    "totalPendingUdhaar": 1450,
    "dueTodayCount": 2,
    "todayIst": "2026-11-30"
  },
  "transactions": [],
  "dueReminders": [],
  "customers": []
}
```

### `POST /api/voice/turn`
- **Content-Type:** `multipart/form-data`
- **Fields:**
  - `audio` (`File`, required): Browser recording (`audio/webm`, `audio/mp4`, `audio/ogg`, `audio/mp3`)
  - `shopId` (`string`, optional, default `demo_shop_1`)
  - `pendingTurnId` (`string`, optional): Set when answering an active clarification prompt
  - `clientNoiseDb` (`string`, optional): Peak dBFS measured client-side
- **Validation Guards:**
  - `audio.size > 5 MB` → `413 Payload Too Large`
  - `audio.size < 100 bytes` → `200 OK` with `state: "NOISE_RETRY"` (zero DB transaction write)

### `POST /api/voice/clarify-chip`
- **Body:**
```json
{
  "shopId": "demo_shop_1",
  "pendingTurnId": "turn_abc123",
  "chipValue": "Udhaar likho"
}
```
- **Response (`200 OK`):** `VoiceTurnResponse` (`state: "COMMITTED"`, parent turn marked `RESOLVED`).

### `POST /api/voice/preset`
- **Body:**
```json
{
  "shopId": "demo_shop_1",
  "presetId": "hinglish_udhaar",
  "pendingTurnId": null
}
```
- **Supported `presetId` values:**
  1. `hinglish_udhaar`: Logs ₹450 *udhaar* for Raju Bhai (2x PVC pipe, 1x Valve, Monday due) via live Gemini + D1 + TTS.
  2. `kanglish_udhaar`: Logs ₹250 *udhaar* for Suresh Gowda (Spark plug, tomorrow due) in Kannada/Kanglish.
  3. `noisy_workshop`: Deterministic `NOISE_RETRY` with real TTS audio proving zero ledger corruption.
  4. `spoken_correction`: Runs live Gemini extraction on *"Nahi, amount galat hai, 550 rupaye kar de"* (`CORRECT_LAST`).

### `VoiceTurnResponse` Shape
```json
{
  "turnId": "turn_7d3c...",
  "state": "COMMITTED",
  "intent": "LOG_TRANSACTION",
  "transcript": "Raju bhai ka 450 udhaar likh de...",
  "detectedLanguage": "hi-IN",
  "confidence": 0.96,
  "spokenReply": "Theek hai, Raju Bhai ke 450 rupaye udhaar likh diye hain.",
  "ttsAudioBase64": "...",
  "ttsMimeType": "audio/mp3",
  "ttsProvider": "gcp_chirp3",
  "undoExpiresAt": 1796000010000,
  "affectedTransaction": { "...": "TransactionDTO" },
  "clarification": null,
  "reminders": [],
  "updatedStats": { "...": "ShopStatsDTO" },
  "openReminderSheet": false,
  "debug": {
    "geminiMs": 1420,
    "ttsMs": 890,
    "totalMs": 2340
  }
}
```

### `POST /api/transactions/:id/undo`
- **Body:** `{ "shopId": "demo_shop_1" }`
- **Behavior:** Marks transaction `status = 'UNDONE'`. If the transaction is `UDHAAR_SETTLED`, restores linked `UDHAAR_GIVEN` rows (`settled_by_tx_id = :id`) back to `status = 'ACTIVE'`.
- **Response (`200 OK`):** `{ ok, stats, transactions, dueReminders, spokenReply, ttsAudioBase64, ttsMimeType, ttsProvider }`.

### `PATCH /api/transactions/:id`
- **Body:** `{ shopId, customerName?, totalAmount?, type?, dueDate?, items? }`
- **Behavior:** Updates fields and deterministically regenerates `whatsappText` via `buildFallbackBillMessage`.
- **Response (`200 OK`):** `{ transaction, stats, transactions, dueReminders }`.

### `PATCH /api/shop`
- **Body:** `{ shopId, upiId }` (requires `@` in `upiId`, else `400`).
- **Response (`200 OK`):** `{ shop, transactions, dueReminders }`.

---

## 3. Gemini Structured Extraction Contract (`VOICE_TURN_SCHEMA`)

Defined in `src/worker/services/prompts.ts` and passed via `generationConfig.responseSchema`:

- **Intents (`8`):** `LOG_TRANSACTION`, `SETTLE_UDHAAR`, `CORRECT_LAST`, `UNDO_LAST`, `QUERY_SUMMARY`, `LIST_DUE_REMINDERS`, `CLARIFY_NEEDED`, `NOISE_RETRY`
- **Detected Locales (`5`):** `hi-IN`, `kn-IN`, `ta-IN`, `mr-IN`, `en-IN`
- **Transaction Types (`4`):** `SALE_CASH`, `SALE_UPI`, `UDHAAR_GIVEN`, `UDHAAR_SETTLED`
- **Patch Fields (`5`):** `total_amount`, `customer_name`, `transaction_type`, `due_date`, `items`
- **Server-Side Confidence Gate:** Even if Gemini emits `LOG_TRANSACTION`, `orchestrator.ts` forces `CLARIFY_NEEDED` whenever `total_amount_inr <= 0`, `transaction_type` is null, or `confidence < 0.78`.
