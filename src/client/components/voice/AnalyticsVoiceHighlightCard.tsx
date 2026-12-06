// src/client/components/voice/AnalyticsVoiceHighlightCard.tsx
import React from 'react';
import { Sparkles, ArrowRight, MessageCircle, X } from 'lucide-react';
import type { VoiceTurnResponseDto } from '@shared/contracts';
import { appStore } from '../../state/appStore';

interface Props {
  card: NonNullable<VoiceTurnResponseDto['analyticsHighlightCard']>;
  transcript?: string | null;
  hideDeepLink?: boolean;
  onDismiss: () => void;
}

export const AnalyticsVoiceHighlightCard: React.FC<Props> = ({
  card,
  transcript,
  hideDeepLink = false,
  onDismiss,
}) => {
  const waAction = card.reorderWhatsappAction;
  const waHref = waAction
    ? (() => {
        const digits = (waAction.supplierPhoneE164 || '').replace(/[^0-9]/g, '');
        const text = encodeURIComponent(waAction.messageBody);
        return digits ? `https://wa.me/${digits}?text=${text}` : `https://wa.me/?text=${text}`;
      })()
    : null;

  return (
    <div className="obsidian-glass rounded-[24px] p-4 border border-[#00E5FF] text-[#F8FAFC] space-y-3 shadow-lg">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#111827] border border-[#00E5FF] text-[#00E5FF] text-[10px] font-bold uppercase tracking-wider">
            <Sparkles className="w-3 h-3" />
            <span>{card.title}</span>
          </div>
          {transcript && (
            <div className="text-[11px] text-[#94A3B8] italic truncate mt-1">
              &ldquo;{transcript}&rdquo;
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss insight card"
          className="w-8 h-8 rounded-full bg-[#111827] border border-white/15 text-[#94A3B8] flex items-center justify-center shrink-0 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div>
        <div className="font-display text-lg font-bold text-[#00F5A0] tabular-inr leading-snug">
          {card.metricPrimary}
        </div>
        {card.metricSecondary && (
          <div className="text-xs font-medium text-[#E2E8F0] mt-0.5 leading-relaxed">
            {card.metricSecondary}
          </div>
        )}
      </div>

      {(waAction || !hideDeepLink) && (
        <div className="flex flex-wrap gap-2">
          {waAction && waHref && (
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[40px] px-3.5 rounded-full bg-[#047857] text-white font-bold text-xs flex items-center gap-1.5"
            >
              <MessageCircle className="w-3.5 h-3.5 text-[#00F5A0]" />
              <span>{waAction.buttonLabel}</span>
            </a>
          )}
          {!hideDeepLink && (
            <button
              type="button"
              onClick={() =>
                appStore.openAnalyticsInsights({
                  focus: card.focus,
                  range: card.range,
                })
              }
              className="min-h-[40px] px-3.5 rounded-full bg-[#111827] border border-[#00E5FF] text-[#00E5FF] font-bold text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <span>Poora Hisaab Dekhein</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
};
