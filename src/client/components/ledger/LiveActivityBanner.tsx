// src/client/components/ledger/LiveActivityBanner.tsx
import React from 'react';
import { CheckCircle2, AlertCircle, Loader2, X, Radio } from 'lucide-react';
import { appStore, useAppState } from '../../state/appStore';

export const LiveActivityBanner: React.FC = () => {
  const { liveActivities, outboundQueue, isOnline } = useAppState();
  const syncingCount = outboundQueue.filter(
    (q) => q.status === 'PENDING' || q.status === 'IN_FLIGHT'
  ).length;

  if (liveActivities.length === 0 && syncingCount === 0) return null;

  return (
    <div className="space-y-1.5" aria-live="polite">
      {syncingCount > 0 && (
        <div className="px-3 py-2 rounded-xl bg-[#FFF4ED] border border-[#EA580C]/30 text-[#9A3412] text-xs font-bold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#EA580C] shrink-0" />
            <span className="truncate">
              {isOnline
                ? `${syncingCount} offline entry cloud par sync ho rahi hai...`
                : `${syncingCount} entry phone par safe hai (offline)`}
            </span>
          </div>
          <Radio className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
        </div>
      )}

      {liveActivities.map((act) => {
        const isPending = act.status === 'PENDING';
        const isCrimson = act.tone === 'CRIMSON';
        const isAmber = act.tone === 'AMBER';

        const boxClass = isPending
          ? 'bg-[#FFF4ED] border-[#EA580C]/35 text-[#9A3412]'
          : isCrimson
            ? 'bg-[#FEECEC] border-[#B91C1C]/35 text-[#7F1D1D]'
            : isAmber
              ? 'bg-[#FFF2E0] border-[#B85600]/35 text-[#7A3700]'
              : 'bg-[#E3F7ED] border-[#066E43]/35 text-[#044B2D]';

        return (
          <div
            key={act.id}
            className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 shadow-xs transition-all ${boxClass}`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {isPending ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : isCrimson ? (
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              )}
              <span className="truncate">{act.text}</span>
            </div>

            {!isPending && (
              <button
                type="button"
                onClick={() => appStore.dismissLiveActivity(act.id)}
                aria-label="Dismiss update"
                className="p-0.5 rounded-full opacity-70 hover:opacity-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
};
