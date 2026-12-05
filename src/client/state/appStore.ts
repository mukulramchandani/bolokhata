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
  ExpenseDto,
  GallaSummaryDto,
  InventoryItemDto,
  JobCardDto,
  PartySummaryDto,
  ShopProfileDto,
  StockStagingDto,
  TransactionCardDto,
  UsageQuotaDto,
  VoiceTurnResponseDto,
} from '@shared/contracts';
import { getCurrentIstDate } from '@shared/istDate';
import type { OutboundQueueRecord } from '../adapters/storage/dexieSchema';

export type AppTab = 'HOME' | 'SECONDARY' | 'KHATA' | 'GALLA' | 'SETTINGS';
export type GallaSubTab = 'GALLA' | 'INSIGHTS' | 'STOCK';

export interface ToastNotice {
  id: string;
  tone: 'EMERALD' | 'AMBER' | 'CRIMSON';
  text: string;
}

export interface OptimisticVoiceTurn {
  idempotencyKey: string;
  createdAtMs: number;
  durationMs: number;
  status: 'PROCESSING' | 'NEEDS_CLARIFICATION' | 'ERROR';
  label: string;
  voiceTurnId?: string;
  transcript?: string;
  question?: string;
  chips?: [ClarificationChip, ClarificationChip];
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
  latestAnalyticsHighlight: NonNullable<VoiceTurnResponseDto['analyticsHighlightCard']> | null;
  latestAnalyticsHighlightTranscript: string | null;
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
  latestAnalyticsHighlight: null,
  latestAnalyticsHighlightTranscript: null,
};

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
    nowMs: number = Date.now()
  ): void {
    mutationSeq += 1;

    if (out.gateOutcome === 'CLARIFICATION_ASKED' && out.clarificationChips) {
      const existingIdx = state.optimisticVoiceTurns.findIndex(
        (t) => t.idempotencyKey === idempotencyKey
      );
      const updatedTurn: OptimisticVoiceTurn = {
        idempotencyKey,
        createdAtMs:
          existingIdx >= 0 ? state.optimisticVoiceTurns[existingIdx]!.createdAtMs : nowMs,
        durationMs: existingIdx >= 0 ? state.optimisticVoiceTurns[existingIdx]!.durationMs : 0,
        status: 'NEEDS_CLARIFICATION',
        label: out.transcript || 'Confirmation chahiye',
        voiceTurnId: out.voiceTurnId,
        transcript: out.transcript,
        question: out.clarificationQuestion ?? out.tts.spokenText,
        chips: out.clarificationChips,
        busyClarifying: false,
      };
      const nextTurns =
        existingIdx >= 0
          ? state.optimisticVoiceTurns.map((t, i) => (i === existingIdx ? updatedTurn : t))
          : [updatedTurn, ...state.optimisticVoiceTurns];
      state = { ...state, optimisticVoiceTurns: nextTurns };
      emit();
      return;
    }

    const todayIst = getCurrentIstDate();
    let nextTx = state.todayTransactions;
    let nextExpenses = state.todayExpenses;
    let nextJobs = state.openJobCards;
    let nextStaging = state.pendingStaging;
    let nextVerifyId = state.verifyStagingSheetId;
    let nextGalla = state.todayGalla;
    let nextFirstSaved = state.firstBillSavedOnce;

    if (out.committedTransaction) {
      if (out.committedTransaction.businessDateIst === todayIst) {
        nextTx = upsertAtTop(nextTx, out.committedTransaction);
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

    state = {
      ...state,
      optimisticVoiceTurns: state.optimisticVoiceTurns.filter(
        (t) => t.idempotencyKey !== idempotencyKey && t.voiceTurnId !== out.voiceTurnId
      ),
      todayTransactions: nextTx,
      todayExpenses: nextExpenses,
      openJobCards: nextJobs,
      pendingStaging: nextStaging,
      verifyStagingSheetId: nextVerifyId,
      todayGalla: nextGalla,
      firstBillSavedOnce: nextFirstSaved,
      undoWindowsByEntityId: nextUndoWindows,
      latestAnalyticsHighlight: out.analyticsHighlightCard ?? state.latestAnalyticsHighlight,
      latestAnalyticsHighlightTranscript: out.analyticsHighlightCard
        ? (out.transcript ?? null)
        : state.latestAnalyticsHighlightTranscript,
    };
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
    if (!state.latestAnalyticsHighlight) return;
    state = {
      ...state,
      latestAnalyticsHighlight: null,
      latestAnalyticsHighlightTranscript: null,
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
    const entries = Object.entries(state.undoWindowsByEntityId);
    if (entries.length === 0) return;
    let changed = false;
    const next: Record<string, EntityUndoWindow> = {};
    for (const [id, win] of entries) {
      if (win.expiresAtMs > nowMs) {
        next[id] = win;
      } else {
        changed = true;
      }
    }
    if (!changed) return;
    state = { ...state, undoWindowsByEntityId: next };
    emit();
  },
  removeCommittedEntityLocally(
    entityType: 'TRANSACTION' | 'JOB_CARD' | 'EXPENSE',
    entityId: string
  ): void {
    mutationSeq += 1;
    const nextUndo = { ...state.undoWindowsByEntityId };
    delete nextUndo[entityId];
    state = {
      ...state,
      undoWindowsByEntityId: nextUndo,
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
    };
    emit();
  },
  showToast(tone: ToastNotice['tone'], text: string): void {
    const id = String(Date.now());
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
      const res = await apiFetchJson<BootstrapDto>(`/api/bootstrap?dateIst=${dateIst}`);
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
