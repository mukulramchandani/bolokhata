// src/client/components/inventory/VerifyStockInSheet.tsx
import React, { useState } from 'react';
import { X, Plus, Minus, CheckCircle2, Trash2, AlertTriangle } from 'lucide-react';
import type { StockStagingDto } from '@shared/contracts';
import { computeLineTotalPaise, formatInr } from '@shared/currency';
import { generateUlid } from '@shared/ulid';
import { getCurrentIstDate } from '@shared/istDate';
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
    staging.suggestedPaymentMode
  );
  const [lines, setLines] = useState(
    staging.lines.map((l) => ({
      ...l,
      qtyUnits: Math.max(0.25, l.qtyMilli / 1000),
      unitPriceInr: l.purchaseUnitPricePaise / 100,
    }))
  );

  const computedTotalPaise = lines.reduce(
    (sum, l) =>
      sum + computeLineTotalPaise(Math.round(l.qtyUnits * 1000), Math.round(l.unitPriceInr * 100)),
    0
  );

  const adjustQty = (index: number, delta: number) => {
    setLines((prev) =>
      prev.map((line, i) =>
        i === index ? { ...line, qtyUnits: Math.max(0.25, Number((line.qtyUnits + delta).toFixed(2))) } : line
      )
    );
  };

  const handleApprove = () => {
    const snap = appStore.captureOptimisticSnapshot();
    const activityId = `stock:${staging.id}`;
    appStore.beginLiveActivity(activityId, 'Stock-In approve ho raha hai...');
    appStore.optimisticRemoveStaging(staging.id);
    onClose();

    void apiFetchJson(`/api/inventory/staging/${encodeURIComponent(staging.id)}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: generateUlid(),
        supplierPartyId: staging.supplierPartyId,
        supplierName: supplierName.trim() || 'Supplier',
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
        appStore.finishLiveActivity(activityId, 'EMERALD', 'Stock aur Supplier Khata update ho gaya!');
        void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);
      })
      .catch((err) => {
        appStore.restoreOptimisticSnapshot(snap);
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Approve failed'
        );
      });
  };

  const handleDiscard = () => {
    const snap = appStore.captureOptimisticSnapshot();
    const activityId = `stock-discard:${staging.id}`;
    appStore.beginLiveActivity(activityId, 'Supplier bill staging hata raha hai...');
    appStore.optimisticRemoveStaging(staging.id);
    onClose();

    void apiFetchJson(`/api/inventory/staging/${encodeURIComponent(staging.id)}/discard`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
      .then(() => {
        appStore.finishLiveActivity(activityId, 'AMBER', 'Supplier bill staging hata diya gaya.');
        void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);
      })
      .catch(() => {
        appStore.restoreOptimisticSnapshot(snap);
      });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-end md:items-center justify-center md:p-6">
      <div className="w-full max-w-md md:max-w-xl bg-white rounded-t-2xl md:rounded-2xl md:shadow-2xl p-4 md:p-6 max-h-[92vh] overflow-y-auto space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <span className="px-2 py-0.5 rounded bg-[#FFF2E0] text-[#7A3700] text-xs font-extrabold">
              OWNER VERIFY STOCK-IN
            </span>
            <h2 className="text-lg font-bold mt-1">Supplier Bill Check Karein</h2>
          </div>
          <button type="button" onClick={onClose}>
            <X className="w-5 h-5" />
          </button>
        </div>

        <img
          src={staging.billPhotoUrl}
          alt="Supplier invoice"
          className="w-full h-36 object-contain bg-[#F6F4EE] rounded-xl border border-[#C9C4B8]"
        />

        {staging.mathMismatchPaise !== 0 && staging.printedOrWrittenTotalPaise !== null && (
          <div className="p-2.5 rounded-xl bg-[#FFF2E0] border border-[#B85600] text-[#7A3700] text-xs font-bold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              Printed total {formatInr(staging.printedOrWrittenTotalPaise)} vs item jor{' '}
              {formatInr(computedTotalPaise)}
            </span>
          </div>
        )}

        <input
          type="text"
          value={supplierName}
          onChange={(e) => setSupplierName(e.target.value)}
          placeholder="Supplier / Distributor Naam"
          className="w-full px-3 py-2 rounded-xl border border-[#C9C4B8] text-sm font-semibold"
        />

        <div className="space-y-2">
          {lines.map((line, idx) => (
            <div
              key={idx}
              className="p-2.5 rounded-xl bg-[#F6F4EE] border border-[#C9C4B8] flex items-center justify-between gap-2"
            >
              <div className="min-w-0 flex-1">
                <div className="font-bold text-sm truncate">{line.itemName}</div>
                <div className="text-xs text-[#3D474D]">
                  Rate ₹{line.unitPriceInr.toFixed(0)}/{line.unitLabel}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => adjustQty(idx, -1)}
                  className="w-8 h-8 rounded-lg bg-white border border-[#C9C4B8] flex items-center justify-center"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="w-10 text-center font-extrabold tabular-inr text-sm">
                  {line.qtyUnits}
                </span>
                <button
                  type="button"
                  onClick={() => adjustQty(idx, 1)}
                  className="w-8 h-8 rounded-lg bg-white border border-[#C9C4B8] flex items-center justify-center"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>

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
              {m === 'UDHAAR' ? 'Supplier Udhaar' : m}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => void handleDiscard()}
            className="min-h-[48px] px-3.5 rounded-xl bg-[#FEECEC] text-[#7F1D1D] font-bold text-sm flex items-center gap-1"
          >
            <Trash2 className="w-4 h-4" />
            <span>Discard</span>
          </button>
          <button
            type="button"
            onClick={() => void handleApprove()}
            className="flex-1 min-h-[52px] rounded-xl bg-[#066E43] text-white font-bold text-base flex items-center justify-center gap-1.5"
          >
            <CheckCircle2 className="w-5 h-5" />
            <span>Approve &amp; Add ({formatInr(computedTotalPaise)})</span>
          </button>
        </div>
      </div>
    </div>
  );
};
