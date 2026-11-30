import {
  ArrowUpRight,
  Banknote,
  BellRing,
  IndianRupee,
  Smartphone,
} from 'lucide-react';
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
  const todayCash = stats?.todayCash ?? 0;
  const todayUpi = stats?.todayUpi ?? 0;
  const cashPlusUpi = todayCash + todayUpi;
  const pendingUdhaar = stats?.totalPendingUdhaar ?? 0;
  const dueTodayCount = stats?.dueTodayCount ?? 0;

  return (
    <section
      aria-label="Daily Business Totals"
      className={`grid grid-cols-3 gap-2.5 transition-all duration-300 lg:grid-cols-4 ${
        highlightSummary ? 'scale-[1.01]' : ''
      }`}
    >
      {/* Card 1: Today's Cash (Desktop split) / Cash+UPI (Mobile) */}
      <div
        className={`flex flex-col justify-between rounded-2xl border-[1.5px] bg-white p-3 shadow-xs transition-all ${
          highlightSummary
            ? 'border-emerald-500 ring-2 ring-emerald-200'
            : 'border-emerald-300/90'
        }`}
      >
        <div className="flex items-center justify-between gap-1">
          <span className="text-[11px] font-bold tracking-wide text-emerald-800 uppercase">
            <span className="lg:hidden">Aaj Cash+UPI</span>
            <span className="hidden lg:inline">Today Cash</span>
          </span>
          <Banknote className="h-4 w-4 shrink-0 text-emerald-600" />
        </div>
        <div className="mt-1 text-lg font-extrabold tracking-tight text-slate-900 tabular-nums sm:text-xl lg:text-2xl">
          <span className="lg:hidden">{formatInr(cashPlusUpi)}</span>
          <span className="hidden lg:inline">{formatInr(todayCash)}</span>
        </div>
        <div className="mt-0.5 truncate text-[10px] font-semibold text-emerald-700 tabular-nums lg:text-xs">
          <span className="lg:hidden">
            C:{formatInr(todayCash)} · U:{formatInr(todayUpi)}
          </span>
          <span className="hidden lg:inline">
            Cash register today
          </span>
        </div>
      </div>

      {/* Card 2 (Desktop only): Today's UPI & Settled */}
      <div
        className={`hidden flex-col justify-between rounded-2xl border-[1.5px] bg-white p-3 shadow-xs transition-all lg:flex ${
          highlightSummary
            ? 'border-sky-500 ring-2 ring-sky-200'
            : 'border-sky-300/90'
        }`}
      >
        <div className="flex items-center justify-between gap-1">
          <span className="text-[11px] font-bold tracking-wide text-sky-800 uppercase">
            Today UPI &amp; Settled
          </span>
          <Smartphone className="h-4 w-4 shrink-0 text-sky-600" />
        </div>
        <div className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 tabular-nums">
          {formatInr(todayUpi)}
        </div>
        <div className="mt-0.5 truncate text-xs font-semibold text-sky-700 tabular-nums">
          Total collected: {formatInr(cashPlusUpi)}
        </div>
      </div>

      {/* Card 3: Pending Udhaar */}
      <div
        className={`flex flex-col justify-between rounded-2xl border-[1.5px] bg-white p-3 shadow-xs transition-all ${
          highlightSummary
            ? 'border-amber-500 ring-2 ring-amber-200'
            : 'border-amber-300/90'
        }`}
      >
        <div className="flex items-center justify-between gap-1">
          <span className="text-[11px] font-bold tracking-wide text-amber-800 uppercase">
            Pending Udhaar
          </span>
          <IndianRupee className="h-4 w-4 shrink-0 text-amber-600" />
        </div>
        <div className="mt-1 text-lg font-extrabold tracking-tight text-amber-900 tabular-nums sm:text-xl lg:text-2xl">
          {formatInr(pendingUdhaar)}
        </div>
        <div className="mt-0.5 truncate text-[10px] font-semibold text-amber-700 tabular-nums lg:text-xs">
          Today +{formatInr(stats?.todayNewUdhaar ?? 0)}
        </div>
      </div>

      {/* Card 4: Due Today (Interactive) */}
      <button
        type="button"
        onClick={onOpenReminders}
        className={`flex min-h-[84px] flex-col justify-between rounded-2xl border-[1.5px] p-3 text-left shadow-xs transition active:scale-[0.98] ${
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
            className={`h-4 w-4 shrink-0 ${
              dueTodayCount > 0 ? 'text-red-600' : 'text-slate-400'
            }`}
          />
        </div>
        <div
          className={`mt-1 text-lg font-extrabold tracking-tight tabular-nums sm:text-xl lg:text-2xl ${
            dueTodayCount > 0 ? 'text-red-700' : 'text-slate-900'
          }`}
        >
          {dueTodayCount} Due
        </div>
        <div
          className={`mt-0.5 flex items-center gap-0.5 text-[10px] font-bold lg:text-xs ${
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
