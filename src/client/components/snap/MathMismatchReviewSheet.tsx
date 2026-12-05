// src/client/components/snap/MathMismatchReviewSheet.tsx
import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import type { SnapAnalyzeResponseDto } from '@shared/contracts';
import { formatInr, formatQtyMilli } from '@shared/currency';
import { generateUlid } from '@shared/ulid';
import { usePlatform } from '../../adapters/PlatformProvider';
import { apiFetchJson, appStore, fetchAndHydrateBootstrap, useAppState } from '../../state/appStore';

interface Props {
  analysis: SnapAnalyzeResponseDto;
  onClose: () => void;
}

export const MathMismatchReviewSheet: React.FC<Props> = ({ analysis, onClose }) => {
  const { localStore } = usePlatform();
  const { parties } = useAppState();
  const [partyId, setPartyId] = useState(analysis.partyId ?? '');
  const [newPartyName, setNewPartyName] = useState(
    analysis.partyId ? '' : analysis.partyNameExtracted ?? ''
  );
  const [paymentMode, setPaymentMode] = useState<'CASH' | 'UPI' | 'UDHAAR'>(
    analysis.paymentStatusHint === 'CASH' || analysis.paymentStatusHint === 'UPI'
      ? analysis.paymentStatusHint
      : 'UDHAAR'
  );
  const [busy, setBusy] = useState(false);

  const commitWithTotal = async (
    chosenSource: 'EXACT_MATCH' | 'USED_COMPUTED' | 'USED_HANDWRITTEN',
    finalTotalPaise: number
  ) => {
    if (paymentMode === 'UDHAAR' && !partyId && !newPartyName.trim()) {
      appStore.showToast('AMBER', 'Udhaar ke liye customer ka naam likhein');
      return;
    }
    setBusy(true);
    try {
      await apiFetchJson('/api/snap/commit-bill', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey: generateUlid(),
          snapDraftId: analysis.snapDraftId,
          documentRole: analysis.documentRole,
          partyId: partyId || null,
          newPartyName: !partyId && newPartyName.trim() ? newPartyName.trim() : null,
          businessDateIst: analysis.billDateIst,
          items: analysis.items.map((it) => ({
            inventoryItemId: it.inventoryItemId,
            itemName: it.normalizedName,
            qtyMilli: it.qtyMilli,
            unitLabel: it.unitLabel,
            unitPricePaise: it.unitPricePaise,
            gstRateBps: 0,
          })),
          chosenTotalSource: chosenSource,
          finalTotalPaise,
          paymentLegs: [{ paymentMode, amountPaise: finalTotalPaise }],
          proofPhotoR2Key: analysis.proofPhotoR2Key,
          handwrittenTotalPaise: analysis.writtenGrandTotalPaise,
          mathMismatchPaise: analysis.mathMismatchPaise,
        }),
      });
      appStore.setState({ firstBillSavedOnce: true });
      await fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d));
      appStore.showToast('EMERALD', `Bill ${formatInr(finalTotalPaise)} parchi photo ke saath save!`);
      onClose();
    } catch (err) {
      appStore.showToast('CRIMSON', err instanceof Error ? err.message : 'Commit fail');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-end justify-center">
      <div className="w-full max-w-md bg-white rounded-t-2xl p-4 max-h-[92vh] overflow-y-auto space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">Parchi Hisaab Review</h2>
          <button type="button" onClick={onClose}>
            <X className="w-5 h-5" />
          </button>
        </div>

        <img
          src={analysis.proofPhotoUrl}
          alt="Scanned parchi"
          className="w-full h-40 object-contain bg-[#F6F4EE] rounded-xl border border-[#C9C4B8]"
        />

        {/* High-Visibility Math Mismatch Alert */}
        {analysis.hasGrandTotalMismatch && analysis.writtenGrandTotalPaise !== null && (
          <div className="p-3 rounded-xl bg-[#FEECEC] border-2 border-[#B91C1C] text-[#7F1D1D] space-y-1">
            <div className="flex items-center gap-1.5 font-extrabold text-sm">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <span>Jor mein Farak (Math Mismatch Caught!)</span>
            </div>
            <div className="text-sm font-semibold">
              Parchi par likha total:{' '}
              <strong className="tabular-inr">{formatInr(analysis.writtenGrandTotalPaise)}</strong>
              <br />
              Items ka Sahi Jor:{' '}
              <strong className="tabular-inr">{formatInr(analysis.computedGrandTotalPaise)}</strong>
            </div>
          </div>
        )}

        {/* Extracted Line Items */}
        <div className="bg-[#F6F4EE] rounded-xl p-3 space-y-1.5">
          {analysis.items.map((it, idx) => (
            <div key={idx} className="flex items-center justify-between text-sm">
              <span>
                {it.normalizedName} ({formatQtyMilli(it.qtyMilli)} {it.unitLabel})
              </span>
              <span className="font-bold tabular-inr">{formatInr(it.computedLineTotalPaise)}</span>
            </div>
          ))}
        </div>

        {/* Party & Mode */}
        <div className="space-y-2">
          <select
            value={partyId}
            onChange={(e) => setPartyId(e.target.value)}
            className="w-full px-3 py-2.5 rounded-xl border border-[#C9C4B8] bg-white text-sm font-semibold"
          >
            <option value="">-- Naya / Select Customer --</option>
            {parties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullLabel}
              </option>
            ))}
          </select>
          {!partyId && (
            <input
              type="text"
              value={newPartyName}
              onChange={(e) => setNewPartyName(e.target.value)}
              placeholder="Customer Naam"
              className="w-full px-3 py-2 rounded-xl border border-[#C9C4B8] text-sm"
            />
          )}
          <div className="grid grid-cols-3 gap-2">
            {(['CASH', 'UPI', 'UDHAAR'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setPaymentMode(m)}
                className={`py-2 rounded-xl text-xs font-bold border ${
                  paymentMode === m
                    ? 'bg-[#0A5C36] text-white border-[#0A5C36]'
                    : 'border-[#C9C4B8]'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        {/* Decision Buttons */}
        {analysis.hasGrandTotalMismatch && analysis.writtenGrandTotalPaise !== null ? (
          <div className="grid grid-cols-1 gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => void commitWithTotal('USED_COMPUTED', analysis.computedGrandTotalPaise)}
              className="w-full min-h-[56px] rounded-xl bg-[#066E43] text-white font-bold text-base"
            >
              Save {formatInr(analysis.computedGrandTotalPaise)} (Sahi Jor)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void commitWithTotal('USED_HANDWRITTEN', analysis.writtenGrandTotalPaise!)
              }
              className="w-full min-h-[52px] rounded-xl bg-[#FFF2E0] border-2 border-[#B85600] text-[#7A3700] font-bold text-base"
            >
              Save {formatInr(analysis.writtenGrandTotalPaise)} (Parchi Total)
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => void commitWithTotal('EXACT_MATCH', analysis.computedGrandTotalPaise)}
            className="w-full min-h-[54px] rounded-xl bg-[#0A5C36] text-white font-bold text-base flex items-center justify-center gap-2"
          >
            <CheckCircle2 className="w-5 h-5" />
            <span>Save {formatInr(analysis.computedGrandTotalPaise)}</span>
          </button>
        )}
      </div>
    </div>
  );
};
