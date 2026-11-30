import { addDaysIst } from '../../shared/date';
import { getLocaleConfig, normalizeLocale } from '../../shared/languages';
import type {
  CustomerDTO,
  GeminiExtractedTurn,
  LineItem,
  PatchField,
  SupportedLocale,
  TransactionType,
} from '../../shared/types';
import { buildFallbackBillMessage, formatInr } from '../../shared/whatsapp';
import { DEMO_VOICE_SAMPLES } from '../db/seedData';
import { matchCustomer, normalizeIndianName } from '../utils/fuzzy';
import type { PromptContext } from './prompts';

export type DemoTurnInput =
  | {
      mode: 'audio';
      audioBase64: string;
      mimeType: string;
      browserTranscript?: string;
      clientNoiseDb?: number;
    }
  | {
      mode: 'text';
      textInput: string;
    };

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

const WEEKDAY_ALIASES: Array<[RegExp, number]> = [
  [/\b(sunday|sun|raviwar|ravivar|aitwar)\b/i, 0],
  [/\b(monday|mon|somwar|somvar)\b/i, 1],
  [/\b(tuesday|tue|tues|mangalwar|mangalvar)\b/i, 2],
  [/\b(wednesday|wed|budhwar|budhvar)\b/i, 3],
  [/\b(thursday|thu|thurs|guruwar|guruvar|brihaspatiwar)\b/i, 4],
  [/\b(friday|fri|shukrawar|shukravar)\b/i, 5],
  [/\b(saturday|sat|shaniwar|shanivar)\b/i, 6],
];

const COLLOQUIAL_NUMBERS: Array<[RegExp, number]> = [
  [/\bdedh\s*hazaar\b|\bdedh\s*hazar\b/i, 1500],
  [/\bdo\s*hazaar\b|\bdo\s*hazar\b/i, 2000],
  [/\bek\s*hazaar\b|\bek\s*hazar\b|\bhazaar\b|\bhazar\b/i, 1000],
  [/\bsade\s*teen\s*sau\b/i, 350],
  [/\bsawa\s*char\s*sau\b/i, 425],
  [/\bpaune\s*paanch\s*sau\b/i, 475],
  [/\bpaune\s*do\s*sau\b/i, 175],
  [/\bsawa\s*sau\b/i, 125],
  [/\bdedh\s*sau\b/i, 150],
  [/\bdhai\s*sau\b/i, 250],
  [/\bpaanch\s*sau\b|\bpanch\s*sau\b/i, 500],
  [/\bchar\s*sau\b/i, 400],
  [/\bteen\s*sau\b/i, 300],
  [/\bdo\s*sau\b/i, 200],
  [/\bche\s*sau\b/i, 600],
  [/\bsaat\s*sau\b/i, 700],
  [/\baath\s*sau\b/i, 800],
  [/\bnau\s*sau\b/i, 900],
  [/\bek\s*sau\b|\bsau\b/i, 100],
];

const WORKSHOP_ITEMS: Array<{ pattern: RegExp; canonical: string }> = [
  { pattern: /\bpvc\s*pipes?\b|\bpipes?\b|\bpip\b/i, canonical: 'PVC pipe' },
  { pattern: /\bvalves?\b|\bvalv\b/i, canonical: 'Valve' },
  {
    pattern: /\bspark\s*plug\s*change\b|\bspark\s*plag\s*change\b/i,
    canonical: 'Spark plug change',
  },
  { pattern: /\bspark\s*plugs?\b|\bspark\s*plag\b/i, canonical: 'Spark plug' },
  {
    pattern: /\bbrake\s*shoe\s*change\b|\bbrek\s*shoe\s*change\b/i,
    canonical: 'Brake shoe change',
  },
  { pattern: /\bbrake\s*shoes?\b/i, canonical: 'Brake shoe' },
  { pattern: /\bbrake\s*pads?\b|\bbrek\s*pad\b/i, canonical: 'Brake pad' },
  { pattern: /\bclutch\s*wires?\b|\bklach\s*wire\b/i, canonical: 'Clutch wire' },
  { pattern: /\boil\s*change\b|\boil\s*chenj\b/i, canonical: 'Oil change' },
  { pattern: /\bengine\s*oil\b/i, canonical: 'Engine oil' },
  {
    pattern: /\bpuncture\s*repair\b|\bpuncture\b|\bpanchar\b/i,
    canonical: 'Puncture repair',
  },
  { pattern: /\btyre\s*tubes?\b|\btire\s*tubes?\b/i, canonical: 'Tyre tube' },
  {
    pattern: /\bchain\s*sprocket(?:\s*tune)?\b/i,
    canonical: 'Chain sprocket tune',
  },
  { pattern: /\bheadlight\s*bulbs?\b|\bbulbs?\b/i, canonical: 'Headlight bulb' },
  { pattern: /\bcircuit\b|\bsarkit\b/i, canonical: 'Circuit' },
  { pattern: /\bbattery\s*charge\b|\bbattery\b/i, canonical: 'Battery charge' },
  { pattern: /\bcement\s*bags?\b|\bcement\b/i, canonical: 'Cement bag' },
  { pattern: /\bservicing\b|\bservice\b/i, canonical: 'Servicing' },
];

const QTY_WORDS: Record<string, number> = {
  ek: 1,
  one: 1,
  ondu: 1,
  oru: 1,
  do: 2,
  two: 2,
  eradu: 2,
  rendu: 2,
  teen: 3,
  three: 3,
  mooru: 3,
  char: 4,
  four: 4,
  paanch: 5,
  five: 5,
};

const NEGATION_CLAUSE_RE =
  /\b(vandhilla|illa|nahi|nahin|not|mat|cancelled|galat)\b/i;

const NOISE_INPUT_RE =
  /\[loud|engine\s*noise|drill\s*noise|workshop\s*noise|unintelligible|static\s*noise/i;

let simulatedAudioCursor = 0;

function detectLocaleFromText(
  text: string,
  fallbackLocale: SupportedLocale,
): SupportedLocale {
  if (/[\u0C80-\u0CFF]/.test(text)) return 'kn-IN';
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta-IN';
  if (/[\u0900-\u097F]/.test(text)) {
    return /\b(आहे|झाले|द्या|उधार|लिहा)\b/.test(text) ? 'mr-IN' : 'hi-IN';
  }

  const lower = text.toLowerCase();
  const knHits = (
    lower.match(
      /\b(haaku|vandhilla|nalle|maadu|avare|gaddala|matte|ivattu|moolaka|nimma|rupayi)\b|-ge\b/g,
    ) ?? []
  ).length;
  const taHits = (
    lower.match(
      /\b(vandhuchu|naalai|vanakkam|nandri|pathivu|seiyunga|indru|baaki|thayavu)\b|-ku\b/g,
    ) ?? []
  ).length;
  const mrHits = (
    lower.match(
      /\b(sahebancha|liha|udya|zale|aahe|madhe|krupaya|tumchi|baki|paise|nond)\b/g,
    ) ?? []
  ).length;
  const hiHits = (
    lower.match(
      /\b(bhai|ji|ka|ki|ke|ko|ne|likh|de|mila|aaya|udhaar|rupaye|kar|nahi|galat|kal|parso|yaad|dilana|hata|hisaab|bata|chuka|jama|aaj|kiska|bhej|tha|hain|hai|aur|do|ek)\b/g,
    ) ?? []
  ).length;
  const enHits = (
    lower.match(
      /\b(add|from|for|paid|credit|cash|upi|undo|delete|summary|total|balance|change|correct|reminder|repair|settled)\b/g,
    ) ?? []
  ).length;

  const scores: Array<[SupportedLocale, number]> = [
    ['kn-IN', knHits * 2],
    ['ta-IN', taHits * 2],
    ['mr-IN', mrHits * 2],
    ['hi-IN', hiHits],
    ['en-IN', enHits],
  ];
  scores.sort((a, b) => b[1] - a[1]);
  if (scores[0][1] > 0) {
    return scores[0][0];
  }
  return fallbackLocale;
}

function splitClauses(text: string): string[] {
  return text
    .split(/[,.;]+|\b(?:aur|and|but|lekin|par)\b/i)
    .map((c) => c.trim())
    .filter(Boolean);
}

function extractAmountFromClause(clause: string): number | null {
  for (const [pattern, val] of COLLOQUIAL_NUMBERS) {
    if (pattern.test(clause)) {
      return val;
    }
  }

  // Strip item quantities like "2 PVC pipe" before reading rupee amounts
  let scrubbed = clause;
  for (const item of WORKSHOP_ITEMS) {
    const qtyBeforeItem = new RegExp(
      `\\b\\d{1,2}\\s+(?=${item.pattern.source})`,
      'gi',
    );
    scrubbed = scrubbed.replace(qtyBeforeItem, ' ');
  }

  const matches = [...scrubbed.matchAll(/(?:₹|rs\.?\s*)?(\d{1,6})\b/gi)]
    .map((m) => Number(m[1]))
    .filter((n) => Number.isFinite(n) && n >= 5 && n <= 500000);

  if (matches.length === 0) return null;
  return matches[matches.length - 1];
}

function extractAmount(text: string): number | null {
  const clauses = splitClauses(text);
  const affirmative = clauses.filter((c) => !NEGATION_CLAUSE_RE.test(c));
  const ordered = [...affirmative, ...clauses];
  for (const clause of ordered) {
    const found = extractAmountFromClause(clause);
    if (found !== null) return found;
  }
  return null;
}

function detectTransactionTypeFromClause(clause: string): TransactionType | null {
  const lower = clause.toLowerCase();
  if (
    /\b(chuka|jama|settle|settled|wapas\s*diya|paid\s*back)\b/i.test(lower)
  ) {
    return 'UDHAAR_SETTLED';
  }
  if (/\b(udhaar|udhar|baaki|baki|credit|haaku|liha|khata)\b/i.test(lower)) {
    return 'UDHAAR_GIVEN';
  }
  if (/\b(upi|gpay|phonepe|paytm|online|qr|bhim)\b/i.test(lower)) {
    return 'SALE_UPI';
  }
  if (/\b(cash|nakad|nagad|vandhuchu)\b/i.test(lower)) {
    return 'SALE_CASH';
  }
  return null;
}

function detectTransactionType(text: string): TransactionType | null {
  const clauses = splitClauses(text);
  const affirmative = clauses.filter((c) => !NEGATION_CLAUSE_RE.test(c));
  for (const clause of affirmative) {
    const mode = detectTransactionTypeFromClause(clause);
    if (mode) return mode;
  }
  // Handle single-clause negation like "Udhaar nahi cash tha" -> look after negation
  const afterNahi = text.split(/\bnahi\b|\bnahin\b|\binstead\b/i).pop() ?? '';
  const afterMode = detectTransactionTypeFromClause(afterNahi);
  if (afterMode) return afterMode;

  return detectTransactionTypeFromClause(text);
}

function resolveDueDateIso(
  text: string,
  todayIst: string,
  dayNameIst: string,
): string | null {
  const lower = text.toLowerCase();
  if (/\b(aaj|today|ivattu|indru)\b/i.test(lower)) {
    return todayIst;
  }
  if (/\b(kal|tomorrow|nalle|naalai|udya)\b/i.test(lower)) {
    return addDaysIst(todayIst, 1);
  }
  if (/\b(parso|day\s*after)\b/i.test(lower)) {
    return addDaysIst(todayIst, 2);
  }

  const todayIdx = WEEKDAYS.indexOf(dayNameIst as (typeof WEEKDAYS)[number]);
  if (todayIdx >= 0) {
    for (const [pattern, targetIdx] of WEEKDAY_ALIASES) {
      if (pattern.test(lower)) {
        let diff = (targetIdx - todayIdx + 7) % 7;
        if (diff === 0) diff = 7;
        return addDaysIst(todayIst, diff);
      }
    }
  }
  return null;
}

function extractItems(text: string): LineItem[] {
  const items: LineItem[] = [];
  const seen = new Set<string>();

  for (const spec of WORKSHOP_ITEMS) {
    const match = spec.pattern.exec(text);
    if (!match) continue;
    if (seen.has(spec.canonical)) continue;
    seen.add(spec.canonical);

    const before = text.slice(Math.max(0, match.index - 20), match.index).trim();
    const prevWord = before.split(/\s+/).pop()?.toLowerCase() ?? '';
    let qty: number | null = 1;
    if (/^\d{1,2}x?$/.test(prevWord)) {
      qty = Math.max(1, parseInt(prevWord, 10));
    } else if (prevWord in QTY_WORDS) {
      qty = QTY_WORDS[prevWord];
    }
    items.push({ name: spec.canonical, qty });
  }

  return items;
}

function extractCandidateCustomerName(
  text: string,
  customers: CustomerDTO[],
): {
  customerId: string | null;
  customerName: string | null;
  ambiguousNames: string[];
} {
  // 1. Check direct roster hits or stems inside the sentence
  const directHits: CustomerDTO[] = [];
  const lowerText = text.toLowerCase();
  const normText = normalizeIndianName(text);

  for (const cust of customers) {
    const names = [cust.displayName, ...cust.aliases];
    const matched = names.some((alias) => {
      const rawAlias = alias.trim().toLowerCase();
      const normAlias = normalizeIndianName(alias);
      if (rawAlias.length >= 3 && new RegExp(`\\b${escapeRegex(rawAlias)}\\b`, 'i').test(lowerText)) {
        return true;
      }
      if (normAlias.length >= 3 && new RegExp(`\\b${escapeRegex(normAlias)}\\b`, 'i').test(normText)) {
        return true;
      }
      return false;
    });
    if (matched) {
      directHits.push(cust);
    }
  }

  if (directHits.length === 1) {
    return {
      customerId: directHits[0].id,
      customerName: directHits[0].displayName,
      ambiguousNames: [],
    };
  }
  if (directHits.length > 1) {
    return {
      customerId: null,
      customerName: null,
      ambiguousNames: directHits.slice(0, 2).map((c) => c.displayName),
    };
  }

  // 2. Extract spoken proper name patterns like "Patil sahebancha", "Vikram bhai ka", "from Amit"
  const patilMatch = /^([A-Za-z]{2,20})\s+sahebancha\b/i.exec(text.trim());
  let spokenName: string | null = patilMatch
    ? `${patilMatch[1].charAt(0).toUpperCase()}${patilMatch[1].slice(1).toLowerCase()} Saheb`
    : null;

  const patterns: RegExp[] = [
    /^([A-Za-z]+(?:\s+(?:bhai|bhaiya|ji|anna|saheb|sahab|sir))?)(?:\s+|-)(?:ge|ku|ka|ki|ke|ko|ne|cha)\b/i,
    /\bfrom\s+([A-Za-z]{2,18}(?:\s+[A-Za-z]{2,18})?)(?=\s+(?:for|on|cash|upi|via|paid|$))/i,
    /\b(?:for|to)\s+([A-Za-z]{2,18})\s+(?:paid|cash|upi|udhaar|credit)/i,
  ];

  if (!spokenName) {
    for (const pat of patterns) {
      const m = pat.exec(text.trim());
      if (m && m[1]) {
        const raw = m[1].replace(/-(?:ge|ku)$/i, '').trim();
        const lower = raw.toLowerCase();
        if (
          ![
            'aaj',
            'kal',
            'nahi',
            'add',
            'cash',
            'upi',
            'udhaar',
            'undo',
            'today',
          ].includes(lower)
        ) {
          spokenName = raw
            .split(/\s+/)
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
            .join(' ');
          break;
        }
      }
    }
  }

  if (!spokenName) {
    return { customerId: null, customerName: null, ambiguousNames: [] };
  }

  const fuzzy = matchCustomer(spokenName, customers);
  if (fuzzy.exactMatch) {
    return {
      customerId: fuzzy.exactMatch.id,
      customerName: fuzzy.exactMatch.displayName,
      ambiguousNames: [],
    };
  }
  if (fuzzy.ambiguousCandidates.length > 1) {
    return {
      customerId: null,
      customerName: spokenName,
      ambiguousNames: fuzzy.ambiguousCandidates.map((c) => c.displayName),
    };
  }

  return { customerId: null, customerName: spokenName, ambiguousNames: [] };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function formatLocalizedReply(params: {
  locale: SupportedLocale;
  customerName: string;
  amount: number;
  type: TransactionType;
  dueDate: string | null;
}): string {
  const { locale, customerName, amount, type, dueDate } = params;
  const amt = formatInr(amount);

  if (type === 'UDHAAR_GIVEN') {
    switch (locale) {
      case 'kn-IN':
        return `${customerName} avara ${amt} udhaar haakide${dueDate ? ', reminder set maadide' : ''}.`;
      case 'ta-IN':
        return `${customerName} peyaril ${amt} udhaar pathivu seiyappattathu.`;
      case 'mr-IN':
        return `${customerName} yanchi ${amt} udhaar nond zali aahe.`;
      case 'en-IN':
        return `Logged ${amt} credit for ${customerName}${dueDate ? ' with reminder set' : ''}.`;
      case 'hi-IN':
      default:
        return `${customerName} ka ${amt} udhaar likh diya hai${dueDate ? ', reminder set kar diya' : ''}.`;
    }
  }

  if (type === 'UDHAAR_SETTLED') {
    switch (locale) {
      case 'kn-IN':
        return `${customerName} avara ${amt} udhaar jama aagide.`;
      case 'ta-IN':
        return `${customerName} ${amt} udhaar seluththappattathu.`;
      case 'mr-IN':
        return `${customerName} yanche ${amt} udhaar jama zale aahe.`;
      case 'en-IN':
        return `Settled ${amt} credit for ${customerName}.`;
      case 'hi-IN':
      default:
        return `${customerName} ka ${amt} udhaar jama kar diya hai.`;
    }
  }

  const mode = type === 'SALE_UPI' ? 'UPI' : 'cash';
  switch (locale) {
    case 'kn-IN':
      return `${customerName} avara ${amt} ${mode} record maadide.`;
    case 'ta-IN':
      return `${customerName} ${amt} ${mode} pathivu seiyappattathu.`;
    case 'mr-IN':
      return `${customerName} yanche ${amt} ${mode} nondavle aahe.`;
    case 'en-IN':
      return `Saved ${amt} ${mode} sale for ${customerName}.`;
    case 'hi-IN':
    default:
      return `${customerName} ka ${amt} ${mode} likh diya hai.`;
  }
}

function handlePendingClarificationMerge(
  ctx: PromptContext,
  textInput: string,
): GeminiExtractedTurn {
  const pending = ctx.pendingTurn!;
  let prev: Partial<GeminiExtractedTurn> = {};
  try {
    prev = JSON.parse(pending.extracted_json) as Partial<GeminiExtractedTurn>;
  } catch {
    prev = {};
  }

  const locale = normalizeLocale(
    prev.detected_language ?? ctx.shop.defaultLanguage,
  );
  const modeFromAnswer = detectTransactionType(textInput);
  const amountFromAnswer = extractAmount(textInput);
  const custFromAnswer = extractCandidateCustomerName(textInput, ctx.customers);
  const dueFromAnswer = resolveDueDateIso(
    textInput,
    ctx.todayIst,
    ctx.dayNameIst,
  );

  const txType = modeFromAnswer ?? prev.transaction_type ?? 'SALE_CASH';
  const totalAmount = amountFromAnswer ?? prev.total_amount_inr ?? 250;
  const customerId = custFromAnswer.customerId ?? prev.customer_id ?? null;
  const customerName =
    custFromAnswer.customerName ?? prev.customer_name ?? 'Walk-in Customer';
  const items =
    Array.isArray(prev.items) && prev.items.length > 0
      ? prev.items
      : extractItems(textInput);
  const dueDate =
    txType === 'UDHAAR_GIVEN'
      ? (dueFromAnswer ?? prev.due_date_iso ?? null)
      : null;

  const isSettle = txType === 'UDHAAR_SETTLED' || prev.intent === 'SETTLE_UDHAAR';
  const spokenReply = formatLocalizedReply({
    locale,
    customerName,
    amount: totalAmount,
    type: txType,
    dueDate,
  });

  const whatsappMessage = buildFallbackBillMessage({
    shopName: ctx.shop.name,
    upiId: ctx.shop.upiId,
    customerName,
    type: txType,
    totalAmount,
    items,
    dueDate,
    locale,
  });

  return {
    transcript: `${pending.transcript} -> ${textInput}`,
    detected_language: locale,
    is_too_noisy: false,
    confidence: 0.94,
    intent: isSettle ? 'SETTLE_UDHAAR' : 'LOG_TRANSACTION',
    customer_id: customerId,
    customer_name: customerName,
    transaction_type: txType,
    total_amount_inr: totalAmount,
    items,
    due_date_iso: dueDate,
    patch_fields: [],
    clarification_options: [],
    spoken_reply: spokenReply,
    whatsapp_message: whatsappMessage,
  };
}

function chooseSimulatedTranscript(ctx: PromptContext): string {
  if (ctx.pendingTurn) {
    try {
      const prev = JSON.parse(
        ctx.pendingTurn.extracted_json,
      ) as Partial<GeminiExtractedTurn>;
      if (
        Array.isArray(prev.clarification_options) &&
        prev.clarification_options.length > 0
      ) {
        return prev.clarification_options[0];
      }
    } catch {
      // ignore parse failure
    }
    return 'Udhaar likho';
  }

  const samples = DEMO_VOICE_SAMPLES.filter(
    (s) =>
      s.expectedIntent === 'LOG_TRANSACTION' ||
      s.expectedIntent === 'SETTLE_UDHAAR' ||
      s.expectedIntent === 'QUERY_SUMMARY',
  );
  const chosen = samples[simulatedAudioCursor % samples.length];
  simulatedAudioCursor += 1;
  return chosen.transcript;
}

export function extractVoiceTurnWithDemoNlu(
  ctx: PromptContext,
  input: DemoTurnInput,
): { extracted: GeminiExtractedTurn; demoNote: string } {
  let textInput = '';
  let demoNote = 'Local Prototype Demo AI active (GEMINI_API_KEY not set)';

  if (input.mode === 'audio') {
    if (
      typeof input.clientNoiseDb === 'number' &&
      input.clientNoiseDb < -54
    ) {
      const cfg = getLocaleConfig(ctx.shop.defaultLanguage);
      return {
        extracted: {
          transcript: '',
          detected_language: ctx.shop.defaultLanguage,
          is_too_noisy: true,
          confidence: 0,
          intent: 'NOISE_RETRY',
          customer_id: null,
          customer_name: null,
          transaction_type: null,
          total_amount_inr: null,
          items: [],
          due_date_iso: null,
          patch_fields: [],
          clarification_options: [],
          spoken_reply: cfg.noiseRetryText,
          whatsapp_message: null,
        },
        demoNote,
      };
    }

    const browserText = (input.browserTranscript || '').trim();
    if (browserText.length > 0) {
      textInput = browserText;
      demoNote =
        'Browser Web Speech + Local Prototype NLU (GEMINI_API_KEY not set)';
    } else {
      textInput = chooseSimulatedTranscript(ctx);
      demoNote =
        'Simulated mic transcript via Prototype Demo Engine (GEMINI_API_KEY not set)';
    }
  } else {
    textInput = input.textInput.trim();
  }

  const locale = detectLocaleFromText(textInput, ctx.shop.defaultLanguage);

  // 1. Noise gate
  if (!textInput || NOISE_INPUT_RE.test(textInput)) {
    return {
      extracted: {
        transcript: textInput,
        detected_language: locale,
        is_too_noisy: true,
        confidence: 0,
        intent: 'NOISE_RETRY',
        customer_id: null,
        customer_name: null,
        transaction_type: null,
        total_amount_inr: null,
        items: [],
        due_date_iso: null,
        patch_fields: [],
        clarification_options: [],
        spoken_reply: getLocaleConfig(locale).noiseRetryText,
        whatsapp_message: null,
      },
      demoNote,
    };
  }

  // 2. Pending clarification answer
  if (ctx.pendingTurn) {
    return {
      extracted: handlePendingClarificationMerge(ctx, textInput),
      demoNote,
    };
  }

  const lower = textInput.toLowerCase();

  // 3. UNDO_LAST
  if (
    /\b(undo|delete|hata|wapas|cancel|galti\s*se)\b/i.test(lower) &&
    !/\b(galat\s*hai|kar\s*de|badal)\b/i.test(lower)
  ) {
    return {
      extracted: {
        transcript: textInput,
        detected_language: locale,
        is_too_noisy: false,
        confidence: 0.94,
        intent: 'UNDO_LAST',
        customer_id: null,
        customer_name: null,
        transaction_type: null,
        total_amount_inr: null,
        items: [],
        due_date_iso: null,
        patch_fields: [],
        clarification_options: [],
        spoken_reply: '',
        whatsapp_message: null,
      },
      demoNote,
    };
  }

  // 4. LIST_DUE_REMINDERS (only when not logging a transaction with an amount)
  const hasTransactionCue =
    Boolean(extractAmount(textInput)) && Boolean(detectTransactionType(textInput));
  if (
    !hasTransactionCue &&
    /\b(kiska\s+udhaar|udhaar\s+due|due\s+hai|reminder\s+bhej|send\s+reminders?|show\s+reminders?|reminders?\s+list|pending\s+list|who\s+owes)\b/i.test(
      lower,
    )
  ) {
    const names = ctx.dueReminders
      .slice(0, 3)
      .map((r) => `${r.customerName} ${formatInr(r.amount)}`)
      .join(', ');
    const spokenReply =
      ctx.dueReminders.length > 0
        ? `Aaj ${ctx.dueReminders.length} customer ka udhaar pending hai: ${names}.`
        : 'Abhi kisi ka udhaar due nahi hai.';
    return {
      extracted: {
        transcript: textInput,
        detected_language: locale,
        is_too_noisy: false,
        confidence: 0.95,
        intent: 'LIST_DUE_REMINDERS',
        customer_id: null,
        customer_name: null,
        transaction_type: null,
        total_amount_inr: null,
        items: [],
        due_date_iso: null,
        patch_fields: [],
        clarification_options: [],
        spoken_reply: spokenReply,
        whatsapp_message: null,
      },
      demoNote,
    };
  }

  // 5. QUERY_SUMMARY
  if (
    /\b(hisaab|hisab|summary|kitna\s+cash|kitna\s+udhaar|aaj\s+ka\s+total|total\s+balance|how\s+much)\b/i.test(
      lower,
    )
  ) {
    const spokenReply = `Aaj ${formatInr(ctx.stats.todayCash)} cash, ${formatInr(ctx.stats.todayUpi)} UPI aur ${formatInr(ctx.stats.todayNewUdhaar)} naya udhaar hai. Kul baaki ${formatInr(ctx.stats.totalPendingUdhaar)}.`;
    return {
      extracted: {
        transcript: textInput,
        detected_language: locale,
        is_too_noisy: false,
        confidence: 0.96,
        intent: 'QUERY_SUMMARY',
        customer_id: null,
        customer_name: null,
        transaction_type: null,
        total_amount_inr: null,
        items: [],
        due_date_iso: null,
        patch_fields: [],
        clarification_options: [],
        spoken_reply: spokenReply,
        whatsapp_message: null,
      },
      demoNote,
    };
  }

  // 6. CORRECT_LAST
  const looksLikeCorrection =
    /\b(galat|badal|badlo|change|fix|correct|kar\s*de|karo|tha)\b/i.test(
      lower,
    ) &&
    (/\b(nahi|galat|badal|badlo|change|fix|correct)\b/i.test(lower) ||
      !/\b(likh|haaku|liha|add|mila|aaya)\b/i.test(lower));

  if (looksLikeCorrection && ctx.lastActiveTx) {
    const newAmount = extractAmount(textInput);
    const newType = detectTransactionType(textInput);
    const newDue = resolveDueDateIso(textInput, ctx.todayIst, ctx.dayNameIst);
    const newItems = extractItems(textInput);
    const cust = extractCandidateCustomerName(textInput, ctx.customers);

    const patchFields: PatchField[] = [];
    if (newAmount) patchFields.push('total_amount');
    if (cust.customerName) patchFields.push('customer_name');
    if (newType) patchFields.push('transaction_type');
    if (newDue) patchFields.push('due_date');
    if (newItems.length > 0) patchFields.push('items');

    const finalAmount = newAmount ?? ctx.lastActiveTx.total_amount;
    const finalName =
      cust.customerName ?? ctx.lastActiveTx.customer_name_snapshot;

    return {
      extracted: {
        transcript: textInput,
        detected_language: locale,
        is_too_noisy: false,
        confidence: 0.93,
        intent: 'CORRECT_LAST',
        customer_id: cust.customerId,
        customer_name: cust.customerName,
        transaction_type: newType,
        total_amount_inr: newAmount,
        items: newItems,
        due_date_iso: newDue,
        patch_fields: patchFields,
        clarification_options: [],
        spoken_reply: `Theek hai, ${finalName} ki entry ${formatInr(finalAmount)} kar di hai.`,
        whatsapp_message: null,
      },
      demoNote,
    };
  }

  // 7. LOG_TRANSACTION / SETTLE_UDHAAR / CLARIFY_NEEDED
  const customerMatch = extractCandidateCustomerName(textInput, ctx.customers);
  const amount = extractAmount(textInput);
  const txType = detectTransactionType(textInput);
  const dueDate = resolveDueDateIso(textInput, ctx.todayIst, ctx.dayNameIst);
  const items = extractItems(textInput);

  // Ambiguous customer disambiguation (e.g. "Raj")
  if (customerMatch.ambiguousNames.length > 1) {
    return {
      extracted: {
        transcript: textInput,
        detected_language: locale,
        is_too_noisy: false,
        confidence: 0.65,
        intent: 'CLARIFY_NEEDED',
        customer_id: null,
        customer_name: customerMatch.customerName,
        transaction_type: txType,
        total_amount_inr: amount,
        items,
        due_date_iso: dueDate,
        patch_fields: [],
        clarification_options: customerMatch.ambiguousNames,
        spoken_reply: `Kaunse customer ka hisaab likhna hai — ${customerMatch.ambiguousNames.join(' ya ')}?`,
        whatsapp_message: null,
      },
      demoNote,
    };
  }

  // Missing payment mode or missing amount -> Clarification guardrail
  if (!txType || !amount) {
    const custLabel = customerMatch.customerName || 'Customer';
    const options = !txType
      ? ['Cash mila', 'UPI aaya', 'Udhaar likho']
      : ['100 rupaye', '250 rupaye', '500 rupaye'];
    const question =
      !txType && amount
        ? `${custLabel} ka ${formatInr(amount)} cash mila, UPI aaya, ya udhaar likhna hai?`
        : `${custLabel} ka amount aur cash ya udhaar clearly bataiye?`;

    return {
      extracted: {
        transcript: textInput,
        detected_language: locale,
        is_too_noisy: false,
        confidence: 0.65,
        intent: 'CLARIFY_NEEDED',
        customer_id: customerMatch.customerId,
        customer_name: customerMatch.customerName,
        transaction_type: txType,
        total_amount_inr: amount,
        items,
        due_date_iso: dueDate,
        patch_fields: [],
        clarification_options: options,
        spoken_reply: question,
        whatsapp_message: null,
      },
      demoNote,
    };
  }

  // Settlement detection: explicit UDHAAR_SETTLED OR customer has active udhaar & paid via UPI/cash without "udhaar likh"
  const matchedCustomerObj = customerMatch.customerId
    ? ctx.customers.find((c) => c.id === customerMatch.customerId)
    : undefined;
  const isSettlingExisting =
    txType === 'UDHAAR_SETTLED' ||
    (Boolean(matchedCustomerObj && matchedCustomerObj.pendingUdhaar > 0) &&
      (txType === 'SALE_UPI' || txType === 'SALE_CASH') &&
      /\b(kar\s*diya|de\s*diya|udhaar|baaki|chuka|jama)\b/i.test(lower));

  const finalType: TransactionType = isSettlingExisting
    ? 'UDHAAR_SETTLED'
    : txType;
  const customerName = customerMatch.customerName || 'Walk-in Customer';
  const effectiveDueDate = finalType === 'UDHAAR_GIVEN' ? dueDate : null;

  const spokenReply = formatLocalizedReply({
    locale,
    customerName,
    amount,
    type: finalType,
    dueDate: effectiveDueDate,
  });

  const whatsappMessage = buildFallbackBillMessage({
    shopName: ctx.shop.name,
    upiId: ctx.shop.upiId,
    customerName,
    type: finalType,
    totalAmount: amount,
    items,
    dueDate: effectiveDueDate,
    locale,
  });

  return {
    extracted: {
      transcript: textInput,
      detected_language: locale,
      is_too_noisy: false,
      confidence: 0.94,
      intent: isSettlingExisting ? 'SETTLE_UDHAAR' : 'LOG_TRANSACTION',
      customer_id: customerMatch.customerId,
      customer_name: customerName,
      transaction_type: finalType,
      total_amount_inr: amount,
      items,
      due_date_iso: effectiveDueDate,
      patch_fields: [],
      clarification_options: [],
      spoken_reply: spokenReply,
      whatsapp_message: whatsappMessage,
    },
    demoNote,
  };
}
