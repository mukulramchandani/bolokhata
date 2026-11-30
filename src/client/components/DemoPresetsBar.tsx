import {
  ChevronDown,
  ChevronUp,
  Info,
  Loader2,
  Play,
  Send,
  Sparkles,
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
    hint: 'Raju · 2x PVC pipe, Valve · ₹450',
    tone: 'border-orange-300 bg-orange-50/70 text-orange-950 hover:bg-orange-100 dark:border-orange-500/35 dark:bg-orange-500/10 dark:text-orange-200 dark:hover:bg-orange-500/20',
  },
  {
    id: 'kanglish_udhaar',
    title: '2. Kanglish Udhaar',
    hint: 'Suresh · Spark plug · ₹250',
    tone: 'border-amber-300 bg-amber-50/70 text-amber-950 hover:bg-amber-100 dark:border-amber-500/35 dark:bg-amber-500/10 dark:text-amber-200 dark:hover:bg-amber-500/20',
  },
  {
    id: 'noisy_workshop',
    title: '3. Noisy Workshop',
    hint: 'Engine noise guard test',
    tone: 'border-rose-300 bg-rose-50/70 text-rose-950 hover:bg-rose-100 dark:border-rose-500/35 dark:bg-rose-500/10 dark:text-rose-200 dark:hover:bg-rose-500/20',
  },
  {
    id: 'spoken_correction',
    title: '4. Fix Amount -> ₹550',
    hint: 'Patch latest entry via voice',
    tone: 'border-sky-300 bg-sky-50/70 text-sky-950 hover:bg-sky-100 dark:border-sky-500/35 dark:bg-sky-500/10 dark:text-sky-200 dark:hover:bg-sky-500/20',
  },
];

const EXTRA_SCENARIOS: Array<{
  id: DemoPresetId;
  label: string;
}> = [
  { id: 'clarify_ambiguous', label: 'Clarify Mode (₹300)' },
  { id: 'settle_udhaar', label: 'Settle Sharma ₹850' },
  { id: 'tamil_cash', label: 'Tamil Brake Shoe ₹350' },
  { id: 'daily_summary', label: 'Today Hisaab' },
];

const QUICK_PHRASE_EXAMPLES = [
  'Amit se 250 cash mila, helmet',
  'Vikram Singh ko 600 udhaar, 2 cement bag',
  'Deepak se 650 UPI mila, 2 LED bulb aur 1 extension board',
];

export function DemoPresetsBar({
  activePreset,
  isSubmittingText,
  disabled,
  capabilities,
  onRunPreset,
  onRunTextCommand,
}: DemoPresetsBarProps) {
  const [expanded, setExpanded] = useState(true);
  const [commandInput, setCommandInput] = useState('');
  const isPrototype = capabilities?.aiMode !== 'gemini_live';

  const handleSubmitCommand = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = commandInput.trim();
    if (!trimmed || disabled || isSubmittingText) return;
    await onRunTextCommand(trimmed);
    setCommandInput('');
  };

  return (
    <section className="rounded-2xl border-[1.5px] border-slate-300 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex min-h-[46px] w-full items-center justify-between px-4 py-2.5 text-left"
      >
        <div className="flex items-center gap-2">
          <span className="inline-flex h-2 w-2 rounded-full bg-orange-500" />
          <span className="text-xs font-extrabold tracking-wide text-slate-800 uppercase dark:text-slate-100">
            Demo Presets &amp; Voice Simulator
          </span>
        </div>
        {expanded ? (
          <ChevronUp className="h-4 w-4 text-slate-500 dark:text-slate-400" />
        ) : (
          <ChevronDown className="h-4 w-4 text-slate-500 dark:text-slate-400" />
        )}
      </button>

      {expanded && (
        <div className="space-y-3 border-t border-slate-200 p-3.5 dark:border-slate-800">
          {capabilities && isPrototype && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-[11px] font-semibold text-amber-950 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-400" />
              <span>
                <strong>Prototype Mode (No API Key):</strong> Every customer
                name, item bought/sold, clarification &amp; analytics update works
                via built-in local NLU + SQLite.
              </span>
            </div>
          )}

          {/* Primary 4 Judge Demo Presets */}
          <div className="grid grid-cols-2 gap-2.5">
            {PRIMARY_PRESETS.map((preset) => {
              const isLoading = activePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => onRunPreset(preset.id)}
                  className={`flex min-h-[54px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition active:scale-[0.98] disabled:opacity-55 ${preset.tone}`}
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-extrabold">
                      {preset.title}
                    </div>
                    <div className="truncate text-[10px] font-semibold opacity-80">
                      {preset.hint}
                    </div>
                  </div>
                  {isLoading ? (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5 shrink-0 opacity-75" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Secondary Flow Pills */}
          <div className="flex flex-wrap gap-1.5">
            {EXTRA_SCENARIOS.map((item) => {
              const isLoading = activePreset === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => onRunPreset(item.id)}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-800 transition hover:bg-slate-100 active:scale-95 disabled:opacity-55 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  {isLoading ? (
                    <Loader2 className="h-3 w-3 animate-spin text-orange-600 dark:text-orange-400" />
                  ) : (
                    <Play className="h-2.5 w-2.5 text-orange-600 dark:text-orange-400" />
                  )}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {/* Interactive Custom Voice Command Simulator */}
          <form onSubmit={handleSubmitCommand} className="flex gap-2">
            <input
              type="text"
              value={commandInput}
              onChange={(e) => setCommandInput(e.target.value)}
              disabled={disabled || isSubmittingText}
              placeholder='Try: "Amit se 250 cash mila, helmet"'
              aria-label="Test any voice command as text"
              className="min-h-[42px] min-w-0 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-800"
            />
            <button
              type="submit"
              disabled={disabled || isSubmittingText || !commandInput.trim()}
              className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 text-xs font-extrabold text-white transition hover:bg-slate-800 active:scale-95 disabled:opacity-45 dark:bg-orange-500 dark:hover:bg-orange-400"
            >
              {isSubmittingText ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>Run</span>
            </button>
          </form>

          {/* Click-to-Try Specific Item Examples */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-1 text-[10px] font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
              <Sparkles className="h-3 w-3 text-orange-500" />
              <span>Tap to simulate specific items</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_PHRASE_EXAMPLES.map((phrase) => (
                <button
                  key={phrase}
                  type="button"
                  disabled={disabled || isSubmittingText}
                  onClick={() => onRunTextCommand(phrase)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-left text-[10px] font-semibold text-slate-700 transition hover:border-orange-300 hover:bg-orange-50/70 disabled:opacity-50 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:border-orange-500/50 dark:hover:bg-orange-500/10"
                >
                  “{phrase}”
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
