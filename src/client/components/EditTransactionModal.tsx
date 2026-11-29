import { Loader2, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { TransactionDTO, TransactionType } from '../../shared/types';

interface EditTransactionModalProps {
  transaction: TransactionDTO;
  isSaving: boolean;
  onClose: () => void;
  onSave: (payload: {
    txId: string;
    customerName: string;
    totalAmount: number;
    type: TransactionType;
    dueDate: string | null;
  }) => Promise<void>;
}

const TX_TYPE_OPTIONS: Array<{ value: TransactionType; label: string }> = [
  { value: 'UDHAAR_GIVEN', label: 'Udhaar' },
  { value: 'SALE_CASH', label: 'Cash' },
  { value: 'SALE_UPI', label: 'UPI' },
  { value: 'UDHAAR_SETTLED', label: 'Settled' },
];

export function EditTransactionModal({
  transaction,
  isSaving,
  onClose,
  onSave,
}: EditTransactionModalProps) {
  const [customerName, setCustomerName] = useState(transaction.customerName);
  const [amountInput, setAmountInput] = useState(String(transaction.totalAmount));
  const [type, setType] = useState<TransactionType>(transaction.type);
  const [dueDate, setDueDate] = useState(transaction.dueDate ?? '');
  const [error, setError] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsedAmount = Number(amountInput);
    if (!customerName.trim()) {
      setError('Customer name is required.');
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Please enter a valid rupee amount greater than 0.');
      return;
    }

    setError('');
    await onSave({
      txId: transaction.id,
      customerName: customerName.trim(),
      totalAmount: Math.round(parsedAmount),
      type,
      dueDate: type === 'UDHAAR_GIVEN' ? dueDate.trim() || null : null,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Edit Entry"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
    >
      <div className="animate-sheet-up w-full max-w-[460px] rounded-t-3xl border border-slate-300 bg-white p-5 shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">
              Edit Khata Entry
            </h2>
            <p className="text-xs font-medium text-slate-500">
              WhatsApp receipt updates automatically after saving.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit dialog"
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div>
            <label className="block text-xs font-extrabold text-slate-700 uppercase">
              Customer Name
            </label>
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              className="mt-1 min-h-[48px] w-full rounded-xl border-[1.5px] border-slate-300 bg-slate-50 px-3.5 text-base font-bold text-slate-900 focus:border-orange-500 focus:bg-white focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-extrabold text-slate-700 uppercase">
              Amount (₹)
            </label>
            <input
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className="mt-1 min-h-[48px] w-full rounded-xl border-[1.5px] border-slate-300 bg-slate-50 px-3.5 text-xl font-extrabold text-slate-900 tabular-nums focus:border-orange-500 focus:bg-white focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-extrabold text-slate-700 uppercase">
              Payment Type
            </label>
            <div className="mt-1 grid grid-cols-4 gap-1.5">
              {TX_TYPE_OPTIONS.map((opt) => {
                const selected = type === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setType(opt.value)}
                    className={`min-h-[46px] rounded-xl border text-xs font-extrabold transition ${
                      selected
                        ? 'border-orange-600 bg-orange-600 text-white shadow-xs'
                        : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {type === 'UDHAAR_GIVEN' && (
            <div>
              <label className="block text-xs font-extrabold text-slate-700 uppercase">
                Due Date (IST)
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="mt-1 min-h-[48px] w-full rounded-xl border-[1.5px] border-slate-300 bg-slate-50 px-3.5 text-sm font-bold text-slate-900 focus:border-orange-500 focus:bg-white focus:outline-none"
              />
            </div>
          )}

          {error && (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
              {error}
            </p>
          )}

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[48px] flex-1 rounded-xl border-[1.5px] border-slate-300 bg-white text-sm font-extrabold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-orange-600 text-sm font-extrabold text-white shadow-sm hover:bg-orange-700 disabled:opacity-60"
            >
              {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{isSaving ? 'Saving…' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
