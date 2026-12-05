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
  busy?: boolean;
}

export const UndoCountdownBar: React.FC<Props> = ({
  label,
  remainingMs,
  totalMs,
  onUndo,
  onEdit,
  compact = false,
  busy = false,
}) => {
  const sec = Math.max(1, Math.ceil(remainingMs / 1000));
  const pct = Math.max(0, Math.min(100, (remainingMs / Math.max(1, totalMs)) * 100));

  return (
    <div
      className={
        compact
          ? 'rounded-xl bg-[#111618] text-white overflow-hidden'
          : 'mx-3 mb-2 rounded-[14px] bg-[#111618] text-white overflow-hidden shadow-lg'
      }
    >
      <div className={compact ? 'px-2.5 py-2 flex items-center justify-between gap-2' : 'px-3.5 py-2.5 flex items-center justify-between gap-2'}>
        <button
          type="button"
          disabled={busy}
          onClick={onUndo}
          className="min-h-[38px] px-3 rounded-lg bg-[#B91C1C] text-white font-bold text-xs sm:text-sm flex items-center gap-1.5 active:scale-[0.97] disabled:opacity-60"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Undo {label} ({sec}s)</span>
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={onEdit}
          className="min-h-[38px] px-3 rounded-lg bg-white/15 text-white font-bold text-xs sm:text-sm flex items-center gap-1.5 disabled:opacity-60"
        >
          <Pencil className="w-3.5 h-3.5" />
          <span>Sudharo</span>
        </button>
      </div>
      <div className="h-1.5 w-full bg-white/20">
        <div
          className="h-full bg-[#F97316] transition-all duration-200"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
};
