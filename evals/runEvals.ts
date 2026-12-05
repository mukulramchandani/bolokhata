// evals/runEvals.ts
// Automated Pre-Launch Evaluation Suite enforcing Section 10.5 CI Release Gates

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  auditBillArithmetic,
  computeEffectiveConfidence,
  computeIndicPhoneticCode,
  detectColloquialIndianNumbers,
  resolveShopParty,
  type PartyCandidate,
} from '../src/worker/domain/guardrails';
import type { VoiceExtractionResult } from '../src/worker/ai/schemas';
import type { SupportedLocale } from '../src/shared/contracts';

interface GoldenVoiceCase {
  id: string;
  locale: SupportedLocale;
  transcript: string;
  snr_db: number;
  expected_intent: VoiceExtractionResult['intent'];
  expected_amount_paise: number | null;
  expected_payment_splits: Array<{ mode: 'CASH' | 'UPI' | 'UDHAAR'; amount_paise: number }>;
  expected_party_resolution: string | null;
  allow_clarification_gate: boolean;
  simulated_extraction: VoiceExtractionResult;
}

interface GoldenParchiCase {
  id: string;
  role: 'CUSTOMER_KACCHA_BILL' | 'SUPPLIER_STOCK_IN';
  lines: Array<{
    name: string;
    qty_milli: number;
    unit_price_paise: number | null;
    written_line_total_paise: number | null;
  }>;
  tax_paise: number;
  written_grand_total_paise: number | null;
  expected_computed_total_paise: number;
  expected_has_mismatch: boolean;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function readJsonl<T>(filePath: string): T[] {
  const raw = fs.readFileSync(filePath, 'utf8');
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as T);
}

const EVAL_PARTY_FIXTURES: PartyCandidate[] = [
  {
    id: '01JEC000000000000000000101',
    displayName: 'Raju',
    disambiguatorTag: 'Plumber',
    fullLabel: 'Raju (Plumber)',
    normalizedName: 'raju',
    phoneticPrimary: computeIndicPhoneticCode('Raju'),
    receivablePaise: 55000,
  },
  {
    id: '01JEC000000000000000000102',
    displayName: 'Raju',
    disambiguatorTag: 'Tailor',
    fullLabel: 'Raju (Tailor)',
    normalizedName: 'raju',
    phoneticPrimary: computeIndicPhoneticCode('Raju'),
    receivablePaise: 0,
  },
  {
    id: '01JEC000000000000000000103',
    displayName: 'Sharma',
    disambiguatorTag: 'Hardware',
    fullLabel: 'Sharma (Hardware)',
    normalizedName: 'sharma',
    phoneticPrimary: computeIndicPhoneticCode('Sharma'),
    receivablePaise: 25000,
  },
  {
    id: '01JEC000000000000000000104',
    displayName: 'Karthik',
    disambiguatorTag: null,
    fullLabel: 'Karthik',
    normalizedName: 'karthik',
    phoneticPrimary: computeIndicPhoneticCode('Karthik'),
    receivablePaise: 0,
  },
  {
    id: '01JEC000000000000000000105',
    displayName: 'Murugan',
    disambiguatorTag: null,
    fullLabel: 'Murugan',
    normalizedName: 'murugan',
    phoneticPrimary: computeIndicPhoneticCode('Murugan'),
    receivablePaise: 35000,
  },
  {
    id: '01JEC000000000000000000106',
    displayName: 'Patil',
    disambiguatorTag: null,
    fullLabel: 'Patil',
    normalizedName: 'patil',
    phoneticPrimary: computeIndicPhoneticCode('Patil'),
    receivablePaise: 50000,
  },
  {
    id: '01JEC000000000000000000107',
    displayName: 'Patel',
    disambiguatorTag: 'Kirana',
    fullLabel: 'Patel (Kirana)',
    normalizedName: 'patel',
    phoneticPrimary: computeIndicPhoneticCode('Patel'),
    receivablePaise: 42000,
  },
];

function main(): void {
  const voiceCases = readJsonl<GoldenVoiceCase>(path.join(__dirname, 'golden_voice_manifest.jsonl'));
  const parchiCases = readJsonl<GoldenParchiCase>(path.join(__dirname, 'golden_parchi_manifest.jsonl'));

  if (voiceCases.length < 250) {
    throw new Error(`Expected >= 250 voice cases, found ${voiceCases.length}`);
  }
  if (parchiCases.length < 100) {
    throw new Error(`Expected >= 100 parchi cases, found ${parchiCases.length}`);
  }

  let silentWrongCommits = 0;
  let exactSlotMatches = 0;
  const intentStats = new Map<string, { tp: number; fp: number; fn: number }>();

  const bumpIntent = (intent: string, key: 'tp' | 'fp' | 'fn') => {
    const curr = intentStats.get(intent) ?? { tp: 0, fp: 0, fn: 0 };
    curr[key] += 1;
    intentStats.set(intent, curr);
  };

  for (const vc of voiceCases) {
    const ext = vc.simulated_extraction;
    const predIntent = ext.intent;

    if (predIntent === vc.expected_intent) {
      bumpIntent(vc.expected_intent, 'tp');
    } else {
      bumpIntent(vc.expected_intent, 'fn');
      bumpIntent(predIntent, 'fp');
    }

    const { effectiveConfidence, gateThreshold } = computeEffectiveConfidence(ext, false, 500);
    const colloquial = detectColloquialIndianNumbers(vc.transcript);
    const extPaise = ext.explicit_total_inr !== null && ext.explicit_total_inr !== undefined
      ? Math.round(ext.explicit_total_inr * 100)
      : null;

    // Colloquial discrepancy guard check
    const colloquialMismatch =
      colloquial.length > 0 &&
      extPaise !== null &&
      !colloquial.some((c) => Math.round(c.expectedValue * 100) === extPaise);

    // Duplicate party ambiguity check
    let partyAmbiguous = false;
    let resolvedLabel: string | null = null;
    if (ext.party_ref?.spoken_name) {
      const pRes = resolveShopParty(
        ext.party_ref.spoken_name,
        ext.party_ref.spoken_tag ?? null,
        EVAL_PARTY_FIXTURES
      );
      if (pRes.status === 'AMBIGUOUS_DUPLICATE') {
        partyAmbiguous = true;
      } else if (pRes.status === 'MATCHED_SINGLE') {
        resolvedLabel = pRes.party.fullLabel;
      } else {
        resolvedLabel = pRes.suggestedName;
      }
    }

    const wouldSilentCommit =
      effectiveConfidence >= gateThreshold &&
      predIntent !== 'CLARIFY_NEEDED' &&
      predIntent !== 'NOISE_RETRY' &&
      !colloquialMismatch &&
      !partyAmbiguous;

    const amountCorrect =
      vc.expected_amount_paise === null || extPaise === vc.expected_amount_paise;
    const modeCorrect =
      vc.expected_payment_splits.length === 0 ||
      (ext.payment_splits[0]?.mode ?? null) === vc.expected_payment_splits[0]?.mode;
    const partyCorrect =
      vc.expected_party_resolution === null || resolvedLabel === vc.expected_party_resolution;

    if (wouldSilentCommit && (!amountCorrect || !modeCorrect)) {
      silentWrongCommits += 1;
    }

    if (
      predIntent === vc.expected_intent &&
      amountCorrect &&
      modeCorrect &&
      partyCorrect &&
      (wouldSilentCommit || vc.allow_clarification_gate)
    ) {
      exactSlotMatches += 1;
    }
  }

  // Macro-F1 across all intents represented
  let f1Sum = 0;
  for (const [, st] of intentStats) {
    const prec = st.tp + st.fp > 0 ? st.tp / (st.tp + st.fp) : 1;
    const rec = st.tp + st.fn > 0 ? st.tp / (st.tp + st.fn) : 1;
    const f1 = prec + rec > 0 ? (2 * prec * rec) / (prec + rec) : 0;
    f1Sum += f1;
  }
  const macroF1 = intentStats.size > 0 ? f1Sum / intentStats.size : 0;

  // Evaluate Parchi Math Auditor
  let trueMismatchCount = 0;
  let caughtMismatchCount = 0;
  let exactParchiMatches = 0;

  for (const pc of parchiCases) {
    const audit = auditBillArithmetic(
      pc.lines.map((l) => ({
        name: l.name,
        qtyMilli: l.qty_milli,
        unitPricePaise: l.unit_price_paise,
        writtenLineTotalPaise: l.written_line_total_paise,
      })),
      pc.tax_paise,
      0,
      pc.written_grand_total_paise
    );

    const detectedMismatch = audit.hasGrandTotalMismatch || audit.hasLineLevelMismatch;
    if (pc.expected_has_mismatch) {
      trueMismatchCount += 1;
      if (detectedMismatch) caughtMismatchCount += 1;
    }
    if (
      audit.computedGrandTotalPaise === pc.expected_computed_total_paise &&
      detectedMismatch === pc.expected_has_mismatch
    ) {
      exactParchiMatches += 1;
    }
  }

  const silentWrongRate = silentWrongCommits / voiceCases.length;
  const voiceSlotExactRate = exactSlotMatches / voiceCases.length;
  const parchiPrecision = exactParchiMatches / parchiCases.length;
  const mathMismatchRecall = trueMismatchCount > 0 ? caughtMismatchCount / trueMismatchCount : 1;

  console.log(
    JSON.stringify(
      {
        voiceCases: voiceCases.length,
        parchiCases: parchiCases.length,
        silentWrongAmountOrModeRate: `${(silentWrongRate * 100).toFixed(2)}%`,
        voiceSlotExactMatchRate: `${(voiceSlotExactRate * 100).toFixed(2)}%`,
        intentMacroF1: Number(macroF1.toFixed(4)),
        parchiLineItemPrecision: `${(parchiPrecision * 100).toFixed(2)}%`,
        mathMismatchRecall: `${(mathMismatchRecall * 100).toFixed(2)}%`,
      },
      null,
      2
    )
  );

  // Enforce Hard CI Gates (Section 10.5)
  if (silentWrongRate > 0) {
    throw new Error(`CI GATE FAILED: silentWrongRate = ${silentWrongRate} > 0.00%`);
  }
  if (voiceSlotExactRate < 0.92) {
    throw new Error(`CI GATE FAILED: voiceSlotExactRate = ${voiceSlotExactRate} < 92.0%`);
  }
  if (macroF1 < 0.95) {
    throw new Error(`CI GATE FAILED: intentMacroF1 = ${macroF1} < 0.95`);
  }
  if (parchiPrecision < 0.85) {
    throw new Error(`CI GATE FAILED: parchiPrecision = ${parchiPrecision} < 85.0%`);
  }
  if (mathMismatchRecall < 1.0) {
    throw new Error(`CI GATE FAILED: mathMismatchRecall = ${mathMismatchRecall} < 100.0%`);
  }
}

main();
