// src/client/components/analytics/StoreAnalyticsView.tsx
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PackagePlus, RefreshCw, WifiOff, BarChart3 } from 'lucide-react';
import type {
  AnalyticsRange,
  ItemAnalyticsLens,
  ItemVelocityMetricDto,
  PartiesAgingAnalyticsDto,
  ReorderDraftGroupDto,
  StoreAnalyticsOverviewDto,
} from '@shared/contracts';
import { getCurrentIstDate } from '@shared/istDate';
import { usePlatform } from '../../adapters/PlatformProvider';
import { apiFetchJson, appStore, useAppState } from '../../state/appStore';
import { QuickCostModal, type QuickCostTarget } from './QuickCostModal';
import { SalesAndMarginCards } from './SalesAndMarginCards';
import { ItemVelocityCard } from './ItemVelocityCard';
import { ServiceJobsAnalyticsCard } from './ServiceJobsAnalyticsCard';
import { UdhaarAgingCard } from './UdhaarAgingCard';
import { SupplierReorderSheet } from './SupplierReorderSheet';

const RANGE_OPTIONS: Array<{ id: AnalyticsRange; label: string }> = [
  { id: 'TODAY', label: 'Aaj' },
  { id: '7D', label: '7 Din' },
  { id: '30D', label: '30 Din' },
  { id: 'MONTH', label: 'Mahina' },
];

export const StoreAnalyticsView: React.FC = () => {
  const { localStore } = usePlatform();
  const {
    shop,
    analyticsRange,
    analyticsFocus,
    todayTransactions,
    todayExpenses,
    inventoryItems,
  } = useAppState();

  const [selectedMonth, setSelectedMonth] = useState(() => getCurrentIstDate().slice(0, 7));
  const [lens, setLens] = useState<ItemAnalyticsLens>('FAST_QTY');
  const [overview, setOverview] = useState<StoreAnalyticsOverviewDto | null>(null);
  const [items, setItems] = useState<ItemVelocityMetricDto[]>([]);
  const [aging, setAging] = useState<PartiesAgingAnalyticsDto | null>(null);
  const [reorderGroups, setReorderGroups] = useState<ReorderDraftGroupDto[]>([]);

  const [loadingOverview, setLoadingOverview] = useState(true);
  const [loadingItems, setLoadingItems] = useState(true);
  const [loadingReorder, setLoadingReorder] = useState(false);
  const [showingCached, setShowingCached] = useState(false);

  const [quickCostTarget, setQuickCostTarget] = useState<QuickCostTarget | null>(null);
  const [showReorderSheet, setShowReorderSheet] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const itemsSectionRef = useRef<HTMLDivElement>(null);
  const jobsSectionRef = useRef<HTMLDivElement>(null);
  const agingSectionRef = useRef<HTMLDivElement>(null);

  const loadReorderDraft = useCallback(async () => {
    setLoadingReorder(true);
    const cacheKey = 'reorder:14';
    const cached = await localStore.getAnalyticsCache<ReorderDraftGroupDto[]>(cacheKey);
    if (cached) setReorderGroups(cached);
    try {
      const res = await apiFetchJson<ReorderDraftGroupDto[]>(
        '/api/analytics/reorder-draft?coverDaysTarget=14'
      );
      setReorderGroups(res.data);
      await localStore.putAnalyticsCache(cacheKey, res.data);
    } catch {
      if (!cached) {
        appStore.showToast('AMBER', 'Offline — reorder draft load nahi ho paya.');
      }
    } finally {
      setLoadingReorder(false);
    }
  }, [localStore]);

  const openReorderSheet = useCallback(() => {
    setShowReorderSheet(true);
    void loadReorderDraft();
  }, [loadReorderDraft]);

  // Handle voice/navigation deep-link focus
  useEffect(() => {
    if (!analyticsFocus) return;
    if (analyticsFocus === 'SLOW_DEAD_STOCK') {
      setLens('SLOW_DEAD');
      window.setTimeout(() => itemsSectionRef.current?.scrollIntoView({ behavior: 'smooth' }), 120);
    } else if (analyticsFocus === 'TOP_SELLERS') {
      setLens('FAST_QTY');
      window.setTimeout(() => itemsSectionRef.current?.scrollIntoView({ behavior: 'smooth' }), 120);
    } else if (analyticsFocus === 'REORDER_NEEDED') {
      openReorderSheet();
    } else if (analyticsFocus === 'AGING_UDHAAR') {
      window.setTimeout(() => agingSectionRef.current?.scrollIntoView({ behavior: 'smooth' }), 120);
    } else if (analyticsFocus === 'JOB_PERFORMANCE') {
      window.setTimeout(() => jobsSectionRef.current?.scrollIntoView({ behavior: 'smooth' }), 120);
    }
    appStore.setState({ analyticsFocus: null });
  }, [analyticsFocus, openReorderSheet]);

  // Load Overview + Parties Aging (stale-while-revalidate via Dexie analyticsCache)
  useEffect(() => {
    let active = true;
    const monthSuffix = analyticsRange === 'MONTH' ? `&month=${encodeURIComponent(selectedMonth)}` : '';
    const ovKey = `overview:${analyticsRange}:${analyticsRange === 'MONTH' ? selectedMonth : 'cur'}`;
    const agingKey = `aging:${analyticsRange}`;

    async function load() {
      setLoadingOverview(true);
      const [cachedOv, cachedAging] = await Promise.all([
        localStore.getAnalyticsCache<StoreAnalyticsOverviewDto>(ovKey),
        localStore.getAnalyticsCache<PartiesAgingAnalyticsDto>(agingKey),
      ]);
      if (active) {
        if (cachedOv) setOverview(cachedOv);
        if (cachedAging) setAging(cachedAging);
      }

      try {
        const [ovRes, agRes] = await Promise.all([
          apiFetchJson<StoreAnalyticsOverviewDto>(
            `/api/analytics/overview?range=${analyticsRange}${monthSuffix}`
          ),
          apiFetchJson<PartiesAgingAnalyticsDto>(
            `/api/analytics/parties-aging?range=${analyticsRange}`
          ),
        ]);
        if (!active) return;
        setOverview(ovRes.data);
        setAging(agRes.data);
        setShowingCached(false);
        await Promise.all([
          localStore.putAnalyticsCache(ovKey, ovRes.data),
          localStore.putAnalyticsCache(agingKey, agRes.data),
        ]);
      } catch {
        if (active && (cachedOv || cachedAging)) {
          setShowingCached(true);
        }
      } finally {
        if (active) setLoadingOverview(false);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [
    analyticsRange,
    selectedMonth,
    refreshTick,
    todayTransactions.length,
    todayExpenses.length,
    inventoryItems.length,
    localStore,
  ]);

  // Load Item Velocity for selected lens
  useEffect(() => {
    let active = true;
    const itemsKey = `items:${analyticsRange}:${lens}`;

    async function loadItems() {
      setLoadingItems(true);
      const cached = await localStore.getAnalyticsCache<ItemVelocityMetricDto[]>(itemsKey);
      if (active && cached) setItems(cached);

      try {
        const res = await apiFetchJson<ItemVelocityMetricDto[]>(
          `/api/analytics/items?range=${analyticsRange}&lens=${lens}`
        );
        if (!active) return;
        setItems(res.data);
        await localStore.putAnalyticsCache(itemsKey, res.data);
      } catch {
        if (active && cached) setShowingCached(true);
      } finally {
        if (active) setLoadingItems(false);
      }
    }

    void loadItems();
    return () => {
      active = false;
    };
  }, [analyticsRange, lens, refreshTick, todayTransactions.length, inventoryItems.length, localStore]);

  if (!shop) return null;

  return (
    <div className="space-y-3.5">
      {/* Range Filter Bar & Reorder Action */}
      <div className="bg-white rounded-2xl p-2.5 shadow-card border border-[#E6E1D5] space-y-2">
        <div className="grid grid-cols-4 gap-1.5">
          {RANGE_OPTIONS.map((opt) => {
            const active = analyticsRange === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => appStore.setState({ analyticsRange: opt.id })}
                className={`min-h-[42px] rounded-xl text-xs font-extrabold transition-colors ${
                  active
                    ? 'bg-gradient-to-r from-[#EA580C] to-[#C2410C] text-white shadow-xs'
                    : 'bg-[#F6F4EE] text-[#3D474D] border border-[#E6E1D5]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {analyticsRange === 'MONTH' && (
          <div className="flex items-center justify-between gap-2 px-1 pt-0.5">
            <span className="text-xs font-bold text-[#3D474D]">Mahina Chunein:</span>
            <input
              type="month"
              value={selectedMonth}
              max={getCurrentIstDate().slice(0, 7)}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl border border-[#C9C4B8] text-xs font-bold text-[#111618] bg-white"
            />
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-0.5 px-0.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#3D474D]">
            {showingCached ? (
              <span className="px-2 py-0.5 rounded-full bg-[#FFF2E0] text-[#7A3700] flex items-center gap-1">
                <WifiOff className="w-3 h-3" />
                <span>Offline Cached</span>
              </span>
            ) : (
              <span className="flex items-center gap-1 text-[#044B2D]">
                <BarChart3 className="w-3.5 h-3.5" />
                <span>Live Store Insights</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setRefreshTick((t) => t + 1)}
              aria-label="Refresh analytics"
              className="w-9 h-9 rounded-xl bg-[#EFECE4] text-[#3D474D] flex items-center justify-center"
            >
              <RefreshCw className={`w-4 h-4 ${loadingOverview ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={openReorderSheet}
              className="min-h-[38px] px-3 rounded-xl bg-[#0A5C36] text-white font-extrabold text-xs flex items-center gap-1.5"
            >
              <PackagePlus className="w-3.5 h-3.5" />
              <span>Mangwayein</span>
            </button>
          </div>
        </div>
      </div>

      {/* Overview Cards A & B */}
      {overview ? (
        <SalesAndMarginCards
          overview={overview}
          onOpenQuickCost={(target) => setQuickCostTarget(target)}
          onOpenReorderSheet={openReorderSheet}
          onJumpSlowDead={() => {
            setLens('SLOW_DEAD');
            itemsSectionRef.current?.scrollIntoView({ behavior: 'smooth' });
          }}
        />
      ) : loadingOverview ? (
        <div className="bg-white rounded-2xl p-6 shadow-card text-center text-sm font-semibold text-[#3D474D]">
          Dukaan ka hisaab load ho raha hai...
        </div>
      ) : null}

      {/* Card C: Item Velocity */}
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

      {/* Card D: Service Jobs (Trade-Adaptive) */}
      {overview?.serviceJobSummary && (
        <div ref={jobsSectionRef}>
          <ServiceJobsAnalyticsCard summary={overview.serviceJobSummary} />
        </div>
      )}

      {/* Card E: Udhaar Aging & Top Customers */}
      {aging && (
        <div ref={agingSectionRef}>
          <UdhaarAgingCard aging={aging} />
        </div>
      )}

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
