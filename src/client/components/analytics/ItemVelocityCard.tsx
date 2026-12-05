// src/client/components/analytics/ItemVelocityCard.tsx
import React, { useState } from 'react';
import { Flame, IndianRupee, TrendingUp, Hourglass, Plus, PackagePlus } from 'lucide-react';
import type { ItemAnalyticsLens, ItemVelocityMetricDto } from '@shared/contracts';
import { formatInr, formatQtyMilli } from '@shared/currency';
import type { QuickCostTarget } from './QuickCostModal';

interface Props {
  lens: ItemAnalyticsLens;
  onChangeLens: (lens: ItemAnalyticsLens) => void;
  items: ItemVelocityMetricDto[];
  loading: boolean;
  onOpenQuickCost: (target: QuickCostTarget) => void;
  onOpenReorderSheet: () => void;
}

const LENSES: Array<{ id: ItemAnalyticsLens; label: string; icon: React.ReactNode }> = [
  { id: 'FAST_QTY', label: 'Sabse Tez', icon: <Flame className="w-3.5 h-3.5" /> },
  { id: 'FAST_REVENUE', label: 'Zyada Bikri', icon: <IndianRupee className="w-3.5 h-3.5" /> },
  { id: 'BEST_MARGIN', label: 'Best Munafa', icon: <TrendingUp className="w-3.5 h-3.5" /> },
  { id: 'SLOW_DEAD', label: 'Dheema Maal', icon: <Hourglass className="w-3.5 h-3.5" /> },
];

export const ItemVelocityCard: React.FC<Props> = ({
  lens,
  onChangeLens,
  items,
  loading,
  onOpenQuickCost,
  onOpenReorderSheet,
}) => {
  const [expanded, setExpanded] = useState(false);
  const visibleItems = expanded ? items : items.slice(0, 8);

  const maxBarValue = Math.max(
    1,
    ...visibleItems.map((it) =>
      lens === 'SLOW_DEAD'
        ? it.stuckCapitalPaise
        : lens === 'BEST_MARGIN'
          ? Math.max(0, it.verifiedProfitPaise ?? it.revenuePaise)
          : lens === 'FAST_QTY'
            ? it.qtySoldMilli
            : it.revenuePaise
    )
  );

  return (
    <section className="bg-white rounded-2xl p-4 shadow-card border border-[#E6E1D5] space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#3D474D]">
            MAAL KI RAFTAAR
          </div>
          <h3 className="text-base font-extrabold text-[#111618]">
            Top Items &amp; Stock Cover
          </h3>
        </div>
        <button
          type="button"
          onClick={onOpenReorderSheet}
          className="min-h-[40px] px-3 rounded-xl bg-[#FFF4ED] border border-[#EA580C]/40 text-[#C2410C] font-extrabold text-xs flex items-center gap-1.5 shrink-0"
        >
          <PackagePlus className="w-4 h-4" />
          <span>Reorder Draft</span>
        </button>
      </div>

      {/* 4-Lens Wrap Grid */}
      <div className="grid grid-cols-2 gap-1.5">
        {LENSES.map((l) => {
          const active = lens === l.id;
          return (
            <button
              key={l.id}
              type="button"
              onClick={() => onChangeLens(l.id)}
              className={`min-h-[42px] px-2.5 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 border transition-colors ${
                active
                  ? 'bg-[#EA580C] text-white border-[#C2410C] shadow-xs'
                  : 'bg-[#F6F4EE] text-[#3D474D] border-[#E6E1D5]'
              }`}
            >
              {l.icon}
              <span>{l.label}</span>
            </button>
          );
        })}
      </div>

      {loading && items.length === 0 ? (
        <div className="py-6 text-center text-xs font-semibold text-[#3D474D]">
          Items hisaab load ho raha hai...
        </div>
      ) : visibleItems.length === 0 ? (
        <div className="p-4 rounded-xl bg-[#F6F4EE] text-center text-xs font-semibold text-[#3D474D] leading-relaxed">
          {lens === 'SLOW_DEAD'
            ? 'Abhi koi dead ya dheema maal fasa hua nahi hai!'
            : 'Is filter ke liye abhi bikri darj nahi hui hai.'}
        </div>
      ) : (
        <div className="space-y-2.5">
          {visibleItems.map((it, idx) => {
            const barVal =
              lens === 'SLOW_DEAD'
                ? it.stuckCapitalPaise
                : lens === 'BEST_MARGIN'
                  ? Math.max(0, it.verifiedProfitPaise ?? 0)
                  : lens === 'FAST_QTY'
                    ? it.qtySoldMilli
                    : it.revenuePaise;
            const barWidthPct = barVal > 0 ? Math.max(6, Math.round((barVal / maxBarValue) * 100)) : 4;
            const marginText =
              it.marginBps !== null ? `${(it.marginBps / 100).toFixed(0)}%` : null;

            return (
              <div
                key={it.itemKey}
                className="p-2.5 rounded-xl bg-[#FAF8F4] border border-[#EFECE4] space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex items-start gap-2">
                    <span className="w-6 h-6 rounded-full bg-[#EFECE4] text-[#3D474D] text-[11px] font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-sm font-extrabold text-[#111618] truncate max-w-[170px]">
                          {it.displayName}
                        </span>
                        {it.itemKind === 'LABOR_CHARGE' && (
                          <span className="px-1.5 py-0.5 rounded bg-[#E0F2FE] text-[#0369A1] text-[10px] font-extrabold">
                            Labor
                          </span>
                        )}
                        {it.itemKind === 'SPARE_PART' && (
                          <span className="px-1.5 py-0.5 rounded bg-[#FFF2E0] text-[#7A3700] text-[10px] font-extrabold">
                            Part
                          </span>
                        )}
                      </div>

                      <div className="text-[11px] font-semibold text-[#3D474D] mt-0.5 flex items-center gap-1.5 flex-wrap">
                        {lens === 'SLOW_DEAD' ? (
                          <>
                            <span>
                              Stock: {formatQtyMilli(it.currentQtyMilli ?? 0)} {it.unitLabel}
                            </span>
                            <span className="text-[#B91C1C] font-bold">
                              •{' '}
                              {it.daysSinceLastSale !== null
                                ? `${it.daysSinceLastSale} din se nahi bika`
                                : 'Abhi tak bikri nahi'}
                            </span>
                          </>
                        ) : (
                          <>
                            <span>
                              {formatQtyMilli(it.qtySoldMilli)} {it.unitLabel} ({it.txOccurrences}x)
                            </span>
                            {it.daysOfCover !== null && (
                              <span
                                className={`px-1.5 py-0.5 rounded font-bold ${
                                  it.daysOfCover <= 3
                                    ? 'bg-[#FEECEC] text-[#B91C1C]'
                                    : it.daysOfCover <= 7
                                      ? 'bg-[#FFF2E0] text-[#7A3700]'
                                      : 'bg-[#E3F7ED] text-[#044B2D]'
                                }`}
                              >
                                {it.daysOfCover}d cover
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-sm font-extrabold tabular-inr text-[#111618]">
                      {lens === 'SLOW_DEAD'
                        ? formatInr(it.stuckCapitalPaise)
                        : formatInr(it.revenuePaise)}
                    </div>
                    {lens !== 'SLOW_DEAD' &&
                      (it.costKnown && it.verifiedProfitPaise !== null ? (
                        <div className="text-[11px] font-extrabold tabular-inr text-[#044B2D]">
                          +{formatInr(it.verifiedProfitPaise)}
                          {marginText ? ` (${marginText})` : ''}
                        </div>
                      ) : it.inventoryItemId ? (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenQuickCost({
                              inventoryItemId: it.inventoryItemId!,
                              canonicalName: it.displayName,
                              unitLabel: it.unitLabel,
                              sellingPricePaise:
                                it.qtySoldMilli > 0
                                  ? Math.round((it.revenuePaise * 1000) / it.qtySoldMilli)
                                  : 0,
                            })
                          }
                          className="mt-0.5 inline-flex items-center gap-0.5 text-[11px] font-extrabold text-[#B85600] underline"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Bhav daalein</span>
                        </button>
                      ) : null)}
                  </div>
                </div>

                {/* Proportional Bar */}
                <div className="h-1.5 w-full rounded-full bg-[#EFECE4] overflow-hidden">
                  <div
                    style={{ width: `${barWidthPct}%` }}
                    className={`h-full rounded-full ${
                      lens === 'SLOW_DEAD'
                        ? 'bg-[#D97706]'
                        : lens === 'BEST_MARGIN'
                          ? 'bg-[#066E43]'
                          : 'bg-[#EA580C]'
                    }`}
                  />
                </div>
              </div>
            );
          })}

          {items.length > 8 && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="w-full min-h-[42px] rounded-xl bg-[#EFECE4] text-xs font-extrabold text-[#3D474D]"
            >
              {expanded ? 'Kam dikhayein' : `Sabhi ${items.length} items dekhein`}
            </button>
          )}
        </div>
      )}
    </section>
  );
};
