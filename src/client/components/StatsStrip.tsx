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
      className={`grid grid-cols-3 gap-3 transition-all duration-300 sm:gap-4 lg:grid-cols-4 ${
        highlightSummary ? 'scale-[1.01]' : ''
      }`}
    >
      {/* Card 1: Today's Cash (Desktop) / Cash+UPI (Mobile) */}
      <div
        className={`flex flex-col justify-between rounded-2xl border-[1.5px] bg-white p-3.5 shadow-xs transition-all dark:bg-slate-900 sm:p-4 ${
          highlightSummary
            ? 'border-emerald-500 ring-2 ring-emerald-200 dark:ring-emerald-500/30'
            : 'border-emerald-300/90 dark:border-emerald-500/30'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold tracking-wide text-emerald-800 uppercase dark:text-emerald-300">
            <span className="lg:hidden">Aaj Cash+UPI</span>
            <span className="hidden lg:inline">Today Cash</span>
          </span>
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300">
            <Banknote className="h-4 w-4" />
          </div>
        </div>
        <div className="mt-2 text-lg font-extrabold tracking-tight text-slate-900 tabular-nums dark:text-white sm:text-xl lg:text-2xl">
          <span className="lg:hidden">{formatInr(cashPlusUpi)}</span>
          <span className="hidden lg:inline">{formatInr(todayCash)}</span>
        </div>
        <div className="mt-1 truncate text-[10px] font-semibold text-emerald-700 tabular-nums dark:text-emerald-400 lg:text-xs">
          <span className="lg:hidden">
            C:{formatInr(todayCash)} · U:{formatInr(todayUpi)}
          </span>
          <span className="hidden lg:inline">Cash register today</span>
        </div>
      </div>

      {/* Card 2 (Desktop only): Today's UPI & Settled */}
      <div
        className={`hidden flex-col justify-between rounded-2xl border-[1.5px] bg-white p-4 shadow-xs transition-all dark:bg-slate-900 lg:flex ${
          highlightSummary
            ? 'border-sky-500 ring-2 ring-sky-200 dark:ring-sky-500/30'
            : 'border-sky-300/90 dark:border-sky-500/30'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold tracking-wide text-sky-800 uppercase dark:text-sky-300">
            Today UPI &amp; Settled
          </span>
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300">
            <Smartphone className="h-4 w-4" />
          </div>
        </div>
        <div className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 tabular-nums dark:text-white">
          {formatInr(todayUpi)}
        </div>
        <div className="mt-1 truncate text-xs font-semibold text-sky-700 tabular-nums dark:text-sky-400">
          Total collected: {formatInr(cashPlusUpi)}
        </div>
      </div>

      {/* Card 3: Pending Udhaar */}
      <div
        className={`flex flex-col justify-between rounded-2xl border-[1.5px] bg-white p-3.5 shadow-xs transition-all dark:bg-slate-900 sm:p-4 ${
          highlightSummary
            ? 'border-amber-500 ring-2 ring-amber-200 dark:ring-amber-500/30'
            : 'border-amber-300/90 dark:border-amber-500/30'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold tracking-wide text-amber-800 uppercase dark:text-amber-300">
            Pending Udhaar
          </span>
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300">
            <IndianRupee className="h-4 w-4" />
          </div>
        </div>
        <div className="mt-2 text-lg font-extrabold tracking-tight text-amber-900 tabular-nums dark:text-amber-300 sm:text-xl lg:text-2xl">
          {formatInr(pendingUdhaar)}
        </div>
        <div className="mt-1 truncate text-[10px] font-semibold text-amber-700 tabular-nums dark:text-amber-400 lg:text-xs">
          Today +{formatInr(stats?.todayNewUdhaar ?? 0)}
        </div>
      </div>

      {/* Card 4: Due Today (Interactive) */}
      <button
        type="button"
        onClick={onOpenReminders}
        className={`flex min-h-[88px] flex-col justify-between rounded-2xl border-[1.5px] p-3.5 text-left shadow-xs transition active:scale-[0.98] sm:p-4 ${
          dueTodayCount > 0
            ? 'border-red-400 bg-red-50/80 hover:bg-red-100/80 dark:border-rose-500/40 dark:bg-rose-500/10 dark:hover:bg-rose-500/15'
            : 'border-slate-300 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/80'
        } ${highlightSummary ? 'ring-2 ring-red-200 dark:ring-rose-500/30' : ''}`}
      >
        <div className="flex items-center justify-between gap-2">
          <span
            className={`text-[11px] font-bold tracking-wide uppercase ${
              dueTodayCount > 0
                ? 'text-red-800 dark:text-rose-300'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Due Today
          </span>
          <div
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
              dueTodayCount > 0
                ? 'bg-red-100 text-red-600 dark:bg-rose-500/20 dark:text-rose-300'
                : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
            }`}
          >
            <BellRing className="h-4 w-4" />
          </div>
        </div>
        <div
          className={`mt-2 text-lg font-extrabold tracking-tight tabular-nums sm:text-xl lg:text-2xl ${
            dueTodayCount > 0
              ? 'text-red-700 dark:text-rose-300'
              : 'text-slate-900 dark:text-white'
          }`}
        >
          {dueTodayCount} Due
        </div>
        <div
          className={`mt-1 flex items-center gap-0.5 text-[10px] font-bold lg:text-xs ${
            dueTodayCount > 0
              ? 'text-red-700 dark:text-rose-400'
              : 'text-slate-500 dark:text-slate-400'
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
