// src/client/components/analytics/ServiceJobsAnalyticsCard.tsx
import React from 'react';
import { BellRing, CheckCircle2, Wrench } from 'lucide-react';
import type { StoreAnalyticsOverviewDto } from '@shared/contracts';
import { formatInr } from '@shared/currency';

interface Props {
  summary: NonNullable<StoreAnalyticsOverviewDto['serviceJobSummary']>;
}

export const ServiceJobsAnalyticsCard: React.FC<Props> = ({ summary }) => {
  return (
    <div className="frosted-alabaster rounded-3xl p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-2xl bg-[#080C14] text-[#00F5A0] flex items-center justify-center">
            <Wrench className="w-4 h-4" />
          </div>
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#5C6B80]">
              Service &amp; Job Pipeline
            </div>
            <h3 className="font-display text-sm font-bold text-[#0F172A]">
              Kaam &amp; Mehnat Telemetry
            </h3>
          </div>
        </div>
        {summary.onTimeDeliveryPct !== null && (
          <span className="px-2.5 py-1 rounded-full bg-[#D1FAE5] text-[#064E3B] text-[11px] font-bold flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3" /> {summary.onTimeDeliveryPct}% On-Time
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-2xl bg-white/80 border border-[#DCE4F0] p-3">
          <div className="text-[10px] font-bold uppercase text-[#5C6B80]">Mehnat (Labor)</div>
          <div className="font-display text-base font-bold text-[#047857] tabular-nums mt-0.5">
            {formatInr(summary.laborRevenuePaise)}
          </div>
        </div>
        <div className="rounded-2xl bg-white/80 border border-[#DCE4F0] p-3">
          <div className="text-[10px] font-bold uppercase text-[#5C6B80]">Spare Parts</div>
          <div className="font-display text-base font-bold text-[#0F172A] tabular-nums mt-0.5">
            {formatInr(summary.partsRevenuePaise)}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between text-xs text-[#475569] px-1">
        <span>
          Opened: <strong className="text-[#0F172A]">{summary.jobsOpened}</strong> • Delivered:{' '}
          <strong className="text-[#047857]">{summary.jobsDelivered}</strong>
        </span>
      </div>

      {summary.unclaimedReadyCount > 0 && (
        <div className="rounded-2xl bg-[#FEF3C7] border border-[#F59E0B]/40 px-3 py-2.5 flex items-center justify-between gap-2 text-xs text-[#78350F]">
          <span className="font-semibold flex items-center gap-1.5">
            <BellRing className="w-4 h-4 shrink-0" />
            {summary.unclaimedReadyCount} Ready pickups awaiting payment
          </span>
          <strong className="font-display tabular-nums shrink-0">
            {formatInr(summary.unclaimedReadyBalancePaise)}
          </strong>
        </div>
      )}
    </div>
  );
};
