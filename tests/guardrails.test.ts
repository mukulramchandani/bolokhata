// tests/guardrails.test.ts
import { describe, expect, it } from 'vitest';
import {
  auditBillArithmetic,
  computeEffectiveConfidence,
  computeIndicPhoneticCode,
  detectColloquialIndianNumbers,
  detectCrossModelDisagreement,
  inferStoreQueryFromTranscript,
  normalizeSpokenUnitAndQty,
  resolveShopParty,
  shouldEscalateToIndicAsr,
  type PartyCandidate,
} from '../src/worker/domain/guardrails';
import type { VoiceExtractionResult } from '../src/worker/ai/schemas';

describe('Colloquial Indian Number & Fractional Unit Normalizer', () => {
  it('detects colloquial Hindi/regional fractional money phrases accurately', () => {
    expect(detectColloquialIndianNumbers('Raju ka sawa sau likh do')[0]?.expectedValue).toBe(125);
    expect(detectColloquialIndianNumbers('dedh sau cash mila')[0]?.expectedValue).toBe(150);
    expect(detectColloquialIndianNumbers('paune do sau rupaye')[0]?.expectedValue).toBe(175);
    expect(detectColloquialIndianNumbers('dhai sau ka bill')[0]?.expectedValue).toBe(250);
    expect(detectColloquialIndianNumbers('sade teen sau udhaar')[0]?.expectedValue).toBe(350);
    expect(detectColloquialIndianNumbers('sawa hazaar UPI')[0]?.expectedValue).toBe(1250);
    expect(detectColloquialIndianNumbers('dedh hazaar advance')[0]?.expectedValue).toBe(1500);
    expect(detectColloquialIndianNumbers('dhai hazaar jama')[0]?.expectedValue).toBe(2500);
    expect(detectColloquialIndianNumbers('डेढ़ सौ उधार')[0]?.expectedValue).toBe(150);
  });

  it('normalizes fractional quantities and Indian shop units to integer milli-units', () => {
    expect(normalizeSpokenUnitAndQty(1, 'kilo', 'pao kilo cheeni')).toEqual({
      qtyMilli: 250,
      unitLabel: 'kg',
    });
    expect(normalizeSpokenUnitAndQty(1, 'kilo', 'aadha kilo dal')).toEqual({
      qtyMilli: 500,
      unitLabel: 'kg',
    });
    expect(normalizeSpokenUnitAndQty(1, 'litre', 'sawa litre doodh')).toEqual({
      qtyMilli: 1250,
      unitLabel: 'ltr',
    });
    expect(normalizeSpokenUnitAndQty(1, 'kg', 'dedh kilo aata')).toEqual({
      qtyMilli: 1500,
      unitLabel: 'kg',
    });
    expect(normalizeSpokenUnitAndQty(3, 'peti', '3 peti cold drink')).toEqual({
      qtyMilli: 3000,
      unitLabel: 'box',
    });
    expect(normalizeSpokenUnitAndQty(2, 'darjan', '2 darjan kele')).toEqual({
      qtyMilli: 2000,
      unitLabel: 'doz',
    });
  });
});

describe('Deterministic Math Auditor (auditBillArithmetic)', () => {
  it('passes exact matching bills without mismatch flags', () => {
    const res = auditBillArithmetic(
      [
        { name: 'PVC Pipe', qtyMilli: 2000, unitPricePaise: 18000, writtenLineTotalPaise: 36000 },
        { name: 'Valve', qtyMilli: 1000, unitPricePaise: 9000, writtenLineTotalPaise: 9000 },
      ],
      0,
      0,
      45000
    );
    expect(res.computedSubtotalPaise).toBe(45000);
    expect(res.computedGrandTotalPaise).toBe(45000);
    expect(res.mismatchPaise).toBe(0);
    expect(res.hasLineLevelMismatch).toBe(false);
    expect(res.hasGrandTotalMismatch).toBe(false);
  });

  it('catches the ₹390 written vs ₹410 computed kaccha parchi addition mistake', () => {
    const res = auditBillArithmetic(
      [
        { name: 'LED Bulb', qtyMilli: 3000, unitPricePaise: 11000, writtenLineTotalPaise: 33000 },
        { name: 'Holder', qtyMilli: 2000, unitPricePaise: 4000, writtenLineTotalPaise: 8000 },
      ],
      0,
      0,
      39000
    );
    expect(res.computedGrandTotalPaise).toBe(41000);
    expect(res.statedTotalPaise).toBe(39000);
    expect(res.mismatchPaise).toBe(2000);
    expect(res.hasGrandTotalMismatch).toBe(true);
    expect(res.hasLineLevelMismatch).toBe(false);
  });

  it('flags line-level multiplication errors >= ₹1.00', () => {
    const res = auditBillArithmetic(
      [
        { name: 'Wire Roll', qtyMilli: 3000, unitPricePaise: 11000, writtenLineTotalPaise: 31000 },
      ],
      0,
      0,
      31000
    );
    expect(res.hasLineLevelMismatch).toBe(true);
    expect(res.hasGrandTotalMismatch).toBe(true);
    expect(res.mismatchPaise).toBe(2000);
  });
});

describe('Indic Phonetic & Duplicate-Name Party Resolver', () => {
  const shopParties: PartyCandidate[] = [
    {
      id: '01JEC000000000000000000001',
      displayName: 'Raju',
      disambiguatorTag: 'Plumber',
      fullLabel: 'Raju (Plumber)',
      normalizedName: 'raju',
      phoneticPrimary: computeIndicPhoneticCode('Raju'),
      receivablePaise: 55000,
    },
    {
      id: '01JEC000000000000000000002',
      displayName: 'Raju',
      disambiguatorTag: 'Tailor',
      fullLabel: 'Raju (Tailor)',
      normalizedName: 'raju',
      phoneticPrimary: computeIndicPhoneticCode('Raju'),
      receivablePaise: 0,
    },
    {
      id: '01JEC000000000000000000003',
      displayName: 'Bhavesh',
      disambiguatorTag: 'Indiranagar',
      fullLabel: 'Bhavesh (Indiranagar)',
      normalizedName: 'bhavesh',
      phoneticPrimary: computeIndicPhoneticCode('Bhavesh'),
      receivablePaise: 120000,
    },
  ];

  it('strips honorifics and collapses aspirated Indic variants phonetically', () => {
    expect(computeIndicPhoneticCode('Raajuu ji')).toBe(computeIndicPhoneticCode('Raju'));
    expect(computeIndicPhoneticCode('Bhavesh bhai')).toBe(computeIndicPhoneticCode('Bavesh'));
    expect(computeIndicPhoneticCode('Shankar anna')).toBe(computeIndicPhoneticCode('Sankar'));
  });

  it('returns AMBIGUOUS_DUPLICATE when speaker says "Raju" without tag', () => {
    const res = resolveShopParty('Raju ji', null, shopParties);
    expect(res.status).toBe('AMBIGUOUS_DUPLICATE');
    if (res.status === 'AMBIGUOUS_DUPLICATE') {
      expect(res.candidates.map((c) => c.id)).toEqual([
        '01JEC000000000000000000001',
        '01JEC000000000000000000002',
      ]);
    }
  });

  it('disambiguates duplicate name cleanly when tag is spoken', () => {
    const res = resolveShopParty('Raju', 'Tailor', shopParties);
    expect(res.status).toBe('MATCHED_SINGLE');
    if (res.status === 'MATCHED_SINGLE') {
      expect(res.party.fullLabel).toBe('Raju (Tailor)');
    }
  });

  it('matches aspirated phonetic variants without creating duplicates', () => {
    const res = resolveShopParty('Bavesh bhai', null, shopParties);
    expect(res.status).toBe('MATCHED_SINGLE');
    if (res.status === 'MATCHED_SINGLE') {
      expect(res.party.displayName).toBe('Bhavesh');
    }
  });
});

describe('Confidence Gate & Cross-Model Disagreement Clamping', () => {
  const baseExtraction: VoiceExtractionResult = {
    detected_locale: 'hi-IN',
    acoustic_quality: 'CLEAN',
    raw_transcript: 'Raju ka 450 cash likh do',
    intent: 'LOG_SALE_OR_UDHAAR',
    intent_confidence: 0.95,
    amount_confidence: 0.94,
    party_confidence: 0.92,
    payment_mode_confidence: 0.95,
    items: [],
    explicit_total_inr: 450,
    payment_splits: [{ mode: 'CASH', amount_inr: 450, is_remainder: false }],
    expenses: [],
    clarification_options: [],
    spoken_confirmation_draft: 'Done!',
  };

  it('triggers Indic ASR escalation when SNR < 8 dB or amount confidence < 0.88', () => {
    expect(
      shouldEscalateToIndicAsr({
        strategy: 'HYBRID_ESCALATION',
        snrDb: 6.2,
        extraction: baseExtraction,
      })
    ).toBe(true);

    expect(
      shouldEscalateToIndicAsr({
        strategy: 'HYBRID_ESCALATION',
        snrDb: 18,
        extraction: { ...baseExtraction, amount_confidence: 0.84 },
      })
    ).toBe(true);

    expect(
      shouldEscalateToIndicAsr({
        strategy: 'HYBRID_ESCALATION',
        snrDb: 18,
        extraction: baseExtraction,
      })
    ).toBe(false);
  });

  it('clamps confidence to 0.65 (< 0.80) on primary vs ASR disagreement', () => {
    const disagreed = detectCrossModelDisagreement(baseExtraction, {
      ...baseExtraction,
      explicit_total_inr: 550,
    });
    expect(disagreed.hasDisagreement).toBe(true);
    expect(disagreed.clampedConfidence).toBe(0.65);
    expect(disagreed.disagreementChips).toHaveLength(2);
  });

  it('enforces stricter 0.90 gate threshold on stale (>20s) offline replays', () => {
    const freshGate = computeEffectiveConfidence(
      { ...baseExtraction, amount_confidence: 0.85 },
      false,
      500
    );
    expect(freshGate.gateThreshold).toBe(0.8);
    expect(freshGate.effectiveConfidence).toBe(0.85);

    const staleOfflineGate = computeEffectiveConfidence(
      { ...baseExtraction, amount_confidence: 0.85 },
      true,
      35_000
    );
    expect(staleOfflineGate.gateThreshold).toBe(0.9);
    expect(staleOfflineGate.effectiveConfidence < staleOfflineGate.gateThreshold).toBe(true);
  });

  it('skips Indic ASR escalation on clean query intents and rescues spoken hisaab queries', () => {
    expect(
      shouldEscalateToIndicAsr({
        strategy: 'HYBRID_ESCALATION',
        snrDb: 18,
        extraction: {
          ...baseExtraction,
          intent: 'QUERY_STORE_ANALYTICS',
          amount_confidence: 0,
          payment_mode_confidence: 0,
          party_confidence: 0,
          explicit_total_inr: null,
          payment_splits: [],
        },
      }),
    ).toBe(false);

    expect(
      inferStoreQueryFromTranscript({
        transcript: 'Aaj ka hisaab kitna?',
        activeScreenContext: 'ANALYTICS',
      }),
    ).toEqual({
      intent: 'QUERY_STORE_ANALYTICS',
      focus: 'SALES_TREND',
      timeRange: 'TODAY',
    });

    expect(
      inferStoreQueryFromTranscript({
        transcript: 'Is hafte kitna munafa hua?',
        activeScreenContext: 'ANALYTICS',
      }),
    ).toEqual({
      intent: 'QUERY_STORE_ANALYTICS',
      focus: 'PROFIT_MUNAFA',
      timeRange: '7D',
    });

    expect(
      inferStoreQueryFromTranscript({
        transcript: 'Chini kitna bacha hai?',
        activeScreenContext: 'INVENTORY',
      }),
    ).toEqual({
      intent: 'QUERY_STOCK',
    });

    expect(
      inferStoreQueryFromTranscript({
        transcript: 'Sharma ji ne 500 jama kar diya',
        activeScreenContext: 'KHATA',
      }),
    ).toBeNull();
  });
});
