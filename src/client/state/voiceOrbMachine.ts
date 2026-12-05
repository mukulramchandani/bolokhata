// src/client/state/voiceOrbMachine.ts
// Deterministic Voice Orb & 10-Second Undo State Machine (Section 8.3)

import type { ClarificationChip, VoiceTurnResponseDto } from '@shared/contracts';

export type VoiceOrbState =
  | { phase: 'IDLE' }
  | {
      phase: 'LISTENING';
      startedAtMs: number;
      rmsDb: number;
      silenceElapsedMs: number;
      mode: 'HOLD' | 'TAP_TOGGLE';
    }
  | { phase: 'THINKING'; idempotencyKey: string; uploadedDurationMs: number }
  | {
      phase: 'SPEAKING';
      turnId: string;
      spokenText: string;
      audioSource: 'BUFFER' | 'WEBSPEECH';
      pendingResponse: VoiceTurnResponseDto;
    }
  | {
      phase: 'CLARIFICATION_CHIPS';
      turnId: string;
      question: string;
      chips: [ClarificationChip, ClarificationChip];
    }
  | {
      phase: 'UNDO_COUNTDOWN_10S';
      entityType: 'TRANSACTION' | 'JOB_CARD' | 'EXPENSE';
      entityId: string;
      remainingMs: number;
      totalMs: number;
      label: string;
    }
  | { phase: 'VERIFY_STAGING'; stagingId: string; mismatchPaise: number }
  | { phase: 'OFFLINE_QUEUED'; idempotencyKey: string; pendingCount: number };

export type VoiceOrbEvent =
  | { type: 'POINTER_DOWN'; nowMs: number }
  | { type: 'POINTER_UP'; nowMs: number }
  | { type: 'RMS_TICK'; rmsDb: number; speechDetected: boolean; silenceElapsedMs: number }
  | { type: 'SILENCE_AUTO_STOP'; idempotencyKey: string; durationMs: number }
  | { type: 'ACCIDENTAL_SHORT_TAP' }
  | { type: 'START_THINKING'; idempotencyKey: string; durationMs: number }
  | { type: 'QUEUED_OFFLINE'; idempotencyKey: string; pendingCount: number }
  | { type: 'API_RESOLVED'; response: VoiceTurnResponseDto }
  | { type: 'TTS_ENDED' }
  | { type: 'CHIP_SELECTED'; chip: ClarificationChip }
  | { type: 'UNDO_TAPPED' }
  | { type: 'TICK_UNDO'; deltaMs: number }
  | { type: 'COUNTDOWN_EXPIRED' }
  | { type: 'DISMISS' };

export function transitionVoiceOrb(state: VoiceOrbState, event: VoiceOrbEvent): VoiceOrbState {
  switch (event.type) {
    case 'POINTER_DOWN':
      return {
        phase: 'LISTENING',
        startedAtMs: event.nowMs,
        rmsDb: -55,
        silenceElapsedMs: 0,
        mode: 'HOLD',
      };

    case 'RMS_TICK':
      if (state.phase !== 'LISTENING') return state;
      return {
        ...state,
        rmsDb: event.rmsDb,
        silenceElapsedMs: event.silenceElapsedMs,
      };

    case 'POINTER_UP':
      if (state.phase !== 'LISTENING') return state;
      if (event.nowMs - state.startedAtMs < 400) {
        return { ...state, mode: 'TAP_TOGGLE' };
      }
      return state;

    case 'ACCIDENTAL_SHORT_TAP':
      return { phase: 'IDLE' };

    case 'START_THINKING':
    case 'SILENCE_AUTO_STOP':
      return {
        phase: 'THINKING',
        idempotencyKey: event.idempotencyKey,
        uploadedDurationMs: event.durationMs,
      };

    case 'QUEUED_OFFLINE':
      return {
        phase: 'OFFLINE_QUEUED',
        idempotencyKey: event.idempotencyKey,
        pendingCount: event.pendingCount,
      };

    case 'API_RESOLVED': {
      const r = event.response;
      if (r.gateOutcome === 'CLARIFICATION_ASKED' && r.clarificationChips) {
        return {
          phase: 'CLARIFICATION_CHIPS',
          turnId: r.voiceTurnId,
          question: r.clarificationQuestion ?? r.tts.spokenText,
          chips: r.clarificationChips,
        };
      }
      if (r.gateOutcome === 'STAGED_FOR_VERIFY' && r.stagedStockIn) {
        return {
          phase: 'VERIFY_STAGING',
          stagingId: r.stagedStockIn.id,
          mismatchPaise: r.stagedStockIn.mathMismatchPaise,
        };
      }
      if (r.tts.mode !== 'SUPPRESSED_OFFLINE_REPLAY') {
        return {
          phase: 'SPEAKING',
          turnId: r.voiceTurnId,
          spokenText: r.tts.spokenText,
          audioSource: r.tts.mode === 'INLINE_AUDIO_B64' ? 'BUFFER' : 'WEBSPEECH',
          pendingResponse: r,
        };
      }
      if (r.undoToken) {
        return {
          phase: 'UNDO_COUNTDOWN_10S',
          entityType: r.undoToken.entityType,
          entityId: r.undoToken.entityId,
          remainingMs: 10_000,
          totalMs: 10_000,
          label: r.committedTransaction
            ? `${r.committedTransaction.partyName || 'Bill'} saved`
            : 'Saved',
        };
      }
      return { phase: 'IDLE' };
    }

    case 'TTS_ENDED': {
      if (state.phase !== 'SPEAKING') return state;
      const r = state.pendingResponse;
      if (r.undoToken) {
        return {
          phase: 'UNDO_COUNTDOWN_10S',
          entityType: r.undoToken.entityType,
          entityId: r.undoToken.entityId,
          remainingMs: Math.max(2000, r.undoToken.expiresAtMs - Date.now()),
          totalMs: 10_000,
          label: r.committedTransaction
            ? `${r.committedTransaction.partyName || 'Bill'}`
            : r.createdExpense
              ? r.createdExpense.description
              : 'Entry',
        };
      }
      return { phase: 'IDLE' };
    }

    case 'TICK_UNDO': {
      if (state.phase !== 'UNDO_COUNTDOWN_10S') return state;
      const nextRemaining = state.remainingMs - event.deltaMs;
      if (nextRemaining <= 0) return { phase: 'IDLE' };
      return { ...state, remainingMs: nextRemaining };
    }

    case 'CHIP_SELECTED':
      return {
        phase: 'THINKING',
        idempotencyKey: 'clarify',
        uploadedDurationMs: 0,
      };

    case 'UNDO_TAPPED':
    case 'COUNTDOWN_EXPIRED':
    case 'DISMISS':
      return { phase: 'IDLE' };

    default:
      return state;
  }
}
