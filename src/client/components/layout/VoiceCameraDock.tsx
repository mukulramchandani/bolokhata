// src/client/components/layout/VoiceCameraDock.tsx
import React, { useEffect, useReducer, useRef } from 'react';
import { Camera, Loader2, Square, Volume2 } from 'lucide-react';
import { BoloKhataMicEmblem } from './BoloKhataLogo';
import type { ClarificationChip, VoiceTurnResponseDto } from '@shared/contracts';
import { generateUlid } from '@shared/ulid';
import { getCurrentIstDate, formatIstTimeLabel } from '@shared/istDate';
import { usePlatform } from '../../adapters/PlatformProvider';
import { Earcons } from '../../adapters/media/earconsAndHaptics';
import { transitionVoiceOrb } from '../../state/voiceOrbMachine';
import { apiFetchJson, appStore, fetchAndHydrateBootstrap, useAppState } from '../../state/appStore';
import { ClarificationSheet } from '../voice/ClarificationSheet';
import { UndoCountdownBar } from '../voice/UndoCountdownBar';

interface Props {
  onOpenCameraSnap: () => void;
  onEditEntity: (entityType: 'TRANSACTION' | 'JOB_CARD' | 'EXPENSE', entityId: string) => void;
}

export const VoiceCameraDock: React.FC<Props> = ({ onOpenCameraSnap, onEditEntity }) => {
  const { audioRecorder, localStore, syncCoordinator } = usePlatform();
  const appState = useAppState();
  const [orbState, dispatch] = useReducer(transitionVoiceOrb, { phase: 'IDLE' });
  const isListeningRef = useRef(false);
  const pointerDownAtRef = useRef(0);

  // 10-second Undo countdown timer
  useEffect(() => {
    if (orbState.phase !== 'UNDO_COUNTDOWN_10S') return;
    const timer = window.setInterval(() => {
      dispatch({ type: 'TICK_UNDO', deltaMs: 250 });
    }, 250);
    return () => window.clearInterval(timer);
  }, [orbState.phase]);

  const activeScreenContext = (): 'ONBOARDING' | 'HOME' | 'JOB_CARDS' | 'PARTY_DETAIL' | 'INVENTORY' | 'GALLA' => {
    if (appState.focusedPartyId) return 'PARTY_DETAIL';
    if (appState.activeTab === 'GALLA') return 'GALLA';
    if (appState.activeTab === 'SECONDARY') {
      return appState.shop?.primaryVerticalMode === 'SERVICE_JOB_CARDS' ? 'JOB_CARDS' : 'INVENTORY';
    }
    return 'HOME';
  };

  const submitAudioClip = async () => {
    if (!isListeningRef.current) return;
    isListeningRef.current = false;

    const clip = await audioRecorder.stopRecording();
    if (clip.discardedAsShortTap) {
      dispatch({ type: 'ACCIDENTAL_SHORT_TAP' });
      appStore.showToast('AMBER', 'Mic daba kar boliye ya ek tap karke bolne ke baad rukiye.');
      return;
    }

    const shop = appState.shop;
    if (!shop) {
      dispatch({ type: 'DISMISS' });
      return;
    }

    const idempotencyKey = generateUlid();
    const businessDateIst = getCurrentIstDate();
    const recordedAtMs = Date.now();

    if (!appState.isOnline) {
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
          activeScreenContext: activeScreenContext(),
          focusedPartyId: appState.focusedPartyId,
          focusedJobCardId: appState.focusedJobCardId,
        },
        optimisticLabel: `Voice (${(clip.durationMs / 1000).toFixed(1)}s) — ${formatIstTimeLabel(recordedAtMs)}`,
        status: 'PENDING',
        retryCount: 0,
        nextRetryAtMs: recordedAtMs,
      });
      dispatch({
        type: 'QUEUED_OFFLINE',
        idempotencyKey,
        pendingCount: appState.outboundQueue.length + 1,
      });
      appStore.showToast('AMBER', 'Offline save ho gaya — network aate hi sync hoga.');
      return;
    }

    Earcons.thinking();
    dispatch({ type: 'START_THINKING', idempotencyKey, durationMs: clip.durationMs });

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
          activeScreenContext: activeScreenContext(),
          focusedPartyId: appState.focusedPartyId,
          focusedJobCardId: appState.focusedJobCardId,
          offlineReplayed: false,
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
      else Earcons.committed();

      if (out.committedTransaction || out.updatedJobCard) {
        appStore.setState({ firstBillSavedOnce: true });
      }
      if (out.stagedStockIn) {
        appStore.setState({ verifyStagingSheetId: out.stagedStockIn.id });
      }
      if (out.whatsappReadyAction) {
        appStore.showToast('EMERALD', `${out.tts.spokenText}`);
      }

      dispatch({ type: 'API_RESOLVED', response: out });
      void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);

      if (out.tts.mode !== 'SUPPRESSED_OFFLINE_REPLAY') {
        await audioRecorder.playTtsPayload(out.tts);
        dispatch({ type: 'TTS_ENDED' });
      }
    } catch (err) {
      const errWithStatus = err as { status?: number; message?: string };
      // Only queue on network/5xx failures, not 4xx quota/validation errors
      if (!errWithStatus.status || errWithStatus.status >= 500) {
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
            activeScreenContext: activeScreenContext(),
            focusedPartyId: appState.focusedPartyId,
            focusedJobCardId: appState.focusedJobCardId,
          },
          optimisticLabel: `Voice (${(clip.durationMs / 1000).toFixed(1)}s) — ${formatIstTimeLabel(recordedAtMs)}`,
          status: 'PENDING',
          retryCount: 0,
          nextRetryAtMs: recordedAtMs + 2000,
        });
        dispatch({ type: 'DISMISS' });
        appStore.showToast('AMBER', 'Network slow hai — bill queue mein surakshit hai.');
      } else {
        dispatch({ type: 'DISMISS' });
        appStore.showToast('CRIMSON', errWithStatus.message || 'Voice turn error');
      }
    }
  };

  const handleMicPointerDown = async (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    // Synchronous Safari/Chrome AudioContext unlock inside user gesture BEFORE any await!
    audioRecorder.unlockAudioSync();

    if (orbState.phase === 'LISTENING' && orbState.mode === 'TAP_TOGGLE') {
      await submitAudioClip();
      return;
    }
    if (orbState.phase === 'THINKING') return;

    const nowMs = Date.now();
    pointerDownAtRef.current = nowMs;
    isListeningRef.current = true;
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
    } catch {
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
      await submitAudioClip();
    }
  };

  const handleSelectChip = async (chip: ClarificationChip) => {
    if (orbState.phase !== 'CLARIFICATION_CHIPS') return;
    const turnId = orbState.turnId;
    dispatch({ type: 'CHIP_SELECTED', chip });

    try {
      const res = await apiFetchJson<VoiceTurnResponseDto>('/api/voice/clarify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idempotencyKey: generateUlid(),
          pendingTurnId: turnId,
          chosenField: String(chip.patchPayload.field || 'payment_mode'),
          value: String(chip.patchPayload.value || ''),
          businessDateIst: getCurrentIstDate(),
        }),
      });
      Earcons.committed();
      dispatch({ type: 'API_RESOLVED', response: res.data });
      void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);
      await audioRecorder.playTtsPayload(res.data.tts);
      dispatch({ type: 'TTS_ENDED' });
    } catch (err) {
      dispatch({ type: 'DISMISS' });
      appStore.showToast('CRIMSON', err instanceof Error ? err.message : 'Clarify error');
    }
  };

  const handleUndo = async () => {
    if (orbState.phase !== 'UNDO_COUNTDOWN_10S') return;
    const { entityType, entityId } = orbState;
    Earcons.undoTapped();
    dispatch({ type: 'UNDO_TAPPED' });
    try {
      const path =
        entityType === 'EXPENSE'
          ? `/api/expenses/${encodeURIComponent(entityId)}/undo`
          : `/api/transactions/${encodeURIComponent(entityId)}/undo`;
      await apiFetchJson(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: '10s_bar_undo' }),
      });
      appStore.showToast('AMBER', 'Pichhla bill undo kar diya gaya.');
      void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);
    } catch (err) {
      appStore.showToast('CRIMSON', err instanceof Error ? err.message : 'Undo failed');
    }
  };

  const ringScale =
    orbState.phase === 'LISTENING'
      ? 1 + Math.max(0.05, Math.min(0.45, (orbState.rmsDb + 55) / 75))
      : 1;

  return (
    <div className="no-print pointer-events-none fixed bottom-[60px] left-0 right-0 z-30 max-w-md mx-auto">
      <div className="pointer-events-auto">
        {orbState.phase === 'CLARIFICATION_CHIPS' && (
          <ClarificationSheet
            question={orbState.question}
            chips={orbState.chips}
            onSelectChip={(chip) => void handleSelectChip(chip)}
            onDismiss={() => dispatch({ type: 'DISMISS' })}
          />
        )}

        {orbState.phase === 'UNDO_COUNTDOWN_10S' && (
          <UndoCountdownBar
            label={orbState.label}
            remainingMs={orbState.remainingMs}
            totalMs={orbState.totalMs}
            onUndo={() => void handleUndo()}
            onEdit={() => {
              const { entityType, entityId } = orbState;
              dispatch({ type: 'DISMISS' });
              onEditEntity(entityType, entityId);
            }}
          />
        )}

        {orbState.phase === 'SPEAKING' && (
          <div className="mx-3 mb-2 px-3.5 py-2.5 rounded-[14px] bg-[#066E43] text-white shadow-lg flex items-center gap-2 text-sm font-bold">
            <Volume2 className="w-4 h-4 shrink-0 animate-pulse" />
            <span>{orbState.spokenText}</span>
          </div>
        )}

        {orbState.phase === 'LISTENING' && (
          <div className="mx-auto w-fit mb-2 px-3.5 py-1 rounded-full bg-[#D9480F] text-white text-xs font-bold shadow">
            {orbState.mode === 'HOLD'
              ? 'Bolte rahiye — chhodne par save hoga'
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
            aria-label="Bolo Voice Button"
            className={`relative w-[68px] h-[68px] rounded-full text-white flex flex-col items-center justify-center shadow-lg ring-4 ring-white transition-colors select-none touch-none ${
              orbState.phase === 'LISTENING'
                ? 'bg-[#DC2626]'
                : orbState.phase === 'THINKING'
                  ? 'bg-[#D97706]'
                  : 'bg-gradient-to-br from-[#F97316] to-[#C2410C] animate-orb-idle'
            }`}
          >
            {orbState.phase === 'THINKING' ? (
              <Loader2 className="w-7 h-7 animate-spin" />
            ) : orbState.phase === 'LISTENING' ? (
              <Square className="w-6 h-6 fill-current" />
            ) : (
              <BoloKhataMicEmblem size={42} rupeeColor="#EA580C" />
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
