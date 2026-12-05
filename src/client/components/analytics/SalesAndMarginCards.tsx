// src/client/components/analytics/SalesAndMarginCards.tsx
import React, { useState } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Clock,
  ShieldCheck,
  AlertTriangle,
  Plus,
  PackageOpen,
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

function rushWindowDisplay(label: StoreAnalyticsOverviewDto['rushBuckets']['peakWindowLabel']): string {
  if (label === 'SUBAH') return 'Subah (6am–12pm)';
  if (label === 'DOPAHAR') return 'Dopahar (12pm–5pm)';
  return 'Shaam (5pm–11pm)';
}

export const SalesAndMarginCards: React.FC<Props> = ({
  overview,
  onOpenQuickCost,
  onOpenReorderSheet,
  onJumpSlowDead,
}) => {
  const { salesSummary, marginSummary, stockHealthSnapshot, rushBuckets, dailyTrend } = overview;
  const [selectedDayIdx, setSelectedDayIdx] = useState<number | null>(
    dailyTrend.length > 0 ? dailyTrend.length - 1 : null
  );

  const totalCollectedFlow = Math.max(
    1,
    salesSummary.cashInPaise + salesSummary.upiInPaise + salesSummary.newUdhaarPaise
  );
  const cashPct = Math.round((salesSummary.cashInPaise / totalCollectedFlow) * 100);
  const upiPct = Math.round((salesSummary.upiInPaise / totalCollectedFlow) * 100);
  const udhaarPct = Math.max(0, 100 - cashPct - upiPct);

  const maxTrendPaise = Math.max(1, ...dailyTrend.map((d) => d.grossSalesPaise));
  const activeDay =
    selectedDayIdx !== null && dailyTrend[selectedDayIdx] ? dailyTrend[selectedDayIdx]! : null;

  const totalRushBills =
    rushBuckets.morningBills + rushBuckets.afternoonBills + rushBuckets.eveningBills;
  const peakRushBills =
    rushBuckets.peakWindowLabel === 'SUBAH'
      ? rushBuckets.morningBills
      : rushBuckets.peakWindowLabel === 'DOPAHAR'
        ? rushBuckets.afternoonBills
        : rushBuckets.eveningBills;

  const marginPctText =
    marginSummary.costedRevenuePaise > 0
      ? `${(marginSummary.verifiedMarginBps / 100).toFixed(1).replace(/\.0$/, '')}%`
      : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 lg:gap-5 lg:items-start">
      {/* CARD A: Bikri Aur Paisa (Sales & Realization Hero) */}
      <section className="lg:col-span-7 bg-white rounded-2xl p-4 lg:p-5 shadow-card border border-[#E6E1D5] space-y-3.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#3D474D]">
              KUL BIKRI ({overview.fromDateIst === overview.toDateIst ? 'AAJ' : `${overview.fromDateIst.slice(5)} → ${overview.toDateIst.slice(5)}`})
            </div>
            <div className="text-3xl font-extrabold tabular-inr text-[#111618] mt-0.5 leading-tight">
              {formatInr(salesSummary.grossSalesPaise)}
            </div>
            <div className="text-xs font-semibold text-[#3D474D] mt-0.5 leading-relaxed">
              {salesSummary.billCount} bills bana
            </div>
          </div>

          {salesSummary.growthPctPoints !== null && (
            <span
              className={`px-2.5 py-1 rounded-full text-xs font-extrabold flex items-center gap-1 shrink-0 ${
                salesSummary.growthPctPoints >= 0
                  ? 'bg-[#E3F7ED] text-[#044B2D] border border-[#066E43]/25'
                  : 'bg-[#FFF2E0] text-[#7A3700] border border-[#B85600]/25'
              }`}
            >
              {salesSummary.growthPctPoints >= 0 ? (
                <TrendingUp className="w-3.5 h-3.5" />
              ) : (
                <TrendingDown className="w-3.5 h-3.5" />
              )}
              <span className="tabular-inr">
                {salesSummary.growthPctPoints >= 0
                  ? `+${salesSummary.growthPctPoints}%`
                  : `${salesSummary.growthPctPoints}%`}
              </span>
            </span>
          )}
        </div>

        {/* 3-Segment Realization Stacked Pill Bar */}
        <div className="space-y-2">
          <div className="h-3.5 w-full rounded-full bg-[#EFECE4] overflow-hidden flex">
            {salesSummary.cashInPaise > 0 && (
              <div
                style={{ width: `${Math.max(4, cashPct)}%` }}
                className="bg-[#066E43] h-full transition-all"
                title={`Cash ${cashPct}%`}
              />
            )}
            {salesSummary.upiInPaise > 0 && (
              <div
                style={{ width: `${Math.max(4, upiPct)}%` }}
                className="bg-[#0284C7] h-full transition-all"
                title={`UPI ${upiPct}%`}
              />
            )}
            {salesSummary.newUdhaarPaise > 0 && (
              <div
                style={{ width: `${Math.max(4, udhaarPct)}%` }}
                className="bg-[#D97706] h-full transition-all"
                title={`Udhaar ${udhaarPct}%`}
              />
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs">
            <div className="p-2 rounded-xl bg-[#E3F7ED]/65 border border-[#066E43]/15">
              <div className="flex items-center gap-1 text-[#044B2D] font-bold">
                <span className="w-2 h-2 rounded-full bg-[#066E43] shrink-0" />
                <span>Cash Mila</span>
              </div>
              <div className="text-sm font-extrabold tabular-inr text-[#044B2D] mt-0.5 truncate">
                {formatInr(salesSummary.cashInPaise)}
              </div>
            </div>

            <div className="p-2 rounded-xl bg-[#E0F2FE]/70 border border-[#0284C7]/15">
              <div className="flex items-center gap-1 text-[#0369A1] font-bold">
                <span className="w-2 h-2 rounded-full bg-[#0284C7] shrink-0" />
                <span>UPI Mila</span>
              </div>
              <div className="text-sm font-extrabold tabular-inr text-[#0369A1] mt-0.5 truncate">
                {formatInr(salesSummary.upiInPaise)}
              </div>
            </div>

            <div className="p-2 rounded-xl bg-[#FFF2E0]/80 border border-[#D97706]/20">
              <div className="flex items-center gap-1 text-[#7A3700] font-bold">
                <span className="w-2 h-2 rounded-full bg-[#D97706] shrink-0" />
                <span>Naya Udhaar</span>
              </div>
              <div className="text-sm font-extrabold tabular-inr text-[#7A3700] mt-0.5 truncate">
                {formatInr(salesSummary.newUdhaarPaise)}
              </div>
            </div>
          </div>
        </div>

        {/* Cash Recovery, Expenses & Net Cash Surplus */}
        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#EFECE4] text-xs">
          <div>
            <div className="text-[#3D474D] font-semibold">Vasooli Aaya</div>
            <div className="font-extrabold tabular-inr text-[#044B2D]">
              +{formatInr(salesSummary.udhaarRecoveredPaise)}
            </div>
          </div>
          <div>
            <div className="text-[#3D474D] font-semibold">Kharcha Hua</div>
            <div className="font-extrabold tabular-inr text-[#B91C1C]">
              -{formatInr(salesSummary.expensesPaise)}
            </div>
          </div>
          <div className="text-right">
            <div className="text-[#3D474D] font-semibold">Net Bachat</div>
            <div
              className={`font-extrabold tabular-inr ${
                salesSummary.netCashSurplusPaise >= 0 ? 'text-[#044B2D]' : 'text-[#B91C1C]'
              }`}
            >
              {formatInr(salesSummary.netCashSurplusPaise)}
            </div>
          </div>
        </div>

        {/* Pure CSS Daily Bar Series */}
        {dailyTrend.length > 0 && (
          <div className="pt-2 border-t border-[#EFECE4] space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-[#3D474D]">Rozana Bikri Trend</span>
              {activeDay && (
                <span className="font-extrabold text-[#111618] tabular-inr">
                  {activeDay.shortLabel}: {formatInr(activeDay.grossSalesPaise)}
                </span>
              )}
            </div>

            <div className="flex items-end gap-1.5 h-24 overflow-x-auto pb-1">
              {dailyTrend.map((day, idx) => {
                const heightPct =
                  day.grossSalesPaise > 0
                    ? Math.max(12, Math.round((day.grossSalesPaise / maxTrendPaise) * 100))
                    : 4;
                const isSelected = selectedDayIdx === idx;
                return (
                  <button
                    key={day.dateIst}
                    type="button"
                    onClick={() => setSelectedDayIdx(idx)}
                    className={`flex-1 min-w-[32px] h-full flex flex-col items-center justify-end gap-1 group rounded-lg px-0.5 py-0.5 transition-colors ${
                      isSelected ? 'bg-[#FFF4ED]' : ''
                    }`}
                  >
                    <div className="w-full flex-1 flex items-end justify-center">
                      <div
                        style={{ height: `${heightPct}%` }}
                        className={`w-full max-w-[22px] rounded-t-md transition-all ${
                          day.grossSalesPaise === 0
                            ? 'bg-[#E6E1D5]'
                            : isSelected
                              ? 'bg-gradient-to-t from-[#C2410C] to-[#F97316]'
                              : 'bg-gradient-to-t from-[#066E43] to-[#10B981]'
                        }`}
                      />
                    </div>
                    <span
                      className={`text-[10px] leading-none font-bold truncate max-w-full ${
                        isSelected ? 'text-[#C2410C]' : 'text-[#3D474D]'
                      }`}
                    >
                      {day.shortLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Rush Hour & Stock Health Micro Strip */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {totalRushBills > 0 && (
            <div className="px-2.5 py-1.5 rounded-xl bg-[#FFF4ED] border border-[#EA580C]/25 text-xs font-bold text-[#9A3412] flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
              <span>
                Bheed Samay: {rushWindowDisplay(rushBuckets.peakWindowLabel)} ({peakRushBills} bills)
              </span>
            </div>
          )}

          {(stockHealthSnapshot.lowOrOutCount > 0 || stockHealthSnapshot.fastMoversAtRiskCount > 0) && (
            <button
              type="button"
              onClick={onOpenReorderSheet}
              className="px-2.5 py-1.5 rounded-xl bg-[#FFF2E0] border border-[#B85600]/30 text-xs font-extrabold text-[#7A3700] flex items-center gap-1"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{stockHealthSnapshot.lowOrOutCount} Low Stock • Mangwayein →</span>
            </button>
          )}

          {stockHealthSnapshot.deadStockItemCount > 0 && (
            <button
              type="button"
              onClick={onJumpSlowDead}
              className="px-2.5 py-1.5 rounded-xl bg-[#EFECE4] border border-[#C9C4B8] text-xs font-bold text-[#3D474D] flex items-center gap-1"
            >
              <PackageOpen className="w-3.5 h-3.5 shrink-0" />
              <span>
                {stockHealthSnapshot.deadStockItemCount} Dead Stock ({formatInr(stockHealthSnapshot.deadStockCapitalPaise)})
              </span>
            </button>
          )}
        </div>
      </section>

      {/* CARD B: Verify Munafa & Cost Coverage */}
      <section className="lg:col-span-5 bg-white rounded-2xl p-4 lg:p-5 shadow-card border border-[#E6E1D5] space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#044B2D] flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>VERIFY MUNAFA (GROSS MARGIN)</span>
            </div>
            <div className="text-2xl font-extrabold tabular-inr text-[#044B2D] mt-0.5">
              {marginSummary.costedRevenuePaise > 0
                ? formatInr(marginSummary.verifiedGrossProfitPaise)
                : 'Bhav Daalein'}
            </div>
          </div>

          {marginPctText && (
            <span className="px-2.5 py-1 rounded-full bg-[#E3F7ED] border border-[#066E43]/25 text-xs font-extrabold text-[#044B2D] tabular-inr">
              {marginPctText} Margin
            </span>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-xs font-semibold text-[#3D474D]">
            <span>Khareed bhav coverage</span>
            <span className="tabular-inr font-bold text-[#111618]">
              {marginSummary.coveragePct}% ({formatInr(marginSummary.costedRevenuePaise)} /{' '}
              {formatInr(marginSummary.costedRevenuePaise + marginSummary.uncostedRevenuePaise)})
            </span>
          </div>
          <div className="h-2.5 w-full rounded-full bg-[#EFECE4] overflow-hidden">
            <div
              style={{ width: `${Math.min(100, Math.max(0, marginSummary.coveragePct))}%` }}
              className="h-full bg-gradient-to-r from-[#0A5C36] to-[#10B981] rounded-full transition-all"
            />
          </div>
          {marginSummary.uncostedRevenuePaise > 0 && (
            <p className="text-[11px] text-[#7A3700] font-semibold leading-relaxed">
              {formatInr(marginSummary.uncostedRevenuePaise)} ki bikri bina purchase rate ke hai — jhootha profit nahi dikhaya gaya.
            </p>
          )}
        </div>

        {/* Actionable Top Uncosted Items List */}
        {marginSummary.topUncostedItems.length > 0 && (
          <div className="pt-2 border-t border-[#EFECE4] space-y-2">
            <div className="text-xs font-extrabold text-[#7A3700]">
              In items ka khareed bhav daalte hi munafa khulega:
            </div>
            <div className="space-y-1.5">
              {marginSummary.topUncostedItems.map((it) => (
                <div
                  key={it.inventoryItemId}
                  className="p-2.5 rounded-xl bg-[#FFF9F0] border border-[#D97706]/25 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#111618] truncate">
                      {it.canonicalName}
                    </div>
                    <div className="text-[11px] font-semibold text-[#3D474D] tabular-inr">
                      Bikri {formatInr(it.periodRevenuePaise)} • Rate {formatInr(it.sellingPricePaise)}/{it.unitLabel}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenQuickCost({
                        inventoryItemId: it.inventoryItemId,
                        canonicalName: it.canonicalName,
                        unitLabel: it.unitLabel,
                        sellingPricePaise: it.sellingPricePaise,
                      })
                    }
                    className="min-h-[40px] px-3 rounded-xl bg-[#FFF2E0] border border-[#B85600] text-[#7A3700] font-extrabold text-xs flex items-center gap-1 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>₹ Bhav</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
