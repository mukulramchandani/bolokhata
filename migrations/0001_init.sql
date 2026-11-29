PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS shops (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  upi_id TEXT NOT NULL,
  default_language TEXT NOT NULL DEFAULT 'hi-IN',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  aliases_json TEXT NOT NULL DEFAULT '[]',
  phone TEXT,
  preferred_language TEXT NOT NULL DEFAULT 'hi-IN',
  created_at INTEGER NOT NULL,
  FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_customers_shop_norm
  ON customers(shop_id, normalized_name);

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL,
  customer_id TEXT,
  customer_name_snapshot TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('SALE_CASH', 'SALE_UPI', 'UDHAAR_GIVEN', 'UDHAAR_SETTLED')),
  items_json TEXT NOT NULL DEFAULT '[]',
  total_amount INTEGER NOT NULL CHECK (total_amount > 0),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SETTLED', 'UNDONE')),
  due_date TEXT,                          -- ISO YYYY-MM-DD (IST) or NULL
  business_date TEXT NOT NULL,            -- ISO YYYY-MM-DD (IST) for fast daily totals
  detected_language TEXT NOT NULL DEFAULT 'hi-IN',
  whatsapp_text TEXT NOT NULL DEFAULT '',
  source_turn_id TEXT,
  settled_by_tx_id TEXT,                  -- Links UDHAAR_GIVEN -> settling UDHAAR_SETTLED tx
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE,
  FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_tx_shop_created
  ON transactions(shop_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tx_shop_bizdate
  ON transactions(shop_id, business_date, status);

CREATE INDEX IF NOT EXISTS idx_tx_shop_due
  ON transactions(shop_id, type, status, due_date);

CREATE TABLE IF NOT EXISTS voice_turns (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL,
  parent_turn_id TEXT,
  transcript TEXT NOT NULL DEFAULT '',
  detected_language TEXT NOT NULL DEFAULT 'hi-IN',
  intent TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 0.0,
  noise_flag INTEGER NOT NULL DEFAULT 0,
  extracted_json TEXT NOT NULL DEFAULT '{}',
  spoken_reply TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL CHECK (state IN ('COMMITTED', 'AWAITING_CLARIFICATION', 'RESOLVED', 'NOISE_RETRY', 'INFO_ONLY')),
  linked_tx_id TEXT,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_turns_shop_recent
  ON voice_turns(shop_id, created_at DESC);
