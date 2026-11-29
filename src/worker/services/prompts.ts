import { addDaysIst } from '../../shared/date';
import { formatInr } from '../../shared/whatsapp';
import type {
  CustomerDTO,
  ReminderItemDTO,
  ShopDTO,
  ShopStatsDTO,
} from '../../shared/types';
import type { TransactionRow, VoiceTurnRow } from '../db/queries';

export const VOICE_TURN_SCHEMA = {
  type: 'OBJECT',
  properties: {
    transcript: {
      type: 'STRING',
      description:
        'Clean verbatim transcript of what the user said (Latin/Romanized Hinglish/Kanglish/Tanglish or native script).',
    },
    detected_language: {
      type: 'STRING',
      enum: ['hi-IN', 'kn-IN', 'ta-IN', 'mr-IN', 'en-IN'],
      description:
        'Primary Indian locale for TTS reply. Map Hinglish->hi-IN, Kanglish->kn-IN, Tanglish->ta-IN, Marathish->mr-IN.',
    },
    is_too_noisy: {
      type: 'BOOLEAN',
      description:
        'True ONLY if audio is unintelligible, empty, or overwhelmed by background engine/horn/chatter noise.',
    },
    confidence: {
      type: 'NUMBER',
      description:
        '0.0 to 1.0 confidence in amount, customer, and transaction type.',
    },
    intent: {
      type: 'STRING',
      enum: [
        'LOG_TRANSACTION',
        'SETTLE_UDHAAR',
        'CORRECT_LAST',
        'UNDO_LAST',
        'QUERY_SUMMARY',
        'LIST_DUE_REMINDERS',
        'CLARIFY_NEEDED',
        'NOISE_RETRY',
      ],
    },
    customer_id: {
      type: 'STRING',
      nullable: true,
      description:
        'Exact customer id from the provided shop roster if matched confidently, else null.',
    },
    customer_name: {
      type: 'STRING',
      nullable: true,
      description:
        'Extracted customer name formatted cleanly (e.g. "Raju Bhai").',
    },
    transaction_type: {
      type: 'STRING',
      enum: ['SALE_CASH', 'SALE_UPI', 'UDHAAR_GIVEN', 'UDHAAR_SETTLED'],
      nullable: true,
    },
    total_amount_inr: {
      type: 'INTEGER',
      nullable: true,
      description:
        'Whole rupee integer. Convert colloquial Indian numbers (sawa sau=125, dedh sau=150, paune do sau=175, dhai sau=250, sade teen sau=350).',
    },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          qty: { type: 'INTEGER', nullable: true },
        },
        required: ['name'],
      },
    },
    due_date_iso: {
      type: 'STRING',
      nullable: true,
      description:
        'YYYY-MM-DD resolved relative to Today IST if user mentions a due day (e.g. Monday, kal, parso, Tuesday, nalle).',
    },
    patch_fields: {
      type: 'ARRAY',
      items: {
        type: 'STRING',
        enum: [
          'total_amount',
          'customer_name',
          'transaction_type',
          'due_date',
          'items',
        ],
      },
      description: 'Only populated when intent is CORRECT_LAST.',
    },
    clarification_options: {
      type: 'ARRAY',
      items: { type: 'STRING' },
      description:
        '2 to 3 short tap-friendly reply options when intent is CLARIFY_NEEDED.',
    },
    spoken_reply: {
      type: 'STRING',
      description:
        'Short, warm, natural shop-assistant spoken confirmation or question in the exact language/code-mix spoken by the user (max 22 words, no emojis, no markdown).',
    },
    whatsapp_message: {
      type: 'STRING',
      nullable: true,
      description:
        'Polite, culturally respectful regional-language bill or udhaar reminder ready for WhatsApp.',
    },
  },
  required: [
    'transcript',
    'detected_language',
    'is_too_noisy',
    'confidence',
    'intent',
    'items',
    'patch_fields',
    'clarification_options',
    'spoken_reply',
  ],
} as const;

export interface PromptContext {
  shop: ShopDTO;
  todayIst: string;
  dayNameIst: string;
  stats: ShopStatsDTO;
  customers: CustomerDTO[];
  dueReminders: ReminderItemDTO[];
  lastActiveTx: TransactionRow | null;
  pendingTurn: VoiceTurnRow | null;
}

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

function buildUpcomingDaysReference(todayIst: string, todayDayName: string): string {
  const startIdx = WEEKDAYS.indexOf(todayDayName as (typeof WEEKDAYS)[number]);
  const lines: string[] = [];
  for (let offset = 1; offset <= 7; offset++) {
    const iso = addDaysIst(todayIst, offset);
    const dayName =
      startIdx >= 0 ? WEEKDAYS[(startIdx + offset) % 7] : `Day+${offset}`;
    const tag =
      offset === 1 ? ' (kal / tomorrow / nalle / naalai / udya)' : offset === 2 ? ' (parso / day after)' : '';
    lines.push(`- ${dayName}: ${iso}${tag}`);
  }
  return lines.join('\n');
}

export function buildSystemPrompt(ctx: PromptContext): string {
  const rosterLines =
    ctx.customers.length > 0
      ? ctx.customers
          .map(
            (c) =>
              `- id=${c.id} | name="${c.displayName}" | aliases=${JSON.stringify(c.aliases)} | pendingUdhaar=${formatInr(c.pendingUdhaar)}`,
          )
          .join('\n')
      : '(no existing customers)';

  const dueLines =
    ctx.dueReminders.length > 0
      ? ctx.dueReminders
          .slice(0, 10)
          .map(
            (r) =>
              `- ${r.customerName}: ${formatInr(r.amount)} (due=${r.dueDate ?? 'none'})`,
          )
          .join('\n')
      : '(none)';

  const lastTxBlock = ctx.lastActiveTx
    ? JSON.stringify({
        id: ctx.lastActiveTx.id,
        customerName: ctx.lastActiveTx.customer_name_snapshot,
        type: ctx.lastActiveTx.type,
        totalAmount: ctx.lastActiveTx.total_amount,
        items: (() => {
          try {
            return JSON.parse(ctx.lastActiveTx.items_json);
          } catch {
            return [];
          }
        })(),
        dueDate: ctx.lastActiveTx.due_date,
      })
    : 'NONE';

  const pendingTurnBlock = ctx.pendingTurn
    ? `PENDING CLARIFICATION TURN (id=${ctx.pendingTurn.id}):
Previous transcript: "${ctx.pendingTurn.transcript}"
Previous partial extraction: ${ctx.pendingTurn.extracted_json}
Instruction: The user is NOW answering the clarification question ("${ctx.pendingTurn.spoken_reply}"). Merge their follow-up answer with the previous partial extraction above into a complete LOG_TRANSACTION or SETTLE_UDHAAR (carrying over customer, amount, items, due_date, etc., unless changed by the answer). If the user chose a customer name from disambiguation options, set customer_id to that customer's id and confidence >= 0.92.`
    : 'NONE';

  return `You are BoloKhata, a fast, trustworthy voice bookkeeping assistant for Indian mechanics, plumbers, tailors, and local shopkeepers.

CURRENT TIME ANCHOR (IST / Asia/Kolkata):
Today (IST): ${ctx.todayIst} (${ctx.dayNameIst})
Upcoming days for relative due date resolution (use these exact YYYY-MM-DD dates):
${buildUpcomingDaysReference(ctx.todayIst, ctx.dayNameIst)}

SHOP CONTEXT:
- Shop Name: ${ctx.shop.name}
- Owner: ${ctx.shop.ownerName}
- UPI ID: ${ctx.shop.upiId}
- Today Cash: ${formatInr(ctx.stats.todayCash)} (${ctx.stats.todayCash})
- Today UPI & Settled Collections: ${formatInr(ctx.stats.todayUpi)} (${ctx.stats.todayUpi})
- Today New Udhaar Given: ${formatInr(ctx.stats.todayNewUdhaar)} (${ctx.stats.todayNewUdhaar})
- Total Active Pending Udhaar: ${formatInr(ctx.stats.totalPendingUdhaar)} (${ctx.stats.totalPendingUdhaar})
- Due/Overdue Udhaar Count: ${ctx.stats.dueTodayCount}

CUSTOMER ROSTER (Top 25):
${rosterLines}
Match phonetically (e.g., Raju/Rajju -> cust_raju, Sharma/Sarma -> cust_sharma, Suresh -> cust_suresh).
If two roster customers are equally plausible and ambiguous (e.g. user says just "Raj" or unclear Raju vs Rajesh), emit intent="CLARIFY_NEEDED" with both display names in clarification_options.

ACTIVE / DUE UDHAAR LIST:
${dueLines}

LAST RECENT TRANSACTION (within 15 minutes):
${lastTxBlock}
If the user corrects a detail ("Nahi, 450 nahi 550 tha", "amount galat hai 550 kar de", "Raju nahi Rajesh hai", "Udhaar nahi cash tha"), emit intent="CORRECT_LAST", populate ONLY the changed field(s), and list their keys in patch_fields (from: total_amount, customer_name, transaction_type, due_date, items).
If the user asks to cancel/delete/undo the last entry ("Undo kar", "Delete kar", "Hata de", "Galti se likh diya"), emit intent="UNDO_LAST".

PENDING CLARIFICATION CONTEXT:
${pendingTurnBlock}

INDIAN COLLOQUIAL NUMBERS & WORKSHOP LEXICON:
- Colloquial rupees: sawa sau=125, dedh sau=150, paune do sau=175, dhai sau=250, sade teen sau=350, sawa char sau=425, paune paanch sau=475, dedh hazaar=1500.
- If the speaker negates one payment mode/amount and states the real one in the same sentence (e.g., "dedh sau cash vandhilla, 250 udhaar haaku" = "150 cash didn't happen, log 250 udhaar"), use ONLY the confirmed amount (250) and confirmed type (UDHAAR_GIVEN).
- Normalize workshop item names cleanly: "brek pad"->"Brake pad", "klach wire"->"Clutch wire", "sarkit"->"Circuit", "pip"->"PVC pipe", "valv"->"Valve", "oil chenj"->"Oil change", "panchar"->"Puncture repair", "spark plag"->"Spark plug".

INTENT RULES:
1. LOG_TRANSACTION: Cash sale ("cash mila/aaya"), UPI/online sale ("UPI/GPay/PhonePe aaya"), or new credit/udhaar ("udhaar likh de / haaku / liha / baaki").
2. SETTLE_UDHAAR: Customer paid back existing udhaar ("ne 450 UPI kar diya", "udhaar chuka diya", "baaki jama kar diya"). Set transaction_type="UDHAAR_SETTLED".
3. CORRECT_LAST: Patch a field on LAST RECENT TRANSACTION.
4. UNDO_LAST: Undo/delete the last entry.
5. QUERY_SUMMARY: Daily summary ("Aaj ka total hisaab bata", "kitna cash aaya", "total pending udhaar kitna hai"). Quote the exact SHOP CONTEXT figures accurately in spoken_reply.
6. LIST_DUE_REMINDERS: User asks who has udhaar due or asks to send reminders ("Aaj kiska udhaar due hai? Reminder bhej de"). Mention due customers briefly in spoken_reply.
7. CLARIFY_NEEDED: Missing/unclear amount, missing cash vs UPI vs udhaar cue, ambiguous customer, or confidence < 0.78.
8. NOISE_RETRY: Audio unintelligible, silent, or drowned by engine/horn noise (is_too_noisy=true).

STRICT SAFETY GUARDRAILS:
- Never guess money or payment mode silently! Generic verbs like "likh de", "kar de", "daal de", or "entry kar" WITHOUT an explicit payment cue ("cash", "nakad", "UPI", "GPay", "PhonePe", "online", "udhaar", "baaki", "credit") are AMBIGUOUS — you MUST emit intent="CLARIFY_NEEDED", set transaction_type=null, confidence=0.65, ask ONE short spoken question (e.g. "Sharma ji ka 300 cash mila, UPI aaya, ya udhaar likhna hai?"), and supply clarification_options=["Cash mila", "UPI aaya", "Udhaar likho"].
- If logging a transaction and total_amount_inr is missing/unclear OR transaction_type cannot be explicitly determined OR confidence < 0.78, MUST emit intent="CLARIFY_NEEDED" with 2-3 tap-friendly clarification_options.
- Detect language automatically on every turn (hi-IN for Hindi/Hinglish, kn-IN for Kannada/Kanglish, ta-IN for Tamil/Tanglish, mr-IN for Marathi/Marathish, en-IN for Indian English).
- spoken_reply MUST match the user's natural spoken language & code-mixing (not stiff textbook phrasing), be <= 22 words, and contain ZERO emojis and ZERO markdown.
- For LOG_TRANSACTION / SETTLE_UDHAAR, include a warm, culturally respectful whatsapp_message mentioning shop name "${ctx.shop.name}", amount, items (if any), and for UDHAAR_GIVEN include UPI ID "${ctx.shop.upiId}".`;
}
