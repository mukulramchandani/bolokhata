// src/client/components/layout/VoiceCameraDock.tsx
// Sonic Lumina Unified Obsidian Floating Pill Navigation + Kinetic Voice Listening Stage + 10s Laser Undo
import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BookOpen,
  Check,
  LayoutGrid,
  Loader2,
  Package,
  Radio,
  RotateCcw,
  Volume2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { appStore, apiFetchJson, fetchAndHydrateBootstrap, useAppState } from '../../state/appStore';
import { performQuickSwitchAction } from '../../state/quickSwitchActions';
import { useVoiceCapture } from '../../hooks/useVoiceCapture';
import { usePlatform } from '../../adapters/PlatformProvider';
import { Earcons } from '../../adapters/media/earconsAndHaptics';
import { QuickSwitchStrip } from '../voice/QuickSwitchStrip';
import { BoloKhataMicEmblem } from './BoloKhataLogo';
import { MoreMenuDrawer } from './MoreMenuDrawer';

interface Props {
  onOpenCameraSnap: () => void;
  onOpenManualEntry: () => void;
  onEditEntity?: (entityType: 'TRANSACTION' | 'JOB_CARD' | 'EXPENSE', entityId: string) => void;
}

const EQ_MULTIPLIERS = [0.45, 0.85, 0.62, 1.0, 0.72, 0.92, 0.54, 0.8, 0.5];

const VOICE_STAGE_PROMPTS: Record<
  string,
  { hold: string; tap: string; chips: [string, string] }
> = {
  ANALYTICS: {
    hold: 'Hisaab, munafa ya stock risk sawal bolein',
    tap: 'Sawal bolein — rokne ke liye ✓ ya Orb tap karein',
    chips: ['"Aaj ka hisaab kitna?"', '"Is hafte kitna munafa hua?"'],
  },
  GALLA: {
    hold: 'Galla count ya aaj ka cash/UPI hisaab bolein',
    tap: 'Galla ya hisaab bolein — rokne ke liye ✓ tap karein',
    chips: ['"Galla mein 5200 cash hai"', '"Aaj ka hisaab kitna?"'],
  },
  INVENTORY: {
    hold: 'Naya stock ginti ya item stock balance bolein',
    tap: 'Stock count ya sawal bolein — rokne ke liye ✓ tap karein',
    chips: ['"Maggie 48 packet aayi hai"', '"Chini kitna bacha hai?"'],
  },
  KHATA: {
    hold: 'Udhaar jama, reminder ya party balance bolein',
    tap: 'Khata entry ya sawal bolein — rokne ke liye ✓ tap karein',
    chips: ['"Sharma ji ne 500 jama kiye"', '"Kiska udhaar due hai?"'],
  },
  PARTY_DETAIL: {
    hold: 'Is customer ka jama, bill ya balance bolein',
    tap: 'Entry ya balance bolein — rokne ke liye ✓ tap karein',
    chips: ['"500 cash jama kar do"', '"Abhi kitna baaki hai?"'],
  },
  JOB_CARDS: {
    hold: 'Naya kaam, estimate ya ready status bolein',
    tap: 'Job card bolkar ✓ tap karein',
    chips: ['"Raju ki bike service 850"', '"Kaunse kaam ready hain?"'],
  },
  HOME: {
    hold: 'Bolte rahiye — bill, kharcha ya hisaab bolein',
    tap: 'Boliye — rokne ke liye ✓ ya Orb tap karein',
    chips: ['"Sharma ji 450 — 200 UPI baaki udhaar"', '"Aaj ka hisaab kitna?"'],
  },
};

export const VoiceCameraDock: React.FC<Props> = ({
  onOpenCameraSnap,
  onOpenManualEntry,
  onEditEntity,
}) => {
  const { localStore } = usePlatform();
  const appState = useAppState();
  const {
    orbState,
    ringScale,
    speakingBanner,
    processingCount,
    needsClarifyCount,
    currentScreenContext,
    handleMicPointerDown,
    handleMicPointerUp,
    cancelRecording,
    finishRecording,
  } = useVoiceCapture();
  const [moreOpen, setMoreOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const undoEntries = useMemo(
    () => Object.values(appState.undoWindowsByEntityId).sort((a, b) => b.expiresAtMs - a.expiresAtMs),
    [appState.undoWindowsByEntityId]
  );
  const activeUndo = undoEntries[0] ?? null;

  const quickSwitchEntries = useMemo(
    () =>
      Object.values(appState.quickSwitchWindowsByEntityId).sort(
        (a, b) => b.expiresAtMs - a.expiresAtMs
      ),
    [appState.quickSwitchWindowsByEntityId]
  );
  const activeQuickSwitch =
    (activeUndo && appState.quickSwitchWindowsByEntityId[activeUndo.entityId]) ||
    quickSwitchEntries[0] ||
    null;

  useEffect(() => {
    if (!activeUndo && !activeQuickSwitch) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      const t = Date.now();
      setNowMs(t);
      appStore.pruneExpiredUndoWindows(t);
    }, 200);
    return () => window.clearInterval(id);
  }, [activeUndo, activeQuickSwitch]);

  const isServiceTrade = appState.shop?.primaryVerticalMode === 'SERVICE_JOB_CARDS';
  const readyJobsCount = appState.openJobCards.filter((j) => j.status === 'READY').length;
  const moreBadgeActive = appState.pendingStaging.length > 0 || readyJobsCount > 0;

  const isSlot2Active = isServiceTrade
    ? appState.activeTab === 'JOBS' || appState.activeTab === 'SECONDARY'
    : appState.activeTab === 'STOCK' || appState.activeTab === 'SECONDARY';

  const isMoreTabActive =
    moreOpen ||
    appState.activeTab === 'GALLA' ||
    appState.activeTab === 'SETTINGS' ||
    (isServiceTrade && appState.activeTab === 'STOCK') ||
    (!isServiceTrade && appState.activeTab === 'JOBS');

  const handleGlobalUndo = () => {
    if (!activeUndo) return;
    Earcons.undoTapped();
    const snapshot = appStore.captureOptimisticSnapshot();
    const activityId = `undo:${activeUndo.entityId}`;
    appStore.beginLiveActivity(activityId, 'Pichhla bill undo ho raha hai...');
    appStore.removeCommittedEntityLocally(activeUndo.entityType, activeUndo.entityId);

    const path =
      activeUndo.entityType === 'EXPENSE'
        ? `/api/expenses/${encodeURIComponent(activeUndo.entityId)}/undo`
        : `/api/transactions/${encodeURIComponent(activeUndo.entityId)}/undo`;

    void apiFetchJson(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: '10s_capsule_undo' }),
    })
      .then(() => {
        appStore.finishLiveActivity(activityId, 'AMBER', 'Pichhla bill undo kar diya gaya.');
        void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);
      })
      .catch((err) => {
        appStore.restoreOptimisticSnapshot(snapshot);
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Undo fail hua — entry wapas layi gayi'
        );
      });
  };

  if (appState.activeTab === 'SETTINGS') {
    return null;
  }

  const undoRemainingMs = activeUndo ? Math.max(0, activeUndo.expiresAtMs - nowMs) : 0;
  const undoSec = Math.max(1, Math.ceil(undoRemainingMs / 1000));
  const undoPct = activeUndo
    ? Math.max(0, Math.min(100, (undoRemainingMs / Math.max(1, activeUndo.totalMs)) * 100))
    : 0;
  const quickSwitchRemainingMs = activeQuickSwitch
    ? Math.max(0, activeQuickSwitch.expiresAtMs - nowMs)
    : 0;

  return (
    <>
      {/* Screen 4: Kinetic Voice Listening Stage (Obsidian Rising Sheet) */}
      <AnimatePresence>
        {orbState.phase === 'LISTENING' && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="no-print fixed inset-0 z-40 max-w-md mx-auto bg-[#080C14]/35 backdrop-blur-[2px] flex flex-col justify-end"
          >
            <motion.section
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="obsidian-glass rounded-t-[28px] px-4 pt-4 pb-[max(env(safe-area-inset-bottom,0px),22px)] border-t-2 border-[#FF512F] text-[#F8FAFC] flex flex-col justify-between gap-5 min-h-[54vh] max-h-[calc(100dvh-env(safe-area-inset-top,0px)-16px)] overflow-y-auto"
            >
              {/* Status Header Pills */}
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#111827] border border-[#FF512F]">
                  <span className="w-2 h-2 rounded-full bg-[#FF512F] animate-ping" />
                  <span className="font-mono-telemetry text-[11px] font-bold uppercase text-[#FF9900]">
                    Live Voice Capture
                  </span>
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#111827] border font-mono-telemetry text-[11px] font-bold ${
                    orbState.rmsDb > -18
                      ? 'border-[#00F5A0] text-[#00F5A0]'
                      : 'border-[#00E5FF] text-[#00E5FF]'
                  }`}
                >
                  <Radio className="w-3 h-3" />
                  <span>
                    {orbState.rmsDb > -18 ? 'Loud & Clear' : 'Acoustic Ready'} • {Math.round(orbState.rmsDb)} dB
                  </span>
                </span>
              </div>

              {/* Reactive Harmonic Waveform & Voice Prompts */}
              <div className="space-y-4 text-center my-auto">
                <div className="flex items-center justify-center gap-1.5 h-14">
                  {EQ_MULTIPLIERS.map((mult, idx) => {
                    const barHeight = Math.round(
                      12 + Math.min(44, (ringScale - 0.95) * 90 * mult)
                    );
                    return (
                      <span
                        key={idx}
                        style={{ height: `${barHeight}px` }}
                        className="w-1.5 rounded-full bg-gradient-to-t from-[#FF512F] via-[#FF9900] to-[#00F5A0] transition-all duration-75"
                      />
                    );
                  })}
                </div>

                <div className="space-y-2">
                  {(() => {
                    const promptCfg =
                      VOICE_STAGE_PROMPTS[currentScreenContext] ?? VOICE_STAGE_PROMPTS.HOME!;
                    return (
                      <>
                        <p className="text-[20px] font-semibold leading-snug text-[#F8FAFC]">
                          {orbState.mode === 'HOLD' ? promptCfg.hold : promptCfg.tap}
                        </p>
                        <div className="flex flex-wrap items-center justify-center gap-1.5">
                          <span className="px-3 py-1 rounded-full bg-[#111827] border border-white/15 text-xs font-medium text-[#E2E8F0]">
                            {promptCfg.chips[0]}
                          </span>
                          <span className="px-3 py-1 rounded-full bg-[#111827] border border-[#00E5FF]/35 text-xs font-medium text-[#00E5FF]">
                            {promptCfg.chips[1]}
                          </span>
                        </div>
                      </>
                    );
                  })()}
                </div>
              </div>

              {/* Centerpiece 80px Solar Rupee-Mic Core flanked symmetrically by [✕] and [✓] */}
              <footer className="flex items-center justify-between gap-4 px-4">
                <button
                  type="button"
                  onClick={() => void cancelRecording()}
                  aria-label="Cancel voice capture"
                  className="w-14 h-14 rounded-full bg-[#111827] border border-[#CBD5E1]/30 flex items-center justify-center text-[#F8FAFC] active:scale-95 transition-transform cursor-pointer"
                >
                  <X className="w-6 h-6" />
                </button>

                <div className="relative flex items-center justify-center">
                  <div
                    className="pointer-events-none absolute w-32 h-32 rounded-full border border-[#FF9900]/30 transition-transform duration-100"
                    style={{ transform: `scale(${ringScale * 1.06})` }}
                  />
                  <div
                    className="pointer-events-none absolute w-28 h-28 rounded-full border border-[#FF512F]/55 transition-transform duration-75"
                    style={{ transform: `scale(${ringScale})` }}
                  />
                  <motion.button
                    type="button"
                    initial={{ scale: 0.72, y: 18 }}
                    animate={{ scale: 1, y: 0 }}
                    transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                    onClick={() => void finishRecording()}
                    aria-label="Stop and save voice capture"
                    className="relative w-20 h-20 rounded-full liquid-orb-solar border border-white/30 flex items-center justify-center text-[#F8FAFC] shadow-2xl active:scale-95 transition-transform cursor-pointer"
                  >
                    <BoloKhataMicEmblem size={50} rupeeColor="#DD2476" />
                  </motion.button>
                </div>

                <button
                  type="button"
                  onClick={() => void finishRecording()}
                  aria-label="Save voice capture"
                  className="w-14 h-14 rounded-full bg-[#047857] border border-[#00F5A0]/50 flex items-center justify-center text-[#00F5A0] shadow-[0_8px_24px_rgba(0,245,160,0.3)] active:scale-95 transition-transform cursor-pointer"
                >
                  <Check className="w-6 h-6 stroke-[2.75]" />
                </button>
              </footer>
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bottom Floating Nav Dock & 10s Laser Undo Capsule */}
      <nav
        aria-label="Primary navigation"
        className="no-print pointer-events-none fixed bottom-0 left-0 right-0 z-30 max-w-md mx-auto pl-[max(env(safe-area-inset-left,0px),12px)] pr-[max(env(safe-area-inset-right,0px),12px)] pb-[max(env(safe-area-inset-bottom,0px),10px)] space-y-2"
      >
        <div className="pointer-events-auto space-y-2">
          {/* Background Voice Status Pill when away from HOME */}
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
              className="mx-auto px-3.5 py-1.5 rounded-full obsidian-glass border border-[#00E5FF] text-[#F8FAFC] text-xs font-bold shadow-lg flex items-center gap-2 cursor-pointer"
            >
              {processingCount > 0 && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00F5A0]" />}
              <span>
                {needsClarifyCount > 0
                  ? `${needsClarifyCount} bill confirmation chahiye • Aaj dekhein`
                  : `${processingCount} bill process ho raha hai • Aaj dekhein`}
              </span>
            </button>
          )}

          {/* Speaking Banner */}
          {speakingBanner && orbState.phase !== 'LISTENING' && (
            <div className="obsidian-glass rounded-full px-3.5 py-2 border border-[#059669] text-[#F8FAFC] shadow-lg flex items-center gap-2 text-xs font-bold">
              <Volume2 className="w-4 h-4 text-[#00F5A0] shrink-0 animate-pulse" />
              <span className="truncate">{speakingBanner}</span>
            </div>
          )}

          {/* 10s Optimistic Quick-Switch Pill + 10s Laser Undo Capsule (Screen 3) */}
          <AnimatePresence>
            {activeQuickSwitch && quickSwitchRemainingMs > 0 && orbState.phase !== 'LISTENING' && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
              >
                <QuickSwitchStrip
                  compact
                  quickSwitch={activeQuickSwitch}
                  remainingMs={quickSwitchRemainingMs}
                  onSelect={(opt) =>
                    performQuickSwitchAction(activeQuickSwitch.entityId, opt, (d) =>
                      localStore.hydrateFromBootstrap(d)
                    )
                  }
                />
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {activeUndo && undoRemainingMs > 0 && orbState.phase !== 'LISTENING' && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                className="obsidian-glass rounded-full border border-[#F43F5E] overflow-hidden shadow-lg"
              >
                <div className="px-3.5 py-1.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleGlobalUndo}
                    className="flex items-center gap-1.5 text-xs font-bold text-[#F8FAFC] tabular-inr cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-[#F43F5E]" />
                    <span>
                      Undo {activeUndo.label} • {String(undoSec).padStart(2, '0')}s
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onEditEntity?.(activeUndo.entityType, activeUndo.entityId)}
                    className="text-[11px] font-semibold text-[#94A3B8] truncate cursor-pointer hover:text-[#00F5A0]"
                  >
                    &ldquo;450 nahi 550 tha&rdquo; →
                  </button>
                </div>
                <div className="h-[2.5px] w-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full w-full origin-left bg-gradient-to-r from-[#F43F5E] to-[#FF9900] transition-transform duration-200 ease-linear will-change-transform"
                    style={{ transform: `scaleX(${undoPct / 100})` }}
                  />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Merged Unified Obsidian Floating Pill Navigation Bar */}
        <div className="pointer-events-auto obsidian-glass rounded-full px-2 py-1 border border-[#CBD5E1]/25 shadow-dock grid grid-cols-5 items-center">
          {/* 1. Aaj */}
          <button
            type="button"
            onClick={() => appStore.setState({ activeTab: 'HOME', focusedPartyId: null })}
            aria-current={appState.activeTab === 'HOME' ? 'page' : undefined}
            className={`relative py-1.5 rounded-full flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
              appState.activeTab === 'HOME'
                ? 'text-[#00F5A0]'
                : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            <Zap className="w-5 h-5" />
            <span className="text-[11px] font-bold leading-none">Aaj</span>
            {appState.activeTab === 'HOME' && (
              <motion.span
                layoutId="bottom-nav-active-pill"
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="w-4 h-[2.5px] rounded-full bg-[#00F5A0] mt-0.5"
              />
            )}
          </button>

          {/* 2. Trade-Adaptive: Kaam (Service) or Maal (Retail) */}
          <button
            type="button"
            onClick={() =>
              appStore.setState({
                activeTab: isServiceTrade ? 'JOBS' : 'STOCK',
                focusedPartyId: null,
              })
            }
            aria-current={isSlot2Active ? 'page' : undefined}
            className={`relative py-1.5 rounded-full flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
              isSlot2Active ? 'text-[#00F5A0]' : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            {isServiceTrade ? <Wrench className="w-5 h-5" /> : <Package className="w-5 h-5" />}
            <span className="text-[11px] font-bold leading-none">
              {isServiceTrade ? 'Kaam' : 'Maal'}
            </span>
            {isSlot2Active && (
              <motion.span
                layoutId="bottom-nav-active-pill"
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="w-4 h-[2.5px] rounded-full bg-[#00F5A0] mt-0.5"
              />
            )}
          </button>

          {/* 3. Center Protruding Bolo Rupee-Mic Logo Button */}
          <div className="flex justify-center">
            <div className="relative -mt-6 flex items-center justify-center">
              {/* Ambient Glow & Listening Ripple Aura */}
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute -inset-1 rounded-full blur-md transition-opacity ${
                  orbState.phase === 'LISTENING'
                    ? 'bg-[#FF512F]/50 opacity-100 animate-pulse'
                    : 'bg-[#00F5A0]/25 opacity-90'
                }`}
              />
              {orbState.phase === 'LISTENING' && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-2 rounded-full border-2 border-[#FF512F]/65 animate-ping"
                />
              )}
              <button
                type="button"
                onPointerDown={(e) => void handleMicPointerDown(e)}
                onPointerUp={() => void handleMicPointerUp()}
                onPointerCancel={() => void handleMicPointerUp()}
                aria-label="Bolo Voice Button"
                className={`relative w-[60px] h-[60px] rounded-full text-white flex items-center justify-center ring-[4px] ring-[#080C14] border border-white/30 transition-transform duration-150 active:scale-95 select-none touch-none cursor-pointer ${
                  orbState.phase === 'LISTENING'
                    ? 'liquid-orb-solar'
                    : 'liquid-orb-emerald animate-orb-idle'
                }`}
              >
                <BoloKhataMicEmblem
                  size={42}
                  rupeeColor={orbState.phase === 'LISTENING' ? '#DD2476' : '#00A870'}
                />
                {processingCount > 0 && orbState.phase !== 'LISTENING' && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#080C14] text-[#00F5A0] text-[10px] font-extrabold flex items-center justify-center border border-[#00F5A0]">
                    {processingCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* 4. Khata */}
          <button
            type="button"
            onClick={() => appStore.setState({ activeTab: 'KHATA', focusedPartyId: null })}
            aria-current={appState.activeTab === 'KHATA' ? 'page' : undefined}
            className={`relative py-1.5 rounded-full flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
              appState.activeTab === 'KHATA'
                ? 'text-[#00F5A0]'
                : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            <BookOpen className="w-5 h-5" />
            <span className="text-[11px] font-bold leading-none">Khata</span>
            {appState.activeTab === 'KHATA' && (
              <motion.span
                layoutId="bottom-nav-active-pill"
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="w-4 h-[2.5px] rounded-full bg-[#00F5A0] mt-0.5"
              />
            )}
          </button>

          {/* 5. More */}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-label="More navigation drawer"
            aria-current={isMoreTabActive ? 'page' : undefined}
            className={`relative py-1.5 rounded-full flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
              isMoreTabActive ? 'text-[#00F5A0]' : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            <div className="relative">
              <LayoutGrid className="w-5 h-5" />
              {moreBadgeActive && (
                <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-[#00E5FF]" />
              )}
            </div>
            <span className="text-[11px] font-bold leading-none">More</span>
            {isMoreTabActive && (
              <motion.span
                layoutId="bottom-nav-active-pill"
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="w-4 h-[2.5px] rounded-full bg-[#00F5A0] mt-0.5"
              />
            )}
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
