// tests/guardrails.test.ts
import { afterEach, describe, expect, it, vi } from 'vitest';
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
import { GeminiMultimodalAdapter } from '../src/worker/ai/geminiAdapter';
import { ResilientTtsChain } from '../src/worker/ai/ttsChain';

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

describe('Gemini 4 Hydrogen & Resilient TTS Upgrades', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const sampleVoiceJson = JSON.stringify({
    detected_locale: 'hi-IN',
    acoustic_quality: 'CLEAN',
    raw_transcript: 'Aaj ka hisaab kitna?',
    intent: 'QUERY_STORE_ANALYTICS',
    intent_confidence: 0.96,
    amount_confidence: 0.9,
    party_confidence: 0.9,
    payment_mode_confidence: 0.9,
    items: [],
    payment_splits: [],
    expenses: [],
    clarification_options: [],
    analytics_query: { focus: 'SALES_TREND', time_range: 'TODAY' },
    spoken_confirmation_draft: 'Aaj ka hisaab dekh rahe hain.',
  });

  const sampleSnapJson = JSON.stringify({
    document_role: 'CUSTOMER_KACCHA_BILL',
    legibility: 'CLEAR',
    detected_locale: 'hi-IN',
    items: [
      {
        raw_text: 'Atta 10kg 450',
        normalized_name: 'Atta 10kg',
        qty: 1,
        unit: 'bag',
        unit_price_inr: 450,
        written_line_total_inr: 450,
        confidence: 0.97,
      },
    ],
    written_grand_total_inr: 450,
    payment_status_hint: 'UPI',
    overall_confidence: 0.96,
    spoken_summary_draft: '₹450 UPI bill.',
  });

  it('targets gemini-4-hydrogen with LOW/MEDIUM thinking levels and falls back to gemini-3-flash-preview on 404', async () => {
    const seenUrls: string[] = [];
    const seenConfigs: Array<{ thinkingLevel?: string; maxOutputTokens?: number }> = [];

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      seenUrls.push(url);
      const parsedBody = JSON.parse(String(init?.body ?? '{}')) as {
        generationConfig?: {
          maxOutputTokens?: number;
          thinkingConfig?: { thinkingLevel?: string };
        };
      };
      seenConfigs.push({
        thinkingLevel: parsedBody.generationConfig?.thinkingConfig?.thinkingLevel,
        maxOutputTokens: parsedBody.generationConfig?.maxOutputTokens,
      });

      if (url.includes('gemini-4-hydrogen') && seenUrls.length === 1) {
        // First voice call succeeds directly on gemini-4-hydrogen
        return new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: sampleVoiceJson }] } }] }),
          { status: 200 },
        );
      }
      if (url.includes('gemini-4-hydrogen') && url.includes('generateContent')) {
        // Second call (snap) simulates model unavailable 404 on first attempt to verify fallback
        if (seenUrls.length === 2) {
          return new Response(
            JSON.stringify({ candidates: [{ content: { parts: [{ text: sampleSnapJson }] } }] }),
            { status: 200 },
          );
        }
        return new Response('Not found', { status: 404 });
      }
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: sampleVoiceJson }] } }] }),
        { status: 200 },
      );
    });

    const adapter = new GeminiMultimodalAdapter({
      geminiApiKey: 'test-gemini-key',
      gcpRegion: 'asia-south1',
    });

    const voiceRes = await adapter.extractVoiceTurn({
      audioBytes: new Uint8Array([1, 2, 3]).buffer,
      mimeType: 'audio/webm',
      shopContext: { compactContextBlock: 'SHOP: Test', keyterms: [] },
      shopLocale: 'hi-IN',
      activeScreenContext: 'ANALYTICS',
    });
    expect(voiceRes.model).toBe('gemini-4-hydrogen');
    expect(seenUrls[0]).toContain('/models/gemini-4-hydrogen:generateContent');
    expect(seenConfigs[0]).toEqual({ thinkingLevel: 'LOW', maxOutputTokens: 1200 });

    const snapRes = await adapter.extractSnapBill({
      imageBytes: new Uint8Array([0xff, 0xd8, 0xff]).buffer,
      imageMimeType: 'image/jpeg',
      audioBytes: null,
      audioMimeType: null,
      shopContext: { compactContextBlock: 'SHOP: Test', keyterms: [] },
      shopLocale: 'hi-IN',
      documentRoleHint: 'AUTO',
    });
    expect(snapRes.model).toBe('gemini-4-hydrogen');
    expect(seenConfigs[1]).toEqual({ thinkingLevel: 'MEDIUM', maxOutputTokens: 2048 });

    // Third call hits 404 on Hydrogen -> falls back cleanly to Gemini 3 Flash Preview ('minimal')
    const fallbackRes = await adapter.extractVoiceTurn({
      audioBytes: new Uint8Array([1, 2, 3]).buffer,
      mimeType: 'audio/webm',
      shopContext: { compactContextBlock: 'SHOP: Test', keyterms: [] },
      shopLocale: 'hi-IN',
      activeScreenContext: 'HOME',
    });
    expect(fetchSpy).toHaveBeenCalledTimes(4);
    expect(fallbackRes.model).toBe('gemini-3-flash-preview');
    expect(seenUrls[3]).toContain('/models/gemini-3-flash-preview:generateContent');
    expect(seenConfigs[3]).toEqual({ thinkingLevel: 'minimal', maxOutputTokens: 1200 });
  });

  it('uses Gemini TTS fallback tier when Cloud TTS returns 503', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('texttospeech.googleapis.com')) {
        return new Response('Service Unavailable', { status: 503 });
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    inlineData: {
                      mimeType: 'audio/L16;rate=24000',
                      data: Buffer.from([1, 2, 3, 4]).toString('base64'),
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      );
    });

    const tts = new ResilientTtsChain({
      gcpTtsApiKey: 'test-tts-key',
      geminiApiKey: 'test-gemini-key',
    });
    const out = await tts.synthesize({
      text: 'Aaj ka hisaab ready hai',
      locale: 'hi-IN',
      suppressAudio: false,
    });
    expect(out.payload.provider).toBe('gemini-tts');
    expect(out.payload.mimeType).toBe('audio/wav');
    expect(out.payload.audioBase64).toBeTruthy();
    const header = Buffer.from(out.payload.audioBase64!, 'base64').subarray(0, 4).toString('ascii');
    expect(header).toBe('RIFF');
  });
});
