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
      'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
  },
  SETTLE_UDHAAR: {
    label: 'Udhaar Settled',
    style:
      'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
  },
  CORRECT_LAST: {
    label: 'Entry Updated',
    style:
      'bg-sky-100 text-sky-900 border-sky-300 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30',
  },
  UNDO_LAST: {
    label: 'Entry Undone',
    style:
      'bg-slate-200 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  },
  QUERY_SUMMARY: {
    label: 'Daily Hisaab',
    style:
      'bg-indigo-100 text-indigo-900 border-indigo-300 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30',
  },
  LIST_DUE_REMINDERS: {
    label: 'Due Reminders',
    style:
      'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
  },
  CLARIFY_NEEDED: {
    label: 'Need Clarity',
    style:
      'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
  },
  NOISE_RETRY: {
    label: 'Speak Again',
    style:
      'bg-rose-100 text-rose-900 border-rose-300 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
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
        : 'Browser Voice';

  const aiEngineLabel =
    turn.aiProvider === 'gemini_live'
      ? `Gemini Voice AI: ${geminiSec}s`
      : `Built-in Local Engine: ${geminiSec}s`;

  return (
    <section
      aria-live="polite"
      className="rounded-2xl border-2 border-slate-300 bg-white p-4 shadow-xs dark:border-slate-700 dark:bg-slate-900 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-extrabold ${badge.style}`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            {badge.label}
          </span>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
            {localeInfo.label}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onReplay}
            className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border px-3.5 text-sm font-extrabold transition active:scale-95 ${
              isSpeaking
                ? 'border-orange-400 bg-orange-50 text-orange-800 dark:border-orange-500/50 dark:bg-orange-500/15 dark:text-orange-300'
                : 'border-slate-300 bg-slate-50 text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            <Volume2
              className={`h-4 w-4 ${isSpeaking ? 'animate-pulse text-orange-600 dark:text-orange-400' : ''}`}
            />
            <span>{isSpeaking ? 'Speaking…' : 'Listen Again'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowDebug((s) => !s)}
            className="inline-flex min-h-[42px] items-center gap-1 rounded-xl px-2.5 text-xs font-bold text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <span>Details</span>
            {showDebug ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {turn.transcript && (
        <p className="mt-3 text-sm font-semibold text-slate-600 italic dark:text-slate-300">
          You said: “{turn.transcript}”
        </p>
      )}

      <p className="mt-1.5 text-base leading-snug font-extrabold text-slate-900 dark:text-white sm:text-lg">
        {turn.spokenReply}
      </p>

      {showDebug && (
        <div className="mt-3 space-y-1 border-t border-slate-200 pt-2.5 text-xs font-semibold text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-2">
            <span>{aiEngineLabel}</span>
            <span>·</span>
            <span>
              Speech ({providerLabel}): {ttsSec}s
            </span>
          </div>
          {turn.demoNote && (
            <div className="text-xs font-bold text-amber-800 dark:text-amber-300">
              {turn.demoNote}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
