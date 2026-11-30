-- Demo multilingual voice utterances and pre-recorded prototype transcripts
-- Enables full end-to-end demo playback and SQL-backed testing without API keys.

CREATE TABLE IF NOT EXISTS demo_voice_samples (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL,
  label TEXT NOT NULL,
  locale TEXT NOT NULL,
  transcript TEXT NOT NULL,
  expected_intent TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE
);

INSERT OR IGNORE INTO demo_voice_samples (
  id, shop_id, label, locale, transcript, expected_intent, sort_order
) VALUES
  (
    'sample_hinglish_udhaar',
    'demo_shop_1',
    'Hinglish Udhaar + Due Day',
    'hi-IN',
    'Raju bhai ka 450 udhaar likh de, do PVC pipe aur ek valve, Monday ko yaad dilana',
    'LOG_TRANSACTION',
    1
  ),
  (
    'sample_kanglish_udhaar',
    'demo_shop_1',
    'Kanglish Negated Cash + Udhaar',
    'kn-IN',
    'Suresh-ge dedh sau cash vandhilla, 250 udhaar haaku, spark plug change, nalle reminder set maadu',
    'LOG_TRANSACTION',
    2
  ),
  (
    'sample_clarify_ambiguous',
    'demo_shop_1',
    'Ambiguous Payment Mode Guardrail',
    'hi-IN',
    'Sharma ji ka 300 likh de',
    'CLARIFY_NEEDED',
    3
  ),
  (
    'sample_settle_udhaar',
    'demo_shop_1',
    'Settle Pending Udhaar via UPI',
    'hi-IN',
    'Sharma ji ne 850 UPI kar diya',
    'SETTLE_UDHAAR',
    4
  ),
  (
    'sample_tamil_cash',
    'demo_shop_1',
    'Tamil Cash Sale',
    'ta-IN',
    'Murugan-ku 350 cash vandhuchu, brake shoe change',
    'LOG_TRANSACTION',
    5
  ),
  (
    'sample_marathi_udhaar',
    'demo_shop_1',
    'Marathi Udhaar Entry',
    'mr-IN',
    'Patil sahebancha 500 udhaar liha, oil change',
    'LOG_TRANSACTION',
    6
  ),
  (
    'sample_english_cash',
    'demo_shop_1',
    'Indian English Cash Sale',
    'en-IN',
    'Add 250 cash from Amit for puncture repair',
    'LOG_TRANSACTION',
    7
  ),
  (
    'sample_new_customer_items',
    'demo_shop_1',
    'New Customer + Multiple Items',
    'hi-IN',
    'Deepak se 650 UPI mila, 2 LED bulb aur 1 extension board',
    'LOG_TRANSACTION',
    8
  ),
  (
    'sample_daily_summary',
    'demo_shop_1',
    'Voice Daily Hisaab Summary',
    'hi-IN',
    'Aaj ka total hisaab bata',
    'QUERY_SUMMARY',
    9
  ),
  (
    'sample_due_reminders',
    'demo_shop_1',
    'Due Reminders Check',
    'hi-IN',
    'Aaj kiska udhaar due hai? Reminder bhej de',
    'LIST_DUE_REMINDERS',
    10
  ),
  (
    'sample_voice_correction',
    'demo_shop_1',
    'Spoken Single-Field Patch',
    'hi-IN',
    'Nahi, amount galat hai, 550 rupaye kar de',
    'CORRECT_LAST',
    11
  );

-- Seed one initial historical voice turn for auditability out of the box
INSERT OR IGNORE INTO voice_turns (
  id, shop_id, parent_turn_id, transcript, detected_language, intent,
  confidence, noise_flag, extracted_json, spoken_reply, state, linked_tx_id,
  latency_ms, created_at
) VALUES (
  'turn_seed_4',
  'demo_shop_1',
  NULL,
  'Rajesh Verma ka 1200 UPI aaya, do tyre tube',
  'hi-IN',
  'LOG_TRANSACTION',
  0.96,
  0,
  '{"intent":"LOG_TRANSACTION","customer_name":"Rajesh Verma","transaction_type":"SALE_UPI","total_amount_inr":1200,"items":[{"name":"Tyre tube","qty":2}]}',
  'Rajesh Verma ji ka 1,200 rupaye UPI likh diya hai.',
  'COMMITTED',
  'tx_seed_4',
  42,
  CAST((unixepoch('now') - 1800) * 1000 AS INTEGER)
);
