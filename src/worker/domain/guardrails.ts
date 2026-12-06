// src/worker/domain/guardrails.ts
// Deterministic server guardrails: Indian fractional numbers, Math Auditor,
// Indic phonetic party/SKU matcher, and confidence/escalation gates.

import { computeLineTotalPaise } from '@shared/currency';
import type { AnalyticsFocus, AnalyticsRange, ClarificationChip } from '@shared/contracts';
import type { VoiceExtractionResult } from '../ai/schemas';

// 1. COLLOQUIAL INDIAN NUMBER & FRACTIONAL UNIT NORMALIZER
export interface ColloquialAmountMatch {
  phrase: string;
  expectedValue: number;
}

const COLLOQUIAL_PATTERNS: Array<{ regex: RegExp; compute: (m: RegExpExecArray) => number }> = [
  { regex: /\bsawa\s+sau\b|सवा\s*सौ/gi, compute: () => 125 },
  { regex: /\bdedh\s+sau\b|डेढ़\s*सौ|ஒன்றரை\s*நூறு|ಒಂದೂವರೆ\s*ನೂರು/gi, compute: () => 150 },
  { regex: /\bpaune\s+do\s+sau\b|पौने\s*दो\s*सौ/gi, compute: () => 175 },
  { regex: /\bsawa\s+do\s+sau\b|सवा\s*दो\s*सौ/gi, compute: () => 225 },
  { regex: /\bdhai\s+sau\b|ढाई\s*सौ|अढ़ाई\s*सौ|ಎರಡೂವರೆ\s*ನೂರು/gi, compute: () => 250 },
  { regex: /\bpaune\s+teen\s+sau\b|पौने\s*तीन\s*सौ/gi, compute: () => 275 },
  { regex: /\bsawa\s+teen\s+sau\b|सवा\s*तीन\s*सौ/gi, compute: () => 325 },
  { regex: /\bsade\s+teen\s+sau\b|साढ़े\s*तीन\s*सौ/gi, compute: () => 350 },
  { regex: /\bpaune\s+chaar\s+sau\b|पौने\s*चार\s*सौ/gi, compute: () => 375 },
  { regex: /\bsawa\s+chaar\s+sau\b|सवा\s*चार\s*सौ/gi, compute: () => 425 },
  { regex: /\bsade\s+chaar\s+sau\b|साढ़े\s*चार\s*सौ/gi, compute: () => 450 },
  { regex: /\bpaune\s+paanch\s+sau\b|पौने\s*पांच\s*सौ/gi, compute: () => 475 },
  { regex: /\bsade\s+paanch\s+sau\b|साढ़े\s*पांच\s*सौ/gi, compute: () => 550 },
  { regex: /\bsade\s+chhah\s+sau\b|साढ़े\s*छह\s*सौ/gi, compute: () => 650 },
  { regex: /\bsade\s+saat\s+sau\b|साढ़े\s*सात\s*सौ/gi, compute: () => 750 },
  { regex: /\bsade\s+aath\s+sau\b|साढ़े\s*आठ\s*सौ/gi, compute: () => 850 },
  { regex: /\bpaune\s+hazaar\b|पौने\s*हज़ार/gi, compute: () => 750 },
  { regex: /\bsawa\s+hazaar\b|सवा\s*हज़ार/gi, compute: () => 1250 },
  { regex: /\bdedh\s+hazaar\b|डेढ़\s*हज़ार/gi, compute: () => 1500 },
  { regex: /\bpaune\s+do\s+hazaar\b|पौने\s*दो\s*हज़ार/gi, compute: () => 1750 },
  { regex: /\bdhai\s+hazaar\b|ढाई\s*हज़ार/gi, compute: () => 2500 },
  { regex: /\bsade\s+teen\s+hazaar\b|साढ़े\s*तीन\s*हज़ार/gi, compute: () => 3500 },
];

export function detectColloquialIndianNumbers(transcript: string): ColloquialAmountMatch[] {
  const matches: ColloquialAmountMatch[] = [];
  for (const rule of COLLOQUIAL_PATTERNS) {
    rule.regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = rule.regex.exec(transcript)) !== null) {
      matches.push({ phrase: m[0], expectedValue: rule.compute(m) });
    }
  }
  return matches;
}

export function normalizeSpokenUnitAndQty(
  rawQty: number,
  rawUnit: string,
  transcript: string
): { qtyMilli: number; unitLabel: string } {
  const lowerUnit = rawUnit.trim().toLowerCase();
  let qty = Number.isFinite(rawQty) && rawQty > 0 ? rawQty : 1;

  if (/\bpao\b|\bpav\b|पाव/i.test(transcript) && qty === 1) qty = 0.25;
  if (/\baadha\b|\bardha\b|आधा|ಅರ್ಧ|அரை/i.test(transcript) && qty === 1) qty = 0.5;
  if (/\bpaune\s+(kilo|kg|litre|liter|meter|metre)\b/i.test(transcript) && qty === 1) qty = 0.75;
  if (/\bsawa\s+(kilo|kg|litre|liter|meter|metre)\b/i.test(transcript) && qty === 1) qty = 1.25;
  if (/\bdedh\s+(kilo|kg|litre|liter|meter|metre)\b/i.test(transcript) && qty === 1) qty = 1.5;
  if (/\bdhai\s+(kilo|kg|litre|liter|meter|metre)\b/i.test(transcript) && qty === 1) qty = 2.5;

  const unitMap: Record<string, string> = {
    kilo: 'kg',
    kilogram: 'kg',
    kgs: 'kg',
    kg: 'kg',
    gram: 'gm',
    grams: 'gm',
    gm: 'gm',
    g: 'gm',
    litre: 'ltr',
    liter: 'ltr',
    liters: 'ltr',
    litres: 'ltr',
    ltr: 'ltr',
    l: 'ltr',
    peti: 'box',
    crate: 'box',
    box: 'box',
    boxes: 'box',
    carton: 'box',
    darjan: 'doz',
    dozen: 'doz',
    doz: 'doz',
    piece: 'pcs',
    pieces: 'pcs',
    pc: 'pcs',
    pcs: 'pcs',
    nag: 'pcs',
    packet: 'pkt',
    packets: 'pkt',
    pkt: 'pkt',
    meter: 'mtr',
    metre: 'mtr',
    mtr: 'mtr',
    pair: 'pair',
    jodi: 'pair',
    service: 'service',
  };

  return {
    qtyMilli: Math.max(1, Math.round(qty * 1000)),
    unitLabel: unitMap[lowerUnit] ?? (lowerUnit.slice(0, 12) || 'pcs'),
  };
}

// 2. DETERMINISTIC MATH AUDITOR (Voice Bills & Snap-to-Khata Parchis)
export interface AuditedLineInput {
  name: string;
  qtyMilli: number;
  unitPricePaise: number | null;
  writtenLineTotalPaise: number | null;
}

export interface MathAuditResult {
  computedSubtotalPaise: number;
  computedGrandTotalPaise: number;
  statedTotalPaise: number | null;
  mismatchPaise: number; // computedGrandTotalPaise - statedTotalPaise
  hasLineLevelMismatch: boolean;
  hasGrandTotalMismatch: boolean;
  normalizedLines: Array<{
    name: string;
    qtyMilli: number;
    unitPricePaise: number;
    computedLineTotalPaise: number;
  }>;
}

export function auditBillArithmetic(
  lines: AuditedLineInput[],
  taxPaise: number,
  discountPaise: number,
  statedGrandTotalPaise: number | null
): MathAuditResult {
  let computedSubtotalPaise = 0;
  let hasLineLevelMismatch = false;

  const normalizedLines = lines.map((line) => {
    let unitPrice = line.unitPricePaise ?? 0;
    let computedLineTotal = computeLineTotalPaise(line.qtyMilli, unitPrice);

    if (line.unitPricePaise === null && line.writtenLineTotalPaise !== null) {
      computedLineTotal = line.writtenLineTotalPaise;
      unitPrice = Math.round((computedLineTotal * 1000) / Math.max(1, line.qtyMilli));
    } else if (line.unitPricePaise !== null && line.writtenLineTotalPaise !== null) {
      if (Math.abs(computedLineTotal - line.writtenLineTotalPaise) >= 100) {
        hasLineLevelMismatch = true;
      }
    }
    computedSubtotalPaise += computedLineTotal;
    return {
      name: line.name,
      qtyMilli: line.qtyMilli,
      unitPricePaise: unitPrice,
      computedLineTotalPaise: computedLineTotal,
    };
  });

  const computedGrandTotalPaise = Math.max(0, computedSubtotalPaise + taxPaise - discountPaise);
  const effectiveStated = statedGrandTotalPaise;
  const mismatchPaise =
    effectiveStated !== null && normalizedLines.length > 0
      ? computedGrandTotalPaise - effectiveStated
      : 0;

  // Flag any discrepancy >= ₹1.00 (100 paise)
  const hasGrandTotalMismatch =
    effectiveStated !== null && normalizedLines.length > 0 && Math.abs(mismatchPaise) >= 100;

  return {
    computedSubtotalPaise,
    computedGrandTotalPaise:
      normalizedLines.length > 0 ? computedGrandTotalPaise : (effectiveStated ?? 0),
    statedTotalPaise: effectiveStated,
    mismatchPaise,
    hasLineLevelMismatch,
    hasGrandTotalMismatch,
    normalizedLines,
  };
}

// 3. INDIC PHONETIC & DUPLICATE-NAME PARTY RESOLVER
export function computeIndicPhoneticCode(input: string): string {
  const ascii = input
    .toLowerCase()
    .replace(/\b(ji|bhai|anna|akka|sir|uncle|garu|avaru|saheb|ustad|tai|kaka|bhau|ben|bhaijaan)\b/g, '')
    .replace(/[^a-z0-9]/g, '')
    // Collapse aspirated & retroflex Romanized Indic variants
    .replace(/bh/g, 'b')
    .replace(/kh/g, 'k')
    .replace(/gh/g, 'g')
    .replace(/chh|ch/g, 'c')
    .replace(/jh/g, 'j')
    .replace(/th/g, 't')
    .replace(/dh/g, 'd')
    .replace(/ph/g, 'f')
    .replace(/sh/g, 's')
    .replace(/v/g, 'w')
    .replace(/z/g, 'j')
    // Collapse elongated vowels ('raajuu' -> 'raju') and strip non-leading vowels
    .replace(/([aeiou])\1+/g, '$1')
    .replace(/(?!^)[aeiou]/g, '')
    .replace(/(.)\1+/g, '$1')
    .slice(0, 10)
    .toUpperCase();

  if (ascii.length > 0) return ascii;
  // Fallback for non-Latin Indic script inputs
  return input
    .trim()
    .replace(/\s+/g, '')
    .slice(0, 10)
    .toUpperCase();
}

export function normalizeLookupKey(input: string): string {
  return input
    .toLowerCase()
    .replace(/\b(ji|bhai|anna|akka|sir|uncle|garu|avaru|saheb|ustad)\b/gi, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export interface PartyCandidate {
  id: string;
  displayName: string;
  disambiguatorTag: string | null;
  fullLabel: string;
  normalizedName: string;
  phoneticPrimary: string;
  receivablePaise: number;
  payablePaise?: number;
}

export type PartyResolutionOutcome =
  | { status: 'MATCHED_SINGLE'; party: PartyCandidate; score: number }
  | { status: 'AMBIGUOUS_DUPLICATE'; candidates: [PartyCandidate, PartyCandidate] }
  | { status: 'NEW_PARTY'; suggestedName: string; suggestedTag: string | null };

export function resolveShopParty(
  spokenName: string,
  spokenTag: string | null,
  parties: PartyCandidate[]
): PartyResolutionOutcome {
  const cleanSpoken = spokenName
    .replace(/\b(ji|bhai|anna|akka|avaru|avara|garu|saheb|ustad)\b/gi, '')
    .trim();
  const targetNorm = cleanSpoken.toLowerCase();
  const targetPhonetic = computeIndicPhoneticCode(cleanSpoken);
  const tagLower = spokenTag?.trim().toLowerCase() ?? null;

  const scored = parties
    .map((p) => {
      let score = 0;
      const partyFullLower = p.fullLabel.toLowerCase();
      if (p.normalizedName === targetNorm) score = 0.96;
      else if (partyFullLower === targetNorm) score = 0.97;
      else if (p.phoneticPrimary === targetPhonetic && targetPhonetic.length >= 2) score = 0.88;
      else if (
        targetNorm.length >= 2 &&
        (p.normalizedName.startsWith(targetNorm) || targetNorm.startsWith(p.normalizedName))
      ) {
        score = 0.82;
      }

      if (score > 0 && tagLower) {
        if (p.disambiguatorTag && p.disambiguatorTag.toLowerCase().includes(tagLower)) {
          score += 0.12;
        } else if (p.disambiguatorTag) {
          score -= 0.18;
        }
      }
      return { party: p, score: Math.min(1.0, score) };
    })
    .filter((x) => x.score >= 0.80)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) {
    return { status: 'NEW_PARTY', suggestedName: cleanSpoken || spokenName.trim(), suggestedTag: spokenTag };
  }
  const first = scored[0]!;
  const second = scored[1];
  // Duplicate-name disambiguation: e.g. 'Raju (Plumber)' vs 'Raju (Tailor)' when user only said 'Raju'
  if (second && Math.abs(first.score - second.score) < 0.08) {
    return { status: 'AMBIGUOUS_DUPLICATE', candidates: [first.party, second.party] };
  }
  return { status: 'MATCHED_SINGLE', party: first.party, score: first.score };
}

export interface InventoryCandidate {
  id: string;
  canonicalName: string;
  normalizedKey: string;
  phoneticCode: string;
  aliases: string[];
  unitLabel: string;
  sellingPricePaise: number;
  currentQtyMilli: number;
}

export function resolveInventorySku<T extends InventoryCandidate>(
  spokenName: string,
  items: T[]
): T | null {
  const norm = normalizeLookupKey(spokenName);
  const phonetic = computeIndicPhoneticCode(spokenName);
  let best: { item: T; score: number } | null = null;

  for (const item of items) {
    let score = 0;
    if (item.normalizedKey === norm) score = 1.0;
    else if (item.aliases.some((a) => normalizeLookupKey(a) === norm)) score = 0.95;
    else if (item.phoneticCode === phonetic && phonetic.length >= 3) score = 0.86;
    else if (norm.length >= 3 && (item.normalizedKey.includes(norm) || norm.includes(item.normalizedKey))) {
      score = 0.81;
    }
    if (score >= 0.80 && (!best || score > best.score)) {
      best = { item, score };
    }
  }
  return best?.item ?? null;
}

const READ_OR_META_INTENTS = new Set([
  'QUERY_SUMMARY',
  'QUERY_STORE_ANALYTICS',
  'QUERY_STOCK',
  'LIST_DUE_REMINDERS',
  'CORRECT_LAST',
  'UNDO_LAST',
]);

// Rescue spoken analytics/hisaab/stock queries if primary ASR/NLU emitted CLARIFY_NEEDED or amountless LOG_SALE
export function inferStoreQueryFromTranscript(params: {
  transcript: string;
  activeScreenContext: string;
}):
  | { intent: 'QUERY_STORE_ANALYTICS'; focus: AnalyticsFocus; timeRange: AnalyticsRange }
  | { intent: 'QUERY_STOCK' }
  | null {
  const raw = params.transcript.trim();
  if (!raw) return null;

  // Never override explicit transaction creation / payment settlement verbs
  if (/\b(jama kar|jama hua|udhaar likh|udhar likh|bill bana|kharcha likh|wapas|refund)\b/i.test(raw)) {
    return null;
  }

  const isQuerySignal =
    /\b(hisaab|hisab|kitna|kitni|kitne|total|summary|bikri|sale|sales|kamayi|kamai|munafa|profit|margin|fayda|top|bestseller|sabse zyada|slow|dead|dheeme|reorder|mangwana|khatam|low stock|bacha|bache|udhaar|udhar|overdue|aging|baki|baaki|batao|bata|dikhao|report|analytics|how much|today|aaj)\b/i.test(
      raw,
    );

  if (!isQuerySignal && params.activeScreenContext !== 'ANALYTICS') {
    return null;
  }

  if (
    params.activeScreenContext === 'INVENTORY' &&
    /\b(stock|bacha|bache|kitna|kitni|khatam|low)\b/i.test(raw) &&
    !/\b(aaya|aayi|aa gaya|rakh|add|set)\b/i.test(raw)
  ) {
    return { intent: 'QUERY_STOCK' };
  }

  let timeRange: AnalyticsRange = 'TODAY';
  if (/\b(mahin[ae]|month|tingalu|masam)\b/i.test(raw)) {
    timeRange = 'MONTH';
  } else if (/\b(30|tees|pichhle|last month)\b/i.test(raw)) {
    timeRange = '30D';
  } else if (/\b(haft[ae]|week|vaara|vaaram|7\s*din)\b/i.test(raw)) {
    timeRange = '7D';
  } else if (/\b(aaj|today|ivattu|inniku|aajcha|aaje)\b/i.test(raw)) {
    timeRange = 'TODAY';
  }

  let focus: AnalyticsFocus = 'SALES_TREND';
  if (/\b(munafa|profit|margin|kamayi|kamai|fayda|labh)\b/i.test(raw)) {
    focus = 'PROFIT_MUNAFA';
  } else if (/\b(top|bestseller|sabse zyada|zyada bik|fast)\b/i.test(raw)) {
    focus = 'TOP_SELLERS';
    if (timeRange === 'TODAY' && !/\b(aaj|today)\b/i.test(raw)) timeRange = '30D';
  } else if (/\b(slow|dead|dheeme|nahi bik|atkaa|atke)\b/i.test(raw)) {
    focus = 'SLOW_DEAD_STOCK';
    if (timeRange === 'TODAY' && !/\b(aaj|today)\b/i.test(raw)) timeRange = '30D';
  } else if (/\b(reorder|mangwana|khatam|low stock)\b/i.test(raw)) {
    focus = 'REORDER_NEEDED';
  } else if (/\b(udhaar|udhar|overdue|aging|vasooli|lena hai|baki|baaki)\b/i.test(raw)) {
    focus = 'AGING_UDHAAR';
    if (timeRange === 'TODAY' && !/\b(aaj|today)\b/i.test(raw)) timeRange = '30D';
  } else if (
    params.activeScreenContext === 'JOB_CARDS' ||
    /\b(job|service|repair|ready)\b/i.test(raw)
  ) {
    focus = 'JOB_PERFORMANCE';
  }

  return { intent: 'QUERY_STORE_ANALYTICS', focus, timeRange };
}

// 4. ADAPTIVE ESCALATION & CONFIDENCE GATE EVALUATOR
export function shouldEscalateToIndicAsr(params: {
  strategy: 'HYBRID_ESCALATION' | 'TWO_HOP_SARVAM' | 'SINGLE_HOP_GEMINI';
  snrDb: number;
  extraction: VoiceExtractionResult;
}): boolean {
  if (params.strategy === 'SINGLE_HOP_GEMINI') return false;
  if (params.strategy === 'TWO_HOP_SARVAM') return true;
  if (params.extraction.acoustic_quality === 'UNINTELLIGIBLE') return false;

  if (params.snrDb < 8.0) return true;
  if (params.extraction.acoustic_quality === 'NOISY') return true;
  if (params.extraction.intent_confidence < 0.8) return true;

  // Query/analytics/meta turns do not carry money amounts or payment modes
  if (READ_OR_META_INTENTS.has(params.extraction.intent)) {
    return false;
  }

  if (params.extraction.amount_confidence < 0.88) return true;
  if (params.extraction.payment_mode_confidence < 0.88) return true;
  if (params.extraction.party_confidence < 0.85) return true;

  // Check unverified colloquial Indian fractional number vs extracted amount
  const colloquial = detectColloquialIndianNumbers(params.extraction.raw_transcript);
  if (colloquial.length > 0 && params.extraction.explicit_total_inr != null) {
    const anyMatches = colloquial.some(
      (c) => Math.abs(c.expectedValue - (params.extraction.explicit_total_inr ?? 0)) < 1
    );
    if (!anyMatches) return true;
  }
  return false;
}

export interface DisagreementCheckResult {
  hasDisagreement: boolean;
  clampedConfidence: number;
  disagreementChips?: [ClarificationChip, ClarificationChip];
  clarificationQuestion?: string;
}

export function detectCrossModelDisagreement(
  primary: VoiceExtractionResult,
  reconciled: VoiceExtractionResult
): DisagreementCheckResult {
  const primaryAmt = primary.explicit_total_inr ?? null;
  const reconciledAmt = reconciled.explicit_total_inr ?? null;

  if (
    primaryAmt !== null &&
    reconciledAmt !== null &&
    Math.abs(primaryAmt - reconciledAmt) >= 1
  ) {
    return {
      hasDisagreement: true,
      clampedConfidence: 0.65,
      clarificationQuestion: `Amount confirm karein: ₹${reconciledAmt} ya ₹${primaryAmt}?`,
      disagreementChips: [
        {
          chipId: 'amt_reconciled',
          label: `₹${reconciledAmt}`,
          patchPayload: { field: 'explicit_total_inr', value: String(reconciledAmt) },
          semanticTone: 'EMERALD',
        },
        {
          chipId: 'amt_primary',
          label: `₹${primaryAmt}`,
          patchPayload: { field: 'explicit_total_inr', value: String(primaryAmt) },
          semanticTone: 'AMBER',
        },
      ],
    };
  }

  const pMode = primary.payment_splits[0]?.mode ?? null;
  const rMode = reconciled.payment_splits[0]?.mode ?? null;
  if (pMode && rMode && pMode !== rMode) {
    return {
      hasDisagreement: true,
      clampedConfidence: 0.65,
      clarificationQuestion: `Payment mode confirm karein: ${rMode} ya ${pMode}?`,
      disagreementChips: [
        {
          chipId: 'mode_reconciled',
          label: `${rMode === 'UDHAAR' ? 'Udhaar Likho' : rMode === 'UPI' ? 'UPI Mila' : 'Cash Mila'}`,
          patchPayload: { field: 'payment_mode', value: rMode },
          semanticTone: rMode === 'UDHAAR' ? 'AMBER' : 'EMERALD',
        },
        {
          chipId: 'mode_primary',
          label: `${pMode === 'UDHAAR' ? 'Udhaar Likho' : pMode === 'UPI' ? 'UPI Mila' : 'Cash Mila'}`,
          patchPayload: { field: 'payment_mode', value: pMode },
          semanticTone: pMode === 'UDHAAR' ? 'AMBER' : 'EMERALD',
        },
      ],
    };
  }

  return {
    hasDisagreement: false,
    clampedConfidence: Math.min(
      reconciled.intent_confidence,
      reconciled.amount_confidence,
      reconciled.payment_mode_confidence
    ),
  };
}

export function computeEffectiveConfidence(
  extraction: VoiceExtractionResult,
  offlineReplayed: boolean,
  ageMs: number
): { effectiveConfidence: number; gateThreshold: number } {
  const needsAmount = [
    'LOG_SALE_OR_UDHAAR',
    'SETTLE_UDHAAR',
    'LOG_EXPENSE',
    'RECONCILE_GALLA',
    'SETTLE_JOB_CARD',
  ].includes(extraction.intent);

  const needsPaymentMode = ['LOG_SALE_OR_UDHAAR', 'SETTLE_UDHAAR', 'SETTLE_JOB_CARD'].includes(
    extraction.intent
  );

  const needsParty = ['SETTLE_UDHAAR', 'CREATE_JOB_CARD'].includes(extraction.intent);

  const scores = [extraction.intent_confidence];
  if (needsAmount) scores.push(extraction.amount_confidence);
  if (needsPaymentMode) scores.push(extraction.payment_mode_confidence);
  if (needsParty) scores.push(extraction.party_confidence);

  const effectiveConfidence = Math.min(...scores);
  // Offline replay >20s requires >=0.90 confidence for silent commit
  const gateThreshold = offlineReplayed && ageMs > 20_000 ? 0.90 : 0.80;
  return { effectiveConfidence, gateThreshold };
}
