// src/client/state/appStore.ts
// Lightweight reactive store synced with Dexie & Cloudflare Edge API

import { useSyncExternalStore } from 'react';
import type {
  AnalyticsFocus,
  AnalyticsRange,
  ApiErrorEnvelope,
  ApiSuccessEnvelope,
  BootstrapDto,
  ClarificationChip,
  ClarificationDraftPreview,
  ExpenseDto,
  GallaSummaryDto,
  InventoryItemDto,
  JobCardDto,
  OptimisticQuickSwitchOption,
  PartySummaryDto,
  ShopProfileDto,
  SnapAnalyzeResponseDto,
  StockStagingDto,
  TransactionCardDto,
  UsageQuotaDto,
  VoiceScreenContext,
  VoiceTurnResponseDto,
} from '@shared/contracts';
import { getCurrentIstDate } from '@shared/istDate';
import { formatInr } from '@shared/currency';
import type { OutboundQueueRecord } from '../adapters/storage/dexieSchema';
import { toastNotifier } from './toastNotifier';

export type AppTab = 'HOME' | 'SECONDARY' | 'JOBS' | 'STOCK' | 'KHATA' | 'GALLA' | 'SETTINGS';
export type GallaSubTab = 'GALLA' | 'INSIGHTS' | 'STOCK';

export interface ToastNotice {
  id: string;
  tone: 'EMERALD' | 'AMBER' | 'CRIMSON';
  text: string;
}

export interface LiveActivityItem {
  id: string;
  status: 'PENDING' | 'DONE' | 'ERROR';
  tone: 'INFO' | 'EMERALD' | 'AMBER' | 'CRIMSON';
  text: string;
  createdAtMs: number;
}

export interface OptimisticSnapshot {
  todayTransactions: TransactionCardDto[];
  todayExpenses: ExpenseDto[];
  openJobCards: JobCardDto[];
  inventoryItems: InventoryItemDto[];
  lowStockCount: number;
  pendingStaging: StockStagingDto[];
  todayGalla: GallaSummaryDto | null;
  parties: PartySummaryDto[];
  totalReceivablePaise: number;
}

export interface OptimisticVoiceTurn {
  idempotencyKey: string;
  createdAtMs: number;
  durationMs: number;
  status: 'PROCESSING' | 'NEEDS_CLARIFICATION' | 'ERROR';
  label: string;
  screenContext?: VoiceScreenContext;
  voiceTurnId?: string;
  transcript?: string;
  question?: string;
  chips?: ClarificationChip[];
  draftPreview?: ClarificationDraftPreview;
  errorMessage?: string;
  busyClarifying?: boolean;
}

export interface EntityUndoWindow {
  entityType: 'TRANSACTION' | 'JOB_CARD' | 'EXPENSE';
  entityId: string;
  label: string;
  expiresAtMs: number;
  totalMs: number;
}

export interface EntityQuickSwitchWindow {
  entityType: 'TRANSACTION' | 'EXPENSE' | 'STOCK_STAGING' | 'JOB_CARD';
  entityId: string;
  assumedReason: string;
  expiresAtMs: number;
  totalMs: number;
  options: OptimisticQuickSwitchOption[];
}

export interface CrystallizedTurnSummary {
  voiceTurnId: string;
  transcript: string;
  partyLabel: string | null;
  items: Array<{ label: string; amountPaise: number }>;
  totalAmountPaise: number;
  modeLabel: string;
  tone: 'EMERALD' | 'AMBER';
  createdAtMs: number;
}

export interface AppState {
  authStatus: 'CHECKING' | 'UNAUTHENTICATED' | 'AUTHENTICATED';
  activeTab: AppTab;
  gallaSubTab: GallaSubTab;
  analyticsRange: AnalyticsRange;
  analyticsFocus: AnalyticsFocus | null;
  focusedPartyId: string | null;
  focusedJobCardId: string | null;
  shop: ShopProfileDto | null;
  quota: UsageQuotaDto | null;
  parties: PartySummaryDto[];
  todayTransactions: TransactionCardDto[];
  todayExpenses: ExpenseDto[];
  openJobCards: JobCardDto[];
  inventoryItems: InventoryItemDto[];
  pendingStaging: StockStagingDto[];
  todayGalla: GallaSummaryDto | null;
  totalReceivablePaise: number;
  lowStockCount: number;
  outboundQueue: OutboundQueueRecord[];
  isOnline: boolean;
  toast: ToastNotice | null;
  showInstallBanner: boolean;
  firstBillSavedOnce: boolean;
  verifyStagingSheetId: string | null;
  activeQrModalUri: { upiUri: string; amountPaise: number; label: string } | null;
  optimisticVoiceTurns: OptimisticVoiceTurn[];
  undoWindowsByEntityId: Record<string, EntityUndoWindow>;
  quickSwitchWindowsByEntityId: Record<string, EntityQuickSwitchWindow>;
  liveActivities: LiveActivityItem[];
  latestAnalyticsHighlight: NonNullable<VoiceTurnResponseDto['analyticsHighlightCard']> | null;
  latestAnalyticsHighlightTranscript: string | null;
  latestVoiceReply: {
    spokenText: string;
    transcript: string;
    intent: string;
  } | null;
  lastVoiceLatencyMs: number | null;
  lastCrystallizedTurn: CrystallizedTurnSummary | null;
}

const initialState: AppState = {
  authStatus: 'CHECKING',
  activeTab: 'HOME',
  gallaSubTab: 'GALLA',
  analyticsRange: '7D',
  analyticsFocus: null,
  focusedPartyId: null,
  focusedJobCardId: null,
  shop: null,
  quota: null,
  parties: [],
  todayTransactions: [],
  todayExpenses: [],
  openJobCards: [],
  inventoryItems: [],
  pendingStaging: [],
  todayGalla: null,
  totalReceivablePaise: 0,
  lowStockCount: 0,
  outboundQueue: [],
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  toast: null,
  showInstallBanner: false,
  firstBillSavedOnce: false,
  verifyStagingSheetId: null,
  activeQrModalUri: null,
  optimisticVoiceTurns: [],
  undoWindowsByEntityId: {},
  quickSwitchWindowsByEntityId: {},
  liveActivities: [],
  latestAnalyticsHighlight: null,
  latestAnalyticsHighlightTranscript: null,
  latestVoiceReply: null,
  lastVoiceLatencyMs: null,
  lastCrystallizedTurn: null,
};

const activityTimers = new Map<string, ReturnType<typeof setTimeout>>();

function scheduleActivityExpiry(id: string, ms: number): void {
  const existing = activityTimers.get(id);
  if (existing) clearTimeout(existing);
  const timer = setTimeout(() => {
    activityTimers.delete(id);
    appStore.dismissLiveActivity(id);
  }, ms);
  activityTimers.set(id, timer);
}

function adjustGallaByTransaction(
  galla: GallaSummaryDto | null,
  tx: TransactionCardDto,
  sign: 1 | -1
): GallaSummaryDto | null {
  if (!galla || tx.businessDateIst !== galla.businessDateIst) return galla;
  const cashDelta = sign * tx.cashPaidPaise;
  const upiDelta = sign * tx.upiPaidPaise;
  const udhaarDelta = sign * tx.udhaarBalancePaise;

  if (tx.txType === 'UDHAAR_RECEIVED') {
    const nextCashUdh = Math.max(0, galla.cashUdhaarCollectedPaise + cashDelta);
    const nextUpi = Math.max(0, galla.upiTotalInPaise + upiDelta);
    return {
      ...galla,
      cashUdhaarCollectedPaise: nextCashUdh,
      upiTotalInPaise: nextUpi,
      expectedClosingCashPaise: galla.expectedClosingCashPaise + cashDelta,
    };
  }
  if (tx.txType === 'SUPPLIER_PURCHASE' || tx.txType === 'SUPPLIER_PAID') {
    const nextSupOut = Math.max(0, galla.cashSupplierPaidOutPaise + cashDelta);
    return {
      ...galla,
      cashSupplierPaidOutPaise: nextSupOut,
      expectedClosingCashPaise: galla.expectedClosingCashPaise - cashDelta,
    };
  }
  return {
    ...galla,
    cashSalesInPaise: Math.max(0, galla.cashSalesInPaise + cashDelta),
    upiTotalInPaise: Math.max(0, galla.upiTotalInPaise + upiDelta),
    newUdhaarGivenPaise: Math.max(0, galla.newUdhaarGivenPaise + udhaarDelta),
    expectedClosingCashPaise: galla.expectedClosingCashPaise + cashDelta,
  };
}

function adjustPartiesAndReceivable(
  parties: PartySummaryDto[],
  prevReceivableTotal: number,
  partyId: string | null | undefined,
  deltaReceivable: number
): { parties: PartySummaryDto[]; totalReceivablePaise: number } {
  if (!partyId || deltaReceivable === 0) {
    return { parties, totalReceivablePaise: Math.max(0, prevReceivableTotal + deltaReceivable) };
  }
  let actualDelta = 0;
  const nextParties = parties.map((p) => {
    if (p.id !== partyId) return p;
    const nextRec = Math.max(0, p.receivablePaise + deltaReceivable);
    actualDelta = nextRec - p.receivablePaise;
    return { ...p, receivablePaise: nextRec, lastActivityAtMs: Date.now() };
  });
  return {
    parties: nextParties,
    totalReceivablePaise: Math.max(0, prevReceivableTotal + actualDelta),
  };
}

let state: AppState = initialState;
const listeners = new Set<() => void>();
let mutationSeq = 0;

function emit() {
  for (const fn of listeners) fn();
}

function upsertAtTop<T extends { id: string }>(list: T[], item: T): T[] {
  const idx = list.findIndex((existing) => existing.id === item.id);
  if (idx === -1) return [item, ...list];
  const next = list.slice();
  next[idx] = item;
  return next;
}

function upsertInventoryItemsIntoList(
  existing: InventoryItemDto[],
  incoming: InventoryItemDto[]
): InventoryItemDto[] {
  if (incoming.length === 0) return existing;
  const incomingById = new Map(incoming.map((it) => [it.id, it]));
  const updatedExisting = existing.map((it) => incomingById.get(it.id) ?? it);
  const existingIds = new Set(existing.map((it) => it.id));
  const brandNew = incoming.filter((it) => !existingIds.has(it.id));
  return [...brandNew, ...updatedExisting];
}

function computeLowStockCount(items: InventoryItemDto[]): number {
  return items.filter((i) => i.trackQuantity && i.currentQtyMilli <= i.lowStockThresholdMilli).length;
}

export const appStore = {
  getState(): AppState {
    return state;
  },
  getMutationSeq(): number {
    return mutationSeq;
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  setState(updater: Partial<AppState> | ((prev: AppState) => AppState)): void {
    state = typeof updater === 'function' ? updater(state) : { ...state, ...updater };
    emit();
  },
  addOptimisticVoiceTurn(turn: OptimisticVoiceTurn): void {
    state = {
      ...state,
      optimisticVoiceTurns: [
        turn,
        ...state.optimisticVoiceTurns.filter((t) => t.idempotencyKey !== turn.idempotencyKey),
      ],
    };
    emit();
  },
  updateOptimisticVoiceTurn(idempotencyKey: string, patch: Partial<OptimisticVoiceTurn>): void {
    state = {
      ...state,
      optimisticVoiceTurns: state.optimisticVoiceTurns.map((t) =>
        t.idempotencyKey === idempotencyKey ? { ...t, ...patch } : t
      ),
    };
    emit();
  },
  removeOptimisticVoiceTurn(idempotencyKey: string): void {
    const next = state.optimisticVoiceTurns.filter((t) => t.idempotencyKey !== idempotencyKey);
    if (next.length === state.optimisticVoiceTurns.length) return;
    state = { ...state, optimisticVoiceTurns: next };
    emit();
  },
  applyVoiceTurnResolved(
    idempotencyKey: string,
    out: VoiceTurnResponseDto,
    nowMs: number = Date.now(),
    replaceTempId?: string
  ): void {
    mutationSeq += 1;

    if (out.gateOutcome === 'CLARIFICATION_ASKED' && out.clarificationChips) {
      const existingIdx = state.optimisticVoiceTurns.findIndex(
        (t) =>
          t.idempotencyKey === idempotencyKey ||
          (out.replacesPendingTurnId && t.voiceTurnId === out.replacesPendingTurnId)
      );
      const existingTurn = existingIdx >= 0 ? state.optimisticVoiceTurns[existingIdx] : undefined;
      const updatedTurn: OptimisticVoiceTurn = {
        idempotencyKey,
        createdAtMs: existingTurn ? existingTurn.createdAtMs : nowMs,
        durationMs: existingTurn ? existingTurn.durationMs : 0,
        status: 'NEEDS_CLARIFICATION',
        label: out.transcript || 'Confirmation chahiye',
        screenContext: existingTurn?.screenContext,
        voiceTurnId: out.voiceTurnId,
        transcript: out.transcript,
        question: out.clarificationQuestion ?? out.tts.spokenText,
        chips: out.clarificationChips,
        draftPreview: out.clarificationDraftPreview,
        busyClarifying: false,
      };
      const baseTurns = state.optimisticVoiceTurns.filter(
        (t) =>
          t.idempotencyKey !== idempotencyKey &&
          (!out.replacesPendingTurnId || t.voiceTurnId !== out.replacesPendingTurnId)
      );
      const nextTurns = [updatedTurn, ...baseTurns];
      state = { ...state, optimisticVoiceTurns: nextTurns };
      emit();
      return;
    }

    const todayIst = getCurrentIstDate();
    let nextTx = state.todayTransactions;
    let nextExpenses = state.todayExpenses;
    let nextJobs = state.openJobCards;
    let nextInventory = state.inventoryItems;
    let nextLowStock = state.lowStockCount;
    let nextStaging = state.pendingStaging;
    let nextVerifyId = state.verifyStagingSheetId;
    let nextGalla = state.todayGalla;
    let nextParties = state.parties;
    let nextRec = state.totalReceivablePaise;
    let nextFirstSaved = state.firstBillSavedOnce;

    if (out.committedTransaction) {
      const tx = out.committedTransaction;
      const prevTx = nextTx.find((t) => t.id === (replaceTempId ?? tx.id));
      if (prevTx) {
        nextGalla = adjustGallaByTransaction(nextGalla, prevTx, -1);
        const prevRecDelta =
          prevTx.txType === 'UDHAAR_RECEIVED'
            ? prevTx.cashPaidPaise + prevTx.upiPaidPaise
            : -prevTx.udhaarBalancePaise;
        const p1 = adjustPartiesAndReceivable(nextParties, nextRec, prevTx.partyId, prevRecDelta);
        nextParties = p1.parties;
        nextRec = p1.totalReceivablePaise;
      }
      if (tx.businessDateIst === todayIst) {
        nextGalla = adjustGallaByTransaction(nextGalla, tx, 1);
        const nextRecDelta =
          tx.txType === 'UDHAAR_RECEIVED'
            ? -(tx.cashPaidPaise + tx.upiPaidPaise)
            : tx.udhaarBalancePaise;
        const p2 = adjustPartiesAndReceivable(nextParties, nextRec, tx.partyId, nextRecDelta);
        nextParties = p2.parties;
        nextRec = p2.totalReceivablePaise;
        const filtered = nextTx.filter((t) => t.id !== tx.id && t.id !== replaceTempId);
        nextTx = prevTx
          ? nextTx.map((t) => (t.id === (replaceTempId ?? tx.id) ? tx : t))
          : [tx, ...filtered];
      }
      nextFirstSaved = true;
    }
    if (out.createdExpense) {
      if (out.createdExpense.businessDateIst === todayIst) {
        nextExpenses = upsertAtTop(nextExpenses, out.createdExpense);
      }
      nextFirstSaved = true;
    }
    if (out.updatedJobCard) {
      nextJobs = upsertAtTop(nextJobs, out.updatedJobCard);
      nextFirstSaved = true;
    }
    if (out.stagedStockIn) {
      nextStaging = upsertAtTop(nextStaging, out.stagedStockIn);
      nextVerifyId = out.stagedStockIn.id;
    }
    if (out.reconciledGalla) {
      nextGalla = out.reconciledGalla;
    }

    const invUpdates =
      out.updatedInventoryItems && out.updatedInventoryItems.length > 0
        ? out.updatedInventoryItems
        : out.intent === 'WALK_TALK_STOCK' && out.stockQueryItems && out.stockQueryItems.length > 0
          ? out.stockQueryItems
          : [];
    if (invUpdates.length > 0) {
      nextInventory = upsertInventoryItemsIntoList(nextInventory, invUpdates);
      nextLowStock = computeLowStockCount(nextInventory);
      nextFirstSaved = true;
    }

    let nextActivities = state.liveActivities;
    let voiceActivity: LiveActivityItem | null = null;
    if (out.committedTransaction) {
      const amt = Math.round(out.committedTransaction.totalAmountPaise / 100);
      voiceActivity = {
        id: `voice:${out.voiceTurnId}`,
        status: 'DONE',
        tone: 'EMERALD',
        text: out.tts.spokenText || `${out.committedTransaction.partyName || 'Bill'} • ₹${amt} add hua`,
        createdAtMs: nowMs,
      };
    } else if (out.updatedJobCard) {
      voiceActivity = {
        id: `voice:${out.voiceTurnId}`,
        status: 'DONE',
        tone: 'EMERALD',
        text: `Job Card (${out.updatedJobCard.customerName}) update hua`,
        createdAtMs: nowMs,
      };
    } else if (out.createdExpense) {
      voiceActivity = {
        id: `voice:${out.voiceTurnId}`,
        status: 'DONE',
        tone: 'AMBER',
        text: `Kharcha (${out.createdExpense.description}) save hua`,
        createdAtMs: nowMs,
      };
    } else if (out.stagedStockIn) {
      voiceActivity = {
        id: `voice:${out.voiceTurnId}`,
        status: 'DONE',
        tone: 'AMBER',
        text: 'Supplier bill verify ke liye ready',
        createdAtMs: nowMs,
      };
    } else if (out.intent === 'WALK_TALK_STOCK' || invUpdates.length > 0) {
      voiceActivity = {
        id: `voice:${out.voiceTurnId}`,
        status: 'DONE',
        tone: 'EMERALD',
        text:
          out.tts.spokenText ||
          (invUpdates[0]
            ? `${invUpdates[0].canonicalName} stock update ho gaya!`
            : 'Stock update ho gaya!'),
        createdAtMs: nowMs,
      };
    }
    if (voiceActivity) {
      nextActivities = [voiceActivity, ...nextActivities.filter((a) => a.id !== voiceActivity!.id)].slice(0, 3);
      scheduleActivityExpiry(voiceActivity.id, 3800);
      if (!replaceTempId) {
        toastNotifier.finish(voiceActivity.id, voiceActivity.tone, voiceActivity.text);
      }
    }

    const nextUndoWindows = { ...state.undoWindowsByEntityId };
    if (
      out.undoToken &&
      (out.undoToken.entityType === 'TRANSACTION' || out.undoToken.entityType === 'EXPENSE')
    ) {
      const entityLabel = out.committedTransaction
        ? `${out.committedTransaction.partyName || 'Bill'}`
        : out.createdExpense
          ? out.createdExpense.description
          : out.updatedJobCard
            ? out.updatedJobCard.customerName
            : 'Entry';
      const expiresAtMs = Math.min(nowMs + 10_000, out.undoToken.expiresAtMs + 4_500);
      if (expiresAtMs > nowMs) {
        nextUndoWindows[out.undoToken.entityId] = {
          entityType: out.undoToken.entityType,
          entityId: out.undoToken.entityId,
          label: entityLabel,
          expiresAtMs,
          totalMs: 10_000,
        };
      }
    }

    const nextQuickSwitch = { ...state.quickSwitchWindowsByEntityId };
    if (out.quickSwitch) {
      const qsExpires = Math.min(nowMs + 10_000, Math.max(nowMs + 8_000, out.quickSwitch.expiresAtMs));
      nextQuickSwitch[out.quickSwitch.entityId] = {
        ...out.quickSwitch,
        expiresAtMs: qsExpires,
        totalMs: 10_000,
      };
    }

    let nextCrystallized = state.lastCrystallizedTurn;
    if (out.committedTransaction && out.committedTransaction.status === 'COMMITTED') {
      const ctx = out.committedTransaction;
      const modeParts: string[] = [];
      if (ctx.cashPaidPaise > 0) modeParts.push('CASH');
      if (ctx.upiPaidPaise > 0) modeParts.push('UPI');
      if (ctx.udhaarBalancePaise > 0) modeParts.push('UDHAAR');
      nextCrystallized = {
        voiceTurnId: out.voiceTurnId,
        transcript: out.transcript,
        partyLabel: ctx.partyName,
        items:
          ctx.items && ctx.items.length > 0
            ? ctx.items.slice(0, 4).map((it) => ({
                label: `${it.itemName} ${it.qtyMilli / 1000}${it.unitLabel}`,
                amountPaise: it.lineTotalPaise,
              }))
            : ctx.itemsSummary
              ? [{ label: ctx.itemsSummary, amountPaise: ctx.totalAmountPaise }]
              : [],
        totalAmountPaise: ctx.totalAmountPaise,
        modeLabel: modeParts.join(' + ') || 'SAVED',
        tone: ctx.udhaarBalancePaise > 0 && ctx.cashPaidPaise + ctx.upiPaidPaise === 0 ? 'AMBER' : 'EMERALD',
        createdAtMs: nowMs,
      };
    }

    state = {
      ...state,
      optimisticVoiceTurns: state.optimisticVoiceTurns.filter(
        (t) =>
          t.idempotencyKey !== idempotencyKey &&
          t.voiceTurnId !== out.voiceTurnId &&
          (!out.replacesPendingTurnId || t.voiceTurnId !== out.replacesPendingTurnId)
      ),
      todayTransactions: nextTx,
      todayExpenses: nextExpenses,
      openJobCards: nextJobs,
      inventoryItems: nextInventory,
      lowStockCount: nextLowStock,
      pendingStaging: nextStaging,
      verifyStagingSheetId: nextVerifyId,
      todayGalla: nextGalla,
      parties: nextParties,
      totalReceivablePaise: nextRec,
      firstBillSavedOnce: nextFirstSaved,
      undoWindowsByEntityId: nextUndoWindows,
      quickSwitchWindowsByEntityId: nextQuickSwitch,
      liveActivities: nextActivities,
      latestAnalyticsHighlight: out.analyticsHighlightCard ?? state.latestAnalyticsHighlight,
      latestAnalyticsHighlightTranscript: out.analyticsHighlightCard
        ? (out.transcript ?? null)
        : state.latestAnalyticsHighlightTranscript,
      latestVoiceReply: out.analyticsHighlightCard
        ? null
        : out.tts?.spokenText &&
            !out.committedTransaction &&
            !out.createdExpense &&
            !out.updatedJobCard &&
            !out.stagedStockIn
          ? {
              spokenText: out.tts.spokenText,
              transcript: out.transcript ?? '',
              intent: out.intent,
            }
          : state.latestVoiceReply,
      lastCrystallizedTurn: nextCrystallized,
    };
    emit();
  },
  dismissCrystallizedTurn(): void {
    if (!state.lastCrystallizedTurn) return;
    state = { ...state, lastCrystallizedTurn: null };
    emit();
  },
  openAnalyticsInsights(options?: { focus?: AnalyticsFocus | null; range?: AnalyticsRange }): void {
    state = {
      ...state,
      activeTab: 'GALLA',
      gallaSubTab: 'INSIGHTS',
      focusedPartyId: null,
      analyticsFocus: options?.focus ?? null,
      analyticsRange: options?.range ?? state.analyticsRange,
    };
    emit();
  },
  clearLatestAnalyticsHighlight(): void {
    if (!state.latestAnalyticsHighlight && !state.latestVoiceReply) return;
    state = {
      ...state,
      latestAnalyticsHighlight: null,
      latestAnalyticsHighlightTranscript: null,
      latestVoiceReply: null,
    };
    emit();
  },
  clearUndoWindow(entityId: string): void {
    if (!state.undoWindowsByEntityId[entityId]) return;
    const next = { ...state.undoWindowsByEntityId };
    delete next[entityId];
    state = { ...state, undoWindowsByEntityId: next };
    emit();
  },
  pruneExpiredUndoWindows(nowMs: number = Date.now()): void {
    const undoEntries = Object.entries(state.undoWindowsByEntityId);
    const switchEntries = Object.entries(state.quickSwitchWindowsByEntityId);
    if (undoEntries.length === 0 && switchEntries.length === 0) return;

    let changed = false;
    const nextUndo: Record<string, EntityUndoWindow> = {};
    for (const [id, win] of undoEntries) {
      if (win.expiresAtMs > nowMs) {
        nextUndo[id] = win;
      } else {
        changed = true;
      }
    }
    const nextSwitch: Record<string, EntityQuickSwitchWindow> = {};
    for (const [id, win] of switchEntries) {
      if (win.expiresAtMs > nowMs) {
        nextSwitch[id] = win;
      } else {
        changed = true;
      }
    }
    if (!changed) return;
    state = {
      ...state,
      undoWindowsByEntityId: nextUndo,
      quickSwitchWindowsByEntityId: nextSwitch,
    };
    emit();
  },
  applySnapAutoCommitted(snap: SnapAnalyzeResponseDto, nowMs: number = Date.now()): void {
    const tx = snap.committedTransaction;
    if (!snap.autoCommitted || !tx) return;
    appStore.optimisticUpsertTransaction(tx);

    const nextUndo = { ...state.undoWindowsByEntityId };
    if (snap.undoToken) {
      const expiresAtMs = Math.min(nowMs + 10_000, snap.undoToken.expiresAtMs + 4_500);
      if (expiresAtMs > nowMs) {
        nextUndo[tx.id] = {
          entityType: 'TRANSACTION',
          entityId: tx.id,
          label: tx.partyName || 'Parchi Bill',
          expiresAtMs,
          totalMs: 10_000,
        };
      }
    }
    const nextQuickSwitch = { ...state.quickSwitchWindowsByEntityId };
    if (snap.quickSwitch) {
      nextQuickSwitch[snap.quickSwitch.entityId] = {
        ...snap.quickSwitch,
        expiresAtMs: nowMs + 10_000,
        totalMs: 10_000,
      };
    }

    const modeParts: string[] = [];
    if (tx.cashPaidPaise > 0) modeParts.push('CASH');
    if (tx.upiPaidPaise > 0) modeParts.push('UPI');
    if (tx.udhaarBalancePaise > 0) modeParts.push('UDHAAR');

    state = {
      ...state,
      undoWindowsByEntityId: nextUndo,
      quickSwitchWindowsByEntityId: nextQuickSwitch,
      lastCrystallizedTurn: {
        voiceTurnId: snap.snapDraftId,
        transcript: snap.voiceContextTranscript || 'AR Parchi Scan',
        partyLabel: tx.partyName,
        items: snap.items.slice(0, 4).map((it) => ({
          label: `${it.normalizedName} ${it.qtyMilli / 1000}${it.unitLabel}`,
          amountPaise: it.computedLineTotalPaise,
        })),
        totalAmountPaise: tx.totalAmountPaise,
        modeLabel: modeParts.join(' + ') || 'SAVED',
        tone: tx.udhaarBalancePaise > 0 && tx.cashPaidPaise + tx.upiPaidPaise === 0 ? 'AMBER' : 'EMERALD',
        createdAtMs: nowMs,
      },
    };
    emit();
  },
  optimisticApplyQuickSwitchChoice(
    entityId: string,
    option: OptimisticQuickSwitchOption
  ): OptimisticSnapshot | null {
    const win = state.quickSwitchWindowsByEntityId[entityId];
    const snap = appStore.captureOptimisticSnapshot();
    const nowMs = Date.now();

    if (option.patchKind === 'PAYMENT_MODE') {
      const targetMode = option.patchValue as 'UPI' | 'CASH' | 'UDHAAR';
      if (win?.entityType === 'EXPENSE' || state.todayExpenses.some((e) => e.id === entityId)) {
        const exp = state.todayExpenses.find((e) => e.id === entityId);
        if (!exp) return null;
        const nextMode: 'CASH' | 'UPI' = targetMode === 'CASH' ? 'CASH' : 'UPI';
        if (exp.paymentMode !== nextMode) {
          let nextGalla = state.todayGalla;
          if (nextGalla && exp.businessDateIst === nextGalla.businessDateIst) {
            const cashDelta = nextMode === 'CASH' ? exp.amountPaise : -exp.amountPaise;
            nextGalla = {
              ...nextGalla,
              cashExpensesOutPaise: Math.max(0, nextGalla.cashExpensesOutPaise + cashDelta),
              expectedClosingCashPaise: nextGalla.expectedClosingCashPaise - cashDelta,
            };
          }
          state = {
            ...state,
            todayExpenses: state.todayExpenses.map((e) =>
              e.id === entityId ? { ...e, paymentMode: nextMode } : e
            ),
            todayGalla: nextGalla,
          };
        }
      } else {
        const tx = state.todayTransactions.find((t) => t.id === entityId);
        if (!tx) return null;
        const amt = tx.totalAmountPaise;
        const updatedTx: TransactionCardDto = {
          ...tx,
          cashPaidPaise: targetMode === 'CASH' ? amt : 0,
          upiPaidPaise: targetMode === 'UPI' ? amt : 0,
          advanceAdjustedPaise: 0,
          udhaarBalancePaise: targetMode === 'UDHAAR' ? amt : 0,
        };
        appStore.optimisticUpsertTransaction(updatedTx);
      }
    } else if (option.patchKind === 'TOTAL_AMOUNT') {
      const nextTotalPaise = Math.max(100, Number(option.patchValue || 0));
      const tx = state.todayTransactions.find((t) => t.id === entityId);
      if (!tx) return null;
      const prevTotal = tx.totalAmountPaise;
      const updatedTx: TransactionCardDto = {
        ...tx,
        subtotalPaise: nextTotalPaise,
        totalAmountPaise: nextTotalPaise,
        cashPaidPaise: tx.cashPaidPaise > 0 ? nextTotalPaise : 0,
        upiPaidPaise: tx.upiPaidPaise > 0 ? nextTotalPaise : 0,
        udhaarBalancePaise: tx.udhaarBalancePaise > 0 ? nextTotalPaise : 0,
      };
      appStore.optimisticUpsertTransaction(updatedTx);

      if (win) {
        const nextOptions = win.options.map((opt) => {
          if (opt.patchKind !== 'TOTAL_AMOUNT') return opt;
          return {
            ...opt,
            label: opt.patchValue === String(nextTotalPaise) ? `Audit ${formatInr(prevTotal)}` : opt.label,
            patchValue: String(prevTotal),
            isSelected: false,
          };
        });
        state = {
          ...state,
          quickSwitchWindowsByEntityId: {
            ...state.quickSwitchWindowsByEntityId,
            [entityId]: {
              ...win,
              assumedReason: `Updated to ${formatInr(nextTotalPaise)} • Tap swap`,
              expiresAtMs: Math.max(win.expiresAtMs, nowMs + 8_000),
              options: nextOptions,
            },
          },
        };
        emit();
        return snap;
      }
    }

    if (win) {
      const nextOptions = win.options.map((opt) =>
        opt.patchKind === 'PAYMENT_MODE'
          ? { ...opt, isSelected: opt.patchValue === option.patchValue }
          : opt
      );
      const nextCryst =
        state.lastCrystallizedTurn && state.todayTransactions[0]?.id === entityId
          ? {
              ...state.lastCrystallizedTurn,
              modeLabel: option.patchKind === 'PAYMENT_MODE' ? option.patchValue : state.lastCrystallizedTurn.modeLabel,
              tone: (option.patchValue === 'UDHAAR' ? 'AMBER' : 'EMERALD') as 'EMERALD' | 'AMBER',
            }
          : state.lastCrystallizedTurn;
      state = {
        ...state,
        lastCrystallizedTurn: nextCryst,
        quickSwitchWindowsByEntityId: {
          ...state.quickSwitchWindowsByEntityId,
          [entityId]: {
            ...win,
            assumedReason:
              option.patchKind === 'PAYMENT_MODE'
                ? `${option.label} selected • Change in`
                : win.assumedReason,
            options: nextOptions,
          },
        },
      };
    }
    emit();
    return snap;
  },
  removeCommittedEntityLocally(
    entityType: 'TRANSACTION' | 'JOB_CARD' | 'EXPENSE',
    entityId: string
  ): void {
    mutationSeq += 1;
    const nextUndo = { ...state.undoWindowsByEntityId };
    delete nextUndo[entityId];
    const nextQuickSwitch = { ...state.quickSwitchWindowsByEntityId };
    delete nextQuickSwitch[entityId];

    let nextGalla = state.todayGalla;
    let nextParties = state.parties;
    let nextRec = state.totalReceivablePaise;

    if (entityType === 'TRANSACTION') {
      const removed = state.todayTransactions.find((t) => t.id === entityId);
      if (removed) {
        nextGalla = adjustGallaByTransaction(nextGalla, removed, -1);
        const recDelta =
          removed.txType === 'UDHAAR_RECEIVED'
            ? removed.cashPaidPaise + removed.upiPaidPaise
            : -removed.udhaarBalancePaise;
        const pRes = adjustPartiesAndReceivable(nextParties, nextRec, removed.partyId, recDelta);
        nextParties = pRes.parties;
        nextRec = pRes.totalReceivablePaise;
      }
    } else if (entityType === 'EXPENSE') {
      const removedExp = state.todayExpenses.find((e) => e.id === entityId);
      if (removedExp && nextGalla && removedExp.businessDateIst === nextGalla.businessDateIst) {
        const cashReversal = removedExp.paymentMode === 'CASH' ? removedExp.amountPaise : 0;
        nextGalla = {
          ...nextGalla,
          cashExpensesOutPaise: Math.max(0, nextGalla.cashExpensesOutPaise - cashReversal),
          expectedClosingCashPaise: nextGalla.expectedClosingCashPaise + cashReversal,
        };
      }
    }

    state = {
      ...state,
      undoWindowsByEntityId: nextUndo,
      quickSwitchWindowsByEntityId: nextQuickSwitch,
      todayGalla: nextGalla,
      parties: nextParties,
      totalReceivablePaise: nextRec,
      todayTransactions:
        entityType === 'TRANSACTION'
          ? state.todayTransactions.filter((t) => t.id !== entityId)
          : state.todayTransactions,
      todayExpenses:
        entityType === 'EXPENSE'
          ? state.todayExpenses.filter((e) => e.id !== entityId)
          : state.todayExpenses,
      openJobCards:
        entityType === 'JOB_CARD'
          ? state.openJobCards.filter((j) => j.id !== entityId)
          : state.openJobCards,
    };
    emit();
  },
  captureOptimisticSnapshot(): OptimisticSnapshot {
    return {
      todayTransactions: state.todayTransactions,
      todayExpenses: state.todayExpenses,
      openJobCards: state.openJobCards,
      inventoryItems: state.inventoryItems,
      lowStockCount: state.lowStockCount,
      pendingStaging: state.pendingStaging,
      todayGalla: state.todayGalla,
      parties: state.parties,
      totalReceivablePaise: state.totalReceivablePaise,
    };
  },
  restoreOptimisticSnapshot(snap: OptimisticSnapshot): void {
    mutationSeq += 1;
    state = { ...state, ...snap };
    emit();
  },
  beginLiveActivity(id: string, text: string): void {
    const existingTimer = activityTimers.get(id);
    if (existingTimer) clearTimeout(existingTimer);
    const item: LiveActivityItem = {
      id,
      status: 'PENDING',
      tone: 'INFO',
      text,
      createdAtMs: Date.now(),
    };
    state = {
      ...state,
      liveActivities: [item, ...state.liveActivities.filter((a) => a.id !== id)].slice(0, 3),
    };
    emit();
    toastNotifier.begin(id, text);
  },
  finishLiveActivity(
    id: string,
    tone: 'EMERALD' | 'AMBER' | 'CRIMSON',
    text: string
  ): void {
    const item: LiveActivityItem = {
      id,
      status: tone === 'CRIMSON' ? 'ERROR' : 'DONE',
      tone,
      text,
      createdAtMs: Date.now(),
    };
    const exists = state.liveActivities.some((a) => a.id === id);
    state = {
      ...state,
      liveActivities: (exists
        ? state.liveActivities.map((a) => (a.id === id ? item : a))
        : [item, ...state.liveActivities]
      ).slice(0, 3),
    };
    emit();
    toastNotifier.finish(id, tone, text);
    scheduleActivityExpiry(id, tone === 'CRIMSON' ? 6000 : 3800);
  },
  dismissLiveActivity(id: string): void {
    const t = activityTimers.get(id);
    if (t) {
      clearTimeout(t);
      activityTimers.delete(id);
    }
    toastNotifier.dismiss(id);
    const next = state.liveActivities.filter((a) => a.id !== id);
    if (next.length === state.liveActivities.length) return;
    state = { ...state, liveActivities: next };
    emit();
  },
  optimisticUpsertTransaction(tx: TransactionCardDto, replaceTempId?: string): void {
    mutationSeq += 1;
    const prev = state.todayTransactions.find((t) => t.id === (replaceTempId ?? tx.id));
    let nextGalla = state.todayGalla;
    let nextParties = state.parties;
    let nextRec = state.totalReceivablePaise;

    if (prev) {
      nextGalla = adjustGallaByTransaction(nextGalla, prev, -1);
      const prevRecDelta =
        prev.txType === 'UDHAAR_RECEIVED'
          ? prev.cashPaidPaise + prev.upiPaidPaise
          : -prev.udhaarBalancePaise;
      const p1 = adjustPartiesAndReceivable(nextParties, nextRec, prev.partyId, prevRecDelta);
      nextParties = p1.parties;
      nextRec = p1.totalReceivablePaise;
    }

    nextGalla = adjustGallaByTransaction(nextGalla, tx, 1);
    const nextRecDelta =
      tx.txType === 'UDHAAR_RECEIVED'
        ? -(tx.cashPaidPaise + tx.upiPaidPaise)
        : tx.udhaarBalancePaise;
    const p2 = adjustPartiesAndReceivable(nextParties, nextRec, tx.partyId, nextRecDelta);
    nextParties = p2.parties;
    nextRec = p2.totalReceivablePaise;

    const filtered = state.todayTransactions.filter((t) => t.id !== tx.id && t.id !== replaceTempId);
    const nextTxs = prev
      ? state.todayTransactions.map((t) => (t.id === (replaceTempId ?? tx.id) ? tx : t))
      : [tx, ...filtered];

    state = {
      ...state,
      todayTransactions: nextTxs,
      todayGalla: nextGalla,
      parties: nextParties,
      totalReceivablePaise: nextRec,
      firstBillSavedOnce: true,
    };
    emit();
  },
  optimisticAddExpense(exp: ExpenseDto): void {
    mutationSeq += 1;
    let nextGalla = state.todayGalla;
    if (nextGalla && exp.businessDateIst === nextGalla.businessDateIst && exp.paymentMode === 'CASH') {
      nextGalla = {
        ...nextGalla,
        cashExpensesOutPaise: nextGalla.cashExpensesOutPaise + exp.amountPaise,
        expectedClosingCashPaise: nextGalla.expectedClosingCashPaise - exp.amountPaise,
      };
    }
    state = {
      ...state,
      todayExpenses: [exp, ...state.todayExpenses.filter((e) => e.id !== exp.id)],
      todayGalla: nextGalla,
    };
    emit();
  },
  optimisticUpsertParty(party: PartySummaryDto, linkTxId?: string, replaceTempPartyId?: string): void {
    mutationSeq += 1;
    const filteredParties = state.parties.filter(
      (p) => p.id !== party.id && p.id !== replaceTempPartyId
    );
    const existed = state.parties.some((p) => p.id === (replaceTempPartyId ?? party.id));
    const nextParties = existed
      ? state.parties.map((p) => (p.id === (replaceTempPartyId ?? party.id) ? party : p))
      : [party, ...filteredParties];

    const nextTxs = state.todayTransactions.map((tx) => {
      if (linkTxId && tx.id === linkTxId) {
        return { ...tx, partyId: party.id, partyName: party.fullLabel };
      }
      if (tx.partyId === party.id || (replaceTempPartyId && tx.partyId === replaceTempPartyId)) {
        return { ...tx, partyId: party.id, partyName: party.fullLabel };
      }
      return tx;
    });

    state = {
      ...state,
      parties: nextParties,
      todayTransactions: nextTxs,
    };
    emit();
  },
  optimisticRemoveStaging(stagingId: string): void {
    mutationSeq += 1;
    state = {
      ...state,
      pendingStaging: state.pendingStaging.filter((s) => s.id !== stagingId),
      verifyStagingSheetId:
        state.verifyStagingSheetId === stagingId ? null : state.verifyStagingSheetId,
    };
    emit();
  },
  optimisticUpsertJobCard(job: JobCardDto, replaceTempId?: string): void {
    mutationSeq += 1;
    const baseList = replaceTempId
      ? state.openJobCards.filter((j) => j.id !== replaceTempId && j.id !== job.id)
      : state.openJobCards;
    state = {
      ...state,
      openJobCards: upsertAtTop(baseList, job),
      firstBillSavedOnce: true,
    };
    emit();
  },
  upsertInventoryItemsLocally(items: InventoryItemDto[], replaceTempId?: string): void {
    if (items.length === 0) return;
    mutationSeq += 1;
    const baseList = replaceTempId
      ? state.inventoryItems.filter((it) => it.id !== replaceTempId)
      : state.inventoryItems;
    const nextInventory = upsertInventoryItemsIntoList(baseList, items);
    state = {
      ...state,
      inventoryItems: nextInventory,
      lowStockCount: computeLowStockCount(nextInventory),
      firstBillSavedOnce: true,
    };
    emit();
  },
  removeInventoryItemLocally(itemId: string): void {
    mutationSeq += 1;
    const nextInventory = state.inventoryItems.filter((it) => it.id !== itemId);
    state = {
      ...state,
      inventoryItems: nextInventory,
      lowStockCount: computeLowStockCount(nextInventory),
    };
    emit();
  },
  applyBootstrap(data: BootstrapDto): void {
    const hasBillsOrJobs = data.todayTransactions.length > 0 || data.openJobCards.length > 0;
    const nowMs = Date.now();
    const validIds = new Set<string>([
      ...data.todayTransactions.filter((t) => t.status === 'COMMITTED').map((t) => t.id),
      ...data.todayExpenses.filter((e) => e.status === 'COMMITTED').map((e) => e.id),
      ...data.openJobCards.map((j) => j.id),
    ]);
    const cleanedUndo: Record<string, EntityUndoWindow> = {};
    for (const [id, win] of Object.entries(state.undoWindowsByEntityId)) {
      if (win.expiresAtMs > nowMs && validIds.has(id)) {
        cleanedUndo[id] = win;
      }
    }
    const cleanedSwitch: Record<string, EntityQuickSwitchWindow> = {};
    for (const [id, win] of Object.entries(state.quickSwitchWindowsByEntityId)) {
      if (win.expiresAtMs > nowMs && validIds.has(id)) {
        cleanedSwitch[id] = win;
      }
    }
    state = {
      ...state,
      authStatus: 'AUTHENTICATED',
      shop: data.shop,
      quota: data.quota,
      parties: data.parties,
      todayTransactions: data.todayTransactions,
      todayExpenses: data.todayExpenses,
      openJobCards: data.openJobCards,
      inventoryItems: data.inventoryItems,
      pendingStaging: data.pendingStaging,
      todayGalla: data.todayGalla,
      totalReceivablePaise: data.totalReceivablePaise,
      lowStockCount: data.lowStockCount,
      firstBillSavedOnce: state.firstBillSavedOnce || hasBillsOrJobs,
      undoWindowsByEntityId: cleanedUndo,
      quickSwitchWindowsByEntityId: cleanedSwitch,
    };
    emit();
  },
  showToast(tone: ToastNotice['tone'], text: string): void {
    const id = `toast:${Date.now()}`;
    toastNotifier.show(tone, text);
    state = { ...state, toast: { id, tone, text } };
    emit();
    setTimeout(() => {
      if (state.toast?.id === id) {
        state = { ...state, toast: null };
        emit();
      }
    }, 3600);
  },
  resetUnauthenticated(): void {
    state = {
      ...initialState,
      authStatus: 'UNAUTHENTICATED',
      isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    };
    emit();
  },
};

export function useAppState(): AppState {
  return useSyncExternalStore(appStore.subscribe, appStore.getState, appStore.getState);
}

export async function apiFetchJson<T>(
  url: string,
  init?: RequestInit
): Promise<ApiSuccessEnvelope<T>> {
  const res = await fetch(url, init);
  const json = (await res.json()) as ApiSuccessEnvelope<T> | ApiErrorEnvelope;
  if (!res.ok || !json.ok) {
    const errObj: { code: string; message: string; localizedPrompt?: string } = !json.ok
      ? json.error
      : { code: 'INTERNAL_ERROR', message: `HTTP ${res.status}` };
    const err = new Error(errObj.localizedPrompt || errObj.message) as Error & {
      code?: string;
      status?: number;
    };
    err.code = errObj.code;
    err.status = res.status;
    throw err;
  }
  return json;
}

let inFlightBootstrap: { seq: number; promise: Promise<BootstrapDto | null> } | null = null;

export async function fetchAndHydrateBootstrap(
  hydrateDexie: (data: BootstrapDto) => Promise<void>
): Promise<BootstrapDto | null> {
  const startSeq = mutationSeq;
  if (inFlightBootstrap && inFlightBootstrap.seq === startSeq) {
    return inFlightBootstrap.promise;
  }

  const run = async (): Promise<BootstrapDto | null> => {
    const dateIst = getCurrentIstDate();
    try {
      const res = await apiFetchJson<BootstrapDto>(`/api/bootstrap?dateIst=${dateIst}`, {
        cache: 'no-store',
      });
      if (mutationSeq > startSeq) {
        // Another optimistic bill resolved while bootstrap was in flight — fetch fresh state once
        inFlightBootstrap = null;
        return fetchAndHydrateBootstrap(hydrateDexie);
      }
      await hydrateDexie(res.data);
      appStore.applyBootstrap(res.data);
      return res.data;
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 401) {
        appStore.resetUnauthenticated();
        return null;
      }
      throw err;
    } finally {
      if (inFlightBootstrap?.promise === promise) {
        inFlightBootstrap = null;
      }
    }
  };

  const promise = run();
  inFlightBootstrap = { seq: startSeq, promise };
  return promise;
}
