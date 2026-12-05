// src/client/state/appStore.ts
// Lightweight reactive store synced with Dexie & Cloudflare Edge API

import { useSyncExternalStore } from 'react';
import type {
  ApiErrorEnvelope,
  ApiSuccessEnvelope,
  BootstrapDto,
  ExpenseDto,
  GallaSummaryDto,
  InventoryItemDto,
  JobCardDto,
  PartySummaryDto,
  ShopProfileDto,
  StockStagingDto,
  TransactionCardDto,
  UsageQuotaDto,
} from '@shared/contracts';
import { getCurrentIstDate } from '@shared/istDate';
import type { OutboundQueueRecord } from '../adapters/storage/dexieSchema';

export type AppTab = 'HOME' | 'SECONDARY' | 'KHATA' | 'GALLA' | 'SETTINGS';

export interface ToastNotice {
  id: string;
  tone: 'EMERALD' | 'AMBER' | 'CRIMSON';
  text: string;
}

export interface AppState {
  authStatus: 'CHECKING' | 'UNAUTHENTICATED' | 'AUTHENTICATED';
  activeTab: AppTab;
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
}

const initialState: AppState = {
  authStatus: 'CHECKING',
  activeTab: 'HOME',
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
};

let state: AppState = initialState;
const listeners = new Set<() => void>();

function emit() {
  for (const fn of listeners) fn();
}

export const appStore = {
  getState(): AppState {
    return state;
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  setState(updater: Partial<AppState> | ((prev: AppState) => AppState)): void {
    state = typeof updater === 'function' ? updater(state) : { ...state, ...updater };
    emit();
  },
  applyBootstrap(data: BootstrapDto): void {
    const hasBillsOrJobs = data.todayTransactions.length > 0 || data.openJobCards.length > 0;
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

export async function fetchAndHydrateBootstrap(
  hydrateDexie: (data: BootstrapDto) => Promise<void>
): Promise<BootstrapDto | null> {
  const dateIst = getCurrentIstDate();
  try {
    const res = await apiFetchJson<BootstrapDto>(`/api/bootstrap?dateIst=${dateIst}`);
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
  }
}
