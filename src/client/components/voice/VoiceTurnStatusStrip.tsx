// src/client/components/voice/VoiceTurnStatusStrip.tsx
// Renders active voice turn states, AI Analytics highlight cards, and spoken replies in-place across screens
import React from 'react';
import { AlertCircle, Loader2, Sparkles, X } from 'lucide-react';
import type { VoiceScreenContext } from '@shared/contracts';
import { formatIstTimeLabel } from '@shared/istDate';
import { usePlatform } from '../../adapters/PlatformProvider';
import { appStore, useAppState } from '../../state/appStore';
import { resolveVoiceClarificationChip } from '../../state/voiceClarifyActions';
import { BoloKhataMicEmblem } from '../layout/BoloKhataLogo';
import { AnalyticsVoiceHighlightCard } from './AnalyticsVoiceHighlightCard';
import { ClarificationSheet } from './ClarificationSheet';

interface Props {
  currentScreen: VoiceScreenContext;
  hideInsightsDeepLink?: boolean;
}

function errorHeadlineForTurn(
  turnScreen: VoiceScreenContext | undefined,
  fallbackScreen: VoiceScreenContext,
): string {
  const ctx = turnScreen ?? fallbackScreen;
  switch (ctx) {
    case 'ANALYTICS':
      return 'AI Analytics sawal poora nahi ho paya';
    case 'GALLA':
      return 'Galla voice command poori nahi ho payi';
    case 'INVENTORY':
      return 'Stock voice update poora nahi ho paya';
    case 'KHATA':
    case 'PARTY_DETAIL':
      return 'Khata voice command poori nahi ho payi';
    case 'JOB_CARDS':
      return 'Job voice command poori nahi ho payi';
    default:
      return 'Voice request poori nahi ho payi';
  }
}

export const VoiceTurnStatusStrip: React.FC<Props> = ({
  currentScreen,
  hideInsightsDeepLink = false,
}) => {
  const { audioRecorder, localStore } = usePlatform();
  const {
    optimisticVoiceTurns,
    latestAnalyticsHighlight,
    latestAnalyticsHighlightTranscript,
    latestVoiceReply,
  } = useAppState();

  const hasContent =
    optimisticVoiceTurns.length > 0 ||
    Boolean(latestAnalyticsHighlight) ||
    Boolean(latestVoiceReply);

  if (!hasContent) return null;

  return (
    <div className="space-y-2.5">
      {optimisticVoiceTurns.length > 0 && (
        <div className="space-y-2.5">
          {optimisticVoiceTurns.map((turn) => {
            if (turn.status === 'NEEDS_CLARIFICATION' && turn.chips) {
              return (
                <ClarificationSheet
                  key={turn.idempotencyKey}
                  embedded
                  voiceTurnId={turn.voiceTurnId}
                  transcript={turn.transcript}
                  question={turn.question || 'Confirm karein:'}
                  chips={turn.chips}
                  draftPreview={turn.draftPreview}
                  onSelectChip={(chip) =>
                    resolveVoiceClarificationChip({
                      turn,
                      chip,
                      audioRecorder,
                      localStore,
                    })
                  }
                  onDismiss={() => appStore.removeOptimisticVoiceTurn(turn.idempotencyKey)}
                />
              );
            }

            if (turn.status === 'ERROR') {
              return (
                <div
                  key={turn.idempotencyKey}
                  className="frosted-alabaster rounded-[20px] p-3 border-2 border-[#F43F5E] flex items-start justify-between gap-2"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5 text-[#881337] font-bold text-xs">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{errorHeadlineForTurn(turn.screenContext, currentScreen)}</span>
                    </div>
                    {turn.transcript && (
                      <div className="text-[11px] text-[#881337]/85 italic truncate">
                        &ldquo;{turn.transcript}&rdquo;
                      </div>
                    )}
                    <div className="text-xs font-semibold text-[#881337]">
                      {turn.errorMessage || 'Dobara saaf aawaz mein bolein.'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => appStore.removeOptimisticVoiceTurn(turn.idempotencyKey)}
                    aria-label="Dismiss failed voice turn"
                    className="p-1 text-[#881337] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              );
            }

            return (
              <div
                key={turn.idempotencyKey}
                className="obsidian-glass rounded-[22px] p-3 border border-[#00E5FF] text-[#F8FAFC] flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-full liquid-orb-emerald border border-white/25 flex items-center justify-center shrink-0 animate-pulse">
                    <BoloKhataMicEmblem size={28} rupeeColor="#00A870" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-bold text-xs text-[#F8FAFC]">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00F5A0] shrink-0" />
                      <span className="truncate">{turn.label}</span>
                    </div>
                    <div className="text-[11px] text-[#94A3B8]">
                      {formatIstTimeLabel(turn.createdAtMs)} • Jawab taiyaar ho raha hai
                    </div>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-[#111827] border border-[#00F5A0]/50 text-[#00F5A0] text-[10px] font-bold shrink-0">
                  Processing
                </span>
              </div>
            );
          })}
        </div>
      )}

      {latestAnalyticsHighlight && (
        <AnalyticsVoiceHighlightCard
          card={latestAnalyticsHighlight}
          transcript={latestAnalyticsHighlightTranscript}
          hideDeepLink={hideInsightsDeepLink}
          onDismiss={() => appStore.clearLatestAnalyticsHighlight()}
        />
      )}

      {!latestAnalyticsHighlight && latestVoiceReply && (
        <div className="obsidian-glass rounded-[22px] p-3.5 border border-[#00E5FF]/60 text-[#F8FAFC] flex items-start justify-between gap-2.5 shadow-lg">
          <div className="min-w-0 space-y-1">
            <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#111827] border border-[#00E5FF]/50 text-[#00E5FF] text-[10px] font-bold uppercase tracking-wider">
              <Sparkles className="w-3 h-3" />
              <span>AI Jawab</span>
            </div>
            {latestVoiceReply.transcript && (
              <div className="text-[11px] text-[#94A3B8] italic truncate">
                &ldquo;{latestVoiceReply.transcript}&rdquo;
              </div>
            )}
            <div className="text-sm font-semibold text-[#00F5A0] leading-snug">
              {latestVoiceReply.spokenText}
            </div>
          </div>
          <button
            type="button"
            onClick={() => appStore.clearLatestAnalyticsHighlight()}
            aria-label="Dismiss AI reply"
            className="w-7 h-7 rounded-full bg-white/10 text-slate-300 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
