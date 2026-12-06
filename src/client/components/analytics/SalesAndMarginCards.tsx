// src/client/components/analytics/SalesAndMarginCards.tsx
import React from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowUpRight,
  Clock,
  Flame,
  IndianRupee,
  Package,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type { StoreAnalyticsOverviewDto } from '@shared/contracts';
import { formatInr } from '@shared/currency';
import type { QuickCostTarget } from './QuickCostModal';

interface Props {
  overview: StoreAnalyticsOverviewDto;
  onOpenQuickCost: (target: QuickCostTarget) => void;
  onOpenReorderSheet: () => void;
  onJumpSlowDead: () => void;
}

const LED_TOTAL = 24;

export const SalesAndMarginCards: React.FC<Props> = ({
  overview,
  onOpenQuickCost,
  onOpenReorderSheet,
  onJumpSlowDead,
}) => {
  const { salesSummary, marginSummary, stockHealthSnapshot, rushBuckets, dailyTrend } = overview;

  const realizedPaise = salesSummary.cashInPaise + salesSummary.upiInPaise;
  const flowDenom = Math.max(1, realizedPaise + salesSummary.newUdhaarPaise);
  const realizedSegments = Math.min(
    LED_TOTAL,
    Math.round((realizedPaise / flowDenom) * LED_TOTAL),
  );

  const marginPctLabel =
    marginSummary.verifiedMarginBps > 0
      ? `${(marginSummary.verifiedMarginBps / 100).toFixed(1)}%`
      : '—';

  const maxTrendPaise = Math.max(
    1,
    ...dailyTrend.map((d) => Math.max(d.grossSalesPaise, d.realizedCashUpiPaise + d.udhaarPaise)),
  );

  const rushTotal = Math.max(
    1,
    rushBuckets.morningBills + rushBuckets.afternoonBills + rushBuckets.eveningBills,
  );
  const peakHuman =
    rushBuckets.peakWindowLabel === 'SUBAH'
      ? 'Subah (Morning)'
      : rushBuckets.peakWindowLabel === 'DOPAHAR'
        ? 'Dopahar (Noon)'
        : 'Shaam (Evening Peak)';

  return (
    <div className="space-y-3.5">
      {/* Bento Hero: Sales + 24-Segment LED Cashflow Gauge */}
      <div className="frosted-alabaster rounded-[28px] p-4 space-y-3.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#5C6B80]">
              Kul Bikri (
              {overview.fromDateIst === overview.toDateIst
                ? 'AAJ'
                : `${overview.fromDateIst.slice(5)} → ${overview.toDateIst.slice(5)}`}
              )
            </div>
            <div className="font-display text-[32px] font-bold leading-tight text-[#0F172A] tabular-nums mt-0.5">
              {formatInr(salesSummary.grossSalesPaise)}
            </div>
          </div>

          <div className="flex flex-col items-end gap-1">
            {salesSummary.growthPctPoints !== null && (
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold flex items-center gap-0.5 ${
                  salesSummary.growthPctPoints >= 0
                    ? 'bg-[#D1FAE5] text-[#064E3B]'
                    : 'bg-[#FFE4E6] text-[#881337]'
                }`}
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                {salesSummary.growthPctPoints >= 0 ? '+' : ''}
                {salesSummary.growthPctPoints}%
              </span>
            )}
            <span className="font-mono text-[10px] text-[#5C6B80]">
              {salesSummary.billCount} BILLS
            </span>
          </div>
        </div>

        {/* 24-Segment LED Cashflow Gauge */}
        <div className="rounded-2xl bg-[#080C14] p-3 text-white space-y-2">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider">
            <span className="text-[#00F5A0]">
              Cash + UPI {formatInr(realizedPaise)}
            </span>
            <span className="text-[#FF9900]">
              Udhaar {formatInr(salesSummary.newUdhaarPaise)}
            </span>
          </div>
          <div className="grid grid-cols-24 gap-1" style={{ gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }}>
            {Array.from({ length: LED_TOTAL }).map((_, idx) => {
              const isEmpty = salesSummary.grossSalesPaise <= 0;
              const isRealized = idx < realizedSegments;
              return (
                <motion.span
                  key={idx}
                  initial={{ scaleY: 0.3, opacity: 0.35 }}
                  animate={{ scaleY: 1, opacity: 1 }}
                  transition={{ delay: idx * 0.014, duration: 0.2 }}
                  className={`h-3.5 rounded-sm origin-bottom transition-colors ${
                    isEmpty
                      ? 'bg-white/10'
                      : isRealized
                        ? 'bg-gradient-to-t from-[#059669] to-[#00F5A0] shadow-[0_0_6px_rgba(0,245,160,0.4)]'
                        : 'bg-gradient-to-t from-[#F59E0B] to-[#FF9900]'
                  }`}
                />
              );
            })}
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-300 tabular-nums">
            <span>Vasooli +{formatInr(salesSummary.udhaarRecoveredPaise)}</span>
            <span>Kharcha -{formatInr(salesSummary.expensesPaise)}</span>
            <span className="font-bold text-[#00F5A0]">
              Net {formatInr(salesSummary.netCashSurplusPaise)}
            </span>
          </div>
          {typeof salesSummary.netTaxPaise === 'number' && salesSummary.netTaxPaise > 0 && (
            <div className="pt-1.5 border-t border-white/10 flex items-center justify-between text-[10px] font-bold text-[#00E5FF] tabular-nums">
              <span>GST Tax Collected (Output)</span>
              <span>{formatInr(salesSummary.netTaxPaise)}</span>
            </div>
          )}
        </div>

        {/* 7-Day Glowing Spark-Capsules */}
        {dailyTrend.length > 0 && (
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#5C6B80]">
              <span>Daily Velocity Capsules</span>
              <span>Realized vs Total</span>
            </div>
            <div className="grid grid-cols-7 gap-1.5 items-end pt-1">
              {dailyTrend.slice(-7).map((day, dayIdx) => {
                const heightPct = Math.max(
                  14,
                  Math.round((day.grossSalesPaise / maxTrendPaise) * 100),
                );
                const realizedRatio =
                  day.grossSalesPaise > 0
                    ? Math.round((day.realizedCashUpiPaise / day.grossSalesPaise) * 100)
                    : 0;
                return (
                  <div key={day.dateIst} className="flex flex-col items-center gap-1">
                    <div className="w-full h-16 rounded-full bg-[#E8EEF7] p-0.5 flex items-end justify-center overflow-hidden">
                      <motion.div
                        initial={{ scaleY: 0 }}
                        animate={{ scaleY: 1 }}
                        transition={{
                          delay: dayIdx * 0.045,
                          duration: 0.34,
                          ease: [0.22, 1, 0.36, 1],
                        }}
                        style={{ height: `${heightPct}%` }}
                        className="w-full origin-bottom rounded-full bg-[#F59E0B]/40 flex items-end overflow-hidden"
                      >
                        <div
                          style={{ height: `${realizedRatio}%` }}
                          className="w-full rounded-full bg-gradient-to-t from-[#047857] to-[#00F5A0]"
                        />
                      </motion.div>
                    </div>
                    <span className="font-mono text-[9px] font-bold text-[#5C6B80]">
                      {day.shortLabel}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Bento 2: Asli Munafa + Missing Cost Bhav Action */}
      <div className="frosted-alabaster rounded-3xl p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-2xl bg-[#D1FAE5] text-[#064E3B] flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#5C6B80]">
                Asli Munafa (Verified Margin)
              </div>
              <div className="font-display text-xl font-bold text-[#047857] tabular-nums">
                {formatInr(marginSummary.verifiedGrossProfitPaise)}
              </div>
            </div>
          </div>

          <span className="px-2.5 py-1 rounded-full bg-[#080C14] text-[#00F5A0] font-mono text-[11px] font-bold">
            {marginPctLabel} Margin
          </span>
        </div>

        <div className="h-2 rounded-full bg-[#E8EEF7] overflow-hidden">
          <div
            style={{ width: `${Math.min(100, Math.max(4, marginSummary.coveragePct))}%` }}
            className="h-full rounded-full bg-gradient-to-r from-[#047857] to-[#00E5FF]"
          />
        </div>
        <div className="flex items-center justify-between text-[11px] text-[#5C6B80]">
          <span>{marginSummary.coveragePct}% bikri ka khareed bhav darj hai</span>
          {marginSummary.uncostedRevenuePaise > 0 && (
            <span className="font-semibold text-[#78350F] tabular-nums">
              {formatInr(marginSummary.uncostedRevenuePaise)} uncosted
            </span>
          )}
        </div>

        {marginSummary.topUncostedItems.length > 0 && (
          <div className="rounded-2xl bg-[#FEF3C7]/80 border border-[#F59E0B]/35 p-3 space-y-2">
            <div className="text-[11px] font-bold text-[#78350F] flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>In items ka khareed bhav daal kar Asli Munafa unlock karein:</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {marginSummary.topUncostedItems.slice(0, 4).map((it) => (
                <button
                  key={it.inventoryItemId}
                  type="button"
                  onClick={() =>
                    onOpenQuickCost({
                      inventoryItemId: it.inventoryItemId,
                      canonicalName: it.canonicalName,
                      unitLabel: it.unitLabel,
                      sellingPricePaise: it.sellingPricePaise,
                    })
                  }
                  className="px-3 py-1.5 rounded-full bg-white border border-[#F59E0B]/40 text-[#0F172A] text-[11px] font-bold flex items-center gap-1 active:scale-95 transition-transform"
                >
                  <IndianRupee className="w-3 h-3 text-[#047857]" />
                  <span>{it.canonicalName}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Bento 3: Stock Risk & Peak Rush Window */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={onOpenReorderSheet}
          className="frosted-alabaster rounded-3xl p-3.5 text-left space-y-1 hover:border-[#047857]"
        >
          <div className="flex items-center justify-between">
            <Flame className="w-4 h-4 text-[#FF512F]" />
            <span className="text-[10px] font-bold uppercase text-[#881337]">Risk</span>
          </div>
          <div className="font-display text-lg font-bold text-[#0F172A] tabular-nums">
            {stockHealthSnapshot.lowOrOutCount} Low SKUs
          </div>
          <div className="text-[11px] text-[#047857] font-semibold flex items-center gap-1">
            <Sparkles className="w-3 h-3" /> Reorder Order Banao →
          </div>
        </button>

        <button
          type="button"
          onClick={onJumpSlowDead}
          className="frosted-alabaster rounded-3xl p-3.5 text-left space-y-1 hover:border-[#6366F1]"
        >
          <div className="flex items-center justify-between">
            <Package className="w-4 h-4 text-[#6366F1]" />
            <span className="text-[10px] font-bold uppercase text-[#5C6B80]">Stuck Cash</span>
          </div>
          <div className="font-display text-lg font-bold text-[#0F172A] tabular-nums">
            {formatInr(stockHealthSnapshot.deadStockCapitalPaise)}
          </div>
          <div className="text-[11px] text-[#5C6B80]">
            {stockHealthSnapshot.deadStockItemCount} dheeme items →
          </div>
        </button>
      </div>

      {/* Rush Hour Peak Capsule */}
      <div className="frosted-alabaster rounded-3xl px-4 py-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Clock className="w-4 h-4 text-[#006875] shrink-0" />
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#5C6B80]">
              Dukaan Rush Window
            </div>
            <div className="text-xs font-bold text-[#0F172A] truncate">{peakHuman}</div>
          </div>
        </div>
        <div className="text-[11px] font-mono text-[#475569] shrink-0">
          AM {Math.round((rushBuckets.morningBills / rushTotal) * 100)}% • PM{' '}
          {Math.round((rushBuckets.eveningBills / rushTotal) * 100)}%
        </div>
      </div>
    </div>
  );
};
