// src/client/components/analytics/SupplierReorderSheet.tsx
import React from 'react';
import { motion } from 'framer-motion';
import { Loader2, MessageCircle, PackageCheck, ShoppingBag, Sparkles, X } from 'lucide-react';
import type { ReorderDraftGroupDto, ShopProfileDto } from '@shared/contracts';
import { formatInr, formatQtyMilli } from '@shared/currency';
import { usePlatform } from '../../adapters/PlatformProvider';

interface Props {
  shop: ShopProfileDto | null;
  groups: ReorderDraftGroupDto[];
  loading: boolean;
  onClose: () => void;
}

export const SupplierReorderSheet: React.FC<Props> = ({ shop, groups, loading, onClose }) => {
  const { shareBridge } = usePlatform();
  const safeGroups = Array.isArray(groups) ? groups : [];

  return (
    <div
      className="fixed inset-0 z-50 bg-[#080C14]/80 backdrop-blur-md flex items-end justify-center p-2 pt-[calc(env(safe-area-inset-top,0px)+12px)] pb-[max(env(safe-area-inset-bottom,0px),12px)] sm:p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        initial={{ opacity: 0, y: 36 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md bg-[#F2F5FA] border border-white/50 rounded-[28px] overflow-hidden shadow-2xl flex flex-col max-h-[calc(100dvh-env(safe-area-inset-top,0px)-24px)]"
      >
        <div className="obsidian-glass px-5 py-4 text-white flex items-center justify-between shrink-0">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#00F5A0] flex items-center gap-1">
              <Sparkles className="w-3 h-3" /> 14-Day Stock Cover AI Drafts
            </div>
            <h3 className="font-display text-lg font-bold">
              {shop?.shopName ? `${shop.shopName} — ` : ''}Supplier Reorder
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-slate-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3 no-scrollbar">
          {loading ? (
            <div className="frosted-alabaster rounded-3xl p-8 flex flex-col items-center gap-2 text-center">
              <Loader2 className="w-7 h-7 text-[#047857] animate-spin" />
              <div className="text-xs font-semibold text-[#475569]">
                Low-cover items aur last suppliers check ho rahe hain...
              </div>
            </div>
          ) : safeGroups.length === 0 ? (
            <div className="frosted-alabaster rounded-3xl p-8 text-center space-y-2">
              <PackageCheck className="w-9 h-9 text-[#047857] mx-auto" />
              <div className="font-display text-base font-bold text-[#0F172A]">
                Sab Maal Full Hai!
              </div>
              <p className="text-xs text-[#5C6B80]">
                Abhi koi critical low-stock item 14-day threshold se neeche nahi hai.
              </p>
            </div>
          ) : (
            safeGroups.map((grp, idx) => (
              <div
                key={`${grp.supplierPartyId ?? 'unassigned'}-${idx}`}
                className="frosted-alabaster rounded-3xl p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-10 h-10 rounded-2xl bg-[#080C14] text-[#00F5A0] flex items-center justify-center shrink-0">
                      <ShoppingBag className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-display font-bold text-sm text-[#0F172A] truncate">
                        {grp.supplierName}
                      </div>
                      <div className="text-[11px] text-[#5C6B80]">
                        {grp.items.length} items to order
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-display text-base font-bold text-[#047857] tabular-nums">
                      ~{formatInr(grp.estimatedOrderCostPaise)}
                    </div>
                    <div className="text-[10px] text-[#5C6B80]">Est. bill</div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  {grp.items.map((it) => (
                    <div
                      key={it.inventoryItemId}
                      className="flex items-center justify-between text-xs bg-white/80 rounded-xl px-3 py-2 border border-[#DCE4F0]"
                    >
                      <div className="min-w-0 pr-2">
                        <div className="font-semibold text-[#0F172A] truncate">
                          {it.canonicalName}
                        </div>
                        <div className="text-[10px] text-[#5C6B80]">
                          Bacha: {formatQtyMilli(it.currentQtyMilli)} {it.unitLabel}
                          {it.daysOfCover !== null ? ` • ${it.daysOfCover}d cover` : ''}
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-[#D1FAE5] text-[#064E3B] font-bold text-[11px] shrink-0 tabular-nums">
                        +{formatQtyMilli(it.suggestedOrderQtyMilli)} {it.unitLabel}
                      </span>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    void shareBridge.openWhatsApp(grp.supplierPhoneE164, grp.whatsappOrderMessage)
                  }
                  className="w-full py-3 rounded-full bg-gradient-to-r from-[#059669] to-[#047857] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md active:scale-[0.98] transition-transform"
                >
                  <MessageCircle className="w-4 h-4 text-[#00F5A0]" />
                  <span>WhatsApp Supplier Order Bhejein</span>
                </button>
              </div>
            ))
          )}
        </div>
      </motion.div>
    </div>
  );
};
