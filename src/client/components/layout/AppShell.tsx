// src/client/components/layout/AppShell.tsx
import React from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calculator,
  Camera,
  Home,
  Package,
  Plus,
  Settings,
  Square,
  TrendingUp,
  Volume2,
  WifiOff,
  Wrench,
} from 'lucide-react';
import { formatInr } from '@shared/currency';
import { formatIstDateDisplay, getCurrentIstDate } from '@shared/istDate';
import { appStore, useAppState } from '../../state/appStore';
import { useVoiceCapture } from '../../hooks/useVoiceCapture';
import { BoloKhataLogo, BoloKhataMicEmblem } from './BoloKhataLogo';

interface Props {
  children: React.ReactNode;
  onOpenCameraSnap?: () => void;
  onOpenManualEntry?: () => void;
}

export const AppShell: React.FC<Props> = ({
  children,
  onOpenCameraSnap,
  onOpenManualEntry,
}) => {
  const {
    shop,
    quota,
    activeTab,
    gallaSubTab,
    isOnline,
    outboundQueue,
    todayTransactions,
    todayExpenses,
    todayGalla,
    totalReceivablePaise,
    openJobCards,
    inventoryItems,
    lowStockCount,
    pendingStaging,
  } = useAppState();
  const {
    orbState,
    ringScale,
    speakingBanner,
    processingCount,
    handleMicPointerDown,
    handleMicPointerUp,
  } = useVoiceCapture();

  const isServiceTrade = shop?.primaryVerticalMode === 'SERVICE_JOB_CARDS';
  const todayCollectedPaise =
    (todayGalla?.cashSalesInPaise ?? 0) +
    (todayGalla?.cashUdhaarCollectedPaise ?? 0) +
    (todayGalla?.cashJobAdvancesInPaise ?? 0) +
    (todayGalla?.upiTotalInPaise ?? 0);
  const todayExpensesPaise =
    todayGalla?.cashExpensesOutPaise ??
    todayExpenses.reduce((sum, e) => sum + e.amountPaise, 0);

  const readyJobsCount = openJobCards.filter((j) => j.status === 'READY').length;
  const isIosSafari =
    typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent);

  const isInsightsActive = activeTab === 'GALLA' && gallaSubTab === 'INSIGHTS';
  const isGallaActive = activeTab === 'GALLA' && gallaSubTab !== 'INSIGHTS';
  const isJobsActive =
    activeTab === 'JOBS' || (activeTab === 'SECONDARY' && isServiceTrade);
  const isStockActive =
    activeTab === 'STOCK' || (activeTab === 'SECONDARY' && !isServiceTrade);

  const pageMeta = (() => {
    if (isInsightsActive) return { title: 'Bikri & Maal Insights', sub: 'Munafa, fast/slow stock, reorder & udhaar aging' };
    if (activeTab === 'GALLA') return { title: 'Evening Galla & CA Reports', sub: 'Live cash drawer match, kharche & Excel/PDF export' };
    if (activeTab === 'KHATA') return { title: 'Udhaar & Party Khata', sub: 'Customer aur supplier ka poora hisaab aur reminders' };
    if (isJobsActive) return { title: 'Kaam / Service Job Cards', sub: 'Workshop intake, spare parts, ready alerts & billing' };
    if (isStockActive) return { title: 'Maal / Inventory & Stock', sub: 'Live SKU stock, low-stock alerts & supplier bills' };
    if (activeTab === 'SETTINGS') return { title: 'Settings, UPI QR & DPDP Privacy', sub: 'Dukaan profile, GST setup, login & data export' };
    return { title: 'Aaj Ka Hisaab & Counter POS', sub: 'Voice billing, cash/UPI split, 10s undo aur instant khata' };
  })();

  const syncPill =
    outboundQueue.length > 0 ? (
      <span className="px-2.5 py-1 rounded-full bg-[#FFF2E0] text-[#7A3700] text-xs font-bold flex items-center gap-1 border border-[#B85600]/30">
        <WifiOff className="w-3.5 h-3.5" />
        <span>{outboundQueue.length} Queued</span>
      </span>
    ) : !isOnline ? (
      <span className="px-2.5 py-1 rounded-full bg-[#FFF2E0] text-[#7A3700] text-xs font-bold flex items-center gap-1">
        <WifiOff className="w-3.5 h-3.5" />
        <span>Offline</span>
      </span>
    ) : (
      <span className="px-2.5 py-0.5 rounded-full bg-[#E3F7ED] text-[#044B2D] text-xs font-bold flex items-center gap-1.5">
        <span className="w-2 h-2 rounded-full bg-[#066E43]" />
        <span>Online</span>
      </span>
    );

  return (
    <div className="min-h-screen bg-[#F6F4EE] text-[#111618] max-w-md mx-auto pb-24 lg:max-w-none lg:mx-0 lg:pb-0 lg:flex relative">
      {/* Desktop Persistent Sidebar Command Rail (hidden cleanly on mobile) */}
      <aside className="no-print hidden lg:flex lg:w-[276px] xl:w-[296px] lg:shrink-0 lg:sticky lg:top-0 lg:h-screen lg:flex-col bg-white border-r border-[#D5D0C5] p-4 justify-between overflow-y-auto z-30">
        <div className="space-y-4">
          {/* Desktop Brand Lockup */}
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#EFECE4]">
            <div className="flex items-center gap-2.5 min-w-0">
              <BoloKhataLogo size={34} />
              <div className="min-w-0">
                <div className="font-extrabold text-base text-[#111618] truncate leading-tight">
                  {shop?.shopName ?? 'BoloKhata'}
                </div>
                <div className="text-[11px] font-semibold text-[#3D474D] truncate">
                  {shop?.cityLocality || 'Dukaan Counter POS'}
                </div>
              </div>
            </div>
            {syncPill}
          </div>

          {/* Desktop Voice Counter Console */}
          <div className="rounded-2xl bg-[#FFF9F4] border border-[#EA580C]/25 p-3 space-y-3 shadow-xs">
            <div className="flex items-center gap-3">
              <div className="relative flex items-center justify-center shrink-0">
                {orbState.phase === 'LISTENING' && (
                  <div
                    className="pointer-events-none absolute w-14 h-14 rounded-full bg-[#DC2626]/25 transition-transform duration-75"
                    style={{ transform: `scale(${ringScale})` }}
                  />
                )}
                <button
                  type="button"
                  onPointerDown={(e) => void handleMicPointerDown(e)}
                  onPointerUp={() => void handleMicPointerUp()}
                  onPointerCancel={() => void handleMicPointerUp()}
                  aria-label="Desktop Bolo Voice Button"
                  className={`relative w-14 h-14 rounded-full text-white flex items-center justify-center shadow-md ring-2 ring-white transition-all active:scale-95 select-none touch-none cursor-pointer ${
                    orbState.phase === 'LISTENING'
                      ? 'bg-[#DC2626]'
                      : 'bg-gradient-to-br from-[#F97316] to-[#C2410C] animate-orb-idle'
                  }`}
                >
                  {orbState.phase === 'LISTENING' ? (
                    <Square className="w-5 h-5 fill-current" />
                  ) : (
                    <BoloKhataMicEmblem size={34} rupeeColor="#EA580C" />
                  )}
                  {processingCount > 0 && orbState.phase !== 'LISTENING' && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#111618] text-white text-[10px] font-extrabold flex items-center justify-center border border-white">
                      {processingCount}
                    </span>
                  )}
                </button>
              </div>

              <div className="min-w-0">
                <div className="text-xs font-extrabold uppercase tracking-wider text-[#C2410C]">
                  {orbState.phase === 'LISTENING' ? 'Sun rahe hain...' : 'Voice Billing Mic'}
                </div>
                <div className="text-xs font-semibold text-[#3D474D] leading-snug mt-0.5">
                  {orbState.phase === 'LISTENING'
                    ? 'Rokne ke liye dubara click karein'
                    : 'Click ya hold karke bill bolein'}
                </div>
              </div>
            </div>

            {speakingBanner && orbState.phase !== 'LISTENING' && (
              <div className="px-2.5 py-1.5 rounded-xl bg-[#066E43] text-white text-[11px] font-bold flex items-center gap-1.5">
                <Volume2 className="w-3.5 h-3.5 shrink-0 animate-pulse" />
                <span className="truncate">{speakingBanner}</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              {onOpenManualEntry && (
                <button
                  type="button"
                  onClick={onOpenManualEntry}
                  className="min-h-[38px] px-2.5 rounded-xl bg-white border border-[#D5D0C5] hover:border-[#0A5C36] text-[#111618] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#066E43]" />
                  <span>Manual Bill</span>
                </button>
              )}
              {onOpenCameraSnap && (
                <button
                  type="button"
                  onClick={onOpenCameraSnap}
                  className="min-h-[38px] px-2.5 rounded-xl bg-white border border-[#D5D0C5] hover:border-[#0A5C36] text-[#111618] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5 text-[#C2410C]" />
                  <span>Parchi Scan</span>
                </button>
              )}
            </div>
          </div>

          {/* Primary Desktop Navigation */}
          <nav aria-label="Desktop sidebar navigation" className="space-y-1">
            <button
              type="button"
              onClick={() => appStore.setState({ activeTab: 'HOME', focusedPartyId: null })}
              className={`w-full px-3 py-2.5 rounded-xl text-sm font-bold flex items-center justify-between transition-colors cursor-pointer ${
                activeTab === 'HOME'
                  ? 'bg-[#E3F7ED] text-[#044B2D] font-extrabold'
                  : 'text-[#3D474D] hover:bg-[#F6F4EE] hover:text-[#111618]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Home className="w-4 h-4 shrink-0" />
                <span>Aaj (Bills Stream)</span>
              </span>
              <span className="text-xs font-extrabold tabular-inr opacity-80">
                {todayTransactions.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => appStore.setState({ activeTab: 'KHATA', focusedPartyId: null })}
              className={`w-full px-3 py-2.5 rounded-xl text-sm font-bold flex items-center justify-between transition-colors cursor-pointer ${
                activeTab === 'KHATA'
                  ? 'bg-[#E3F7ED] text-[#044B2D] font-extrabold'
                  : 'text-[#3D474D] hover:bg-[#F6F4EE] hover:text-[#111618]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <BookOpen className="w-4 h-4 shrink-0" />
                <span>Udhaar Khata</span>
              </span>
              {totalReceivablePaise > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-[#FFF2E0] text-[#7A3700] text-[11px] font-extrabold tabular-inr">
                  {formatInr(totalReceivablePaise)}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                appStore.setState({ activeTab: 'GALLA', gallaSubTab: 'GALLA', focusedPartyId: null })
              }
              className={`w-full px-3 py-2.5 rounded-xl text-sm font-bold flex items-center justify-between transition-colors cursor-pointer ${
                isGallaActive
                  ? 'bg-[#E3F7ED] text-[#044B2D] font-extrabold'
                  : 'text-[#3D474D] hover:bg-[#F6F4EE] hover:text-[#111618]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Calculator className="w-4 h-4 shrink-0" />
                <span>Galla &amp; CA Export</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => appStore.openAnalyticsInsights({ focus: 'SALES_TREND' })}
              className={`w-full px-3 py-2.5 rounded-xl text-sm font-bold flex items-center justify-between transition-colors cursor-pointer ${
                isInsightsActive
                  ? 'bg-[#FFF4ED] text-[#C2410C] font-extrabold'
                  : 'text-[#3D474D] hover:bg-[#F6F4EE] hover:text-[#111618]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <TrendingUp className="w-4 h-4 shrink-0" />
                <span>Bikri Insights</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => appStore.setState({ activeTab: 'STOCK', focusedPartyId: null })}
              className={`w-full px-3 py-2.5 rounded-xl text-sm font-bold flex items-center justify-between transition-colors cursor-pointer ${
                isStockActive
                  ? 'bg-[#E3F7ED] text-[#044B2D] font-extrabold'
                  : 'text-[#3D474D] hover:bg-[#F6F4EE] hover:text-[#111618]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Package className="w-4 h-4 shrink-0" />
                <span>Maal &amp; Stock</span>
              </span>
              <span className="flex items-center gap-1">
                {pendingStaging.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#B85600] text-white text-[10px] font-extrabold">
                    {pendingStaging.length}
                  </span>
                )}
                {lowStockCount > 0 ? (
                  <span className="px-2 py-0.5 rounded-full bg-[#FEECEC] text-[#7F1D1D] text-[11px] font-extrabold">
                    {lowStockCount} Low
                  </span>
                ) : (
                  <span className="text-xs font-bold text-[#3D474D]">{inventoryItems.length}</span>
                )}
              </span>
            </button>

            <button
              type="button"
              onClick={() => appStore.setState({ activeTab: 'JOBS', focusedPartyId: null })}
              className={`w-full px-3 py-2.5 rounded-xl text-sm font-bold flex items-center justify-between transition-colors cursor-pointer ${
                isJobsActive
                  ? 'bg-[#E3F7ED] text-[#044B2D] font-extrabold'
                  : 'text-[#3D474D] hover:bg-[#F6F4EE] hover:text-[#111618]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Wrench className="w-4 h-4 shrink-0" />
                <span>Kaam / Job Cards</span>
              </span>
              {openJobCards.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-[#EFECE4] text-[#111618] text-[11px] font-extrabold">
                  {openJobCards.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => appStore.setState({ activeTab: 'SETTINGS', focusedPartyId: null })}
              className={`w-full px-3 py-2.5 rounded-xl text-sm font-bold flex items-center justify-between transition-colors cursor-pointer ${
                activeTab === 'SETTINGS'
                  ? 'bg-[#E3F7ED] text-[#044B2D] font-extrabold'
                  : 'text-[#3D474D] hover:bg-[#F6F4EE] hover:text-[#111618]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Settings className="w-4 h-4 shrink-0" />
                <span>Settings &amp; Privacy</span>
              </span>
            </button>
          </nav>
        </div>

        {/* Desktop Sidebar Bottom Quota Card */}
        <div className="pt-3 border-t border-[#EFECE4] space-y-2">
          {quota && (
            <div className="p-2.5 rounded-xl bg-[#F6F4EE] border border-[#E6E1D5] text-xs space-y-1">
              <div className="flex items-center justify-between font-bold text-[#111618]">
                <span>{shop?.isGuest ? 'Guest Trial' : 'Verified Shop'}</span>
                <span className="tabular-inr text-[#044B2D]">
                  {quota.voiceTurnsUsed}/{quota.voiceTurnsLimit} Voice
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#E6E1D5] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#066E43]"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round((quota.voiceTurnsUsed / Math.max(1, quota.voiceTurnsLimit)) * 100)
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Main Workspace Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* 48px Mobile Header (unchanged on mobile, hidden on lg desktop) */}
        <header className="no-print lg:hidden sticky top-0 z-20 h-12 px-3 bg-white border-b border-[#C9C4B8] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <BoloKhataLogo size={28} />
            <span className="font-bold text-base truncate">{shop?.shopName ?? 'BoloKhata'}</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {syncPill}

            <button
              type="button"
              onClick={() => appStore.setState({ activeTab: 'SETTINGS', focusedPartyId: null })}
              aria-label="Settings and DPDP Privacy"
              className={`w-10 h-10 rounded-full flex items-center justify-center ${
                activeTab === 'SETTINGS' ? 'bg-[#E3F7ED] text-[#044B2D]' : 'text-[#3D474D]'
              }`}
            >
              <Settings className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Desktop Sticky Top Header */}
        <header className="no-print hidden lg:flex sticky top-0 z-20 h-16 px-8 bg-white/95 backdrop-blur border-b border-[#D5D0C5] items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h1 className="text-lg font-extrabold text-[#111618] truncate">{pageMeta.title}</h1>
              <span className="px-2.5 py-0.5 rounded-full bg-[#F6F4EE] border border-[#D5D0C5] text-xs font-bold text-[#3D474D]">
                {formatIstDateDisplay(getCurrentIstDate())}
              </span>
            </div>
            <p className="text-xs font-medium text-[#3D474D] truncate">{pageMeta.sub}</p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {pendingStaging.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  appStore.setState({ verifyStagingSheetId: pendingStaging[0]!.id })
                }
                className="min-h-[40px] px-3 rounded-xl bg-[#FFF2E0] border border-[#B85600] text-[#7A3700] font-bold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{pendingStaging.length} Supplier Bill Verify</span>
              </button>
            )}
            {onOpenCameraSnap && (
              <button
                type="button"
                onClick={onOpenCameraSnap}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#E3F7ED] border border-[#066E43]/30 text-[#044B2D] font-bold text-xs flex items-center gap-1.5 hover:bg-[#d5f2e4] cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                <span>Parchi Scan</span>
              </button>
            )}
            {onOpenManualEntry && (
              <button
                type="button"
                onClick={onOpenManualEntry}
                className="min-h-[40px] px-4 rounded-xl bg-[#0A5C36] text-white font-bold text-xs flex items-center gap-1.5 shadow-xs hover:bg-[#084d2d] cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Naya Bill Likhein</span>
              </button>
            )}
          </div>
        </header>

        {/* iOS Safari Outbound Queue Warning */}
        {outboundQueue.length > 0 && isIosSafari && (
          <div className="mx-3 mt-2 lg:mx-8 px-3 py-2 rounded-xl bg-[#FFF2E0] border border-[#B85600]/40 text-[#7A3700] text-xs font-bold">
            {outboundQueue.length} entries network aate hi save hongi — Safari data clear na karein.
          </div>
        )}

        {/* KPI Cards Row: 3 columns on mobile, 4 spacious columns on desktop */}
        <div className="no-print grid grid-cols-3 lg:grid-cols-4 gap-2 px-3 pt-2.5 lg:px-8 lg:pt-6 lg:gap-4 lg:max-w-[1440px] lg:w-full lg:mx-auto">
          <button
            type="button"
            onClick={() =>
              appStore.setState({ activeTab: 'GALLA', gallaSubTab: 'GALLA', focusedPartyId: null })
            }
            className="bg-white rounded-[14px] p-2.5 lg:p-4 shadow-card border border-[#E6E1D5] text-left min-h-[74px] active:scale-[0.98] transition-transform cursor-pointer"
          >
            <div className="text-[10px] lg:text-xs font-bold uppercase tracking-wide text-[#3D474D]">
              AAJ GALA+UPI
            </div>
            <div className="text-lg lg:text-2xl font-extrabold tabular-inr text-[#044B2D] mt-0.5 truncate">
              {formatInr(todayCollectedPaise)}
            </div>
            <div className="hidden lg:block text-xs text-[#3D474D] mt-0.5">
              Cash + UPI aaj jama hua
            </div>
          </button>

          <button
            type="button"
            onClick={() => appStore.setState({ activeTab: 'KHATA', focusedPartyId: null })}
            className="bg-white rounded-[14px] p-2.5 lg:p-4 shadow-card border border-[#E6E1D5] text-left min-h-[74px] active:scale-[0.98] transition-transform cursor-pointer"
          >
            <div className="text-[10px] lg:text-xs font-bold uppercase tracking-wide text-[#3D474D]">
              LENA UDHAAR
            </div>
            <div className="text-lg lg:text-2xl font-extrabold tabular-inr text-[#7A3700] mt-0.5 truncate">
              {formatInr(totalReceivablePaise)}
            </div>
            <div className="hidden lg:block text-xs text-[#3D474D] mt-0.5">
              Total market vasooli baaki
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              appStore.setState({
                activeTab: isServiceTrade ? 'JOBS' : 'STOCK',
                focusedPartyId: null,
              })
            }
            className="bg-white rounded-[14px] p-2.5 lg:p-4 shadow-card border border-[#E6E1D5] text-left min-h-[74px] active:scale-[0.98] transition-transform cursor-pointer"
          >
            <div className="text-[10px] lg:text-xs font-bold uppercase tracking-wide text-[#3D474D]">
              {isServiceTrade ? 'OPEN KAAM' : 'LOW STOCK'}
            </div>
            <div className="text-base lg:text-2xl font-extrabold tabular-inr text-[#111618] mt-1 lg:mt-0.5 truncate">
              {isServiceTrade
                ? `${openJobCards.length} (${readyJobsCount} Ready)`
                : `${lowStockCount} Items`}
            </div>
            <div className="hidden lg:block text-xs text-[#3D474D] mt-0.5">
              {isServiceTrade ? 'Active workshop jobs' : `${inventoryItems.length} total tracked SKUs`}
            </div>
          </button>

          {/* Desktop 4th KPI Tile */}
          <button
            type="button"
            onClick={() => appStore.openAnalyticsInsights({ focus: 'SALES_TREND', range: '7D' })}
            className="hidden lg:block bg-white rounded-[14px] p-4 shadow-card border border-[#E6E1D5] text-left cursor-pointer hover:border-[#EA580C]/50 transition-colors"
          >
            <div className="text-xs font-bold uppercase tracking-wide text-[#3D474D]">
              AAJ BILL &amp; KHARCHA
            </div>
            <div className="text-2xl font-extrabold tabular-inr text-[#111618] mt-0.5 truncate">
              {todayTransactions.length} Bills
            </div>
            <div className="text-xs text-[#B91C1C] font-semibold mt-0.5 tabular-inr">
              Kharcha: {formatInr(todayExpensesPaise)} • Insights &rarr;
            </div>
          </button>
        </div>

        {/* Conditional Mobile Amber Stock-In Staging Banner */}
        {pendingStaging.length > 0 && (
          <button
            type="button"
            onClick={() =>
              appStore.setState({
                verifyStagingSheetId: pendingStaging[0]!.id,
              })
            }
            className="lg:hidden mx-3 mt-2.5 w-[calc(100%-1.5rem)] px-3.5 py-2.5 rounded-[14px] bg-[#FFF2E0] border-2 border-[#B85600] text-[#7A3700] font-bold text-sm flex items-center justify-between"
          >
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{pendingStaging.length} Supplier Bill Verify Karein</span>
            </span>
            <span>Check &rarr;</span>
          </button>
        )}

        <main className="px-3 pt-3 lg:px-8 lg:py-6 lg:max-w-[1440px] lg:w-full lg:mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
};
