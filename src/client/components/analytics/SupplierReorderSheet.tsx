// src/client/components/analytics/SupplierReorderSheet.tsx
import React, { useMemo, useState } from 'react';
import { MessageCircle, Minus, Plus, Copy, PackageCheck, X } from 'lucide-react';
import type { ReorderDraftGroupDto, ShopProfileDto } from '@shared/contracts';
import { formatInr, formatQtyMilli } from '@shared/currency';
import { buildSupplierReorderWhatsappMessage } from '@shared/whatsappTemplates';
import { appStore } from '../../state/appStore';

interface Props {
  shop: ShopProfileDto;
  groups: ReorderDraftGroupDto[];
  loading: boolean;
  onClose: () => void;
}

export const SupplierReorderSheet: React.FC<Props> = ({ shop, groups, loading, onClose }) => {
  const [qtyOverrides, setQtyOverrides] = useState<Record<string, number>>({});

  const computedGroups = useMemo(() => {
    return groups.map((group) => {
      const items = group.items.map((it) => {
        const key = `${group.supplierPartyId ?? 'unassigned'}:${it.inventoryItemId}`;
        const orderQtyMilli = qtyOverrides[key] ?? it.suggestedOrderQtyMilli;
        const lineEstPaise = Math.round((orderQtyMilli * it.lastPurchasePricePaise) / 1000);
        return { ...it, key, orderQtyMilli, lineEstPaise };
      });
      const activeItems = items.filter((i) => i.orderQtyMilli > 0);
      const estimatedOrderCostPaise = activeItems.reduce((acc, i) => acc + i.lineEstPaise, 0);
      const whatsappOrderMessage =
        activeItems.length > 0
          ? buildSupplierReorderWhatsappMessage({
              locale: shop.preferredLocale,
              shopName: shop.shopName,
              supplierName: group.supplierName,
              items: activeItems.map((i) => ({
                canonicalName: i.canonicalName,
                orderQtyMilli: i.orderQtyMilli,
                unitLabel: i.unitLabel,
              })),
            })
          : '';
      return {
        ...group,
        items,
        activeCount: activeItems.length,
        estimatedOrderCostPaise,
        whatsappOrderMessage,
      };
    });
  }, [groups, qtyOverrides, shop.preferredLocale, shop.shopName]);

  const stepQty = (key: string, currentMilli: number, deltaUnits: number) => {
    const nextMilli = Math.max(0, currentMilli + deltaUnits * 1000);
    setQtyOverrides((prev) => ({ ...prev, [key]: nextMilli }));
  };

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      appStore.showToast('EMERALD', 'Order list copy ho gaya!');
    } catch {
      appStore.showToast('AMBER', 'Copy nahi ho paya — WhatsApp button dabayein.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-end md:items-center justify-center md:p-6">
      <div className="w-full max-w-md md:max-w-2xl max-h-[88vh] bg-[#F6F4EE] rounded-t-2xl md:rounded-2xl md:shadow-2xl flex flex-col shadow-dock">
        <div className="bg-white rounded-t-2xl px-4 md:px-6 py-3.5 border-b border-[#E6E1D5] flex items-center justify-between">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#EA580C]">
              SUPPLIER REORDER DRAFT (14-DIN TARGET)
            </div>
            <h3 className="text-lg font-extrabold text-[#111618]">
              Mangwana Zaroori Maal
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reorder sheet"
            className="w-10 h-10 rounded-full bg-[#EFECE4] flex items-center justify-center text-[#3D474D]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-3.5">
          {loading ? (
            <div className="py-8 text-center text-sm font-semibold text-[#3D474D]">
              Reorder list ban rahi hai...
            </div>
          ) : computedGroups.length === 0 ? (
            <div className="bg-white rounded-2xl p-5 text-center space-y-2 border border-[#E6E1D5]">
              <PackageCheck className="w-8 h-8 text-[#066E43] mx-auto" />
              <div className="font-extrabold text-base text-[#111618]">
                Sabhi items abhi paryapt hain!
              </div>
              <p className="text-xs text-[#3D474D] leading-relaxed">
                Koi bhi tracked item low-stock ya 7 din cover ke neeche nahi hai.
              </p>
            </div>
          ) : (
            computedGroups.map((group) => {
              const digits = (group.supplierPhoneE164 || '').replace(/[^0-9]/g, '');
              const waHref = digits
                ? `https://wa.me/${digits}?text=${encodeURIComponent(group.whatsappOrderMessage)}`
                : `https://wa.me/?text=${encodeURIComponent(group.whatsappOrderMessage)}`;

              return (
                <div
                  key={group.supplierPartyId ?? 'unassigned'}
                  className="bg-white rounded-2xl p-3.5 shadow-card border border-[#E6E1D5] space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-extrabold text-[#111618]">
                        {group.supplierName}
                      </div>
                      <div className="text-xs text-[#3D474D] font-semibold">
                        {group.activeCount} items • Anumanit kharch:{' '}
                        <span className="font-extrabold tabular-inr text-[#111618]">
                          {group.estimatedOrderCostPaise > 0
                            ? formatInr(group.estimatedOrderCostPaise)
                            : 'Rate pending'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {group.items.map((it) => (
                      <div
                        key={it.key}
                        className="p-2.5 rounded-xl bg-[#FAF8F4] border border-[#EFECE4] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-[#111618] truncate">
                            {it.canonicalName}
                          </div>
                          <div className="text-[11px] font-semibold text-[#7A3700]">
                            Baaki: {formatQtyMilli(it.currentQtyMilli)} {it.unitLabel}
                            {it.daysOfCover !== null ? ` (${it.daysOfCover}d)` : ''}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => stepQty(it.key, it.orderQtyMilli, -1)}
                            aria-label={`Decrease ${it.canonicalName}`}
                            className="w-10 h-10 rounded-xl bg-[#EFECE4] text-[#111618] flex items-center justify-center font-bold"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <div className="min-w-[54px] text-center">
                            <div className="text-sm font-extrabold tabular-inr text-[#111618]">
                              {formatQtyMilli(it.orderQtyMilli)}
                            </div>
                            <div className="text-[10px] font-bold text-[#3D474D]">
                              {it.unitLabel}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => stepQty(it.key, it.orderQtyMilli, 1)}
                            aria-label={`Increase ${it.canonicalName}`}
                            className="w-10 h-10 rounded-xl bg-[#FFF4ED] border border-[#EA580C]/40 text-[#C2410C] flex items-center justify-center font-bold"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {group.activeCount > 0 && (
                    <div className="flex gap-2">
                      <a
                        href={waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 min-h-[46px] rounded-xl bg-[#0A5C36] text-white font-extrabold text-sm flex items-center justify-center gap-2"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>WhatsApp Order Bhejein</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleCopy(group.whatsappOrderMessage)}
                        aria-label="Copy WhatsApp order message"
                        className="min-h-[46px] px-3.5 rounded-xl bg-[#EFECE4] text-[#111618] font-bold text-xs flex items-center gap-1"
                      >
                        <Copy className="w-4 h-4" />
                        <span>Copy</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
