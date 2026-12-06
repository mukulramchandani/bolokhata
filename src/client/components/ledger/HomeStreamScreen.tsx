// src/client/components/ledger/HomeStreamScreen.tsx
import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  BellRing,
  Camera,
  MoonStar,
  Package,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  TrendingUp,
  User,
  X,
  Zap,
} from 'lucide-react';
import type { TransactionCardDto } from '@shared/contracts';
import { formatInr } from '@shared/currency';
import { getIstHour } from '@shared/istDate';
import { buildUpiUri, buildWhatsAppJobReadyMessage } from '@shared/whatsappTemplates';
import { usePlatform } from '../../adapters/PlatformProvider';
import { Earcons } from '../../adapters/media/earconsAndHaptics';
import {
  apiFetchJson,
  appStore,
  fetchAndHydrateBootstrap,
  useAppState,
} from '../../state/appStore';
import { TransactionCard } from './TransactionCard';
import { AddMobileNumberSheet } from './AddMobileNumberSheet';
import { QuickSwitchStrip } from '../voice/QuickSwitchStrip';
import { UndoCountdownBar } from '../voice/UndoCountdownBar';
import { VoiceTurnStatusStrip } from '../voice/VoiceTurnStatusStrip';
import { DeferredPwaInstallBanner } from '../onboarding/DeferredPwaInstallBanner';
import { performQuickSwitchAction } from '../../state/quickSwitchActions';

interface Props {
  onOpenManualEntry: (tx?: TransactionCardDto) => void;
  onOpenCameraSnap?: () => void;
}

export const HomeStreamScreen: React.FC<Props> = ({ onOpenManualEntry, onOpenCameraSnap }) => {
  const { syncCoordinator, localStore, shareBridge } = usePlatform();
  const {
    shop,
    parties,
    todayTransactions,
    todayExpenses,
    todayGalla,
    openJobCards,
    outboundQueue,
    optimisticVoiceTurns,
    undoWindowsByEntityId,
    quickSwitchWindowsByEntityId,
    lastCrystallizedTurn,
  } = useAppState();
  const [proofModalUrl, setProofModalUrl] = useState<string | null>(null);
  const [mobileSheetTx, setMobileSheetTx] = useState<TransactionCardDto | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [dismissEveningNudge, setDismissEveningNudge] = useState(false);

  const hasActiveTimers =
    Object.keys(undoWindowsByEntityId).length > 0 ||
    Object.keys(quickSwitchWindowsByEntityId).length > 0;
  useEffect(() => {
    if (!hasActiveTimers) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      appStore.pruneExpiredUndoWindows(now);
    }, 250);
    return () => window.clearInterval(timer);
  }, [hasActiveTimers]);

  useEffect(() => {
    if (!lastCrystallizedTurn) return;
    const t = window.setTimeout(() => {
      appStore.dismissCrystallizedTurn();
    }, 6000);
    return () => window.clearTimeout(t);
  }, [lastCrystallizedTurn]);

  if (!shop) return null;

  const partyPhoneById = new Map(parties.map((p) => [p.id, p.phoneE164]));
  const pendingReviewQueue = outboundQueue.filter(
    (q) => q.status === 'NEEDS_USER_CLARIFICATION' || q.status === 'DEAD_LETTER'
  );
  const readyJobs = openJobCards.filter((j) => j.status === 'READY').slice(0, 2);

  const handleUndoEntity = (entityType: 'TRANSACTION' | 'EXPENSE', entityId: string) => {
    Earcons.undoTapped();

    const snapshot = appStore.captureOptimisticSnapshot();
    const activityId = `undo:${entityId}`;
    appStore.beginLiveActivity(activityId, 'Pichhla bill undo ho raha hai...');
    appStore.removeCommittedEntityLocally(entityType, entityId);

    const path =
      entityType === 'EXPENSE'
        ? `/api/expenses/${encodeURIComponent(entityId)}/undo`
        : `/api/transactions/${encodeURIComponent(entityId)}/undo`;

    void apiFetchJson(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: '10s_bar_undo' }),
    })
      .then(() => {
        appStore.finishLiveActivity(activityId, 'AMBER', 'Pichhla bill undo kar diya gaya.');
        void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);
      })
      .catch((err) => {
        appStore.restoreOptimisticSnapshot(snapshot);
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Undo fail hua — entry wapas layi gayi'
        );
      });
  };

  const totalCount =
    todayTransactions.length + todayExpenses.length + optimisticVoiceTurns.length;
  const istHour = getIstHour();
  const showEveningClosingNudge =
    !dismissEveningNudge &&
    (istHour >= 20 || istHour < 2) &&
    totalCount > 0 &&
    (!todayGalla || todayGalla.reconciliationStatus === 'OPEN');
  const recentCustomers = parties
    .filter((p) => p.partyType !== 'SUPPLIER')
    .slice(0, 3);

  return (
    <div className="space-y-3">
      {/* Evening Galla Closing Ritual Nudge (8 PM – 2 AM IST) */}
      {showEveningClosingNudge && (
        <div className="obsidian-glass rounded-[22px] px-3.5 py-2.5 border border-[#FF9900]/55 text-[#F8FAFC] flex items-center justify-between gap-2 shadow-lg">
          <button
            type="button"
            onClick={() =>
              appStore.setState({ activeTab: 'GALLA', gallaSubTab: 'GALLA', focusedPartyId: null })
            }
            className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
          >
            <span className="w-8 h-8 rounded-full bg-[#FF9900]/20 border border-[#FF9900]/50 flex items-center justify-center shrink-0 text-[#FF9900]">
              <MoonStar className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-bold text-white truncate">
                Dukaan band karne ka time?
              </div>
              <div className="text-[11px] text-[#94A3B8] truncate">
                20s Munim-AI Summary aur Galla Cash Check →
              </div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setDismissEveningNudge(true)}
            aria-label="Dismiss evening galla reminder"
            className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center text-[#94A3B8] shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Guided First Magic Moment Prompt */}
      {totalCount === 0 && (
        <div className="obsidian-glass rounded-[24px] p-4 border border-[#00F5A0]/50 text-[#F8FAFC] space-y-2.5">
          <div className="flex items-center gap-2 text-[#00F5A0] font-display font-bold text-base">
            <Sparkles className="w-5 h-5" />
            <span>Pehla Bill Bolkar Dekhein!</span>
          </div>
          <p className="text-xs text-[#94A3B8]">
            Neeche glowing <strong className="text-[#F8FAFC]">BOLO</strong> mic dabakar boliye:
          </p>
          <div className="px-3.5 py-2.5 rounded-[16px] bg-[#111827] border border-white/15 text-sm font-semibold text-[#E2E8F0]">
            &ldquo;Sharma ji ka 450 ka bill — 200 UPI baaki udhaar&rdquo;
          </div>
        </div>
      )}

      {/* Voice Entity Crystallization Banner (Screen 4 post-capture feedback) */}
      <AnimatePresence>
        {lastCrystallizedTurn && (
          <motion.section
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="obsidian-glass rounded-[24px] p-3.5 border border-[#00F5A0] text-[#F8FAFC] space-y-2.5 shadow-lg"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#00F5A0]">
                <Zap className="w-3.5 h-3.5" />
                <span>Crystallized From Voice</span>
              </div>
              <button
                type="button"
                onClick={() => appStore.dismissCrystallizedTurn()}
                aria-label="Dismiss crystallized card"
                className="text-[#94A3B8] p-0.5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {lastCrystallizedTurn.transcript && (
              <p className="text-xs italic text-[#E2E8F0] truncate">
                &ldquo;{lastCrystallizedTurn.transcript}&rdquo;
              </p>
            )}
            <div className="flex flex-wrap items-center gap-1.5">
              {lastCrystallizedTurn.partyLabel && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#111827] border border-[#00E5FF] text-xs font-semibold text-[#F8FAFC]">
                  <User className="w-3 h-3 text-[#00E5FF]" />
                  <span>{lastCrystallizedTurn.partyLabel}</span>
                </span>
              )}
              {lastCrystallizedTurn.items.slice(0, 2).map((it, i) => (
                <span
                  key={i}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#111827] border border-white/20 text-xs font-semibold text-[#F8FAFC] tabular-inr"
                >
                  <Package className="w-3 h-3 text-[#FF9900]" />
                  <span>{it.label}</span>
                </span>
              ))}
              <span className="ml-auto inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#111827] border border-[#00F5A0] font-display text-sm font-bold text-[#00F5A0] tabular-inr">
                <span>{formatInr(lastCrystallizedTurn.totalAmountPaise)}</span>
                <span className="text-[10px] uppercase">{lastCrystallizedTurn.modeLabel}</span>
              </span>
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Offline Replay Clarifications / Dead-Letter Queue */}
      {pendingReviewQueue.map((item) => (
        <div
          key={item.idempotencyKey}
          className="frosted-alabaster rounded-[20px] p-3 border-2 border-[#F59E0B] flex items-center justify-between gap-2"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[#78350F] font-bold text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.optimisticLabel}</span>
            </div>
            <div className="text-[11px] text-[#78350F]/90 truncate">
              {item.lastErrorMessage || 'Sync review chahiye'}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void syncCoordinator.retryDeadLetter(shop.id, item.idempotencyKey)}
              className="px-2.5 py-1.5 rounded-full bg-[#047857] text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Retry</span>
            </button>
            <button
              type="button"
              onClick={() => void syncCoordinator.discardQueueItem(shop.id, item.idempotencyKey)}
              aria-label="Discard queued item"
              className="p-1.5 text-[#881337] cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      ))}

      {/* Inline Voice Status, Clarification & Analytics Answers */}
      <VoiceTurnStatusStrip currentScreen="HOME" />

      {/* Section Header & Quick Pill Triggers */}
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <h2 className="font-mono-telemetry text-[11px] font-bold uppercase tracking-wider text-[#5C6B80] truncate">
          Aaj Ke Bill ({todayTransactions.length + todayExpenses.length})
        </h2>
        <div className="flex items-center gap-1.5 shrink-0">
          {onOpenCameraSnap && (
            <button
              type="button"
              onClick={onOpenCameraSnap}
              className="px-2.5 py-1 rounded-full bg-[#080C14] text-[#00E5FF] border border-[#00E5FF]/50 text-[11px] font-bold flex items-center gap-1 active:scale-95 transition-transform cursor-pointer"
            >
              <Camera className="w-3 h-3" />
              <span>Parchi</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => appStore.openAnalyticsInsights({ focus: 'SALES_TREND', range: '7D' })}
            className="px-2.5 py-1 rounded-full bg-white border border-[#DCE4F0] text-[#047857] text-[11px] font-bold flex items-center gap-1 active:scale-95 transition-transform cursor-pointer"
          >
            <TrendingUp className="w-3 h-3" />
            <span>Insights</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenManualEntry()}
            className="px-2.5 py-1 rounded-full bg-white border border-[#DCE4F0] text-[#0F172A] text-[11px] font-bold flex items-center gap-1 active:scale-95 transition-transform cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            <span>Bill</span>
          </button>
        </div>
      </div>

      {/* Quick Repeat Customer Khata Jump Chips */}
      {recentCustomers.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {recentCustomers.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => appStore.setState({ activeTab: 'KHATA', focusedPartyId: p.id })}
              className="px-2.5 py-1 rounded-full bg-white border border-[#DCE4F0] text-[11px] font-semibold text-[#0F172A] inline-flex items-center gap-1.5 shrink-0 active:scale-95 transition-transform cursor-pointer"
            >
              <User className="w-3 h-3 text-[#047857]" />
              <span className="max-w-[110px] truncate">{p.displayName || p.fullLabel}</span>
              {p.receivablePaise > 0 && (
                <span className="font-mono-telemetry text-[10px] font-bold text-[#78350F] tabular-inr">
                  {formatInr(p.receivablePaise)}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {/* Live Counter Stream: Transactions + Ready Job Cards + Expenses */}
      <div className="space-y-2.5">
        {todayTransactions.map((tx, idx) => {
          const undoWin = undoWindowsByEntityId[tx.id];
          const undoRemainingMs =
            undoWin && undoWin.expiresAtMs > nowMs ? undoWin.expiresAtMs - nowMs : undefined;
          const qsWin = quickSwitchWindowsByEntityId[tx.id];
          const qsRemainingMs =
            qsWin && qsWin.expiresAtMs > nowMs ? qsWin.expiresAtMs - nowMs : undefined;
          return (
            <motion.div
              key={tx.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, delay: Math.min(idx, 5) * 0.03 }}
            >
              <TransactionCard
                tx={tx}
                shop={shop}
                partyPhoneE164={tx.partyId ? partyPhoneById.get(tx.partyId) : null}
                onEditTx={(t) => onOpenManualEntry(t)}
                onAddMobile={(t) => setMobileSheetTx(t)}
                onViewProof={(url) => setProofModalUrl(url)}
                undoRemainingMs={undoRemainingMs}
                undoTotalMs={undoWin?.totalMs}
                onUndoTx={() => handleUndoEntity('TRANSACTION', tx.id)}
                quickSwitchWindow={qsWin}
                quickSwitchRemainingMs={qsRemainingMs}
                onSelectQuickSwitch={(opt) =>
                  performQuickSwitchAction(tx.id, opt, (d) => localStore.hydrateFromBootstrap(d))
                }
              />
            </motion.div>
          );
        })}

        {/* Ready Job Card Spotlight (Screen 3 Card B) */}
        {readyJobs.map((jc) => {
          const upiUri =
            shop.upiVpa && jc.balanceDuePaise > 0
              ? buildUpiUri({
                  upiVpa: shop.upiVpa,
                  payeeName: shop.upiPayeeName || shop.shopName,
                  amountPaise: jc.balanceDuePaise,
                  note: jc.jobCode,
                })
              : undefined;
          return (
            <article
              key={jc.id}
              className="frosted-alabaster rounded-[24px] p-3.5 border border-[#DCE4F0] flex items-center justify-between gap-2.5"
            >
              <div
                onClick={() => appStore.setState({ activeTab: 'JOBS', focusedJobCardId: jc.id })}
                role="button"
                tabIndex={0}
                onKeyDown={(e) =>
                  e.key === 'Enter' &&
                  appStore.setState({ activeTab: 'JOBS', focusedJobCardId: jc.id })
                }
                className="flex flex-col gap-1 min-w-0 cursor-pointer"
              >
                <div className="flex items-center gap-1.5">
                  <span className="font-mono-telemetry text-[11px] font-bold text-[#5C6B80]">
                    {jc.jobCode}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#D1FAE5] text-[#064E3B] text-[10px] font-bold">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />
                    <span>READY</span>
                  </span>
                </div>
                <h3 className="text-[15px] font-semibold text-[#0F172A] truncate">
                  {jc.customerName} • {jc.subjectDescription}
                </h3>
                <p className="text-xs font-medium text-[#475569] tabular-inr">
                  Bal: {formatInr(jc.balanceDuePaise)}
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  const msg = buildWhatsAppJobReadyMessage({
                    locale: shop.preferredLocale,
                    shopName: shop.shopName,
                    customerName: jc.customerName,
                    jobCode: jc.jobCode,
                    subjectDescription: jc.subjectDescription,
                    items: jc.items.map((it) => ({
                      description: it.description,
                      qtyMilli: it.qtyMilli,
                      unitLabel: it.unitLabel,
                      lineTotalPaise: it.lineTotalPaise,
                    })),
                    effectiveTotalPaise: jc.effectiveTotalPaise,
                    advancePaidPaise: jc.advancePaidPaise,
                    balanceDuePaise: jc.balanceDuePaise,
                    upiUri,
                  });
                  void shareBridge.openWhatsApp(jc.customerPhoneE164, msg);
                }}
                className="px-3 py-2 rounded-full bg-[#E8EEF7] border border-[#DCE4F0] text-[#0F172A] text-xs font-bold flex items-center gap-1 shrink-0 active:scale-95 transition-transform cursor-pointer"
              >
                <BellRing className="w-3.5 h-3.5 text-[#047857]" />
                <span>Pickup Alert</span>
              </button>
            </article>
          );
        })}

        {/* Today's Spoken/Manual Expenses */}
        {todayExpenses.map((exp) => {
          const undoWin = undoWindowsByEntityId[exp.id];
          const undoRemainingMs =
            undoWin && undoWin.expiresAtMs > nowMs ? undoWin.expiresAtMs - nowMs : undefined;
          const qsWin = quickSwitchWindowsByEntityId[exp.id];
          const qsRemainingMs =
            qsWin && qsWin.expiresAtMs > nowMs ? qsWin.expiresAtMs - nowMs : undefined;
          return (
            <div
              key={exp.id}
              className="frosted-alabaster rounded-[22px] p-3.5 border border-[#F43F5E]/40 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#0F172A] truncate">
                    {exp.description}
                  </div>
                  <div className="font-mono-telemetry text-[11px] font-bold text-[#5C6B80]">
                    Kharcha • {exp.paymentMode}
                  </div>
                </div>
                <div className="font-display text-lg font-bold tabular-inr text-[#881337] shrink-0">
                  -{formatInr(exp.amountPaise)}
                </div>
              </div>
              {qsWin && qsRemainingMs !== undefined && qsRemainingMs > 0 && (
                <QuickSwitchStrip
                  quickSwitch={qsWin}
                  remainingMs={qsRemainingMs}
                  onSelect={(opt) =>
                    performQuickSwitchAction(exp.id, opt, (d) =>
                      localStore.hydrateFromBootstrap(d)
                    )
                  }
                />
              )}
              {undoRemainingMs !== undefined && undoRemainingMs > 0 && (
                <UndoCountdownBar
                  compact
                  label={exp.description}
                  remainingMs={undoRemainingMs}
                  totalMs={undoWin?.totalMs ?? 10_000}
                  onUndo={() => handleUndoEntity('EXPENSE', exp.id)}
                  onEdit={() => appStore.setState({ activeTab: 'GALLA' })}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Deferred PWA Install Pill */}
      <DeferredPwaInstallBanner />

      {/* Add Mobile Number Modal */}
      {mobileSheetTx && (
        <AddMobileNumberSheet tx={mobileSheetTx} onClose={() => setMobileSheetTx(null)} />
      )}

      {/* Proof Image Lightbox */}
      {proofModalUrl && (
        <div className="fixed inset-0 z-50 bg-[#080C14]/85 backdrop-blur-xs flex items-center justify-center p-4 pt-[calc(env(safe-area-inset-top,0px)+16px)] pb-[calc(env(safe-area-inset-bottom,0px)+16px)]">
          <div className="relative max-w-md w-full obsidian-glass rounded-[24px] overflow-hidden border border-[#00E5FF]/50 shadow-2xl">
            <button
              type="button"
              onClick={() => setProofModalUrl(null)}
              aria-label="Close parchi proof"
              className="absolute top-3 right-3 w-9 h-9 rounded-full bg-[#080C14]/80 border border-white/20 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={proofModalUrl}
              alt="Parchi proof"
              className="w-full max-h-[75vh] object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};
