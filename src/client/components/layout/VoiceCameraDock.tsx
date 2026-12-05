// src/client/components/layout/VoiceCameraDock.tsx
import React, { useEffect, useReducer, useRef, useState } from 'react';
import { Camera, Loader2, Square, Volume2 } from 'lucide-react';
import type { TtsResponsePayload, VoiceTurnResponseDto } from '@shared/contracts';
import { generateUlid } from '@shared/ulid';
import { getCurrentIstDate, formatIstTimeLabel } from '@shared/istDate';
import { usePlatform } from '../../adapters/PlatformProvider';
import type { RecordedAudioClip } from '../../adapters/interfaces';
import { Earcons } from '../../adapters/media/earconsAndHaptics';
import { transitionVoiceOrb } from '../../state/voiceOrbMachine';
import { apiFetchJson, appStore, fetchAndHydrateBootstrap, useAppState } from '../../state/appStore';
import { BoloKhataMicEmblem } from './BoloKhataLogo';

interface Props {
  onOpenCameraSnap: () => void;
  onEditEntity: (entityType: 'TRANSACTION' | 'JOB_CARD' | 'EXPENSE', entityId: string) => void;
}

export const VoiceCameraDock: React.FC<Props> = ({ onOpenCameraSnap }) => {
  const { audioRecorder, localStore, syncCoordinator } = usePlatform();
  const appState = useAppState();
  const [orbState, dispatch] = useReducer(transitionVoiceOrb, { phase: 'IDLE' });
  const [speakingBanner, setSpeakingBanner] = useState<string | null>(null);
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
      } else {
        appStore.applyVoiceTurnResolved(idempotencyKey, out);
      }

      if (out.whatsappReadyAction) {
        appStore.showToast('EMERALD', out.tts.spokenText);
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

  return (
    <div className="no-print pointer-events-none fixed bottom-[60px] left-0 right-0 z-30 max-w-md mx-auto">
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
          <div className="mx-3 mb-2 px-3.5 py-2.5 rounded-[14px] bg-[#066E43] text-white shadow-lg flex items-center gap-2 text-sm font-bold">
            <Volume2 className="w-4 h-4 shrink-0 animate-pulse" />
            <span>{speakingBanner}</span>
          </div>
        )}

        {orbState.phase === 'LISTENING' && (
          <div className="mx-auto w-fit mb-2 px-3.5 py-1 rounded-full bg-[#DC2626] text-white text-xs font-bold shadow">
            {orbState.mode === 'HOLD'
              ? 'Bolte rahiye — chhodne par turant bill queue hoga'
              : 'Sun rahe hain — rokne ke liye tap karein'}
          </div>
        )}
      </div>

      {/* Persistent Bottom Thumb-Zone Dock */}
      <div className="pointer-events-auto mx-3 mb-2 px-4 py-2 rounded-2xl bg-white/95 backdrop-blur border border-[#C9C4B8] shadow-dock flex items-center justify-around">
        <button
          type="button"
          onClick={onOpenCameraSnap}
          className="w-[54px] h-[54px] rounded-2xl bg-[#EFECE4] border border-[#C9C4B8] text-[#111618] flex flex-col items-center justify-center gap-0.5 active:scale-95"
          aria-label="Snap Parchi"
        >
          <Camera className="w-5 h-5" />
          <span className="text-[10px] font-bold">Parchi</span>
        </button>

        <div className="relative flex items-center justify-center">
          {orbState.phase === 'LISTENING' && (
            <div
              className="absolute w-[68px] h-[68px] rounded-full bg-[#DC2626]/25 transition-transform duration-75"
              style={{ transform: `scale(${ringScale})` }}
            />
          )}
          <button
            type="button"
            onPointerDown={(e) => void handleMicPointerDown(e)}
            onPointerUp={() => void handleMicPointerUp()}
            onPointerCancel={() => void handleMicPointerUp()}
            aria-label="Bolo Voice Button"
            className={`relative w-[68px] h-[68px] rounded-full text-white flex flex-col items-center justify-center shadow-lg ring-4 ring-white transition-colors select-none touch-none ${
              orbState.phase === 'LISTENING'
                ? 'bg-[#DC2626]'
                : 'bg-gradient-to-br from-[#F97316] to-[#C2410C] animate-orb-idle'
            }`}
          >
            {orbState.phase === 'LISTENING' ? (
              <Square className="w-6 h-6 fill-current" />
            ) : (
              <BoloKhataMicEmblem size={42} rupeeColor="#EA580C" />
            )}
            {processingCount > 0 && orbState.phase !== 'LISTENING' && (
              <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-[#111618] text-white text-[11px] font-extrabold flex items-center justify-center border-2 border-white">
                {processingCount}
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={() => appStore.setState({ activeTab: 'KHATA' })}
          className="w-[54px] h-[54px] rounded-2xl bg-[#EFECE4] border border-[#C9C4B8] text-[#111618] flex flex-col items-center justify-center gap-0.5 active:scale-95"
          aria-label="Quick Udhaar"
        >
          <span className="text-base font-bold leading-none">₹</span>
          <span className="text-[10px] font-bold">Khata</span>
        </button>
      </div>
    </div>
  );
};
