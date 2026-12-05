// src/client/components/layout/VoiceCameraDock.tsx
// Mobile-only Unified Single Bottom Navigation Bar + Integrated Center Mic + More Drawer
import React, { useState } from 'react';
import { BookOpen, Calculator, Home, LayoutGrid, Loader2, Square, Volume2 } from 'lucide-react';
import { appStore, useAppState } from '../../state/appStore';
import { useVoiceCapture } from '../../hooks/useVoiceCapture';
import { BoloKhataMicEmblem } from './BoloKhataLogo';
import { MoreMenuDrawer } from './MoreMenuDrawer';

interface Props {
  onOpenCameraSnap: () => void;
  onOpenManualEntry: () => void;
  onEditEntity?: (entityType: 'TRANSACTION' | 'JOB_CARD' | 'EXPENSE', entityId: string) => void;
}

export const VoiceCameraDock: React.FC<Props> = ({
  onOpenCameraSnap,
  onOpenManualEntry,
}) => {
  const appState = useAppState();
  const {
    orbState,
    ringScale,
    speakingBanner,
    processingCount,
    needsClarifyCount,
    handleMicPointerDown,
    handleMicPointerUp,
  } = useVoiceCapture();
  const [moreOpen, setMoreOpen] = useState(false);

  const readyJobsCount = appState.openJobCards.filter((j) => j.status === 'READY').length;
  const moreBadgeActive = appState.pendingStaging.length > 0 || readyJobsCount > 0;
  const isMoreTabActive =
    moreOpen ||
    appState.activeTab === 'JOBS' ||
    appState.activeTab === 'STOCK' ||
    appState.activeTab === 'SECONDARY' ||
    appState.activeTab === 'SETTINGS';

  return (
    <>
      <nav
        aria-label="Primary bottom navigation"
        className="no-print lg:hidden pointer-events-none fixed bottom-0 left-0 right-0 z-30 max-w-md mx-auto"
      >
        <div className="pointer-events-auto">
          {appState.activeTab !== 'HOME' && (processingCount > 0 || needsClarifyCount > 0) && (
            <button
              type="button"
              onClick={() =>
                appStore.setState({
                  activeTab: 'HOME',
                  focusedPartyId: null,
                  focusedJobCardId: null,
                })
              }
              className="mx-auto mb-2 px-3.5 py-1.5 rounded-full bg-[#111618] text-white text-xs font-bold shadow-lg flex items-center gap-2"
            >
              {processingCount > 0 && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#F97316]" />}
              <span>
                {needsClarifyCount > 0
                  ? `${needsClarifyCount} bill confirmation chahiye • Aaj dekhein`
                  : `${processingCount} bill process ho raha hai • Aaj dekhein`}
              </span>
            </button>
          )}

          {speakingBanner && orbState.phase !== 'LISTENING' && (
            <div className="mx-3 mb-2 px-3.5 py-2 rounded-2xl bg-[#066E43] text-white shadow-lg flex items-center gap-2 text-xs font-bold">
              <Volume2 className="w-4 h-4 shrink-0 animate-pulse" />
              <span className="truncate">{speakingBanner}</span>
            </div>
          )}

          {orbState.phase === 'LISTENING' && (
            <div className="mx-auto w-fit mb-2 px-3.5 py-1 rounded-full bg-[#DC2626] text-white text-xs font-bold shadow-lg">
              {orbState.mode === 'HOLD'
                ? 'Bolte rahiye — chhodne par turant bill queue hoga'
                : 'Sun rahe hain — rokne ke liye tap karein'}
            </div>
          )}
        </div>

        {/* Unified Single Interactive Bottom Bar with Integrated Center Voice Mic */}
        <div className="pointer-events-auto bg-white/95 backdrop-blur-md border-t border-[#D5D0C5] shadow-[0_-6px_24px_rgba(17,22,24,0.08)] px-1.5 pt-1 pb-[max(env(safe-area-inset-bottom),6px)] grid grid-cols-5 items-end">
          {/* 1. Aaj (Home) */}
          <button
            type="button"
            onClick={() => appStore.setState({ activeTab: 'HOME', focusedPartyId: null })}
            className={`min-h-[52px] rounded-xl flex flex-col items-center justify-center gap-0.5 transition-colors ${
              appState.activeTab === 'HOME'
                ? 'text-[#066E43] font-extrabold bg-[#E3F7ED]/65'
                : 'text-[#3D474D] font-bold hover:text-[#111618]'
            }`}
          >
            <Home className="w-5 h-5" />
            <span className="text-[11px] leading-tight">Aaj</span>
          </button>

          {/* 2. Khata */}
          <button
            type="button"
            onClick={() => appStore.setState({ activeTab: 'KHATA', focusedPartyId: null })}
            className={`min-h-[52px] rounded-xl flex flex-col items-center justify-center gap-0.5 transition-colors ${
              appState.activeTab === 'KHATA'
                ? 'text-[#066E43] font-extrabold bg-[#E3F7ED]/65'
                : 'text-[#3D474D] font-bold hover:text-[#111618]'
            }`}
          >
            <BookOpen className="w-5 h-5" />
            <span className="text-[11px] leading-tight">Khata</span>
          </button>

          {/* 3. Center Integrated Raised Voice Mic */}
          <div className="relative flex flex-col items-center justify-end pb-0.5">
            {orbState.phase === 'LISTENING' && (
              <div
                className="pointer-events-none absolute -top-6 w-[62px] h-[62px] rounded-full bg-[#DC2626]/25 transition-transform duration-75"
                style={{ transform: `scale(${ringScale})` }}
              />
            )}
            <button
              type="button"
              onPointerDown={(e) => void handleMicPointerDown(e)}
              onPointerUp={() => void handleMicPointerUp()}
              onPointerCancel={() => void handleMicPointerUp()}
              aria-label="Bolo Voice Button"
              className={`-mt-6 relative w-[60px] h-[60px] rounded-full text-white flex items-center justify-center shadow-[0_6px_18px_rgba(234,88,12,0.38)] ring-[4px] ring-white transition-all active:scale-95 select-none touch-none ${
                orbState.phase === 'LISTENING'
                  ? 'bg-[#DC2626] shadow-[0_6px_20px_rgba(220,38,38,0.45)]'
                  : 'bg-gradient-to-br from-[#F97316] to-[#C2410C] animate-orb-idle'
              }`}
            >
              {orbState.phase === 'LISTENING' ? (
                <Square className="w-5 h-5 fill-current" />
              ) : (
                <BoloKhataMicEmblem size={38} rupeeColor="#EA580C" />
              )}
              {processingCount > 0 && orbState.phase !== 'LISTENING' && (
                <span className="absolute -top-1 -right-1 min-w-[19px] h-[19px] px-1 rounded-full bg-[#111618] text-white text-[10px] font-extrabold flex items-center justify-center border-2 border-white">
                  {processingCount}
                </span>
              )}
            </button>
            <span
              className={`mt-0.5 text-[10px] font-extrabold leading-tight ${
                orbState.phase === 'LISTENING' ? 'text-[#DC2626]' : 'text-[#C2410C]'
              }`}
            >
              {orbState.phase === 'LISTENING' ? 'Sun raha' : 'Bolo'}
            </span>
          </div>

          {/* 4. Galla & Insights */}
          <button
            type="button"
            onClick={() => appStore.setState({ activeTab: 'GALLA', focusedPartyId: null })}
            className={`min-h-[52px] rounded-xl flex flex-col items-center justify-center gap-0.5 transition-colors ${
              appState.activeTab === 'GALLA'
                ? 'text-[#066E43] font-extrabold bg-[#E3F7ED]/65'
                : 'text-[#3D474D] font-bold hover:text-[#111618]'
            }`}
          >
            <Calculator className="w-5 h-5" />
            <span className="text-[11px] leading-tight">Galla</span>
          </button>

          {/* 5. Aur (More Drawer) */}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-label="Aur options kholein"
            className={`relative min-h-[52px] rounded-xl flex flex-col items-center justify-center gap-0.5 transition-colors ${
              isMoreTabActive
                ? 'text-[#066E43] font-extrabold bg-[#E3F7ED]/65'
                : 'text-[#3D474D] font-bold hover:text-[#111618]'
            }`}
          >
            <div className="relative">
              <LayoutGrid className="w-5 h-5" />
              {moreBadgeActive && (
                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[#EA580C] border-2 border-white" />
              )}
            </div>
            <span className="text-[11px] leading-tight">Aur</span>
          </button>
        </div>
      </nav>

      <MoreMenuDrawer
        open={moreOpen}
        onOpenChange={setMoreOpen}
        onOpenCameraSnap={onOpenCameraSnap}
        onOpenManualEntry={onOpenManualEntry}
      />
    </>
  );
};
