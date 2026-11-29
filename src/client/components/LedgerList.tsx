import { ReceiptText } from 'lucide-react';
import { useState } from 'react';
import type { TransactionDTO } from '../../shared/types';
import { LedgerCard } from './LedgerCard';

export type LedgerFilter = 'all' | 'udhaar' | 'paid';

interface LedgerListProps {
  transactions: TransactionDTO[];
  todayIst: string;
  highlightedTxId: string | null;
  onEditTransaction: (tx: TransactionDTO) => void;
}

export function LedgerList({
  transactions,
  todayIst,
  highlightedTxId,
  onEditTransaction,
}: LedgerListProps) {
  const [filter, setFilter] = useState<LedgerFilter>('all');

  const pendingUdhaarCount = transactions.filter(
    (t) => t.type === 'UDHAAR_GIVEN' && t.status === 'ACTIVE',
  ).length;
  const paidCount = transactions.filter(
    (t) =>
      t.status !== 'UNDONE' &&
      (t.type !== 'UDHAAR_GIVEN' || t.status === 'SETTLED'),
  ).length;

  const filtered = transactions.filter((tx) => {
    if (filter === 'udhaar') {
      return tx.type === 'UDHAAR_GIVEN' && tx.status === 'ACTIVE';
    }
    if (filter === 'paid') {
      return (
        tx.status !== 'UNDONE' &&
        (tx.type !== 'UDHAAR_GIVEN' || tx.status === 'SETTLED')
      );
    }
    return true;
  });

  const tabs: Array<{ id: LedgerFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: transactions.length },
    { id: 'udhaar', label: 'Pending Udhaar', count: pendingUdhaarCount },
    { id: 'paid', label: 'Paid', count: paidCount },
  ];

  return (
    <section className="px-3 pt-3.5 pb-40">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-sm font-extrabold tracking-wide text-slate-800 uppercase">
          <ReceiptText className="h-4 w-4 text-orange-600" />
          <span>Khata Ledger</span>
        </h2>
      </div>

      {/* Filter Pills */}
      <div className="mb-3 flex gap-1.5 rounded-2xl border border-slate-300 bg-slate-100 p-1">
        {tabs.map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`min-h-[42px] flex-1 rounded-xl px-2.5 text-xs font-extrabold transition ${
                active
                  ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}{' '}
              <span
                className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[10px] ${
                  active
                    ? 'bg-orange-100 text-orange-800'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Transaction Cards */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center">
          <p className="text-sm font-bold text-slate-700">
            Is filter mein abhi koi entry nahi hai.
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Neeche Mic dabakar nayi sale ya udhaar bolkar likhein.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((tx) => (
            <LedgerCard
              key={tx.id}
              transaction={tx}
              todayIst={todayIst}
              isHighlighted={tx.id === highlightedTxId}
              onEdit={onEditTransaction}
            />
          ))}
        </div>
      )}
    </section>
  );
}
