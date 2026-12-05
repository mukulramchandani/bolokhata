// src/client/components/voice/ClarificationSheet.tsx
import React from 'react';
import { HelpCircle, X } from 'lucide-react';
import type { ClarificationChip } from '@shared/contracts';

interface Props {
  question: string;
  chips: ClarificationChip[];
  onSelectChip: (chip: ClarificationChip) => void;
  onDismiss: () => void;
  transcript?: string;
  embedded?: boolean;
}

export const ClarificationSheet: React.FC<Props> = ({
  question,
  chips,
  onSelectChip,
  onDismiss,
  transcript,
  embedded = false,
}) => {
  const isThreeCol = chips.length === 3;
  return (
    <div
      className={
        embedded
          ? 'rounded-[14px] bg-[#FFF2E0] border-2 border-[#B85600] p-3.5 shadow-card space-y-2.5'
          : 'mx-3 mb-2 rounded-[14px] bg-[#FFF2E0] border-2 border-[#B85600] p-3.5 shadow-lg space-y-3'
      }
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          {transcript && (
            <div className="text-xs font-semibold text-[#7A3700]/85 italic truncate">
              &ldquo;{transcript}&rdquo;
            </div>
          )}
          <div className="flex items-start gap-2 text-[#7A3700] font-bold text-base">
            <HelpCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <span>{question}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Close clarification"
          className="p-1 text-[#7A3700]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className={isThreeCol ? 'grid grid-cols-3 gap-2' : 'grid grid-cols-2 gap-2.5'}>
        {chips.map((chip) => {
          const isUpi = chip.patchPayload?.value === 'UPI';
          const toneClass = isUpi
            ? 'bg-[#0F766E] text-white'
            : chip.semanticTone === 'EMERALD'
              ? 'bg-[#066E43] text-white'
              : chip.semanticTone === 'AMBER'
                ? 'bg-[#B85600] text-white'
                : 'bg-white text-[#111618] border-2 border-[#111618]';
          return (
            <button
              key={chip.chipId}
              type="button"
              onClick={() => onSelectChip(chip)}
              className={`min-h-[50px] px-2.5 py-2 rounded-xl font-bold leading-snug shadow-sm active:scale-[0.97] transition-transform ${
                isThreeCol ? 'text-xs' : 'text-base'
              } ${toneClass}`}
            >
              {chip.label}
            </button>
          );
        })}
      </div>
    </div>
  );
};
