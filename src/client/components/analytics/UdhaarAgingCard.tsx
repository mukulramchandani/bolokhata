// src/client/components/analytics/UdhaarAgingCard.tsx
import React from 'react';
import { BookOpen, MessageCircle, Award } from 'lucide-react';
import type { PartiesAgingAnalyticsDto } from '@shared/contracts';
import { formatInr } from '@shared/currency';

interface Props {
  aging: PartiesAgingAnalyticsDto;
}

function buildWaHref(phoneE164: string | null, body: string): string {
  const digits = (phoneE164 || '').replace(/[^0-9]/g, '');
  const encoded = encodeURIComponent(body);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export const UdhaarAgingCard: React.FC<Props> = ({ aging }) => {
  const { agingBuckets, oldestOverdueParties, topCustomersBySales } = aging;
  const totalAgingPaise =
    agingBuckets.fresh0To7DaysPaise +
    agingBuckets.aging8To30DaysPaise +
    agingBuckets.stuckOver30DaysPaise;

  const denom = Math.max(1, totalAgingPaise);
  const freshPct = Math.round((agingBuckets.fresh0To7DaysPaise / denom) * 100);
  const midPct = Math.round((agingBuckets.aging8To30DaysPaise / denom) * 100);
  const stuckPct = Math.max(0, 100 - freshPct - midPct);

  return (
    <section className="bg-white rounded-2xl p-4 shadow-card border border-[#E6E1D5] space-y-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-[#FFF2E0] text-[#B85600] flex items-center justify-center">
            <BookOpen className="w-4 h-4" />
          </div>
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#3D474D]">
              UDHAAR VASOOLI &amp; AGING
            </div>
            <h3 className="text-base font-extrabold text-[#111618]">
              Kul Baaki: <span className="tabular-inr">{formatInr(totalAgingPaise)}</span>
            </h3>
          </div>
        </div>
        {agingBuckets.stuckPartiesCount > 0 && (
          <span className="px-2.5 py-1 rounded-full bg-[#FEECEC] text-[#7F1D1D] text-xs font-extrabold">
            {agingBuckets.stuckPartiesCount} Purane (30+d)
          </span>
        )}
      </div>

      {/* 3-Bucket Aging Proportion Bar */}
      <div className="space-y-2">
        <div className="h-3 w-full rounded-full bg-[#EFECE4] overflow-hidden flex">
          {agingBuckets.fresh0To7DaysPaise > 0 && (
            <div style={{ width: `${Math.max(4, freshPct)}%` }} className="h-full bg-[#066E43]" />
          )}
          {agingBuckets.aging8To30DaysPaise > 0 && (
            <div style={{ width: `${Math.max(4, midPct)}%` }} className="h-full bg-[#D97706]" />
          )}
          {agingBuckets.stuckOver30DaysPaise > 0 && (
            <div style={{ width: `${Math.max(4, stuckPct)}%` }} className="h-full bg-[#B91C1C]" />
          )}
        </div>

        <div className="grid grid-cols-3 gap-2 text-xs">
          <div className="p-2 rounded-xl bg-[#E3F7ED]/60">
            <div className="text-[#044B2D] font-bold">0–7 Din</div>
            <div className="font-extrabold tabular-inr text-[#044B2D] truncate">
              {formatInr(agingBuckets.fresh0To7DaysPaise)}
            </div>
          </div>
          <div className="p-2 rounded-xl bg-[#FFF2E0]/75">
            <div className="text-[#7A3700] font-bold">8–30 Din</div>
            <div className="font-extrabold tabular-inr text-[#7A3700] truncate">
              {formatInr(agingBuckets.aging8To30DaysPaise)}
            </div>
          </div>
          <div className="p-2 rounded-xl bg-[#FEECEC]/80">
            <div className="text-[#7F1D1D] font-bold">30+ Din</div>
            <div className="font-extrabold tabular-inr text-[#7F1D1D] truncate">
              {formatInr(agingBuckets.stuckOver30DaysPaise)}
            </div>
          </div>
        </div>
      </div>

      {/* Oldest Overdue Parties List with 1-Tap WhatsApp */}
      {oldestOverdueParties.length > 0 && (
        <div className="pt-2 border-t border-[#EFECE4] space-y-2">
          <div className="text-xs font-extrabold text-[#3D474D]">
            Sabse Purana Baaki (1-Tap Reminder)
          </div>
          <div className="space-y-2">
            {oldestOverdueParties.slice(0, 5).map((p) => (
              <div
                key={p.partyId}
                className="p-2.5 rounded-xl bg-[#FAF8F4] border border-[#EFECE4] flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-[#111618] truncate">
                    {p.fullLabel}
                  </div>
                  <div className="text-xs font-semibold text-[#7A3700] tabular-inr">
                    {formatInr(p.receivablePaise)} •{' '}
                    <span className={p.oldestUnpaidDays > 30 ? 'text-[#B91C1C] font-extrabold' : ''}>
                      {p.oldestUnpaidDays} din se
                    </span>
                  </div>
                </div>

                <a
                  href={buildWaHref(p.phoneE164, p.whatsappReminderBody)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[42px] px-3 rounded-xl bg-[#0A5C36] text-white font-extrabold text-xs flex items-center gap-1.5 shrink-0"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Yaad Dilayein</span>
                </a>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Top Regular Customers */}
      {topCustomersBySales.length > 0 && (
        <div className="pt-2 border-t border-[#EFECE4] space-y-2">
          <div className="text-xs font-extrabold text-[#044B2D] flex items-center gap-1">
            <Award className="w-3.5 h-3.5" />
            <span>Top Pakke Grahak</span>
          </div>
          <div className="space-y-1.5">
            {topCustomersBySales.slice(0, 4).map((c) => (
              <div
                key={c.partyId}
                className="flex items-center justify-between text-xs py-1 border-b border-[#EFECE4] last:border-b-0"
              >
                <div className="min-w-0 flex items-center gap-2">
                  <span className="font-bold text-[#111618] truncate max-w-[155px]">
                    {c.fullLabel}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-[#E3F7ED] text-[#044B2D] text-[10px] font-extrabold tabular-inr shrink-0">
                    {c.paidOnTimePct}% time par
                  </span>
                </div>
                <span className="font-extrabold tabular-inr text-[#111618] shrink-0">
                  {formatInr(c.periodSalesPaise)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
