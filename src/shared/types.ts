export type SupportedLocale = 'hi-IN' | 'kn-IN' | 'ta-IN' | 'mr-IN' | 'en-IN';

export type TransactionType =
  | 'SALE_CASH'
  | 'SALE_UPI'
  | 'UDHAAR_GIVEN'
  | 'UDHAAR_SETTLED';

export type TransactionStatus = 'ACTIVE' | 'SETTLED' | 'UNDONE';

export type VoiceIntent =
  | 'LOG_TRANSACTION'
  | 'SETTLE_UDHAAR'
  | 'CORRECT_LAST'
  | 'UNDO_LAST'
  | 'QUERY_SUMMARY'
  | 'LIST_DUE_REMINDERS'
  | 'CLARIFY_NEEDED'
  | 'NOISE_RETRY';

export type VoiceTurnState =
  | 'COMMITTED'
  | 'AWAITING_CLARIFICATION'
  | 'RESOLVED'
  | 'NOISE_RETRY'
  | 'INFO_ONLY';

export type PatchField =
  | 'total_amount'
  | 'customer_name'
  | 'transaction_type'
  | 'due_date'
  | 'items';

export interface LineItem {
  name: string;
  qty: number | null;
}

export interface ShopDTO {
  id: string;
  name: string;
  ownerName: string;
  upiId: string;
  defaultLanguage: SupportedLocale;
}

export interface CustomerDTO {
  id: string;
  displayName: string;
  aliases: string[];
  phone: string | null;
  preferredLanguage: SupportedLocale;
  pendingUdhaar: number;
}

export interface TransactionDTO {
  id: string;
  shopId: string;
  customerId: string | null;
  customerName: string;
  customerPhone: string | null;
  type: TransactionType;
  items: LineItem[];
  totalAmount: number;
  status: TransactionStatus;
  dueDate: string | null;
  businessDate: string;
  detectedLanguage: SupportedLocale;
  whatsappText: string;
  whatsappUrl: string | null;
  upiLink: string;
  createdAt: number;
}

export interface ShopStatsDTO {
  todayCash: number;
  todayUpi: number;
  todayNewUdhaar: number;
  totalPendingUdhaar: number;
  dueTodayCount: number;
  todayIst: string;
}

export interface ReminderItemDTO {
  transactionId: string;
  customerId: string | null;
  customerName: string;
  customerPhone: string | null;
  amount: number;
  dueDate: string | null;
  items: LineItem[];
  detectedLanguage: SupportedLocale;
  whatsappMessage: string;
  whatsappUrl: string | null;
  upiLink: string;
}

export interface ClarificationDTO {
  pendingTurnId: string;
  question: string;
  quickChips: Array<{ label: string; value: string }>;
}

export type AiMode = 'gemini_live' | 'prototype_demo';

export type StorageMode = 'd1' | 'sqlite' | 'memory';

export interface RuntimeCapabilities {
  aiMode: AiMode;
  storageMode: StorageMode;
  geminiKeyConfigured: boolean;
  gcpTtsKeyConfigured: boolean;
  statusMessage: string;
}

export interface DemoVoiceSampleDTO {
  id: string;
  label: string;
  locale: SupportedLocale;
  transcript: string;
  expectedIntent: VoiceIntent;
}

export interface MemorySnapshotDTO {
  shop: ShopDTO;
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
  transactions: Array<{
    id: string;
    shop_id: string;
    customer_id: string | null;
    customer_name_snapshot: string;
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
  }>;
  voiceTurns: Array<{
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
  }>;
}

export interface VoiceTurnResponse {
  turnId: string;
  state: VoiceTurnState;
  intent: VoiceIntent;
  transcript: string;
  detectedLanguage: SupportedLocale;
  confidence: number;
  spokenReply: string;
  ttsAudioBase64: string | null;
  ttsMimeType: 'audio/mp3' | 'audio/wav' | null;
  ttsProvider: 'gcp_chirp3' | 'gemini_tts' | 'browser_fallback';
  aiProvider: AiMode;
  demoNote?: string | null;
  undoExpiresAt: number | null;
  affectedTransaction: TransactionDTO | null;
  transactions?: TransactionDTO[];
  customers?: CustomerDTO[];
  clarification: ClarificationDTO | null;
  reminders: ReminderItemDTO[];
  updatedStats: ShopStatsDTO;
  openReminderSheet: boolean;
  memorySnapshot?: MemorySnapshotDTO;
  debug: {
    geminiMs: number;
    ttsMs: number;
    totalMs: number;
  };
}

export interface BootstrapResponse {
  shop: ShopDTO;
  stats: ShopStatsDTO;
  transactions: TransactionDTO[];
  dueReminders: ReminderItemDTO[];
  customers: CustomerDTO[];
  demoSamples: DemoVoiceSampleDTO[];
  capabilities: RuntimeCapabilities;
  memorySnapshot?: MemorySnapshotDTO;
}

export type DemoPresetId =
  | 'hinglish_udhaar'
  | 'kanglish_udhaar'
  | 'noisy_workshop'
  | 'spoken_correction'
  | 'clarify_ambiguous'
  | 'settle_udhaar'
  | 'tamil_cash'
  | 'daily_summary';

export interface GeminiExtractedTurn {
  transcript: string;
  detected_language: SupportedLocale;
  is_too_noisy: boolean;
  confidence: number;
  intent: VoiceIntent;
  customer_id: string | null;
  customer_name: string | null;
  transaction_type: TransactionType | null;
  total_amount_inr: number | null;
  items: LineItem[];
  due_date_iso: string | null;
  patch_fields: PatchField[];
  clarification_options: string[];
  spoken_reply: string;
  whatsapp_message: string | null;
}

export interface UndoTransactionResponse {
  ok: boolean;
  stats: ShopStatsDTO;
  transactions: TransactionDTO[];
  dueReminders: ReminderItemDTO[];
  customers?: CustomerDTO[];
  spokenReply: string;
  ttsAudioBase64: string | null;
  ttsMimeType: 'audio/mp3' | 'audio/wav' | null;
  ttsProvider: 'gcp_chirp3' | 'gemini_tts' | 'browser_fallback';
  memorySnapshot?: MemorySnapshotDTO;
}

export interface PatchTransactionResponse {
  transaction: TransactionDTO;
  stats: ShopStatsDTO;
  transactions: TransactionDTO[];
  dueReminders: ReminderItemDTO[];
  customers?: CustomerDTO[];
  memorySnapshot?: MemorySnapshotDTO;
}

export interface SettleTransactionResponse {
  transaction: TransactionDTO;
  stats: ShopStatsDTO;
  transactions: TransactionDTO[];
  dueReminders: ReminderItemDTO[];
  customers?: CustomerDTO[];
  spokenReply: string;
  ttsAudioBase64: string | null;
  ttsMimeType: 'audio/mp3' | 'audio/wav' | null;
  ttsProvider: 'gcp_chirp3' | 'gemini_tts' | 'browser_fallback';
  memorySnapshot?: MemorySnapshotDTO;
}
