// src/client/components/layout/AppShell.tsx
import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, QrCode, Settings, WifiOff } from 'lucide-react';
import { formatInr } from '@shared/currency';
import {
  formatIstDateDisplay,
  getCurrentIstDate,
  getIstDayOfWeekShort,
} from '@shared/istDate';
import { buildUpiUri } from '@shared/whatsappTemplates';
import { appStore, useAppState } from '../../state/appStore';
import { useVoiceCapture } from '../../hooks/useVoiceCapture';
import { usePlatform } from '../../adapters/PlatformProvider';
import { BoloKhataLogo } from './BoloKhataLogo';

interface Props {
  children: React.ReactNode;
  onOpenCameraSnap?: () => void;
  onOpenManualEntry?: () => void;
}

function formatCompactInr(paise: number): string {
  const rupees = Math.round(paise / 100);
  if (rupees >= 1000) {
    const k = rupees / 1000;
    return `${k >= 10 ? k.toFixed(0) : k.toFixed(1).replace(/\.0$/, '')}k`;
  }
  return String(rupees);
}

export const AppShell: React.FC<Props> = ({ children }) => {
  const { syncCoordinator } = usePlatform();
  const {
    shop,
    activeTab,
    gallaSubTab,
    isOnline,
    outboundQueue,
    todayGalla,
    totalReceivablePaise,
    parties,
    openJobCards,
    inventoryItems,
    lowStockCount,
    pendingStaging,
  } = useAppState();
  const { orbState } = useVoiceCapture();

  const isServiceTrade = shop?.primaryVerticalMode === 'SERVICE_JOB_CARDS';
  const todayCashPaise =
    (todayGalla?.cashSalesInPaise ?? 0) +
    (todayGalla?.cashUdhaarCollectedPaise ?? 0) +
    (todayGalla?.cashJobAdvancesInPaise ?? 0);
  const todayUpiPaise = todayGalla?.upiTotalInPaise ?? 0;
  const todayCollectedPaise = todayCashPaise + todayUpiPaise;
  const cashSharePct =
    todayCollectedPaise > 0
      ? Math.round((todayCashPaise / todayCollectedPaise) * 100)
      : 50;

  const todayIst = getCurrentIstDate();
  const dueTodayCount = parties.filter(
    (p) => p.receivablePaise > 0 && p.nextDueDateIst && p.nextDueDateIst <= todayIst
  ).length;
  const readyJobsCount = openJobCards.filter((j) => j.status === 'READY').length;

  const isIosSafari =
    typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent);

  const dateNoYear = formatIstDateDisplay(todayIst).replace(/\s+\d{4}$/, '');
  const shortDateLabel = `${getIstDayOfWeekShort(todayIst)}, ${dateNoYear}`;
  const isInsightsActive = activeTab === 'GALLA' && gallaSubTab === 'INSIGHTS';
  const isJobsActive =
    activeTab === 'JOBS' || (activeTab === 'SECONDARY' && isServiceTrade);
  const isStockActive =
    activeTab === 'STOCK' || (activeTab === 'SECONDARY' && !isServiceTrade);

  const islandSubtitle = (() => {
    if (isInsightsActive) return 'AI Insights & Munafa';
    if (activeTab === 'GALLA') return `Evening Galla • ${dateNoYear}`;
    if (activeTab === 'KHATA') return 'Udhaar Khata';
    if (isJobsActive) return '4-Stage Kaam';
    if (isStockActive) return 'Maal & Stock';
    return isServiceTrade ? `${shortDateLabel} • Service` : `${shortDateLabel} • Aaj`;
  })();

  const handleOpenCounterQr = () => {
    if (shop?.upiVpa) {
      const upiUri = buildUpiUri({
        upiVpa: shop.upiVpa,
        payeeName: shop.upiPayeeName || shop.shopName,
        amountPaise: 0,
        note: `${shop.shopName} UPI`,
      });
      appStore.setState({
        activeQrModalUri: {
          upiUri,
          label: `${shop.shopName} • Counter QR`,
          amountPaise: 0,
        },
      });
      return;
    }
    appStore.setState({ activeTab: 'SETTINGS', focusedPartyId: null });
    appStore.showToast('AMBER', 'Counter QR dikhane ke liye UPI ID add karein.');
  };

  const ambientClass =
    orbState.phase === 'LISTENING'
      ? 'ambient-mesh-solar'
      : isJobsActive || isInsightsActive || activeTab === 'GALLA'
        ? 'ambient-mesh-cyan'
        : 'ambient-mesh-emerald';

  const isSettingsScreen = activeTab === 'SETTINGS';
  const isHomeScreen = activeTab === 'HOME';
  const showTopIsland = !isSettingsScreen;

  const [headerVisible, setHeaderVisible] = useState(true);
  const lastScrollYRef = useRef(0);

  useEffect(() => {
    setHeaderVisible(true);
    lastScrollYRef.current =
      typeof window !== 'undefined' ? Math.max(0, window.scrollY || 0) : 0;
  }, [activeTab, gallaSubTab]);

  useEffect(() => {
    if (!showTopIsland) return;
    let rafId = 0;

    const handleScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const y = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);
        const delta = y - lastScrollYRef.current;

        if (y <= 28) {
          setHeaderVisible(true);
          lastScrollYRef.current = y;
        } else if (delta > 10 && y > 64) {
          setHeaderVisible(false);
          lastScrollYRef.current = y;
        } else if (delta < -8) {
          setHeaderVisible(true);
          lastScrollYRef.current = y;
        }
      });
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [showTopIsland]);

  const keepHeaderPinned = !headerVisible && (outboundQueue.length > 0 || !isOnline);
  const isHeaderShown = headerVisible || keepHeaderPinned;

  return (
    <div className="min-h-[100dvh] w-full overflow-x-clip bg-[#E8EEF7]/60 text-[#0F172A]">
      <div
        className={`max-w-md w-full mx-auto min-h-[100dvh] overflow-x-clip ${ambientClass} flex flex-col relative ${
          isSettingsScreen
            ? 'pb-[calc(env(safe-area-inset-bottom,0px)+1.5rem)]'
            : 'pb-[calc(env(safe-area-inset-bottom,0px)+7.5rem)]'
        }`}
      >
        {/* Fixed PWA Safe-Area Status Bar Shield so scrolled bills never clash under clock/notch */}
        <div
          aria-hidden="true"
          className="no-print fixed top-0 left-0 right-0 z-10 h-[env(safe-area-inset-top,0px)] bg-[#F2F5FA]/90 backdrop-blur-md pointer-events-none"
        />

        {/* Headroom Top Dynamic Shop Island (hides on scroll down, returns on scroll up) */}
        {showTopIsland ? (
          <header
            data-header-visible={isHeaderShown ? 'true' : 'false'}
            className={`no-print sticky top-0 z-20 px-3 pl-[max(env(safe-area-inset-left,0px),12px)] pr-[max(env(safe-area-inset-right,0px),12px)] pt-[calc(env(safe-area-inset-top,0px)+10px)] pb-1.5 bg-gradient-to-b from-[#F2F5FA] via-[#F2F5FA]/95 to-transparent backdrop-blur-[8px] transition-[transform,opacity] duration-250 ease-out will-change-transform motion-reduce:transition-none ${
              isHeaderShown
                ? 'translate-y-0 opacity-100 pointer-events-auto'
                : '-translate-y-full opacity-0 pointer-events-none'
            }`}
          >
            <div className="obsidian-glass rounded-full px-3.5 py-2.5 flex items-center justify-between gap-2.5 border border-[#CBD5E1]/25 shadow-lg">
              <button
                type="button"
                onClick={() => appStore.setState({ activeTab: 'SETTINGS', focusedPartyId: null })}
                className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
              >
                <BoloKhataLogo size={40} className="rounded-full border border-[#059669]/80 shrink-0" />
                <div className="flex flex-col min-w-0">
                  <span className="font-display text-[16px] font-bold text-[#F8FAFC] leading-tight truncate tracking-[-0.01em]">
                    {shop?.shopName ?? 'BoloKhata'}
                  </span>
                  <span className="text-[12px] font-semibold text-[#94A3B8] leading-tight truncate mt-0.5">
                    {islandSubtitle}
                  </span>
                </div>
              </button>

              {outboundQueue.length > 0 ? (
                <button
                  type="button"
                  onClick={() => shop && isOnline && void syncCoordinator.flushQueue(shop.id)}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full bg-[#111827] border border-[#F59E0B] text-xs font-bold text-[#FEF3C7] shrink-0 cursor-pointer"
                >
                  <WifiOff className="w-3.5 h-3.5 text-[#F59E0B]" />
                  <span className="font-mono-telemetry">{outboundQueue.length} Queued</span>
                </button>
              ) : !isOnline ? (
                <span className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full bg-[#111827] border border-[#F59E0B] text-xs font-bold text-[#FEF3C7] shrink-0">
                  <WifiOff className="w-3.5 h-3.5 text-[#F59E0B]" />
                  <span className="font-mono-telemetry">Offline</span>
                </span>
              ) : (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleOpenCounterQr}
                    aria-label={shop?.upiVpa ? 'Show Counter UPI QR' : 'Setup Shop UPI QR'}
                    title={shop?.upiVpa ? 'Show Counter UPI QR' : 'Setup UPI ID'}
                    className="h-9 px-3 rounded-full bg-[#111827] border border-[#00E5FF]/40 flex items-center gap-1.5 text-xs font-bold text-[#F8FAFC] hover:border-[#00E5FF] active:scale-95 transition-transform cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5 text-[#00E5FF]" />
                    <span>{shop?.upiVpa ? 'Pay QR' : 'Set UPI'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      appStore.setState({ activeTab: 'SETTINGS', focusedPartyId: null })
                    }
                    aria-label="Shop Settings"
                    title="Shop Settings"
                    className="w-9 h-9 rounded-full bg-[#111827] border border-white/15 flex items-center justify-center text-[#CBD5E1] hover:text-white active:scale-95 transition-transform cursor-pointer"
                  >
                    <Settings className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          </header>
        ) : (
          <div
            aria-hidden="true"
            className="no-print sticky top-0 z-20 w-full h-[calc(env(safe-area-inset-top,0px)+8px)] bg-[#F2F5FA]/92 backdrop-blur-md pointer-events-none shrink-0"
          />
        )}

        {/* iOS Safari Outbound Queue Warning */}
        {outboundQueue.length > 0 && isIosSafari && (
          <div className="mx-3 mt-2 px-3.5 py-2 rounded-[16px] bg-[#FEF3C7] border border-[#F59E0B] text-[#78350F] text-xs font-bold">
            {outboundQueue.length} entries network aate hi save hongi — Safari data clear na karein.
          </div>
        )}

        {/* Home Screen: 3 Spatial Telemetry Bento Tiles + Conditional Electric Cyan AI Ribbon */}
        {isHomeScreen && (
          <div className="no-print px-3 pt-2.5 space-y-2.5">
            <section className="grid grid-cols-3 gap-2 items-stretch">
              {/* Tile 1: Aaj Cash+UPI */}
              <button
                type="button"
                onClick={() =>
                  appStore.setState({
                    activeTab: 'GALLA',
                    gallaSubTab: 'GALLA',
                    focusedPartyId: null,
                  })
                }
                className="frosted-alabaster rounded-[20px] p-2.5 border border-[#DCE4F0] flex flex-col justify-between text-left active:scale-[0.98] transition-transform cursor-pointer"
              >
                <span className="text-[10px] font-bold uppercase tracking-[0.04em] text-[#5C6B80]">
                  Aaj Cash+UPI
                </span>
                <p className="font-display text-[17px] font-bold text-[#0F172A] tabular-inr leading-tight mt-0.5 truncate">
                  {formatInr(todayCollectedPaise)}
                </p>
                <div className="space-y-1 mt-1">
                  <div className="w-full h-1.5 rounded-full bg-[#E8EEF7] overflow-hidden flex">
                    <div
                      className="h-full bg-[#059669] transition-all"
                      style={{ width: `${Math.max(todayCashPaise > 0 ? 10 : 0, cashSharePct)}%` }}
                    />
                    <div
                      className="h-full bg-[#00E5FF] transition-all"
                      style={{
                        width: `${Math.max(todayUpiPaise > 0 ? 10 : 0, 100 - cashSharePct)}%`,
                      }}
                    />
                  </div>
                  <span className="font-mono-telemetry text-[10px] font-bold text-[#475569] tabular-inr block truncate">
                    {formatCompactInr(todayCashPaise)} | {formatCompactInr(todayUpiPaise)}
                  </span>
                </div>
              </button>

              {/* Tile 2: Lena Udhaar */}
              <button
                type="button"
                onClick={() => appStore.setState({ activeTab: 'KHATA', focusedPartyId: null })}
                className="frosted-alabaster rounded-[20px] p-2.5 border border-[#DCE4F0] flex flex-col justify-between text-left active:scale-[0.98] transition-transform cursor-pointer"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] font-bold uppercase tracking-[0.04em] text-[#5C6B80] truncate">
                    Lena Udhaar
                  </span>
                  {totalReceivablePaise > 0 && (
                    <span className="w-2 h-2 rounded-full bg-[#F59E0B] shrink-0" />
                  )}
                </div>
                <p className="font-display text-[17px] font-bold text-[#0F172A] tabular-inr leading-tight mt-0.5 truncate">
                  {formatInr(totalReceivablePaise)}
                </p>
                <span
                  className={`mt-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold w-fit truncate max-w-full ${
                    dueTodayCount > 0
                      ? 'bg-[#FEF3C7] text-[#78350F]'
                      : 'bg-[#D1FAE5] text-[#064E3B]'
                  }`}
                >
                  {dueTodayCount > 0 ? `${dueTodayCount} Due Today` : 'All Clear'}
                </span>
              </button>

              {/* Tile 3: Active Kaam or Maal Stock */}
              <button
                type="button"
                onClick={() =>
                  appStore.setState({
                    activeTab: isServiceTrade ? 'JOBS' : 'STOCK',
                    focusedPartyId: null,
                  })
                }
                className="frosted-alabaster rounded-[20px] p-2.5 border border-[#DCE4F0] flex flex-col justify-between text-left active:scale-[0.98] transition-transform cursor-pointer"
              >
                <span className="text-[10px] font-bold uppercase tracking-[0.04em] text-[#5C6B80] truncate">
                  {isServiceTrade ? 'Active Kaam' : 'Maal Stock'}
                </span>
                <p className="font-display text-[17px] font-bold text-[#0F172A] tabular-inr leading-tight mt-0.5 truncate">
                  {isServiceTrade ? `${openJobCards.length} Jobs` : `${inventoryItems.length} SKUs`}
                </p>
                <span
                  className={`mt-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold w-fit truncate max-w-full ${
                    isServiceTrade
                      ? 'bg-[#D1FAE5] text-[#064E3B]'
                      : lowStockCount > 0
                        ? 'bg-[#FFE4E6] text-[#881337]'
                        : 'bg-[#D1FAE5] text-[#064E3B]'
                  }`}
                >
                  {isServiceTrade
                    ? `${readyJobsCount} Ready`
                    : lowStockCount > 0
                      ? `${lowStockCount} Low`
                      : 'Stock OK'}
                </span>
              </button>
            </section>

            {/* Conditional Electric Cyan AI Ribbon */}
            {pendingStaging.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  appStore.setState({ verifyStagingSheetId: pendingStaging[0]!.id })
                }
                className="w-full rounded-full bg-[#080C14] text-[#F8FAFC] px-3.5 py-2 flex items-center justify-between gap-2 border border-[#00E5FF] shadow-md active:scale-[0.99] transition-transform cursor-pointer"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <AlertTriangle className="w-4 h-4 text-[#00E5FF] shrink-0" />
                  <span className="text-xs font-bold truncate">
                    {pendingStaging.length} Supplier Invoice Staged
                  </span>
                </div>
                <span className="font-mono-telemetry text-[11px] font-bold text-[#00E5FF] shrink-0">
                  Verify Stock →
                </span>
              </button>
            )}
          </div>
        )}

        <main className="px-3 pt-2.5 flex-1">{children}</main>
      </div>
    </div>
  );
};
