// src/client/components/voice/QuickSwitchStrip.tsx
// 10-Second Inline Optimistic Default Quick-Change Strip (e.g. UPI assumed -> switch Cash/Udhaar in 1 tap)
import React from 'react';
import { Banknote, BookOpen, Check, Receipt, Smartphone, Sparkles } from 'lucide-react';
import type { OptimisticQuickSwitchOption } from '@shared/contracts';
import type { EntityQuickSwitchWindow } from '../../state/appStore';

interface Props {
  quickSwitch: EntityQuickSwitchWindow;
  remainingMs: number;
  onSelect: (option: OptimisticQuickSwitchOption) => void;
  compact?: boolean;
}

export const QuickSwitchStrip: React.FC<Props> = ({
  quickSwitch,
  remainingMs,
  onSelect,
  compact = false,
}) => {
  const sec = Math.max(1, Math.ceil(remainingMs / 1000));
  const pct = Math.max(0, Math.min(100, (remainingMs / Math.max(1, quickSwitch.totalMs)) * 100));

  return (
    <div
      className={
        compact
          ? 'obsidian-glass rounded-[20px] border border-[#00E5FF]/55 text-[#F8FAFC] overflow-hidden shadow-lg'
          : 'rounded-[18px] bg-[#080C14] border border-[#00E5FF]/45 text-[#F8FAFC] overflow-hidden shadow-sm'
      }
    >
      <div className="px-3 py-2 space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-[10px] font-bold tracking-wide">
          <span className="inline-flex items-center gap-1 text-[#00E5FF] truncate">
            <Sparkles className="w-3 h-3 shrink-0" />
            <span className="truncate">{quickSwitch.assumedReason}</span>
          </span>
          <span className="font-mono-telemetry text-[#00F5A0] tabular-inr shrink-0">
            {String(sec).padStart(2, '0')}s
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {quickSwitch.options.map((opt) => {
            const val = opt.patchValue;
            const isUpi = opt.patchKind === 'PAYMENT_MODE' && val === 'UPI';
            const isUdhaar = opt.patchKind === 'PAYMENT_MODE' && val === 'UDHAAR';
            const isCash = opt.patchKind === 'PAYMENT_MODE' && val === 'CASH';

            const pillClass = opt.isSelected
              ? 'bg-gradient-to-r from-[#059669] to-[#00D9F5] text-[#080C14] border-transparent shadow-xs'
              : opt.tone === 'AMBER'
                ? 'bg-[#111827] text-[#FEF3C7] border-[#F59E0B]/60 hover:border-[#FF9900]'
                : opt.tone === 'CYAN'
                  ? 'bg-[#111827] text-[#00E5FF] border-[#00E5FF]/50 hover:border-[#00E5FF]'
                  : 'bg-[#111827] text-[#E2E8F0] border-white/20 hover:border-[#00F5A0]';

            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onSelect(opt)}
                className={`px-2.5 py-1 rounded-full border text-[11px] font-bold inline-flex items-center gap-1 active:scale-95 transition-transform cursor-pointer ${pillClass}`}
              >
                {opt.isSelected ? (
                  <Check className="w-3 h-3 stroke-[2.75]" />
                ) : isUpi ? (
                  <Smartphone className="w-3 h-3" />
                ) : isUdhaar ? (
                  <BookOpen className="w-3 h-3" />
                ) : isCash ? (
                  <Banknote className="w-3 h-3" />
                ) : (
                  <Receipt className="w-3 h-3" />
                )}
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="h-[2.5px] w-full bg-white/10 overflow-hidden">
        <div
          className="h-full w-full origin-left bg-gradient-to-r from-[#00E5FF] to-[#00F5A0] transition-transform duration-200 ease-linear will-change-transform"
          style={{ transform: `scaleX(${pct / 100})` }}
        />
      </div>
    </div>
  );
};
