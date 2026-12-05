// src/client/components/voice/AnalyticsVoiceHighlightCard.tsx
import React from 'react';
import { Sparkles, ArrowRight, MessageCircle, X } from 'lucide-react';
import type { VoiceTurnResponseDto } from '@shared/contracts';
import { appStore } from '../../state/appStore';

interface Props {
  card: NonNullable<VoiceTurnResponseDto['analyticsHighlightCard']>;
  transcript?: string | null;
  onDismiss: () => void;
}

export const AnalyticsVoiceHighlightCard: React.FC<Props> = ({
  card,
  transcript,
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
    <div className="bg-white rounded-2xl p-3.5 shadow-card border border-[#EA580C]/30 border-l-4 border-l-[#EA580C] space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FFF4ED] text-[#C2410C] text-[10px] font-extrabold uppercase tracking-wide">
            <Sparkles className="w-3 h-3" />
            <span>{card.title}</span>
          </div>
          {transcript && (
            <div className="text-[11px] text-[#3D474D] italic truncate mt-1">
              &ldquo;{transcript}&rdquo;
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss insight card"
          className="w-8 h-8 rounded-full bg-[#EFECE4] text-[#3D474D] flex items-center justify-center shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div>
        <div className="text-lg font-extrabold text-[#111618] tabular-inr leading-snug">
          {card.metricPrimary}
        </div>
        {card.metricSecondary && (
          <div className="text-xs font-semibold text-[#3D474D] mt-0.5 leading-relaxed">
            {card.metricSecondary}
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2 pt-0.5">
        {waAction && waHref && (
          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[42px] px-3 rounded-xl bg-[#0A5C36] text-white font-extrabold text-xs flex items-center gap-1.5"
          >
            <MessageCircle className="w-4 h-4" />
            <span>{waAction.buttonLabel}</span>
          </a>
        )}
        <button
          type="button"
          onClick={() =>
            appStore.openAnalyticsInsights({
              focus: card.focus,
              range: card.range,
            })
          }
          className="min-h-[42px] px-3.5 rounded-xl bg-[#FFF4ED] border border-[#EA580C]/40 text-[#C2410C] font-extrabold text-xs flex items-center gap-1.5"
        >
          <span>Poora Hisaab Dekhein</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
