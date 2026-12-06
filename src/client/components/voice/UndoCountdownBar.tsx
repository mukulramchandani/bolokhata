// src/client/components/voice/UndoCountdownBar.tsx
import React from 'react';
import { RotateCcw, Pencil } from 'lucide-react';

interface Props {
  label: string;
  remainingMs: number;
  totalMs: number;
  onUndo: () => void;
  onEdit: () => void;
  compact?: boolean;
}

export const UndoCountdownBar: React.FC<Props> = ({
  label,
  remainingMs,
  totalMs,
  onUndo,
  onEdit,
  compact = false,
}) => {
  const sec = Math.max(1, Math.ceil(remainingMs / 1000));
  const pct = Math.max(0, Math.min(100, (remainingMs / Math.max(1, totalMs)) * 100));

  return (
    <div
      className={
        compact
          ? 'rounded-full bg-[#080C14] border border-[#F43F5E]/70 text-[#F8FAFC] overflow-hidden'
          : 'mx-3 mb-2 rounded-full obsidian-glass border border-[#F43F5E] text-[#F8FAFC] overflow-hidden shadow-lg'
      }
    >
      <div className="px-3 py-1.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onUndo}
          className="px-2.5 py-1 rounded-full bg-[#F43F5E] text-white font-bold text-xs flex items-center gap-1 active:scale-95 transition-transform cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span className="tabular-inr">
            Undo {label} • {String(sec).padStart(2, '0')}s
          </span>
        </button>

        <button
          type="button"
          onClick={onEdit}
          className="px-2.5 py-1 rounded-full bg-[#111827] border border-white/15 text-[#E2E8F0] font-bold text-xs flex items-center gap-1 cursor-pointer"
        >
          <Pencil className="w-3 h-3 text-[#00F5A0]" />
          <span>Sudharo</span>
        </button>
      </div>
      <div className="h-[2.5px] w-full bg-white/10 overflow-hidden">
        <div
          className="h-full w-full origin-left bg-gradient-to-r from-[#F43F5E] to-[#FF9900] transition-transform duration-200 ease-linear will-change-transform"
          style={{ transform: `scaleX(${pct / 100})` }}
        />
      </div>
    </div>
  );
};
