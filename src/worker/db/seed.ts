import { buildDemoSeedFixture, DEMO_VOICE_SAMPLES } from './seedData';

const INIT_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS shops (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    owner_name TEXT NOT NULL,
    upi_id TEXT NOT NULL,
    default_language TEXT NOT NULL DEFAULT 'hi-IN',
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS customers (
    id TEXT PRIMARY KEY,
    shop_id TEXT NOT NULL,
    display_name TEXT NOT NULL,
    normalized_name TEXT NOT NULL,
    aliases_json TEXT NOT NULL DEFAULT '[]',
    phone TEXT,
    preferred_language TEXT NOT NULL DEFAULT 'hi-IN',
    created_at INTEGER NOT NULL,
    FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_customers_shop_norm
    ON customers(shop_id, normalized_name)`,
  `CREATE TABLE IF NOT EXISTS transactions (
    id TEXT PRIMARY KEY,
    shop_id TEXT NOT NULL,
    customer_id TEXT,
    customer_name_snapshot TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('SALE_CASH', 'SALE_UPI', 'UDHAAR_GIVEN', 'UDHAAR_SETTLED')),
    items_json TEXT NOT NULL DEFAULT '[]',
    total_amount INTEGER NOT NULL CHECK (total_amount > 0),
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SETTLED', 'UNDONE')),
    due_date TEXT,
    business_date TEXT NOT NULL,
    detected_language TEXT NOT NULL DEFAULT 'hi-IN',
    whatsapp_text TEXT NOT NULL DEFAULT '',
    source_turn_id TEXT,
    settled_by_tx_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE,
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_tx_shop_created
    ON transactions(shop_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_tx_shop_bizdate
    ON transactions(shop_id, business_date, status)`,
  `CREATE INDEX IF NOT EXISTS idx_tx_shop_due
    ON transactions(shop_id, type, status, due_date)`,
  `CREATE TABLE IF NOT EXISTS voice_turns (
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
  )`,
  `CREATE INDEX IF NOT EXISTS idx_turns_shop_recent
    ON voice_turns(shop_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS demo_voice_samples (
    id TEXT PRIMARY KEY,
    shop_id TEXT NOT NULL,
    label TEXT NOT NULL,
    locale TEXT NOT NULL,
    transcript TEXT NOT NULL,
    expected_intent TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (shop_id) REFERENCES shops(id) ON DELETE CASCADE
  )`,
];

async function ensureSchemaInitialized(db: D1Database): Promise<void> {
  await db.batch(INIT_STATEMENTS.map((sql) => db.prepare(sql)));
}

export async function ensureDemoShopSeeded(
  db: D1Database,
  shopId: string,
): Promise<void> {
  let existing: { id: string } | null = null;
  try {
    existing = await db
      .prepare('SELECT id FROM shops WHERE id = ?')
      .bind(shopId)
      .first<{ id: string }>();
  } catch {
    await ensureSchemaInitialized(db);
  }

  if (!existing && shopId === 'demo_shop_1') {
    await resetShopToDemo(db, 'demo_shop_1');
  }
}

export async function resetShopToDemo(
  db: D1Database,
  shopId = 'demo_shop_1',
): Promise<void> {
  await ensureSchemaInitialized(db);
  const fixture = buildDemoSeedFixture(shopId, Date.now());

  const statements: D1PreparedStatement[] = [
    db.prepare('DELETE FROM demo_voice_samples WHERE shop_id = ?').bind(shopId),
    db.prepare('DELETE FROM voice_turns WHERE shop_id = ?').bind(shopId),
    db.prepare('DELETE FROM transactions WHERE shop_id = ?').bind(shopId),
    db.prepare('DELETE FROM customers WHERE shop_id = ?').bind(shopId),
    db.prepare('DELETE FROM shops WHERE id = ?').bind(shopId),
    db
      .prepare(
        `INSERT INTO shops (id, name, owner_name, upi_id, default_language, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        fixture.shop.id,
        fixture.shop.name,
        fixture.shop.owner_name,
        fixture.shop.upi_id,
        fixture.shop.default_language,
        fixture.shop.created_at,
      ),
  ];

  for (const c of fixture.customers) {
    statements.push(
      db
        .prepare(
          `INSERT INTO customers (id, shop_id, display_name, normalized_name, aliases_json, phone, preferred_language, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          c.id,
          c.shop_id,
          c.display_name,
          c.normalized_name,
          c.aliases_json,
          c.phone,
          c.preferred_language,
          c.created_at,
        ),
    );
  }

  for (const t of fixture.transactions) {
    statements.push(
      db
        .prepare(
          `INSERT INTO transactions (
             id, shop_id, customer_id, customer_name_snapshot, type, items_json,
             total_amount, status, due_date, business_date, detected_language,
             whatsapp_text, source_turn_id, settled_by_tx_id, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          t.id,
          t.shop_id,
          t.customer_id,
          t.customer_name_snapshot,
          t.type,
          t.items_json,
          t.total_amount,
          t.status,
          t.due_date,
          t.business_date,
          t.detected_language,
          t.whatsapp_text,
          t.source_turn_id,
          t.settled_by_tx_id,
          t.created_at,
          t.updated_at,
        ),
    );
  }

  for (const v of fixture.voiceTurns) {
    statements.push(
      db
        .prepare(
          `INSERT INTO voice_turns (
             id, shop_id, parent_turn_id, transcript, detected_language,
             intent, confidence, noise_flag, extracted_json, spoken_reply,
             state, linked_tx_id, latency_ms, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          v.id,
          v.shop_id,
          v.parent_turn_id,
          v.transcript,
          v.detected_language,
          v.intent,
          v.confidence,
          v.noise_flag,
          v.extracted_json,
          v.spoken_reply,
          v.state,
          v.linked_tx_id,
          v.latency_ms,
          v.created_at,
        ),
    );
  }

  DEMO_VOICE_SAMPLES.forEach((s, index) => {
    statements.push(
      db
        .prepare(
          `INSERT INTO demo_voice_samples (id, shop_id, label, locale, transcript, expected_intent, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          s.id,
          shopId,
          s.label,
          s.locale,
          s.transcript,
          s.expectedIntent,
          index + 1,
        ),
    );
  });

  await db.batch(statements);
}
