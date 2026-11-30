import { normalizeLocale } from '../../shared/languages';
import type {
  CustomerDTO,
  DemoVoiceSampleDTO,
  LineItem,
  MemorySnapshotDTO,
  ReminderItemDTO,
  ShopDTO,
  ShopStatsDTO,
  StorageMode,
  SupportedLocale,
  TransactionDTO,
  TransactionStatus,
  TransactionType,
  VoiceIntent,
  VoiceTurnState,
} from '../../shared/types';
import {
  buildFallbackBillMessage,
  buildReminderMessage,
  buildUpiLink,
  buildWhatsAppUrl,
  hasValidWhatsAppPhone,
} from '../../shared/whatsapp';

export interface ShopRow {
  id: string;
  name: string;
  owner_name: string;
  upi_id: string;
  default_language: string;
  created_at: number;
}

export interface CustomerRow {
  id: string;
  shop_id: string;
  display_name: string;
  normalized_name: string;
  aliases_json: string;
  phone: string | null;
  preferred_language: string;
  created_at: number;
  pending_udhaar?: number;
}

export interface TransactionRow {
  id: string;
  shop_id: string;
  customer_id: string | null;
  customer_name_snapshot: string;
  customer_phone?: string | null;
  type: TransactionType;
  items_json: string;
  total_amount: number;
  status: TransactionStatus;
  due_date: string | null;
  business_date: string;
  detected_language: string;
  whatsapp_text: string;
  source_turn_id: string | null;
  settled_by_tx_id: string | null;
  created_at: number;
  updated_at: number;
}

export interface VoiceTurnRow {
  id: string;
  shop_id: string;
  parent_turn_id: string | null;
  transcript: string;
  detected_language: string;
  intent: VoiceIntent;
  confidence: number;
  noise_flag: number;
  extracted_json: string;
  spoken_reply: string;
  state: VoiceTurnState;
  linked_tx_id: string | null;
  latency_ms: number;
  created_at: number;
}

export interface CreateCustomerInput {
  id: string;
  shopId: string;
  displayName: string;
  normalizedName: string;
  aliases?: string[];
  phone?: string | null;
  preferredLanguage: SupportedLocale;
  createdAt: number;
}

export interface UpdateTransactionFieldsInput {
  customer_id: string | null;
  customer_name_snapshot: string;
  type: TransactionType;
  items_json: string;
  total_amount: number;
  due_date: string | null;
  whatsapp_text: string;
  updated_at: number;
}

export interface LedgerRepository {
  readonly storageMode: StorageMode;
  ensureDemoShopSeeded(shopId: string): Promise<void>;
  resetShopToDemo(shopId?: string): Promise<void>;
  getShopById(shopId: string): Promise<ShopDTO | null>;
  updateShopUpiId(shopId: string, upiId: string): Promise<ShopDTO | null>;
  getCustomersWithPending(shopId: string, limit?: number): Promise<CustomerDTO[]>;
  createCustomer(params: CreateCustomerInput): Promise<CustomerDTO>;
  updateCustomerPhone(
    shopId: string,
    customerId: string,
    phone: string | null,
  ): Promise<void>;
  getShopStats(shopId: string, todayIst: string): Promise<ShopStatsDTO>;
  getRecentTransactions(
    shopId: string,
    shop: ShopDTO,
    limit?: number,
  ): Promise<TransactionDTO[]>;
  getTransactionById(
    shopId: string,
    txId: string,
    shop: ShopDTO,
  ): Promise<TransactionDTO | null>;
  getLatestEditableTransaction(
    shopId: string,
    nowMs: number,
    withinMinutes?: number,
  ): Promise<TransactionRow | null>;
  getLatestUndoableTransaction(shopId: string): Promise<TransactionRow | null>;
  getActiveUdhaarByCustomer(
    shopId: string,
    customerId: string,
  ): Promise<TransactionRow[]>;
  getDueReminders(
    shopId: string,
    shop: ShopDTO,
    todayIst: string,
  ): Promise<ReminderItemDTO[]>;
  insertTransaction(row: Omit<TransactionRow, 'customer_phone'>): Promise<void>;
  updateTransactionFields(
    shopId: string,
    txId: string,
    fields: UpdateTransactionFieldsInput,
  ): Promise<void>;
  markUdhaarsSettled(
    shopId: string,
    udhaarIds: string[],
    settledByTxId: string,
    nowMs: number,
  ): Promise<void>;
  undoTransactionInDb(
    shopId: string,
    txId: string,
    nowMs: number,
  ): Promise<TransactionRow | null>;
  insertVoiceTurn(row: VoiceTurnRow): Promise<void>;
  getPendingVoiceTurn(
    shopId: string,
    turnId: string,
  ): Promise<VoiceTurnRow | null>;
  markVoiceTurnResolved(shopId: string, turnId: string): Promise<void>;
  getDemoVoiceSamples(shopId: string): Promise<DemoVoiceSampleDTO[]>;
  exportSnapshot?(shopId: string): Promise<MemorySnapshotDTO | undefined>;
  importSnapshot?(shopId: string, snapshot: MemorySnapshotDTO): Promise<void>;
}

export function safeJsonArray<T>(json: string, fallback: T[]): T[] {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

export function mapShopRow(row: ShopRow): ShopDTO {
  return {
    id: row.id,
    name: row.name,
    ownerName: row.owner_name,
    upiId: row.upi_id,
    defaultLanguage: normalizeLocale(row.default_language),
  };
}

export function mapTransactionRow(
  row: TransactionRow,
  shop: ShopDTO,
): TransactionDTO {
  const items = safeJsonArray<LineItem>(row.items_json, []);
  const phone = row.customer_phone ?? null;
  const locale = normalizeLocale(row.detected_language);
  const note =
    row.type === 'UDHAAR_GIVEN'
      ? `Udhaar ${row.customer_name_snapshot}`
      : `Bill ${row.customer_name_snapshot}`;
  const upiLink = buildUpiLink(shop.upiId, shop.name, row.total_amount, note);
  const hasPhone = hasValidWhatsAppPhone(phone);
  const whatsappText = hasPhone
    ? row.whatsapp_text ||
      buildFallbackBillMessage({
        shopName: shop.name,
        upiId: shop.upiId,
        customerName: row.customer_name_snapshot,
        type: row.type,
        totalAmount: row.total_amount,
        items,
        dueDate: row.due_date,
        locale,
      })
    : '';
  const whatsappUrl = buildWhatsAppUrl(phone, whatsappText);

  return {
    id: row.id,
    shopId: row.shop_id,
    customerId: row.customer_id,
    customerName: row.customer_name_snapshot,
    customerPhone: phone,
    type: row.type,
    items,
    totalAmount: row.total_amount,
    status: row.status,
    dueDate: row.due_date,
    businessDate: row.business_date,
    detectedLanguage: locale,
    whatsappText,
    whatsappUrl,
    upiLink,
    createdAt: row.created_at,
  };
}

export function mapReminderRow(
  row: TransactionRow,
  shop: ShopDTO,
  todayIst: string,
): ReminderItemDTO {
  const items = safeJsonArray<LineItem>(row.items_json, []);
  const locale = normalizeLocale(row.detected_language);
  const phone = row.customer_phone ?? null;
  const upiLink = buildUpiLink(
    shop.upiId,
    shop.name,
    row.total_amount,
    `Udhaar ${row.customer_name_snapshot}`,
  );
  const whatsappMessage = buildReminderMessage({
    shopName: shop.name,
    upiId: shop.upiId,
    customerName: row.customer_name_snapshot,
    amount: row.total_amount,
    items,
    dueDate: row.due_date,
    locale,
    todayIst,
  });
  const whatsappUrl = buildWhatsAppUrl(phone, whatsappMessage);

  return {
    transactionId: row.id,
    customerId: row.customer_id,
    customerName: row.customer_name_snapshot,
    customerPhone: phone,
    amount: row.total_amount,
    dueDate: row.due_date,
    items,
    detectedLanguage: locale,
    whatsappMessage,
    whatsappUrl,
    upiLink,
  };
}
