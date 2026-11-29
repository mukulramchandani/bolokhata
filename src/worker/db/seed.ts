import { addDaysIst, getTodayIstIso } from '../../shared/date';
import { buildFallbackBillMessage } from '../../shared/whatsapp';
import { normalizeIndianName } from '../utils/fuzzy';

export async function ensureDemoShopSeeded(
  db: D1Database,
  shopId: string,
): Promise<void> {
  const existing = await db
    .prepare('SELECT id FROM shops WHERE id = ?')
    .bind(shopId)
    .first<{ id: string }>();

  if (!existing && shopId === 'demo_shop_1') {
    await resetShopToDemo(db, 'demo_shop_1');
  }
}

export async function resetShopToDemo(
  db: D1Database,
  shopId: string = 'demo_shop_1',
): Promise<void> {
  const now = Date.now();
  const todayIst = getTodayIstIso(now);
  const yesterdayIst = addDaysIst(todayIst, -1);
  const twoDaysAgoIst = addDaysIst(todayIst, -2);

  const shopName = 'Sharma Auto & Hardware';
  const upiId = 'sharmaauto@okicici';

  const seedCustomers = [
    {
      id: 'cust_raju',
      displayName: 'Raju Bhai',
      aliases: ['Rajju', 'Raju plumber', 'Raju'],
      phone: '9876543210',
      lang: 'hi-IN' as const,
      createdAt: now - 5 * 86400_000,
    },
    {
      id: 'cust_rajesh',
      displayName: 'Rajesh Verma',
      aliases: ['Rajesh', 'Rajesh mechanic'],
      phone: '9876543211',
      lang: 'hi-IN' as const,
      createdAt: now - 4 * 86400_000,
    },
    {
      id: 'cust_sharma',
      displayName: 'Sharma Ji',
      aliases: ['Sarma ji', 'Gupta Sharma', 'Sharma'],
      phone: '9876543212',
      lang: 'hi-IN' as const,
      createdAt: now - 3 * 86400_000,
    },
    {
      id: 'cust_suresh',
      displayName: 'Suresh Gowda',
      aliases: ['Suresh', 'Suresh Anna'],
      phone: '9876543213',
      lang: 'kn-IN' as const,
      createdAt: now - 2 * 86400_000,
    },
    {
      id: 'cust_murugan',
      displayName: 'Murugan',
      aliases: ['Muruga', 'Murugan Anna'],
      phone: '9876543214',
      lang: 'ta-IN' as const,
      createdAt: now - 86400_000,
    },
  ];

  const seedTxns = [
    {
      id: 'tx_seed_1',
      customerId: 'cust_sharma',
      customerName: 'Sharma Ji',
      type: 'UDHAAR_GIVEN' as const,
      items: [
        { name: 'Brake pad', qty: 1 },
        { name: 'Engine oil', qty: 1 },
      ],
      totalAmount: 850,
      status: 'ACTIVE' as const,
      dueDate: todayIst,
      businessDate: twoDaysAgoIst,
      lang: 'hi-IN' as const,
      createdAt: now - 7200_000,
    },
    {
      id: 'tx_seed_2',
      customerId: 'cust_suresh',
      customerName: 'Suresh Gowda',
      type: 'UDHAAR_GIVEN' as const,
      items: [{ name: 'Clutch wire', qty: 1 }],
      totalAmount: 600,
      status: 'ACTIVE' as const,
      dueDate: todayIst,
      businessDate: yesterdayIst,
      lang: 'kn-IN' as const,
      createdAt: now - 5400_000,
    },
    {
      id: 'tx_seed_3',
      customerId: 'cust_murugan',
      customerName: 'Murugan',
      type: 'SALE_CASH' as const,
      items: [{ name: 'Chain sprocket tune', qty: 1 }],
      totalAmount: 350,
      status: 'ACTIVE' as const,
      dueDate: null,
      businessDate: todayIst,
      lang: 'ta-IN' as const,
      createdAt: now - 3600_000,
    },
    {
      id: 'tx_seed_4',
      customerId: 'cust_rajesh',
      customerName: 'Rajesh Verma',
      type: 'SALE_UPI' as const,
      items: [{ name: 'Tyre tube', qty: 2 }],
      totalAmount: 1200,
      status: 'ACTIVE' as const,
      dueDate: null,
      businessDate: todayIst,
      lang: 'hi-IN' as const,
      createdAt: now - 1800_000,
    },
  ];

  const statements: D1PreparedStatement[] = [
    db.prepare('DELETE FROM voice_turns WHERE shop_id = ?').bind(shopId),
    db.prepare('DELETE FROM transactions WHERE shop_id = ?').bind(shopId),
    db.prepare('DELETE FROM customers WHERE shop_id = ?').bind(shopId),
    db.prepare('DELETE FROM shops WHERE id = ?').bind(shopId),
    db
      .prepare(
        `INSERT INTO shops (id, name, owner_name, upi_id, default_language, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(shopId, shopName, 'Rakesh Sharma', upiId, 'hi-IN', now),
  ];

  for (const c of seedCustomers) {
    statements.push(
      db
        .prepare(
          `INSERT INTO customers (id, shop_id, display_name, normalized_name, aliases_json, phone, preferred_language, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          c.id,
          shopId,
          c.displayName,
          normalizeIndianName(c.displayName),
          JSON.stringify(c.aliases),
          c.phone,
          c.lang,
          c.createdAt,
        ),
    );
  }

  for (const t of seedTxns) {
    const whatsappText = buildFallbackBillMessage({
      shopName,
      upiId,
      customerName: t.customerName,
      type: t.type,
      totalAmount: t.totalAmount,
      items: t.items,
      dueDate: t.dueDate,
      locale: t.lang,
    });
    statements.push(
      db
        .prepare(
          `INSERT INTO transactions (
             id, shop_id, customer_id, customer_name_snapshot, type, items_json,
             total_amount, status, due_date, business_date, detected_language,
             whatsapp_text, source_turn_id, settled_by_tx_id, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)`,
        )
        .bind(
          t.id,
          shopId,
          t.customerId,
          t.customerName,
          t.type,
          JSON.stringify(t.items),
          t.totalAmount,
          t.status,
          t.dueDate,
          t.businessDate,
          t.lang,
          whatsappText,
          t.createdAt,
          t.createdAt,
        ),
    );
  }

  await db.batch(statements);
}
