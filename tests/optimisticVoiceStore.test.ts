// tests/optimisticVoiceStore.test.ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BootstrapDto, GallaSummaryDto, InventoryItemDto, PartySummaryDto, TransactionCardDto, VoiceTurnResponseDto } from '@shared/contracts';
import { getCurrentIstDate } from '@shared/istDate';
import { appStore, fetchAndHydrateBootstrap } from '../src/client/state/appStore';
import { transitionVoiceOrb } from '../src/client/state/voiceOrbMachine';

function makeTx(id: string, partyName: string, amountPaise: number, nowMs: number): TransactionCardDto {
  return {
    id,
    txType: 'SALE_BILL',
    invoiceNumber: null,
    partyId: null,
    partyName,
    sourceChannel: 'VOICE',
    businessDateIst: getCurrentIstDate(),
    isGstInvoice: false,
    subtotalPaise: amountPaise,
    cgstPaise: 0,
    sgstPaise: 0,
    igstPaise: 0,
    totalAmountPaise: amountPaise,
    cashPaidPaise: amountPaise,
    upiPaidPaise: 0,
    advanceAdjustedPaise: 0,
    udhaarBalancePaise: 0,
    dueDateIst: null,
    proofPhotoUrl: null,
    itemsSummary: '1 item',
    status: 'COMMITTED',
    undoExpiresAtMs: nowMs + 10_000,
    createdAtMs: nowMs,
  };
}

function makeBootstrap(txs: TransactionCardDto[]): BootstrapDto {
  return {
    shop: {
      id: '01M92Y00000000000000000001',
      shopName: 'Test Kirana',
      ownerName: 'Ramesh',
      tradeCategory: 'GENERAL_RETAIL',
      primaryVerticalMode: 'QUICK_BILLING',
      enableInventory: false,
      gstEnabled: false,
      gstin: null,
      stateCode: '29',
      cityLocality: 'Bengaluru',
      preferredLocale: 'hi-IN',
      upiVpa: null,
      upiPayeeName: null,
      phoneE164: null,
      isGuest: true,
      onboardingStep: 'READY',
      nextInvoiceSeq: 1,
    },
    quota: {
      yearMonth: '2026-12',
      tierCode: 'GUEST_TRIAL',
      voiceTurnsUsed: txs.length,
      voiceTurnsLimit: 20,
      snapScansUsed: 0,
      snapScansLimit: 5,
    },
    parties: [],
    todayTransactions: txs,
    todayExpenses: [],
    openJobCards: [],
    inventoryItems: [],
    pendingStaging: [],
    todayGalla: null,
    totalReceivablePaise: 0,
    lowStockCount: 0,
  };
}

describe('Optimistic Parallel Voice Queue & Per-Card 10s Undo Store', () => {
  beforeEach(() => {
    appStore.resetUnauthenticated();
    vi.restoreAllMocks();
  });

  it('tracks parallel optimistic cards, per-turn clarification, and independent per-bill 10s undo timers', () => {
    const baseMs = 1_796_500_000_000;

    // 1. User records Bill A and immediately records Bill B while A is still processing
    appStore.addOptimisticVoiceTurn({
      idempotencyKey: 'turn-key-a',
      createdAtMs: baseMs,
      durationMs: 2100,
      status: 'PROCESSING',
      label: 'Bill (2.1s) process ho raha hai...',
    });
    appStore.addOptimisticVoiceTurn({
      idempotencyKey: 'turn-key-b',
      createdAtMs: baseMs + 1500,
      durationMs: 1800,
      status: 'PROCESSING',
      label: 'Bill (1.8s) process ho raha hai...',
    });

    expect(appStore.getState().optimisticVoiceTurns.map((t) => t.idempotencyKey)).toEqual([
      'turn-key-b',
      'turn-key-a',
    ]);

    // 2. Turn A resolves to clarification while Turn B keeps processing independently
    const clarifyResp: VoiceTurnResponseDto = {
      voiceTurnId: 'vt-a',
      intent: 'CLARIFY_NEEDED',
      gateOutcome: 'CLARIFICATION_ASKED',
      transcript: 'Raju ka 250 likho',
      confidence: 0.65,
      clarificationQuestion: 'Cash mila ya Udhaar likhna hai?',
      clarificationChips: [
        {
          chipId: 'c1',
          label: 'Cash Mila',
          semanticTone: 'EMERALD',
          patchPayload: { field: 'payment_mode', value: 'CASH' },
        },
        {
          chipId: 'c2',
          label: 'Udhaar Likho',
          semanticTone: 'AMBER',
          patchPayload: { field: 'payment_mode', value: 'UDHAAR' },
        },
      ],
      tts: { mode: 'CLIENT_SPEECH_SYNTHESIS', spokenText: 'Cash ya Udhaar?', locale: 'hi-IN' },
    };
    appStore.applyVoiceTurnResolved('turn-key-a', clarifyResp, baseMs + 2500);

    const turnsAfterClarify = appStore.getState().optimisticVoiceTurns;
    expect(turnsAfterClarify.find((t) => t.idempotencyKey === 'turn-key-a')?.status).toBe(
      'NEEDS_CLARIFICATION'
    );
    expect(turnsAfterClarify.find((t) => t.idempotencyKey === 'turn-key-b')?.status).toBe(
      'PROCESSING'
    );

    // 3. Turn B commits at baseMs + 3000 -> moves to todayTransactions with its own 10s Undo window
    const txB = makeTx('tx-b', 'Suresh', 40_000, baseMs + 2800);
    const respB: VoiceTurnResponseDto = {
      voiceTurnId: 'vt-b',
      intent: 'LOG_SALE_OR_UDHAAR',
      gateOutcome: 'COMMITTED',
      transcript: 'Suresh 400 cash',
      confidence: 0.96,
      committedTransaction: txB,
      undoToken: {
        entityType: 'TRANSACTION',
        entityId: txB.id,
        expiresAtMs: baseMs + 12_800,
      },
      tts: { mode: 'CLIENT_SPEECH_SYNTHESIS', spokenText: 'Suresh 400 cash save ho gaya', locale: 'hi-IN' },
    };
    appStore.applyVoiceTurnResolved('turn-key-b', respB, baseMs + 3000);

    expect(appStore.getState().todayTransactions.map((t) => t.id)).toEqual(['tx-b']);
    expect(appStore.getState().undoWindowsByEntityId['tx-b']?.expiresAtMs).toBe(baseMs + 13_000);

    // 4. Turn A completes clarification at baseMs + 7000 -> gets its own 10s Undo window without disturbing Bill B
    const txA = makeTx('tx-a', 'Raju', 25_000, baseMs + 6800);
    appStore.applyVoiceTurnResolved(
      'turn-key-a',
      {
        voiceTurnId: 'vt-a',
        intent: 'LOG_SALE_OR_UDHAAR',
        gateOutcome: 'COMMITTED',
        transcript: 'Raju 250 cash',
        confidence: 1,
        committedTransaction: txA,
        undoToken: {
          entityType: 'TRANSACTION',
          entityId: txA.id,
          expiresAtMs: baseMs + 16_800,
        },
        tts: { mode: 'CLIENT_SPEECH_SYNTHESIS', spokenText: 'Raju 250 save ho gaya', locale: 'hi-IN' },
      },
      baseMs + 7000
    );

    expect(appStore.getState().optimisticVoiceTurns).toHaveLength(0);
    expect(appStore.getState().todayTransactions.map((t) => t.id)).toEqual(['tx-a', 'tx-b']);
    expect(Object.keys(appStore.getState().undoWindowsByEntityId).sort()).toEqual(['tx-a', 'tx-b']);

    // 5. At baseMs + 13500, Bill B's 10s Undo expires while Bill A's Undo remains active!
    appStore.pruneExpiredUndoWindows(baseMs + 13_500);
    expect(Object.keys(appStore.getState().undoWindowsByEntityId)).toEqual(['tx-a']);

    // 6. Undoing Bill A removes only Bill A and leaves Bill B intact
    appStore.removeCommittedEntityLocally('TRANSACTION', 'tx-a');
    expect(appStore.getState().todayTransactions.map((t) => t.id)).toEqual(['tx-b']);
    expect(appStore.getState().undoWindowsByEntityId['tx-a']).toBeUndefined();
  });

  it('prevents stale in-flight bootstrap from overwriting newer optimistic commit', async () => {
    const t0 = Date.now();
    const tx1 = makeTx('tx-1', 'Mohan', 10_000, t0);
    const tx2 = makeTx('tx-2', 'Sohan', 20_000, t0 + 500);

    let resolveFirstBootstrap!: (val: Response) => void;
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveFirstBootstrap = resolve;
          })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            requestId: 'r2',
            serverTimeMs: t0 + 1000,
            data: makeBootstrap([tx2, tx1]),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    const hydrateMock = vi.fn(async () => undefined);
    const pendingBootstrap = fetchAndHydrateBootstrap(hydrateMock);

    // While first bootstrap is in flight, Bill 2 commits optimistically
    appStore.applyVoiceTurnResolved(
      'k-2',
      {
        voiceTurnId: 'vt-2',
        intent: 'LOG_SALE_OR_UDHAAR',
        gateOutcome: 'COMMITTED',
        transcript: 'Sohan 200',
        confidence: 0.95,
        committedTransaction: tx2,
        tts: { mode: 'CLIENT_SPEECH_SYNTHESIS', spokenText: 'Sohan 200 saved', locale: 'hi-IN' },
      },
      t0 + 500
    );

    // Stale first bootstrap arrives containing only tx1
    resolveFirstBootstrap(
      new Response(
        JSON.stringify({
          ok: true,
          requestId: 'r1',
          serverTimeMs: t0,
          data: makeBootstrap([tx1]),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const finalDto = await pendingBootstrap;
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(finalDto?.todayTransactions.map((t) => t.id)).toEqual(['tx-2', 'tx-1']);
    expect(appStore.getState().todayTransactions.map((t) => t.id)).toEqual(['tx-2', 'tx-1']);
  });

  it('keeps voiceOrbMachine non-blocking when recording or TTS ends', () => {
    const listening = transitionVoiceOrb({ phase: 'IDLE' }, { type: 'POINTER_DOWN', nowMs: 1000 });
    expect(listening.phase).toBe('LISTENING');
    const quickTap = transitionVoiceOrb(listening, { type: 'POINTER_UP', nowMs: 1150 });
    expect(quickTap).toMatchObject({ phase: 'LISTENING', mode: 'TAP_TOGGLE' });
    const reset = transitionVoiceOrb(quickTap, { type: 'DISMISS' });
    expect(reset).toEqual({ phase: 'IDLE' });
  });

  it('applies 0ms optimistic save/edit/delete Galla deltas and rolls back cleanly on failure', () => {
    const t0 = Date.now();
    const todayIst = getCurrentIstDate();
    const initialGalla: GallaSummaryDto = {
      businessDateIst: todayIst,
      openingCashPaise: 100_000,
      cashSalesInPaise: 0,
      cashUdhaarCollectedPaise: 0,
      cashJobAdvancesInPaise: 0,
      cashExpensesOutPaise: 0,
      cashSupplierPaidOutPaise: 0,
      expectedClosingCashPaise: 100_000,
      actualCountedCashPaise: null,
      variancePaise: null,
      reconciliationStatus: 'OPEN',
      upiTotalInPaise: 0,
      newUdhaarGivenPaise: 0,
    };
    const raju: PartySummaryDto = {
      id: 'party-raju',
      partyType: 'CUSTOMER',
      displayName: 'Raju',
      disambiguatorTag: null,
      fullLabel: 'Raju',
      normalizedName: 'raju',
      phoneE164: null,
      preferredLocale: 'hi-IN',
      gstin: null,
      receivablePaise: 0,
      payablePaise: 0,
      nextDueDateIst: null,
      lastReminderSentAtMs: null,
      lastActivityAtMs: t0,
    };

    appStore.setState({
      todayGalla: initialGalla,
      parties: [raju],
      totalReceivablePaise: 0,
    });

    // 1. Optimistic Sale Bill: ₹300 total (₹200 Cash + ₹100 Udhaar)
    const bill: TransactionCardDto = {
      ...makeTx('tx-opt-1', 'Raju', 30_000, t0),
      partyId: raju.id,
      cashPaidPaise: 20_000,
      upiPaidPaise: 0,
      udhaarBalancePaise: 10_000,
    };
    appStore.optimisticUpsertTransaction(bill);

    expect(appStore.getState().todayGalla?.cashSalesInPaise).toBe(20_000);
    expect(appStore.getState().todayGalla?.expectedClosingCashPaise).toBe(120_000);
    expect(appStore.getState().todayGalla?.newUdhaarGivenPaise).toBe(10_000);
    expect(appStore.getState().parties[0]?.receivablePaise).toBe(10_000);
    expect(appStore.getState().totalReceivablePaise).toBe(10_000);

    // 2. Optimistic Edit: flip ₹200 Cash -> ₹200 UPI + keep ₹100 Udhaar
    appStore.optimisticUpsertTransaction({
      ...bill,
      cashPaidPaise: 0,
      upiPaidPaise: 20_000,
      udhaarBalancePaise: 10_000,
    });
    expect(appStore.getState().todayGalla?.cashSalesInPaise).toBe(0);
    expect(appStore.getState().todayGalla?.upiTotalInPaise).toBe(20_000);
    expect(appStore.getState().todayGalla?.expectedClosingCashPaise).toBe(100_000);
    expect(appStore.getState().totalReceivablePaise).toBe(10_000);

    // 3. Optimistic "Hatao" Delete + Snapshot Rollback test
    const beforeDelete = appStore.captureOptimisticSnapshot();
    appStore.removeCommittedEntityLocally('TRANSACTION', bill.id);
    expect(appStore.getState().todayTransactions).toHaveLength(0);
    expect(appStore.getState().todayGalla?.upiTotalInPaise).toBe(0);
    expect(appStore.getState().todayGalla?.newUdhaarGivenPaise).toBe(0);
    expect(appStore.getState().totalReceivablePaise).toBe(0);

    // Simulated server failure restores exact pre-delete state
    appStore.restoreOptimisticSnapshot(beforeDelete);
    expect(appStore.getState().todayTransactions).toHaveLength(1);
    expect(appStore.getState().todayGalla?.upiTotalInPaise).toBe(20_000);
    expect(appStore.getState().totalReceivablePaise).toBe(10_000);
  });

  it('links mobile numbers to transactions optimistically and updates LiveActivityBanner', () => {
    const t0 = Date.now();
    const walkInTx = makeTx('tx-walkin', 'Counter', 15_000, t0);
    appStore.setState({ todayTransactions: [walkInTx], parties: [] });

    const newParty: PartySummaryDto = {
      id: 'party-mobile-1',
      partyType: 'CUSTOMER',
      displayName: 'Amit',
      disambiguatorTag: 'Corner',
      fullLabel: 'Amit (Corner)',
      normalizedName: 'amit',
      phoneE164: '+919876543210',
      preferredLocale: 'hi-IN',
      gstin: null,
      receivablePaise: 0,
      payablePaise: 0,
      nextDueDateIst: null,
      lastReminderSentAtMs: null,
      lastActivityAtMs: t0,
    };

    appStore.beginLiveActivity('mob:tx-walkin', 'Mobile number save ho raha hai...');
    expect(appStore.getState().liveActivities[0]?.status).toBe('PENDING');

    appStore.optimisticUpsertParty(newParty, walkInTx.id);
    expect(appStore.getState().parties.find((p) => p.id === newParty.id)?.phoneE164).toBe(
      '+919876543210'
    );
    expect(appStore.getState().todayTransactions[0]?.partyId).toBe(newParty.id);
    expect(appStore.getState().todayTransactions[0]?.partyName).toBe('Amit (Corner)');

    appStore.finishLiveActivity('mob:tx-walkin', 'EMERALD', 'Mobile number save ho gaya.');
    expect(appStore.getState().liveActivities[0]?.status).toBe('DONE');
    appStore.dismissLiveActivity('mob:tx-walkin');
    expect(appStore.getState().liveActivities).toHaveLength(0);
  });

  it('stores clarificationDraftPreview and replaces optimistic clarification bill without Galla double-counting', () => {
    const t0 = Date.now();
    const todayIst = getCurrentIstDate();
    appStore.setState({
      todayGalla: {
        businessDateIst: todayIst,
        openingCashPaise: 50_000,
        cashSalesInPaise: 0,
        cashUdhaarCollectedPaise: 0,
        cashJobAdvancesInPaise: 0,
        cashExpensesOutPaise: 0,
        cashSupplierPaidOutPaise: 0,
        expectedClosingCashPaise: 50_000,
        actualCountedCashPaise: null,
        variancePaise: null,
        reconciliationStatus: 'OPEN',
        upiTotalInPaise: 0,
        newUdhaarGivenPaise: 0,
      },
      parties: [],
      todayTransactions: [],
      optimisticVoiceTurns: [],
    });

    // 1. Server sends CLARIFICATION_ASKED with 3 payment chips + draft preview
    appStore.applyVoiceTurnResolved(
      'clarify-turn-1',
      {
        voiceTurnId: 'vt-clarify-1',
        intent: 'CLARIFY_NEEDED',
        gateOutcome: 'CLARIFICATION_ASKED',
        transcript: 'Raju ka 300 bill',
        confidence: 0.7,
        clarificationQuestion: '₹300 Cash mila, UPI ya Udhaar likhna hai?',
        clarificationChips: [
          { chipId: 'c1', label: '₹300 Cash Mila', patchPayload: { field: 'payment_mode', value: 'CASH' }, semanticTone: 'EMERALD' },
          { chipId: 'c2', label: '₹300 UPI Mila', patchPayload: { field: 'payment_mode', value: 'UPI' }, semanticTone: 'EMERALD' },
          { chipId: 'c3', label: '₹300 Udhaar Likho', patchPayload: { field: 'payment_mode', value: 'UDHAAR' }, semanticTone: 'AMBER' },
        ],
        clarificationDraftPreview: {
          partyId: null,
          partyName: 'Raju',
          totalAmountPaise: 30_000,
          itemsSummary: 'Counter Bill',
          txType: 'SALE_BILL',
          businessDateIst: todayIst,
          paymentMode: null,
        },
        tts: { mode: 'CLIENT_SPEECH_SYNTHESIS', provider: 'client-webspeech', locale: 'hi-IN', spokenText: 'Cash ya UPI?' },
      },
      t0
    );

    const turn = appStore.getState().optimisticVoiceTurns[0];
    expect(turn?.chips).toHaveLength(3);
    expect(turn?.draftPreview?.totalAmountPaise).toBe(30_000);

    // 2. User clicks UPI Mila -> instant optimistic card removed from pending & inserted in todayTransactions
    const tempTxId = 'temp-clarify-tx';
    appStore.removeOptimisticVoiceTurn('clarify-turn-1');
    const optTx: TransactionCardDto = {
      ...makeTx(tempTxId, 'Raju', 30_000, t0),
      cashPaidPaise: 0,
      upiPaidPaise: 30_000,
    };
    appStore.optimisticUpsertTransaction(optTx);
    expect(appStore.getState().optimisticVoiceTurns).toHaveLength(0);
    expect(appStore.getState().todayGalla?.upiTotalInPaise).toBe(30_000);

    // 3. Background clarify API resolves with committed ID -> swaps cleanly without double-counting UPI
    const committedTx: TransactionCardDto = {
      ...optTx,
      id: 'committed-clarify-tx',
    };
    appStore.applyVoiceTurnResolved(
      'clarify-turn-1',
      {
        voiceTurnId: 'vt-clarify-final',
        intent: 'LOG_SALE_OR_UDHAAR',
        gateOutcome: 'COMMITTED',
        transcript: 'Raju ka 300 bill',
        confidence: 0.96,
        committedTransaction: committedTx,
        undoToken: { entityType: 'TRANSACTION', entityId: committedTx.id, expiresAtMs: t0 + 10_000 },
        tts: { mode: 'CLIENT_SPEECH_SYNTHESIS', provider: 'client-webspeech', locale: 'hi-IN', spokenText: 'Raju ₹300 UPI bill save ho gaya.' },
      },
      t0 + 200,
      tempTxId
    );

    expect(appStore.getState().todayTransactions.map((t) => t.id)).toEqual(['committed-clarify-tx']);
    expect(appStore.getState().todayGalla?.upiTotalInPaise).toBe(30_000);
    expect(appStore.getState().todayGalla?.cashSalesInPaise).toBe(0);
  });

  it('immediately syncs inventoryItems and lowStockCount on WALK_TALK_STOCK voice turns and local CRUD helpers', () => {
    const t0 = 1_796_510_000_000;
    const newSku: InventoryItemDto = {
      id: '01M92Y00000000000000009001',
      canonicalName: 'Maggi Masala 70g',
      normalizedKey: 'maggimasala70g',
      aliases: ['maggi'],
      unitLabel: 'pkt',
      sellingPricePaise: 1400,
      lastPurchasePricePaise: 1100,
      mrpPaise: 1500,
      gstRateBps: 500,
      trackQuantity: true,
      currentQtyMilli: 24_000,
      lowStockThresholdMilli: 5000,
      preferredSupplierPartyId: null,
      preferredSupplierName: 'Mahaveer Agencies',
      shelfPhotoUrl: null,
      usageFrequency: 1,
    };

    appStore.addOptimisticVoiceTurn({
      idempotencyKey: 'walk-key-1',
      createdAtMs: t0,
      durationMs: 1600,
      status: 'PROCESSING',
      label: 'Bill (1.6s) process ho raha hai...',
    });

    appStore.applyVoiceTurnResolved(
      'walk-key-1',
      {
        voiceTurnId: 'vt-walk-1',
        intent: 'WALK_TALK_STOCK',
        gateOutcome: 'COMMITTED',
        transcript: 'Maggi 24 packet stock add karo',
        confidence: 0.96,
        stockQueryItems: [newSku],
        updatedInventoryItems: [newSku],
        tts: {
          mode: 'CLIENT_SPEECH_SYNTHESIS',
          provider: 'client-webspeech',
          locale: 'hi-IN',
          spokenText: 'Maggi Masala 70g 24 pkt stock mein save ho gaya.',
        },
      },
      t0 + 150,
    );

    expect(appStore.getState().optimisticVoiceTurns).toHaveLength(0);
    expect(appStore.getState().inventoryItems.map((i) => i.id)).toEqual([newSku.id]);
    expect(appStore.getState().inventoryItems[0]?.currentQtyMilli).toBe(24_000);
    expect(appStore.getState().lowStockCount).toBe(0);
    expect(appStore.getState().liveActivities[0]?.text).toContain('Maggi Masala');

    // Local update lowering stock below threshold increments lowStockCount immediately
    appStore.upsertInventoryItemsLocally([{ ...newSku, currentQtyMilli: 2000 }]);
    expect(appStore.getState().lowStockCount).toBe(1);

    // Local delete clears SKU immediately
    appStore.removeInventoryItemLocally(newSku.id);
    expect(appStore.getState().inventoryItems).toHaveLength(0);
    expect(appStore.getState().lowStockCount).toBe(0);
  });
});
