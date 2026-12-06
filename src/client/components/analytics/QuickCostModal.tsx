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
  const sellingInr = target.sellingPricePaise > 0 ? Number(paiseToRupees(target.sellingPricePaise)) : 0;
  const [costInr, setCostInr] = useState(
    sellingInr > 0 ? String(Math.max(1, Math.round(sellingInr * 0.8))) : '',
  );
  const [sellInr, setSellInr] = useState(sellingInr > 0 ? String(sellingInr) : '');
  const [saving, setSaving] = useState(false);

  const applyMarginPreset = (marginPct: number) => {
    if (sellingInr <= 0) return;
    const suggested = Math.max(1, Math.round(sellingInr * (1 - marginPct / 100)));
    setCostInr(String(suggested));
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
          {target.sellingPricePaise > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#5C6B80]">
                1-Tap Margin Estimate (Bikri {formatInr(target.sellingPricePaise)}/{target.unitLabel})
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[15, 20, 25].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => applyMarginPreset(pct)}
                    className="py-2 rounded-full bg-white border border-[#DCE4F0] text-xs font-bold text-[#0F172A] hover:border-[#047857]"
                  >
                    {pct}% Margin
                  </button>
                ))}
              </div>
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
              step="0.5"
              min="0.5"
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
              step="0.5"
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
