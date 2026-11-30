import type {
  BootstrapResponse,
  DemoPresetId,
  LineItem,
  MemorySnapshotDTO,
  PatchTransactionResponse,
  ReminderItemDTO,
  SettleTransactionResponse,
  ShopDTO,
  SupportedLocale,
  TransactionDTO,
  TransactionType,
  UndoTransactionResponse,
  VoiceTurnResponse,
} from '../../shared/types';

export class ApiRequestError extends Error {
  status: number;
  isNetworkError: boolean;

  constructor(message: string, status = 0, isNetworkError = false) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.isNetworkError = isNetworkError;
  }
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new ApiRequestError(
      `Unexpected server response (${res.status})`,
      res.status,
      false,
    );
  }

  if (!res.ok) {
    const msg =
      data && typeof data === 'object' && 'error' in data
        ? String((data as { error: unknown }).error)
        : `Request failed with HTTP ${res.status}`;
    throw new ApiRequestError(msg, res.status, false);
  }

  return data as T;
}

async function safeFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  try {
    return await fetch(input, init);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Network connection unavailable';
    throw new ApiRequestError(message, 0, true);
  }
}

const SNAPSHOT_KEY_PREFIX = 'bolokhata_demo_snapshot_v1_';

export function loadMemorySnapshot(shopId: string): MemorySnapshotDTO | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(`${SNAPSHOT_KEY_PREFIX}${shopId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MemorySnapshotDTO;
    return parsed?.shop?.id === shopId ? parsed : null;
  } catch {
    return null;
  }
}

export function saveMemorySnapshot(
  shopId: string,
  snapshot?: MemorySnapshotDTO,
): void {
  if (!snapshot) return;
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      `${SNAPSHOT_KEY_PREFIX}${shopId}`,
      JSON.stringify(snapshot),
    );
  } catch {
    // Ignore quota errors
  }
}

export function clearMemorySnapshot(shopId: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(`${SNAPSHOT_KEY_PREFIX}${shopId}`);
  } catch {
    // Ignore storage errors
  }
}

export async function fetchBootstrap(
  shopId = 'demo_shop_1',
): Promise<BootstrapResponse> {
  const res = await safeFetch(
    `/api/bootstrap?shopId=${encodeURIComponent(shopId)}`,
  );
  return parseJsonResponse<BootstrapResponse>(res);
}

export async function hydrateDemoShop(
  shopId: string,
  snapshot: MemorySnapshotDTO,
): Promise<BootstrapResponse> {
  const res = await safeFetch('/api/demo/hydrate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ shopId, snapshot }),
  });
  return parseJsonResponse<BootstrapResponse>(res);
}

export async function resetDemoShop(
  shopId = 'demo_shop_1',
): Promise<BootstrapResponse> {
  const res = await safeFetch('/api/demo/reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ shopId }),
  });
  return parseJsonResponse<BootstrapResponse>(res);
}

export async function updateShopUpi(
  shopId: string,
  upiId: string,
): Promise<{
  shop: ShopDTO;
  transactions: TransactionDTO[];
  dueReminders: ReminderItemDTO[];
  memorySnapshot?: MemorySnapshotDTO;
}> {
  const res = await safeFetch('/api/shop', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ shopId, upiId }),
  });
  return parseJsonResponse(res);
}

export async function sendVoiceTurn(params: {
  blob: Blob;
  mimeType: string;
  shopId: string;
  pendingTurnId?: string | null;
  clientNoiseDb?: number;
  browserTranscript?: string;
}): Promise<VoiceTurnResponse> {
  const form = new FormData();
  const ext = params.mimeType.includes('mp4')
    ? 'm4a'
    : params.mimeType.includes('ogg')
      ? 'ogg'
      : 'webm';
  form.append('audio', params.blob, `voice.${ext}`);
  form.append('shopId', params.shopId);
  if (params.pendingTurnId) {
    form.append('pendingTurnId', params.pendingTurnId);
  }
  if (typeof params.clientNoiseDb === 'number') {
    form.append('clientNoiseDb', String(Math.round(params.clientNoiseDb)));
  }
  if (params.browserTranscript && params.browserTranscript.trim()) {
    form.append('browserTranscript', params.browserTranscript.trim());
  }

  const res = await safeFetch('/api/voice/turn', {
    method: 'POST',
    body: form,
  });
  return parseJsonResponse<VoiceTurnResponse>(res);
}

export async function sendVoiceText(params: {
  shopId: string;
  textInput: string;
  pendingTurnId?: string | null;
}): Promise<VoiceTurnResponse> {
  const res = await safeFetch('/api/voice/text', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonResponse<VoiceTurnResponse>(res);
}

export async function sendClarifyChip(params: {
  shopId: string;
  pendingTurnId: string;
  chipValue: string;
}): Promise<VoiceTurnResponse> {
  const res = await safeFetch('/api/voice/clarify-chip', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonResponse<VoiceTurnResponse>(res);
}

export async function sendDemoPreset(params: {
  shopId: string;
  presetId: DemoPresetId;
  pendingTurnId?: string | null;
}): Promise<VoiceTurnResponse> {
  const res = await safeFetch('/api/voice/preset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonResponse<VoiceTurnResponse>(res);
}

export async function undoTransaction(
  txId: string,
  shopId: string,
): Promise<UndoTransactionResponse> {
  const res = await safeFetch(
    `/api/transactions/${encodeURIComponent(txId)}/undo`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shopId }),
    },
  );
  return parseJsonResponse<UndoTransactionResponse>(res);
}

export async function createTransaction(payload: {
  shopId: string;
  customerName: string;
  customerPhone?: string | null;
  totalAmount: number;
  type: TransactionType;
  dueDate?: string | null;
  items?: LineItem[];
  detectedLanguage?: SupportedLocale;
}): Promise<PatchTransactionResponse> {
  const res = await safeFetch('/api/transactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonResponse<PatchTransactionResponse>(res);
}

export async function settleTransaction(
  txId: string,
  shopId: string,
): Promise<SettleTransactionResponse> {
  const res = await safeFetch(
    `/api/transactions/${encodeURIComponent(txId)}/settle`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shopId }),
    },
  );
  return parseJsonResponse<SettleTransactionResponse>(res);
}

export async function patchTransaction(
  txId: string,
  payload: {
    shopId: string;
    customerName?: string;
    customerPhone?: string | null;
    totalAmount?: number;
    type?: TransactionType;
    dueDate?: string | null;
    items?: LineItem[];
  },
): Promise<PatchTransactionResponse> {
  const res = await safeFetch(
    `/api/transactions/${encodeURIComponent(txId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
  );
  return parseJsonResponse<PatchTransactionResponse>(res);
}
