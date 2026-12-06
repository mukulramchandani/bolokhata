// src/client/components/analytics/StoreAnalyticsView.tsx
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  FileSpreadsheet,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import { BoloKhataMicEmblem } from '../layout/BoloKhataLogo';
import type {
  AnalyticsRange,
  CaExportPackDto,
  ItemAnalyticsLens,
  ItemVelocityMetricDto,
  PartiesAgingAnalyticsDto,
  ReorderDraftGroupDto,
  StoreAnalyticsOverviewDto,
} from '@shared/contracts';
import { formatInr } from '@shared/currency';
import { getCurrentIstDate } from '@shared/istDate';
import { usePlatform } from '../../adapters/PlatformProvider';
import { useVoiceCapture } from '../../hooks/useVoiceCapture';
import { apiFetchJson, appStore, useAppState } from '../../state/appStore';
import { ItemVelocityCard } from './ItemVelocityCard';
import { QuickCostModal, type QuickCostTarget } from './QuickCostModal';
import { SalesAndMarginCards } from './SalesAndMarginCards';
import { ServiceJobsAnalyticsCard } from './ServiceJobsAnalyticsCard';
import { SupplierReorderSheet } from './SupplierReorderSheet';
import { UdhaarAgingCard } from './UdhaarAgingCard';
import { VoiceTurnStatusStrip } from '../voice/VoiceTurnStatusStrip';

const RANGE_OPTIONS: Array<{ id: AnalyticsRange; label: string }> = [
  { id: 'TODAY', label: 'Aaj' },
  { id: '7D', label: '7 Din' },
  { id: '30D', label: '30 Din' },
  { id: 'MONTH', label: 'Mahina' },
];

function extractArrayPayload<T>(payload: unknown, nestedKey: string): T[] {
  if (Array.isArray(payload)) return payload as T[];
  if (payload && typeof payload === 'object') {
    const nested = (payload as Record<string, unknown>)[nestedKey];
    if (Array.isArray(nested)) return nested as T[];
  }
  return [];
}

export const StoreAnalyticsView: React.FC = () => {
  const { localStore, printBridge } = usePlatform();
  const {
    shop,
    analyticsRange,
    analyticsFocus,
    todayTransactions,
    inventoryItems,
  } = useAppState();
  const { triggerTapVoice, orbState } = useVoiceCapture();

  const [selectedMonth, setSelectedMonth] = useState<string>(() => getCurrentIstDate().slice(0, 7));
  const [lens, setLens] = useState<ItemAnalyticsLens>('FAST_QTY');
  const [overview, setOverview] = useState<StoreAnalyticsOverviewDto | null>(null);
  const [items, setItems] = useState<ItemVelocityMetricDto[]>([]);
  const [aging, setAging] = useState<PartiesAgingAnalyticsDto | null>(null);
  const [reorderGroups, setReorderGroups] = useState<ReorderDraftGroupDto[]>([]);

  const [loadingOverview, setLoadingOverview] = useState(true);
  const [loadingItems, setLoadingItems] = useState(true);
  const [loadingReorder, setLoadingReorder] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  const [quickCostTarget, setQuickCostTarget] = useState<QuickCostTarget | null>(null);
  const [showReorderSheet, setShowReorderSheet] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const itemsSectionRef = useRef<HTMLDivElement>(null);
  const agingSectionRef = useRef<HTMLDivElement>(null);
  const jobsSectionRef = useRef<HTMLDivElement>(null);

  const openReorderSheet = useCallback(() => {
    setShowReorderSheet(true);
    setLoadingReorder(true);
    void apiFetchJson<ReorderDraftGroupDto[] | { groups?: ReorderDraftGroupDto[] }>(
      '/api/analytics/reorder-draft?coverDaysTarget=14',
    )
      .then((res) => {
        if (res.ok && res.data) {
          setReorderGroups(extractArrayPayload<ReorderDraftGroupDto>(res.data, 'groups'));
        }
      })
      .catch(() => {
        // Keep previously loaded or empty reorder groups cleanly without unhandled rejection
      })
      .finally(() => setLoadingReorder(false));
  }, []);

  // Pre-fetch reorder draft summary silently when viewing insights for Bento 4 dock
  useEffect(() => {
    let cancelled = false;
    void apiFetchJson<ReorderDraftGroupDto[] | { groups?: ReorderDraftGroupDto[] }>(
      '/api/analytics/reorder-draft?coverDaysTarget=14',
    )
      .then((res) => {
        if (!cancelled && res.ok && res.data) {
          setReorderGroups(extractArrayPayload<ReorderDraftGroupDto>(res.data, 'groups'));
        }
      })
      .catch(() => {
        // Silent background pre-fetch fallback
      });
    return () => {
      cancelled = true;
    };
  }, [refreshTick]);

  // Honor deep-link focus passed from Voice AI
  useEffect(() => {
    if (!analyticsFocus) return;
    if (analyticsFocus === 'SLOW_DEAD_STOCK') {
      setLens('SLOW_DEAD');
      setTimeout(() => itemsSectionRef.current?.scrollIntoView({ behavior: 'smooth' }), 150);
    } else if (analyticsFocus === 'TOP_SELLERS') {
      setLens('FAST_REVENUE');
      setTimeout(() => itemsSectionRef.current?.scrollIntoView({ behavior: 'smooth' }), 150);
    } else if (analyticsFocus === 'REORDER_NEEDED') {
      openReorderSheet();
    } else if (analyticsFocus === 'AGING_UDHAAR') {
      setTimeout(() => agingSectionRef.current?.scrollIntoView({ behavior: 'smooth' }), 150);
    } else if (analyticsFocus === 'JOB_PERFORMANCE') {
      setTimeout(() => jobsSectionRef.current?.scrollIntoView({ behavior: 'smooth' }), 150);
    }
    appStore.setState({ analyticsFocus: null });
  }, [analyticsFocus, openReorderSheet]);

  // Load Overview + Udhaar Aging (cached first, then live refresh)
  useEffect(() => {
    let cancelled = false;
    const periodKey = analyticsRange === 'MONTH' ? selectedMonth : 'cur';
    const monthSuffix =
      analyticsRange === 'MONTH' ? `&month=${encodeURIComponent(selectedMonth)}` : '';
    const ovKey = `overview:${analyticsRange}:${periodKey}`;
    const agingKey = `aging:${analyticsRange}:${periodKey}`;

    setLoadingOverview(true);
    setOverviewError(null);
    void (async () => {
      try {
        const [cachedOv, cachedAg] = await Promise.all([
          localStore.getAnalyticsCache<StoreAnalyticsOverviewDto>(ovKey),
          localStore.getAnalyticsCache<PartiesAgingAnalyticsDto>(agingKey),
        ]);
        if (!cancelled) {
          if (cachedOv) {
            setOverview(cachedOv);
            setLoadingOverview(false);
          }
          if (cachedAg) {
            setAging(cachedAg);
          }
        }

        const [ovSettled, agSettled] = await Promise.allSettled([
          apiFetchJson<StoreAnalyticsOverviewDto>(
            `/api/analytics/overview?range=${analyticsRange}${monthSuffix}`,
          ),
          apiFetchJson<PartiesAgingAnalyticsDto>(
            `/api/analytics/parties-aging?range=${analyticsRange}${monthSuffix}`,
          ),
        ]);
        if (cancelled) return;

        if (ovSettled.status === 'fulfilled' && ovSettled.value.ok && ovSettled.value.data) {
          setOverview(ovSettled.value.data);
          setOverviewError(null);
          await localStore.putAnalyticsCache(ovKey, ovSettled.value.data);
        } else if (!cachedOv && ovSettled.status === 'rejected') {
          const msg =
            ovSettled.reason instanceof Error
              ? ovSettled.reason.message
              : 'Insights load nahi ho paaya';
          setOverviewError(msg);
        }

        if (agSettled.status === 'fulfilled' && agSettled.value.ok && agSettled.value.data) {
          setAging(agSettled.value.data);
          await localStore.putAnalyticsCache(agingKey, agSettled.value.data);
        }
      } catch (err) {
        if (!cancelled) {
          setOverviewError(err instanceof Error ? err.message : 'Insights load nahi ho paaya');
        }
      } finally {
        if (!cancelled) {
          setLoadingOverview(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    analyticsRange,
    selectedMonth,
    refreshTick,
    todayTransactions.length,
    inventoryItems.length,
    localStore,
  ]);

  // Load Item Velocity for selected lens
  useEffect(() => {
    let cancelled = false;
    const periodKey = analyticsRange === 'MONTH' ? selectedMonth : 'cur';
    const monthSuffix =
      analyticsRange === 'MONTH' ? `&month=${encodeURIComponent(selectedMonth)}` : '';
    const itemsKey = `items:${analyticsRange}:${periodKey}:${lens}`;

    setLoadingItems(true);
    void (async () => {
      try {
        const cached = await localStore.getAnalyticsCache<
          ItemVelocityMetricDto[] | { items?: ItemVelocityMetricDto[] }
        >(itemsKey);
        if (!cancelled && cached) {
          setItems(extractArrayPayload<ItemVelocityMetricDto>(cached, 'items'));
          setLoadingItems(false);
        }
        const res = await apiFetchJson<ItemVelocityMetricDto[] | { items?: ItemVelocityMetricDto[] }>(
          `/api/analytics/items?range=${analyticsRange}&lens=${lens}${monthSuffix}`,
        );
        if (cancelled) return;
        if (res.ok && res.data) {
          const nextItems = extractArrayPayload<ItemVelocityMetricDto>(res.data, 'items');
          setItems(nextItems);
          await localStore.putAnalyticsCache(itemsKey, nextItems);
        }
      } catch {
        // Preserve cached/current items safely when offline or during transient fetch error
      } finally {
        if (!cancelled) {
          setLoadingItems(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    analyticsRange,
    selectedMonth,
    lens,
    refreshTick,
    todayTransactions.length,
    inventoryItems.length,
    localStore,
  ]);

  const triggerCaExport = (format: 'XLSX' | 'CSV' | 'PDF') => {
    const activityId = `ca-export-insights:${format}`;
    appStore.beginLiveActivity(activityId, `CA ${format} file taiyaar ho rahi hai...`);
    const today = getCurrentIstDate();
    const fromIst =
      analyticsRange === 'MONTH' ? `${selectedMonth}-01` : overview?.fromDateIst ?? `${today.slice(0, 7)}-01`;
    const toIst = overview?.toDateIst ?? today;

    void apiFetchJson<CaExportPackDto>(`/api/exports/ca-pack?fromIst=${fromIst}&toIst=${toIst}`)
      .then((res) => printBridge.exportCaPack(res.data, format))
      .then(() => {
        appStore.finishLiveActivity(activityId, 'EMERALD', `CA ${format} download shuru!`);
      })
      .catch((err) => {
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Export failed',
        );
      });
  };

  const totalReorderCost = reorderGroups.reduce((s, g) => s + g.estimatedOrderCostPaise, 0);
  const totalReorderItems = reorderGroups.reduce((s, g) => s + g.items.length, 0);

  return (
    <div className="space-y-3.5">
      {/* Top Obsidian Voice Analyst Bar */}
      <button
        type="button"
        onClick={() => void triggerTapVoice({ screenContextOverride: 'ANALYTICS' })}
        className="w-full obsidian-glass rounded-full px-4 py-3 text-white shadow-lg flex items-center justify-between gap-3 active:scale-[0.98] transition-transform cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
              orbState.phase === 'LISTENING'
                ? 'liquid-orb-solar animate-pulse'
                : 'liquid-orb-emerald border border-white/25'
            }`}
          >
            <BoloKhataMicEmblem
              size={25}
              rupeeColor={orbState.phase === 'LISTENING' ? '#DD2476' : '#00A870'}
            />
          </span>
          <div className="min-w-0 text-left">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#00E5FF] flex items-center gap-1">
              <Sparkles className="w-3 h-3" /> Ask Shop AI Analyst
            </div>
            <div className="text-xs text-slate-200 truncate">
              &ldquo;Aaj ka hisaab kitna? Is hafte kitna munafa hua?&rdquo;
            </div>
          </div>
        </div>
        <span className="px-2.5 py-1 rounded-full bg-white/10 text-[10px] font-bold text-[#00F5A0] shrink-0">
          Bolein
        </span>
      </button>

      {/* Inline Voice Analytics Processing / Answers / Clarifications */}
      <VoiceTurnStatusStrip currentScreen="ANALYTICS" hideInsightsDeepLink />

      {/* 4 Horizon Selector Pills with Smooth Sliding Obsidian Core */}
      <div className="frosted-alabaster rounded-3xl p-2 space-y-2">
        <div className="grid grid-cols-4 gap-1.5">
          {RANGE_OPTIONS.map((opt) => {
            const active = analyticsRange === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => appStore.setState({ analyticsRange: opt.id })}
                className={`relative min-h-[38px] rounded-full text-xs font-bold transition-colors cursor-pointer ${
                  active ? 'text-[#00F5A0]' : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="analytics-horizon-pill"
                    transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                    className="absolute inset-0 rounded-full bg-[#080C14] shadow-sm"
                  />
                )}
                <span className="relative z-10">{opt.label}</span>
              </button>
            );
          })}
        </div>

        {analyticsRange === 'MONTH' && (
          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="w-full px-3.5 py-2 rounded-2xl border border-[#DCE4F0] bg-white text-xs font-bold text-[#0F172A]"
          />
        )}
      </div>

      {/* Main Analytics Cards or Sonic Bento Skeleton */}
      {loadingOverview && !overview ? (
        <div className="space-y-3.5" aria-label="Loading store insights">
          <div className="frosted-alabaster rounded-[28px] p-4 space-y-3">
            <div className="flex justify-between items-start">
              <div className="space-y-2">
                <div className="h-3 w-28 rounded-full skeleton-shimmer" />
                <div className="h-8 w-36 rounded-full skeleton-shimmer" />
              </div>
              <div className="h-6 w-16 rounded-full skeleton-shimmer" />
            </div>
            <div className="h-20 rounded-2xl bg-[#080C14]/90 p-3 flex items-center gap-1.5">
              {Array.from({ length: 12 }).map((_, i) => (
                <span key={i} className="flex-1 h-3.5 rounded-sm bg-white/10 animate-pulse" />
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1.5 pt-1">
              {Array.from({ length: 7 }).map((_, i) => (
                <div key={i} className="h-16 rounded-full skeleton-shimmer" />
              ))}
            </div>
          </div>
          <div className="frosted-alabaster rounded-3xl p-4 space-y-2.5">
            <div className="h-4 w-40 rounded-full skeleton-shimmer" />
            <div className="h-6 w-28 rounded-full skeleton-shimmer" />
            <div className="h-2 w-full rounded-full skeleton-shimmer" />
          </div>
        </div>
      ) : !overview && overviewError ? (
        <div className="frosted-alabaster rounded-3xl p-6 text-center space-y-3 border border-[#F43F5E]/30">
          <div className="text-xs font-bold text-[#881337]">
            Insights load karne mein dikkaat aayi: {overviewError}
          </div>
          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            className="px-4 py-2 rounded-full bg-[#080C14] text-[#00F5A0] text-xs font-bold active:scale-95 transition-transform cursor-pointer"
          >
            Dobara Try Karein
          </button>
        </div>
      ) : (
        overview && (
          <SalesAndMarginCards
            overview={overview}
            onOpenQuickCost={(target) => setQuickCostTarget(target)}
            onOpenReorderSheet={openReorderSheet}
            onJumpSlowDead={() => {
              setLens('SLOW_DEAD');
              itemsSectionRef.current?.scrollIntoView({ behavior: 'smooth' });
            }}
          />
        )
      )}

      {/* SKU Velocity Matrix */}
      <div ref={itemsSectionRef}>
        <ItemVelocityCard
          lens={lens}
          onChangeLens={setLens}
          items={items}
          loading={loadingItems}
          onOpenQuickCost={(target) => setQuickCostTarget(target)}
          onOpenReorderSheet={openReorderSheet}
        />
      </div>

      {/* Optional Service Jobs Telemetry */}
      {overview?.serviceJobSummary && (
        <div ref={jobsSectionRef}>
          <ServiceJobsAnalyticsCard summary={overview.serviceJobSummary} />
        </div>
      )}

      {/* Udhaar Aging Card */}
      {aging && (
        <div ref={agingSectionRef}>
          <UdhaarAgingCard aging={aging} />
        </div>
      )}

      {/* Bento 4: Obsidian-Emerald 1-Tap AI Supplier Order & CA Pack Dock */}
      <div className="obsidian-glass rounded-[28px] p-4 text-white shadow-xl space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#00F5A0] flex items-center gap-1">
              <Sparkles className="w-3 h-3" /> 1-Tap AI Supplier &amp; CA Dock
            </div>
            <h3 className="font-display text-base font-bold mt-0.5">
              {totalReorderItems > 0
                ? `${totalReorderItems} Low SKUs (~${formatInr(totalReorderCost)})`
                : 'Stock Cover & GST Reports Ready'}
            </h3>
            <p className="text-[11px] text-slate-300">
              Supplier WhatsApp draft ya CA audit sheet 1-tap mein bhejein
            </p>
          </div>
          <button
            type="button"
            onClick={openReorderSheet}
            className="px-3.5 py-2 rounded-full bg-gradient-to-r from-[#00F5A0] to-[#059669] text-[#080C14] font-bold text-xs flex items-center gap-1.5 shrink-0 active:scale-95 transition-transform"
          >
            <ShoppingBag className="w-3.5 h-3.5" /> Reorder
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2 pt-1 border-t border-white/10">
          {(['XLSX', 'CSV', 'PDF'] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              onClick={() => triggerCaExport(fmt)}
              className="py-2.5 rounded-full bg-white/10 border border-white/15 text-xs font-bold text-white flex items-center justify-center gap-1.5 hover:bg-white/15 active:scale-95 transition-transform"
            >
              {fmt === 'PDF' ? (
                <Activity className="w-3.5 h-3.5 text-[#00E5FF]" />
              ) : (
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#00F5A0]" />
              )}
              <span>{fmt}</span>
            </button>
          ))}
        </div>
      </div>

      {quickCostTarget && (
        <QuickCostModal
          target={quickCostTarget}
          onClose={() => setQuickCostTarget(null)}
          onSaved={() => setRefreshTick((t) => t + 1)}
        />
      )}

      {showReorderSheet && (
        <SupplierReorderSheet
          shop={shop}
          groups={reorderGroups}
          loading={loadingReorder}
          onClose={() => setShowReorderSheet(false)}
        />
      )}
    </div>
  );
};
