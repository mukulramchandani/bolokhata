// src/client/components/ledger/HomeStreamScreen.tsx
import React, { useState } from 'react';
import { Plus, Sparkles, RefreshCw, Trash2, AlertCircle, X } from 'lucide-react';
import type { TransactionCardDto } from '@shared/contracts';
import { formatInr } from '@shared/currency';
import { usePlatform } from '../../adapters/PlatformProvider';
import { useAppState } from '../../state/appStore';
import { TransactionCard } from './TransactionCard';
import { DeferredPwaInstallBanner } from '../onboarding/DeferredPwaInstallBanner';

interface Props {
  onOpenManualEntry: (tx?: TransactionCardDto) => void;
}

export const HomeStreamScreen: React.FC<Props> = ({ onOpenManualEntry }) => {
  const { syncCoordinator } = usePlatform();
  const { shop, parties, todayTransactions, todayExpenses, outboundQueue } = useAppState();
  const [proofModalUrl, setProofModalUrl] = useState<string | null>(null);

  if (!shop) return null;

  const partyPhoneById = new Map(parties.map((p) => [p.id, p.phoneE164]));
  const pendingReviewQueue = outboundQueue.filter(
    (q) => q.status === 'NEEDS_USER_CLARIFICATION' || q.status === 'DEAD_LETTER'
  );

  return (
    <div className="space-y-3">
      <DeferredPwaInstallBanner />

      {/* Guided First Magic Moment Prompt */}
      {todayTransactions.length === 0 && todayExpenses.length === 0 && (
        <div className="bg-white rounded-[14px] p-4 shadow-card border-l-4 border-l-[#0A5C36] space-y-2">
          <div className="flex items-center gap-2 text-[#044B2D] font-bold text-base">
            <Sparkles className="w-5 h-5" />
            <span>Pehla Bill Bolkar Dekhein!</span>
          </div>
          <p className="text-sm text-[#3D474D]">
            Neeche <strong>BOLO</strong> mic dabakar boliye:
          </p>
          <div className="p-2.5 rounded-xl bg-[#F6F4EE] text-sm font-semibold text-[#111618]">
            &ldquo;Sharma ji ka 450 ka bill — 200 UPI baaki udhaar&rdquo;
          </div>
        </div>
      )}

      {/* Offline Replay Clarifications / Dead-Letter Queue */}
      {pendingReviewQueue.map((item) => (
        <div
          key={item.idempotencyKey}
          className="bg-[#FFF2E0] rounded-[14px] p-3 border-2 border-[#B85600] flex items-center justify-between gap-2"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[#7A3700] font-bold text-sm">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.optimisticLabel}</span>
            </div>
            <div className="text-xs text-[#7A3700]">
              {item.lastErrorMessage || 'Sync review chahiye'}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void syncCoordinator.retryDeadLetter(shop.id, item.idempotencyKey)}
              className="px-2.5 py-1.5 rounded-lg bg-[#0A5C36] text-white text-xs font-bold flex items-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
            <button
              type="button"
              onClick={() => void syncCoordinator.discardQueueItem(shop.id, item.idempotencyKey)}
              aria-label="Discard queued item"
              className="p-1.5 text-[#7F1D1D]"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      ))}

      <div className="flex items-center justify-between pt-1">
        <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#3D474D]">
          TODAY&apos;S STREAM ({todayTransactions.length + todayExpenses.length})
        </h2>
        <button
          type="button"
          onClick={() => onOpenManualEntry()}
          className="px-3 py-1.5 rounded-lg bg-[#EFECE4] border border-[#C9C4B8] text-xs font-bold flex items-center gap-1"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Manual Entry</span>
        </button>
      </div>

      {/* Transactions Feed */}
      <div className="space-y-2.5">
        {todayTransactions.map((tx) => (
          <TransactionCard
            key={tx.id}
            tx={tx}
            shop={shop}
            partyPhoneE164={tx.partyId ? partyPhoneById.get(tx.partyId) : null}
            onEditTx={(t) => onOpenManualEntry(t)}
            onViewProof={(url) => setProofModalUrl(url)}
          />
        ))}

        {/* Today's Spoken/Manual Expenses */}
        {todayExpenses.map((exp) => (
          <div
            key={exp.id}
            className="bg-white rounded-[14px] p-3 shadow-card flex items-center justify-between gap-2 border-l-4 border-l-[#B91C1C]"
          >
            <div>
              <div className="text-sm font-bold text-[#111618]">{exp.description}</div>
              <div className="text-xs text-[#3D474D]">
                Kharcha • {exp.paymentMode}
              </div>
            </div>
            <div className="text-base font-extrabold tabular-inr text-[#B91C1C]">
              -{formatInr(exp.amountPaise)}
            </div>
          </div>
        ))}
      </div>

      {/* Proof Image Lightbox */}
      {proofModalUrl && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="relative max-w-md w-full bg-white rounded-2xl overflow-hidden">
            <button
              type="button"
              onClick={() => setProofModalUrl(null)}
              className="absolute top-2 right-2 w-9 h-9 rounded-full bg-black/70 text-white flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
            <img src={proofModalUrl} alt="Parchi proof" className="w-full max-h-[75vh] object-contain" />
          </div>
        </div>
      )}
    </div>
  );
};
