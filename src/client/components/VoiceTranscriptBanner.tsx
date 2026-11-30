import { ChevronDown, ChevronUp, Sparkles, Volume2 } from 'lucide-react';
import { useState } from 'react';
import { getLocaleConfig } from '../../shared/languages';
import type { VoiceTurnResponse } from '../../shared/types';

interface VoiceTranscriptBannerProps {
  turn: VoiceTurnResponse;
  isSpeaking: boolean;
  onReplay: () => void;
}

const INTENT_BADGES: Record<string, { label: string; style: string }> = {
  LOG_TRANSACTION: {
    label: 'Entry Saved',
    style:
      'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
  },
  SETTLE_UDHAAR: {
    label: 'Udhaar Settled',
    style:
      'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
  },
  CORRECT_LAST: {
    label: 'Entry Updated',
    style:
      'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30',
  },
  UNDO_LAST: {
    label: 'Entry Undone',
    style:
      'bg-slate-200 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  },
  QUERY_SUMMARY: {
    label: 'Daily Hisaab',
    style:
      'bg-indigo-100 text-indigo-800 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30',
  },
  LIST_DUE_REMINDERS: {
    label: 'Due Reminders',
    style:
      'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
  },
  CLARIFY_NEEDED: {
    label: 'Need Clarity',
    style:
      'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
  },
  NOISE_RETRY: {
    label: 'Noise Guard',
    style:
      'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
  },
};

export function VoiceTranscriptBanner({
  turn,
  isSpeaking,
  onReplay,
}: VoiceTranscriptBannerProps) {
  const [showDebug, setShowDebug] = useState(false);

  const badge = INTENT_BADGES[turn.intent] ?? {
    label: turn.intent,
    style:
      'bg-slate-100 text-slate-800 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  };
  const localeInfo = getLocaleConfig(turn.detectedLanguage);
  const geminiSec = (turn.debug.geminiMs / 1000).toFixed(1);
  const ttsSec = (turn.debug.ttsMs / 1000).toFixed(1);

  const providerLabel =
    turn.ttsProvider === 'gcp_chirp3'
      ? 'Chirp3 HD'
      : turn.ttsProvider === 'gemini_tts'
        ? 'Gemini TTS'
        : 'WebSpeech';

  const aiEngineLabel =
    turn.aiProvider === 'gemini_live'
      ? `Gemini Live: ${geminiSec}s`
      : `Demo AI (Local): ${geminiSec}s`;

  return (
    <section
      aria-live="polite"
      className="rounded-2xl border-[1.5px] border-slate-300 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${badge.style}`}
          >
            <Sparkles className="h-3 w-3" />
            {badge.label}
          </span>
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {localeInfo.label}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowDebug((s) => !s)}
            className="inline-flex items-center gap-0.5 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <span>{(turn.debug.totalMs / 1000).toFixed(1)}s</span>
            {showDebug ? (
              <ChevronUp className="h-3 w-3" />
            ) : (
              <ChevronDown className="h-3 w-3" />
            )}
          </button>

          <button
            type="button"
            onClick={onReplay}
            className={`inline-flex min-h-[36px] items-center gap-1 rounded-xl border px-2.5 text-xs font-bold transition active:scale-95 ${
              isSpeaking
                ? 'border-orange-400 bg-orange-50 text-orange-700 dark:border-orange-500/50 dark:bg-orange-500/15 dark:text-orange-300'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <Volume2
              className={`h-3.5 w-3.5 ${isSpeaking ? 'animate-pulse text-orange-600 dark:text-orange-400' : ''}`}
            />
            <span>{isSpeaking ? 'Speaking' : 'Replay'}</span>
          </button>
        </div>
      </div>

      {turn.transcript && (
        <p className="mt-2.5 text-xs font-medium text-slate-600 italic dark:text-slate-400">
          “{turn.transcript}”
        </p>
      )}

      <p className="mt-1.5 text-[15px] leading-snug font-bold text-slate-900 dark:text-white">
        {turn.spokenReply}
      </p>

      {showDebug && (
        <div className="mt-2.5 space-y-1 border-t border-slate-100 pt-2 text-[11px] font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-2">
            <span>{aiEngineLabel}</span>
            <span>·</span>
            <span>
              TTS ({providerLabel}): {ttsSec}s
            </span>
            <span>·</span>
            <span>Confidence: {Math.round(turn.confidence * 100)}%</span>
          </div>
          {turn.demoNote && (
            <div className="text-[10px] font-semibold text-amber-800 dark:text-amber-300">
              {turn.demoNote}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
