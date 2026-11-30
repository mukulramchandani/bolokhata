import { Loader2, Phone, Plus, Tag, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import type {
  CustomerDTO,
  LineItem,
  TransactionDTO,
  TransactionType,
} from '../../shared/types';

interface TransactionFormModalProps {
  mode: 'create' | 'edit';
  transaction?: TransactionDTO | null;
  customers: CustomerDTO[];
  isSaving: boolean;
  onClose: () => void;
  onSave: (payload: {
    txId?: string;
    customerName: string;
    customerPhone: string | null;
    totalAmount: number;
    type: TransactionType;
    dueDate: string | null;
    items: LineItem[];
  }) => Promise<void>;
}

const TX_TYPE_OPTIONS: Array<{ value: TransactionType; label: string }> = [
  { value: 'UDHAAR_GIVEN', label: 'Udhaar' },
  { value: 'SALE_CASH', label: 'Cash' },
  { value: 'SALE_UPI', label: 'UPI' },
  { value: 'UDHAAR_SETTLED', label: 'Settled' },
];

const QUICK_ITEMS = [
  'Brake pad',
  'Engine oil 1L',
  'PVC pipe',
  'Spark plug',
  'Tyre tube',
  'Bike servicing',
];

function parseItemText(raw: string): LineItem | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = /^(\d+)\s*(?:x|×)?\s+(.+)$/i.exec(trimmed);
  if (match) {
    return {
      qty: Math.max(1, Number(match[1])),
      name: match[2].trim(),
    };
  }
  return { name: trimmed, qty: 1 };
}

export function TransactionFormModal({
  mode,
  transaction,
  customers,
  isSaving,
  onClose,
  onSave,
}: TransactionFormModalProps) {
  const [customerName, setCustomerName] = useState(
    transaction?.customerName ?? '',
  );
  const [customerPhone, setCustomerPhone] = useState(
    transaction?.customerPhone ?? '',
  );
  const [amountInput, setAmountInput] = useState(
    transaction ? String(transaction.totalAmount) : '',
  );
  const [type, setType] = useState<TransactionType>(
    transaction?.type ?? 'SALE_CASH',
  );
  const [dueDate, setDueDate] = useState(transaction?.dueDate ?? '');
  const [items, setItems] = useState<LineItem[]>(transaction?.items ?? []);
  const [itemDraft, setItemDraft] = useState('');
  const [error, setError] = useState('');

  const handleSelectCustomer = (cust: CustomerDTO) => {
    setCustomerName(cust.displayName);
    if (cust.phone) {
      setCustomerPhone(cust.phone);
    }
  };

  const handleAddItem = (overrideText?: string) => {
    const parsed = parseItemText(overrideText ?? itemDraft);
    if (!parsed) return;
    setItems((prev) => [...prev, parsed]);
    if (!overrideText) setItemDraft('');
  };

  const handleRemoveItem = (idx: number) => {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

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

    const cleanPhone = customerPhone.trim();
    if (cleanPhone && cleanPhone.replace(/\D/g, '').length < 8) {
      setError('Enter a valid 10-digit WhatsApp mobile number or leave blank.');
      return;
    }

    // Include any pending item text typed into the input box
    const pendingItem = parseItemText(itemDraft);
    const finalItems = pendingItem ? [...items, pendingItem] : items;

    setError('');
    await onSave({
      txId: transaction?.id,
      customerName: customerName.trim(),
      customerPhone: cleanPhone || null,
      totalAmount: Math.round(parsedAmount),
      type,
      dueDate: type === 'UDHAAR_GIVEN' ? dueDate.trim() || null : null,
      items: finalItems,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'create' ? 'Add Khata Entry' : 'Edit Khata Entry'}
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="animate-sheet-up max-h-[92dvh] w-full max-w-[520px] overflow-y-auto rounded-t-3xl border border-slate-300 bg-white p-5 shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">
              {mode === 'create' ? 'Add Khata Entry' : 'Edit Khata Entry'}
            </h2>
            <p className="text-xs font-medium text-slate-500">
              Add customer name, WhatsApp number &amp; items sold — receipt updates automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close entry dialog"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          {/* Customer Name + Quick Roster Pills */}
          <div>
            <label className="block text-xs font-extrabold text-slate-700 uppercase">
              Customer Name
            </label>
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="e.g. Ramesh Verma"
              className="mt-1 min-h-[46px] w-full rounded-xl border-[1.5px] border-slate-300 bg-slate-50 px-3.5 text-sm font-bold text-slate-900 focus:border-orange-500 focus:bg-white focus:outline-none"
            />
            {customers.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {customers.slice(0, 6).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleSelectCustomer(c)}
                    className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                      customerName.trim().toLowerCase() ===
                      c.displayName.toLowerCase()
                        ? 'border-orange-500 bg-orange-50 text-orange-800'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {c.displayName}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Mobile Number for WhatsApp + Amount */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="flex items-center gap-1 text-xs font-extrabold text-slate-700 uppercase">
                <Phone className="h-3.5 w-3.5 text-emerald-600" />
                <span>WhatsApp Mobile</span>
              </label>
              <input
                type="tel"
                inputMode="numeric"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="e.g. 9876543210"
                className="mt-1 min-h-[46px] w-full rounded-xl border-[1.5px] border-slate-300 bg-slate-50 px-3.5 text-sm font-bold text-slate-900 tabular-nums focus:border-orange-500 focus:bg-white focus:outline-none"
              />
              <p className="mt-0.5 text-[10px] font-medium text-slate-500">
                10-digit number for direct WhatsApp send
              </p>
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
                placeholder="e.g. 450"
                className="mt-1 min-h-[46px] w-full rounded-xl border-[1.5px] border-slate-300 bg-slate-50 px-3.5 text-lg font-extrabold text-slate-900 tabular-nums focus:border-orange-500 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* Payment Type */}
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
                    className={`min-h-[44px] rounded-xl border text-xs font-extrabold transition ${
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

          {/* Items Bought / Sold */}
          <div>
            <label className="flex items-center gap-1 text-xs font-extrabold text-slate-700 uppercase">
              <Tag className="h-3.5 w-3.5 text-orange-600" />
              <span>Items Bought / Sold</span>
            </label>

            {items.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {items.map((item, idx) => (
                  <span
                    key={`${item.name}-${idx}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1 text-xs font-bold text-orange-950"
                  >
                    <span>
                      {item.qty && item.qty > 0 ? `${item.qty}× ` : ''}
                      {item.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveItem(idx)}
                      aria-label={`Remove ${item.name}`}
                      className="rounded p-0.5 text-orange-700 hover:bg-orange-200/70"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="mt-1.5 flex gap-1.5">
              <input
                type="text"
                value={itemDraft}
                onChange={(e) => setItemDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddItem();
                  }
                }}
                placeholder='e.g. "2 PVC pipe" or "Engine oil"'
                className="min-h-[42px] min-w-0 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-900 focus:border-orange-500 focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleAddItem()}
                disabled={!itemDraft.trim()}
                className="inline-flex min-h-[42px] items-center gap-1 rounded-xl border border-slate-300 bg-slate-100 px-3 text-xs font-extrabold text-slate-800 hover:bg-slate-200 disabled:opacity-45"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </button>
            </div>

            <div className="mt-1.5 flex flex-wrap gap-1">
              {QUICK_ITEMS.map((label) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => handleAddItem(label)}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-600 hover:bg-slate-100"
                >
                  + {label}
                </button>
              ))}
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
                className="mt-1 min-h-[46px] w-full rounded-xl border-[1.5px] border-slate-300 bg-slate-50 px-3.5 text-sm font-bold text-slate-900 focus:border-orange-500 focus:bg-white focus:outline-none"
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
              className="min-h-[46px] flex-1 rounded-xl border-[1.5px] border-slate-300 bg-white text-sm font-extrabold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-orange-600 text-sm font-extrabold text-white shadow-sm hover:bg-orange-700 disabled:opacity-60"
            >
              {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>
                {isSaving
                  ? 'Saving…'
                  : mode === 'create'
                    ? 'Save Entry'
                    : 'Save Changes'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
