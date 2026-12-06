// src/client/components/analytics/ItemVelocityCard.tsx
import React from 'react';
import { motion } from 'framer-motion';
import {
  Flame,
  Hourglass,
  IndianRupee,
  Package,
  ShoppingBag,
  TrendingUp,
} from 'lucide-react';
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
  const safeItems = Array.isArray(items) ? items : [];
  const maxMetric = Math.max(
    1,
    ...safeItems.map((it) =>
      lens === 'SLOW_DEAD'
        ? it.stuckCapitalPaise
        : lens === 'BEST_MARGIN'
          ? it.verifiedProfitPaise ?? 0
          : lens === 'FAST_QTY'
            ? it.qtySoldMilli
            : it.revenuePaise,
    ),
  );

  return (
    <div className="frosted-alabaster rounded-[28px] p-4 space-y-3.5">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#5C6B80]">
            SKU Velocity Thrust Matrix
          </div>
          <h3 className="font-display text-base font-bold text-[#0F172A]">
            Maal Performance Breakdown
          </h3>
        </div>
        <button
          type="button"
          onClick={onOpenReorderSheet}
          className="px-3 py-1.5 rounded-full bg-[#080C14] text-[#00F5A0] text-[11px] font-bold flex items-center gap-1"
        >
          <ShoppingBag className="w-3 h-3" /> Order Drafts
        </button>
      </div>

      {/* 4-Lens Pill Matrix */}
      <div className="grid grid-cols-2 gap-1.5">
        {LENSES.map((l) => {
          const active = lens === l.id;
          return (
            <button
              key={l.id}
              type="button"
              onClick={() => onChangeLens(l.id)}
              className={`min-h-[40px] px-3 rounded-full text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                active
                  ? 'bg-[#080C14] text-[#00E5FF] shadow-md'
                  : 'bg-white border border-[#DCE4F0] text-[#475569]'
              }`}
            >
              {l.icon}
              <span>{l.label}</span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="space-y-2.5 py-2" aria-label="Loading item velocity">
          {[0, 1, 2].map((i) => (
            <div key={i} className="rounded-2xl bg-white/80 border border-[#DCE4F0] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="h-4 w-32 rounded-full skeleton-shimmer" />
                <div className="h-4 w-16 rounded-full skeleton-shimmer" />
              </div>
              <div className="h-1.5 w-full rounded-full skeleton-shimmer" />
            </div>
          ))}
        </div>
      ) : safeItems.length === 0 ? (
        <div className="py-6 text-center space-y-1.5 bg-white/70 rounded-2xl border border-[#DCE4F0]">
          <Package className="w-6 h-6 text-[#5C6B80] mx-auto" />
          <div className="text-xs font-bold text-[#0F172A]">
            {lens === 'SLOW_DEAD'
              ? 'Koi dheema ya atka hua maal nahi mila!'
              : 'Is period mein koi bikri data nahi hai.'}
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {safeItems.slice(0, 12).map((it) => {
            const metricVal =
              lens === 'SLOW_DEAD'
                ? it.stuckCapitalPaise
                : lens === 'BEST_MARGIN'
                  ? Math.max(0, it.verifiedProfitPaise ?? 0)
                  : lens === 'FAST_QTY'
                    ? it.qtySoldMilli
                    : it.revenuePaise;
            const thrustPct = Math.max(6, Math.min(100, Math.round((metricVal / maxMetric) * 100)));
            const lowCover = it.daysOfCover !== null && it.daysOfCover <= 5;

            return (
              <div
                key={it.itemKey}
                className="rounded-2xl bg-white/85 border border-[#DCE4F0] p-3 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-[#0F172A] truncate">
                      {it.displayName}
                    </div>
                    <div className="text-[11px] text-[#5C6B80] tabular-nums">
                      {lens === 'SLOW_DEAD' ? (
                        <>
                          {it.currentQtyMilli !== null
                            ? `${formatQtyMilli(it.currentQtyMilli)} ${it.unitLabel} stock`
                            : ''}{' '}
                          {it.daysSinceLastSale !== null
                            ? `• ${it.daysSinceLastSale}d se nahi bika`
                            : '• Abhi bikri nahi'}
                        </>
                      ) : (
                        <>
                          {formatQtyMilli(it.qtySoldMilli)} {it.unitLabel} ({it.txOccurrences} bills)
                          {it.daysOfCover !== null ? ` • ${it.daysOfCover}d cover` : ''}
                        </>
                      )}
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="font-display text-sm font-bold text-[#0F172A] tabular-nums">
                      {lens === 'SLOW_DEAD'
                        ? formatInr(it.stuckCapitalPaise)
                        : lens === 'BEST_MARGIN' && it.verifiedProfitPaise !== null
                          ? formatInr(it.verifiedProfitPaise)
                          : formatInr(it.revenuePaise)}
                    </div>
                    {it.marginBps !== null && (
                      <div className="text-[10px] font-bold text-[#047857]">
                        {(it.marginBps / 100).toFixed(0)}% margin
                      </div>
                    )}
                  </div>
                </div>

                {/* Horizontal Thrust Bar */}
                <div className="h-1.5 rounded-full bg-[#E8EEF7] overflow-hidden">
                  <motion.div
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                    style={{ width: `${thrustPct}%` }}
                    className={`h-full origin-left rounded-full ${
                      lens === 'SLOW_DEAD'
                        ? 'bg-[#F59E0B]'
                        : lowCover
                          ? 'bg-[#F43F5E]'
                          : 'bg-gradient-to-r from-[#047857] to-[#00E5FF]'
                    }`}
                  />
                </div>

                {/* Actionable Inline Pills */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {lowCover && (
                      <span className="px-2 py-0.5 rounded-full bg-[#FFE4E6] text-[#881337] text-[10px] font-bold">
                        Only {it.daysOfCover}d Cover
                      </span>
                    )}
                    {!it.costKnown && it.inventoryItemId && it.itemKind !== 'LABOR_CHARGE' && (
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
                        className="px-2.5 py-0.5 rounded-full bg-[#FEF3C7] text-[#78350F] text-[10px] font-bold"
                      >
                        + Bhav Daalo
                      </button>
                    )}
                  </div>

                  {lowCover && (
                    <button
                      type="button"
                      onClick={onOpenReorderSheet}
                      className="text-[11px] font-bold text-[#047857]"
                    >
                      Order Stock →
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
