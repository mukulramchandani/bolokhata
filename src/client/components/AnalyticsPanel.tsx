import {
  BarChart3,
  ChevronDown,
  ChevronUp,
  Languages,
  Package,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { addDaysIst, formatShortIsoDate } from '../../shared/date';
import type { TransactionDTO } from '../../shared/types';
import { formatInr } from '../../shared/whatsapp';

interface AnalyticsPanelProps {
  transactions: TransactionDTO[];
  todayIst: string;
  highlighted?: boolean;
}

type AnalyticsLang = 'en' | 'hi';

function formatCompactInr(amount: number): string {
  const safe = Math.round(amount);
  if (safe <= 0) return '₹0';
  if (safe >= 100000) return `₹${(safe / 100000).toFixed(1)}L`;
  if (safe >= 1000) {
    const k = safe / 1000;
    return `₹${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return `₹${safe}`;
}

const COPY: Record<
  AnalyticsLang,
  {
    title: string;
    subtitle: string;
    totalVolume: string;
    collected: string;
    udhaar: string;
    dailyChartTitle: string;
    tapHint: string;
    mixTitle: string;
    cashLabel: string;
    cashDesc: string;
    upiLabel: string;
    upiDesc: string;
    pendingUdhaarLabel: string;
    pendingDesc: string;
    topItemsTitle: string;
    topCustomersTitle: string;
    entries: string;
    qtySold: string;
    paidTag: string;
    pendingTag: string;
    noData: string;
    langToggle: string;
  }
> = {
  en: {
    title: 'Shop Business Summary',
    subtitle: '7-day cash, UPI & udhaar',
    totalVolume: '7-Day Total',
    collected: 'Money In (Cash + UPI)',
    udhaar: 'Udhaar Given',
    dailyChartTitle: 'Day-by-Day Cash In vs Udhaar (Last 7 Days)',
    tapHint: 'Tap any day below to inspect exact amounts',
    mixTitle: 'Where Your Money Is',
    cashLabel: 'Cash in Hand',
    cashDesc: 'Direct cash received',
    upiLabel: 'UPI / Bank',
    upiDesc: 'Online & settled udhaar',
    pendingUdhaarLabel: 'Udhaar to Collect',
    pendingDesc: 'Still pending from customers',
    topItemsTitle: 'Most Sold Items',
    topCustomersTitle: 'Regular Customers',
    entries: 'bills',
    qtySold: 'pcs sold',
    paidTag: 'Paid',
    pendingTag: 'Pending',
    noData: 'Speak a bill using the Mic above to see your shop report.',
    langToggle: 'हिन्दी में देखें',
  },
  hi: {
    title: 'दुकान का हिसाब-किताब',
    subtitle: 'पिछले 7 दिन का सरल ब्यौरा',
    totalVolume: '7 दिन का कुल काम',
    collected: 'पैसा आया (Cash + UPI)',
    udhaar: 'उधार दिया',
    dailyChartTitle: 'रोज़ की कमाई बनाम उधार (पिछले 7 दिन)',
    tapHint: 'नीचे किसी भी दिन पर दबाकर पूरा हिसाब देखें',
    mixTitle: 'पैसे का पूरा बंटवारा',
    cashLabel: 'गल्ले में नकद (Cash)',
    cashDesc: 'सीधा हाथ में आया पैसा',
    upiLabel: 'बैंक / UPI खाता',
    upiDesc: 'ऑनलाइन और जमा उधार',
    pendingUdhaarLabel: 'ग्राहकों पर बाकी उधार',
    pendingDesc: 'जो अभी लेना बाकी है',
    topItemsTitle: 'सबसे ज़्यादा बिका सामान',
    topCustomersTitle: 'प्रमुख ग्राहक',
    entries: 'बिल',
    qtySold: 'पीस बिके',
    paidTag: 'जमा',
    pendingTag: 'बाकी',
    noData: 'रिपोर्ट देखने के लिए ऊपर माइक दबाकर एक बिल बोलें।',
    langToggle: 'View in English',
  },
};

export function AnalyticsPanel({
  transactions,
  todayIst,
  highlighted = false,
}: AnalyticsPanelProps) {
  const [expanded, setExpanded] = useState(true);
  const [lang, setLang] = useState<AnalyticsLang>('en');
  const [selectedDay, setSelectedDay] = useState<string>(todayIst);

  const t = COPY[lang];

  const analytics = useMemo(() => {
    const activeTxns = transactions.filter((tx) => tx.status !== 'UNDONE');

    const dayDates = Array.from({ length: 7 }, (_, i) =>
      addDaysIst(todayIst, i - 6),
    );
    const dayMap = new Map<
      string,
      {
        iso: string;
        shortLabel: string;
        collected: number;
        udhaar: number;
        count: number;
      }
    >();

    for (const iso of dayDates) {
      dayMap.set(iso, {
        iso,
        shortLabel:
          iso === todayIst
            ? lang === 'hi'
              ? 'आज'
              : 'Today'
            : formatShortIsoDate(iso),
        collected: 0,
        udhaar: 0,
        count: 0,
      });
    }

    let cashTotal = 0;
    let upiTotal = 0;
    let activeUdhaarTotal = 0;
    let totalCollected7d = 0;
    let totalUdhaar7d = 0;

    const itemStats = new Map<
      string,
      { name: string; qty: number; revenue: number; count: number }
    >();
    const customerStats = new Map<
      string,
      { name: string; totalPaid: number; pendingUdhaar: number; txCount: number }
    >();

    for (const tx of activeTxns) {
      if (tx.type === 'SALE_CASH') cashTotal += tx.totalAmount;
      if (tx.type === 'SALE_UPI' || tx.type === 'UDHAAR_SETTLED') {
        upiTotal += tx.totalAmount;
      }
      if (tx.type === 'UDHAAR_GIVEN' && tx.status === 'ACTIVE') {
        activeUdhaarTotal += tx.totalAmount;
      }

      const bucket = dayMap.get(tx.businessDate);
      if (bucket) {
        bucket.count += 1;
        if (tx.type === 'UDHAAR_GIVEN') {
          bucket.udhaar += tx.totalAmount;
          totalUdhaar7d += tx.totalAmount;
        } else {
          bucket.collected += tx.totalAmount;
          totalCollected7d += tx.totalAmount;
        }
      }

      if (tx.type !== 'UDHAAR_SETTLED' && tx.items.length > 0) {
        const sharePerItem = tx.totalAmount / tx.items.length;
        for (const item of tx.items) {
          const cleanName = item.name.trim();
          if (!cleanName) continue;
          const key = cleanName.toLowerCase();
          const prev = itemStats.get(key) ?? {
            name: cleanName,
            qty: 0,
            revenue: 0,
            count: 0,
          };
          prev.qty += item.qty && item.qty > 0 ? item.qty : 1;
          prev.revenue += Math.round(sharePerItem);
          prev.count += 1;
          itemStats.set(key, prev);
        }
      }

      const custKey = (tx.customerId || tx.customerName).toLowerCase();
      const prevCust = customerStats.get(custKey) ?? {
        name: tx.customerName,
        totalPaid: 0,
        pendingUdhaar: 0,
        txCount: 0,
      };
      prevCust.txCount += 1;
      if (tx.type === 'UDHAAR_GIVEN') {
        if (tx.status === 'ACTIVE') {
          prevCust.pendingUdhaar += tx.totalAmount;
        }
      } else {
        prevCust.totalPaid += tx.totalAmount;
      }
      customerStats.set(custKey, prevCust);
    }

    const days = Array.from(dayMap.values());
    const maxDayValue = Math.max(
      100,
      ...days.map((d) => Math.max(d.collected, d.udhaar)),
    );

    const rawMixTotal = cashTotal + upiTotal + activeUdhaarTotal;
    const mixDenom = Math.max(1, rawMixTotal);
    const cashPct = Math.round((cashTotal / mixDenom) * 100);
    const upiPct = Math.round((upiTotal / mixDenom) * 100);
    const udhaarPct = Math.max(0, 100 - cashPct - upiPct);

    const topItems = Array.from(itemStats.values())
      .sort((a, b) => b.revenue - a.revenue || b.qty - a.qty)
      .slice(0, 5);
    const maxItemRevenue = Math.max(1, topItems[0]?.revenue ?? 1);

    const topCustomers = Array.from(customerStats.values())
      .sort(
        (a, b) =>
          b.totalPaid + b.pendingUdhaar - (a.totalPaid + a.pendingUdhaar),
      )
      .slice(0, 5);

    return {
      days,
      maxDayValue,
      totalBusiness7d: totalCollected7d + totalUdhaar7d,
      totalCollected7d,
      totalUdhaar7d,
      cashTotal,
      upiTotal,
      activeUdhaarTotal,
      mixTotal: rawMixTotal,
      cashPct,
      upiPct,
      udhaarPct,
      topItems,
      maxItemRevenue,
      topCustomers,
      hasData: activeTxns.length > 0,
    };
  }, [lang, todayIst, transactions]);

  const activeDay =
    analytics.days.find((d) => d.iso === selectedDay) ??
    analytics.days[analytics.days.length - 1];

  return (
    <section
      aria-label={t.title}
      className={`rounded-3xl border-2 bg-white shadow-xs transition-all dark:bg-slate-900 ${
        highlighted
          ? 'border-orange-500 ring-2 ring-orange-200 dark:ring-orange-500/30'
          : 'border-slate-300 dark:border-slate-800'
      }`}
    >
      {/* Header */}
      <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-3.5 text-left"
        >
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-400 sm:h-12 sm:w-12">
            <BarChart3 className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white sm:text-lg">
              {t.title}
            </h2>
            <p className="mt-0.5 text-xs font-bold text-slate-600 dark:text-slate-400 sm:text-sm">
              {t.subtitle} · {t.totalVolume}:{' '}
              <span className="font-extrabold text-slate-900 dark:text-white">
                {formatInr(analytics.totalBusiness7d)}
              </span>
            </p>
          </div>
        </button>

        <div className="flex shrink-0 items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setLang((prev) => (prev === 'en' ? 'hi' : 'en'))}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border-2 border-slate-300 bg-slate-50 px-3.5 text-xs font-extrabold text-slate-800 transition hover:bg-slate-100 active:scale-95 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 sm:text-sm"
          >
            <Languages className="h-4 w-4 text-orange-600 dark:text-orange-400" />
            <span>{t.langToggle}</span>
          </button>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-label={expanded ? 'Collapse analytics' : 'Expand analytics'}
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl border-2 border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {expanded ? (
              <ChevronUp className="h-5 w-5" />
            ) : (
              <ChevronDown className="h-5 w-5" />
            )}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="space-y-6 border-t border-slate-200 p-4 dark:border-slate-800 sm:p-6">
          {!analytics.hasData ? (
            <p className="py-6 text-center text-sm font-bold text-slate-500 dark:text-slate-400">
              {t.noData}
            </p>
          ) : (
            <>
              {/* 1. WIDE-BAR 7-DAY COMPARISON CHART */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white sm:text-base">
                      <TrendingUp className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                      <span>{t.dailyChartTitle}</span>
                    </div>
                    <p className="mt-0.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {t.tapHint}
                    </p>
                  </div>

                  {/* Bold Swatch Legend */}
                  <div className="flex flex-wrap items-center gap-3 text-xs font-extrabold sm:text-sm">
                    <span className="inline-flex items-center gap-2 rounded-lg bg-emerald-100 px-3 py-1.5 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-300">
                      <span className="h-3.5 w-3.5 rounded bg-emerald-600 dark:bg-emerald-400" />
                      {t.collected}
                    </span>
                    <span className="inline-flex items-center gap-2 rounded-lg bg-amber-100 px-3 py-1.5 text-amber-900 dark:bg-amber-500/20 dark:text-amber-300">
                      <span className="h-3.5 w-3.5 rounded bg-amber-500" />
                      {t.udhaar}
                    </span>
                  </div>
                </div>

                {/* Big Spotlight Summary for Selected Day */}
                {activeDay && (
                  <div className="mt-4 grid grid-cols-1 gap-2.5 rounded-2xl border-2 border-orange-200 bg-white p-3.5 dark:border-orange-500/35 dark:bg-slate-900 sm:grid-cols-3 sm:items-center sm:p-4">
                    <div>
                      <div className="text-xs font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                        Selected Day
                      </div>
                      <div className="text-lg font-extrabold text-slate-900 dark:text-white">
                        {activeDay.shortLabel} · {activeDay.count} {t.entries}
                      </div>
                    </div>
                    <div className="rounded-xl bg-emerald-50 px-3.5 py-2 dark:bg-emerald-500/15">
                      <div className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                        {t.collected}
                      </div>
                      <div className="text-xl font-extrabold text-emerald-900 tabular-nums dark:text-emerald-200">
                        {formatInr(activeDay.collected)}
                      </div>
                    </div>
                    <div className="rounded-xl bg-amber-50 px-3.5 py-2 dark:bg-amber-500/15">
                      <div className="text-xs font-bold text-amber-900 dark:text-amber-300">
                        {t.udhaar}
                      </div>
                      <div className="text-xl font-extrabold text-amber-900 tabular-nums dark:text-amber-200">
                        {formatInr(activeDay.udhaar)}
                      </div>
                    </div>
                  </div>
                )}

                {/* Wide, Thick Vertical Pillar Columns with Direct Rupee Labels */}
                <div className="mt-5 overflow-x-auto pb-1">
                  <div className="grid min-w-[440px] grid-cols-7 gap-2 sm:min-w-[490px] sm:gap-2.5">
                    {analytics.days.map((day) => {
                      const isSelected = day.iso === activeDay?.iso;
                      const collectedPct =
                        day.collected > 0
                          ? Math.max(
                              16,
                              Math.round(
                                (day.collected / analytics.maxDayValue) * 100,
                              ),
                            )
                          : 0;
                      const udhaarPct =
                        day.udhaar > 0
                          ? Math.max(
                              16,
                              Math.round(
                                (day.udhaar / analytics.maxDayValue) * 100,
                              ),
                            )
                          : 0;

                      return (
                        <button
                          key={day.iso}
                          type="button"
                          onClick={() => setSelectedDay(day.iso)}
                          className={`flex flex-col items-center rounded-2xl border-2 px-1 pt-3 pb-2.5 transition sm:px-1.5 ${
                            isSelected
                              ? 'border-orange-500 bg-white shadow-sm dark:border-orange-500 dark:bg-slate-900'
                              : 'border-slate-200/80 bg-white/70 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/50 dark:hover:border-slate-700'
                          }`}
                        >
                          {/* Bar Stage */}
                          <div className="flex h-36 w-full items-end justify-center gap-1.5 sm:h-40 sm:gap-2">
                            {/* Wide Money-In Pillar */}
                            <div className="flex h-full flex-col items-center justify-end">
                              <span className="mb-1 text-[10px] font-extrabold text-emerald-800 tabular-nums dark:text-emerald-300 sm:text-[11px]">
                                {day.collected > 0
                                  ? formatCompactInr(day.collected)
                                  : '—'}
                              </span>
                              <div
                                className={`w-5 rounded-t-xl transition-all sm:w-6 xl:w-7 ${
                                  day.collected > 0
                                    ? 'bg-emerald-600 shadow-xs dark:bg-emerald-500'
                                    : 'h-2 bg-slate-200 dark:bg-slate-700'
                                }`}
                                style={
                                  day.collected > 0
                                    ? { height: `${Math.min(82, collectedPct * 0.82)}%` }
                                    : undefined
                                }
                              />
                            </div>

                            {/* Wide Udhaar Pillar */}
                            <div className="flex h-full flex-col items-center justify-end">
                              <span className="mb-1 text-[10px] font-extrabold text-amber-800 tabular-nums dark:text-amber-300 sm:text-[11px]">
                                {day.udhaar > 0
                                  ? formatCompactInr(day.udhaar)
                                  : '—'}
                              </span>
                              <div
                                className={`w-5 rounded-t-xl transition-all sm:w-6 xl:w-7 ${
                                  day.udhaar > 0
                                    ? 'bg-amber-500 shadow-xs'
                                    : 'h-2 bg-slate-200 dark:bg-slate-700/60'
                                }`}
                                style={
                                  day.udhaar > 0
                                    ? { height: `${Math.min(82, udhaarPct * 0.82)}%` }
                                    : undefined
                                }
                              />
                            </div>
                          </div>

                          {/* Day Label */}
                          <div
                            className={`mt-2.5 w-full rounded-lg py-1 text-center text-[11px] font-extrabold sm:text-xs ${
                              isSelected
                                ? 'bg-orange-100 text-orange-900 dark:bg-orange-500/20 dark:text-orange-300'
                                : 'text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {day.shortLabel}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 2. THICK PROPORTIONAL MONEY SPLIT METER (Replaces skinny Donut) */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white sm:text-base">
                    <Wallet className="h-5 w-5 text-sky-600 dark:text-sky-400" />
                    <span>{t.mixTitle}</span>
                  </div>
                  <span className="text-sm font-extrabold text-slate-800 tabular-nums dark:text-slate-200">
                    Total: {formatInr(analytics.mixTotal)}
                  </span>
                </div>

                {/* Tall 44px Thick Segmented Bar */}
                <div className="mt-4 flex h-11 w-full overflow-hidden rounded-2xl border border-slate-300 bg-slate-200 dark:border-slate-700 dark:bg-slate-800">
                  {analytics.cashPct > 0 && (
                    <div
                      style={{ width: `${analytics.cashPct}%` }}
                      className="flex items-center justify-center bg-emerald-600 text-xs font-extrabold text-white dark:bg-emerald-500 sm:text-sm"
                    >
                      {analytics.cashPct >= 14 ? `${analytics.cashPct}%` : ''}
                    </div>
                  )}
                  {analytics.upiPct > 0 && (
                    <div
                      style={{ width: `${analytics.upiPct}%` }}
                      className="flex items-center justify-center bg-sky-600 text-xs font-extrabold text-white dark:bg-sky-500 sm:text-sm"
                    >
                      {analytics.upiPct >= 14 ? `${analytics.upiPct}%` : ''}
                    </div>
                  )}
                  {analytics.udhaarPct > 0 && (
                    <div
                      style={{ width: `${analytics.udhaarPct}%` }}
                      className="flex items-center justify-center bg-amber-500 text-xs font-extrabold text-slate-950 sm:text-sm"
                    >
                      {analytics.udhaarPct >= 14 ? `${analytics.udhaarPct}%` : ''}
                    </div>
                  )}
                </div>

                {/* 3 Large Plain-Language Breakdown Cards */}
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-2xl border-2 border-emerald-300 bg-white p-3.5 dark:border-emerald-500/35 dark:bg-slate-900">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-sm font-extrabold text-emerald-900 dark:text-emerald-300">
                        <span className="h-3.5 w-3.5 rounded-full bg-emerald-600" />
                        {t.cashLabel}
                      </span>
                      <span className="rounded-lg bg-emerald-100 px-2 py-0.5 text-xs font-extrabold text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-300">
                        {analytics.cashPct}%
                      </span>
                    </div>
                    <div className="mt-2 text-2xl font-extrabold text-slate-900 tabular-nums dark:text-white">
                      {formatInr(analytics.cashTotal)}
                    </div>
                    <div className="mt-0.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {t.cashDesc}
                    </div>
                  </div>

                  <div className="rounded-2xl border-2 border-sky-300 bg-white p-3.5 dark:border-sky-500/35 dark:bg-slate-900">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-sm font-extrabold text-sky-900 dark:text-sky-300">
                        <span className="h-3.5 w-3.5 rounded-full bg-sky-600" />
                        {t.upiLabel}
                      </span>
                      <span className="rounded-lg bg-sky-100 px-2 py-0.5 text-xs font-extrabold text-sky-900 dark:bg-sky-500/20 dark:text-sky-300">
                        {analytics.upiPct}%
                      </span>
                    </div>
                    <div className="mt-2 text-2xl font-extrabold text-slate-900 tabular-nums dark:text-white">
                      {formatInr(analytics.upiTotal)}
                    </div>
                    <div className="mt-0.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {t.upiDesc}
                    </div>
                  </div>

                  <div className="rounded-2xl border-2 border-amber-300 bg-white p-3.5 dark:border-amber-500/35 dark:bg-slate-900">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-sm font-extrabold text-amber-900 dark:text-amber-300">
                        <span className="h-3.5 w-3.5 rounded-full bg-amber-500" />
                        {t.pendingUdhaarLabel}
                      </span>
                      <span className="rounded-lg bg-amber-100 px-2 py-0.5 text-xs font-extrabold text-amber-900 dark:bg-amber-500/20 dark:text-amber-300">
                        {analytics.udhaarPct}%
                      </span>
                    </div>
                    <div className="mt-2 text-2xl font-extrabold text-amber-900 tabular-nums dark:text-amber-300">
                      {formatInr(analytics.activeUdhaarTotal)}
                    </div>
                    <div className="mt-0.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {t.pendingDesc}
                    </div>
                  </div>
                </div>
              </div>

              {/* 3. THICK WIDE HORIZONTAL BARS FOR TOP ITEMS + LARGE CUSTOMER CARDS */}
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                {/* Top Items Sold (36px tall thick blocks!) */}
                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40 sm:p-5">
                  <div className="mb-3.5 flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white sm:text-base">
                    <Package className="h-5 w-5 text-orange-600 dark:text-orange-400" />
                    <span>{t.topItemsTitle}</span>
                  </div>
                  <div className="space-y-3.5">
                    {analytics.topItems.map((item, idx) => {
                      const widthPct = Math.max(
                        24,
                        Math.round((item.revenue / analytics.maxItemRevenue) * 100),
                      );
                      return (
                        <div
                          key={item.name}
                          className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-700/80 dark:bg-slate-900"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-sm font-extrabold text-slate-900 dark:text-white sm:text-base">
                              #{idx + 1} {item.name}
                            </span>
                            <span className="shrink-0 text-sm font-extrabold text-slate-900 tabular-nums dark:text-white">
                              {formatInr(item.revenue)}
                            </span>
                          </div>
                          {/* Thick 32px Wide Block Bar */}
                          <div className="mt-2 h-8 w-full overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-800">
                            <div
                              className="flex h-full items-center rounded-xl bg-gradient-to-r from-orange-600 to-amber-500 px-3 text-xs font-extrabold text-white shadow-2xs"
                              style={{ width: `${widthPct}%` }}
                            >
                              <span className="truncate">
                                {item.qty} {t.qtySold}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Top Customers */}
                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40 sm:p-5">
                  <div className="mb-3.5 flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white sm:text-base">
                    <Users className="h-5 w-5 text-sky-600 dark:text-sky-400" />
                    <span>{t.topCustomersTitle}</span>
                  </div>
                  <div className="space-y-3">
                    {analytics.topCustomers.map((cust) => (
                      <div
                        key={cust.name}
                        className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-700/80 dark:bg-slate-900"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-base font-extrabold text-slate-900 dark:text-white">
                            {cust.name}
                          </div>
                          <div className="text-xs font-bold text-slate-500 dark:text-slate-400 sm:text-sm">
                            {cust.txCount} {t.entries}
                          </div>
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <div className="text-base font-extrabold text-emerald-700 dark:text-emerald-400">
                            {t.paidTag}: {formatInr(cust.totalPaid)}
                          </div>
                          {cust.pendingUdhaar > 0 && (
                            <div className="mt-0.5 inline-block rounded-lg bg-amber-100 px-2 py-0.5 text-xs font-extrabold text-amber-900 dark:bg-amber-500/20 dark:text-amber-300">
                              {t.pendingTag}: {formatInr(cust.pendingUdhaar)}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
