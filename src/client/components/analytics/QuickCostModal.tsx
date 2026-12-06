// src/client/components/analytics/QuickCostModal.tsx
import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { IndianRupee, Sparkles, X } from 'lucide-react';
import type { InventoryItemDto } from '@shared/contracts';
import { formatInr, paiseToRupees, rupeesToPaise } from '@shared/currency';
import { apiFetchJson, appStore } from '../../state/appStore';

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
  const initialSellInr =
    target.sellingPricePaise > 0 ? Number(paiseToRupees(target.sellingPricePaise)) : 0;
  const [sellInr, setSellInr] = useState(initialSellInr > 0 ? String(initialSellInr) : '');
  const [costInr, setCostInr] = useState(
    initialSellInr > 0
      ? String(Number(Math.max(0.01, Math.round(initialSellInr * 0.85 * 100) / 100).toFixed(2)))
      : '',
  );
  const [saving, setSaving] = useState(false);

  const liveSellInr = Number(sellInr || 0);
  const liveCostInr = Number(costInr || 0);
  const liveMarginPct =
    liveSellInr > 0 && liveCostInr > 0
      ? Math.round(((liveSellInr - liveCostInr) / liveSellInr) * 100)
      : null;

  const applyMarginPreset = (marginPct: number) => {
    if (!Number.isFinite(liveSellInr) || liveSellInr <= 0) return;
    const suggested = Math.max(
      0.01,
      Math.round(liveSellInr * (1 - marginPct / 100) * 100) / 100,
    );
    setCostInr(String(Number(suggested.toFixed(2))));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const costPaise = rupeesToPaise(Number(costInr || 0));
    const sellingPaise = sellInr.trim() ? rupeesToPaise(Number(sellInr)) : undefined;
    if (costPaise <= 0 || saving) return;

    setSaving(true);
    const activityId = `quick-cost:${target.inventoryItemId}`;
    appStore.beginLiveActivity(activityId, `${target.canonicalName} ka khareed bhav save ho raha hai...`);

    void apiFetchJson<InventoryItemDto>(`/api/inventory/${encodeURIComponent(target.inventoryItemId)}/cost`, {
      method: 'PATCH',
      body: JSON.stringify({
        purchaseUnitPricePaise: costPaise,
        ...(sellingPaise && sellingPaise > 0 ? { sellingUnitPricePaise: sellingPaise } : {}),
      }),
    })
      .then((res) => {
        if (res.data) appStore.upsertInventoryItemsLocally([res.data]);
        appStore.finishLiveActivity(
          activityId,
          'EMERALD',
          `${target.canonicalName} khareed bhav save — asli munafa updated!`,
        );
        onSaved();
        onClose();
      })
      .catch((err) => {
        setSaving(false);
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Save failed',
        );
      });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#080C14]/75 backdrop-blur-md flex items-end justify-center p-2 pt-[calc(env(safe-area-inset-top,0px)+12px)] pb-[max(env(safe-area-inset-bottom,0px),12px)] sm:p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.form
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        onSubmit={handleSave}
        className="w-full max-w-md bg-[#F2F5FA] border border-white/50 rounded-[28px] overflow-hidden shadow-2xl"
      >
        <div className="obsidian-glass px-5 py-4 text-white flex items-center justify-between">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#00E5FF] flex items-center gap-1">
              <Sparkles className="w-3 h-3" /> Unlock Asli Munafa
            </div>
            <h3 className="font-display text-lg font-bold truncate">{target.canonicalName}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-slate-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {liveSellInr > 0 ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-wider text-[#5C6B80]">
                <span>1-Tap Margin Estimate ({formatInr(rupeesToPaise(liveSellInr))}/{target.unitLabel})</span>
                {liveMarginPct !== null && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      liveSellInr >= liveCostInr
                        ? 'bg-[#D1FAE5] text-[#064E3B]'
                        : 'bg-[#FFE4E6] text-[#881337]'
                    }`}
                  >
                    {liveMarginPct}%
                  </span>
                )}
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {[5, 10, 15, 20, 25].map((pct) => {
                  const isActivePreset =
                    liveMarginPct !== null && Math.abs(liveMarginPct - pct) <= 0.5 && liveCostInr > 0;
                  return (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => applyMarginPreset(pct)}
                      className={`py-2 rounded-full text-[11px] font-bold cursor-pointer transition-colors ${
                        isActivePreset
                          ? 'bg-[#047857] border border-[#047857] text-white'
                          : 'bg-white border border-[#DCE4F0] text-[#0F172A] hover:border-[#047857]'
                      }`}
                    >
                      {pct}%
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="text-[11px] text-[#5C6B80]">
              Bikri Rate daalte hi 5%–25% margin auto-cost buttons khul jayenge.
            </div>
          )}

          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider text-[#5C6B80] flex items-center gap-1">
              <IndianRupee className="w-3 h-3 text-[#047857]" /> Khareed Rate (per {target.unitLabel})
            </label>
            <input
              value={costInr}
              onChange={(e) => setCostInr(e.target.value)}
              type="number"
              step="0.01"
              min="0.01"
              required
              autoFocus
              className="w-full mt-1 px-4 py-3 rounded-2xl border border-[#DCE4F0] bg-white font-display text-lg font-bold tabular-nums text-[#0F172A]"
            />
          </div>

          <div>
            <label className="text-[11px] font-bold uppercase tracking-wider text-[#5C6B80]">
              Bikri Rate (optional update)
            </label>
            <input
              value={sellInr}
              onChange={(e) => setSellInr(e.target.value)}
              type="number"
              step="0.01"
              min="0"
              className="w-full mt-1 px-4 py-2.5 rounded-2xl border border-[#DCE4F0] bg-white font-display text-sm font-bold tabular-nums text-[#0F172A]"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-3.5 rounded-full bg-gradient-to-r from-[#059669] to-[#047857] text-white font-bold text-sm shadow-lg disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Khareed Bhav Save Karein'}
          </button>
        </div>
      </motion.form>
    </div>
  );
};
