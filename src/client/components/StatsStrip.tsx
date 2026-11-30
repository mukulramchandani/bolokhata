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
      className={`grid grid-cols-2 gap-3 transition-all duration-300 sm:gap-4 lg:grid-cols-4 ${
        highlightSummary ? 'scale-[1.01]' : ''
      }`}
    >
      {/* Card 1: Today's Cash */}
      <div
        className={`flex flex-col justify-between rounded-2xl border-2 bg-white p-4 shadow-xs transition-all dark:bg-slate-900 ${
          highlightSummary
            ? 'border-emerald-500 ring-2 ring-emerald-200 dark:ring-emerald-500/30'
            : 'border-emerald-300/90 dark:border-emerald-500/35'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-extrabold tracking-wide text-emerald-900 uppercase dark:text-emerald-300 sm:text-sm">
            Today Cash
          </span>
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
            <Banknote className="h-4.5 w-4.5" />
          </div>
        </div>
        <div className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 tabular-nums dark:text-white sm:text-3xl">
          {formatInr(todayCash)}
        </div>
        <div className="mt-1 truncate text-xs font-bold text-emerald-800 tabular-nums dark:text-emerald-400">
          आज का नकद (Cash)
        </div>
      </div>

      {/* Card 2: Today's UPI & Settled */}
      <div
        className={`flex flex-col justify-between rounded-2xl border-2 bg-white p-4 shadow-xs transition-all dark:bg-slate-900 ${
          highlightSummary
            ? 'border-sky-500 ring-2 ring-sky-200 dark:ring-sky-500/30'
            : 'border-sky-300/90 dark:border-sky-500/35'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-extrabold tracking-wide text-sky-900 uppercase dark:text-sky-300 sm:text-sm">
            Today UPI
          </span>
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300">
            <Smartphone className="h-4.5 w-4.5" />
          </div>
        </div>
        <div className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 tabular-nums dark:text-white sm:text-3xl">
          {formatInr(todayUpi)}
        </div>
        <div className="mt-1 truncate text-xs font-bold text-sky-800 tabular-nums dark:text-sky-400">
          Total today: {formatInr(cashPlusUpi)}
        </div>
      </div>

      {/* Card 3: Pending Udhaar */}
      <div
        className={`flex flex-col justify-between rounded-2xl border-2 bg-white p-4 shadow-xs transition-all dark:bg-slate-900 ${
          highlightSummary
            ? 'border-amber-500 ring-2 ring-amber-200 dark:ring-amber-500/30'
            : 'border-amber-300/90 dark:border-amber-500/35'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-extrabold tracking-wide text-amber-900 uppercase dark:text-amber-300 sm:text-sm">
            Pending Udhaar
          </span>
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
            <IndianRupee className="h-4.5 w-4.5" />
          </div>
        </div>
        <div className="mt-2 text-2xl font-extrabold tracking-tight text-amber-900 tabular-nums dark:text-amber-300 sm:text-3xl">
          {formatInr(pendingUdhaar)}
        </div>
        <div className="mt-1 truncate text-xs font-bold text-amber-800 tabular-nums dark:text-amber-400">
          Today +{formatInr(stats?.todayNewUdhaar ?? 0)}
        </div>
      </div>

      {/* Card 4: Due Today (Interactive) */}
      <button
        type="button"
        onClick={onOpenReminders}
        className={`flex min-h-[104px] flex-col justify-between rounded-2xl border-2 p-4 text-left shadow-xs transition active:scale-[0.98] ${
          dueTodayCount > 0
            ? 'border-red-400 bg-red-50/85 hover:bg-red-100/85 dark:border-rose-500/50 dark:bg-rose-500/15 dark:hover:bg-rose-500/20'
            : 'border-slate-300 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/80'
        } ${highlightSummary ? 'ring-2 ring-red-200 dark:ring-rose-500/30' : ''}`}
      >
        <div className="flex items-center justify-between gap-2">
          <span
            className={`text-xs font-extrabold tracking-wide uppercase sm:text-sm ${
              dueTodayCount > 0
                ? 'text-red-900 dark:text-rose-300'
                : 'text-slate-700 dark:text-slate-300'
            }`}
          >
            Due Today
          </span>
          <div
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
              dueTodayCount > 0
                ? 'bg-red-100 text-red-700 dark:bg-rose-500/25 dark:text-rose-300'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            <BellRing className="h-4.5 w-4.5" />
          </div>
        </div>
        <div
          className={`mt-2 text-2xl font-extrabold tracking-tight tabular-nums sm:text-3xl ${
            dueTodayCount > 0
              ? 'text-red-800 dark:text-rose-300'
              : 'text-slate-900 dark:text-white'
          }`}
        >
          {dueTodayCount} Due
        </div>
        <div
          className={`mt-1 flex items-center gap-1 text-xs font-extrabold ${
            dueTodayCount > 0
              ? 'text-red-800 dark:text-rose-300'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <span className="truncate">
            {dueTodayCount > 0 ? 'Tap to View Reminders' : 'View Pending Udhaar'}
          </span>
          <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
        </div>
      </button>
    </section>
  );
}
