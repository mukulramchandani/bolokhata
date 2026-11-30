import { HelpCircle, Mic } from 'lucide-react';
import type { ClarificationDTO } from '../../shared/types';

interface ClarificationCardProps {
  clarification: ClarificationDTO;
  disabled: boolean;
  onSelectChip: (chipValue: string) => void;
}

export function ClarificationCard({
  clarification,
  disabled,
  onSelectChip,
}: ClarificationCardProps) {
  return (
    <section
      aria-label="Clarification Needed"
      className="rounded-2xl border-2 border-amber-500 bg-amber-50 p-4 shadow-sm dark:border-amber-500/60 dark:bg-amber-500/10"
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-white">
          <HelpCircle className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <span className="text-[11px] font-extrabold tracking-wide text-amber-800 uppercase dark:text-amber-300">
            Ek chota sa sawaal
          </span>
          <p className="mt-0.5 text-base leading-snug font-bold text-slate-900 dark:text-white">
            {clarification.question}
          </p>
        </div>
      </div>

      <div className="mt-3.5 flex flex-wrap gap-2">
        {clarification.quickChips.map((chip) => (
          <button
            key={chip.value}
            type="button"
            disabled={disabled}
            onClick={() => onSelectChip(chip.value)}
            className="min-h-[46px] flex-1 basis-[120px] rounded-xl border-[1.5px] border-amber-600 bg-white px-3.5 py-2 text-sm font-extrabold text-amber-950 shadow-xs transition hover:bg-amber-100 active:scale-[0.98] disabled:opacity-50 dark:border-amber-500/60 dark:bg-slate-900 dark:text-amber-200 dark:hover:bg-amber-500/20"
          >
            {chip.label}
          </button>
        ))}
      </div>

      <div className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-amber-900 dark:text-amber-300">
        <Mic className="h-3.5 w-3.5 shrink-0" />
        <span>Ya Mic dabakar bolkar jawab dein</span>
      </div>
    </section>
  );
}
