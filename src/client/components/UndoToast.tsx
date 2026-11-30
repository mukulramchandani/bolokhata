import { RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { TransactionDTO } from '../../shared/types';
import { formatInr } from '../../shared/whatsapp';

interface UndoToastProps {
  transaction: TransactionDTO;
  expiresAt: number;
  isUndoing: boolean;
  onUndo: () => void;
}

export function UndoToast({
  transaction,
  expiresAt,
  isUndoing,
  onUndo,
}: UndoToastProps) {
  const [remainingPct, setRemainingPct] = useState(100);

  useEffect(() => {
    const totalMs = 10_000;
    const update = () => {
      const left = Math.max(0, expiresAt - Date.now());
      setRemainingPct(Math.max(0, Math.min(100, (left / totalMs) * 100)));
    };
    update();
    const id = window.setInterval(update, 100);
    return () => window.clearInterval(id);
  }, [expiresAt]);

  const typeLabel =
    transaction.type === 'UDHAAR_GIVEN'
      ? 'Udhaar'
      : transaction.type === 'UDHAAR_SETTLED'
        ? 'Settled'
        : transaction.type === 'SALE_UPI'
          ? 'UPI'
          : 'Cash';

  return (
    <div className="pointer-events-auto overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 text-white shadow-xl dark:border-orange-500/40 dark:bg-slate-800">
      <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
        <div className="min-w-0">
          <div className="truncate text-sm font-extrabold">
            Saved: {formatInr(transaction.totalAmount)} {typeLabel} ·{' '}
            {transaction.customerName}
          </div>
          <div className="truncate text-[11px] font-medium text-slate-300">
            Bolkar bhi badal sakte hain: “550 tha”
          </div>
        </div>

        <button
          type="button"
          disabled={isUndoing}
          onClick={onUndo}
          className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-amber-400 px-3.5 text-xs font-extrabold text-slate-950 transition hover:bg-amber-300 active:scale-95 disabled:opacity-60"
        >
          <RotateCcw className="h-4 w-4" />
          <span>{isUndoing ? 'Undoing…' : 'Undo / Sudharo'}</span>
        </button>
      </div>

      {/* Shrinking 10s countdown strip */}
      <div className="h-1 w-full bg-slate-800">
        <div
          className="h-full bg-orange-500 transition-[width] duration-100 ease-linear"
          style={{ width: `${remainingPct}%` }}
        />
      </div>
    </div>
  );
}
