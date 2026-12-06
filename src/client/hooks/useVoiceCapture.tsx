// src/client/hooks/useVoiceCapture.tsx
import React, { createContext, useContext, useEffect, useReducer, useRef, useState } from 'react';
import type {
  TtsResponsePayload,
  VoiceScreenContext,
  VoiceTurnResponseDto,
} from '@shared/contracts';
import { generateUlid } from '@shared/ulid';
import { formatIstTimeLabel, getCurrentIstDate } from '@shared/istDate';
import { usePlatform } from '../adapters/PlatformProvider';
import type { RecordedAudioClip } from '../adapters/interfaces';
import { Earcons } from '../adapters/media/earconsAndHaptics';
import { transitionVoiceOrb, type VoiceOrbState } from '../state/voiceOrbMachine';
import { apiFetchJson, appStore, fetchAndHydrateBootstrap, useAppState } from '../state/appStore';

interface MicTriggerOptions {
  pendingClarificationTurnId?: string | null;
  screenContextOverride?: VoiceScreenContext;
}

interface VoiceCaptureContextValue {
  orbState: VoiceOrbState;
  ringScale: number;
  speakingBanner: string | null;
  processingCount: number;
  needsClarifyCount: number;
  currentScreenContext: VoiceScreenContext;
  handleMicPointerDown: (
    e: React.PointerEvent<HTMLButtonElement>,
    opts?: MicTriggerOptions
  ) => Promise<void>;
  handleMicPointerUp: () => Promise<void>;
  triggerTapVoice: (opts?: MicTriggerOptions) => Promise<void>;
  cancelRecording: () => Promise<void>;
  finishRecording: () => Promise<void>;
}

const VoiceCaptureContext = createContext<VoiceCaptureContextValue | null>(null);

export const VoiceCaptureProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { audioRecorder, localStore, syncCoordinator } = usePlatform();
  const appState = useAppState();
  const [orbState, dispatch] = useReducer(transitionVoiceOrb, { phase: 'IDLE' });
  const [speakingBanner, setSpeakingBanner] = useState<string | null>(null);
  const isListeningRef = useRef(false);
  const isStartingRef = useRef(false);
  const stopAfterStartRef = useRef(false);
  const isStoppingRef = useRef(false);
  const pointerDownAtRef = useRef(0);
  const pendingClarifyIdRef = useRef<string | null>(null);
  const screenContextOverrideRef = useRef<VoiceScreenContext | null>(null);

  useEffect(() => {
    return () => {
      audioRecorder.stopTtsPlayback();
    };
  }, [audioRecorder]);

  const activeScreenContext = (override?: VoiceScreenContext | null): VoiceScreenContext => {
    if (override) return override;
    if (appState.focusedPartyId) return 'PARTY_DETAIL';
    if (appState.activeTab === 'GALLA') {
      if (appState.gallaSubTab === 'INSIGHTS') return 'ANALYTICS';
      if (appState.gallaSubTab === 'STOCK') return 'INVENTORY';
      return 'GALLA';
    }
    if (appState.activeTab === 'KHATA') return 'KHATA';
    if (appState.activeTab === 'JOBS') return 'JOB_CARDS';
    if (appState.activeTab === 'STOCK') return 'INVENTORY';
    if (appState.activeTab === 'SECONDARY') {
      return appState.shop?.primaryVerticalMode === 'SERVICE_JOB_CARDS' ? 'JOB_CARDS' : 'INVENTORY';
    }
    return 'HOME';
  };

  const currentScreenContext = activeScreenContext(screenContextOverrideRef.current);

  const processingLabelForContext = (ctx: VoiceScreenContext, durationMs: number): string => {
    const secs = (durationMs / 1000).toFixed(1);
    switch (ctx) {
      case 'ANALYTICS':
        return `AI Analyst (${secs}s) hisaab check kar raha hai...`;
      case 'GALLA':
        return `Galla (${secs}s) hisaab check ho raha hai...`;
      case 'INVENTORY':
        return `Stock (${secs}s) request process ho rahi hai...`;
      case 'KHATA':
      case 'PARTY_DETAIL':
        return `Khata (${secs}s) request process ho rahi hai...`;
      case 'JOB_CARDS':
        return `Job Card (${secs}s) process ho raha hai...`;
      default:
        return `Voice (${secs}s) process ho raha hai...`;
    }
  };

  const processVoiceTurnInBackground = async (params: {
    idempotencyKey: string;
    shopId: string;
    clip: RecordedAudioClip;
    businessDateIst: string;
    recordedAtMs: number;
    screenContext: VoiceScreenContext;
    focusedPartyId: string | null;
    focusedJobCardId: string | null;
    pendingClarificationTurnId?: string | null;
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
      pendingClarificationTurnId = null,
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
          pendingClarificationTurnId,
          offlineReplayed: false,
          deferTts: true,
        })
      );

      const reqStartedAt = performance.now();
      const res = await apiFetchJson<VoiceTurnResponseDto>('/api/voice/turn', {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: fd,
      });
      const latencyMs = Math.max(100, Math.round(performance.now() - reqStartedAt));
      appStore.setState({ lastVoiceLatencyMs: latencyMs });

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
        const invUpdates =
          out.updatedInventoryItems && out.updatedInventoryItems.length > 0
            ? out.updatedInventoryItems
            : out.intent === 'WALK_TALK_STOCK' && out.stockQueryItems && out.stockQueryItems.length > 0
              ? out.stockQueryItems
              : [];
        if (invUpdates.length > 0) {
          void localStore.upsertInventoryItems(invUpdates).catch(() => undefined);
        }
      }

      void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);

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
            // Fall back to local speech synthesis
          }
        }
        if (!isListeningRef.current) {
          await audioRecorder.playTtsPayload(ttsToPlay);
        }
        setSpeakingBanner((prev) => (prev === out.tts.spokenText ? null : prev));
      }
    } catch (err) {
      const errWithStatus = err as { status?: number; message?: string };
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
          errorMessage: errWithStatus.message || 'Voice samajh nahi aayi — dobara bolein.',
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
    const screenCtx = activeScreenContext(screenContextOverrideRef.current);
    const pendingClarifyId = pendingClarifyIdRef.current;
    pendingClarifyIdRef.current = null;
    screenContextOverrideRef.current = null;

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
          pendingClarificationTurnId: pendingClarifyId,
        },
        optimisticLabel: `Voice (${(clip.durationMs / 1000).toFixed(1)}s) — ${formatIstTimeLabel(recordedAtMs)}`,
        status: 'PENDING',
        retryCount: 0,
        nextRetryAtMs: recordedAtMs,
      });
      appStore.showToast('AMBER', 'Offline save ho gaya — network aate hi sync hoga.');
      return;
    }

    Earcons.thinking();
    appStore.addOptimisticVoiceTurn({
      idempotencyKey,
      createdAtMs: recordedAtMs,
      durationMs: clip.durationMs,
      status: 'PROCESSING',
      label: processingLabelForContext(screenCtx, clip.durationMs),
      screenContext: screenCtx,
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
      pendingClarificationTurnId: pendingClarifyId,
    });
  };

  const beginListening = async (opts?: MicTriggerOptions) => {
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
    pendingClarifyIdRef.current = opts?.pendingClarificationTurnId ?? null;
    screenContextOverrideRef.current = opts?.screenContextOverride ?? null;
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
      pendingClarifyIdRef.current = null;
      screenContextOverrideRef.current = null;
      dispatch({ type: 'DISMISS' });
      appStore.showToast('CRIMSON', 'Microphone permission chalu karein.');
    }
  };

  const handleMicPointerDown = async (
    e: React.PointerEvent<HTMLButtonElement>,
    opts?: MicTriggerOptions
  ) => {
    e.preventDefault();
    await beginListening(opts);
  };

  const triggerTapVoice = async (opts?: MicTriggerOptions) => {
    await beginListening(opts);
    dispatch({ type: 'POINTER_UP', nowMs: Date.now() });
  };

  const cancelRecording = async () => {
    isStartingRef.current = false;
    stopAfterStartRef.current = false;
    isListeningRef.current = false;
    pendingClarifyIdRef.current = null;
    screenContextOverrideRef.current = null;
    try {
      await audioRecorder.cancelRecording();
    } catch {
      // ignore
    }
    dispatch({ type: 'DISMISS' });
  };

  const finishRecording = async () => {
    if (isStartingRef.current) {
      stopAfterStartRef.current = true;
      return;
    }
    if (isListeningRef.current) {
      await submitAudioClip();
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
    <VoiceCaptureContext.Provider
      value={{
        orbState,
        ringScale,
        speakingBanner,
        processingCount,
        needsClarifyCount,
        currentScreenContext,
        handleMicPointerDown,
        handleMicPointerUp,
        triggerTapVoice,
        cancelRecording,
        finishRecording,
      }}
    >
      {children}
    </VoiceCaptureContext.Provider>
  );
};

export function useVoiceCapture(): VoiceCaptureContextValue {
  const ctx = useContext(VoiceCaptureContext);
  if (!ctx) throw new Error('useVoiceCapture must be used inside VoiceCaptureProvider');
  return ctx;
}
