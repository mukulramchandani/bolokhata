import { normalizeLocale } from '../../shared/languages';
import type {
  CustomerDTO,
  DemoVoiceSampleDTO,
  ReminderItemDTO,
  ShopDTO,
  ShopStatsDTO,
  StorageMode,
  TransactionDTO,
  VoiceIntent,
} from '../../shared/types';
import {
  getActiveUdhaarByCustomer,
  getCustomersWithPending,
  getDueReminders,
  getLatestEditableTransaction,
  getLatestUndoableTransaction,
  getPendingVoiceTurn,
  getRecentTransactions,
  getShopById,
  getShopStats,
  getTransactionById,
  insertTransaction,
  insertVoiceTurn,
  markUdhaarsSettled,
  markVoiceTurnResolved,
  undoTransactionInDb,
  updateCustomerPhone,
  updateShopUpiId,
  updateTransactionFields,
  createCustomer,
} from './queries';
import type {
  CreateCustomerInput,
  LedgerRepository,
  TransactionRow,
  UpdateTransactionFieldsInput,
  VoiceTurnRow,
} from './repository';
import { ensureDemoShopSeeded, resetShopToDemo } from './seed';
import { DEMO_VOICE_SAMPLES } from './seedData';

export class D1LedgerRepository implements LedgerRepository {
  readonly storageMode: StorageMode;
  private readonly db: D1Database;

  constructor(db: D1Database, storageMode: StorageMode = 'd1') {
    this.db = db;
    this.storageMode = storageMode;
  }

  ensureDemoShopSeeded(shopId: string): Promise<void> {
    return ensureDemoShopSeeded(this.db, shopId);
  }

  resetShopToDemo(shopId = 'demo_shop_1'): Promise<void> {
    return resetShopToDemo(this.db, shopId);
  }

  getShopById(shopId: string): Promise<ShopDTO | null> {
    return getShopById(this.db, shopId);
  }

  updateShopUpiId(shopId: string, upiId: string): Promise<ShopDTO | null> {
    return updateShopUpiId(this.db, shopId, upiId);
  }

  getCustomersWithPending(shopId: string, limit = 25): Promise<CustomerDTO[]> {
    return getCustomersWithPending(this.db, shopId, limit);
  }

  createCustomer(params: CreateCustomerInput): Promise<CustomerDTO> {
    return createCustomer(this.db, params);
  }

  updateCustomerPhone(
    shopId: string,
    customerId: string,
    phone: string | null,
  ): Promise<void> {
    return updateCustomerPhone(this.db, shopId, customerId, phone);
  }

  getShopStats(shopId: string, todayIst: string): Promise<ShopStatsDTO> {
    return getShopStats(this.db, shopId, todayIst);
  }

  getRecentTransactions(
    shopId: string,
    shop: ShopDTO,
    limit = 60,
  ): Promise<TransactionDTO[]> {
    return getRecentTransactions(this.db, shopId, shop, limit);
  }

  getTransactionById(
    shopId: string,
    txId: string,
    shop: ShopDTO,
  ): Promise<TransactionDTO | null> {
    return getTransactionById(this.db, shopId, txId, shop);
  }

  getLatestEditableTransaction(
    shopId: string,
    nowMs: number,
    withinMinutes = 15,
  ): Promise<TransactionRow | null> {
    return getLatestEditableTransaction(this.db, shopId, nowMs, withinMinutes);
  }

  getLatestUndoableTransaction(shopId: string): Promise<TransactionRow | null> {
    return getLatestUndoableTransaction(this.db, shopId);
  }

  getActiveUdhaarByCustomer(
    shopId: string,
    customerId: string,
  ): Promise<TransactionRow[]> {
    return getActiveUdhaarByCustomer(this.db, shopId, customerId);
  }

  getDueReminders(
    shopId: string,
    shop: ShopDTO,
    todayIst: string,
  ): Promise<ReminderItemDTO[]> {
    return getDueReminders(this.db, shopId, shop, todayIst);
  }

  insertTransaction(row: Omit<TransactionRow, 'customer_phone'>): Promise<void> {
    return insertTransaction(this.db, row);
  }

  updateTransactionFields(
    shopId: string,
    txId: string,
    fields: UpdateTransactionFieldsInput,
  ): Promise<void> {
    return updateTransactionFields(this.db, shopId, txId, fields);
  }

  markUdhaarsSettled(
    shopId: string,
    udhaarIds: string[],
    settledByTxId: string,
    nowMs: number,
  ): Promise<void> {
    return markUdhaarsSettled(this.db, shopId, udhaarIds, settledByTxId, nowMs);
  }

  undoTransactionInDb(
    shopId: string,
    txId: string,
    nowMs: number,
  ): Promise<TransactionRow | null> {
    return undoTransactionInDb(this.db, shopId, txId, nowMs);
  }

  insertVoiceTurn(row: VoiceTurnRow): Promise<void> {
    return insertVoiceTurn(this.db, row);
  }

  getPendingVoiceTurn(
    shopId: string,
    turnId: string,
  ): Promise<VoiceTurnRow | null> {
    return getPendingVoiceTurn(this.db, shopId, turnId);
  }

  markVoiceTurnResolved(shopId: string, turnId: string): Promise<void> {
    return markVoiceTurnResolved(this.db, shopId, turnId);
  }

  async getDemoVoiceSamples(shopId: string): Promise<DemoVoiceSampleDTO[]> {
    try {
      const { results } = await this.db
        .prepare(
          `SELECT id, label, locale, transcript, expected_intent
           FROM demo_voice_samples
           WHERE shop_id = ?
           ORDER BY sort_order ASC`,
        )
        .bind(shopId)
        .all<{
          id: string;
          label: string;
          locale: string;
          transcript: string;
          expected_intent: string;
        }>();

      if (results && results.length > 0) {
        return results.map((r) => ({
          id: r.id,
          label: r.label,
          locale: normalizeLocale(r.locale),
          transcript: r.transcript,
          expectedIntent: r.expected_intent as VoiceIntent,
        }));
      }
    } catch {
      // Fallback cleanly if 0003 migration has not been applied on remote D1
    }
    return DEMO_VOICE_SAMPLES;
  }
}
