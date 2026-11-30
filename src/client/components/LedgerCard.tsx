import {
  CalendarClock,
  Check,
  CheckCircle2,
  Loader2,
  MessageCircle,
  Pencil,
  Phone,
  PhoneCall,
  X,
} from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { formatIstDueBadge, formatRelativeTimeIst } from '../../shared/date';
import { getLocaleConfig } from '../../shared/languages';
import type { TransactionDTO } from '../../shared/types';
import { formatInr, hasValidWhatsAppPhone } from '../../shared/whatsapp';

interface LedgerCardProps {
  transaction: TransactionDTO;
  todayIst: string;
  isHighlighted: boolean;
  isSettling: boolean;
  onEdit: (tx: TransactionDTO) => void;
  onSettle: (tx: TransactionDTO) => void;
  onSavePhone: (tx: TransactionDTO, phone: string) => Promise<void>;
}

export function LedgerCard({
  transaction,
  todayIst,
  isHighlighted,
  isSettling,
  onEdit,
  onSettle,
  onSavePhone,
}: LedgerCardProps) {
  const [addingPhone, setAddingPhone] = useState(false);
  const [phoneDraft, setPhoneDraft] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [savingPhone, setSavingPhone] = useState(false);

  const isUndone = transaction.status === 'UNDONE';
  const isSettled = transaction.status === 'SETTLED';
  const isActiveUdhaar =
    transaction.type === 'UDHAAR_GIVEN' && transaction.status === 'ACTIVE';

  const hasWhatsAppReady =
    hasValidWhatsAppPhone(transaction.customerPhone) &&
    Boolean(transaction.whatsappUrl);

  const statusBadge = (() => {
    if (isUndone) {
      return {
        label: 'Undone',
        cls: 'bg-slate-200 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
      };
    }
    if (isSettled) {
      return {
        label: 'Settled',
        cls: 'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
      };
    }
    switch (transaction.type) {
      case 'UDHAAR_GIVEN':
        return {
          label: 'Udhaar Due',
          cls: 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
        };
      case 'SALE_UPI':
        return {
          label: 'UPI Paid',
          cls: 'bg-sky-100 text-sky-900 border-sky-300 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30',
        };
      case 'UDHAAR_SETTLED':
        return {
          label: 'Udhaar Paid',
          cls: 'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
        };
      case 'SALE_CASH':
      default:
        return {
          label: 'Cash Paid',
          cls: 'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
        };
    }
  })();

  const leftBorderCls = isUndone
    ? 'border-l-[5px] border-l-slate-400 opacity-65 dark:border-l-slate-600'
    : isActiveUdhaar
      ? 'border-l-[5px] border-l-amber-500'
      : 'border-l-[5px] border-l-emerald-600 dark:border-l-emerald-500';

  const dueBadge =
    isActiveUdhaar && transaction.dueDate
      ? formatIstDueBadge(transaction.dueDate, todayIst)
      : null;

  const localeShort = getLocaleConfig(transaction.detectedLanguage).shortLabel;

  const handleSubmitQuickPhone = async (e: FormEvent) => {
    e.preventDefault();
    const clean = phoneDraft.trim();
    if (!hasValidWhatsAppPhone(clean)) {
      setPhoneError('Enter a valid 10-digit mobile number.');
      return;
    }
    setPhoneError('');
    setSavingPhone(true);
    try {
      await onSavePhone(transaction, clean);
      setAddingPhone(false);
      setPhoneDraft('');
    } catch {
      setPhoneError('Could not save number. Try again.');
    } finally {
      setSavingPhone(false);
    }
  };

  return (
    <article
      className={`flex flex-col justify-between rounded-2xl border-[1.5px] border-slate-200 bg-slate-50/60 p-3.5 transition-all hover:bg-white hover:shadow-xs dark:border-slate-800 dark:bg-slate-950/40 dark:hover:border-slate-700 dark:hover:bg-slate-800/60 ${leftBorderCls} ${
        isHighlighted
          ? 'ring-2 ring-orange-400 ring-offset-1 dark:ring-offset-slate-950'
          : ''
      }`}
    >
      <div>
        {/* Top Row: Customer + Time/Phone on Left, Amount + Status on Right */}
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3
                className={`truncate text-base font-extrabold text-slate-900 dark:text-white ${
                  isUndone ? 'line-through' : ''
                }`}
              >
                {transaction.customerName}
              </h3>
              <span className="rounded-md bg-slate-200/80 px-1.5 py-0.5 text-[11px] font-extrabold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {localeShort}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs font-bold text-slate-500 dark:text-slate-400">
              <span>{formatRelativeTimeIst(transaction.createdAt)}</span>
              {transaction.customerPhone && (
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 font-mono text-[11px] font-extrabold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
                  <Phone className="h-3 w-3" />
                  {transaction.customerPhone}
                </span>
              )}
              {dueBadge && (
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-extrabold ${
                    dueBadge.isOverdueOrDue
                      ? 'bg-red-100 text-red-900 ring-1 ring-red-300 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/35'
                      : 'bg-amber-50 text-amber-900 ring-1 ring-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/35'
                  }`}
                >
                  <CalendarClock className="h-3 w-3" />
                  {dueBadge.label}
                </span>
              )}
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-end gap-1 text-right">
            <div
              className={`text-xl leading-none font-extrabold tracking-tight tabular-nums sm:text-[22px] ${
                isUndone
                  ? 'text-slate-400 line-through dark:text-slate-500'
                  : isActiveUdhaar
                    ? 'text-amber-800 dark:text-amber-300'
                    : transaction.type === 'SALE_UPI'
                      ? 'text-sky-800 dark:text-sky-300'
                      : 'text-emerald-800 dark:text-emerald-300'
              }`}
            >
              {formatInr(transaction.totalAmount)}
            </div>
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-extrabold tracking-wide ${statusBadge.cls}`}
            >
              {statusBadge.label}
            </span>
          </div>
        </div>

        {/* Compact Itemized Tags */}
        {transaction.items.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {transaction.items.map((item, idx) => (
              <span
                key={`${transaction.id}-item-${idx}`}
                className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-2.5 py-0.5 text-xs font-bold text-slate-700 dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-200"
              >
                {item.qty && item.qty > 0 ? `${item.qty}× ` : ''}
                {item.name}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Inline Quick Mobile Entry (Optional — Only shown when user clicks "+ Add Mobile") */}
      {!isUndone && addingPhone && (
        <form
          onSubmit={handleSubmitQuickPhone}
          className="mt-3 space-y-2 rounded-xl border border-emerald-300 bg-emerald-50/70 p-2.5 dark:border-emerald-500/40 dark:bg-emerald-500/10"
        >
          <label className="block text-xs font-extrabold text-emerald-950 dark:text-emerald-200">
            Add Customer Mobile No. (for WhatsApp bill)
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="tel"
              inputMode="numeric"
              value={phoneDraft}
              onChange={(e) => setPhoneDraft(e.target.value)}
              placeholder="10-digit number (e.g. 9876543210)"
              className="min-h-[40px] min-w-[140px] flex-1 rounded-xl border border-emerald-300 bg-white px-3 text-xs font-bold text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
            <button
              type="submit"
              disabled={savingPhone}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-emerald-600 px-3.5 text-xs font-extrabold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {savingPhone ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              <span>Save</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAddingPhone(false);
                setPhoneError('');
              }}
              className="inline-flex h-[40px] w-[40px] items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              aria-label="Cancel adding phone"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {phoneError && (
            <p className="text-xs font-bold text-red-700 dark:text-rose-300">
              {phoneError}
            </p>
          )}
        </form>
      )}

      {/* Compact Action Row */}
      {!isUndone && (
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-slate-200/80 pt-2.5 dark:border-slate-800">
          {hasWhatsAppReady && transaction.whatsappUrl ? (
            <a
              href={transaction.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#16A34A] px-3 text-xs font-extrabold text-white shadow-xs transition hover:bg-green-700 active:scale-[0.98] dark:bg-emerald-600 dark:hover:bg-emerald-500 lg:min-h-[36px]"
            >
              <MessageCircle className="h-3.5 w-3.5 shrink-0" />
              <span>
                {isActiveUdhaar ? 'WhatsApp Remind' : 'WhatsApp Bill'}
              </span>
            </a>
          ) : (
            !addingPhone && (
              <button
                type="button"
                onClick={() => {
                  setPhoneDraft('');
                  setPhoneError('');
                  setAddingPhone(true);
                }}
                className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-dashed border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 transition hover:border-emerald-400 hover:bg-emerald-50/70 hover:text-emerald-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-emerald-500/50 dark:hover:bg-emerald-500/10 lg:min-h-[36px]"
              >
                <PhoneCall className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>+ Add Mobile</span>
              </button>
            )
          )}

          {isActiveUdhaar && (
            <button
              type="button"
              disabled={isSettling}
              onClick={() => onSettle(transaction)}
              className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl border-[1.5px] border-emerald-500 bg-emerald-50 px-3 text-xs font-extrabold text-emerald-900 transition hover:bg-emerald-100 active:scale-95 disabled:opacity-55 dark:border-emerald-500/50 dark:bg-emerald-500/15 dark:text-emerald-200 dark:hover:bg-emerald-500/25 lg:min-h-[36px]"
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
            className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl border-[1.5px] border-slate-300 bg-white px-3 text-xs font-bold text-slate-800 transition hover:bg-slate-100 active:scale-95 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-700 lg:min-h-[36px]"
          >
            <Pencil className="h-3.5 w-3.5" />
            <span>Edit</span>
          </button>
        </div>
      )}
    </article>
  );
}
