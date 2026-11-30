import {
  CalendarClock,
  CheckCircle2,
  Loader2,
  MessageCircle,
  Pencil,
  Phone,
} from 'lucide-react';
import { formatIstDueBadge, formatRelativeTimeIst } from '../../shared/date';
import { getLocaleConfig } from '../../shared/languages';
import type { TransactionDTO } from '../../shared/types';
import { formatInr } from '../../shared/whatsapp';

interface LedgerCardProps {
  transaction: TransactionDTO;
  todayIst: string;
  isHighlighted: boolean;
  isSettling: boolean;
  onEdit: (tx: TransactionDTO) => void;
  onSettle: (tx: TransactionDTO) => void;
}

export function LedgerCard({
  transaction,
  todayIst,
  isHighlighted,
  isSettling,
  onEdit,
  onSettle,
}: LedgerCardProps) {
  const isUndone = transaction.status === 'UNDONE';
  const isSettled = transaction.status === 'SETTLED';
  const isActiveUdhaar =
    transaction.type === 'UDHAAR_GIVEN' && transaction.status === 'ACTIVE';

  const statusBadge = (() => {
    if (isUndone) {
      return {
        label: 'UNDONE',
        cls: 'bg-slate-200 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
      };
    }
    if (isSettled) {
      return {
        label: 'SETTLED',
        cls: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
      };
    }
    switch (transaction.type) {
      case 'UDHAAR_GIVEN':
        return {
          label: 'UDHAAR',
          cls: 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
        };
      case 'SALE_UPI':
        return {
          label: 'UPI PAID',
          cls: 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30',
        };
      case 'UDHAAR_SETTLED':
        return {
          label: 'COLLECTED',
          cls: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
        };
      case 'SALE_CASH':
      default:
        return {
          label: 'CASH PAID',
          cls: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
        };
    }
  })();

  const leftBorderCls = isUndone
    ? 'border-l-4 border-l-slate-400 opacity-65 dark:border-l-slate-600'
    : isActiveUdhaar
      ? 'border-l-4 border-l-amber-500'
      : 'border-l-4 border-l-emerald-600 dark:border-l-emerald-500';

  const dueBadge =
    isActiveUdhaar && transaction.dueDate
      ? formatIstDueBadge(transaction.dueDate, todayIst)
      : null;

  const localeShort = getLocaleConfig(transaction.detectedLanguage).shortLabel;

  return (
    <article
      className={`flex flex-col justify-between rounded-2xl border-[1.5px] border-slate-300 bg-white p-4 shadow-xs transition-all hover:shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700 ${leftBorderCls} ${
        isHighlighted
          ? 'ring-2 ring-orange-400 ring-offset-1 dark:ring-offset-slate-950'
          : ''
      }`}
    >
      <div>
        {/* Top Row: Customer + Time + Status Pill */}
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3
                className={`truncate text-base font-extrabold text-slate-900 dark:text-white ${
                  isUndone ? 'line-through' : ''
                }`}
              >
                {transaction.customerName}
              </h3>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                {localeShort}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
              <span>{formatRelativeTimeIst(transaction.createdAt)}</span>
              {transaction.customerPhone ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <Phone className="h-3 w-3" />
                  {transaction.customerPhone}
                </span>
              ) : (
                !isUndone && (
                  <button
                    type="button"
                    onClick={() => onEdit(transaction)}
                    className="inline-flex items-center gap-0.5 text-[11px] font-bold text-orange-700 hover:underline dark:text-orange-400"
                  >
                    + Add WhatsApp No.
                  </button>
                )
              )}
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-end gap-1">
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold tracking-wide ${statusBadge.cls}`}
            >
              {statusBadge.label}
            </span>
          </div>
        </div>

        {/* Middle Row: Oversized Amount + Due Badge */}
        <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
          <div
            className={`text-2xl font-extrabold tracking-tight tabular-nums ${
              isUndone
                ? 'text-slate-400 line-through dark:text-slate-500'
                : isActiveUdhaar
                  ? 'text-amber-900 dark:text-amber-300'
                  : 'text-slate-900 dark:text-white'
            }`}
          >
            {formatInr(transaction.totalAmount)}
          </div>

          {dueBadge && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-extrabold ${
                dueBadge.isOverdueOrDue
                  ? 'bg-red-100 text-red-800 ring-1 ring-red-300 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/35'
                  : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/35'
              }`}
            >
              <CalendarClock className="h-3 w-3" />
              {dueBadge.label}
            </span>
          )}
        </div>

        {/* Itemized Tags */}
        {transaction.items.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {transaction.items.map((item, idx) => (
              <span
                key={`${transaction.id}-item-${idx}`}
                className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:border-slate-700/80 dark:bg-slate-800 dark:text-slate-200"
              >
                {item.qty && item.qty > 0 ? `${item.qty}× ` : ''}
                {item.name}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Action Row */}
      {!isUndone && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <a
            href={transaction.whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#16A34A] px-3 text-xs font-extrabold text-white shadow-xs transition hover:bg-green-700 active:scale-[0.98] dark:bg-emerald-600 dark:hover:bg-emerald-500"
          >
            <MessageCircle className="h-4 w-4 shrink-0" />
            <span>
              {isActiveUdhaar ? 'WhatsApp Reminder' : 'WhatsApp Bill'}
            </span>
          </a>

          {isActiveUdhaar && (
            <button
              type="button"
              disabled={isSettling}
              onClick={() => onSettle(transaction)}
              className="inline-flex h-[40px] items-center justify-center gap-1 rounded-xl border-[1.5px] border-emerald-400 bg-emerald-50 px-2.5 text-xs font-extrabold text-emerald-800 transition hover:bg-emerald-100 active:scale-95 disabled:opacity-55 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25"
            >
              {isSettling ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              <span>Mark Paid</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onEdit(transaction)}
            aria-label={`Edit ${transaction.customerName} transaction`}
            className="inline-flex h-[40px] items-center justify-center gap-1 rounded-xl border-[1.5px] border-slate-300 bg-slate-50 px-3 text-xs font-bold text-slate-700 transition hover:bg-slate-100 active:scale-95 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Pencil className="h-3.5 w-3.5" />
            <span>Edit</span>
          </button>
        </div>
      )}
    </article>
  );
}
