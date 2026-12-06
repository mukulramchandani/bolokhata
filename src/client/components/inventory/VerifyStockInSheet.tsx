// src/client/components/inventory/VerifyStockInSheet.tsx
import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  GitMerge,
  Minus,
  PackageCheck,
  Plus,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import type { StockStagingDto } from '@shared/contracts';
import { computeLineTotalPaise, formatInr } from '@shared/currency';
import { getCurrentIstDate } from '@shared/istDate';
import { generateUlid } from '@shared/ulid';
import { usePlatform } from '../../adapters/PlatformProvider';
import { apiFetchJson, appStore, fetchAndHydrateBootstrap } from '../../state/appStore';

interface Props {
  staging: StockStagingDto;
  onClose: () => void;
}

export const VerifyStockInSheet: React.FC<Props> = ({ staging, onClose }) => {
  const { localStore } = usePlatform();
  const [supplierName, setSupplierName] = useState(staging.supplierNameRaw ?? '');
  const [paymentMode, setPaymentMode] = useState<'CASH' | 'UPI' | 'UDHAAR'>(
    staging.suggestedPaymentMode,
  );
  const [showPhotoLightbox, setShowPhotoLightbox] = useState(false);

  const [lines, setLines] = useState(() =>
    staging.lines.map((l) => ({
      ...l,
      qtyUnits: Math.max(0.25, l.qtyMilli / 1000),
      unitPriceInr: l.purchaseUnitPricePaise / 100,
    })),
  );

  const computedTotalPaise = lines.reduce(
    (sum, l) =>
      sum + computeLineTotalPaise(Math.round(l.qtyUnits * 1000), Math.round(l.unitPriceInr * 100)),
    0,
  );

  const adjustQty = (index: number, delta: number) => {
    setLines((prev) =>
      prev.map((row, idx) =>
        idx === index
          ? { ...row, qtyUnits: Math.max(0.25, Math.round((row.qtyUnits + delta) * 100) / 100) }
          : row,
      ),
    );
  };

  const handleApprove = () => {
    const cleanSupplier = supplierName.trim() || 'Supplier';
    const snapshot = appStore.captureOptimisticSnapshot();
    const activityId = `stock:${staging.id}`;

    appStore.optimisticRemoveStaging(staging.id);
    appStore.beginLiveActivity(activityId, `${cleanSupplier} ka maal stock mein jod rahe hain...`);
    onClose();

    void apiFetchJson(`/api/inventory/staging/${encodeURIComponent(staging.id)}/approve`, {
      method: 'POST',
      body: JSON.stringify({
        idempotencyKey: generateUlid(),
        supplierPartyId: staging.supplierPartyId,
        supplierName: cleanSupplier,
        businessDateIst: getCurrentIstDate(),
        lines: lines.map((l) => ({
          inventoryItemId: l.matchedInventoryItemId,
          itemName: l.itemName,
          qtyMilli: Math.max(1, Math.round(l.qtyUnits * 1000)),
          unitLabel: l.unitLabel,
          purchaseUnitPricePaise: Math.max(0, Math.round(l.unitPriceInr * 100)),
        })),
        paymentMode,
        finalTotalPaise: Math.max(100, computedTotalPaise),
      }),
    })
      .then(() => {
        appStore.finishLiveActivity(activityId, 'EMERALD', 'Stock aur khata update ho gaya!');
        void fetchAndHydrateBootstrap(localStore.hydrateFromBootstrap);
      })
      .catch((err) => {
        appStore.restoreOptimisticSnapshot(snapshot);
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Stock approval failed',
        );
      });
  };

  const handleDiscard = () => {
    const snapshot = appStore.captureOptimisticSnapshot();
    const activityId = `stock-discard:${staging.id}`;

    appStore.optimisticRemoveStaging(staging.id);
    appStore.beginLiveActivity(activityId, 'Draft parchi hata rahe hain...');
    onClose();

    void apiFetchJson(`/api/inventory/staging/${encodeURIComponent(staging.id)}/discard`, {
      method: 'POST',
      body: JSON.stringify({}),
    })
      .then(() => {
        appStore.finishLiveActivity(activityId, 'EMERALD', 'Stock-in draft discarded.');
        void fetchAndHydrateBootstrap(localStore.hydrateFromBootstrap);
      })
      .catch((err) => {
        appStore.restoreOptimisticSnapshot(snapshot);
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Discard failed',
        );
      });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#080C14]/80 backdrop-blur-md flex items-end justify-center p-2 pt-[calc(env(safe-area-inset-top,0px)+12px)] pb-[max(env(safe-area-inset-bottom,0px),10px)] sm:p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        initial={{ opacity: 0, y: 36 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.2, 0, 0, 1] }}
        className="w-full max-w-md bg-[#F2F5FA] border border-white/50 rounded-[28px] overflow-hidden shadow-2xl flex flex-col max-h-[calc(100dvh-env(safe-area-inset-top,0px)-24px)]"
      >
        {/* Obsidian-Amber Owner Staging Header */}
        <div className="obsidian-glass px-5 pt-4 pb-5 text-white shrink-0 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-8 h-8 rounded-full bg-[#FF9900]/20 border border-[#FF9900]/40 flex items-center justify-center text-[#FF9900]">
                <PackageCheck className="w-4 h-4" />
              </span>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#FF9900]">
                  Owner Verify Stock-In
                </div>
                <h3 className="font-display text-base font-bold">
                  {lines.length} Items Supplier Maal
                </h3>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close stock verify"
              className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-slate-300"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {staging.billPhotoUrl && (
            <button
              type="button"
              onClick={() => setShowPhotoLightbox(true)}
              className="w-full flex items-center gap-3 p-2.5 rounded-2xl bg-white/10 border border-white/15 text-left"
            >
              <img
                src={staging.billPhotoUrl}
                alt="Supplier parchi proof"
                className="w-14 h-14 rounded-xl object-cover shrink-0 border border-white/20"
              />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-white truncate">
                  {supplierName || 'Supplier Parchi Proof'}
                </div>
                <div className="text-[11px] text-[#00E5FF] flex items-center gap-1 mt-0.5">
                  <ZoomIn className="w-3 h-3" /> Tap to inspect bill photo
                </div>
              </div>
            </button>
          )}

          {staging.mathMismatchPaise !== 0 && staging.printedOrWrittenTotalPaise !== null && (
            <div className="rounded-2xl bg-[#FF9900]/15 border border-[#FF9900]/40 p-3 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-[#FF9900] shrink-0 mt-0.5" />
              <div className="text-xs text-slate-100">
                Printed total{' '}
                <strong className="line-through text-slate-300 tabular-nums">
                  {formatInr(staging.printedOrWrittenTotalPaise)}
                </strong>{' '}
                vs AI item jor{' '}
                <strong className="text-[#00F5A0] tabular-nums">
                  {formatInr(computedTotalPaise)}
                </strong>
              </div>
            </div>
          )}
        </div>

        {/* Scrollable Quartz Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 no-scrollbar">
          {/* Supplier Input Card */}
          <div className="frosted-alabaster rounded-3xl p-4 space-y-2">
            <label className="text-[11px] font-bold uppercase tracking-wider text-[#5C6B80]">
              Supplier Name
            </label>
            <input
              value={supplierName}
              onChange={(e) => setSupplierName(e.target.value)}
              placeholder="Supplier / Distributor ka naam"
              className="w-full px-3.5 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white text-sm font-bold text-[#0F172A]"
            />
          </div>

          {/* Line Items with Tactile Steppers */}
          <div className="space-y-2.5">
            {lines.map((line, idx) => (
              <div
                key={`${line.itemName}-${idx}`}
                className="frosted-alabaster rounded-3xl p-3.5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <input
                    value={line.itemName}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, itemName: e.target.value } : r)),
                      )
                    }
                    className="flex-1 font-bold text-sm text-[#0F172A] bg-transparent border-b border-dashed border-[#CBD5E1] pb-1 focus:outline-none focus:border-[#047857]"
                  />
                  {line.matchedInventoryItemId && (
                    <span className="px-2 py-0.5 rounded-full bg-[#D1FAE5] text-[#064E3B] text-[10px] font-bold flex items-center gap-1 shrink-0">
                      <GitMerge className="w-3 h-3" /> Matched
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2">
                  {/* Circular Stepper Controls */}
                  <div className="flex items-center gap-1.5 bg-white rounded-full p-1 border border-[#DCE4F0]">
                    <button
                      type="button"
                      onClick={() => adjustQty(idx, -1)}
                      aria-label="Decrease quantity"
                      className="w-7 h-7 rounded-full bg-[#E8EEF7] text-[#0F172A] flex items-center justify-center active:scale-90 transition-transform"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <input
                      type="number"
                      step="0.25"
                      value={line.qtyUnits}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, qtyUnits: Number(e.target.value || 0) } : r,
                          ),
                        )
                      }
                      className="w-14 text-center text-xs font-bold tabular-nums text-[#0F172A] bg-transparent focus:outline-none"
                    />
                    <span className="text-[10px] font-semibold text-[#5C6B80] pr-1">
                      {line.unitLabel}
                    </span>
                    <button
                      type="button"
                      onClick={() => adjustQty(idx, 1)}
                      aria-label="Increase quantity"
                      className="w-7 h-7 rounded-full bg-[#080C14] text-[#00F5A0] flex items-center justify-center active:scale-90 transition-transform"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Rate Input */}
                  <div className="flex items-center gap-1 bg-white rounded-2xl px-2.5 py-1.5 border border-[#DCE4F0]">
                    <span className="text-[11px] font-bold text-[#5C6B80]">₹</span>
                    <input
                      type="number"
                      step="0.5"
                      value={line.unitPriceInr}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, unitPriceInr: Number(e.target.value || 0) } : r,
                          ),
                        )
                      }
                      className="w-16 text-right font-display text-sm font-bold tabular-nums text-[#0F172A] bg-transparent focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Payment Mode Selector */}
          <div className="frosted-alabaster rounded-3xl p-4 space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#5C6B80]">
              Supplier Payment Mode
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(['CASH', 'UPI', 'UDHAAR'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPaymentMode(m)}
                  className={`py-2.5 rounded-full text-xs font-bold transition-all ${
                    paymentMode === m
                      ? 'bg-[#080C14] text-[#00F5A0] shadow-md'
                      : 'bg-white border border-[#DCE4F0] text-[#475569]'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Sticky Decision Footer */}
        <div className="px-4 py-4 bg-white/95 border-t border-[#DCE4F0] shrink-0 flex gap-2">
          <button
            type="button"
            onClick={handleDiscard}
            className="px-4 py-3.5 rounded-full border border-[#FFE4E6] bg-[#FFE4E6]/60 text-[#881337] font-bold text-xs flex items-center gap-1"
          >
            <Trash2 className="w-4 h-4" /> Discard
          </button>
          <button
            type="button"
            onClick={handleApprove}
            className="flex-1 py-3.5 rounded-full bg-gradient-to-r from-[#059669] to-[#047857] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg active:scale-[0.98] transition-transform"
          >
            <CheckCircle2 className="w-4 h-4 text-[#00F5A0]" />
            <span>Approve Stock ({formatInr(computedTotalPaise)})</span>
          </button>
        </div>
      </motion.div>

      {showPhotoLightbox && staging.billPhotoUrl && (
        <div
          className="fixed inset-0 z-[60] bg-black/95 flex flex-col items-center justify-center p-4"
          onClick={() => setShowPhotoLightbox(false)}
        >
          <img
            src={staging.billPhotoUrl}
            alt="Supplier bill enlarged"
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
