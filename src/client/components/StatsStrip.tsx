import { ArrowUpRight, BellRing, IndianRupee, Wallet } from 'lucide-react';
import type { ShopStatsDTO } from '../../shared/types';
import { formatInr } from '../../shared/whatsapp';

interface StatsStripProps {
  stats: ShopStatsDTO | null;
  highlightSummary: boolean;
  onOpenReminders: () => void;
}

export function StatsStrip({
  stats,
  highlightSummary,
  onOpenReminders,
}: StatsStripProps) {
  const cashPlusUpi = (stats?.todayCash ?? 0) + (stats?.todayUpi ?? 0);
  const pendingUdhaar = stats?.totalPendingUdhaar ?? 0;
  const dueTodayCount = stats?.dueTodayCount ?? 0;

  return (
    <section
      aria-label="Daily Business Totals"
      className={`grid grid-cols-3 gap-2 px-3 pt-3 transition-all duration-300 ${
        highlightSummary ? 'scale-[1.01]' : ''
      }`}
    >
      {/* Tile 1: Today's Cash + UPI */}
      <div
        className={`flex flex-col justify-between rounded-2xl border-[1.5px] bg-white p-2.5 shadow-xs transition-all ${
          highlightSummary
            ? 'border-emerald-500 ring-2 ring-emerald-200'
            : 'border-emerald-300/90'
        }`}
      >
        <div className="flex items-center justify-between gap-1">
          <span className="text-[11px] font-bold tracking-wide text-emerald-800 uppercase">
            Aaj Cash+UPI
          </span>
          <Wallet className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
        </div>
        <div className="mt-1 text-lg font-extrabold tracking-tight text-slate-900 tabular-nums sm:text-xl">
          {formatInr(cashPlusUpi)}
        </div>
        <div className="mt-0.5 truncate text-[10px] font-semibold text-emerald-700 tabular-nums">
          C:{formatInr(stats?.todayCash ?? 0)} · U:{formatInr(stats?.todayUpi ?? 0)}
        </div>
      </div>

      {/* Tile 2: Pending Udhaar */}
      <div
        className={`flex flex-col justify-between rounded-2xl border-[1.5px] bg-white p-2.5 shadow-xs transition-all ${
          highlightSummary
            ? 'border-amber-500 ring-2 ring-amber-200'
            : 'border-amber-300/90'
        }`}
      >
        <div className="flex items-center justify-between gap-1">
          <span className="text-[11px] font-bold tracking-wide text-amber-800 uppercase">
            Pending Udhaar
          </span>
          <IndianRupee className="h-3.5 w-3.5 shrink-0 text-amber-600" />
        </div>
        <div className="mt-1 text-lg font-extrabold tracking-tight text-amber-900 tabular-nums sm:text-xl">
          {formatInr(pendingUdhaar)}
        </div>
        <div className="mt-0.5 truncate text-[10px] font-semibold text-amber-700 tabular-nums">
          Today +{formatInr(stats?.todayNewUdhaar ?? 0)}
        </div>
      </div>

      {/* Tile 3: Due Today (Interactive) */}
      <button
        type="button"
        onClick={onOpenReminders}
        className={`flex min-h-[84px] flex-col justify-between rounded-2xl border-[1.5px] p-2.5 text-left shadow-xs transition active:scale-[0.98] ${
          dueTodayCount > 0
            ? 'border-red-400 bg-red-50/80 hover:bg-red-100/80'
            : 'border-slate-300 bg-white hover:bg-slate-50'
        } ${highlightSummary ? 'ring-2 ring-red-200' : ''}`}
      >
        <div className="flex items-center justify-between gap-1">
          <span
            className={`text-[11px] font-bold tracking-wide uppercase ${
              dueTodayCount > 0 ? 'text-red-800' : 'text-slate-600'
            }`}
          >
            Due Today
          </span>
          <BellRing
            className={`h-3.5 w-3.5 shrink-0 ${
              dueTodayCount > 0 ? 'text-red-600' : 'text-slate-400'
            }`}
          />
        </div>
        <div
          className={`mt-1 text-lg font-extrabold tracking-tight tabular-nums sm:text-xl ${
            dueTodayCount > 0 ? 'text-red-700' : 'text-slate-900'
          }`}
        >
          {dueTodayCount} {dueTodayCount === 1 ? 'Due' : 'Due'}
        </div>
        <div
          className={`mt-0.5 flex items-center gap-0.5 text-[10px] font-bold ${
            dueTodayCount > 0 ? 'text-red-700' : 'text-slate-500'
          }`}
        >
          <span className="truncate">
            {dueTodayCount > 0 ? 'Send WhatsApp' : 'View Pending'}
          </span>
          <ArrowUpRight className="h-3 w-3 shrink-0" />
        </div>
      </button>
    </section>
  );
}
