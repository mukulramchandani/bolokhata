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
  { pattern: /\bpvc\s*pipes?(?:\s*1-?inch)?\b|\bpipes?\b|\bpip\b/i, canonical: 'PVC pipe' },
  { pattern: /\bbrass\s*elbow\s*valves?\b|\belbow\s*valves?\b|\bvalves?\b|\bvalv\b/i, canonical: 'Valve' },
  { pattern: /\bspark\s*plug\s*change\b|\bspark\s*plag\s*change\b/i, canonical: 'Spark plug change' },
  { pattern: /\bspark\s*plugs?\b|\bspark\s*plag\b/i, canonical: 'Spark plug' },
  { pattern: /\bbrake\s*shoe\s*change\b|\bbrek\s*shoe\s*change\b/i, canonical: 'Brake shoe change' },
  { pattern: /\bbrake\s*shoes?\b/i, canonical: 'Brake shoe' },
  { pattern: /\bbrake\s*pads?\b|\bbrek\s*pad\b/i, canonical: 'Brake pad' },
  { pattern: /\bclutch\s*wires?\b|\bklach\s*wire\b/i, canonical: 'Clutch wire' },
  { pattern: /\boil\s*change\b|\boil\s*chenj\b/i, canonical: 'Oil change' },
  { pattern: /\bengine\s*oil(?:\s*1l)?\b/i, canonical: 'Engine oil 1L' },
  { pattern: /\bpuncture\s*repair\b|\bpuncture\b|\bpanchar\b/i, canonical: 'Puncture repair' },
  { pattern: /\btyre\s*tubes?\b|\btire\s*tubes?\b|\btubes?\b/i, canonical: 'Tyre tube' },
  { pattern: /\bchain\s*sprocket(?:\s*tune)?\b/i, canonical: 'Chain sprocket tune' },
  { pattern: /\bled\s*headlight\s*bulbs?\b|\bheadlight\s*bulbs?\b/i, canonical: 'LED headlight bulb' },
  { pattern: /\bled\s*bulbs?\b|\bbulbs?\b/i, canonical: 'LED bulb' },
  { pattern: /\bextension\s*boards?\b/i, canonical: 'Extension board' },
  { pattern: /\bair\s*filters?\b/i, canonical: 'Air filter' },
  { pattern: /\bfull\s*(?:bike\s*)?servicing\b|\bservicing\b|\bservice\b/i, canonical: 'Bike servicing' },
  { pattern: /\bhandle\s*grips?(?:\s*pair)?\b/i, canonical: 'Handle grip pair' },
  { pattern: /\bfuse\s*kits?\b/i, canonical: 'Fuse kit' },
  { pattern: /\bbattery\s*charge\b|\bbatter(?:y|ies)\b/i, canonical: 'Battery charge' },
  { pattern: /\bgrease\s*pack\b|\bgrease\b/i, canonical: 'Grease pack' },
  { pattern: /\bwaterproof\s*putty\b|\bputty\b/i, canonical: 'Waterproof putty' },
  { pattern: /\bpaint\s*brush(?:es)?\b/i, canonical: 'Paint brush' },
  { pattern: /\bcement\s*bags?\b|\bcement\b/i, canonical: 'Cement bag' },
  { pattern: /\bmobile\s*chargers?\b|\bchargers?\b/i, canonical: 'Mobile charger' },
  { pattern: /\bwire\s*coils?\b|\bcables?\b/i, canonical: 'Wire cable' },
  { pattern: /\bswitch(?:es)?\b|\bsockets?\b/i, canonical: 'Switch & socket' },
  { pattern: /\bfan\s*(?:repair|capacitor)\b/i, canonical: 'Fan capacitor' },
  { pattern: /\bhelmets?\b/i, canonical: 'Helmet' },
  { pattern: /\bgloves?\b/i, canonical: 'Gloves' },
  { pattern: /\bmirrors?\b/i, canonical: 'Side mirror' },
  { pattern: /\bhorns?\b/i, canonical: 'Horn' },
  { pattern: /\bcoolant\b/i, canonical: 'Coolant' },
  { pattern: /\bcircuit\b|\bsarkit\b/i, canonical: 'Circuit' },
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

const NAME_STOPWORDS = new Set([
  'aaj',
  'kal',
  'parso',
  'nahi',
  'nahin',
  'add',
  'log',
  'entry',
  'cash',
  'upi',
  'gpay',
  'phonepe',
  'paytm',
  'online',
  'udhaar',
  'udhar',
  'baaki',
  'baki',
  'credit',
  'undo',
  'delete',
  'today',
  'tomorrow',
  'yesterday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
  'somwar',
  'mangalwar',
  'budhwar',
  'guruwar',
  'shukrawar',
  'shaniwar',
  'raviwar',
  'amount',
  'rupaye',
  'rupees',
  'rs',
  'inr',
  'bill',
  'khata',
  'hisaab',
  'hisab',
  'total',
  'summary',
  'reminder',
  'reminders',
  'mila',
  'aaya',
  'diya',
  'liya',
  'likh',
  'likho',
  'de',
  'kar',
  'karo',
  'haaku',
  'liha',
  'vandhuchu',
  'vandhilla',
  'maadu',
  'paid',
  'received',
  'gave',
  'given',
  'settle',
  'settled',
  'jama',
  'chuka',
  'kitna',
  'kiska',
  'kaun',
  'unka',
  'uska',
  'mera',
  'apna',
  'sab',
  'pichla',
  'last',
  'new',
  'ek',
  'do',
  'teen',
  'char',
  'paanch',
  'dedh',
  'dhai',
  'sawa',
  'paune',
  'sau',
  'hazaar',
  'hazar',
  'from',
  'for',
  'to',
  'by',
  'the',
  'and',
  'aur',
  'with',
  'change',
  'galat',
  'badal',
  'fix',
  'correct',
  'tha',
  'hai',
  'hain',
  'payment',
  'customer',
  'walk',
  'walk-in',
  'this',
  'that',
  'these',
  'those',
  'is',
  'are',
  'was',
  'were',
  'it',
  'its',
  'be',
  'been',
  'being',
  'my',
  'our',
  'your',
  'his',
  'her',
  'their',
  'a',
  'an',
  'in',
  'on',
  'at',
  'of',
  'via',
  'using',
  'please',
  'pls',
  'rupee',
  'also',
  'then',
  'just',
  'only',
  'here',
  'there',
]);

const ITEM_NOISE_PHRASE_RE =
  /\b(yaad\s*dilana|reminder|set\s*maadu|likh\s*de|kar\s*de|kar\s*diya|vandhilla|vandhuchu|haaku|liha|mila|aaya|diya|galat\s*hai|jama|chuka)\b/i;

const NEGATION_CLAUSE_RE =
  /\b(vandhilla|illa|nahi|nahin|not|mat|cancelled|galat)\b/i;

const NOISE_INPUT_RE =
  /\[loud|engine\s*noise|drill\s*noise|workshop\s*noise|unintelligible|static\s*noise/i;

let simulatedAudioCursor = 0;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function titleCaseName(raw: string): string {
  return raw
    .trim()
    .split(/\s+/)
    .map((w) =>
      /[\u0900-\u0CFF]/.test(w)
        ? w
        : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase(),
    )
    .join(' ');
}

function isValidCandidateName(raw: string): boolean {
  const words = raw
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0 || words.length > 3) return false;
  if (words.every((w) => NAME_STOPWORDS.has(w.toLowerCase()))) return false;
  if (NAME_STOPWORDS.has(words[0].toLowerCase())) return false;
  if (/^\d+$/.test(words[0])) return false;
  // Reject if all words are known workshop items
  const joined = words.join(' ');
  if (WORKSHOP_ITEMS.some((it) => it.pattern.test(joined))) return false;
  return joined.length >= 2;
}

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
      /\b(bhai|ji|ka|ki|ke|ko|ne|se|likh|de|mila|aaya|udhaar|rupaye|kar|nahi|galat|kal|parso|yaad|dilana|hata|hisaab|bata|chuka|jama|aaj|kiska|bhej|tha|hain|hai|aur|do|ek)\b/g,
    ) ?? []
  ).length;
  const enHits = (
    lower.match(
      /\b(add|from|for|paid|credit|cash|upi|undo|delete|summary|total|balance|change|correct|reminder|repair|settled|received|bought|sold)\b/g,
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

  let scrubbed = clause;
  for (const item of WORKSHOP_ITEMS) {
    const qtyBeforeItem = new RegExp(
      `\\b\\d{1,2}\\s+(?=${item.pattern.source})`,
      'gi',
    );
    scrubbed = scrubbed.replace(qtyBeforeItem, ' ');
  }

  // Also ignore small quantities directly before arbitrary item words like "2 cement bag" or "3 kg rice"
  scrubbed = scrubbed.replace(/\b\d{1,2}\s+(?:kg|g|ltr|l|pcs|pc|pack|packs|x)\b/gi, ' ');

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
  if (/\b(udhaar|udhar|baaki|baki|credit|haaku|liha|khata|उधार)\b/i.test(lower)) {
    return 'UDHAAR_GIVEN';
  }
  if (/\b(upi|gpay|phonepe|paytm|online|qr|bhim)\b/i.test(lower)) {
    return 'SALE_UPI';
  }
  if (/\b(cash|nakad|nagad|vandhuchu|नकद|कैश)\b/i.test(lower)) {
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
  let remaining = text;

  // 1. Canonical Indian shop & workshop items
  for (const spec of WORKSHOP_ITEMS) {
    const match = spec.pattern.exec(text);
    if (!match) continue;
    const key = spec.canonical.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const before = text.slice(Math.max(0, match.index - 20), match.index).trim();
    const prevWord = before.split(/\s+/).pop()?.toLowerCase() ?? '';
    let qty: number | null = 1;
    if (/^\d{1,2}x?$/.test(prevWord)) {
      qty = Math.max(1, parseInt(prevWord, 10));
    } else if (prevWord in QTY_WORDS) {
      qty = QTY_WORDS[prevWord];
    }
    items.push({ name: spec.canonical, qty });
    remaining = remaining.replace(new RegExp(spec.pattern.source, 'gi'), ' ');
  }

  // 2. Dynamic item extraction from "for <item>" or secondary comma/"aur"/"and" item clauses
  const candidatePhrases: string[] = [];
  const forMatch = /\b(?:for|bought|sold|item|items)\s+([^,.;]+(?:\s+(?:aur|and)\s+[^,.;]+)*)/i.exec(
    remaining,
  );
  if (forMatch?.[1]) {
    candidatePhrases.push(...forMatch[1].split(/\b(?:aur|and|&)\b|,/i));
  }

  const rawClauses = text.split(/[,.;]+/).slice(1);
  for (const clause of rawClauses) {
    if (ITEM_NOISE_PHRASE_RE.test(clause)) continue;
    if (WEEKDAY_ALIASES.some(([re]) => re.test(clause))) continue;
    if (/\b(aaj|kal|parso|tomorrow|nalle|naalai|udya)\b/i.test(clause)) continue;
    candidatePhrases.push(...clause.split(/\b(?:aur|and|&)\b/i));
  }

  for (const rawPhrase of candidatePhrases) {
    let clean = rawPhrase.trim();
    if (!clean) continue;

    // Strip already-extracted canonical items & payment/amount words
    for (const spec of WORKSHOP_ITEMS) {
      clean = clean.replace(new RegExp(spec.pattern.source, 'gi'), ' ');
    }
    clean = clean
      .replace(/(?:₹|rs\.?\s*)\d+/gi, ' ')
      .replace(
        /\b(cash|upi|gpay|phonepe|paytm|udhaar|udhar|baaki|credit|rupaye|rupees|mila|aaya|diya|liya|paid|received|from|via|kar|de|likh|haaku|liha|vandhuchu)\b/gi,
        ' ',
      )
      .replace(/\s+/g, ' ')
      .trim();

    if (!clean || clean.length < 3 || clean.length > 40) continue;

    // Extract leading qty like "2 helmet" or "do packet"
    let qty = 1;
    const qtyMatch = /^(\d{1,2}|ek|do|teen|char|paanch|one|two|three|four|five)\s+(.+)$/i.exec(
      clean,
    );
    if (qtyMatch) {
      const qTok = qtyMatch[1].toLowerCase();
      qty = /^\d+$/.test(qTok) ? Math.max(1, Number(qTok)) : (QTY_WORDS[qTok] ?? 1);
      clean = qtyMatch[2].trim();
    }

    const words = clean.split(/\s+/).filter(Boolean);
    if (
      words.length === 0 ||
      words.length > 4 ||
      words.every((w) => NAME_STOPWORDS.has(w.toLowerCase())) ||
      /^\d+$/.test(clean)
    ) {
      continue;
    }

    const formatted =
      clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
    const key = formatted.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      items.push({ name: formatted, qty });
    }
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
  // 1. Check direct roster hits or aliases anywhere in the sentence
  const directHits: CustomerDTO[] = [];
  const lowerText = text.toLowerCase();
  const normText = normalizeIndianName(text);

  for (const cust of customers) {
    const names = [cust.displayName, ...cust.aliases];
    const matched = names.some((alias) => {
      const rawAlias = alias.trim().toLowerCase();
      const normAlias = normalizeIndianName(alias);
      if (
        rawAlias.length >= 3 &&
        new RegExp(`\\b${escapeRegex(rawAlias)}\\b`, 'i').test(lowerText)
      ) {
        return true;
      }
      if (
        normAlias.length >= 3 &&
        new RegExp(`\\b${escapeRegex(normAlias)}\\b`, 'i').test(normText)
      ) {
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

  // 2. Marathi "Patil sahebancha" pattern
  const trimmed = text.trim();
  const patilMatch = /\b([A-Za-z]{2,20})\s+sahebancha\b/i.exec(trimmed);
  let spokenName: string | null = patilMatch
    ? `${titleCaseName(patilMatch[1])} Saheb`
    : null;

  // 3. Broad Indian & English name extraction patterns
  const patterns: RegExp[] = [
    // "Vikram Singh ka / se / ko / ne / ki / ke / ge / ku / cha"
    /\b([A-Za-z\u0900-\u097F]{2,18}(?:\s+(?:bhai|bhaiya|ji|anna|saheb|sahab|sir|[A-Za-z\u0900-\u097F]{2,18}))?)(?:\s+|-)(?:ge|ku|ka|ki|ke|ko|ne|se|cha|का|की|के|को|ने|से)\b/i,
    // "from Vikram Singh" / "by Amit"
    /\b(?:from|by|customer)\s+([A-Za-z]{2,18}(?:\s+[A-Za-z]{2,18})?)(?=\s+(?:for|on|of|via|paid|gave|cash|upi|udhaar|credit|rs|rupees|₹|\d|$)|[,.;]|$)/i,
    // "for Mohan paid / 500" or "to Priya"
    /\b(?:for|to)\s+([A-Za-z]{2,18}(?:\s+[A-Za-z]{2,18})?)(?=\s+(?:paid|gave|cash|upi|udhaar|credit|\d)|[,.;]|$)/i,
    // "Mohan paid 500" / "Priya gave 400"
    /\b([A-Za-z]{2,18}(?:\s+[A-Za-z]{2,18})?)\s+(?:paid|gave|bought|took)\b/i,
    // Leading "<Name> <amount> ..." e.g. "Rahul 500 cash" or "Vikram Singh 600 udhaar"
    /^([A-Za-z]{2,18}(?:\s+(?:bhai|bhaiya|ji|anna|saheb|sir|[A-Z][a-z]{2,16}))?)\s+(?:₹?\d{1,6}|sawa|dedh|dhai|paune|sade)\b/i,
    // Trailing "<amount> <mode> <Name>" e.g. "500 cash Mohan"
    /\b(?:cash|upi|udhaar|udhar|credit|rupaye|rupees|rs)\s+(?:from|for|to|by)?\s*([A-Za-z]{2,18})\s*$/i,
  ];

  if (!spokenName) {
    for (const pat of patterns) {
      // Iterate over matches in case the first match is a stopword like "Aaj ka" or "Monday ko"
      const globalPat = new RegExp(pat.source, pat.flags.includes('g') ? pat.flags : `${pat.flags}g`);
      for (const m of trimmed.matchAll(globalPat)) {
        if (!m[1]) continue;
        const raw = m[1].replace(/-(?:ge|ku)$/i, '').trim();
        // Trim leading stopwords (e.g., "Add 250 cash from Amit")
        const words = raw.split(/\s+/).filter(Boolean);
        while (words.length > 0 && NAME_STOPWORDS.has(words[0].toLowerCase())) {
          words.shift();
        }
        const cleaned = words.join(' ');
        if (cleaned && isValidCandidateName(cleaned)) {
          spokenName = titleCaseName(cleaned);
          break;
        }
      }
      if (spokenName) break;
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
    if (typeof input.clientNoiseDb === 'number' && input.clientNoiseDb < -54) {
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
        'Simulated mic clip via Prototype Demo Engine (speech recognition unavailable or silent — GEMINI_API_KEY not set)';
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
    /\b(hisaab|hisab|summary|analytics|chart|graph|kitna\s+cash|kitna\s+udhaar|aaj\s+ka\s+total|total\s+balance|how\s+much)\b/i.test(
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

  // 6. CORRECT_LAST (ignore workshop service phrases like "spark plug change" / "brake shoe change" / "oil change")
  const correctionCheckText = lower.replace(
    /\b(?:spark\s*plug|brake\s*shoe|brake\s*pad|oil|tyre|tire|tube|clutch|wire|chain|filter|bulb|pad|battery|belt|bearing|switch|gear)\s+change\b/gi,
    ' ',
  );
  const looksLikeNewEntryVerb =
    /\b(likh|haaku|liha|add|mila|aaya|vandhuchu|vandhilla|paid|gave|bought|took)\b/i.test(
      correctionCheckText,
    );
  const hasStrongCorrectionCue =
    /\b(nahi|nahin|galat|badal|badlo|correct|fix|instead|actually|make\s+it|change\s+(?:the\s+)?(?:amount|name|customer|type|mode|date|item|items|it|to))\b/i.test(
      correctionCheckText,
    );
  const looksLikeCorrection =
    hasStrongCorrectionCue ||
    (/\b(change|kar\s*de|karo|tha)\b/i.test(correctionCheckText) &&
      !looksLikeNewEntryVerb);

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
