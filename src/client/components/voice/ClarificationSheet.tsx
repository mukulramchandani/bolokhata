// src/client/components/voice/ClarificationSheet.tsx
// Screen 5: Obsidian-Amber Safety Net Sheet + Live Voice-Patch Bar
import React from 'react';
import { Banknote, BookOpen, Mic, Smartphone, Volume2, X } from 'lucide-react';
import type { ClarificationChip, ClarificationDraftPreview } from '@shared/contracts';
import { formatInr } from '@shared/currency';
import { useVoiceCapture } from '../../hooks/useVoiceCapture';

interface Props {
  voiceTurnId?: string;
  question: string;
  chips: ClarificationChip[];
  onSelectChip: (chip: ClarificationChip) => void;
  onDismiss: () => void;
  transcript?: string;
  draftPreview?: ClarificationDraftPreview;
  embedded?: boolean;
}

function initialsOf(name: string | null | undefined): string {
  const parts = (name || 'Bill').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0]![0]}${parts[1]![0]}`.toUpperCase();
  return (parts[0] || 'BK').slice(0, 2).toUpperCase();
}

export const ClarificationSheet: React.FC<Props> = ({
  voiceTurnId,
  question,
  chips,
  onSelectChip,
  onDismiss,
  transcript,
  draftPreview,
  embedded = false,
}) => {
  const { handleMicPointerDown, handleMicPointerUp } = useVoiceCapture();
  const isThreeCol = chips.length === 3;

  return (
    <div className={embedded ? 'space-y-2.5' : 'mx-3 mb-2 space-y-2.5'}>
      {/* Upper Draft Card */}
      {draftPreview && (
        <div className="frosted-alabaster rounded-[22px] p-3.5 border border-[#DCE4F0] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-full bg-[#FEF3C7] text-[#78350F] flex items-center justify-center font-display text-sm font-bold shrink-0">
              {initialsOf(draftPreview.partyName)}
            </div>
            <div className="min-w-0">
              <div className="font-display text-[17px] font-bold text-[#0F172A] truncate">
                {draftPreview.partyName || 'Walk-in Customer'}
              </div>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FEF3C7] text-[#78350F] text-[10px] font-bold">
                <span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B]" />
                <span>? Confirmation Chahiye</span>
              </span>
            </div>
          </div>
          {draftPreview.totalAmountPaise > 0 && (
            <p className="font-display text-[22px] font-bold text-[#0F172A] tabular-inr shrink-0">
              {formatInr(draftPreview.totalAmountPaise)}
            </p>
          )}
        </div>
      )}

      {/* Obsidian-Amber Safety Net Sheet */}
      <div className="obsidian-glass rounded-[24px] p-4 border border-[#F59E0B] text-[#F8FAFC] space-y-3 shadow-xl">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            <Volume2 className="w-5 h-5 text-[#F59E0B] shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              {transcript && (
                <div className="text-[11px] font-medium text-[#94A3B8] italic truncate">
                  &ldquo;{transcript}&rdquo;
                </div>
              )}
              <p className="text-[14px] font-semibold text-[#F8FAFC] leading-snug">{question}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close clarification"
            className="w-8 h-8 rounded-full bg-[#111827] border border-white/15 flex items-center justify-center text-[#94A3B8] shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Oversized 64px Tactile Glass Decision Tiles */}
        <div className={isThreeCol ? 'grid grid-cols-3 gap-2' : 'grid grid-cols-2 gap-2.5'}>
          {chips.map((chip) => {
            const val = String(chip.patchPayload?.value || '');
            const isUpi = val === 'UPI';
            const isUdhaar = chip.semanticTone === 'AMBER' || val === 'UDHAAR';
            const borderClass = isUpi
              ? 'border-[#00E5FF]'
              : isUdhaar
                ? 'border-[#F59E0B]'
                : 'border-[#00F5A0]';
            const accentClass = isUpi
              ? 'text-[#00E5FF]'
              : isUdhaar
                ? 'text-[#F59E0B]'
                : 'text-[#00F5A0]';
            const microLabel = isUpi
              ? 'UPI Pay'
              : isUdhaar
                ? 'Credit Ledger'
                : chip.semanticTone === 'EMERALD'
                  ? 'Cash Paid'
                  : 'Confirm';

            return (
              <button
                key={chip.chipId}
                type="button"
                onClick={() => onSelectChip(chip)}
                className={`min-h-[64px] p-2.5 rounded-[18px] bg-[#111827] border-2 ${borderClass} flex flex-col items-start justify-center gap-1 text-left active:scale-[0.96] transition-transform cursor-pointer`}
              >
                <div className={`flex items-center gap-1 ${accentClass}`}>
                  {isUpi ? (
                    <Smartphone className="w-3.5 h-3.5 shrink-0" />
                  ) : isUdhaar ? (
                    <BookOpen className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Banknote className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="text-[10px] font-bold uppercase tracking-wide truncate">
                    {microLabel}
                  </span>
                </div>
                <span
                  className={`font-semibold text-[#F8FAFC] leading-tight tabular-inr ${
                    isThreeCol ? 'text-xs' : 'text-[15px]'
                  }`}
                >
                  {chip.label}
                </span>
              </button>
            );
          })}
        </div>

        {/* Live Voice-Patch Bar */}
        <button
          type="button"
          onPointerDown={(e) =>
            void handleMicPointerDown(e, { pendingClarificationTurnId: voiceTurnId ?? null })
          }
          onPointerUp={() => void handleMicPointerUp()}
          onPointerCancel={() => void handleMicPointerUp()}
          className="w-full rounded-full bg-[#111827] border border-[#CBD5E1]/25 px-3.5 py-2 flex items-center justify-between gap-2 text-left active:scale-[0.99] transition-transform touch-none select-none cursor-pointer"
        >
          <span className="text-xs font-semibold text-[#94A3B8] truncate">
            Or speak: &lsquo;450 nahi 550 tha&rsquo;
          </span>
          <Mic className="w-4 h-4 text-[#00F5A0] shrink-0" />
        </button>
      </div>
    </div>
  );
};
