import { ChevronDown, ChevronUp, Loader2, Play } from 'lucide-react';
import { useState } from 'react';
import type { DemoPresetId } from '../../shared/types';

interface DemoPresetsBarProps {
  activePreset: DemoPresetId | null;
  disabled: boolean;
  onRunPreset: (presetId: DemoPresetId) => void;
}

const PRESET_BUTTONS: Array<{
  id: DemoPresetId;
  title: string;
  hint: string;
  tone: string;
}> = [
  {
    id: 'hinglish_udhaar',
    title: '1. Hinglish Udhaar',
    hint: 'Raju ₹450 · Monday due',
    tone: 'border-orange-300 bg-orange-50/70 text-orange-950 hover:bg-orange-100',
  },
  {
    id: 'kanglish_udhaar',
    title: '2. Kanglish Udhaar',
    hint: 'Suresh ₹250 · Nalle due',
    tone: 'border-amber-300 bg-amber-50/70 text-amber-950 hover:bg-amber-100',
  },
  {
    id: 'noisy_workshop',
    title: '3. Noisy Workshop',
    hint: 'Engine noise guard',
    tone: 'border-rose-300 bg-rose-50/70 text-rose-950 hover:bg-rose-100',
  },
  {
    id: 'spoken_correction',
    title: '4. Fix Amount -> ₹550',
    hint: 'Voice patch last entry',
    tone: 'border-sky-300 bg-sky-50/70 text-sky-950 hover:bg-sky-100',
  },
];

export function DemoPresetsBar({
  activePreset,
  disabled,
  onRunPreset,
}: DemoPresetsBarProps) {
  const [expanded, setExpanded] = useState(true);

  return (
    <section className="mx-3 mt-3 rounded-2xl border-[1.5px] border-slate-300 bg-white shadow-xs">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex min-h-[44px] w-full items-center justify-between px-3.5 py-2 text-left"
      >
        <div className="flex items-center gap-2">
          <span className="inline-flex h-2 w-2 rounded-full bg-orange-500" />
          <span className="text-xs font-extrabold tracking-wide text-slate-800 uppercase">
            Judge Demo Presets (No Mic Needed)
          </span>
        </div>
        {expanded ? (
          <ChevronUp className="h-4 w-4 text-slate-500" />
        ) : (
          <ChevronDown className="h-4 w-4 text-slate-500" />
        )}
      </button>

      {expanded && (
        <div className="grid grid-cols-2 gap-2 border-t border-slate-200 p-2.5">
          {PRESET_BUTTONS.map((preset) => {
            const isLoading = activePreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={disabled}
                onClick={() => onRunPreset(preset.id)}
                className={`flex min-h-[52px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition active:scale-[0.98] disabled:opacity-55 ${preset.tone}`}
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
      )}
    </section>
  );
}
