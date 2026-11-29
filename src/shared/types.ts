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
  whatsappUrl: string;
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
  whatsappUrl: string;
  upiLink: string;
}

export interface ClarificationDTO {
  pendingTurnId: string;
  question: string;
  quickChips: Array<{ label: string; value: string }>;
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
  undoExpiresAt: number | null;
  affectedTransaction: TransactionDTO | null;
  clarification: ClarificationDTO | null;
  reminders: ReminderItemDTO[];
  updatedStats: ShopStatsDTO;
  openReminderSheet: boolean;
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
}

export type DemoPresetId =
  | 'hinglish_udhaar'
  | 'kanglish_udhaar'
  | 'noisy_workshop'
  | 'spoken_correction';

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
  spokenReply: string;
  ttsAudioBase64: string | null;
  ttsMimeType: 'audio/mp3' | 'audio/wav' | null;
  ttsProvider: 'gcp_chirp3' | 'gemini_tts' | 'browser_fallback';
}

export interface PatchTransactionResponse {
  transaction: TransactionDTO;
  stats: ShopStatsDTO;
  transactions: TransactionDTO[];
  dueReminders: ReminderItemDTO[];
}
