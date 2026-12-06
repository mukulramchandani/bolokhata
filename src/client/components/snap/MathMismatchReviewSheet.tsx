// src/client/components/snap/MathMismatchReviewSheet.tsx
import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Clock,
  Receipt,
  Smartphone,
  Sparkles,
  UserCheck,
  X,
  ZoomIn,
} from 'lucide-react';
import type { SnapAnalyzeResponseDto, TransactionCardDto } from '@shared/contracts';
import { formatInr, formatQtyMilli } from '@shared/currency';
import { generateUlid } from '@shared/ulid';
import { usePlatform } from '../../adapters/PlatformProvider';
import {
  apiFetchJson,
  appStore,
  fetchAndHydrateBootstrap,
  useAppState,
} from '../../state/appStore';

interface Props {
  analysis: SnapAnalyzeResponseDto;
  onClose: () => void;
}

export const MathMismatchReviewSheet: React.FC<Props> = ({ analysis, onClose }) => {
  const { localStore } = usePlatform();
  const { parties } = useAppState();
  const [partyId, setPartyId] = useState(analysis.partyId ?? '');
  const [newPartyName, setNewPartyName] = useState(
    analysis.partyId ? '' : analysis.partyNameExtracted ?? '',
  );
  const [paymentMode, setPaymentMode] = useState<'CASH' | 'UPI' | 'UDHAAR'>(
    analysis.paymentStatusHint === 'CASH' || analysis.paymentStatusHint === 'UPI'
      ? analysis.paymentStatusHint
      : 'UDHAAR',
  );
  const [submitting, setSubmitting] = useState(false);
  const [showPhotoLightbox, setShowPhotoLightbox] = useState(false);

  const commitWithTotal = (
    chosenTotalSource: 'EXACT_MATCH' | 'USED_COMPUTED' | 'USED_HANDWRITTEN',
    finalTotalPaise: number,
  ) => {
    if (submitting || finalTotalPaise <= 0) return;
    setSubmitting(true);

    const idempotencyKey = generateUlid();
    const matchedParty = parties.find((p) => p.id === partyId);
    const resolvedPartyName = matchedParty?.fullLabel || newPartyName.trim() || null;

    const optimisticTx: TransactionCardDto = {
      id: idempotencyKey,
      txType: analysis.documentRole === 'SUPPLIER_STOCK_IN' ? 'SUPPLIER_PURCHASE' : 'SALE_BILL',
      invoiceNumber: analysis.invoiceNumberExtracted ?? null,
      partyId: partyId || null,
      partyName: resolvedPartyName,
      sourceChannel: 'PHOTO_SCAN',
      businessDateIst: analysis.billDateIst,
      isGstInvoice: false,
      subtotalPaise: finalTotalPaise,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalAmountPaise: finalTotalPaise,
      cashPaidPaise: paymentMode === 'CASH' ? finalTotalPaise : 0,
      upiPaidPaise: paymentMode === 'UPI' ? finalTotalPaise : 0,
      advanceAdjustedPaise: 0,
      udhaarBalancePaise: paymentMode === 'UDHAAR' ? finalTotalPaise : 0,
      dueDateIst: null,
      proofPhotoUrl: analysis.proofPhotoUrl,
      itemsSummary:
        analysis.items.map((it) => `${it.normalizedName}`).slice(0, 3).join(', ') || 'Parchi Bill',
      status: 'COMMITTED',
      undoExpiresAtMs: 0,
      createdAtMs: Date.now(),
    };

    const snapshot = appStore.captureOptimisticSnapshot();
    const activityId = `snap-commit:${idempotencyKey}`;
    appStore.optimisticUpsertTransaction(optimisticTx);
    appStore.beginLiveActivity(activityId, 'Parchi bill khata mein save ho raha hai...');
    onClose();

    void apiFetchJson<TransactionCardDto>('/api/snap/commit-bill', {
      method: 'POST',
      body: JSON.stringify({
        idempotencyKey,
        snapDraftId: analysis.snapDraftId,
        documentRole: analysis.documentRole,
        partyId: partyId || null,
        newPartyName: partyId ? null : newPartyName.trim() || null,
        businessDateIst: analysis.billDateIst,
        items: analysis.items.map((it) => ({
          inventoryItemId: it.inventoryItemId,
          itemName: it.normalizedName,
          qtyMilli: it.qtyMilli,
          unitLabel: it.unitLabel,
          unitPricePaise: it.unitPricePaise,
          lineTotalPaise: it.computedLineTotalPaise,
          itemKind: 'PRODUCT' as const,
        })),
        chosenTotalSource,
        finalTotalPaise,
        paymentLegs: [{ paymentMode, amountPaise: finalTotalPaise }],
        proofPhotoR2Key: analysis.proofPhotoR2Key,
        handwrittenTotalPaise: analysis.writtenGrandTotalPaise,
        mathMismatchPaise: analysis.mathMismatchPaise,
      }),
    })
      .then((res) => {
        appStore.optimisticUpsertTransaction(res.data, idempotencyKey);
        appStore.finishLiveActivity(
          activityId,
          'EMERALD',
          `Parchi save ho gayi: ${formatInr(res.data.totalAmountPaise)}`,
        );
        void fetchAndHydrateBootstrap(localStore.hydrateFromBootstrap);
      })
      .catch((err) => {
        appStore.restoreOptimisticSnapshot(snapshot);
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Bill commit failed',
        );
      });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#080C14]/80 backdrop-blur-md flex items-end justify-center p-2 pt-[calc(env(safe-area-inset-top,0px)+12px)] pb-[max(env(safe-area-inset-bottom,0px),10px)] sm:p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        initial={{ opacity: 0, y: 40 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.2, 0, 0, 1] }}
        className="w-full max-w-md bg-[#F2F5FA] border border-white/50 rounded-[28px] overflow-hidden shadow-2xl flex flex-col max-h-[calc(100dvh-env(safe-area-inset-top,0px)-24px)]"
      >
        {/* Obsidian AI Audit Header */}
        <div className="obsidian-glass px-5 pt-4 pb-5 text-white shrink-0 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-8 h-8 rounded-full bg-[#00E5FF]/15 border border-[#00E5FF]/30 flex items-center justify-center text-[#00E5FF]">
                <Receipt className="w-4 h-4" />
              </span>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#00E5FF] flex items-center gap-1">
                  <Sparkles className="w-3 h-3" /> Gemini Parchi Math Audit
                </div>
                <h3 className="font-display text-base font-bold text-white">
                  {analysis.documentRole === 'SUPPLIER_STOCK_IN'
                    ? 'Supplier Parchi Review'
                    : 'Grahak Bill Review'}
                </h3>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close math review"
              className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-slate-300"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Proof Photo Thumbnail + Metadata */}
          <button
            type="button"
            onClick={() => setShowPhotoLightbox(true)}
            className="w-full flex items-center gap-3 p-2.5 rounded-2xl bg-white/10 border border-white/15 text-left"
          >
            <img
              src={analysis.proofPhotoUrl}
              alt="Scanned parchi proof"
              className="w-16 h-16 rounded-xl object-cover shrink-0 border border-white/20"
            />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#00F5A0]/15 text-[#00F5A0]">
                  {analysis.billDateIst}
                </span>
                {analysis.invoiceNumberExtracted && (
                  <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/10 text-slate-200">
                    #{analysis.invoiceNumberExtracted}
                  </span>
                )}
              </div>
              <div className="text-xs font-semibold text-white mt-1 truncate">
                {analysis.items.length} items detected by AI Vision
              </div>
              <div className="text-[11px] text-[#00E5FF] flex items-center gap-1 mt-0.5">
                <ZoomIn className="w-3 h-3" /> Photo Bada Dekhein
              </div>
            </div>
          </button>

          {/* Split Mismatch Comparison Banner */}
          {analysis.hasGrandTotalMismatch && analysis.writtenGrandTotalPaise !== null && (
            <div className="rounded-2xl bg-[#FEF3C7]/15 border border-[#FF9900]/50 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#FF9900] flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Parchi Total mein Math Difference!
                </span>
                <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#FF9900]/20 text-[#FF9900]">
                  Diff {formatInr(Math.abs(analysis.mathMismatchPaise))}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl bg-black/40 border border-white/10 px-3 py-2">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    Likha Hua (Slip)
                  </div>
                  <div className="font-display text-lg font-bold text-slate-300 line-through tabular-nums">
                    {formatInr(analysis.writtenGrandTotalPaise)}
                  </div>
                </div>
                <div className="rounded-xl bg-[#047857]/30 border border-[#00F5A0]/50 px-3 py-2">
                  <div className="text-[10px] uppercase tracking-wider text-[#00F5A0]">
                    AI Verified Sahi Jor
                  </div>
                  <div className="font-display text-lg font-bold text-[#00F5A0] tabular-nums">
                    {formatInr(analysis.computedGrandTotalPaise)}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Scrollable Frosted Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3.5 no-scrollbar">
          {/* Detected Line Items */}
          <div className="frosted-alabaster rounded-3xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#475569]">
                Extracted Line Items
              </span>
              <span className="font-display text-sm font-bold text-[#047857] tabular-nums">
                {formatInr(analysis.computedGrandTotalPaise)}
              </span>
            </div>
            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
              {analysis.items.map((it, idx) => (
                <div
                  key={`${it.normalizedName}-${idx}`}
                  className="flex items-center justify-between text-xs bg-white/85 rounded-xl px-3 py-2 border border-[#DCE4F0]"
                >
                  <span className="font-semibold text-[#0F172A] truncate pr-2">
                    {it.normalizedName}{' '}
                    <span className="text-[#5C6B80] font-normal">
                      ({formatQtyMilli(it.qtyMilli)} {it.unitLabel})
                    </span>
                  </span>
                  <span className="font-display font-bold text-[#0F172A] tabular-nums shrink-0">
                    {formatInr(it.computedLineTotalPaise)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Party Selector */}
          <div className="frosted-alabaster rounded-3xl p-4 space-y-2.5">
            <label className="text-xs font-bold uppercase tracking-wider text-[#475569] flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5 text-[#047857]" /> Grahak / Supplier Party
            </label>
            <select
              value={partyId}
              onChange={(e) => setPartyId(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white text-sm font-semibold text-[#0F172A]"
            >
              <option value="">
                {analysis.partyNameExtracted
                  ? `Nayi Party: ${analysis.partyNameExtracted}`
                  : 'Walk-in Grahak'}
              </option>
              {parties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.fullLabel} ({p.partyType})
                </option>
              ))}
            </select>
            {!partyId && (
              <input
                value={newPartyName}
                onChange={(e) => setNewPartyName(e.target.value)}
                placeholder="Ya naya naam likhein (optional)"
                className="w-full px-3.5 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white text-sm font-medium text-[#0F172A]"
              />
            )}
          </div>

          {/* Payment Mode Tactile Pills */}
          <div className="frosted-alabaster rounded-3xl p-4 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-[#475569]">
              Payment Mode
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'CASH' as const, label: 'Cash', Icon: Banknote },
                  { id: 'UPI' as const, label: 'UPI', Icon: Smartphone },
                  { id: 'UDHAAR' as const, label: 'Udhaar', Icon: Clock },
                ] as const
              ).map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPaymentMode(id)}
                  className={`py-3 rounded-full text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                    paymentMode === id
                      ? 'bg-[#080C14] text-[#00F5A0] shadow-md'
                      : 'bg-white border border-[#DCE4F0] text-[#475569]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 58px Magnetic Decision Footer */}
        <div className="px-4 py-4 bg-white/95 border-t border-[#DCE4F0] shrink-0 space-y-2">
          {analysis.hasGrandTotalMismatch && analysis.writtenGrandTotalPaise !== null ? (
            <>
              <button
                type="button"
                disabled={submitting}
                onClick={() => commitWithTotal('USED_COMPUTED', analysis.computedGrandTotalPaise)}
                className="w-full min-h-[56px] rounded-full bg-gradient-to-r from-[#059669] to-[#047857] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg active:scale-[0.98] transition-transform disabled:opacity-50"
              >
                <CheckCircle2 className="w-5 h-5 text-[#00F5A0]" />
                <span>Save {formatInr(analysis.computedGrandTotalPaise)} (Sahi Jor)</span>
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() =>
                  commitWithTotal('USED_HANDWRITTEN', analysis.writtenGrandTotalPaise!)
                }
                className="w-full min-h-[48px] rounded-full bg-[#FEF3C7] text-[#78350F] border border-[#F59E0B]/40 font-bold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform disabled:opacity-50"
              >
                Save {formatInr(analysis.writtenGrandTotalPaise)} (Parchi Likha Total)
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={() => commitWithTotal('EXACT_MATCH', analysis.computedGrandTotalPaise)}
              className="w-full min-h-[56px] rounded-full bg-gradient-to-r from-[#059669] to-[#047857] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg active:scale-[0.98] transition-transform disabled:opacity-50"
            >
              <CheckCircle2 className="w-5 h-5 text-[#00F5A0]" />
              <span>Save {formatInr(analysis.computedGrandTotalPaise)}</span>
            </button>
          )}
        </div>
      </motion.div>

      {showPhotoLightbox && (
        <div
          className="fixed inset-0 z-[60] bg-black/95 flex flex-col items-center justify-center p-4"
          onClick={() => setShowPhotoLightbox(false)}
        >
          <img
            src={analysis.proofPhotoUrl}
            alt="Proof enlarged"
            className="max-w-full max-h-[82dvh] rounded-2xl object-contain"
          />
          <button
            type="button"
            onClick={() => setShowPhotoLightbox(false)}
            className="mt-4 px-5 py-2 rounded-full bg-white text-[#0F172A] text-xs font-bold"
          >
            Band Karein
          </button>
        </div>
      )}
    </div>
  );
};
