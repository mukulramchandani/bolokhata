// src/client/components/ledger/HomeStreamScreen.tsx
import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  BellRing,
  Camera,
  Loader2,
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
import type {
  ClarificationChip,
  TransactionCardDto,
  TtsResponsePayload,
  VoiceTurnResponseDto,
} from '@shared/contracts';
import { formatInr, rupeesToPaise } from '@shared/currency';
import { formatIstTimeLabel, getCurrentIstDate, getIstHour } from '@shared/istDate';
import { generateUlid } from '@shared/ulid';
import { buildUpiUri, buildWhatsAppJobReadyMessage } from '@shared/whatsappTemplates';
import { usePlatform } from '../../adapters/PlatformProvider';
import { Earcons } from '../../adapters/media/earconsAndHaptics';
import {
  apiFetchJson,
  appStore,
  fetchAndHydrateBootstrap,
  useAppState,
  type OptimisticVoiceTurn,
} from '../../state/appStore';
import { TransactionCard } from './TransactionCard';
import { AddMobileNumberSheet } from './AddMobileNumberSheet';
import { BoloKhataMicEmblem } from '../layout/BoloKhataLogo';
import { ClarificationSheet } from '../voice/ClarificationSheet';
import { QuickSwitchStrip } from '../voice/QuickSwitchStrip';
import { UndoCountdownBar } from '../voice/UndoCountdownBar';
import { AnalyticsVoiceHighlightCard } from '../voice/AnalyticsVoiceHighlightCard';
import { DeferredPwaInstallBanner } from '../onboarding/DeferredPwaInstallBanner';
import { performQuickSwitchAction } from '../../state/quickSwitchActions';

interface Props {
  onOpenManualEntry: (tx?: TransactionCardDto) => void;
  onOpenCameraSnap?: () => void;
}

export const HomeStreamScreen: React.FC<Props> = ({ onOpenManualEntry, onOpenCameraSnap }) => {
  const { syncCoordinator, audioRecorder, localStore, shareBridge } = usePlatform();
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
    latestAnalyticsHighlight,
    latestAnalyticsHighlightTranscript,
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

  const handleClarifyTurn = (turn: OptimisticVoiceTurn, chip: ClarificationChip) => {
    if (!turn.voiceTurnId) return;
    const chosenField = String(chip.patchPayload.field || 'payment_mode');
    const chosenValue = String(chip.patchPayload.value || '');
    const businessDateIst = turn.draftPreview?.businessDateIst ?? getCurrentIstDate();
    const now = Date.now();
    const snapshot = appStore.captureOptimisticSnapshot();
    const activityId = `clarify:${turn.voiceTurnId}`;

    const draft = turn.draftPreview;
    const resolvedTotalPaise =
      chosenField === 'explicit_total_inr'
        ? rupeesToPaise(Number(chosenValue || 0))
        : (draft?.totalAmountPaise ?? 0);

    let resolvedPartyId = draft?.partyId ?? null;
    let resolvedPartyName = draft?.partyName ?? null;
    if (chosenField === 'party_id') {
      resolvedPartyId = chosenValue;
      resolvedPartyName = chip.label;
    } else if (chosenField === 'party_name') {
      resolvedPartyId = null;
      resolvedPartyName = chosenValue;
    }

    const modeFromChip =
      chosenField === 'payment_mode'
        ? (chosenValue as 'CASH' | 'UPI' | 'UDHAAR')
        : (draft?.paymentMode ?? 'CASH');

    let tempTxId: string | undefined;
    appStore.removeOptimisticVoiceTurn(turn.idempotencyKey);
    Earcons.committed();
    appStore.beginLiveActivity(activityId, `${chip.label} • Bill save ho raha hai...`);

    if (resolvedTotalPaise > 0) {
      tempTxId = generateUlid(now);
      const isUpi = modeFromChip === 'UPI';
      const isUdhaar = modeFromChip === 'UDHAAR';
      const isCash = !isUpi && !isUdhaar;
      const optimisticTx: TransactionCardDto = {
        id: tempTxId,
        txType: draft?.txType ?? 'SALE_BILL',
        invoiceNumber: null,
        partyId: resolvedPartyId,
        partyName: resolvedPartyName,
        sourceChannel: 'VOICE',
        businessDateIst,
        isGstInvoice: false,
        subtotalPaise: resolvedTotalPaise,
        cgstPaise: 0,
        sgstPaise: 0,
        igstPaise: 0,
        totalAmountPaise: resolvedTotalPaise,
        cashPaidPaise: isCash ? resolvedTotalPaise : 0,
        upiPaidPaise: isUpi ? resolvedTotalPaise : 0,
        advanceAdjustedPaise: 0,
        udhaarBalancePaise: isUdhaar ? resolvedTotalPaise : 0,
        dueDateIst: null,
        proofPhotoUrl: null,
        itemsSummary: draft?.itemsSummary || 'Counter Bill',
        status: 'COMMITTED',
        undoExpiresAtMs: now + 10_000,
        createdAtMs: now,
      };
      appStore.optimisticUpsertTransaction(optimisticTx);
    }

    void apiFetchJson<VoiceTurnResponseDto>('/api/voice/clarify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: generateUlid(),
        pendingTurnId: turn.voiceTurnId,
        chosenField,
        value: chosenValue,
        businessDateIst,
        deferTts: true,
      }),
    })
      .then(async (res) => {
        appStore.applyVoiceTurnResolved(turn.idempotencyKey, res.data, Date.now(), tempTxId);
        const invUpdates =
          res.data.updatedInventoryItems && res.data.updatedInventoryItems.length > 0
            ? res.data.updatedInventoryItems
            : res.data.intent === 'WALK_TALK_STOCK' && res.data.stockQueryItems && res.data.stockQueryItems.length > 0
              ? res.data.stockQueryItems
              : [];
        if (invUpdates.length > 0) {
          void localStore.upsertInventoryItems(invUpdates).catch(() => undefined);
        }
        appStore.finishLiveActivity(
          activityId,
          'EMERALD',
          res.data.tts.spokenText || 'Bill save ho gaya!'
        );
        void fetchAndHydrateBootstrap((d) => localStore.hydrateFromBootstrap(d)).catch(() => undefined);

        let ttsToPlay = res.data.tts;
        if (ttsToPlay.mode === 'CLIENT_SPEECH_SYNTHESIS' && navigator.onLine && ttsToPlay.spokenText) {
          try {
            const ttsRes = await apiFetchJson<TtsResponsePayload>('/api/voice/tts', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ text: ttsToPlay.spokenText, locale: ttsToPlay.locale }),
            });
            ttsToPlay = ttsRes.data;
          } catch {
            // fallback
          }
        }
        await audioRecorder.playTtsPayload(ttsToPlay);
      })
      .catch((err) => {
        appStore.restoreOptimisticSnapshot(snapshot);
        appStore.addOptimisticVoiceTurn({ ...turn, busyClarifying: false });
        appStore.finishLiveActivity(
          activityId,
          'CRIMSON',
          err instanceof Error ? err.message : 'Bill save nahi ho paya — wapas rakha gaya'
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

      {/* Voice Analytics Highlight Card */}
      {latestAnalyticsHighlight && (
        <AnalyticsVoiceHighlightCard
          card={latestAnalyticsHighlight}
          transcript={latestAnalyticsHighlightTranscript}
          onDismiss={() => appStore.clearLatestAnalyticsHighlight()}
        />
      )}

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

      {/* Optimistic Parallel Processing / Per-Bill Clarification Cards */}
      {optimisticVoiceTurns.length > 0 && (
        <div className="space-y-2.5">
          {optimisticVoiceTurns.map((turn) => {
            if (turn.status === 'NEEDS_CLARIFICATION' && turn.chips) {
              return (
                <ClarificationSheet
                  key={turn.idempotencyKey}
                  embedded
                  voiceTurnId={turn.voiceTurnId}
                  transcript={turn.transcript}
                  question={turn.question || 'Confirm karein:'}
                  chips={turn.chips}
                  draftPreview={turn.draftPreview}
                  onSelectChip={(chip) => handleClarifyTurn(turn, chip)}
                  onDismiss={() => appStore.removeOptimisticVoiceTurn(turn.idempotencyKey)}
                />
              );
            }

            if (turn.status === 'ERROR') {
              return (
                <div
                  key={turn.idempotencyKey}
                  className="frosted-alabaster rounded-[20px] p-3 border-2 border-[#F43F5E] flex items-start justify-between gap-2"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5 text-[#881337] font-bold text-xs">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>Bill add nahi ho paya</span>
                    </div>
                    {turn.transcript && (
                      <div className="text-[11px] text-[#881337]/85 italic truncate">
                        &ldquo;{turn.transcript}&rdquo;
                      </div>
                    )}
                    <div className="text-xs font-semibold text-[#881337]">
                      {turn.errorMessage || 'Dobara bolein ya Manual Entry karein.'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => appStore.removeOptimisticVoiceTurn(turn.idempotencyKey)}
                    aria-label="Dismiss failed voice turn"
                    className="p-1 text-[#881337] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              );
            }

            return (
              <div
                key={turn.idempotencyKey}
                className="obsidian-glass rounded-[22px] p-3 border border-[#00E5FF] text-[#F8FAFC] flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-full liquid-orb-emerald border border-white/25 flex items-center justify-center shrink-0 animate-pulse">
                    <BoloKhataMicEmblem size={28} rupeeColor="#00A870" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-bold text-xs text-[#F8FAFC]">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00F5A0] shrink-0" />
                      <span className="truncate">{turn.label}</span>
                    </div>
                    <div className="text-[11px] text-[#94A3B8]">
                      {formatIstTimeLabel(turn.createdAtMs)} • Agla bill turant bol sakte hain
                    </div>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-[#111827] border border-[#00F5A0]/50 text-[#00F5A0] text-[10px] font-bold shrink-0">
                  Processing
                </span>
              </div>
            );
          })}
        </div>
      )}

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
