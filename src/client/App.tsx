import { AlertTriangle, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getTodayIstIso } from '../shared/date';
import { getLocaleConfig } from '../shared/languages';
import type {
  ClarificationDTO,
  CustomerDTO,
  DemoPresetId,
  LineItem,
  ReminderItemDTO,
  RuntimeCapabilities,
  ShopDTO,
  ShopStatsDTO,
  SupportedLocale,
  TransactionDTO,
  TransactionType,
  VoiceTurnResponse,
} from '../shared/types';
import { AnalyticsPanel } from './components/AnalyticsPanel';
import { ClarificationCard } from './components/ClarificationCard';
import { DemoPresetsBar } from './components/DemoPresetsBar';
import { HeaderBar } from './components/HeaderBar';
import { LedgerList } from './components/LedgerList';
import { ReminderSheet } from './components/ReminderSheet';
import { StatsStrip } from './components/StatsStrip';
import { TransactionFormModal } from './components/TransactionFormModal';
import { UndoToast } from './components/UndoToast';
import { VoiceDock, type VoiceUiState } from './components/VoiceDock';
import { VoiceTranscriptBanner } from './components/VoiceTranscriptBanner';
import { useAudioPlayer } from './hooks/useAudioPlayer';
import { useOfflineSync } from './hooks/useOfflineSync';
import { type RecordedClip, useVoiceRecorder } from './hooks/useVoiceRecorder';
import {
  ApiRequestError,
  clearMemorySnapshot,
  createTransaction,
  fetchBootstrap,
  hydrateDemoShop,
  loadMemorySnapshot,
  patchTransaction,
  resetDemoShop,
  saveMemorySnapshot,
  sendClarifyChip,
  sendDemoPreset,
  sendVoiceText,
  sendVoiceTurn,
  settleTransaction,
  undoTransaction,
  updateShopUpi,
} from './lib/api';

const SHOP_ID = 'demo_shop_1';
const THEME_STORAGE_KEY = 'bolokhata_theme_v1';

export function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);
  const [shop, setShop] = useState<ShopDTO | null>(null);
  const [capabilities, setCapabilities] = useState<RuntimeCapabilities | null>(
    null,
  );
  const [stats, setStats] = useState<ShopStatsDTO | null>(null);
  const [transactions, setTransactions] = useState<TransactionDTO[]>([]);
  const [dueReminders, setDueReminders] = useState<ReminderItemDTO[]>([]);
  const [customers, setCustomers] = useState<CustomerDTO[]>([]);
  const [detectedLanguage, setDetectedLanguage] =
    useState<SupportedLocale>('hi-IN');

  const [uiState, setUiState] = useState<VoiceUiState>('IDLE');
  const [latestTurn, setLatestTurn] = useState<VoiceTurnResponse | null>(null);
  const [clarification, setClarification] = useState<ClarificationDTO | null>(
    null,
  );
  const [undoTarget, setUndoTarget] = useState<{
    tx: TransactionDTO;
    expiresAt: number;
  } | null>(null);
  const [highlightedTxId, setHighlightedTxId] = useState<string | null>(null);
  const [highlightSummary, setHighlightSummary] = useState(false);

  const [reminderSheetOpen, setReminderSheetOpen] = useState(false);
  const [modalState, setModalState] = useState<
    | { open: false }
    | { open: true; mode: 'create'; tx?: null }
    | { open: true; mode: 'edit'; tx: TransactionDTO }
  >({ open: false });
  const [isSavingForm, setIsSavingForm] = useState(false);
  const [settlingTxId, setSettlingTxId] = useState<string | null>(null);
  const [isUndoing, setIsUndoing] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [activePreset, setActivePreset] = useState<DemoPresetId | null>(null);
  const [isSubmittingText, setIsSubmittingText] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);

  const undoTimerRef = useRef<number | null>(null);
  const summaryTimerRef = useRef<number | null>(null);

  const { isSpeaking, unlockAudio, playReply, stopPlayback } = useAudioPlayer();

  const clearUndoWindow = useCallback(() => {
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setUndoTarget(null);
  }, []);

  const refreshBootstrap = useCallback(async () => {
    let data = await fetchBootstrap(SHOP_ID);
    if (data.capabilities?.storageMode === 'memory') {
      const saved = loadMemorySnapshot(SHOP_ID);
      if (saved) {
        data = await hydrateDemoShop(SHOP_ID, saved);
      } else {
        saveMemorySnapshot(SHOP_ID, data.memorySnapshot);
      }
    }
    setShop(data.shop);
    setCapabilities(data.capabilities);
    setStats(data.stats);
    setTransactions(data.transactions);
    setDueReminders(data.dueReminders);
    setCustomers(data.customers);
    setDetectedLanguage(data.shop.defaultLanguage);
  }, []);

  useEffect(() => {
    refreshBootstrap()
      .catch((err) => {
        setBannerError(
          err instanceof Error
            ? err.message
            : 'Unable to load demo shop ledger.',
        );
      })
      .finally(() => setIsBootstrapping(false));
  }, [refreshBootstrap]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
      }
      if (summaryTimerRef.current !== null) {
        window.clearTimeout(summaryTimerRef.current);
      }
    };
  }, []);

  const applyTurnResponse = useCallback(
    async (res: VoiceTurnResponse) => {
      setBannerError(null);
      setLatestTurn(res);
      setDetectedLanguage(res.detectedLanguage);
      setStats(res.updatedStats);
      setDueReminders(res.reminders);
      if (res.customers) {
        setCustomers(res.customers);
      }

      if (res.memorySnapshot) {
        saveMemorySnapshot(SHOP_ID, res.memorySnapshot);
      }

      if (res.transactions) {
        setTransactions(res.transactions);
      }

      if (res.affectedTransaction) {
        setHighlightedTxId(res.affectedTransaction.id);
        if (!res.transactions) {
          fetchBootstrap(SHOP_ID)
            .then((boot) => {
              setTransactions(boot.transactions);
              setStats(boot.stats);
              setDueReminders(boot.dueReminders);
              setCustomers(boot.customers);
            })
            .catch(() => {});
        }
      }

      if (res.state === 'AWAITING_CLARIFICATION' && res.clarification) {
        setClarification(res.clarification);
        clearUndoWindow();
        setUiState('AWAITING_CLARIFICATION');
      } else {
        setClarification(null);
        if (
          res.state === 'COMMITTED' &&
          res.affectedTransaction &&
          res.undoExpiresAt &&
          res.intent !== 'UNDO_LAST'
        ) {
          clearUndoWindow();
          setUndoTarget({
            tx: res.affectedTransaction,
            expiresAt: res.undoExpiresAt,
          });
          const remaining = Math.max(500, res.undoExpiresAt - Date.now());
          undoTimerRef.current = window.setTimeout(() => {
            setUndoTarget(null);
            setUiState((curr) => (curr === 'UNDO_WINDOW' ? 'IDLE' : curr));
          }, remaining);
        } else {
          clearUndoWindow();
        }
      }

      if (res.openReminderSheet) {
        setReminderSheetOpen(true);
      }

      if (res.intent === 'QUERY_SUMMARY') {
        setHighlightSummary(true);
        if (summaryTimerRef.current !== null) {
          window.clearTimeout(summaryTimerRef.current);
        }
        summaryTimerRef.current = window.setTimeout(() => {
          setHighlightSummary(false);
        }, 4200);
      }

      setUiState('SPEAKING');
      await playReply({
        audioBase64: res.ttsAudioBase64,
        mimeType: res.ttsMimeType,
        fallbackText: res.spokenReply,
        locale: res.detectedLanguage,
      });

      setUiState((curr) => {
        if (curr === 'RECORDING' || curr === 'PROCESSING') return curr;
        if (res.state === 'AWAITING_CLARIFICATION' && res.clarification) {
          return 'AWAITING_CLARIFICATION';
        }
        if (
          res.state === 'COMMITTED' &&
          res.undoExpiresAt &&
          res.undoExpiresAt > Date.now() &&
          res.intent !== 'UNDO_LAST'
        ) {
          return 'UNDO_WINDOW';
        }
        return 'IDLE';
      });
    },
    [clearUndoWindow, playReply],
  );

  const { isOnline, queuedCount, isSyncing, enqueueClip, drainQueue } =
    useOfflineSync({
      onClipSynced: async (res) => {
        await applyTurnResponse(res);
      },
    });

  const handleClipReady = useCallback(
    async (clip: RecordedClip) => {
      setBannerError(null);

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueueClip({
          blob: clip.blob,
          mimeType: clip.mimeType,
          shopId: SHOP_ID,
          pendingTurnId: clarification?.pendingTurnId ?? null,
          clientNoiseDb: clip.peakDb,
          browserTranscript: clip.browserTranscript,
        });
        setUiState('IDLE');
        setBannerError(
          'Offline — voice entry saved locally and will auto-sync when signal returns.',
        );
        return;
      }

      setUiState('PROCESSING');
      try {
        const res = await sendVoiceTurn({
          blob: clip.blob,
          mimeType: clip.mimeType,
          shopId: SHOP_ID,
          pendingTurnId: clarification?.pendingTurnId ?? null,
          clientNoiseDb: clip.peakDb,
          browserTranscript: clip.browserTranscript,
        });
        await applyTurnResponse(res);
      } catch (err) {
        if (err instanceof ApiRequestError && err.isNetworkError) {
          await enqueueClip({
            blob: clip.blob,
            mimeType: clip.mimeType,
            shopId: SHOP_ID,
            pendingTurnId: clarification?.pendingTurnId ?? null,
            clientNoiseDb: clip.peakDb,
            browserTranscript: clip.browserTranscript,
          });
          setUiState('IDLE');
          setBannerError(
            'Network dropped — voice entry saved offline and will auto-sync.',
          );
          return;
        }
        setUiState('ERROR');
        setBannerError(
          err instanceof Error ? err.message : 'Failed to process voice turn.',
        );
      }
    },
    [applyTurnResponse, clarification?.pendingTurnId, enqueueClip],
  );

  const handleSilentOrShort = useCallback(() => {
    const promptText = getLocaleConfig(detectedLanguage).silencePromptText;
    setUiState('SPEAKING');
    playReply({
      audioBase64: null,
      mimeType: null,
      fallbackText: promptText,
      locale: detectedLanguage,
    }).finally(() => {
      setUiState(clarification ? 'AWAITING_CLARIFICATION' : 'IDLE');
    });
  }, [clarification, detectedLanguage, playReply]);

  const handleRecorderError = useCallback((message: string) => {
    setBannerError(message);
    setUiState('ERROR');
  }, []);

  const { isRecording, audioLevel, startRecording, stopRecording } =
    useVoiceRecorder({
      onClipReady: handleClipReady,
      onSilentOrShort: handleSilentOrShort,
      onError: handleRecorderError,
    });

  useEffect(() => {
    if (isRecording) {
      setUiState('RECORDING');
    }
  }, [isRecording]);

  const handleMicPress = () => {
    unlockAudio();

    if (isRecording) {
      stopRecording();
      return;
    }

    if (isSpeaking) {
      stopPlayback();
    }

    setBannerError(null);
    startRecording();
  };

  const handleSelectClarifyChip = async (chipValue: string) => {
    if (!clarification) return;
    unlockAudio();
    setBannerError(null);
    setUiState('PROCESSING');
    try {
      const res = await sendClarifyChip({
        shopId: SHOP_ID,
        pendingTurnId: clarification.pendingTurnId,
        chipValue,
      });
      await applyTurnResponse(res);
    } catch (err) {
      setUiState('AWAITING_CLARIFICATION');
      setBannerError(
        err instanceof Error ? err.message : 'Could not apply clarification.',
      );
    }
  };

  const handleRunPreset = async (presetId: DemoPresetId) => {
    unlockAudio();
    setBannerError(null);
    setActivePreset(presetId);
    setUiState('PROCESSING');
    try {
      const res = await sendDemoPreset({
        shopId: SHOP_ID,
        presetId,
        pendingTurnId: clarification?.pendingTurnId ?? null,
      });
      await applyTurnResponse(res);
    } catch (err) {
      setUiState('ERROR');
      setBannerError(
        err instanceof Error ? err.message : 'Demo preset failed.',
      );
    } finally {
      setActivePreset(null);
    }
  };

  const handleRunTextCommand = async (textInput: string) => {
    unlockAudio();
    setBannerError(null);
    setIsSubmittingText(true);
    setUiState('PROCESSING');
    try {
      const res = await sendVoiceText({
        shopId: SHOP_ID,
        textInput,
        pendingTurnId: clarification?.pendingTurnId ?? null,
      });
      await applyTurnResponse(res);
    } catch (err) {
      setUiState('ERROR');
      setBannerError(
        err instanceof Error ? err.message : 'Voice simulator command failed.',
      );
    } finally {
      setIsSubmittingText(false);
    }
  };

  const handleUndo = async () => {
    if (!undoTarget || isUndoing) return;
    unlockAudio();
    setIsUndoing(true);
    try {
      const res = await undoTransaction(undoTarget.tx.id, SHOP_ID);
      if (res.memorySnapshot) saveMemorySnapshot(SHOP_ID, res.memorySnapshot);
      setStats(res.stats);
      setTransactions(res.transactions);
      setDueReminders(res.dueReminders);
      if (res.customers) setCustomers(res.customers);
      clearUndoWindow();
      setUiState('SPEAKING');
      await playReply({
        audioBase64: res.ttsAudioBase64,
        mimeType: res.ttsMimeType,
        fallbackText: res.spokenReply,
        locale: detectedLanguage,
      });
      setUiState('IDLE');
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : 'Could not undo entry.',
      );
    } finally {
      setIsUndoing(false);
    }
  };

  const handleSaveFormModal = async (payload: {
    txId?: string;
    customerName: string;
    customerPhone: string | null;
    totalAmount: number;
    type: TransactionType;
    dueDate: string | null;
    items: LineItem[];
  }) => {
    setIsSavingForm(true);
    try {
      const res = payload.txId
        ? await patchTransaction(payload.txId, {
            shopId: SHOP_ID,
            customerName: payload.customerName,
            customerPhone: payload.customerPhone,
            totalAmount: payload.totalAmount,
            type: payload.type,
            dueDate: payload.dueDate,
            items: payload.items,
          })
        : await createTransaction({
            shopId: SHOP_ID,
            customerName: payload.customerName,
            customerPhone: payload.customerPhone,
            totalAmount: payload.totalAmount,
            type: payload.type,
            dueDate: payload.dueDate,
            items: payload.items,
            detectedLanguage,
          });

      if (res.memorySnapshot) saveMemorySnapshot(SHOP_ID, res.memorySnapshot);
      setStats(res.stats);
      setTransactions(res.transactions);
      setDueReminders(res.dueReminders);
      if (res.customers) setCustomers(res.customers);
      setHighlightedTxId(res.transaction.id);
      setModalState({ open: false });
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : 'Failed to save entry.',
      );
    } finally {
      setIsSavingForm(false);
    }
  };

  const handleSettleTransaction = async (tx: TransactionDTO) => {
    if (settlingTxId) return;
    unlockAudio();
    setSettlingTxId(tx.id);
    try {
      const res = await settleTransaction(tx.id, SHOP_ID);
      if (res.memorySnapshot) saveMemorySnapshot(SHOP_ID, res.memorySnapshot);
      setStats(res.stats);
      setTransactions(res.transactions);
      setDueReminders(res.dueReminders);
      if (res.customers) setCustomers(res.customers);
      setHighlightedTxId(res.transaction.id);
      await playReply({
        audioBase64: res.ttsAudioBase64,
        mimeType: res.ttsMimeType,
        fallbackText: res.spokenReply,
        locale: tx.detectedLanguage,
      });
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : 'Failed to settle udhaar.',
      );
    } finally {
      setSettlingTxId(null);
    }
  };

  const handlePersistShopUpi = async (upiId: string) => {
    try {
      const res = await updateShopUpi(SHOP_ID, upiId);
      if (res.memorySnapshot) saveMemorySnapshot(SHOP_ID, res.memorySnapshot);
      setShop(res.shop);
      setTransactions(res.transactions);
      setDueReminders(res.dueReminders);
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : 'Failed to update Shop UPI ID.',
      );
    }
  };

  const handleResetDemo = async () => {
    if (isResetting) return;
    stopPlayback();
    clearUndoWindow();
    clearMemorySnapshot(SHOP_ID);
    setClarification(null);
    setLatestTurn(null);
    setHighlightedTxId(null);
    setBannerError(null);
    setIsResetting(true);
    try {
      const data = await resetDemoShop(SHOP_ID);
      if (data.memorySnapshot) saveMemorySnapshot(SHOP_ID, data.memorySnapshot);
      setShop(data.shop);
      setCapabilities(data.capabilities);
      setStats(data.stats);
      setTransactions(data.transactions);
      setDueReminders(data.dueReminders);
      setCustomers(data.customers);
      setDetectedLanguage(data.shop.defaultLanguage);
      setUiState('IDLE');
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : 'Failed to reset demo shop.',
      );
    } finally {
      setIsResetting(false);
    }
  };

  const handleReplayAudio = () => {
    if (!latestTurn) return;
    unlockAudio();
    playReply({
      audioBase64: latestTurn.ttsAudioBase64,
      mimeType: latestTurn.ttsMimeType,
      fallbackText: latestTurn.spokenReply,
      locale: latestTurn.detectedLanguage,
    });
  };

  const todayIst = stats?.todayIst || getTodayIstIso();

  return (
    <div className="min-h-dvh bg-[#F1F5F9] text-slate-900 transition-colors dark:bg-[#0B1120] dark:text-slate-100">
      <HeaderBar
        shop={shop}
        capabilities={capabilities}
        detectedLanguage={detectedLanguage}
        dueTodayCount={stats?.dueTodayCount ?? 0}
        isOnline={isOnline}
        queuedCount={queuedCount}
        isSyncing={isSyncing}
        isResetting={isResetting}
        theme={theme}
        onToggleTheme={() =>
          setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
        }
        onAddTransaction={() => setModalState({ open: true, mode: 'create' })}
        onOpenReminders={() => setReminderSheetOpen(true)}
        onSyncNow={() => drainQueue()}
        onResetDemo={handleResetDemo}
      />

      <main className="mx-auto max-w-[1360px] px-4 py-4 sm:px-6 lg:px-8 lg:py-6">
        {bannerError && (
          <div
            role="alert"
            className="mb-4 flex items-start justify-between gap-2 rounded-2xl border border-amber-400 bg-amber-50 px-4 py-3 text-xs font-bold text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>{bannerError}</span>
            </div>
            <button
              type="button"
              onClick={() => setBannerError(null)}
              aria-label="Dismiss alert"
              className="rounded-lg p-1 text-amber-800 hover:bg-amber-200/60 dark:text-amber-300 dark:hover:bg-amber-500/20"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Top KPI Strip (Full Width on Desktop & Mobile) */}
        <div className="mb-5">
          <StatsStrip
            stats={stats}
            highlightSummary={highlightSummary}
            onOpenReminders={() => setReminderSheetOpen(true)}
          />
        </div>

        {/* Responsive 2-Column Workspace on Desktop, Single Stack on Mobile */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start lg:gap-7">
          {/* Right Sticky Voice & Simulator Studio on Desktop; Top Flow on Mobile */}
          <aside className="order-1 space-y-4 lg:sticky lg:top-[94px] lg:order-2 lg:col-span-5 xl:col-span-4">
            <div className="hidden lg:block">
              <VoiceDock
                uiState={uiState}
                audioLevel={audioLevel}
                disabled={isBootstrapping}
                variant="desktop-card"
                onMicPress={handleMicPress}
              />
            </div>

            {undoTarget && (
              <div className="hidden lg:block">
                <UndoToast
                  transaction={undoTarget.tx}
                  expiresAt={undoTarget.expiresAt}
                  isUndoing={isUndoing}
                  onUndo={handleUndo}
                />
              </div>
            )}

            {latestTurn && (
              <VoiceTranscriptBanner
                turn={latestTurn}
                isSpeaking={isSpeaking}
                onReplay={handleReplayAudio}
              />
            )}

            {clarification && (
              <ClarificationCard
                clarification={clarification}
                disabled={uiState === 'PROCESSING'}
                onSelectChip={handleSelectClarifyChip}
              />
            )}

            <DemoPresetsBar
              activePreset={activePreset}
              isSubmittingText={isSubmittingText}
              disabled={uiState === 'PROCESSING' || isRecording}
              capabilities={capabilities}
              onRunPreset={handleRunPreset}
              onRunTextCommand={handleRunTextCommand}
            />
          </aside>

          {/* Main Left Column: Analytics Graphs + Searchable Ledger */}
          <div className="order-2 space-y-5 lg:order-1 lg:col-span-7 xl:col-span-8">
            <AnalyticsPanel
              transactions={transactions}
              todayIst={todayIst}
              highlighted={highlightSummary}
            />

            {isBootstrapping ? (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="h-36 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
                <div className="h-36 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
              </div>
            ) : (
              <LedgerList
                transactions={transactions}
                todayIst={todayIst}
                highlightedTxId={highlightedTxId}
                settlingTxId={settlingTxId}
                onAddTransaction={() =>
                  setModalState({ open: true, mode: 'create' })
                }
                onEditTransaction={(tx) =>
                  setModalState({ open: true, mode: 'edit', tx })
                }
                onSettleTransaction={handleSettleTransaction}
              />
            )}
          </div>
        </div>
      </main>

      {/* Mobile-Only Sticky Bottom Undo Toast + Hero Voice Dock */}
      <div className="pointer-events-none fixed right-0 bottom-0 left-0 z-30 mx-auto max-w-[560px] lg:hidden">
        {undoTarget && (
          <div className="mx-3 mb-2">
            <UndoToast
              transaction={undoTarget.tx}
              expiresAt={undoTarget.expiresAt}
              isUndoing={isUndoing}
              onUndo={handleUndo}
            />
          </div>
        )}
        <div className="pointer-events-auto">
          <VoiceDock
            uiState={uiState}
            audioLevel={audioLevel}
            disabled={isBootstrapping}
            variant="sticky-mobile"
            onMicPress={handleMicPress}
          />
        </div>
      </div>

      <ReminderSheet
        isOpen={reminderSheetOpen}
        shop={shop}
        reminders={dueReminders}
        todayIst={todayIst}
        onClose={() => setReminderSheetOpen(false)}
        onPersistShopUpi={handlePersistShopUpi}
      />

      {modalState.open && (
        <TransactionFormModal
          mode={modalState.mode}
          transaction={modalState.mode === 'edit' ? modalState.tx : null}
          customers={customers}
          isSaving={isSavingForm}
          onClose={() => setModalState({ open: false })}
          onSave={handleSaveFormModal}
        />
      )}
    </div>
  );
}

export default App;
