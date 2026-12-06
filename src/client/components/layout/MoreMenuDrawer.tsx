// src/client/components/layout/MoreMenuDrawer.tsx
// Screen 14: Obsidian More Navigation Drawer with 2x3 Spatial Bento Launch Grid
import React from 'react';
import { Drawer } from 'vaul';
import {
  Calculator,
  Package,
  Plus,
  QrCode,
  ScanLine,
  ShieldCheck,
  TrendingUp,
  Wrench,
  X,
} from 'lucide-react';
import { formatInr } from '@shared/currency';
import { buildUpiUri } from '@shared/whatsappTemplates';
import { appStore, useAppState } from '../../state/appStore';
import { useVoiceCapture } from '../../hooks/useVoiceCapture';
import { BoloKhataMicEmblem } from './BoloKhataLogo';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenCameraSnap: () => void;
  onOpenManualEntry: () => void;
}

export const MoreMenuDrawer: React.FC<Props> = ({
  open,
  onOpenChange,
  onOpenCameraSnap,
  onOpenManualEntry,
}) => {
  const {
    shop,
    openJobCards,
    lowStockCount,
    inventoryItems,
    todayGalla,
    outboundQueue,
  } = useAppState();
  const { triggerTapVoice } = useVoiceCapture();

  const isServiceTrade = shop?.primaryVerticalMode === 'SERVICE_JOB_CARDS';
  const readyJobsCount = openJobCards.filter((j) => j.status === 'READY').length;
  const expectedCashPaise = todayGalla?.expectedClosingCashPaise ?? 0;

  const navigateTo = (fn: () => void) => {
    fn();
    onOpenChange(false);
  };

  const handleOpenCounterQr = () => {
    if (!shop?.upiVpa) {
      navigateTo(() => {
        appStore.setState({ activeTab: 'SETTINGS', focusedPartyId: null });
        appStore.showToast('AMBER', 'Settings mein apna UPI ID set karein.');
      });
      return;
    }
    const uri = buildUpiUri({
      upiVpa: shop.upiVpa,
      payeeName: shop.upiPayeeName || shop.shopName,
      amountPaise: 0,
      note: shop.shopName,
    });
    navigateTo(() =>
      appStore.setState({
        activeQrModalUri: {
          upiUri: uri,
          amountPaise: 0,
          label: shop.shopName,
        },
      })
    );
  };

  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-40 bg-[#080C14]/55 backdrop-blur-[2px]" />
        <Drawer.Content className="no-print fixed bottom-0 left-0 right-0 z-50 max-w-md mx-auto obsidian-glass rounded-t-[28px] border-t border-[#00E5FF] text-[#F8FAFC] shadow-2xl outline-none">
          <div className="px-4 pt-3 pb-[max(env(safe-area-inset-bottom,0px),20px)] space-y-3.5 max-h-[calc(100dvh-env(safe-area-inset-top,0px)-16px)] overflow-y-auto">
            {/* Drag Handle */}
            <div className="w-10 h-1 rounded-full bg-[#94A3B8]/50 mx-auto" />

            {/* Drawer Header */}
            <div className="flex items-center justify-between gap-2">
              <div>
                <Drawer.Title className="font-display text-[20px] font-bold text-[#F8FAFC]">
                  More Tools &amp; Modules
                </Drawer.Title>
                <Drawer.Description className="text-[11px] font-bold text-[#94A3B8]">
                  Tap or speak any module name
                </Drawer.Description>
              </div>
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                aria-label="Close More Drawer"
                className="w-10 h-10 rounded-full bg-[#111827] border border-[#CBD5E1]/25 flex items-center justify-center text-[#F8FAFC] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Quick Voice Shortcut Strip */}
            <button
              type="button"
              onClick={() => {
                onOpenChange(false);
                void triggerTapVoice();
              }}
              className="w-full rounded-full bg-[#111827] border border-[#00E5FF] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer active:scale-[0.99] transition-transform"
            >
              <span className="text-[13px] font-medium text-[#E2E8F0] truncate">
                Speak: &ldquo;Galla dikhao&rdquo; or &ldquo;Parchi scan karo&rdquo;
              </span>
              <span className="w-7 h-7 rounded-full liquid-orb-emerald flex items-center justify-center shrink-0">
                <BoloKhataMicEmblem size={19} rupeeColor="#00A870" />
              </span>
            </button>

            {/* 2x3 Spatial Bento Launch Grid */}
            <section className="grid grid-cols-2 gap-2.5">
              {/* 1. AR Parchi Scan */}
              <button
                type="button"
                onClick={() => navigateTo(onOpenCameraSnap)}
                className="rounded-[20px] bg-[#111827] border border-[#00E5FF] p-3.5 flex flex-col justify-between gap-3 text-left hover:border-[#00F5A0] transition-colors active:scale-[0.98] cursor-pointer"
              >
                <div className="flex items-center justify-between gap-1">
                  <ScanLine className="w-6 h-6 text-[#00E5FF]" />
                  <span className="px-2 py-0.5 rounded-full bg-[#080C14] border border-[#00E5FF] text-[#00E5FF] text-[10px] font-bold">
                    Photo+Bolo
                  </span>
                </div>
                <div>
                  <div className="text-[15px] font-semibold text-[#F8FAFC]">AR Parchi Scan</div>
                  <div className="text-[11px] font-bold text-[#94A3B8]">
                    Handwritten OCR + Audit
                  </div>
                </div>
              </button>

              {/* 2. Trade Alternate: Maal & Stock OR Kaam / Job Cards */}
              {isServiceTrade ? (
                <button
                  type="button"
                  onClick={() =>
                    navigateTo(() =>
                      appStore.setState({ activeTab: 'STOCK', focusedPartyId: null })
                    )
                  }
                  className="rounded-[20px] bg-[#111827] border border-white/15 p-3.5 flex flex-col justify-between gap-3 text-left hover:border-[#00F5A0] transition-colors active:scale-[0.98] cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-1">
                    <Package className="w-6 h-6 text-[#00F5A0]" />
                    {lowStockCount > 0 ? (
                      <span className="px-2 py-0.5 rounded-full bg-[#FFE4E6] text-[#881337] text-[10px] font-bold">
                        {lowStockCount} Low
                      </span>
                    ) : (
                      <span className="text-[11px] font-bold text-[#00F5A0]">
                        {inventoryItems.length} SKUs
                      </span>
                    )}
                  </div>
                  <div>
                    <div className="text-[15px] font-semibold text-[#F8FAFC]">Maal &amp; Stock</div>
                    <div className="text-[11px] font-bold text-[#94A3B8]">
                      {inventoryItems.length} SKUs • Walk &amp; Talk
                    </div>
                  </div>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    navigateTo(() =>
                      appStore.setState({ activeTab: 'JOBS', focusedPartyId: null })
                    )
                  }
                  className="rounded-[20px] bg-[#111827] border border-white/15 p-3.5 flex flex-col justify-between gap-3 text-left hover:border-[#00F5A0] transition-colors active:scale-[0.98] cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-1">
                    <Wrench className="w-6 h-6 text-[#00F5A0]" />
                    {readyJobsCount > 0 ? (
                      <span className="px-2 py-0.5 rounded-full bg-[#D1FAE5] text-[#064E3B] text-[10px] font-bold">
                        {readyJobsCount} Ready
                      </span>
                    ) : (
                      <span className="text-[11px] font-bold text-[#94A3B8]">
                        {openJobCards.length} Open
                      </span>
                    )}
                  </div>
                  <div>
                    <div className="text-[15px] font-semibold text-[#F8FAFC]">Kaam Job Cards</div>
                    <div className="text-[11px] font-bold text-[#94A3B8]">
                      4-Stage Repair Pipeline
                    </div>
                  </div>
                </button>
              )}

              {/* 3. Evening Galla */}
              <button
                type="button"
                onClick={() =>
                  navigateTo(() =>
                    appStore.setState({
                      activeTab: 'GALLA',
                      gallaSubTab: 'GALLA',
                      focusedPartyId: null,
                    })
                  )
                }
                className="rounded-[20px] bg-[#111827] border border-white/15 p-3.5 flex flex-col justify-between gap-3 text-left hover:border-[#00F5A0] transition-colors active:scale-[0.98] cursor-pointer"
              >
                <div className="flex items-center justify-between gap-1">
                  <Calculator className="w-6 h-6 text-[#FF9900]" />
                  <span className="font-mono-telemetry text-[11px] font-bold text-[#00F5A0] tabular-inr">
                    {formatInr(expectedCashPaise)}
                  </span>
                </div>
                <div>
                  <div className="text-[15px] font-semibold text-[#F8FAFC]">Evening Galla</div>
                  <div className="text-[11px] font-bold text-[#94A3B8]">
                    Cash Drawer &amp; Munim-AI
                  </div>
                </div>
              </button>

              {/* 4. AI Bikri & Insights */}
              <button
                type="button"
                onClick={() =>
                  navigateTo(() => appStore.openAnalyticsInsights({ focus: 'SALES_TREND' }))
                }
                className="rounded-[20px] bg-[#111827] border border-white/15 p-3.5 flex flex-col justify-between gap-3 text-left hover:border-[#00F5A0] transition-colors active:scale-[0.98] cursor-pointer"
              >
                <div className="flex items-center justify-between gap-1">
                  <TrendingUp className="w-6 h-6 text-[#00E5FF]" />
                  <span className="px-2 py-0.5 rounded-full bg-[#D1FAE5] text-[#064E3B] text-[10px] font-bold">
                    Live Insights
                  </span>
                </div>
                <div>
                  <div className="text-[15px] font-semibold text-[#F8FAFC]">
                    AI Bikri &amp; Insights
                  </div>
                  <div className="text-[11px] font-bold text-[#94A3B8]">
                    Munafa &amp; Reorder
                  </div>
                </div>
              </button>

              {/* 5. Counter QR */}
              <button
                type="button"
                onClick={handleOpenCounterQr}
                className="rounded-[20px] bg-[#111827] border border-white/15 p-3.5 flex flex-col justify-between gap-3 text-left hover:border-[#00F5A0] transition-colors active:scale-[0.98] cursor-pointer"
              >
                <div className="flex items-center justify-between gap-1">
                  <QrCode className="w-6 h-6 text-[#00F5A0]" />
                  <span className="text-[11px] font-bold text-[#94A3B8]">UPI Pass</span>
                </div>
                <div className="min-w-0">
                  <div className="text-[15px] font-semibold text-[#F8FAFC]">Counter QR</div>
                  <div className="text-[11px] font-bold text-[#94A3B8] truncate">
                    {shop?.upiVpa ?? 'Set UPI ID →'}
                  </div>
                </div>
              </button>

              {/* 6. Control Center (Settings) */}
              <button
                type="button"
                onClick={() =>
                  navigateTo(() =>
                    appStore.setState({ activeTab: 'SETTINGS', focusedPartyId: null })
                  )
                }
                className="rounded-[20px] bg-[#111827] border border-white/15 p-3.5 flex flex-col justify-between gap-3 text-left hover:border-[#00F5A0] transition-colors active:scale-[0.98] cursor-pointer"
              >
                <div className="flex items-center justify-between gap-1">
                  <ShieldCheck className="w-6 h-6 text-[#F8FAFC]" />
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      outboundQueue.length > 0
                        ? 'bg-[#FEF3C7] text-[#78350F]'
                        : 'bg-[#D1FAE5] text-[#064E3B]'
                    }`}
                  >
                    {outboundQueue.length > 0 ? `${outboundQueue.length} Queued` : 'Synced!'}
                  </span>
                </div>
                <div>
                  <div className="text-[15px] font-semibold text-[#F8FAFC]">Control Center</div>
                  <div className="text-[11px] font-bold text-[#94A3B8]">
                    Tax Mode &amp; DPDP Vault
                  </div>
                </div>
              </button>
            </section>

            {/* Quick Manual Bill Fallback Pill */}
            <button
              type="button"
              onClick={() => navigateTo(onOpenManualEntry)}
              className="w-full min-h-[44px] rounded-full bg-[#111827] border border-white/15 text-[#E2E8F0] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer hover:border-[#00F5A0]"
            >
              <Plus className="w-4 h-4 text-[#00F5A0]" />
              <span>Manual Bill / Udhaar Likhein</span>
            </button>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
};
