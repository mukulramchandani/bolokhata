INSERT OR IGNORE INTO shops (id, name, owner_name, upi_id, default_language, created_at)
VALUES (
  'demo_shop_1',
  'Sharma Auto & Hardware',
  'Rakesh Sharma',
  'sharmaauto@okicici',
  'hi-IN',
  CAST(unixepoch('now') * 1000 AS INTEGER)
);

INSERT OR IGNORE INTO customers (id, shop_id, display_name, normalized_name, aliases_json, phone, preferred_language, created_at)
VALUES
  ('cust_raju', 'demo_shop_1', 'Raju Bhai', 'raju', '["Rajju","Raju plumber","Raju"]', '9876543210', 'hi-IN', CAST((unixepoch('now') - 86400 * 5) * 1000 AS INTEGER)),
  ('cust_rajesh', 'demo_shop_1', 'Rajesh Verma', 'rajes werma', '["Rajesh","Rajesh mechanic"]', '9876543211', 'hi-IN', CAST((unixepoch('now') - 86400 * 4) * 1000 AS INTEGER)),
  ('cust_sharma', 'demo_shop_1', 'Sharma Ji', 'sarma', '["Sarma ji","Gupta Sharma","Sharma"]', '9876543212', 'hi-IN', CAST((unixepoch('now') - 86400 * 3) * 1000 AS INTEGER)),
  ('cust_suresh', 'demo_shop_1', 'Suresh Gowda', 'sures gowda', '["Suresh","Suresh Anna"]', '9876543213', 'kn-IN', CAST((unixepoch('now') - 86400 * 2) * 1000 AS INTEGER)),
  ('cust_murugan', 'demo_shop_1', 'Murugan', 'murugan', '["Muruga","Murugan Anna"]', '9876543214', 'ta-IN', CAST((unixepoch('now') - 86400) * 1000 AS INTEGER));

INSERT OR IGNORE INTO transactions (
  id, shop_id, customer_id, customer_name_snapshot, type, items_json,
  total_amount, status, due_date, business_date, detected_language,
  whatsapp_text, source_turn_id, settled_by_tx_id, created_at, updated_at
)
VALUES
  (
    'tx_seed_1',
    'demo_shop_1',
    'cust_sharma',
    'Sharma Ji',
    'UDHAAR_GIVEN',
    '[{"name":"Brake pad","qty":1},{"name":"Engine oil","qty":1}]',
    850,
    'ACTIVE',
    date('now', '+330 minutes'),
    date('now', '+330 minutes', '-2 days'),
    'hi-IN',
    'Namaste Sharma Ji, Sharma Auto & Hardware par aapka ₹850 ka udhaar (1x Brake pad, 1x Engine oil) aaj due hai. Kripya UPI se payment karein: upi://pay?pa=sharmaauto@okicici&pn=Sharma%20Auto%20%26%20Hardware&am=850&cu=INR&tn=Udhaar%20Sharma%20Ji — Dhanyavaad!',
    NULL,
    NULL,
    CAST((unixepoch('now') - 7200) * 1000 AS INTEGER),
    CAST((unixepoch('now') - 7200) * 1000 AS INTEGER)
  ),
  (
    'tx_seed_2',
    'demo_shop_1',
    'cust_suresh',
    'Suresh Gowda',
    'UDHAAR_GIVEN',
    '[{"name":"Clutch wire","qty":1}]',
    600,
    'ACTIVE',
    date('now', '+330 minutes'),
    date('now', '+330 minutes', '-1 days'),
    'kn-IN',
    'Namaskara Suresh Gowda avare, Sharma Auto & Hardware nalli ₹600 udhaar (1x Clutch wire) ivattu due ide. Dayavittu UPI moolaka pay maadi: upi://pay?pa=sharmaauto@okicici&pn=Sharma%20Auto%20%26%20Hardware&am=600&cu=INR&tn=Udhaar%20Suresh%20Gowda — Dhanyavaadagalu!',
    NULL,
    NULL,
    CAST((unixepoch('now') - 5400) * 1000 AS INTEGER),
    CAST((unixepoch('now') - 5400) * 1000 AS INTEGER)
  ),
  (
    'tx_seed_3',
    'demo_shop_1',
    'cust_murugan',
    'Murugan',
    'SALE_CASH',
    '[{"name":"Chain sprocket tune","qty":1}]',
    350,
    'ACTIVE',
    NULL,
    date('now', '+330 minutes'),
    'ta-IN',
    'Vanakkam Murugan anna, Sharma Auto & Hardware bill: 1x Chain sprocket tune — ₹350 Cash paid. Nandri!',
    NULL,
    NULL,
    CAST((unixepoch('now') - 3600) * 1000 AS INTEGER),
    CAST((unixepoch('now') - 3600) * 1000 AS INTEGER)
  ),
  (
    'tx_seed_4',
    'demo_shop_1',
    'cust_rajesh',
    'Rajesh Verma',
    'SALE_UPI',
    '[{"name":"Tyre tube","qty":2}]',
    1200,
    'ACTIVE',
    NULL,
    date('now', '+330 minutes'),
    'hi-IN',
    'Namaste Rajesh Verma ji, Sharma Auto & Hardware bill: 2x Tyre tube — ₹1,200 UPI se prapt hua. Dhanyavaad!',
    NULL,
    NULL,
    CAST((unixepoch('now') - 1800) * 1000 AS INTEGER),
    CAST((unixepoch('now') - 1800) * 1000 AS INTEGER)
  );
