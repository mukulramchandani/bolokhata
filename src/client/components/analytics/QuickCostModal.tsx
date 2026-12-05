// src/client/components/analytics/QuickCostModal.tsx
import React, { useState } from 'react';
import { IndianRupee, Sparkles, X } from 'lucide-react';
import { formatInr, paiseToRupees, rupeesToPaise } from '@shared/currency';
import { usePlatform } from '../../adapters/PlatformProvider';
import { apiFetchJson, appStore, fetchAndHydrateBootstrap } from '../../state/appStore';

export interface QuickCostTarget {
  inventoryItemId: string;
  canonicalName: string;
  unitLabel: string;
  sellingPricePaise: number;
}

interface Props {
  target: QuickCostTarget;
  onClose: () => void;
  onSaved: () => void;
}

export const QuickCostModal: React.FC<Props> = ({ target, onClose, onSaved }) => {
  const { localStore } = usePlatform();
  const [purchaseInr, setPurchaseInr] = useState('');
  const [sellingInr, setSellingInr] = useState(
    target.sellingPricePaise > 0 ? String(paiseToRupees(target.sellingPricePaise)) : ''
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const costPaise = rupeesToPaise(Number(purchaseInr || 0));
    if (costPaise <= 0) {
      appStore.showToast('AMBER', 'Khareed bhav 0 se zyada daalein.');
      return;
    }

    const sellingPaise = sellingInr.trim() ? rupeesToPaise(Number(sellingInr)) : undefined;
    const prevItems = appStore.getState().inventoryItems;
    const activityId = `cost:${target.inventoryItemId}`;

    appStore.setState({
      inventoryItems: prevItems.map((it) =>
        it.id === target.inventoryItemId
          ? {
              ...it,
              lastPurchasePricePaise: costPaise,
              ...(sellingPaise && sellingPaise > 0 ? { sellingPricePaise: sellingPaise } : {}),
            }
          : it
      ),
    });
    appStore.beginLiveActivity(activityId, `${target.canonicalName} ka bhav save ho raha hai...`);
    onClose();

    void apiFetchJson(`/api/inventory/${encodeURIComponent(target.inventoryItemId)}/cost`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        purchaseUnitPricePaise: costPaise,
        ...(sellingPaise && sellingPaise > 0 ? { sellingUnitPricePaise: sellingPaise } : {}),
      }),
    })
      .then(() => {
        appStore.finishLiveActivity(
          activityId,
          'EMERALD',
          'Bhav save — pichhle 7 din ka munafa update ho gaya!'
        );
        onSaved();
        void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);
      })
      .catch((err) => {
        appStore.setState({ inventoryItems: prevItems });
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Cost update failed'
        );
      });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-end md:items-center justify-center md:p-6">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md md:max-w-lg bg-white rounded-t-2xl md:rounded-2xl md:shadow-2xl p-4 pb-6 md:p-6 space-y-3.5 shadow-dock"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wide text-[#B85600]">
              MUNAFA SETUP
            </div>
            <h3 className="text-lg font-extrabold text-[#111618] leading-snug">
              {target.canonicalName} ka Khareed Bhav
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-10 h-10 rounded-full bg-[#EFECE4] flex items-center justify-center text-[#3D474D]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-3 rounded-xl bg-[#E3F7ED] border border-[#066E43]/25 text-xs font-semibold text-[#044B2D] flex items-start gap-2 leading-relaxed">
          <Sparkles className="w-4 h-4 shrink-0 mt-0.5 text-[#066E43]" />
          <span>
            Ek baar purchase rate daalte hi pichhle 7 din ke sabhi uncosted bills mein asli munafa apne aap jud jayega.
          </span>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-[#3D474D]">
            Khareed Rate (₹ per {target.unitLabel})
          </label>
          <div className="relative">
            <IndianRupee className="w-4 h-4 text-[#3D474D] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              autoFocus
              value={purchaseInr}
              onChange={(e) => setPurchaseInr(e.target.value)}
              placeholder="e.g. 42"
              className="w-full pl-9 pr-3 py-3 rounded-xl border-2 border-[#066E43] text-xl font-extrabold tabular-inr text-[#111618]"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-[#3D474D]">
            Bikri Rate (₹ per {target.unitLabel}){' '}
            {target.sellingPricePaise > 0 && (
              <span className="text-[#044B2D]">• Abhi: {formatInr(target.sellingPricePaise)}</span>
            )}
          </label>
          <input
            type="number"
            step="0.01"
            min="0"
            value={sellingInr}
            onChange={(e) => setSellingInr(e.target.value)}
            placeholder="Optional — selling rate"
            className="w-full px-3 py-2.5 rounded-xl border border-[#C9C4B8] text-base font-bold tabular-inr text-[#111618]"
          />
        </div>

        <button
          type="submit"
          className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-[#0A5C36] to-[#066E43] text-white font-extrabold text-base shadow-sm active:scale-[0.99] transition-transform"
        >
          Bhav Save Karein
        </button>
      </form>
    </div>
  );
};
