import { addDaysIst, getTodayIstIso } from '../../shared/date';
import type {
  DemoVoiceSampleDTO,
  SupportedLocale,
  TransactionStatus,
  TransactionType,
} from '../../shared/types';
import { buildFallbackBillMessage } from '../../shared/whatsapp';
import { normalizeIndianName } from '../utils/fuzzy';

export const DEMO_VOICE_SAMPLES: DemoVoiceSampleDTO[] = [
  {
    id: 'sample_hinglish_udhaar',
    label: 'Hinglish Udhaar + Due Day',
    locale: 'hi-IN',
    transcript:
      'Raju bhai ka 450 udhaar likh de, do PVC pipe aur ek valve, Monday ko yaad dilana',
    expectedIntent: 'LOG_TRANSACTION',
  },
  {
    id: 'sample_kanglish_udhaar',
    label: 'Kanglish Negated Cash + Udhaar',
    locale: 'kn-IN',
    transcript:
      'Suresh-ge dedh sau cash vandhilla, 250 udhaar haaku, spark plug change, nalle reminder set maadu',
    expectedIntent: 'LOG_TRANSACTION',
  },
  {
    id: 'sample_clarify_ambiguous',
    label: 'Ambiguous Payment Mode Guardrail',
    locale: 'hi-IN',
    transcript: 'Sharma ji ka 300 likh de',
    expectedIntent: 'CLARIFY_NEEDED',
  },
  {
    id: 'sample_settle_udhaar',
    label: 'Settle Pending Udhaar via UPI',
    locale: 'hi-IN',
    transcript: 'Sharma ji ne 850 UPI kar diya',
    expectedIntent: 'SETTLE_UDHAAR',
  },
  {
    id: 'sample_tamil_cash',
    label: 'Tamil Cash Sale',
    locale: 'ta-IN',
    transcript: 'Murugan-ku 350 cash vandhuchu, brake shoe change',
    expectedIntent: 'LOG_TRANSACTION',
  },
  {
    id: 'sample_marathi_udhaar',
    label: 'Marathi Udhaar Entry',
    locale: 'mr-IN',
    transcript: 'Patil sahebancha 500 udhaar liha, oil change',
    expectedIntent: 'LOG_TRANSACTION',
  },
  {
    id: 'sample_english_cash',
    label: 'Indian English Cash Sale',
    locale: 'en-IN',
    transcript: 'Add 250 cash from Amit for puncture repair',
    expectedIntent: 'LOG_TRANSACTION',
  },
  {
    id: 'sample_daily_summary',
    label: 'Voice Daily Hisaab Summary',
    locale: 'hi-IN',
    transcript: 'Aaj ka total hisaab bata',
    expectedIntent: 'QUERY_SUMMARY',
  },
  {
    id: 'sample_due_reminders',
    label: 'Due Reminders Check',
    locale: 'hi-IN',
    transcript: 'Aaj kiska udhaar due hai? Reminder bhej de',
    expectedIntent: 'LIST_DUE_REMINDERS',
  },
  {
    id: 'sample_voice_correction',
    label: 'Spoken Single-Field Patch',
    locale: 'hi-IN',
    transcript: 'Nahi, amount galat hai, 550 rupaye kar de',
    expectedIntent: 'CORRECT_LAST',
  },
];

export interface SeedFixture {
  shop: {
    id: string;
    name: string;
    owner_name: string;
    upi_id: string;
    default_language: SupportedLocale;
    created_at: number;
  };
  customers: Array<{
    id: string;
    shop_id: string;
    display_name: string;
    normalized_name: string;
    aliases_json: string;
    phone: string | null;
    preferred_language: SupportedLocale;
    created_at: number;
  }>;
  transactions: Array<{
    id: string;
    shop_id: string;
    customer_id: string | null;
    customer_name_snapshot: string;
    type: TransactionType;
    items_json: string;
    total_amount: number;
    status: TransactionStatus;
    due_date: string | null;
    business_date: string;
    detected_language: SupportedLocale;
    whatsapp_text: string;
    source_turn_id: string | null;
    settled_by_tx_id: string | null;
    created_at: number;
    updated_at: number;
  }>;
  voiceTurns: Array<{
    id: string;
    shop_id: string;
    parent_turn_id: string | null;
    transcript: string;
    detected_language: SupportedLocale;
    intent: 'LOG_TRANSACTION';
    confidence: number;
    noise_flag: number;
    extracted_json: string;
    spoken_reply: string;
    state: 'COMMITTED';
    linked_tx_id: string | null;
    latency_ms: number;
    created_at: number;
  }>;
}

export function buildDemoSeedFixture(
  shopId = 'demo_shop_1',
  now = Date.now(),
): SeedFixture {
  const todayIst = getTodayIstIso(now);
  const yesterdayIst = addDaysIst(todayIst, -1);
  const twoDaysAgoIst = addDaysIst(todayIst, -2);

  const shopName = 'Sharma Auto & Hardware';
  const upiId = 'sharmaauto@okicici';

  const rawCustomers = [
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

  const rawTxns = [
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

  return {
    shop: {
      id: shopId,
      name: shopName,
      owner_name: 'Rakesh Sharma',
      upi_id: upiId,
      default_language: 'hi-IN',
      created_at: now,
    },
    customers: rawCustomers.map((c) => ({
      id: c.id,
      shop_id: shopId,
      display_name: c.displayName,
      normalized_name: normalizeIndianName(c.displayName),
      aliases_json: JSON.stringify(c.aliases),
      phone: c.phone,
      preferred_language: c.lang,
      created_at: c.createdAt,
    })),
    transactions: rawTxns.map((t) => ({
      id: t.id,
      shop_id: shopId,
      customer_id: t.customerId,
      customer_name_snapshot: t.customerName,
      type: t.type,
      items_json: JSON.stringify(t.items),
      total_amount: t.totalAmount,
      status: t.status,
      due_date: t.dueDate,
      business_date: t.businessDate,
      detected_language: t.lang,
      whatsapp_text: buildFallbackBillMessage({
        shopName,
        upiId,
        customerName: t.customerName,
        type: t.type,
        totalAmount: t.totalAmount,
        items: t.items,
        dueDate: t.dueDate,
        locale: t.lang,
      }),
      source_turn_id: t.id === 'tx_seed_4' ? 'turn_seed_4' : null,
      settled_by_tx_id: null,
      created_at: t.createdAt,
      updated_at: t.createdAt,
    })),
    voiceTurns: [
      {
        id: 'turn_seed_4',
        shop_id: shopId,
        parent_turn_id: null,
        transcript: 'Rajesh Verma ka 1200 UPI aaya, do tyre tube',
        detected_language: 'hi-IN',
        intent: 'LOG_TRANSACTION',
        confidence: 0.96,
        noise_flag: 0,
        extracted_json: JSON.stringify({
          intent: 'LOG_TRANSACTION',
          customer_name: 'Rajesh Verma',
          transaction_type: 'SALE_UPI',
          total_amount_inr: 1200,
          items: [{ name: 'Tyre tube', qty: 2 }],
        }),
        spoken_reply: 'Rajesh Verma ji ka 1,200 rupaye UPI likh diya hai.',
        state: 'COMMITTED',
        linked_tx_id: 'tx_seed_4',
        latency_ms: 42,
        created_at: now - 1800_000,
      },
    ],
  };
}
