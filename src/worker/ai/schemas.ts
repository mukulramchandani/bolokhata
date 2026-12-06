// src/worker/ai/schemas.ts
import { z } from 'zod';
import { LocaleSchema } from '@shared/contracts';

export const VOICE_EXTRACTION_JSON_SCHEMA = {
  type: 'OBJECT',
  required: [
    'detected_locale',
    'acoustic_quality',
    'raw_transcript',
    'intent',
    'intent_confidence',
    'amount_confidence',
    'party_confidence',
    'payment_mode_confidence',
    'spoken_confirmation_draft',
  ],
  properties: {
    detected_locale: { type: 'STRING', enum: ['hi-IN', 'en-IN', 'kn-IN', 'ta-IN', 'mr-IN', 'gu-IN'] },
    acoustic_quality: { type: 'STRING', enum: ['CLEAN', 'MODERATE_NOISE', 'NOISY', 'UNINTELLIGIBLE'] },
    raw_transcript: { type: 'STRING' },
    intent: {
      type: 'STRING',
      enum: [
        'ONBOARD_SHOP',
        'LOG_SALE_OR_UDHAAR',
        'SETTLE_UDHAAR',
        'CREATE_JOB_CARD',
        'UPDATE_JOB_CARD',
        'COMPLETE_JOB_CARD',
        'SETTLE_JOB_CARD',
        'WALK_TALK_STOCK',
        'VERIFY_STOCK_IN',
        'QUERY_STOCK',
        'LOG_EXPENSE',
        'LOG_RETURN_REFUND',
        'RECONCILE_GALLA',
        'QUERY_SUMMARY',
        'QUERY_STORE_ANALYTICS',
        'LIST_DUE_REMINDERS',
        'CORRECT_LAST',
        'UNDO_LAST',
        'CLARIFY_NEEDED',
        'NOISE_RETRY',
      ],
    },
    intent_confidence: { type: 'NUMBER' },
    amount_confidence: { type: 'NUMBER' },
    party_confidence: { type: 'NUMBER' },
    payment_mode_confidence: { type: 'NUMBER' },
    onboarding: {
      type: 'OBJECT',
      nullable: true,
      properties: {
        shop_name: { type: 'STRING' },
        trade_category: { type: 'STRING' },
        city_locality: { type: 'STRING', nullable: true },
      },
    },
    party_ref: {
      type: 'OBJECT',
      nullable: true,
      properties: {
        matched_party_id: { type: 'STRING', nullable: true },
        spoken_name: { type: 'STRING' },
        spoken_tag: { type: 'STRING', nullable: true },
        role: { type: 'STRING', enum: ['CUSTOMER', 'SUPPLIER'] },
      },
    },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        required: ['name', 'qty', 'unit'],
        properties: {
          matched_sku_id: { type: 'STRING', nullable: true },
          name: { type: 'STRING' },
          qty: { type: 'NUMBER' },
          unit: { type: 'STRING' },
          unit_price_inr: { type: 'NUMBER', nullable: true },
          line_total_inr: { type: 'NUMBER', nullable: true },
          item_kind: { type: 'STRING', enum: ['PRODUCT', 'SPARE_PART', 'LABOR_CHARGE'] },
        },
      },
    },
    explicit_total_inr: { type: 'NUMBER', nullable: true },
    payment_splits: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        required: ['mode'],
        properties: {
          mode: { type: 'STRING', enum: ['CASH', 'UPI', 'UDHAAR'] },
          amount_inr: { type: 'NUMBER', nullable: true },
          is_remainder: { type: 'BOOLEAN' },
          due_date_ist: { type: 'STRING', nullable: true },
        },
      },
    },
    job_card: {
      type: 'OBJECT',
      nullable: true,
      properties: {
        matched_job_id: { type: 'STRING', nullable: true },
        subject_description: { type: 'STRING', nullable: true },
        work_instructions: { type: 'STRING', nullable: true },
        promised_date_ist: { type: 'STRING', nullable: true },
        promised_label: { type: 'STRING', nullable: true },
        estimate_inr: { type: 'NUMBER', nullable: true },
        advance_inr: { type: 'NUMBER', nullable: true },
        advance_mode: { type: 'STRING', enum: ['CASH', 'UPI'], nullable: true },
      },
    },
    expenses: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        required: ['category', 'description', 'amount_inr', 'payment_mode'],
        properties: {
          category: {
            type: 'STRING',
            enum: ['TEA_SNACKS', 'TRANSPORT_FREIGHT', 'UTILITIES_RENT', 'STAFF_WAGES', 'SUPPLIES_MISC'],
          },
          description: { type: 'STRING' },
          amount_inr: { type: 'NUMBER' },
          payment_mode: { type: 'STRING', enum: ['CASH', 'UPI'] },
        },
      },
    },
    galla: {
      type: 'OBJECT',
      nullable: true,
      properties: {
        check_kind: { type: 'STRING', enum: ['OPENING_CASH', 'CLOSING_COUNT'] },
        counted_cash_inr: { type: 'NUMBER' },
      },
    },
    analytics_query: {
      type: 'OBJECT',
      nullable: true,
      properties: {
        focus: {
          type: 'STRING',
          enum: [
            'TOP_SELLERS',
            'PROFIT_MUNAFA',
            'REORDER_NEEDED',
            'SLOW_DEAD_STOCK',
            'SALES_TREND',
            'JOB_PERFORMANCE',
            'AGING_UDHAAR',
          ],
        },
        time_range: {
          type: 'STRING',
          enum: ['TODAY', '7D', '30D', 'MONTH'],
        },
      },
    },
    correction_patch: {
      type: 'OBJECT',
      nullable: true,
      properties: {
        field: { type: 'STRING', enum: ['TOTAL_AMOUNT', 'PAYMENT_MODE', 'PARTY_NAME', 'ITEM_QTY'] },
        old_value_hint: { type: 'STRING', nullable: true },
        new_amount_inr: { type: 'NUMBER', nullable: true },
        new_payment_mode: { type: 'STRING', enum: ['CASH', 'UPI', 'UDHAAR'], nullable: true },
        new_party_name: { type: 'STRING', nullable: true },
      },
    },
    clarification_question: { type: 'STRING', nullable: true },
    clarification_options: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        required: ['label', 'field', 'value'],
        properties: {
          label: { type: 'STRING' },
          field: { type: 'STRING' },
          value: { type: 'STRING' },
        },
      },
    },
    spoken_confirmation_draft: { type: 'STRING' },
  },
} as const;

export const SNAP_EXTRACTION_JSON_SCHEMA = {
  type: 'OBJECT',
  required: [
    'document_role',
    'legibility',
    'detected_locale',
    'items',
    'payment_status_hint',
    'overall_confidence',
    'spoken_summary_draft',
  ],
  properties: {
    document_role: { type: 'STRING', enum: ['CUSTOMER_KACCHA_BILL', 'SUPPLIER_STOCK_IN'] },
    legibility: { type: 'STRING', enum: ['CLEAR', 'PARTIAL', 'ILLEGIBLE'] },
    detected_locale: { type: 'STRING', enum: ['hi-IN', 'en-IN', 'kn-IN', 'ta-IN', 'mr-IN', 'gu-IN'] },
    voice_note_transcript: { type: 'STRING', nullable: true },
    party_name_extracted: { type: 'STRING', nullable: true },
    matched_party_id: { type: 'STRING', nullable: true },
    invoice_number_extracted: { type: 'STRING', nullable: true },
    bill_date_ist: { type: 'STRING', nullable: true },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        required: ['raw_text', 'normalized_name', 'qty', 'unit', 'confidence'],
        properties: {
          raw_text: { type: 'STRING' },
          matched_sku_id: { type: 'STRING', nullable: true },
          normalized_name: { type: 'STRING' },
          qty: { type: 'NUMBER' },
          unit: { type: 'STRING' },
          unit_price_inr: { type: 'NUMBER', nullable: true },
          written_line_total_inr: { type: 'NUMBER', nullable: true },
          mrp_inr: { type: 'NUMBER', nullable: true },
          confidence: { type: 'NUMBER' },
        },
      },
    },
    written_tax_inr: { type: 'NUMBER', nullable: true },
    written_grand_total_inr: { type: 'NUMBER', nullable: true },
    payment_status_hint: { type: 'STRING', enum: ['CASH', 'UPI', 'UDHAAR', 'UNKNOWN'] },
    overall_confidence: { type: 'NUMBER' },
    spoken_summary_draft: { type: 'STRING' },
  },
} as const;

export const VoiceExtractionResultSchema = z.object({
  detected_locale: LocaleSchema,
  acoustic_quality: z.enum(['CLEAN', 'MODERATE_NOISE', 'NOISY', 'UNINTELLIGIBLE']),
  raw_transcript: z.string(),
  intent: z.enum([
    'ONBOARD_SHOP',
    'LOG_SALE_OR_UDHAAR',
    'SETTLE_UDHAAR',
    'CREATE_JOB_CARD',
    'UPDATE_JOB_CARD',
    'COMPLETE_JOB_CARD',
    'SETTLE_JOB_CARD',
    'WALK_TALK_STOCK',
    'VERIFY_STOCK_IN',
    'QUERY_STOCK',
    'LOG_EXPENSE',
    'LOG_RETURN_REFUND',
    'RECONCILE_GALLA',
    'QUERY_SUMMARY',
    'QUERY_STORE_ANALYTICS',
    'LIST_DUE_REMINDERS',
    'CORRECT_LAST',
    'UNDO_LAST',
    'CLARIFY_NEEDED',
    'NOISE_RETRY',
  ]),
  intent_confidence: z.number().min(0).max(1),
  amount_confidence: z.number().min(0).max(1),
  party_confidence: z.number().min(0).max(1),
  payment_mode_confidence: z.number().min(0).max(1),
  onboarding: z
    .object({
      shop_name: z.string(),
      trade_category: z.string(),
      city_locality: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  party_ref: z
    .object({
      matched_party_id: z.string().nullable().optional(),
      spoken_name: z.string(),
      spoken_tag: z.string().nullable().optional(),
      role: z.enum(['CUSTOMER', 'SUPPLIER']).default('CUSTOMER'),
    })
    .nullable()
    .optional(),
  items: z
    .array(
      z.object({
        matched_sku_id: z.string().nullable().optional(),
        name: z.string(),
        qty: z.number().positive(),
        unit: z.string(),
        unit_price_inr: z.number().nullable().optional(),
        line_total_inr: z.number().nullable().optional(),
        item_kind: z.enum(['PRODUCT', 'SPARE_PART', 'LABOR_CHARGE']).default('PRODUCT'),
      })
    )
    .default([]),
  explicit_total_inr: z.number().nullable().optional(),
  payment_splits: z
    .array(
      z.object({
        mode: z.enum(['CASH', 'UPI', 'UDHAAR']),
        amount_inr: z.number().nullable().optional(),
        is_remainder: z.boolean().default(false),
        due_date_ist: z.string().nullable().optional(),
      })
    )
    .default([]),
  job_card: z
    .object({
      matched_job_id: z.string().nullable().optional(),
      subject_description: z.string().nullable().optional(),
      work_instructions: z.string().nullable().optional(),
      promised_date_ist: z.string().nullable().optional(),
      promised_label: z.string().nullable().optional(),
      estimate_inr: z.number().nullable().optional(),
      advance_inr: z.number().nullable().optional(),
      advance_mode: z.enum(['CASH', 'UPI']).nullable().optional(),
    })
    .nullable()
    .optional(),
  expenses: z
    .array(
      z.object({
        category: z.enum([
          'TEA_SNACKS',
          'TRANSPORT_FREIGHT',
          'UTILITIES_RENT',
          'STAFF_WAGES',
          'SUPPLIES_MISC',
        ]),
        description: z.string(),
        amount_inr: z.number().positive(),
        payment_mode: z.enum(['CASH', 'UPI']),
      })
    )
    .default([]),
  galla: z
    .object({
      check_kind: z.enum(['OPENING_CASH', 'CLOSING_COUNT']),
      counted_cash_inr: z.number().min(0),
    })
    .nullable()
    .optional(),
  analytics_query: z
    .object({
      focus: z
        .enum([
          'TOP_SELLERS',
          'PROFIT_MUNAFA',
          'REORDER_NEEDED',
          'SLOW_DEAD_STOCK',
          'SALES_TREND',
          'JOB_PERFORMANCE',
          'AGING_UDHAAR',
        ])
        .default('SALES_TREND'),
      time_range: z.enum(['TODAY', '7D', '30D', 'MONTH']).default('7D'),
    })
    .nullable()
    .optional(),
  correction_patch: z
    .object({
      field: z.enum(['TOTAL_AMOUNT', 'PAYMENT_MODE', 'PARTY_NAME', 'ITEM_QTY']),
      old_value_hint: z.string().nullable().optional(),
      new_amount_inr: z.number().nullable().optional(),
      new_payment_mode: z.enum(['CASH', 'UPI', 'UDHAAR']).nullable().optional(),
      new_party_name: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  clarification_question: z.string().nullable().optional(),
  clarification_options: z
    .array(
      z.object({
        label: z.string(),
        field: z.string(),
        value: z.string(),
      })
    )
    .default([]),
  spoken_confirmation_draft: z.string(),
});

export type VoiceExtractionResult = z.infer<typeof VoiceExtractionResultSchema>;

export const SnapExtractionResultSchema = z.object({
  document_role: z.enum(['CUSTOMER_KACCHA_BILL', 'SUPPLIER_STOCK_IN']),
  legibility: z.enum(['CLEAR', 'PARTIAL', 'ILLEGIBLE']),
  detected_locale: LocaleSchema,
  voice_note_transcript: z.string().nullable().optional(),
  party_name_extracted: z.string().nullable().optional(),
  matched_party_id: z.string().nullable().optional(),
  invoice_number_extracted: z.string().nullable().optional(),
  bill_date_ist: z.string().nullable().optional(),
  items: z
    .array(
      z.object({
        raw_text: z.string(),
        matched_sku_id: z.string().nullable().optional(),
        normalized_name: z.string(),
        qty: z.number().positive(),
        unit: z.string(),
        unit_price_inr: z.number().nullable().optional(),
        written_line_total_inr: z.number().nullable().optional(),
        mrp_inr: z.number().nullable().optional(),
        confidence: z.number().min(0).max(1),
      })
    )
    .default([]),
  written_tax_inr: z.number().nullable().optional(),
  written_grand_total_inr: z.number().nullable().optional(),
  payment_status_hint: z.enum(['CASH', 'UPI', 'UDHAAR', 'UNKNOWN']),
  overall_confidence: z.number().min(0).max(1),
  spoken_summary_draft: z.string(),
});

export type SnapExtractionResult = z.infer<typeof SnapExtractionResultSchema>;
