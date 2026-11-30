import { Plus, ReceiptText, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { TransactionDTO } from '../../shared/types';
import { LedgerCard } from './LedgerCard';

export type LedgerFilter = 'all' | 'udhaar' | 'paid' | 'undone';

interface LedgerListProps {
  transactions: TransactionDTO[];
  todayIst: string;
  highlightedTxId: string | null;
  settlingTxId: string | null;
  onAddTransaction: () => void;
  onEditTransaction: (tx: TransactionDTO) => void;
  onSettleTransaction: (tx: TransactionDTO) => void;
  onSavePhone: (tx: TransactionDTO, phone: string) => Promise<void>;
}

export function LedgerList({
  transactions,
  todayIst,
  highlightedTxId,
  settlingTxId,
  onAddTransaction,
  onEditTransaction,
  onSettleTransaction,
  onSavePhone,
}: LedgerListProps) {
  const [filter, setFilter] = useState<LedgerFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const pendingUdhaarCount = transactions.filter(
    (t) => t.type === 'UDHAAR_GIVEN' && t.status === 'ACTIVE',
  ).length;
  const paidCount = transactions.filter(
    (t) =>
      t.status !== 'UNDONE' &&
      (t.type !== 'UDHAAR_GIVEN' || t.status === 'SETTLED'),
  ).length;
  const undoneCount = transactions.filter((t) => t.status === 'UNDONE').length;

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (filter === 'udhaar') {
        if (!(tx.type === 'UDHAAR_GIVEN' && tx.status === 'ACTIVE')) return false;
      } else if (filter === 'paid') {
        if (
          !(
            tx.status !== 'UNDONE' &&
            (tx.type !== 'UDHAAR_GIVEN' || tx.status === 'SETTLED')
          )
        ) {
          return false;
        }
      } else if (filter === 'undone') {
        if (tx.status !== 'UNDONE') return false;
      }

      if (!q) return true;
      const inName = tx.customerName.toLowerCase().includes(q);
      const inPhone = (tx.customerPhone || '').toLowerCase().includes(q);
      const inItems = tx.items.some((it) => it.name.toLowerCase().includes(q));
      return inName || inPhone || inItems;
    });
  }, [filter, searchQuery, transactions]);

  const tabs: Array<{ id: LedgerFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: transactions.length },
    { id: 'udhaar', label: 'Pending Udhaar', count: pendingUdhaarCount },
    { id: 'paid', label: 'Paid', count: paidCount },
    ...(undoneCount > 0
      ? [{ id: 'undone' as const, label: 'Undone', count: undoneCount }]
      : []),
  ];

  return (
    <section>
      {/* Header + Add Entry CTA */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h2 className="flex items-center gap-2 text-base font-extrabold tracking-wide text-slate-900 uppercase dark:text-white sm:text-lg">
            <ReceiptText className="h-5 w-5 text-orange-600 dark:text-orange-400" />
            <span>Khata Register · खाता बही</span>
          </h2>
          <p className="mt-0.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
            Recent customer bills, cash sales &amp; pending udhaar
          </p>
        </div>

        <button
          type="button"
          onClick={onAddTransaction}
          className="inline-flex min-h-[46px] items-center gap-1.5 rounded-xl bg-orange-600 px-4 text-sm font-extrabold text-white shadow-xs transition hover:bg-orange-700 active:scale-95 dark:bg-orange-500 dark:hover:bg-orange-400"
        >
          <Plus className="h-4 w-4" />
          <span>Add Entry Manually</span>
        </button>
      </div>

      {/* Filter Pills + Search */}
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-1 flex-wrap gap-1.5 rounded-2xl border border-slate-300 bg-slate-100 p-1.5 dark:border-slate-800 dark:bg-slate-900">
          {tabs.map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`min-h-[42px] flex-1 rounded-xl px-3 text-xs font-extrabold transition sm:text-sm ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200 dark:bg-slate-800 dark:text-white dark:ring-slate-700'
                    : 'text-slate-700 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {tab.label}{' '}
                <span
                  className={`ml-0.5 rounded-full px-2 py-0.5 text-[11px] ${
                    active
                      ? 'bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-300'
                      : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search name, phone, item…"
            aria-label="Search ledger by customer or item"
            className="min-h-[48px] w-full rounded-xl border border-slate-300 bg-white pr-9 pl-10 text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Transaction Cards Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-700 dark:bg-slate-900">
          <p className="text-base font-bold text-slate-700 dark:text-slate-200">
            Is filter mein abhi koi entry nahi hai.
          </p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Upar Mic dabakar bolein, ya &ldquo;Add Entry Manually&rdquo; dabayein.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filtered.map((tx) => (
            <LedgerCard
              key={tx.id}
              transaction={tx}
              todayIst={todayIst}
              isHighlighted={tx.id === highlightedTxId}
              isSettling={settlingTxId === tx.id}
              onEdit={onEditTransaction}
              onSettle={onSettleTransaction}
              onSavePhone={onSavePhone}
            />
          ))}
        </div>
      )}
    </section>
  );
}
