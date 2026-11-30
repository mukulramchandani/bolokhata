import {
  BarChart3,
  ChevronDown,
  ChevronUp,
  Languages,
  Package,
  TrendingUp,
  Users,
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

const COPY: Record<
  AnalyticsLang,
  {
    title: string;
    subtitle: string;
    totalVolume: string;
    collected: string;
    udhaar: string;
    dailyChartTitle: string;
    mixTitle: string;
    cashLabel: string;
    upiLabel: string;
    pendingUdhaarLabel: string;
    topItemsTitle: string;
    topCustomersTitle: string;
    entries: string;
    qtySold: string;
    pendingTag: string;
    noData: string;
    todayTag: string;
    langToggle: string;
  }
> = {
  en: {
    title: 'Sales & Khata Analytics',
    subtitle: '7-day revenue, collections & items sold',
    totalVolume: '7-Day Business',
    collected: 'Cash + UPI Collected',
    udhaar: 'Udhaar Given',
    dailyChartTitle: 'Daily Sales vs Udhaar (Last 7 Days)',
    mixTitle: 'Payment Mode Split',
    cashLabel: 'Cash Sales',
    upiLabel: 'UPI / Settled',
    pendingUdhaarLabel: 'Active Udhaar',
    topItemsTitle: 'Top Items Sold',
    topCustomersTitle: 'Top Customers',
    entries: 'entries',
    qtySold: 'units sold',
    pendingTag: 'Due',
    noData: 'Log entries by voice or + Add Entry to see live charts.',
    todayTag: 'Today',
    langToggle: 'HI · हिन्दी',
  },
  hi: {
    title: 'बिक्री और खाता एनालिटिक्स',
    subtitle: '7 दिन की कुल बिक्री, वसूली और सामान का हिसाब',
    totalVolume: '7 दिन का कुल व्यापार',
    collected: 'Cash + UPI वसूली',
    udhaar: 'दिया गया उधार',
    dailyChartTitle: 'रोज़ाना बिक्री बनाम उधार (पिछले 7 दिन)',
    mixTitle: 'पेमेंट का हिस्सा',
    cashLabel: 'नकद (Cash)',
    upiLabel: 'UPI व जमा उधार',
    pendingUdhaarLabel: 'बाकी उधार',
    topItemsTitle: 'सबसे ज़्यादा बिका सामान',
    topCustomersTitle: 'प्रमुख ग्राहक',
    entries: 'एंट्री',
    qtySold: 'पीस बिके',
    pendingTag: 'बाकी',
    noData: 'लाइव ग्राफ देखने के लिए बोलकर या + Add Entry से एंट्री जोड़ें।',
    todayTag: 'आज',
    langToggle: 'English',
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
          iso === todayIst ? (lang === 'hi' ? 'आज' : 'Today') : formatShortIsoDate(iso),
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

    const mixTotal = Math.max(1, cashTotal + upiTotal + activeUdhaarTotal);
    const cashPct = Math.round((cashTotal / mixTotal) * 100);
    const upiPct = Math.round((upiTotal / mixTotal) * 100);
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
      mixTotal: cashTotal + upiTotal + activeUdhaarTotal,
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

  const C = 238.76;
  const cashDash = (analytics.cashPct / 100) * C;
  const upiDash = (analytics.upiPct / 100) * C;
  const udhaarDash = Math.max(0, C - cashDash - upiDash);

  return (
    <section
      aria-label={t.title}
      className={`rounded-2xl border-[1.5px] bg-white shadow-xs transition-all dark:bg-slate-900 ${
        highlighted
          ? 'border-orange-500 ring-2 ring-orange-200 dark:ring-orange-500/30'
          : 'border-slate-300 dark:border-slate-800'
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
        >
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-400">
            <BarChart3 className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-extrabold text-slate-900 dark:text-white">
              {t.title}
            </h2>
            <p className="mt-0.5 truncate text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {t.subtitle} · {t.totalVolume}:{' '}
              <span className="font-extrabold text-slate-800 dark:text-slate-200">
                {formatInr(analytics.totalBusiness7d)}
              </span>
            </p>
          </div>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setLang((prev) => (prev === 'en' ? 'hi' : 'en'))}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-extrabold text-slate-700 transition hover:bg-slate-100 active:scale-95 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Languages className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />
            <span>{t.langToggle}</span>
          </button>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-label={expanded ? 'Collapse analytics' : 'Expand analytics'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
          >
            {expanded ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="space-y-5 border-t border-slate-200 p-4 dark:border-slate-800 sm:p-5">
          {!analytics.hasData ? (
            <p className="py-5 text-center text-xs font-semibold text-slate-500 dark:text-slate-400">
              {t.noData}
            </p>
          ) : (
            <>
              {/* Top Row: 7-Day Bar Chart + Donut Payment Split */}
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                {/* 7-Day Sales vs Udhaar SVG Chart */}
                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/45 xl:col-span-7">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800 dark:text-slate-100">
                      <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      <span>{t.dailyChartTitle}</span>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] font-bold">
                      <span className="inline-flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300">
                        <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
                        {t.collected}
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
                        <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" />
                        {t.udhaar}
                      </span>
                    </div>
                  </div>

                  {/* Interactive Selected Day Summary */}
                  {activeDay && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-[11px] font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-300">
                      <span className="text-slate-900 dark:text-white">
                        {activeDay.shortLabel} ({activeDay.count} {t.entries})
                      </span>
                      <div className="flex items-center gap-3 tabular-nums">
                        <span className="text-emerald-700 dark:text-emerald-400">
                          +{formatInr(activeDay.collected)}
                        </span>
                        <span className="text-amber-700 dark:text-amber-400">
                          {t.pendingTag}: {formatInr(activeDay.udhaar)}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* SVG Grouped Bars */}
                  <div className="mt-3">
                    <svg
                      viewBox="0 0 420 145"
                      className="h-38 w-full overflow-visible"
                      role="img"
                      aria-label={t.dailyChartTitle}
                    >
                      {[0, 0.5, 1].map((ratio) => {
                        const y = 112 - ratio * 96;
                        return (
                          <line
                            key={ratio}
                            x1={8}
                            x2={412}
                            y1={y}
                            y2={y}
                            className="stroke-slate-200 dark:stroke-slate-700/70"
                            strokeDasharray="3 3"
                          />
                        );
                      })}

                      {analytics.days.map((day, idx) => {
                        const slotWidth = 404 / 7;
                        const xCenter = 8 + slotWidth * idx + slotWidth / 2;
                        const barWidth = 14;
                        const collectedH = Math.max(
                          day.collected > 0 ? 5 : 2,
                          Math.round(
                            (day.collected / analytics.maxDayValue) * 94,
                          ),
                        );
                        const udhaarH = Math.max(
                          day.udhaar > 0 ? 5 : 2,
                          Math.round((day.udhaar / analytics.maxDayValue) * 94),
                        );
                        const isSelected = day.iso === activeDay?.iso;

                        return (
                          <g
                            key={day.iso}
                            onClick={() => setSelectedDay(day.iso)}
                            className="cursor-pointer"
                          >
                            <rect
                              x={xCenter - slotWidth / 2 + 2}
                              y={6}
                              width={slotWidth - 4}
                              height={132}
                              rx={8}
                              className={
                                isSelected
                                  ? 'fill-orange-50 stroke-orange-300 dark:fill-orange-500/10 dark:stroke-orange-500/40'
                                  : 'fill-transparent stroke-transparent'
                              }
                            />
                            <rect
                              x={xCenter - barWidth - 1.5}
                              y={112 - collectedH}
                              width={barWidth}
                              height={collectedH}
                              rx={4}
                              className={
                                day.collected > 0
                                  ? 'fill-emerald-500'
                                  : 'fill-slate-300 dark:fill-slate-700'
                              }
                            />
                            <rect
                              x={xCenter + 1.5}
                              y={112 - udhaarH}
                              width={barWidth}
                              height={udhaarH}
                              rx={4}
                              className={
                                day.udhaar > 0
                                  ? 'fill-amber-500'
                                  : 'fill-slate-200 dark:fill-slate-700/50'
                              }
                            />
                            <text
                              x={xCenter}
                              y={131}
                              textAnchor="middle"
                              className={`text-[10px] font-bold ${
                                isSelected
                                  ? 'fill-orange-700 dark:fill-orange-400'
                                  : 'fill-slate-500 dark:fill-slate-400'
                              }`}
                            >
                              {day.shortLabel}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                </div>

                {/* Payment Mode Donut Breakdown */}
                <div className="flex flex-col justify-center gap-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/45 xl:col-span-5">
                  <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                    {t.mixTitle}
                  </div>

                  <div className="flex flex-col items-center gap-4 sm:flex-row">
                    <div className="relative h-24 w-24 shrink-0">
                      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
                        <circle
                          cx="50"
                          cy="50"
                          r="38"
                          fill="none"
                          className="stroke-slate-200 dark:stroke-slate-700"
                          strokeWidth="12"
                        />
                        <circle
                          cx="50"
                          cy="50"
                          r="38"
                          fill="none"
                          stroke="#10B981"
                          strokeWidth="12"
                          strokeDasharray={`${cashDash} ${C}`}
                          strokeDashoffset={0}
                        />
                        <circle
                          cx="50"
                          cy="50"
                          r="38"
                          fill="none"
                          stroke="#0EA5E9"
                          strokeWidth="12"
                          strokeDasharray={`${upiDash} ${C}`}
                          strokeDashoffset={-cashDash}
                        />
                        <circle
                          cx="50"
                          cy="50"
                          r="38"
                          fill="none"
                          stroke="#F59E0B"
                          strokeWidth="12"
                          strokeDasharray={`${udhaarDash} ${C}`}
                          strokeDashoffset={-(cashDash + upiDash)}
                        />
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                        <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                          Total
                        </span>
                        <span className="text-xs font-extrabold text-slate-900 tabular-nums dark:text-white">
                          {formatInr(analytics.mixTotal)}
                        </span>
                      </div>
                    </div>

                    <div className="min-w-0 flex-1 space-y-2.5 text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 truncate font-bold text-slate-700 dark:text-slate-300">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500" />
                          <span className="truncate">{t.cashLabel}</span>
                        </span>
                        <span className="shrink-0 whitespace-nowrap font-extrabold text-slate-900 tabular-nums dark:text-slate-100">
                          {formatInr(analytics.cashTotal)} ({analytics.cashPct}%)
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 truncate font-bold text-slate-700 dark:text-slate-300">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-sky-500" />
                          <span className="truncate">{t.upiLabel}</span>
                        </span>
                        <span className="shrink-0 whitespace-nowrap font-extrabold text-slate-900 tabular-nums dark:text-slate-100">
                          {formatInr(analytics.upiTotal)} ({analytics.upiPct}%)
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 truncate font-bold text-slate-700 dark:text-slate-300">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-amber-500" />
                          <span className="truncate">{t.pendingUdhaarLabel}</span>
                        </span>
                        <span className="shrink-0 whitespace-nowrap font-extrabold text-amber-800 tabular-nums dark:text-amber-300">
                          {formatInr(analytics.activeUdhaarTotal)} ({analytics.udhaarPct}%)
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Bottom Row: Top Items Sold + Top Customers */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {/* Top Items Sold */}
                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/45">
                  <div className="mb-3 flex items-center gap-1.5 text-xs font-extrabold text-slate-800 dark:text-slate-100">
                    <Package className="h-4 w-4 text-orange-600 dark:text-orange-400" />
                    <span>{t.topItemsTitle}</span>
                  </div>
                  <div className="space-y-2.5">
                    {analytics.topItems.map((item) => {
                      const widthPct = Math.max(
                        12,
                        Math.round((item.revenue / analytics.maxItemRevenue) * 100),
                      );
                      return (
                        <div key={item.name} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="truncate font-bold text-slate-800 dark:text-slate-200">
                              {item.name}
                            </span>
                            <span className="shrink-0 font-bold text-slate-600 tabular-nums dark:text-slate-400">
                              {item.qty} {t.qtySold} ·{' '}
                              <span className="text-slate-900 dark:text-white">
                                {formatInr(item.revenue)}
                              </span>
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-orange-500 to-amber-500"
                              style={{ width: `${widthPct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Top Customers */}
                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/45">
                  <div className="mb-3 flex items-center gap-1.5 text-xs font-extrabold text-slate-800 dark:text-slate-100">
                    <Users className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                    <span>{t.topCustomersTitle}</span>
                  </div>
                  <div className="space-y-2">
                    {analytics.topCustomers.map((cust) => (
                      <div
                        key={cust.name}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs dark:border-slate-700/80 dark:bg-slate-900/90"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-extrabold text-slate-900 dark:text-slate-100">
                            {cust.name}
                          </div>
                          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            {cust.txCount} {t.entries}
                          </div>
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <div className="font-extrabold text-emerald-700 dark:text-emerald-400">
                            {formatInr(cust.totalPaid)}
                          </div>
                          {cust.pendingUdhaar > 0 && (
                            <div className="text-[11px] font-bold text-amber-700 dark:text-amber-400">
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
