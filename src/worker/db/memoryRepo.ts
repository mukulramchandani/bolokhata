import { normalizeLocale } from '../../shared/languages';
import type {
  CustomerDTO,
  DemoVoiceSampleDTO,
  MemorySnapshotDTO,
  ReminderItemDTO,
  ShopDTO,
  ShopStatsDTO,
  TransactionDTO,
} from '../../shared/types';
import {
  type CreateCustomerInput,
  type LedgerRepository,
  mapReminderRow,
  mapShopRow,
  mapTransactionRow,
  safeJsonArray,
  type ShopRow,
  type TransactionRow,
  type UpdateTransactionFieldsInput,
  type VoiceTurnRow,
} from './repository';
import { buildDemoSeedFixture, DEMO_VOICE_SAMPLES } from './seedData';

interface MemoryShopState {
  shop: ShopRow;
  customers: Array<{
    id: string;
    shop_id: string;
    display_name: string;
    normalized_name: string;
    aliases_json: string;
    phone: string | null;
    preferred_language: string;
    created_at: number;
  }>;
  transactions: Array<Omit<TransactionRow, 'customer_phone'>>;
  voiceTurns: VoiceTurnRow[];
}

const MEMORY_STORES = new Map<string, MemoryShopState>();

function createInitialStore(shopId: string): MemoryShopState {
  const fixture = buildDemoSeedFixture(shopId);
  return {
    shop: { ...fixture.shop },
    customers: fixture.customers.map((c) => ({ ...c })),
    transactions: fixture.transactions.map((t) => ({ ...t })),
    voiceTurns: fixture.voiceTurns.map((v) => ({ ...v })),
  };
}

function getOrInitStore(shopId: string): MemoryShopState {
  let store = MEMORY_STORES.get(shopId);
  if (!store) {
    store = createInitialStore(shopId);
    MEMORY_STORES.set(shopId, store);
  }
  return store;
}

export class MemoryLedgerRepository implements LedgerRepository {
  readonly storageMode = 'memory' as const;

  async ensureDemoShopSeeded(shopId: string): Promise<void> {
    if (!MEMORY_STORES.has(shopId) && shopId === 'demo_shop_1') {
      MEMORY_STORES.set(shopId, createInitialStore(shopId));
    }
  }

  async resetShopToDemo(shopId = 'demo_shop_1'): Promise<void> {
    MEMORY_STORES.set(shopId, createInitialStore(shopId));
  }

  async getShopById(shopId: string): Promise<ShopDTO | null> {
    const store = MEMORY_STORES.get(shopId);
    return store ? mapShopRow(store.shop) : null;
  }

  async updateShopUpiId(shopId: string, upiId: string): Promise<ShopDTO | null> {
    const store = MEMORY_STORES.get(shopId);
    if (!store) return null;
    store.shop.upi_id = upiId.trim();
    return mapShopRow(store.shop);
  }

  async getCustomersWithPending(shopId: string, limit = 25): Promise<CustomerDTO[]> {
    const store = getOrInitStore(shopId);
    const pendingByCust = new Map<string, number>();

    for (const tx of store.transactions) {
      if (tx.customer_id && tx.type === 'UDHAAR_GIVEN' && tx.status === 'ACTIVE') {
        pendingByCust.set(
          tx.customer_id,
          (pendingByCust.get(tx.customer_id) ?? 0) + tx.total_amount,
        );
      }
    }

    return store.customers
      .map((c) => ({
        id: c.id,
        displayName: c.display_name,
        aliases: safeJsonArray<string>(c.aliases_json, []),
        phone: c.phone,
        preferredLanguage: normalizeLocale(c.preferred_language),
        pendingUdhaar: pendingByCust.get(c.id) ?? 0,
        _createdAt: c.created_at,
      }))
      .sort(
        (a, b) =>
          b.pendingUdhaar - a.pendingUdhaar || b._createdAt - a._createdAt,
      )
      .slice(0, limit)
      .map(({ _createdAt: _, ...dto }) => dto);
  }

  async createCustomer(params: CreateCustomerInput): Promise<CustomerDTO> {
    const store = getOrInitStore(params.shopId);
    const aliases = params.aliases ?? [];
    store.customers.push({
      id: params.id,
      shop_id: params.shopId,
      display_name: params.displayName,
      normalized_name: params.normalizedName,
      aliases_json: JSON.stringify(aliases),
      phone: params.phone ?? null,
      preferred_language: params.preferredLanguage,
      created_at: params.createdAt,
    });

    return {
      id: params.id,
      displayName: params.displayName,
      aliases,
      phone: params.phone ?? null,
      preferredLanguage: params.preferredLanguage,
      pendingUdhaar: 0,
    };
  }

  async updateCustomerPhone(
    shopId: string,
    customerId: string,
    phone: string | null,
  ): Promise<void> {
    const store = getOrInitStore(shopId);
    const customer = store.customers.find((c) => c.id === customerId);
    if (customer) {
      customer.phone = phone;
    }
  }

  async getShopStats(shopId: string, todayIst: string): Promise<ShopStatsDTO> {
    const store = getOrInitStore(shopId);
    let todayCash = 0;
    let todayUpi = 0;
    let todayNewUdhaar = 0;
    let totalPendingUdhaar = 0;
    let dueTodayCount = 0;

    for (const tx of store.transactions) {
      if (tx.status !== 'UNDONE' && tx.business_date === todayIst) {
        if (tx.type === 'SALE_CASH') todayCash += tx.total_amount;
        if (tx.type === 'SALE_UPI' || tx.type === 'UDHAAR_SETTLED') {
          todayUpi += tx.total_amount;
        }
        if (tx.type === 'UDHAAR_GIVEN') todayNewUdhaar += tx.total_amount;
      }
      if (tx.type === 'UDHAAR_GIVEN' && tx.status === 'ACTIVE') {
        totalPendingUdhaar += tx.total_amount;
        if (tx.due_date && tx.due_date <= todayIst) {
          dueTodayCount += 1;
        }
      }
    }

    return {
      todayCash,
      todayUpi,
      todayNewUdhaar,
      totalPendingUdhaar,
      dueTodayCount,
      todayIst,
    };
  }

  private enrichPhone(
    store: MemoryShopState,
    row: Omit<TransactionRow, 'customer_phone'>,
  ): TransactionRow {
    const customer = row.customer_id
      ? store.customers.find((c) => c.id === row.customer_id)
      : undefined;
    return {
      ...row,
      customer_phone: customer?.phone ?? null,
    };
  }

  async getRecentTransactions(
    shopId: string,
    shop: ShopDTO,
    limit = 60,
  ): Promise<TransactionDTO[]> {
    const store = getOrInitStore(shopId);
    return [...store.transactions]
      .sort((a, b) => b.created_at - a.created_at)
      .slice(0, limit)
      .map((row) => mapTransactionRow(this.enrichPhone(store, row), shop));
  }

  async getTransactionById(
    shopId: string,
    txId: string,
    shop: ShopDTO,
  ): Promise<TransactionDTO | null> {
    const store = getOrInitStore(shopId);
    const found = store.transactions.find((t) => t.id === txId);
    return found ? mapTransactionRow(this.enrichPhone(store, found), shop) : null;
  }

  async getLatestEditableTransaction(
    shopId: string,
    nowMs: number,
    withinMinutes = 15,
  ): Promise<TransactionRow | null> {
    const store = getOrInitStore(shopId);
    const cutoff = nowMs - withinMinutes * 60 * 1000;
    const found = [...store.transactions]
      .filter((t) => t.status === 'ACTIVE' && t.created_at >= cutoff)
      .sort((a, b) => b.created_at - a.created_at)[0];
    return found ? this.enrichPhone(store, found) : null;
  }

  async getLatestUndoableTransaction(
    shopId: string,
  ): Promise<TransactionRow | null> {
    const store = getOrInitStore(shopId);
    const found = [...store.transactions]
      .filter((t) => t.status !== 'UNDONE')
      .sort((a, b) => b.created_at - a.created_at)[0];
    return found ? this.enrichPhone(store, found) : null;
  }

  async getActiveUdhaarByCustomer(
    shopId: string,
    customerId: string,
  ): Promise<TransactionRow[]> {
    const store = getOrInitStore(shopId);
    return store.transactions
      .filter(
        (t) =>
          t.customer_id === customerId &&
          t.type === 'UDHAAR_GIVEN' &&
          t.status === 'ACTIVE',
      )
      .sort((a, b) => a.created_at - b.created_at)
      .map((row) => this.enrichPhone(store, row));
  }

  async getDueReminders(
    shopId: string,
    shop: ShopDTO,
    todayIst: string,
  ): Promise<ReminderItemDTO[]> {
    const store = getOrInitStore(shopId);
    return store.transactions
      .filter((t) => t.type === 'UDHAAR_GIVEN' && t.status === 'ACTIVE')
      .sort((a, b) => {
        const aDueToday = a.due_date && a.due_date <= todayIst ? 0 : 1;
        const bDueToday = b.due_date && b.due_date <= todayIst ? 0 : 1;
        if (aDueToday !== bDueToday) return aDueToday - bDueToday;

        const aNoDue = a.due_date ? 0 : 1;
        const bNoDue = b.due_date ? 0 : 1;
        if (aNoDue !== bNoDue) return aNoDue - bNoDue;

        if (a.due_date && b.due_date && a.due_date !== b.due_date) {
          return a.due_date.localeCompare(b.due_date);
        }
        return b.created_at - a.created_at;
      })
      .map((row) => mapReminderRow(this.enrichPhone(store, row), shop, todayIst));
  }

  async insertTransaction(
    row: Omit<TransactionRow, 'customer_phone'>,
  ): Promise<void> {
    const store = getOrInitStore(row.shop_id);
    store.transactions.push({ ...row });
  }

  async updateTransactionFields(
    shopId: string,
    txId: string,
    fields: UpdateTransactionFieldsInput,
  ): Promise<void> {
    const store = getOrInitStore(shopId);
    const tx = store.transactions.find((t) => t.id === txId);
    if (!tx) return;
    tx.customer_id = fields.customer_id;
    tx.customer_name_snapshot = fields.customer_name_snapshot;
    tx.type = fields.type;
    tx.items_json = fields.items_json;
    tx.total_amount = fields.total_amount;
    tx.due_date = fields.due_date;
    tx.whatsapp_text = fields.whatsapp_text;
    tx.updated_at = fields.updated_at;
  }

  async markUdhaarsSettled(
    shopId: string,
    udhaarIds: string[],
    settledByTxId: string,
    nowMs: number,
  ): Promise<void> {
    if (udhaarIds.length === 0) return;
    const store = getOrInitStore(shopId);
    const idSet = new Set(udhaarIds);
    for (const tx of store.transactions) {
      if (idSet.has(tx.id)) {
        tx.status = 'SETTLED';
        tx.settled_by_tx_id = settledByTxId;
        tx.updated_at = nowMs;
      }
    }
  }

  async undoTransactionInDb(
    shopId: string,
    txId: string,
    nowMs: number,
  ): Promise<TransactionRow | null> {
    const store = getOrInitStore(shopId);
    const existing = store.transactions.find((t) => t.id === txId);
    if (!existing) return null;

    existing.status = 'UNDONE';
    existing.updated_at = nowMs;

    if (existing.type === 'UDHAAR_SETTLED') {
      for (const tx of store.transactions) {
        if (tx.settled_by_tx_id === txId) {
          tx.status = 'ACTIVE';
          tx.settled_by_tx_id = null;
          tx.updated_at = nowMs;
        }
      }
    }

    return this.enrichPhone(store, existing);
  }

  async insertVoiceTurn(row: VoiceTurnRow): Promise<void> {
    const store = getOrInitStore(row.shop_id);
    store.voiceTurns.push({ ...row });
  }

  async getPendingVoiceTurn(
    shopId: string,
    turnId: string,
  ): Promise<VoiceTurnRow | null> {
    const store = getOrInitStore(shopId);
    return (
      store.voiceTurns.find(
        (t) => t.id === turnId && t.state === 'AWAITING_CLARIFICATION',
      ) ?? null
    );
  }

  async markVoiceTurnResolved(shopId: string, turnId: string): Promise<void> {
    const store = getOrInitStore(shopId);
    const turn = store.voiceTurns.find((t) => t.id === turnId);
    if (turn) {
      turn.state = 'RESOLVED';
    }
  }

  async getDemoVoiceSamples(_shopId: string): Promise<DemoVoiceSampleDTO[]> {
    return DEMO_VOICE_SAMPLES;
  }

  async exportSnapshot(shopId: string): Promise<MemorySnapshotDTO | undefined> {
    const store = MEMORY_STORES.get(shopId);
    if (!store) return undefined;
    return {
      shop: mapShopRow(store.shop),
      customers: store.customers.map((c) => ({ ...c })),
      transactions: store.transactions.map((t) => ({ ...t })),
      voiceTurns: store.voiceTurns.map((v) => ({ ...v })),
    };
  }

  async importSnapshot(
    shopId: string,
    snapshot: MemorySnapshotDTO,
  ): Promise<void> {
    if (!snapshot?.shop || snapshot.shop.id !== shopId) return;
    MEMORY_STORES.set(shopId, {
      shop: {
        id: snapshot.shop.id,
        name: snapshot.shop.name,
        owner_name: snapshot.shop.ownerName,
        upi_id: snapshot.shop.upiId,
        default_language: snapshot.shop.defaultLanguage,
        created_at: Date.now(),
      },
      customers: Array.isArray(snapshot.customers)
        ? snapshot.customers.map((c) => ({ ...c }))
        : [],
      transactions: Array.isArray(snapshot.transactions)
        ? snapshot.transactions.map((t) => ({ ...t }))
        : [],
      voiceTurns: Array.isArray(snapshot.voiceTurns)
        ? snapshot.voiceTurns.map((v) => ({ ...v }))
        : [],
    });
  }
}
