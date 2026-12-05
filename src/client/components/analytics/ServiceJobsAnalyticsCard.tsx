// src/client/components/analytics/ServiceJobsAnalyticsCard.tsx
import React from 'react';
import { Wrench, CheckCircle2, Clock } from 'lucide-react';
import type { StoreAnalyticsOverviewDto } from '@shared/contracts';
import { formatInr } from '@shared/currency';

interface Props {
  summary: NonNullable<StoreAnalyticsOverviewDto['serviceJobSummary']>;
}

export const ServiceJobsAnalyticsCard: React.FC<Props> = ({ summary }) => {
  const totalServiceRev = Math.max(1, summary.partsRevenuePaise + summary.laborRevenuePaise);
  const partsPct = Math.round((summary.partsRevenuePaise / totalServiceRev) * 100);
  const laborPct = Math.max(0, 100 - partsPct);

  return (
    <section className="bg-white rounded-2xl p-4 shadow-card border border-[#E6E1D5] space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-[#FFF4ED] text-[#EA580C] flex items-center justify-center">
            <Wrench className="w-4 h-4" />
          </div>
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#3D474D]">
              REPAIR &amp; JOB CARDS
            </div>
            <h3 className="text-base font-extrabold text-[#111618]">Kaam Aur Delivery</h3>
          </div>
        </div>

        {summary.onTimeDeliveryPct !== null && (
          <span className="px-2.5 py-1 rounded-full bg-[#E3F7ED] text-[#044B2D] text-xs font-extrabold flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span className="tabular-inr">{summary.onTimeDeliveryPct}% On-Time</span>
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="p-2.5 rounded-xl bg-[#FAF8F4] border border-[#EFECE4]">
          <div className="text-[#3D474D] font-semibold">Naya Kaam / Deliver</div>
          <div className="text-lg font-extrabold tabular-inr text-[#111618] mt-0.5">
            {summary.jobsOpened} <span className="text-[#3D474D] text-xs">khula</span> /{' '}
            <span className="text-[#044B2D]">{summary.jobsDelivered}</span>{' '}
            <span className="text-[#3D474D] text-xs">deliver</span>
          </div>
        </div>

        <div className="p-2.5 rounded-xl bg-[#FFF2E0]/75 border border-[#D97706]/25">
          <div className="text-[#7A3700] font-semibold flex items-center gap-1">
            <Clock className="w-3.5 h-3.5" />
            <span>Pickup Baaki</span>
          </div>
          <div className="text-lg font-extrabold tabular-inr text-[#7A3700] mt-0.5">
            {summary.unclaimedReadyCount}{' '}
            <span className="text-xs font-bold">({formatInr(summary.unclaimedReadyBalancePaise)})</span>
          </div>
        </div>
      </div>

      {/* Spare Parts vs Labor Mix Bar */}
      <div className="space-y-1.5 pt-1">
        <div className="flex justify-between text-xs font-bold">
          <span className="text-[#7A3700] tabular-inr">
            Spare Parts: {formatInr(summary.partsRevenuePaise)} ({partsPct}%)
          </span>
          <span className="text-[#044B2D] tabular-inr">
            Labor Kamai: {formatInr(summary.laborRevenuePaise)} ({laborPct}%)
          </span>
        </div>
        <div className="h-2.5 w-full rounded-full bg-[#EFECE4] overflow-hidden flex">
          {summary.partsRevenuePaise > 0 && (
            <div style={{ width: `${partsPct}%` }} className="h-full bg-[#D97706]" />
          )}
          {summary.laborRevenuePaise > 0 && (
            <div style={{ width: `${laborPct}%` }} className="h-full bg-[#066E43]" />
          )}
        </div>
      </div>
    </section>
  );
};
