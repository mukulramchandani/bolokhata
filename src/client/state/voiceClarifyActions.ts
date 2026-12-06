// src/client/state/voiceClarifyActions.ts
// Shared clarification-chip resolver usable from any screen showing VoiceTurnStatusStrip
import type {
  ClarificationChip,
  TransactionCardDto,
  TtsResponsePayload,
  VoiceTurnResponseDto,
} from '@shared/contracts';
import { getCurrentIstDate } from '@shared/istDate';
import { rupeesToPaise } from '@shared/currency';
import { generateUlid } from '@shared/ulid';
import type { IAudioRecorder, ILocalStore } from '../adapters/interfaces';
import { Earcons } from '../adapters/media/earconsAndHaptics';
import {
  apiFetchJson,
  appStore,
  fetchAndHydrateBootstrap,
  type OptimisticVoiceTurn,
} from './appStore';

export function resolveVoiceClarificationChip(params: {
  turn: OptimisticVoiceTurn;
  chip: ClarificationChip;
  audioRecorder: IAudioRecorder;
  localStore: ILocalStore;
}): void {
  const { turn, chip, audioRecorder, localStore } = params;
  if (!turn.voiceTurnId) return;

  const chosenField = String(chip.patchPayload.field || 'payment_mode');
  const chosenValue = String(chip.patchPayload.value || '');
  const now = Date.now();
  const businessDateIst = turn.draftPreview?.businessDateIst ?? getCurrentIstDate();
  const snapshot = appStore.captureOptimisticSnapshot();
  const activityId = `clarify:${turn.voiceTurnId}`;

  const draft = turn.draftPreview;
  const resolvedTotalPaise =
    chosenField === 'explicit_total_inr'
      ? rupeesToPaise(Number(chosenValue) || 0)
      : (draft?.totalAmountPaise ?? 0);

  let resolvedPartyId = draft?.partyId ?? null;
  let resolvedPartyName = draft?.partyName ?? null;
  if (chosenField === 'party_id') {
    resolvedPartyId = chosenValue;
    resolvedPartyName = chip.label;
  } else if (chosenField === 'party_name') {
    resolvedPartyId = null;
    resolvedPartyName = chosenValue;
  }

  const modeFromChip =
    chosenField === 'payment_mode'
      ? (chosenValue as 'CASH' | 'UPI' | 'UDHAAR')
      : (draft?.paymentMode ?? 'CASH');

  let tempTxId: string | undefined;
  appStore.removeOptimisticVoiceTurn(turn.idempotencyKey);
  Earcons.committed();
  appStore.beginLiveActivity(activityId, `${chip.label} • Save ho raha hai...`);

  if (resolvedTotalPaise > 0) {
    tempTxId = generateUlid(now);
    const isUpi = modeFromChip === 'UPI';
    const isUdhaar = modeFromChip === 'UDHAAR';
    const isCash = !isUpi && !isUdhaar;
    const optimisticTx: TransactionCardDto = {
      id: tempTxId,
      txType: draft?.txType ?? 'SALE_BILL',
      invoiceNumber: null,
      partyId: resolvedPartyId,
      partyName: resolvedPartyName,
      sourceChannel: 'VOICE',
      businessDateIst,
      isGstInvoice: false,
      subtotalPaise: resolvedTotalPaise,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalAmountPaise: resolvedTotalPaise,
      cashPaidPaise: isCash ? resolvedTotalPaise : 0,
      upiPaidPaise: isUpi ? resolvedTotalPaise : 0,
      advanceAdjustedPaise: 0,
      udhaarBalancePaise: isUdhaar ? resolvedTotalPaise : 0,
      dueDateIst: null,
      proofPhotoUrl: null,
      itemsSummary: draft?.itemsSummary || 'Counter Bill',
      status: 'COMMITTED',
      undoExpiresAtMs: now + 10_000,
      createdAtMs: now,
    };
    appStore.optimisticUpsertTransaction(optimisticTx);
  }

  void apiFetchJson<VoiceTurnResponseDto>('/api/voice/clarify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      idempotencyKey: generateUlid(),
      pendingTurnId: turn.voiceTurnId,
      chosenField,
      value: chosenValue,
      businessDateIst,
      deferTts: true,
    }),
  })
    .then(async (res) => {
      appStore.applyVoiceTurnResolved(turn.idempotencyKey, res.data, Date.now(), tempTxId);
      const invUpdates =
        res.data.updatedInventoryItems && res.data.updatedInventoryItems.length > 0
          ? res.data.updatedInventoryItems
          : res.data.intent === 'WALK_TALK_STOCK' &&
              res.data.stockQueryItems &&
              res.data.stockQueryItems.length > 0
            ? res.data.stockQueryItems
            : [];
      if (invUpdates.length > 0) {
        void localStore.upsertInventoryItems(invUpdates).catch(() => undefined);
      }
      appStore.finishLiveActivity(
        activityId,
        'EMERALD',
        res.data.tts.spokenText || 'Entry save ho gayi!',
      );
      void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);

      let ttsToPlay = res.data.tts;
      if (ttsToPlay.mode === 'CLIENT_SPEECH_SYNTHESIS' && navigator.onLine && ttsToPlay.spokenText) {
        try {
          const ttsRes = await apiFetchJson<TtsResponsePayload>('/api/voice/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: ttsToPlay.spokenText, locale: ttsToPlay.locale }),
          });
          ttsToPlay = ttsRes.data;
        } catch {
          // fall back silently
        }
      }
      await audioRecorder.playTtsPayload(ttsToPlay);
    })
    .catch((err) => {
      appStore.restoreOptimisticSnapshot(snapshot);
      appStore.addOptimisticVoiceTurn({ ...turn, busyClarifying: false });
      appStore.finishLiveActivity(
        activityId,
        'CRIMSON',
        err instanceof Error ? err.message : 'Save nahi ho paya — wapas rakha gaya',
      );
    });
}
