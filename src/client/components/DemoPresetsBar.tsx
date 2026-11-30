import {
  ChevronDown,
  ChevronUp,
  Keyboard,
  Loader2,
  Play,
  Send,
} from 'lucide-react';
import { type FormEvent, useState } from 'react';
import type { DemoPresetId, RuntimeCapabilities } from '../../shared/types';

interface DemoPresetsBarProps {
  activePreset: DemoPresetId | null;
  isSubmittingText: boolean;
  disabled: boolean;
  capabilities: RuntimeCapabilities | null;
  onRunPreset: (presetId: DemoPresetId) => void;
  onRunTextCommand: (text: string) => Promise<void>;
}

const PRIMARY_PRESETS: Array<{
  id: DemoPresetId;
  title: string;
  hint: string;
  tone: string;
}> = [
  {
    id: 'hinglish_udhaar',
    title: '1. Hinglish Udhaar',
    hint: 'Raju · ₹450 Udhaar',
    tone: 'border-orange-300 bg-orange-50/70 text-orange-950 hover:bg-orange-100 dark:border-orange-500/35 dark:bg-orange-500/10 dark:text-orange-200 dark:hover:bg-orange-500/20',
  },
  {
    id: 'kanglish_udhaar',
    title: '2. Kanglish Udhaar',
    hint: 'Suresh · ₹250 Udhaar',
    tone: 'border-amber-300 bg-amber-50/70 text-amber-950 hover:bg-amber-100 dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-amber-200 dark:hover:bg-amber-500/20',
  },
  {
    id: 'noisy_workshop',
    title: '3. Noise Check',
    hint: 'Workshop noise test',
    tone: 'border-rose-300 bg-rose-50/70 text-rose-950 hover:bg-rose-100 dark:border-rose-500/35 dark:bg-rose-500/10 dark:text-rose-200 dark:hover:bg-rose-500/20',
  },
  {
    id: 'spoken_correction',
    title: '4. Fix Amount -> ₹550',
    hint: 'Edit last bill by voice',
    tone: 'border-sky-300 bg-sky-50/70 text-sky-950 hover:bg-sky-100 dark:border-sky-500/35 dark:bg-sky-500/10 dark:text-sky-200 dark:hover:bg-sky-500/20',
  },
];

const EXTRA_SCENARIOS: Array<{
  id: DemoPresetId;
  label: string;
}> = [
  { id: 'clarify_ambiguous', label: 'Ask Mode (₹300)' },
  { id: 'settle_udhaar', label: 'Settle Sharma ₹850' },
  { id: 'tamil_cash', label: 'Tamil Cash ₹350' },
  { id: 'daily_summary', label: 'Today Hisaab' },
];

export function DemoPresetsBar({
  activePreset,
  isSubmittingText,
  disabled,
  onRunPreset,
  onRunTextCommand,
}: DemoPresetsBarProps) {
  const [expanded, setExpanded] = useState(false);
  const [commandInput, setCommandInput] = useState('');

  const handleSubmitCommand = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = commandInput.trim();
    if (!trimmed || disabled || isSubmittingText) return;
    await onRunTextCommand(trimmed);
    setCommandInput('');
  };

  return (
    <section className="rounded-2xl border border-slate-300 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="p-3.5 sm:p-4">
        {/* Always-ready Simple Type Input */}
        <form onSubmit={handleSubmitCommand} className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Keyboard className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={commandInput}
              onChange={(e) => setCommandInput(e.target.value)}
              disabled={disabled || isSubmittingText}
              placeholder='Or type a bill: e.g. "Amit se 250 cash mila, helmet"'
              aria-label="Type a voice command"
              className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-slate-50 pr-3 pl-10 text-sm font-bold text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={disabled || isSubmittingText || !commandInput.trim()}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 text-sm font-extrabold text-white transition hover:bg-slate-800 active:scale-95 disabled:opacity-45 dark:bg-orange-500 dark:hover:bg-orange-400 sm:flex-none"
            >
              {isSubmittingText ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span>Add</span>
            </button>

            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex min-h-[48px] items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-xs font-extrabold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <span>Sample Tests</span>
              {expanded ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </button>
          </div>
        </form>
      </div>

      {expanded && (
        <div className="space-y-3 border-t border-slate-200 p-4 dark:border-slate-800">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {PRIMARY_PRESETS.map((preset) => {
              const isLoading = activePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => onRunPreset(preset.id)}
                  className={`flex min-h-[54px] items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-left transition active:scale-[0.98] disabled:opacity-55 ${preset.tone}`}
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-extrabold">
                      {preset.title}
                    </div>
                    <div className="truncate text-xs font-semibold opacity-85">
                      {preset.hint}
                    </div>
                  </div>
                  {isLoading ? (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4 shrink-0 opacity-75" />
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-2">
            {EXTRA_SCENARIOS.map((item) => {
              const isLoading = activePreset === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => onRunPreset(item.id)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-bold text-slate-800 transition hover:bg-slate-100 active:scale-95 disabled:opacity-55 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  {isLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-600 dark:text-orange-400" />
                  ) : (
                    <Play className="h-3.5 w-3.5 text-orange-600 dark:text-orange-400" />
                  )}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
