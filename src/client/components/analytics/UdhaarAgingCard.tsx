// src/client/components/analytics/UdhaarAgingCard.tsx
import React from 'react';
import { Clock, MessageCircle, Users } from 'lucide-react';
import type { PartiesAgingAnalyticsDto } from '@shared/contracts';
import { formatInr } from '@shared/currency';
import { usePlatform } from '../../adapters/PlatformProvider';
import { appStore } from '../../state/appStore';

interface Props {
  aging: PartiesAgingAnalyticsDto;
}

export const UdhaarAgingCard: React.FC<Props> = ({ aging }) => {
  const { shareBridge } = usePlatform();
  const { agingBuckets, oldestOverdueParties, topCustomersBySales } = aging;

  return (
    <div className="frosted-alabaster rounded-3xl p-4 space-y-3.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-2xl bg-[#080C14] text-[#FF9900] flex items-center justify-center">
            <Clock className="w-4 h-4" />
          </div>
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#5C6B80]">
              Udhaar Aging Radar
            </div>
            <h3 className="font-display text-sm font-bold text-[#0F172A]">
              Lena Wasooli Health
            </h3>
          </div>
        </div>
        {agingBuckets.stuckPartiesCount > 0 && (
          <span className="px-2.5 py-0.5 rounded-full bg-[#FFE4E6] text-[#881337] text-[10px] font-bold">
            {agingBuckets.stuckPartiesCount} Over 30d
          </span>
        )}
      </div>

      {/* 3-Bucket Matrix */}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-2xl bg-[#D1FAE5]/70 border border-[#10B981]/25 p-2.5">
          <div className="text-[10px] font-bold text-[#064E3B]">0–7 Din</div>
          <div className="font-display text-sm font-bold text-[#064E3B] tabular-nums mt-0.5">
            {formatInr(agingBuckets.fresh0To7DaysPaise)}
          </div>
        </div>
        <div className="rounded-2xl bg-[#FEF3C7]/80 border border-[#F59E0B]/25 p-2.5">
          <div className="text-[10px] font-bold text-[#78350F]">8–30 Din</div>
          <div className="font-display text-sm font-bold text-[#78350F] tabular-nums mt-0.5">
            {formatInr(agingBuckets.aging8To30DaysPaise)}
          </div>
        </div>
        <div className="rounded-2xl bg-[#FFE4E6]/85 border border-[#F43F5E]/25 p-2.5">
          <div className="text-[10px] font-bold text-[#881337]">30+ Stuck</div>
          <div className="font-display text-sm font-bold text-[#881337] tabular-nums mt-0.5">
            {formatInr(agingBuckets.stuckOver30DaysPaise)}
          </div>
        </div>
      </div>

      {/* Oldest Overdue Follow-ups */}
      {oldestOverdueParties.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#5C6B80]">
            Polite Vasooli Priority
          </div>
          {oldestOverdueParties.slice(0, 3).map((p) => (
            <div
              key={p.partyId}
              className="flex items-center justify-between gap-2 bg-white/85 rounded-2xl p-2.5 border border-[#DCE4F0]"
            >
              <button
                type="button"
                onClick={() =>
                  appStore.setState({ activeTab: 'KHATA', focusedPartyId: p.partyId })
                }
                className="min-w-0 flex-1 text-left"
              >
                <div className="font-bold text-xs text-[#0F172A] truncate">{p.fullLabel}</div>
                <div className="text-[10px] text-[#881337] font-semibold">
                  {p.oldestUnpaidDays} din purana •{' '}
                  <span className="font-display tabular-nums">{formatInr(p.receivablePaise)}</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  void shareBridge.openWhatsApp(p.phoneE164, p.whatsappReminderBody)
                }
                className="px-3 py-1.5 rounded-full bg-[#D1FAE5] text-[#064E3B] text-[11px] font-bold flex items-center gap-1 shrink-0 active:scale-95 transition-transform"
              >
                <MessageCircle className="w-3 h-3" />Yaad Dilao
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Top Regular Customers */}
      {topCustomersBySales.length > 0 && (
        <div className="pt-2 border-t border-[#DCE4F0] space-y-1.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#5C6B80] flex items-center gap-1">
            <Users className="w-3 h-3 text-[#047857]" /> Top Regular Grahak
          </div>
          {topCustomersBySales.slice(0, 3).map((c) => (
            <div
              key={c.partyId}
              className="flex items-center justify-between text-xs px-1 py-1"
            >
              <span className="font-semibold text-[#0F172A] truncate pr-2">{c.fullLabel}</span>
              <span className="text-[11px] text-[#5C6B80] tabular-nums shrink-0">
                <strong className="text-[#047857]">{formatInr(c.periodSalesPaise)}</strong> •{' '}
                {c.paidOnTimePct}% timely
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
