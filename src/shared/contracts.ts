// src/shared/contracts.ts
import { z } from 'zod';

export const UlidSchema = z.string().length(26).regex(/^[0-9A-HJKMNP-TV-Z]{26}$/);
export const IstDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const IndianPhoneSchema = z.string().regex(/^\+91[6-9]\d{9}$/);
export const LocaleSchema = z.enum(['hi-IN', 'en-IN', 'kn-IN', 'ta-IN', 'mr-IN', 'gu-IN']);
export type SupportedLocale = z.infer<typeof LocaleSchema>;

export const PaymentModeSchema = z.enum(['CASH', 'UPI', 'UDHAAR', 'ADVANCE_ADJUSTED']);
export const GstRateBpsSchema = z.union([
  z.literal(0),
  z.literal(500),
  z.literal(1200),
  z.literal(1800),
  z.literal(2800),
]);

export const TradeCategorySchema = z.enum([
  'MECHANIC_GARAGE',
  'TAILOR_BOUTIQUE',
  'ELECTRONICS_MOBILE_REPAIR',
  'DRY_CLEAN_OPTICAL_SERVICE',
  'KIRANA_GROCERY',
  'HARDWARE_ELECTRICAL',
  'MEDICAL_CHEMIST',
  'GARMENTS_FOOTWEAR',
  'WHOLESALE_TRADER',
  'GENERAL_RETAIL',
]);
export type TradeCategory = z.infer<typeof TradeCategorySchema>;

export const TRADE_VERTICAL_CONFIG: Record<
  TradeCategory,
  {
    label: string;
    primaryVerticalMode: 'SERVICE_JOB_CARDS' | 'RETAIL_STOCK';
    enableJobCards: boolean;
    enableInventory: boolean;
  }
> = {
  MECHANIC_GARAGE: {
    label: 'Mechanic / Garage',
    primaryVerticalMode: 'SERVICE_JOB_CARDS',
    enableJobCards: true,
    enableInventory: true,
  },
  TAILOR_BOUTIQUE: {
    label: 'Tailor / Boutique',
    primaryVerticalMode: 'SERVICE_JOB_CARDS',
    enableJobCards: true,
    enableInventory: false,
  },
  ELECTRONICS_MOBILE_REPAIR: {
    label: 'Mobile / Electronics Repair',
    primaryVerticalMode: 'SERVICE_JOB_CARDS',
    enableJobCards: true,
    enableInventory: true,
  },
  DRY_CLEAN_OPTICAL_SERVICE: {
    label: 'Dry Clean / Optical / Service',
    primaryVerticalMode: 'SERVICE_JOB_CARDS',
    enableJobCards: true,
    enableInventory: false,
  },
  KIRANA_GROCERY: {
    label: 'Kirana / Grocery',
    primaryVerticalMode: 'RETAIL_STOCK',
    enableJobCards: false,
    enableInventory: true,
  },
  HARDWARE_ELECTRICAL: {
    label: 'Hardware / Electrical',
    primaryVerticalMode: 'RETAIL_STOCK',
    enableJobCards: false,
    enableInventory: true,
  },
  MEDICAL_CHEMIST: {
    label: 'Medical / Chemist',
    primaryVerticalMode: 'RETAIL_STOCK',
    enableJobCards: false,
    enableInventory: true,
  },
  GARMENTS_FOOTWEAR: {
    label: 'Garments / Footwear',
    primaryVerticalMode: 'RETAIL_STOCK',
    enableJobCards: false,
    enableInventory: true,
  },
  WHOLESALE_TRADER: {
    label: 'Wholesale Trader',
    primaryVerticalMode: 'RETAIL_STOCK',
    enableJobCards: false,
    enableInventory: true,
  },
  GENERAL_RETAIL: {
    label: 'General Shop / Retail',
    primaryVerticalMode: 'RETAIL_STOCK',
    enableJobCards: false,
    enableInventory: true,
  },
};

export const VoiceIntentSchema = z.enum([
  'ONBOARD_SHOP',
  'LOG_SALE_OR_UDHAAR',
  'SETTLE_UDHAAR',
  'CREATE_JOB_CARD',
  'UPDATE_JOB_CARD',
  'COMPLETE_JOB_CARD',
  'SETTLE_JOB_CARD',
  'SNAP_BILL_EXTRACTION',
  'WALK_TALK_STOCK',
  'VERIFY_STOCK_IN',
  'QUERY_STOCK',
  'LOG_EXPENSE',
  'LOG_RETURN_REFUND',
  'RECONCILE_GALLA',
  'QUERY_SUMMARY',
  'LIST_DUE_REMINDERS',
  'CORRECT_LAST',
  'UNDO_LAST',
  'CLARIFY_NEEDED',
  'NOISE_RETRY',
]);
export type VoiceIntent = z.infer<typeof VoiceIntentSchema>;

// Standardized API Envelopes
export type ErrorCode =
  | 'AUTH_REQUIRED'
  | 'OTP_INVALID_OR_EXPIRED'
  | 'RATE_LIMITED'
  | 'TURNSTILE_FAILED'
  | 'QUOTA_REACHED'
  | 'VALIDATION_ERROR'
  | 'MEDIA_TOO_LARGE'
  | 'UNDO_WINDOW_EXPIRED'
  | 'ENTITY_NOT_FOUND'
  | 'UPSTREAM_AI_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export interface ApiSuccessEnvelope<T> {
  ok: true;
  requestId: string;
  serverTimeMs: number;
  deduplicated?: boolean;
  data: T;
}

export interface ApiErrorEnvelope {
  ok: false;
  requestId: string;
  error: {
    code: ErrorCode;
    message: string;
    localizedPrompt?: string;
    retryAfterSeconds?: number;
  };
}

// Auth & Onboarding Schemas
export const GuestStartReqSchema = z.object({
  turnstileToken: z.string().min(4),
  preferredLocale: LocaleSchema.default('hi-IN'),
});

export const SendOtpReqSchema = z.object({
  phoneE164: IndianPhoneSchema,
  channel: z.enum(['WHATSAPP', 'SMS_DLT']).default('WHATSAPP'),
  turnstileToken: z.string().min(4),
});

export const VerifyOtpReqSchema = z.object({
  phoneE164: IndianPhoneSchema,
  otpCode: z.string().regex(/^\d{4}$/),
});

export const DPDP_NOTICE_VERSION = 'DPDP-V1.0-2026-12' as const;

export interface DpdpNoticeCopy {
  title: string;
  bullets: [string, string, string];
  acceptButton: string;
}

export const DPDP_LOCALIZED_NOTICES: Record<SupportedLocale, DpdpNoticeCopy> = {
  'hi-IN': {
    title: 'आपका डेटा, आपका पूरा कंट्रोल (DPDP 2026)',
    bullets: [
      'माइक सिर्फ बोलने पर चालू होता है — काम पूरा होते ही कच्ची आवाज़ तुरंत डिलीट हो जाती है।',
      'कैमरा सिर्फ आपकी कच्ची पर्ची, बिल या जॉब फोटो पढ़ने और सेव करने के लिए चलता है।',
      'आप सेटिंग्स से 1-टैप में अपना पूरा डेटा डाउनलोड कर सकते हैं या हमेशा के लिए डिलीट कर सकते हैं।',
    ],
    acceptButton: 'समझ गया — शुरू करें',
  },
  'en-IN': {
    title: 'Your Data, Your Control (India DPDP Act)',
    bullets: [
      'Push-to-talk audio is processed ephemerally and deleted immediately from memory — never stored on disk.',
      'Camera is used strictly to read and attach your snapped paper bills, supplier invoices, and job photos.',
      'You can download a complete copy or permanently erase your entire shop account anytime in 1 tap.',
    ],
    acceptButton: 'I Understand — Start',
  },
  'kn-IN': {
    title: 'ನಿಮ್ಮ ಡೇಟಾ, ನಿಮ್ಮ ನಿಯಂತ್ರಣ (DPDP 2026)',
    bullets: [
      'ಮೈಕ್ ನೀವು ಒತ್ತಿದಾಗ ಮಾತ್ರ ಕೆಲಸ ಮಾಡುತ್ತದೆ — ಕೆಲಸ ಮುಗಿದ ತಕ್ಷಣ ಕಚ್ಚಾ ಧ್ವನಿ ತಕ್ಷಣ ಅಳಿಸಲ್ಪಡುತ್ತದೆ.',
      'ಕ್ಯಾಮೆರಾ ಕೇವಲ ನಿಮ್ಮ ಪರ್ಚಿ, ಬಿಲ್ ಮತ್ತು ಜಾಬ್ ಫೋಟೋ ಓದಲು ಮಾತ್ರ ಬಳಸಲಾಗುತ್ತದೆ.',
      'ನೀವು ಸೆಟ್ಟಿಂಗ್ಸ್‌ನಲ್ಲಿ 1-ಟ್ಯಾಪ್‌ನಿಂದ ಪೂರ್ಣ ಡೇಟಾ ಡೌನ್‌ಲೋಡ್ ಅಥವಾ ಶಾಶ್ವತವಾಗಿ ಅಳಿಸಬಹುದು.',
    ],
    acceptButton: 'ಅರ್ಥವಾಯಿತು — ಪ್ರಾರಂಭಿಸಿ',
  },
  'ta-IN': {
    title: 'உங்கள் தரவு, உங்கள் கட்டுப்பாடு (DPDP 2026)',
    bullets: [
      'நீங்கள் அழுத்தும்போது மட்டுமே மைக் இயங்கும் — பதிவு முடிந்ததும் குரல் ஒலி உடனே அழிக்கப்படும்.',
      'கேமரா உங்கள் பில், சப்ளையர் ரசீது மற்றும் ஜாப் கார்டு படங்களைப் படிக்க மட்டுமே பயன்படும்.',
      'செட்டிங்ஸில் 1-டேப்பில் உங்கள் முழு தரவையும் பதிவிறக்கலாம் அல்லது நிரந்தரமாக அழிக்கலாம்.',
    ],
    acceptButton: 'புரிந்தது — தொடங்குங்கள்',
  },
  'mr-IN': {
    title: 'तुमचा डेटा, तुमचे पूर्ण नियंत्रण (DPDP 2026)',
    bullets: [
      'माइक फक्त बोलतानाच चालू होतो — काम होताच आवाज तात्काळ डिलीट केला जातो.',
      'कॅमेरा फक्त कच्ची पावती, बिल किंवा जॉब फोटो वाचण्यासाठी आणि जोडण्यासाठी वापरला जातो.',
      'तुम्ही सेटिंग्जमधून १-टॅपमध्ये सर्व डेटा डाउनलोड किंवा कायमचा डिलीट करू शकता.',
    ],
    acceptButton: 'समजले — सुरू करा',
  },
  'gu-IN': {
    title: 'તમારો ડેટા, તમારો પૂરો કંટ્રોલ (DPDP 2026)',
    bullets: [
      'માઇક ફક્ત દબાવો ત્યારે જ ચાલે છે — કામ પૂરું થતાં જ અવાજ તરત જ ડિલીટ થઈ જાય છે.',
      'કેમેરા ફક્ત તમારી કાચી ચિઠ્ઠી, બિલ કે જોબ ફોટો વાંચવા માટે જ વપરાય છે.',
      'તમે સેટિંગ્સમાંથી ૧-ટેપમાં બધો ડેટા ડાઉનલોડ અથવા કાયમ માટે ડિલીટ કરી શકો છો.',
    ],
    acceptButton: 'સમજાઈ ગયું — શરૂ કરો',
  },
};

export function getCanonicalDpdpNoticeString(locale: SupportedLocale): string {
  const copy = DPDP_LOCALIZED_NOTICES[locale];
  return `${DPDP_NOTICE_VERSION}|${locale}|${copy.title}|${copy.bullets.join('|')}`;
}

export const DpdpConsentReqSchema = z.object({
  noticeVersion: z.literal(DPDP_NOTICE_VERSION),
  noticeLocale: LocaleSchema,
  noticeTextSha256: z.string().length(64),
  micEphemeralConsented: z.literal(true),
  cameraOcrConsented: z.literal(true),
  dataRightsAcknowledged: z.literal(true),
});

export const UpdateShopSetupReqSchema = z.object({
  shopName: z.string().trim().min(2).max(80).optional(),
  ownerName: z.string().trim().max(60).nullable().optional(),
  tradeCategory: TradeCategorySchema.optional(),
  preferredLocale: LocaleSchema.optional(),
  cityLocality: z.string().trim().max(60).nullable().optional(),
  stateCode: z.string().regex(/^\d{2}$/).nullable().optional(),
  upiVpa: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/)
    .nullable()
    .optional(),
  upiPayeeName: z.string().trim().max(80).nullable().optional(),
  gstEnabled: z.boolean().optional(),
  gstin: z
    .string()
    .toUpperCase()
    .regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/)
    .nullable()
    .optional(),
  defaultGstRateBps: GstRateBpsSchema.optional(),
  enableJobCards: z.boolean().optional(),
  enableInventory: z.boolean().optional(),
  onboardingStep: z.enum(['CONSENT', 'SPOKEN_SETUP', 'UPI_SETUP', 'FIRST_MAGIC', 'COMPLETED']).optional(),
});

export const VoiceScreenContextSchema = z.enum([
  'ONBOARDING',
  'HOME',
  'KHATA',
  'JOB_CARDS',
  'PARTY_DETAIL',
  'INVENTORY',
  'GALLA',
  'ANALYTICS',
]);
export type VoiceScreenContext = z.infer<typeof VoiceScreenContextSchema>;

// Voice Turn Metadata & Response Contracts
export const VoiceTurnMetaSchema = z.object({
  idempotencyKey: UlidSchema,
  businessDateIst: IstDateSchema,
  clientRecordedAtMs: z.number().int().positive(),
  audioDurationMs: z.number().int().min(400).max(45000),
  audioSnrDb: z.number().min(-20).max(80),
  activeScreenContext: VoiceScreenContextSchema,
  focusedPartyId: UlidSchema.nullable().optional(),
  focusedJobCardId: UlidSchema.nullable().optional(),
  pendingClarificationTurnId: UlidSchema.nullable().optional(),
  offlineReplayed: z.boolean().default(false),
  deferTts: z.boolean().optional(),
});

export const SynthesizeTtsReqSchema = z.object({
  text: z.string().trim().min(1).max(300),
  locale: LocaleSchema.default('hi-IN'),
});

export const ClarifyReplyReqSchema = z.object({
  idempotencyKey: UlidSchema,
  pendingTurnId: UlidSchema,
  chosenField: z.string().min(1).max(64),
  value: z.string().min(1).max(160),
  businessDateIst: IstDateSchema,
  deferTts: z.boolean().default(false),
});

export interface ClarificationChip {
  chipId: string;
  label: string;
  patchPayload: Record<string, unknown>;
  semanticTone: 'EMERALD' | 'AMBER' | 'NEUTRAL';
}

export interface ClarificationDraftPreview {
  partyId: string | null;
  partyName: string | null;
  totalAmountPaise: number;
  itemsSummary: string;
  txType: 'SALE_BILL' | 'UDHAAR_GIVEN' | 'UDHAAR_RECEIVED';
  businessDateIst: string;
  paymentMode: 'CASH' | 'UPI' | 'UDHAAR' | null;
}

export interface TtsResponsePayload {
  mode: 'INLINE_AUDIO_B64' | 'CLIENT_SPEECH_SYNTHESIS' | 'SUPPRESSED_OFFLINE_REPLAY';
  provider: 'gcp-chirp3-hd' | 'sarvam-bulbul-v2' | 'gemini-tts' | 'client-webspeech';
  locale: SupportedLocale;
  spokenText: string;
  mimeType?: 'audio/mpeg' | 'audio/wav';
  audioBase64?: string;
}

export interface OptimisticQuickSwitchOption {
  id: string;
  label: string;
  isSelected: boolean;
  tone: 'EMERALD' | 'AMBER' | 'CYAN';
  patchKind: 'PAYMENT_MODE' | 'TOTAL_AMOUNT' | 'DOC_ROLE';
  patchValue: string;
}

export interface OptimisticQuickSwitchDto {
  entityType: 'TRANSACTION' | 'EXPENSE' | 'STOCK_STAGING' | 'JOB_CARD';
  entityId: string;
  assumedReason: string;
  expiresAtMs: number;
  options: OptimisticQuickSwitchOption[];
}

export interface VoiceTurnResponseDto {
  voiceTurnId: string;
  replacesPendingTurnId?: string;
  intent: string;
  gateOutcome: 'COMMITTED' | 'STAGED_FOR_VERIFY' | 'CLARIFICATION_ASKED' | 'NOISE_RETRY' | 'QUERY_ANSWERED';
  transcript: string;
  confidence: number;
  tts: TtsResponsePayload;
  clarificationQuestion?: string;
  clarificationChips?: ClarificationChip[];
  clarificationDraftPreview?: ClarificationDraftPreview;
  committedTransaction?: TransactionCardDto;
  updatedJobCard?: JobCardDto;
  stagedStockIn?: StockStagingDto;
  reconciledGalla?: GallaSummaryDto;
  createdExpense?: ExpenseDto;
  updatedShopProfile?: ShopProfileDto;
  dueReminders?: PartySummaryDto[];
  stockQueryItems?: InventoryItemDto[];
  updatedInventoryItems?: InventoryItemDto[];
  undoToken?: {
    entityType: 'TRANSACTION' | 'JOB_CARD' | 'EXPENSE';
    entityId: string;
    expiresAtMs: number;
  };
  quickSwitch?: OptimisticQuickSwitchDto;
  whatsappReadyAction?: {
    buttonLabel: string;
    recipientPhoneE164?: string;
    messageBody: string;
    upiUri?: string;
  };
  analyticsHighlightCard?: {
    focus: AnalyticsFocus;
    range: AnalyticsRange;
    title: string;
    metricPrimary: string;
    metricSecondary?: string;
    deepLinkTab: 'GALLA_INSIGHTS';
    reorderWhatsappAction?: {
      buttonLabel: string;
      messageBody: string;
      supplierPhoneE164?: string | null;
    };
  };
}

// Transaction, Job Card, Party, Inventory & Snap Contracts
export const PaymentLegInputSchema = z.object({
  paymentMode: z.enum(['CASH', 'UPI', 'UDHAAR']),
  amountPaise: z.number().int().positive(),
  dueDateIst: IstDateSchema.nullable().optional(),
});

export const LineItemInputSchema = z.object({
  inventoryItemId: UlidSchema.nullable().optional(),
  itemName: z.string().trim().min(1).max(120),
  qtyMilli: z.number().int().positive(),
  unitLabel: z.string().trim().min(1).max(16).default('pcs'),
  unitPricePaise: z.number().int().min(0),
  gstRateBps: GstRateBpsSchema.default(0),
  itemKind: z.enum(['PRODUCT', 'SPARE_PART', 'LABOR_CHARGE']).default('PRODUCT'),
});

export const ManualTransactionReqSchema = z.object({
  idempotencyKey: UlidSchema,
  txType: z.enum(['SALE_BILL', 'UDHAAR_GIVEN', 'UDHAAR_RECEIVED', 'SUPPLIER_PURCHASE', 'SUPPLIER_PAID']),
  businessDateIst: IstDateSchema,
  partyId: UlidSchema.nullable().optional(),
  newPartyName: z.string().trim().max(80).nullable().optional(),
  newPartyTag: z.string().trim().max(40).nullable().optional(),
  items: z.array(LineItemInputSchema).max(50).default([]),
  totalAmountPaise: z.number().int().positive(),
  paymentLegs: z.array(PaymentLegInputSchema).min(1).max(3),
  isGstInvoice: z.boolean().default(false),
  notes: z.string().max(240).optional(),
});

export const PatchTransactionReqSchema = z.object({
  totalAmountPaise: z.number().int().positive().optional(),
  paymentLegs: z.array(PaymentLegInputSchema).min(1).max(3).optional(),
  partyId: UlidSchema.nullable().optional(),
  dueDateIst: IstDateSchema.nullable().optional(),
  notes: z.string().max(240).nullable().optional(),
});

export const UndoReqSchema = z.object({
  reason: z.string().max(120).optional(),
  forceWindowOverride: z.boolean().optional(),
});

export const UpsertPartyReqSchema = z.object({
  partyType: z.enum(['CUSTOMER', 'SUPPLIER', 'BOTH']).default('CUSTOMER'),
  displayName: z.string().trim().min(1).max(80),
  disambiguatorTag: z.string().trim().max(40).nullable().optional(),
  phoneE164: IndianPhoneSchema.nullable().optional(),
  preferredLocale: LocaleSchema.nullable().optional(),
  gstin: z
    .string()
    .toUpperCase()
    .regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/)
    .nullable()
    .optional(),
});

export const PatchPartyReqSchema = z.object({
  partyType: z.enum(['CUSTOMER', 'SUPPLIER', 'BOTH']).optional(),
  displayName: z.string().trim().min(1).max(80).optional(),
  disambiguatorTag: z.string().trim().max(40).nullable().optional(),
  phoneE164: IndianPhoneSchema.nullable().optional(),
  preferredLocale: LocaleSchema.nullable().optional(),
  gstin: z
    .string()
    .toUpperCase()
    .regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/)
    .nullable()
    .optional(),
});

export const CreateJobCardReqSchema = z.object({
  idempotencyKey: UlidSchema,
  partyId: UlidSchema.nullable().optional(),
  customerName: z.string().trim().min(1).max(80),
  customerTag: z.string().trim().max(40).nullable().optional(),
  customerPhoneE164: IndianPhoneSchema.nullable().optional(),
  subjectDescription: z.string().trim().min(1).max(120),
  workInstructions: z.string().trim().min(1).max(240),
  promisedDateIst: IstDateSchema.nullable().optional(),
  promisedLabel: z.string().trim().max(60).nullable().optional(),
  initialEstimatePaise: z.number().int().min(0).default(0),
  advancePaidPaise: z.number().int().min(0).default(0),
  advancePaymentMode: z.enum(['CASH', 'UPI']).nullable().optional(),
  businessDateIst: IstDateSchema,
});

export const AddJobItemReqSchema = z.object({
  idempotencyKey: UlidSchema,
  itemKind: z.enum(['SPARE_PART', 'LABOR_CHARGE']).default('SPARE_PART'),
  inventoryItemId: UlidSchema.nullable().optional(),
  description: z.string().trim().min(1).max(120),
  qtyMilli: z.number().int().positive().default(1000),
  unitLabel: z.string().trim().min(1).max(16).default('pcs'),
  unitPricePaise: z.number().int().min(0),
  businessDateIst: IstDateSchema,
});

export const SettleJobCardReqSchema = z.object({
  idempotencyKey: UlidSchema,
  businessDateIst: IstDateSchema,
  paymentLegs: z.array(PaymentLegInputSchema).min(1).max(3),
});

export const SnapAnalyzeMetaSchema = z.object({
  idempotencyKey: UlidSchema,
  businessDateIst: IstDateSchema,
  documentRoleHint: z.enum(['AUTO', 'CUSTOMER_KACCHA_BILL', 'SUPPLIER_STOCK_IN']).default('AUTO'),
  focusedPartyId: UlidSchema.nullable().optional(),
  offlineReplayed: z.boolean().default(false),
});

export const CommitSnapBillReqSchema = z.object({
  idempotencyKey: UlidSchema,
  snapDraftId: UlidSchema,
  documentRole: z.enum(['CUSTOMER_KACCHA_BILL', 'SUPPLIER_STOCK_IN']),
  partyId: UlidSchema.nullable().optional(),
  newPartyName: z.string().trim().max(80).nullable().optional(),
  businessDateIst: IstDateSchema,
  items: z.array(LineItemInputSchema).min(1).max(60),
  chosenTotalSource: z.enum(['EXACT_MATCH', 'USED_COMPUTED', 'USED_HANDWRITTEN', 'MANUAL_OVERRIDE']),
  finalTotalPaise: z.number().int().positive(),
  paymentLegs: z.array(PaymentLegInputSchema).min(1).max(3),
  proofPhotoR2Key: z.string().max(255).nullable().optional(),
  handwrittenTotalPaise: z.number().int().nullable().optional(),
  mathMismatchPaise: z.number().int().default(0),
});

export const ApproveStockInReqSchema = z.object({
  idempotencyKey: UlidSchema,
  supplierPartyId: UlidSchema.nullable().optional(),
  supplierName: z.string().trim().max(80).optional(),
  businessDateIst: IstDateSchema.optional(),
  lines: z
    .array(
      z.object({
        inventoryItemId: UlidSchema.nullable().optional(),
        itemName: z.string().trim().min(1).max(120),
        qtyMilli: z.number().int().positive(),
        unitLabel: z.string().default('pcs'),
        purchaseUnitPricePaise: z.number().int().min(0),
        sellingUnitPricePaise: z.number().int().min(0).optional(),
      })
    )
    .min(1),
  paymentMode: z.enum(['CASH', 'UPI', 'UDHAAR']),
  finalTotalPaise: z.number().int().positive(),
});

export const MergeSkuReqSchema = z.object({
  sourceItemId: UlidSchema,
  targetItemId: UlidSchema,
  businessDateIst: IstDateSchema,
});

export const CreateExpenseReqSchema = z.object({
  idempotencyKey: UlidSchema,
  category: z.enum(['TEA_SNACKS', 'TRANSPORT_FREIGHT', 'UTILITIES_RENT', 'STAFF_WAGES', 'SUPPLIES_MISC']),
  description: z.string().trim().min(1).max(120),
  amountPaise: z.number().int().positive(),
  paymentMode: z.enum(['CASH', 'UPI']).default('UPI'),
  businessDateIst: IstDateSchema,
});

export const PatchExpenseReqSchema = z.object({
  paymentMode: z.enum(['CASH', 'UPI']),
});

export const ReconcileGallaReqSchema = z.object({
  businessDateIst: IstDateSchema,
  checkKind: z.enum(['OPENING_CASH', 'CLOSING_COUNT']).default('CLOSING_COUNT'),
  amountPaise: z.number().int().min(0),
  closingNote: z.string().max(200).optional(),
});

// Client DTO Interfaces
export interface ShopProfileDto {
  id: string;
  shopName: string;
  ownerName: string | null;
  tradeCategory: TradeCategory;
  primaryVerticalMode: 'SERVICE_JOB_CARDS' | 'RETAIL_STOCK';
  enableJobCards: boolean;
  enableInventory: boolean;
  preferredLocale: SupportedLocale;
  cityLocality: string | null;
  stateCode: string | null;
  isGuest: boolean;
  phoneE164: string | null;
  upiVpa: string | null;
  upiPayeeName: string | null;
  gstEnabled: boolean;
  gstin: string | null;
  defaultGstRateBps: 0 | 500 | 1200 | 1800 | 2800;
  onboardingStep: 'CONSENT' | 'SPOKEN_SETUP' | 'UPI_SETUP' | 'FIRST_MAGIC' | 'COMPLETED';
}

export interface PartySummaryDto {
  id: string;
  partyType: 'CUSTOMER' | 'SUPPLIER' | 'BOTH';
  displayName: string;
  disambiguatorTag: string | null;
  fullLabel: string;
  normalizedName: string;
  phoneE164: string | null;
  preferredLocale: SupportedLocale | null;
  gstin: string | null;
  receivablePaise: number;
  payablePaise: number;
  nextDueDateIst: string | null;
  lastReminderSentAtMs: number | null;
  lastActivityAtMs: number;
}

export interface TransactionItemDto {
  id: string;
  lineIndex: number;
  inventoryItemId: string | null;
  itemName: string;
  qtyMilli: number;
  unitLabel: string;
  unitPricePaise: number;
  gstRateBps: number;
  taxableAmountPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  lineTotalPaise: number;
  itemKind?: 'PRODUCT' | 'SPARE_PART' | 'LABOR_CHARGE';
  unitCostSnapshotPaise?: number;
  costKnown?: boolean;
}

export interface TransactionCardDto {
  id: string;
  txType: string;
  invoiceNumber: string | null;
  partyId: string | null;
  partyName: string | null;
  sourceChannel: string;
  businessDateIst: string;
  isGstInvoice: boolean;
  subtotalPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalAmountPaise: number;
  cashPaidPaise: number;
  upiPaidPaise: number;
  advanceAdjustedPaise: number;
  udhaarBalancePaise: number;
  dueDateIst: string | null;
  proofPhotoUrl: string | null;
  itemsSummary: string;
  items?: TransactionItemDto[];
  status: 'COMMITTED' | 'UNDONE' | 'VOIDED';
  undoExpiresAtMs: number;
  createdAtMs: number;
}

export interface JobCardDto {
  id: string;
  jobCode: string;
  partyId: string;
  customerName: string;
  customerPhoneE164?: string | null;
  subjectDescription: string;
  workInstructions: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'READY' | 'DELIVERED' | 'CANCELLED';
  promisedDateIst: string | null;
  promisedLabel: string | null;
  initialEstimatePaise: number;
  effectiveTotalPaise: number;
  advancePaidPaise: number;
  balanceDuePaise: number;
  intakePhotoUrl: string | null;
  items: Array<{
    id: string;
    inventoryItemId?: string | null;
    description: string;
    qtyMilli: number;
    unitLabel: string;
    unitPricePaise: number;
    lineTotalPaise: number;
    itemKind: string;
  }>;
  updatedAtMs: number;
  createdAtMs: number;
}

export interface InventoryItemDto {
  id: string;
  canonicalName: string;
  normalizedKey: string;
  aliases: string[];
  unitLabel: string;
  sellingPricePaise: number;
  lastPurchasePricePaise: number;
  mrpPaise?: number | null;
  gstRateBps: number;
  trackQuantity: boolean;
  currentQtyMilli: number;
  lowStockThresholdMilli: number;
  preferredSupplierPartyId?: string | null;
  preferredSupplierName?: string | null;
  shelfPhotoUrl: string | null;
  usageFrequency: number;
}

export interface StockStagingLineDto {
  itemName: string;
  matchedInventoryItemId: string | null;
  qtyMilli: number;
  unitLabel: string;
  purchaseUnitPricePaise: number;
  lineTotalPaise: number;
}

export interface StockStagingDto {
  id: string;
  status: 'PENDING_VERIFY' | 'APPROVED' | 'DISCARDED';
  supplierPartyId: string | null;
  supplierNameRaw: string | null;
  billDateIst: string;
  billPhotoUrl: string;
  computedSubtotalPaise: number;
  extractedTaxPaise: number;
  computedTotalPaise: number;
  printedOrWrittenTotalPaise: number | null;
  mathMismatchPaise: number;
  suggestedPaymentMode: 'CASH' | 'UPI' | 'UDHAAR';
  lines: StockStagingLineDto[];
  createdAtMs: number;
}

export interface ExpenseDto {
  id: string;
  category: 'TEA_SNACKS' | 'TRANSPORT_FREIGHT' | 'UTILITIES_RENT' | 'STAFF_WAGES' | 'SUPPLIES_MISC';
  description: string;
  amountPaise: number;
  paymentMode: 'CASH' | 'UPI';
  businessDateIst: string;
  status: 'COMMITTED' | 'UNDONE';
  undoExpiresAtMs: number;
  createdAtMs: number;
}

export interface GallaSummaryDto {
  businessDateIst: string;
  openingCashPaise: number;
  cashSalesInPaise: number;
  cashUdhaarCollectedPaise: number;
  cashJobAdvancesInPaise: number;
  cashExpensesOutPaise: number;
  cashSupplierPaidOutPaise: number;
  expectedClosingCashPaise: number;
  actualCountedCashPaise: number | null;
  variancePaise: number | null;
  reconciliationStatus: 'OPEN' | 'MATCHED' | 'MISMATCH_SHORT' | 'MISMATCH_EXCESS';
  upiTotalInPaise: number;
  newUdhaarGivenPaise: number;
  isLateNightCarryover?: boolean;
}

export interface UsageQuotaDto {
  yearMonth: string;
  tierCode: 'GUEST_TRIAL' | 'FREE_V1';
  voiceTurnsUsed: number;
  voiceTurnsLimit: number;
  snapScansUsed: number;
  snapScansLimit: number;
  ttsCharsUsed?: number;
}

export interface AiUsageSummaryDto {
  quota: UsageQuotaDto;
  voiceTurnsTotal: number;
  avgAiLatencyMs: number | null;
  asrEscalationsCount: number;
  lastPrimaryModel: string | null;
  lastTtsProvider: string | null;
}

export interface BootstrapDto {
  shop: ShopProfileDto;
  quota: UsageQuotaDto;
  parties: PartySummaryDto[];
  todayTransactions: TransactionCardDto[];
  todayExpenses: ExpenseDto[];
  openJobCards: JobCardDto[];
  inventoryItems: InventoryItemDto[];
  pendingStaging: StockStagingDto[];
  todayGalla: GallaSummaryDto;
  totalReceivablePaise: number;
  lowStockCount: number;
}

export interface SnapAnalyzeResponseDto {
  snapDraftId: string;
  documentRole: 'CUSTOMER_KACCHA_BILL' | 'SUPPLIER_STOCK_IN';
  legibility: 'CLEAR' | 'PARTIAL' | 'ILLEGIBLE';
  detectedLocale: SupportedLocale;
  proofPhotoR2Key: string;
  proofPhotoUrl: string;
  voiceContextTranscript: string | null;
  partyId: string | null;
  partyNameExtracted: string | null;
  invoiceNumberExtracted: string | null;
  billDateIst: string;
  paymentStatusHint: 'CASH' | 'UPI' | 'UDHAAR' | 'UNKNOWN';
  items: Array<{
    inventoryItemId: string | null;
    rawText: string;
    normalizedName: string;
    qtyMilli: number;
    unitLabel: string;
    unitPricePaise: number;
    writtenLineTotalPaise: number | null;
    computedLineTotalPaise: number;
    confidence: number;
  }>;
  computedSubtotalPaise: number;
  taxPaise: number;
  computedGrandTotalPaise: number;
  writtenGrandTotalPaise: number | null;
  mathMismatchPaise: number;
  hasLineLevelMismatch: boolean;
  hasGrandTotalMismatch: boolean;
  stagingRecord?: StockStagingDto;
  autoCommitted?: boolean;
  committedTransaction?: TransactionCardDto;
  undoToken?: VoiceTurnResponseDto['undoToken'];
  quickSwitch?: OptimisticQuickSwitchDto;
  tts: TtsResponsePayload;
}

export interface CaExportPackDto {
  shopName: string;
  gstin: string | null;
  fromIst: string;
  toIst: string;
  salesRegister: TransactionCardDto[];
  purchaseRegister: TransactionCardDto[];
  expenses: ExpenseDto[];
  partyUdhaar: PartySummaryDto[];
}

// Store Analytics Contracts (Delta 5 / Delta 6)
export const AnalyticsRangeSchema = z.enum(['TODAY', '7D', '30D', 'MONTH']);
export type AnalyticsRange = z.infer<typeof AnalyticsRangeSchema>;

export const AnalyticsFocusSchema = z.enum([
  'TOP_SELLERS',
  'PROFIT_MUNAFA',
  'REORDER_NEEDED',
  'SLOW_DEAD_STOCK',
  'SALES_TREND',
  'JOB_PERFORMANCE',
  'AGING_UDHAAR',
]);
export type AnalyticsFocus = z.infer<typeof AnalyticsFocusSchema>;

export const ItemAnalyticsLensSchema = z.enum([
  'FAST_QTY',
  'FAST_REVENUE',
  'BEST_MARGIN',
  'SLOW_DEAD',
]);
export type ItemAnalyticsLens = z.infer<typeof ItemAnalyticsLensSchema>;

export const QuickSetItemCostReqSchema = z.object({
  purchaseUnitPricePaise: z.number().int().positive(),
  sellingUnitPricePaise: z.number().int().positive().optional(),
});

export const CreateInventoryItemReqSchema = z.object({
  canonicalName: z.string().trim().min(1).max(120),
  unitLabel: z.string().trim().min(1).max(16).default('pcs'),
  sellingPricePaise: z.number().int().min(0).default(0),
  lastPurchasePricePaise: z.number().int().min(0).default(0),
  mrpPaise: z.number().int().min(0).nullable().optional(),
  gstRateBps: GstRateBpsSchema.default(0),
  trackQuantity: z.boolean().default(true),
  currentQtyMilli: z.number().int().min(-100_000_000).max(1_000_000_000).default(0),
  lowStockThresholdMilli: z.number().int().min(0).max(100_000_000).default(3000),
  preferredSupplierPartyId: UlidSchema.nullable().optional(),
  supplierName: z.string().trim().max(80).nullable().optional(),
  aliases: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
});

export const UpdateInventoryItemReqSchema = z.object({
  canonicalName: z.string().trim().min(1).max(120).optional(),
  unitLabel: z.string().trim().min(1).max(16).optional(),
  sellingPricePaise: z.number().int().min(0).optional(),
  lastPurchasePricePaise: z.number().int().min(0).optional(),
  mrpPaise: z.number().int().min(0).nullable().optional(),
  gstRateBps: GstRateBpsSchema.optional(),
  trackQuantity: z.boolean().optional(),
  currentQtyMilli: z.number().int().min(-100_000_000).max(1_000_000_000).optional(),
  lowStockThresholdMilli: z.number().int().min(0).max(100_000_000).optional(),
  preferredSupplierPartyId: UlidSchema.nullable().optional(),
  supplierName: z.string().trim().max(80).nullable().optional(),
  aliases: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
});

export interface InventoryMovementDto {
  id: string;
  movementType: string;
  deltaQtyMilli: number;
  qtyAfterMilli: number;
  unitCostOrPricePaise: number | null;
  referenceType: string | null;
  businessDateIst: string;
  createdAtMs: number;
}

export interface StoreAnalyticsOverviewDto {
  range: AnalyticsRange;
  fromDateIst: string;
  toDateIst: string;
  salesSummary: {
    grossSalesPaise: number;
    prevPeriodGrossSalesPaise: number;
    growthPctPoints: number | null;
    billCount: number;
    cashInPaise: number;
    upiInPaise: number;
    newUdhaarPaise: number;
    udhaarRecoveredPaise: number;
    expensesPaise: number;
    netCashSurplusPaise: number;
    netTaxPaise?: number;
  };
  marginSummary: {
    verifiedGrossProfitPaise: number;
    verifiedMarginBps: number;
    costedRevenuePaise: number;
    uncostedRevenuePaise: number;
    coveragePct: number;
    topUncostedItems: Array<{
      inventoryItemId: string;
      canonicalName: string;
      unitLabel: string;
      sellingPricePaise: number;
      periodRevenuePaise: number;
    }>;
  };
  stockHealthSnapshot: {
    fastMoversAtRiskCount: number;
    lowOrOutCount: number;
    deadStockItemCount: number;
    deadStockCapitalPaise: number;
  };
  serviceJobSummary: {
    jobsOpened: number;
    jobsDelivered: number;
    onTimeDeliveryPct: number | null;
    laborRevenuePaise: number;
    partsRevenuePaise: number;
    unclaimedReadyCount: number;
    unclaimedReadyBalancePaise: number;
  } | null;
  rushBuckets: {
    morningBills: number;
    afternoonBills: number;
    eveningBills: number;
    peakWindowLabel: 'SUBAH' | 'DOPAHAR' | 'SHAAM';
  };
  dailyTrend: Array<{
    dateIst: string;
    shortLabel: string;
    grossSalesPaise: number;
    realizedCashUpiPaise: number;
    udhaarPaise: number;
  }>;
}

export interface ItemVelocityMetricDto {
  itemKey: string;
  inventoryItemId: string | null;
  displayName: string;
  itemKind: 'PRODUCT' | 'SPARE_PART' | 'LABOR_CHARGE';
  unitLabel: string;
  qtySoldMilli: number;
  txOccurrences: number;
  revenuePaise: number;
  verifiedProfitPaise: number | null;
  marginBps: number | null;
  costKnown: boolean;
  currentQtyMilli: number | null;
  avgDailyVelocityMilli: number;
  daysOfCover: number | null;
  daysSinceLastSale: number | null;
  stuckCapitalPaise: number;
}

export interface ReorderDraftGroupDto {
  supplierPartyId: string | null;
  supplierName: string;
  supplierPhoneE164: string | null;
  estimatedOrderCostPaise: number;
  whatsappOrderMessage: string;
  items: Array<{
    inventoryItemId: string;
    canonicalName: string;
    unitLabel: string;
    currentQtyMilli: number;
    suggestedOrderQtyMilli: number;
    daysOfCover: number | null;
    lastPurchasePricePaise: number;
  }>;
}

export interface PartiesAgingAnalyticsDto {
  agingBuckets: {
    fresh0To7DaysPaise: number;
    aging8To30DaysPaise: number;
    stuckOver30DaysPaise: number;
    stuckPartiesCount: number;
  };
  oldestOverdueParties: Array<{
    partyId: string;
    fullLabel: string;
    phoneE164: string | null;
    receivablePaise: number;
    oldestUnpaidDays: number;
    whatsappReminderBody: string;
  }>;
  topCustomersBySales: Array<{
    partyId: string;
    fullLabel: string;
    periodSalesPaise: number;
    paidOnTimePct: number;
    currentReceivablePaise: number;
  }>;
  payableSummary?: {
    totalPayablePaise: number;
    suppliersCount: number;
    suppliers: Array<{
      partyId: string;
      fullLabel: string;
      phoneE164: string | null;
      payablePaise: number;
    }>;
  };
}
