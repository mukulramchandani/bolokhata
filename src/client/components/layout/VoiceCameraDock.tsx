// src/client/components/layout/VoiceCameraDock.tsx
import React, { useEffect, useReducer, useRef, useState } from 'react';
import {
  BookOpen,
  Calculator,
  Home,
  LayoutGrid,
  Loader2,
  Square,
  Volume2,
} from 'lucide-react';
import type { TtsResponsePayload, VoiceTurnResponseDto } from '@shared/contracts';
import { generateUlid } from '@shared/ulid';
import { getCurrentIstDate, formatIstTimeLabel } from '@shared/istDate';
import { usePlatform } from '../../adapters/PlatformProvider';
import type { RecordedAudioClip } from '../../adapters/interfaces';
import { Earcons } from '../../adapters/media/earconsAndHaptics';
import { transitionVoiceOrb } from '../../state/voiceOrbMachine';
import { apiFetchJson, appStore, fetchAndHydrateBootstrap, useAppState } from '../../state/appStore';
import { BoloKhataMicEmblem } from './BoloKhataLogo';
import { MoreMenuDrawer } from './MoreMenuDrawer';

interface Props {
  onOpenCameraSnap: () => void;
  onOpenManualEntry: () => void;
  onEditEntity: (entityType: 'TRANSACTION' | 'JOB_CARD' | 'EXPENSE', entityId: string) => void;
}

export const VoiceCameraDock: React.FC<Props> = ({
  onOpenCameraSnap,
  onOpenManualEntry,
}) => {
  const { audioRecorder, localStore, syncCoordinator } = usePlatform();
  const appState = useAppState();
  const [orbState, dispatch] = useReducer(transitionVoiceOrb, { phase: 'IDLE' });
  const [speakingBanner, setSpeakingBanner] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const isListeningRef = useRef(false);
  const isStartingRef = useRef(false);
  const stopAfterStartRef = useRef(false);
  const isStoppingRef = useRef(false);
  const pointerDownAtRef = useRef(0);

  useEffect(() => {
    return () => {
      audioRecorder.stopTtsPlayback();
    };
  }, [audioRecorder]);

  const activeScreenContext = ():
    | 'ONBOARDING'
    | 'HOME'
    | 'JOB_CARDS'
    | 'PARTY_DETAIL'
    | 'INVENTORY'
    | 'GALLA' => {
    if (appState.focusedPartyId) return 'PARTY_DETAIL';
    if (appState.activeTab === 'GALLA') return 'GALLA';
    if (appState.activeTab === 'JOBS') return 'JOB_CARDS';
    if (appState.activeTab === 'STOCK') return 'INVENTORY';
    if (appState.activeTab === 'SECONDARY') {
      return appState.shop?.primaryVerticalMode === 'SERVICE_JOB_CARDS' ? 'JOB_CARDS' : 'INVENTORY';
    }
    return 'HOME';
  };

  const processVoiceTurnInBackground = async (params: {
    idempotencyKey: string;
    shopId: string;
    clip: RecordedAudioClip;
    businessDateIst: string;
    recordedAtMs: number;
    screenContext: 'ONBOARDING' | 'HOME' | 'JOB_CARDS' | 'PARTY_DETAIL' | 'INVENTORY' | 'GALLA';
    focusedPartyId: string | null;
    focusedJobCardId: string | null;
  }): Promise<void> => {
    const {
      idempotencyKey,
      shopId,
      clip,
      businessDateIst,
      recordedAtMs,
      screenContext,
      focusedPartyId,
      focusedJobCardId,
    } = params;

    try {
      const fd = new FormData();
      fd.append('audio', clip.blob, 'voice.webm');
      fd.append(
        'meta',
        JSON.stringify({
          idempotencyKey,
          businessDateIst,
          clientRecordedAtMs: recordedAtMs,
          audioDurationMs: clip.durationMs,
          audioSnrDb: clip.snrDb,
          activeScreenContext: screenContext,
          focusedPartyId,
          focusedJobCardId,
          offlineReplayed: false,
          deferTts: true,
        })
      );

      const res = await apiFetchJson<VoiceTurnResponseDto>('/api/voice/turn', {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: fd,
      });

      const out = res.data;
      if (out.gateOutcome === 'CLARIFICATION_ASKED') Earcons.clarification();
      else if (out.gateOutcome === 'STAGED_FOR_VERIFY') Earcons.verifyStaging();
      else if (out.gateOutcome === 'NOISE_RETRY') Earcons.clarification();
      else Earcons.committed();

      if (out.gateOutcome === 'NOISE_RETRY') {
        appStore.updateOptimisticVoiceTurn(idempotencyKey, {
          status: 'ERROR',
          transcript: out.transcript || undefined,
          errorMessage: out.tts.spokenText || 'Shoor zyada tha — dobara bolein.',
        });
        appStore.showToast('AMBER', out.tts.spokenText || 'Shoor zyada tha — dobara bolein.');
      } else {
        appStore.applyVoiceTurnResolved(idempotencyKey, out);
      }

      void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);

      // Play spoken reply asynchronously (fetching natural Chirp 3 HD TTS after commit so bill card appears ~600ms faster)
      if (out.tts.mode !== 'SUPPRESSED_OFFLINE_REPLAY' && !isListeningRef.current) {
        setSpeakingBanner(out.tts.spokenText);
        let ttsToPlay = out.tts;
        if (ttsToPlay.mode === 'CLIENT_SPEECH_SYNTHESIS' && navigator.onLine && ttsToPlay.spokenText) {
          try {
            const ttsRes = await apiFetchJson<TtsResponsePayload>('/api/voice/tts', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                text: ttsToPlay.spokenText,
                locale: ttsToPlay.locale,
              }),
            });
            if (!isListeningRef.current) {
              ttsToPlay = ttsRes.data;
            }
          } catch {
            // Seamlessly fall back to instant local browser WebSpeech playback
          }
        }
        if (!isListeningRef.current) {
          await audioRecorder.playTtsPayload(ttsToPlay);
        }
        setSpeakingBanner((prev) => (prev === out.tts.spokenText ? null : prev));
      }
    } catch (err) {
      const errWithStatus = err as { status?: number; message?: string };
      // Queue on network/5xx failure so no spoken bill is lost
      if (!errWithStatus.status || errWithStatus.status >= 500) {
        appStore.removeOptimisticVoiceTurn(idempotencyKey);
        Earcons.offlineQueued();
        await syncCoordinator.enqueueAndTryFlush({
          idempotencyKey,
          shopId,
          opType: 'VOICE_TURN',
          businessDateIst,
          createdAtMs: recordedAtMs,
          audioBlob: clip.blob,
          audioMimeType: clip.mimeType,
          audioDurationMs: clip.durationMs,
          audioSnrDb: clip.snrDb,
          jsonPayload: {
            activeScreenContext: screenContext,
            focusedPartyId,
            focusedJobCardId,
          },
          optimisticLabel: `Voice (${(clip.durationMs / 1000).toFixed(1)}s) — ${formatIstTimeLabel(recordedAtMs)}`,
          status: 'PENDING',
          retryCount: 0,
          nextRetryAtMs: recordedAtMs + 2000,
        });
        appStore.showToast('AMBER', 'Network slow hai — bill queue mein surakshit hai.');
      } else {
        appStore.updateOptimisticVoiceTurn(idempotencyKey, {
          status: 'ERROR',
          errorMessage: errWithStatus.message || 'Voice bill error — dobara bolein.',
        });
      }
    }
  };

  const submitAudioClip = async () => {
    if (!isListeningRef.current || isStoppingRef.current) return;
    isListeningRef.current = false;
    isStoppingRef.current = true;

    let clip: RecordedAudioClip;
    try {
      clip = await audioRecorder.stopRecording();
    } finally {
      isStoppingRef.current = false;
      dispatch({ type: 'DISMISS' });
    }

    if (clip.discardedAsShortTap) {
      appStore.showToast('AMBER', 'Mic daba kar boliye ya ek tap karke bolne ke baad rukiye.');
      return;
    }

    const current = appStore.getState();
    const shop = current.shop;
    if (!shop) return;

    const idempotencyKey = generateUlid();
    const businessDateIst = getCurrentIstDate();
    const recordedAtMs = Date.now();
    const screenCtx = activeScreenContext();

    if (!current.isOnline) {
      Earcons.offlineQueued();
      await syncCoordinator.enqueueAndTryFlush({
        idempotencyKey,
        shopId: shop.id,
        opType: 'VOICE_TURN',
        businessDateIst,
        createdAtMs: recordedAtMs,
        audioBlob: clip.blob,
        audioMimeType: clip.mimeType,
        audioDurationMs: clip.durationMs,
        audioSnrDb: clip.snrDb,
        jsonPayload: {
          activeScreenContext: screenCtx,
          focusedPartyId: current.focusedPartyId,
          focusedJobCardId: current.focusedJobCardId,
        },
        optimisticLabel: `Voice (${(clip.durationMs / 1000).toFixed(1)}s) — ${formatIstTimeLabel(recordedAtMs)}`,
        status: 'PENDING',
        retryCount: 0,
        nextRetryAtMs: recordedAtMs,
      });
      appStore.showToast('AMBER', 'Offline save ho gaya — network aate hi sync hoga.');
      return;
    }

    // Show optimistic card immediately in Today's Stream and leave mic ready for the next bill!
    Earcons.thinking();
    appStore.addOptimisticVoiceTurn({
      idempotencyKey,
      createdAtMs: recordedAtMs,
      durationMs: clip.durationMs,
      status: 'PROCESSING',
      label: `Bill (${(clip.durationMs / 1000).toFixed(1)}s) process ho raha hai...`,
    });

    void processVoiceTurnInBackground({
      idempotencyKey,
      shopId: shop.id,
      clip,
      businessDateIst,
      recordedAtMs,
      screenContext: screenCtx,
      focusedPartyId: current.focusedPartyId,
      focusedJobCardId: current.focusedJobCardId,
    });
  };

  const handleMicPointerDown = async (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    audioRecorder.unlockAudioSync();
    audioRecorder.stopTtsPlayback();
    setSpeakingBanner(null);

    if (isStartingRef.current) {
      if (orbState.phase === 'LISTENING' && orbState.mode === 'TAP_TOGGLE') {
        stopAfterStartRef.current = true;
      }
      return;
    }
    if (orbState.phase === 'LISTENING' && orbState.mode === 'TAP_TOGGLE') {
      await submitAudioClip();
      return;
    }
    if (isListeningRef.current || isStoppingRef.current) return;

    const nowMs = Date.now();
    pointerDownAtRef.current = nowMs;
    isListeningRef.current = true;
    isStartingRef.current = true;
    stopAfterStartRef.current = false;
    Earcons.listening();
    dispatch({ type: 'POINTER_DOWN', nowMs });

    try {
      await audioRecorder.startRecording({
        onRmsTick: (rmsDb, speechDetected, silenceElapsedMs) => {
          dispatch({ type: 'RMS_TICK', rmsDb, speechDetected, silenceElapsedMs });
        },
        onAutoStop: () => {
          void submitAudioClip();
        },
      });
      isStartingRef.current = false;
      if (stopAfterStartRef.current) {
        stopAfterStartRef.current = false;
        await submitAudioClip();
      }
    } catch {
      isStartingRef.current = false;
      stopAfterStartRef.current = false;
      isListeningRef.current = false;
      dispatch({ type: 'DISMISS' });
      appStore.showToast('CRIMSON', 'Microphone permission chalu karein.');
    }
  };

  const handleMicPointerUp = async () => {
    if (orbState.phase !== 'LISTENING') return;
    const heldMs = Date.now() - pointerDownAtRef.current;
    dispatch({ type: 'POINTER_UP', nowMs: Date.now() });

    if (heldMs >= 450 && orbState.mode === 'HOLD') {
      if (isStartingRef.current) {
        stopAfterStartRef.current = true;
      } else {
        await submitAudioClip();
      }
    }
  };

  const ringScale =
    orbState.phase === 'LISTENING'
      ? 1 + Math.max(0.05, Math.min(0.45, (orbState.rmsDb + 55) / 75))
      : 1;

  const processingCount = appState.optimisticVoiceTurns.filter(
    (t) => t.status === 'PROCESSING'
  ).length;
  const needsClarifyCount = appState.optimisticVoiceTurns.filter(
    (t) => t.status === 'NEEDS_CLARIFICATION'
  ).length;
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
        className="no-print pointer-events-none fixed bottom-0 left-0 right-0 z-30 max-w-md mx-auto"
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
