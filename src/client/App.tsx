import { AlertTriangle, BarChart3, Mic, ReceiptText, X } from 'lucide-react';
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
import { formatInr } from '../shared/whatsapp';
import {
  type ActionFeedback,
  ActionFeedbackToast,
} from './components/ActionFeedbackToast';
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
import { useIsDesktop } from './hooks/useIsDesktop';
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
const THEME_STORAGE_KEY = 'bolokhata_theme_v4';

function getTxModeLabel(type: TransactionType): string {
  switch (type) {
    case 'SALE_UPI':
      return 'UPI Paid';
    case 'UDHAAR_GIVEN':
      return 'Udhaar';
    case 'UDHAAR_SETTLED':
      return 'Udhaar Settled';
    case 'SALE_CASH':
    default:
      return 'Cash Paid';
  }
}

export function App() {
  const isDesktop = useIsDesktop();
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', isDark ? '#0B1120' : '#F1F5F9');
    }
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
  const [actionFeedback, setActionFeedback] = useState<ActionFeedback | null>(
    null,
  );
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [keepMicOn, setKeepMicOn] = useState(false);

  const undoTimerRef = useRef<number | null>(null);
  const summaryTimerRef = useRef<number | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const keepMicOnRef = useRef(false);
  const manualStopRef = useRef(false);
  const startRecordingRef = useRef<() => void>(() => {});
  const handleMicPressRef = useRef<() => void>(() => {});
  const spaceHandledRef = useRef(false);

  useEffect(() => {
    keepMicOnRef.current = keepMicOn;
  }, [keepMicOn]);

  const { isSpeaking, unlockAudio, playReply, stopPlayback } = useAudioPlayer();

  const clearRestartTimer = useCallback(() => {
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  }, []);

  const scheduleContinuousRestart = useCallback(
    (delayMs = 240) => {
      clearRestartTimer();
      restartTimerRef.current = window.setTimeout(() => {
        restartTimerRef.current = null;
        if (keepMicOnRef.current) {
          manualStopRef.current = false;
          startRecordingRef.current();
        }
      }, delayMs);
    },
    [clearRestartTimer],
  );

  const dismissActionFeedback = useCallback(() => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
    setActionFeedback(null);
  }, []);

  const showActionFeedback = useCallback(
    (feedback: Omit<ActionFeedback, 'id'>) => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
      const durationMs = feedback.durationMs ?? 3200;
      setActionFeedback({
        ...feedback,
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        durationMs,
      });
      try {
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          navigator.vibrate(25);
        }
      } catch {
        // ignore unsupported vibration errors
      }
      feedbackTimerRef.current = window.setTimeout(() => {
        feedbackTimerRef.current = null;
        setActionFeedback(null);
      }, durationMs);
    },
    [],
  );

  const showTransactionFeedback = useCallback(
    (
      badge: string,
      tx: TransactionDTO,
      tone: ActionFeedback['tone'] = 'success',
    ) => {
      const itemsText =
        tx.items.length > 0
          ? ` · ${tx.items
              .slice(0, 2)
              .map((it) =>
                it.qty && it.qty > 1 ? `${it.qty}× ${it.name}` : it.name,
              )
              .join(', ')}`
          : '';
      showActionFeedback({
        badge,
        title: `${formatInr(tx.totalAmount)} · ${getTxModeLabel(tx.type)}`,
        subtitle: `${tx.customerName}${itemsText}`,
        tone,
      });
    },
    [showActionFeedback],
  );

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
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
      if (restartTimerRef.current !== null) {
        window.clearTimeout(restartTimerRef.current);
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

      if (res.state === 'COMMITTED') {
        if (res.intent === 'UNDO_LAST') {
          showActionFeedback({
            badge: 'Undone!',
            title: res.affectedTransaction
              ? `${formatInr(res.affectedTransaction.totalAmount)} removed`
              : 'Entry undone',
            subtitle: res.affectedTransaction?.customerName,
            tone: 'warning',
          });
        } else if (res.affectedTransaction) {
          if (res.intent === 'SETTLE_UDHAAR') {
            showTransactionFeedback('Settled!', res.affectedTransaction, 'success');
          } else if (res.intent === 'CORRECT_LAST') {
            showTransactionFeedback('Updated!', res.affectedTransaction, 'info');
          } else {
            showTransactionFeedback('Added!', res.affectedTransaction, 'success');
          }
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

      if (keepMicOnRef.current) {
        scheduleContinuousRestart(260);
      }
    },
    [
      clearUndoWindow,
      playReply,
      scheduleContinuousRestart,
      showActionFeedback,
      showTransactionFeedback,
    ],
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
    if (keepMicOnRef.current && !manualStopRef.current) {
      scheduleContinuousRestart(240);
      return;
    }
    if (manualStopRef.current && keepMicOnRef.current) {
      keepMicOnRef.current = false;
      setKeepMicOn(false);
    }
    manualStopRef.current = false;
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
  }, [clarification, detectedLanguage, playReply, scheduleContinuousRestart]);

  const handleRecorderError = useCallback(
    (message: string) => {
      clearRestartTimer();
      keepMicOnRef.current = false;
      setKeepMicOn(false);
      setBannerError(message);
      setUiState('ERROR');
    },
    [clearRestartTimer],
  );

  const {
    isRecording,
    audioLevel,
    startRecording,
    stopRecording,
    cancelRecording,
  } = useVoiceRecorder({
    onClipReady: handleClipReady,
    onSilentOrShort: handleSilentOrShort,
    onError: handleRecorderError,
  });

  startRecordingRef.current = startRecording;

  useEffect(() => {
    if (isRecording) {
      setUiState('RECORDING');
    }
  }, [isRecording]);

  const handleMicPress = () => {
    unlockAudio();
    clearRestartTimer();

    if (isRecording) {
      manualStopRef.current = true;
      stopRecording();
      return;
    }

    if (isSpeaking) {
      stopPlayback();
    }

    manualStopRef.current = false;
    setBannerError(null);
    startRecording();
  };

  handleMicPressRef.current = handleMicPress;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.key !== ' ') return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (modalState.open || reminderSheetOpen) return;
      if (isBootstrapping || uiState === 'PROCESSING') return;

      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          tag === 'OPTION' ||
          target.isContentEditable ||
          Boolean(target.closest('[contenteditable="true"]'))
        ) {
          return;
        }
      }

      e.preventDefault();
      if (e.repeat) return;
      spaceHandledRef.current = true;
      handleMicPressRef.current();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if ((e.code === 'Space' || e.key === ' ') && spaceHandledRef.current) {
        e.preventDefault();
        spaceHandledRef.current = false;
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, [isBootstrapping, modalState.open, reminderSheetOpen, uiState]);

  const handlePauseContinuous = () => {
    clearRestartTimer();
    keepMicOnRef.current = false;
    setKeepMicOn(false);
    manualStopRef.current = true;
    cancelRecording();
    setUiState('IDLE');
  };

  const handleToggleKeepMicOn = () => {
    unlockAudio();
    if (keepMicOnRef.current) {
      handlePauseContinuous();
      return;
    }
    setBannerError(null);
    keepMicOnRef.current = true;
    setKeepMicOn(true);
    manualStopRef.current = false;
    if (!isRecording && uiState !== 'PROCESSING' && uiState !== 'SPEAKING') {
      startRecording();
    }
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
      showActionFeedback({
        badge: 'Undone!',
        title: `${formatInr(undoTarget.tx.totalAmount)} removed`,
        subtitle: undoTarget.tx.customerName,
        tone: 'warning',
      });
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
      showTransactionFeedback(
        payload.txId ? 'Updated!' : 'Added!',
        res.transaction,
        payload.txId ? 'info' : 'success',
      );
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
      showTransactionFeedback('Settled!', res.transaction, 'success');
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

  const handleQuickSavePhone = async (txId: string, phone: string) => {
    const res = await patchTransaction(txId, {
      shopId: SHOP_ID,
      customerPhone: phone,
    });
    if (res.memorySnapshot) saveMemorySnapshot(SHOP_ID, res.memorySnapshot);
    setStats(res.stats);
    setTransactions(res.transactions);
    setDueReminders(res.dueReminders);
    if (res.customers) setCustomers(res.customers);
    setHighlightedTxId(res.transaction.id);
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
    clearRestartTimer();
    keepMicOnRef.current = false;
    setKeepMicOn(false);
    manualStopRef.current = true;
    cancelRecording();
    stopPlayback();
    clearUndoWindow();
    dismissActionFeedback();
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

      <ActionFeedbackToast
        feedback={actionFeedback}
        onDismiss={dismissActionFeedback}
      />

      <main className="mx-auto max-w-[1380px] space-y-6 px-4 py-5 sm:px-6 lg:px-8">
        {bannerError && (
          <div
            role="alert"
            className="flex items-start justify-between gap-2 rounded-2xl border border-amber-400 bg-amber-50 px-4 py-3 text-sm font-bold text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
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

        {/* 1. Top Large-Print Business Totals */}
        <StatsStrip
          stats={stats}
          highlightSummary={highlightSummary}
          onOpenReminders={() => setReminderSheetOpen(true)}
        />

        {/* 2. Simple Marketing Product Overview */}
        <section
          aria-label="About BoloKhata"
          className="relative overflow-hidden rounded-3xl border border-slate-200/90 bg-gradient-to-br from-white via-orange-50/35 to-slate-50 px-4 py-4 shadow-xs dark:border-slate-800 dark:from-slate-900 dark:via-slate-900 dark:to-slate-950 sm:px-6 sm:py-5"
        >
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between xl:gap-6">
            <div className="min-w-0 xl:max-w-[400px]">
              <h2 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-lg">
                Just speak your sales to build your khata &amp; analytics.
              </h2>
              <p className="mt-1 text-xs font-semibold text-slate-600 dark:text-slate-300 sm:text-sm">
                Say cash, UPI, or udhaar in your own language — zero typing needed.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 xl:flex-1">
              <div className="flex items-center gap-3 rounded-2xl border border-orange-200/90 bg-white/90 px-4 py-3 shadow-2xs transition hover:border-orange-300 dark:border-orange-500/25 dark:bg-slate-800/75 dark:hover:border-orange-500/45">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-100 text-orange-600 ring-1 ring-orange-200 dark:bg-orange-500/20 dark:text-orange-300 dark:ring-orange-500/30">
                  <Mic className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-slate-900 dark:text-white sm:text-sm">
                    Just Speak Bills
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    5 Indian languages
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3 rounded-2xl border border-emerald-200/90 bg-white/90 px-4 py-3 shadow-2xs transition hover:border-emerald-300 dark:border-emerald-500/25 dark:bg-slate-800/75 dark:hover:border-emerald-500/45">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-600 ring-1 ring-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-300 dark:ring-emerald-500/30">
                  <ReceiptText className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-slate-900 dark:text-white sm:text-sm">
                    Auto Khata Ledger
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Cash, UPI &amp; udhaar
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3 rounded-2xl border border-sky-200/90 bg-white/90 px-4 py-3 shadow-2xs transition hover:border-sky-300 dark:border-sky-500/25 dark:bg-slate-800/75 dark:hover:border-sky-500/45">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-600 ring-1 ring-sky-200 dark:bg-sky-500/20 dark:text-sky-300 dark:ring-sky-500/30">
                  <BarChart3 className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-slate-900 dark:text-white sm:text-sm">
                    Shop Analytics
                  </div>
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    Live 7-day report
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Center-Stage Hero Mic & Hands-Free Voice Register */}
        <div className="mx-auto w-full max-w-4xl space-y-4">
          <VoiceDock
            uiState={uiState}
            audioLevel={audioLevel}
            disabled={isBootstrapping}
            keepMicOn={keepMicOn}
            isDesktop={isDesktop}
            variant="hero"
            onMicPress={handleMicPress}
            onToggleKeepMicOn={handleToggleKeepMicOn}
            onPauseContinuous={handlePauseContinuous}
          />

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
        </div>

        {/* 4. Desktop Side-by-Side Workspace (38% Khata Ledger | 62% Shop Analytics); Stacked on Mobile/Tablet */}
        <div className="grid grid-cols-1 gap-6 pb-28 lg:grid-cols-[minmax(360px,38%)_minmax(0,1fr)] lg:items-start lg:pb-6">
          <div className="min-w-0">
            {isBootstrapping ? (
              <div className="space-y-3 rounded-3xl border-2 border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="h-28 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" />
                <div className="h-28 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" />
                <div className="h-28 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" />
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
                onSavePhone={(tx, phone) => handleQuickSavePhone(tx.id, phone)}
              />
            )}
          </div>

          <div className="min-w-0">
            <AnalyticsPanel
              transactions={transactions}
              todayIst={todayIst}
              highlighted={highlightSummary}
            />
          </div>
        </div>
      </main>

      {/* Mobile-Only Sticky Bottom Quick Mic Bar */}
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
            keepMicOn={keepMicOn}
            variant="sticky-mobile"
            onMicPress={handleMicPress}
            onToggleKeepMicOn={handleToggleKeepMicOn}
            onPauseContinuous={handlePauseContinuous}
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
        onSaveCustomerPhone={handleQuickSavePhone}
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
