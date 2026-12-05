// src/client/components/layout/AppShell.tsx
import React from 'react';
import {
  Home,
  Wrench,
  Package,
  BookOpen,
  Calculator,
  Settings,
  AlertTriangle,
  WifiOff,
  CheckCircle2,
} from 'lucide-react';
import { formatInr } from '@shared/currency';
import { appStore, useAppState, type AppTab } from '../../state/appStore';
import { BoloKhataLogo } from './BoloKhataLogo';

interface Props {
  children: React.ReactNode;
}

export const AppShell: React.FC<Props> = ({ children }) => {
  const {
    shop,
    activeTab,
    isOnline,
    outboundQueue,
    todayGalla,
    totalReceivablePaise,
    openJobCards,
    lowStockCount,
    pendingStaging,
    toast,
  } = useAppState();

  const isServiceTrade = shop?.primaryVerticalMode === 'SERVICE_JOB_CARDS';
  const todayCollectedPaise =
    (todayGalla?.cashSalesInPaise ?? 0) +
    (todayGalla?.cashUdhaarCollectedPaise ?? 0) +
    (todayGalla?.cashJobAdvancesInPaise ?? 0) +
    (todayGalla?.upiTotalInPaise ?? 0);

  const readyJobsCount = openJobCards.filter((j) => j.status === 'READY').length;

  const navItems: Array<{ tab: AppTab; label: string; icon: React.ReactNode }> = [
    { tab: 'HOME', label: 'Aaj', icon: <Home className="w-5 h-5" /> },
    isServiceTrade
      ? { tab: 'SECONDARY', label: 'Kaam', icon: <Wrench className="w-5 h-5" /> }
      : { tab: 'SECONDARY', label: 'Maal', icon: <Package className="w-5 h-5" /> },
    { tab: 'KHATA', label: 'Khata', icon: <BookOpen className="w-5 h-5" /> },
    {
      tab: 'GALLA',
      label: isServiceTrade && shop?.enableInventory ? 'Galla & Stock' : 'Galla',
      icon: <Calculator className="w-5 h-5" />,
    },
  ];

  const isIosSafari =
    typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent);

  return (
    <div className="min-h-screen bg-[#F6F4EE] text-[#111618] max-w-md mx-auto pb-40 relative">
      {/* 48px Header */}
      <header className="no-print sticky top-0 z-20 h-12 px-3 bg-white border-b border-[#C9C4B8] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <BoloKhataLogo size={28} />
          <span className="font-bold text-base truncate">{shop?.shopName ?? 'BoloKhata'}</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {outboundQueue.length > 0 ? (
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
            <span className="px-2 py-0.5 rounded-full bg-[#E3F7ED] text-[#044B2D] text-xs font-bold flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-[#066E43]" />
              <span>Online</span>
            </span>
          )}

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

      {/* iOS Safari Outbound Queue Warning */}
      {outboundQueue.length > 0 && isIosSafari && (
        <div className="mx-3 mt-2 px-3 py-2 rounded-xl bg-[#FFF2E0] border border-[#B85600]/40 text-[#7A3700] text-xs font-bold">
          {outboundQueue.length} entries network aate hi save hongi — Safari data clear na karein.
        </div>
      )}

      {/* Max 3 Glanceable KPI Tiles */}
      <div className="no-print grid grid-cols-3 gap-2 px-3 pt-2.5">
        <button
          type="button"
          onClick={() => appStore.setState({ activeTab: 'GALLA', focusedPartyId: null })}
          className="bg-white rounded-[14px] p-2.5 shadow-card border border-[#E6E1D5] text-left min-h-[74px] active:scale-[0.98] transition-transform"
        >
          <div className="text-[10px] font-bold uppercase tracking-wide text-[#3D474D]">
            AAJ GALA+UPI
          </div>
          <div className="text-lg font-extrabold tabular-inr text-[#044B2D] mt-0.5 truncate">
            {formatInr(todayCollectedPaise)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => appStore.setState({ activeTab: 'KHATA', focusedPartyId: null })}
          className="bg-white rounded-[14px] p-2.5 shadow-card border border-[#E6E1D5] text-left min-h-[74px] active:scale-[0.98] transition-transform"
        >
          <div className="text-[10px] font-bold uppercase tracking-wide text-[#3D474D]">
            LENA UDHAAR
          </div>
          <div className="text-lg font-extrabold tabular-inr text-[#7A3700] mt-0.5 truncate">
            {formatInr(totalReceivablePaise)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => appStore.setState({ activeTab: 'SECONDARY', focusedPartyId: null })}
          className="bg-white rounded-[14px] p-2.5 shadow-card border border-[#E6E1D5] text-left min-h-[74px] active:scale-[0.98] transition-transform"
        >
          <div className="text-[10px] font-bold uppercase tracking-wide text-[#3D474D]">
            {isServiceTrade ? 'OPEN KAAM' : 'LOW STOCK'}
          </div>
          <div className="text-base font-extrabold tabular-inr text-[#111618] mt-1 truncate">
            {isServiceTrade
              ? `${openJobCards.length} (${readyJobsCount} Ready)`
              : `${lowStockCount} Items`}
          </div>
        </button>
      </div>

      {/* Conditional Amber Stock-In Staging Banner */}
      {pendingStaging.length > 0 && (
        <button
          type="button"
          onClick={() =>
            appStore.setState({
              verifyStagingSheetId: pendingStaging[0]!.id,
            })
          }
          className="mx-3 mt-2.5 w-[calc(100%-1.5rem)] px-3.5 py-2.5 rounded-[14px] bg-[#FFF2E0] border-2 border-[#B85600] text-[#7A3700] font-bold text-sm flex items-center justify-between"
        >
          <span className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{pendingStaging.length} Supplier Bill Verify Karein</span>
          </span>
          <span>Check &rarr;</span>
        </button>
      )}

      {/* Toast Pill (non-Home tabs; Home shows calm LiveActivityBanner inline) */}
      {toast && activeTab !== 'HOME' && (
        <div
          className={`fixed bottom-[136px] left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full shadow-lg text-sm font-bold flex items-center gap-1.5 max-w-[92vw] ${
            toast.tone === 'EMERALD'
              ? 'bg-[#066E43] text-white'
              : toast.tone === 'AMBER'
                ? 'bg-[#B85600] text-white'
                : 'bg-[#B91C1C] text-white'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span className="truncate">{toast.text}</span>
        </div>
      )}

      <main className="px-3 pt-3">{children}</main>

      {/* 56px Bottom Navigation Bar */}
      <nav className="no-print fixed bottom-0 left-0 right-0 z-30 h-[58px] bg-white border-t border-[#C9C4B8] max-w-md mx-auto grid grid-cols-4">
        {navItems.map((item) => {
          const isActive = activeTab === item.tab;
          return (
            <button
              key={item.tab}
              type="button"
              onClick={() => appStore.setState({ activeTab: item.tab, focusedPartyId: null })}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 text-xs font-bold ${
                isActive ? 'text-[#0A5C36] bg-[#E3F7ED]/60' : 'text-[#3D474D]'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
