// src/client/components/ledger/HomeStreamScreen.tsx
import React, { useEffect, useState } from 'react';
import { Plus, Sparkles, RefreshCw, Trash2, AlertCircle, X, Loader2, TrendingUp, Camera } from 'lucide-react';
import type { ClarificationChip, TransactionCardDto, TtsResponsePayload, VoiceTurnResponseDto } from '@shared/contracts';
import { formatInr, rupeesToPaise } from '@shared/currency';
import { formatIstTimeLabel, getCurrentIstDate } from '@shared/istDate';
import { generateUlid } from '@shared/ulid';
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
import { UndoCountdownBar } from '../voice/UndoCountdownBar';
import { AnalyticsVoiceHighlightCard } from '../voice/AnalyticsVoiceHighlightCard';

interface Props {
  onOpenManualEntry: (tx?: TransactionCardDto) => void;
  onOpenCameraSnap?: () => void;
}

export const HomeStreamScreen: React.FC<Props> = ({ onOpenManualEntry, onOpenCameraSnap }) => {
  const { syncCoordinator, audioRecorder, localStore } = usePlatform();
  const {
    shop,
    parties,
    todayTransactions,
    todayExpenses,
    todayGalla,
    outboundQueue,
    optimisticVoiceTurns,
    undoWindowsByEntityId,
    latestAnalyticsHighlight,
    latestAnalyticsHighlightTranscript,
  } = useAppState();
  const [proofModalUrl, setProofModalUrl] = useState<string | null>(null);
  const [mobileSheetTx, setMobileSheetTx] = useState<TransactionCardDto | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const hasActiveUndo = Object.keys(undoWindowsByEntityId).length > 0;
  useEffect(() => {
    if (!hasActiveUndo) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      appStore.pruneExpiredUndoWindows(now);
    }, 250);
    return () => window.clearInterval(timer);
  }, [hasActiveUndo]);

  if (!shop) return null;

  const partyPhoneById = new Map(parties.map((p) => [p.id, p.phoneE164]));
  const pendingReviewQueue = outboundQueue.filter(
    (q) => q.status === 'NEEDS_USER_CLARIFICATION' || q.status === 'DEAD_LETTER'
  );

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

    // Build instant optimistic bill preview so closing the question & updating Galla takes 0ms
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
            // Fall back smoothly to local speech synthesis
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

  const cashBillsCount = todayTransactions.filter((t) => t.cashPaidPaise > 0).length;
  const upiBillsCount = todayTransactions.filter((t) => t.upiPaidPaise > 0).length;
  const udhaarBillsCount = todayTransactions.filter((t) => t.udhaarBalancePaise > 0).length;

  return (
    <div className="space-y-3 lg:grid lg:grid-cols-12 lg:gap-6 lg:items-start lg:space-y-0">
      {/* Main Bills Feed Column */}
      <div className="space-y-3 lg:col-span-8">
      {/* Guided First Magic Moment Prompt */}
      {totalCount === 0 && (
        <div className="bg-white rounded-[14px] p-4 shadow-card border-l-4 border-l-[#EA580C] space-y-2">
          <div className="flex items-center gap-2 text-[#C2410C] font-bold text-base">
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

      {/* Voice Analytics Highlight Card */}
      {latestAnalyticsHighlight && (
        <AnalyticsVoiceHighlightCard
          card={latestAnalyticsHighlight}
          transcript={latestAnalyticsHighlightTranscript}
          onDismiss={() => appStore.clearLatestAnalyticsHighlight()}
        />
      )}

      <div className="flex items-center justify-between pt-1 gap-2">
        <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#3D474D] truncate">
          AAJ KE BILL ({todayTransactions.length + todayExpenses.length})
        </h2>
        <div className="flex items-center gap-1.5 shrink-0">
          {onOpenCameraSnap && (
            <button
              type="button"
              onClick={onOpenCameraSnap}
              className="px-2.5 py-1.5 rounded-lg bg-[#E3F7ED] border border-[#066E43]/30 text-[#044B2D] text-xs font-extrabold flex items-center gap-1 active:scale-95 transition-transform"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Parchi</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => appStore.openAnalyticsInsights({ focus: 'SALES_TREND', range: '7D' })}
            className="px-2.5 py-1.5 rounded-lg bg-[#FFF4ED] border border-[#EA580C]/35 text-[#C2410C] text-xs font-extrabold flex items-center gap-1 active:scale-95 transition-transform"
          >
            <TrendingUp className="w-3.5 h-3.5" />
            <span>Insights</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenManualEntry()}
            className="px-2.5 py-1.5 rounded-lg bg-[#EFECE4] border border-[#C9C4B8] text-xs font-bold flex items-center gap-1 active:scale-95 transition-transform"
          >
            <Plus className="w-3.5 h-3.5" />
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
                  transcript={turn.transcript}
                  question={turn.question || 'Confirm karein:'}
                  chips={turn.chips}
                  onSelectChip={(chip) => handleClarifyTurn(turn, chip)}
                  onDismiss={() => appStore.removeOptimisticVoiceTurn(turn.idempotencyKey)}
                />
              );
            }

            if (turn.status === 'ERROR') {
              return (
                <div
                  key={turn.idempotencyKey}
                  className="bg-[#FEECEC] rounded-[14px] p-3 shadow-card border-l-4 border-l-[#B91C1C] flex items-start justify-between gap-2"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5 text-[#7F1D1D] font-bold text-sm">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>Bill add nahi ho paya</span>
                    </div>
                    {turn.transcript && (
                      <div className="text-xs text-[#7F1D1D]/80 italic truncate">
                        &ldquo;{turn.transcript}&rdquo;
                      </div>
                    )}
                    <div className="text-xs font-semibold text-[#7F1D1D]">
                      {turn.errorMessage || 'Dobara bolein ya Manual Entry karein.'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => appStore.removeOptimisticVoiceTurn(turn.idempotencyKey)}
                    aria-label="Dismiss failed voice turn"
                    className="p-1 text-[#7F1D1D]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              );
            }

            return (
              <div
                key={turn.idempotencyKey}
                className="bg-white rounded-[14px] p-3.5 shadow-card border-l-4 border-l-[#EA580C] flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#F97316] to-[#C2410C] flex items-center justify-center shrink-0 animate-pulse">
                    <BoloKhataMicEmblem size={24} rupeeColor="#EA580C" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-bold text-sm text-[#111618]">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#EA580C] shrink-0" />
                      <span className="truncate">{turn.label}</span>
                    </div>
                    <div className="text-xs text-[#3D474D]">
                      {formatIstTimeLabel(turn.createdAtMs)} • Agla bill turant bol sakte hain
                    </div>
                  </div>
                </div>
                <span className="px-2 py-1 rounded-full bg-orange-50 text-[#C2410C] text-[11px] font-bold shrink-0 border border-orange-200">
                  Processing
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Transactions Feed */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-2.5 lg:gap-3.5 items-start">
        {todayTransactions.map((tx) => {
          const undoWin = undoWindowsByEntityId[tx.id];
          const undoRemainingMs =
            undoWin && undoWin.expiresAtMs > nowMs ? undoWin.expiresAtMs - nowMs : undefined;
          return (
            <TransactionCard
              key={tx.id}
              tx={tx}
              shop={shop}
              partyPhoneE164={tx.partyId ? partyPhoneById.get(tx.partyId) : null}
              onEditTx={(t) => onOpenManualEntry(t)}
              onAddMobile={(t) => setMobileSheetTx(t)}
              onViewProof={(url) => setProofModalUrl(url)}
              undoRemainingMs={undoRemainingMs}
              undoTotalMs={undoWin?.totalMs}
              onUndoTx={() => handleUndoEntity('TRANSACTION', tx.id)}
            />
          );
        })}

        {/* Today's Spoken/Manual Expenses */}
        {todayExpenses.map((exp) => {
          const undoWin = undoWindowsByEntityId[exp.id];
          const undoRemainingMs =
            undoWin && undoWin.expiresAtMs > nowMs ? undoWin.expiresAtMs - nowMs : undefined;
          return (
            <div
              key={exp.id}
              className="bg-white rounded-[14px] p-3 shadow-card space-y-2 border-l-4 border-l-[#B91C1C]"
            >
              <div className="flex items-center justify-between gap-2">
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
      </div>

      {/* Desktop Right Counter Summary Sidebar */}
      <aside className="hidden lg:block lg:col-span-4 lg:sticky lg:top-20 space-y-4">
        <section className="bg-white rounded-2xl p-4 shadow-card border border-[#E6E1D5] space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-[#111618]">Aaj Ka Galla Summary</h3>
            <button
              type="button"
              onClick={() =>
                appStore.setState({ activeTab: 'GALLA', gallaSubTab: 'GALLA', focusedPartyId: null })
              }
              className="text-xs font-extrabold text-[#0A5C36] hover:underline cursor-pointer"
            >
              Galla Match &rarr;
            </button>
          </div>

          <div className="space-y-2 text-sm border-t border-b border-[#EFECE4] py-2.5">
            <div className="flex justify-between">
              <span className="text-[#3D474D]">Opening Cash</span>
              <span className="font-bold tabular-inr">{formatInr(todayGalla?.openingCashPaise ?? 0)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#3D474D]">+ Cash Sales ({cashBillsCount})</span>
              <span className="font-bold tabular-inr text-[#044B2D]">
                +{formatInr(todayGalla?.cashSalesInPaise ?? 0)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#3D474D]">UPI Jama ({upiBillsCount})</span>
              <span className="font-bold tabular-inr text-[#0369A1]">
                {formatInr(todayGalla?.upiTotalInPaise ?? 0)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#3D474D]">Naya Udhaar ({udhaarBillsCount})</span>
              <span className="font-bold tabular-inr text-[#7A3700]">
                {formatInr(todayGalla?.newUdhaarGivenPaise ?? 0)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#3D474D]">- Kharche ({todayExpenses.length})</span>
              <span className="font-bold tabular-inr text-[#B91C1C]">
                -{formatInr(todayGalla?.cashExpensesOutPaise ?? 0)}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-between pt-0.5">
            <span className="text-xs font-bold uppercase tracking-wide text-[#3D474D]">
              Expected Closing Cash
            </span>
            <span className="text-xl font-extrabold tabular-inr text-[#044B2D]">
              {formatInr(todayGalla?.expectedClosingCashPaise ?? 0)}
            </span>
          </div>
        </section>

        <section className="bg-white rounded-2xl p-4 shadow-card border border-[#E6E1D5] space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#C2410C]">
            <Sparkles className="w-4 h-4" />
            <span>Voice Commands Examples</span>
          </div>
          <div className="space-y-1.5 text-xs font-medium text-[#3D474D]">
            <div className="p-2.5 rounded-xl bg-[#F6F4EE] text-[#111618] font-semibold">
              &ldquo;Sharma ji ka 450 ka bill — 200 UPI baaki udhaar&rdquo;
            </div>
            <div className="p-2.5 rounded-xl bg-[#F6F4EE] text-[#111618] font-semibold">
              &ldquo;Raju Plumber ne 500 cash jama kar diya&rdquo;
            </div>
            <div className="p-2.5 rounded-xl bg-[#F6F4EE] text-[#111618] font-semibold">
              &ldquo;Chai nashta mein 120 kharcha hua&rdquo;
            </div>
          </div>
        </section>
      </aside>

      {/* Add Mobile Number Modal */}
      {mobileSheetTx && (
        <AddMobileNumberSheet
          tx={mobileSheetTx}
          onClose={() => setMobileSheetTx(null)}
        />
      )}

      {/* Proof Image Lightbox */}
      {proofModalUrl && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="relative max-w-md md:max-w-xl w-full bg-white rounded-2xl overflow-hidden shadow-2xl">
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
