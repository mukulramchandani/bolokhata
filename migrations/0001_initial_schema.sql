-- migrations/0001_initial_schema.sql
-- BoloKhata V1.0 Phase 1 Complete Schema for Cloudflare D1 (SQLite)
PRAGMA foreign_keys = ON;

-- ============================================================================
-- 1. SHOPS (Core Tenant & Progressive Vertical Configuration)
-- ============================================================================
CREATE TABLE shops (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    phone_e164 TEXT UNIQUE, -- NULL while is_guest = 1; '+919876543210' once verified
    is_guest INTEGER NOT NULL DEFAULT 1 CHECK (is_guest IN (0, 1)),
    shop_name TEXT NOT NULL DEFAULT 'Meri Dukaan',
    owner_name TEXT,
    trade_category TEXT NOT NULL DEFAULT 'GENERAL_RETAIL' CHECK (
        trade_category IN (
            'MECHANIC_GARAGE',
            'TAILOR_BOUTIQUE',
            'ELECTRONICS_MOBILE_REPAIR',
            'DRY_CLEAN_OPTICAL_SERVICE',
            'KIRANA_GROCERY',
            'HARDWARE_ELECTRICAL',
            'MEDICAL_CHEMIST',
            'GARMENTS_FOOTWEAR',
            'WHOLESALE_TRADER',
            'GENERAL_RETAIL'
        )
    ),
    primary_vertical_mode TEXT NOT NULL DEFAULT 'RETAIL_STOCK' CHECK (
        primary_vertical_mode IN ('SERVICE_JOB_CARDS', 'RETAIL_STOCK')
    ),
    enable_job_cards INTEGER NOT NULL DEFAULT 0 CHECK (enable_job_cards IN (0, 1)),
    enable_inventory INTEGER NOT NULL DEFAULT 1 CHECK (enable_inventory IN (0, 1)),
    preferred_locale TEXT NOT NULL DEFAULT 'hi-IN' CHECK (
        preferred_locale IN ('hi-IN', 'en-IN', 'kn-IN', 'ta-IN', 'mr-IN', 'gu-IN')
    ),
    city_locality TEXT,
    state_code TEXT, -- 2-digit Indian GST state code e.g. '29' for Karnataka
    upi_vpa TEXT, -- e.g. 'rameshbike@ybl'
    upi_payee_name TEXT,
    gst_enabled INTEGER NOT NULL DEFAULT 0 CHECK (gst_enabled IN (0, 1)),
    gstin TEXT CHECK (gstin IS NULL OR length(gstin) = 15),
    default_gst_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (
        default_gst_rate_bps IN (0, 500, 1200, 1800, 2800)
    ),
    next_invoice_seq INTEGER NOT NULL DEFAULT 1 CHECK (next_invoice_seq >= 1),
    next_job_seq INTEGER NOT NULL DEFAULT 1 CHECK (next_job_seq >= 1),
    onboarding_step TEXT NOT NULL DEFAULT 'CONSENT' CHECK (
        onboarding_step IN ('CONSENT', 'SPOKEN_SETUP', 'UPI_SETUP', 'FIRST_MAGIC', 'COMPLETED')
    ),
    voice_pipeline_flag TEXT NOT NULL DEFAULT 'HYBRID_ESCALATION' CHECK (
        voice_pipeline_flag IN ('HYBRID_ESCALATION', 'TWO_HOP_SARVAM', 'SINGLE_HOP_GEMINI')
    ),
    deleted_at_ms INTEGER,
    created_at_ms INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL
);

CREATE INDEX idx_shops_phone ON shops(phone_e164) WHERE phone_e164 IS NOT NULL;
CREATE INDEX idx_shops_guest_cleanup ON shops(is_guest, created_at_ms) WHERE is_guest = 1;

-- ============================================================================
-- 2. USERS_SESSIONS (Guest & Verified Cookie Sessions + OTP Challenges)
-- ============================================================================
CREATE TABLE users_sessions (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    token_sha256 TEXT NOT NULL UNIQUE,
    session_state TEXT NOT NULL CHECK (
        session_state IN ('GUEST_ACTIVE', 'OTP_PENDING', 'VERIFIED_ACTIVE', 'REVOKED')
    ),
    pending_phone_e164 TEXT,
    otp_code_sha256 TEXT,
    otp_channel TEXT CHECK (otp_channel IS NULL OR otp_channel IN ('WHATSAPP', 'SMS_DLT')),
    otp_expires_at_ms INTEGER,
    otp_attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (otp_attempt_count >= 0),
    client_ip_hash TEXT NOT NULL,
    user_agent_short TEXT,
    expires_at_ms INTEGER NOT NULL,
    last_seen_at_ms INTEGER NOT NULL,
    created_at_ms INTEGER NOT NULL
);

CREATE INDEX idx_sessions_shop ON users_sessions(shop_id, session_state);
CREATE INDEX idx_sessions_phone_rate ON users_sessions(pending_phone_e164, created_at_ms)
    WHERE pending_phone_e164 IS NOT NULL;
CREATE INDEX idx_sessions_ip_rate ON users_sessions(client_ip_hash, created_at_ms);

-- ============================================================================
-- 3. DPDP_CONSENTS (India DPDP Act 2023 / 2027 Enforcement Audit Record)
-- ============================================================================
CREATE TABLE dpdp_consents (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    notice_version TEXT NOT NULL, -- e.g. 'DPDP-V1.0-2026-12'
    notice_locale TEXT NOT NULL CHECK (
        notice_locale IN ('hi-IN', 'en-IN', 'kn-IN', 'ta-IN', 'mr-IN', 'gu-IN')
    ),
    notice_text_sha256 TEXT NOT NULL,
    mic_ephemeral_consented INTEGER NOT NULL CHECK (mic_ephemeral_consented IN (0, 1)),
    camera_ocr_consented INTEGER NOT NULL CHECK (camera_ocr_consented IN (0, 1)),
    data_rights_acknowledged INTEGER NOT NULL CHECK (data_rights_acknowledged IN (0, 1)),
    consented_at_ms INTEGER NOT NULL,
    withdrawn_at_ms INTEGER,
    client_ip_hash TEXT NOT NULL,
    user_agent_short TEXT
);

CREATE INDEX idx_dpdp_shop ON dpdp_consents(shop_id, consented_at_ms DESC);

-- ============================================================================
-- 4. PARTIES (Unified Customers & Suppliers + Duplicate-Name Disambiguation)
-- ============================================================================
CREATE TABLE parties (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    party_type TEXT NOT NULL DEFAULT 'CUSTOMER' CHECK (
        party_type IN ('CUSTOMER', 'SUPPLIER', 'BOTH')
    ),
    display_name TEXT NOT NULL, -- e.g. 'Raju'
    disambiguator_tag TEXT, -- e.g. 'Plumber', 'Tailor', 'Indiranagar'
    full_label TEXT NOT NULL, -- Computed canonical e.g. 'Raju (Plumber)'
    normalized_name TEXT NOT NULL, -- Lowercase ASCII/stripped for exact lookup
    phonetic_primary TEXT NOT NULL, -- Indic phonetic key e.g. 'RJ'
    search_aliases_json TEXT NOT NULL DEFAULT '[]', -- JSON array of spoken variants
    phone_e164 TEXT,
    preferred_locale TEXT CHECK (
        preferred_locale IS NULL OR
        preferred_locale IN ('hi-IN', 'en-IN', 'kn-IN', 'ta-IN', 'mr-IN', 'gu-IN')
    ),
    gstin TEXT CHECK (gstin IS NULL OR length(gstin) = 15),
    receivable_paise INTEGER NOT NULL DEFAULT 0 CHECK (receivable_paise >= 0), -- Lena (Customer owes shop)
    payable_paise INTEGER NOT NULL DEFAULT 0 CHECK (payable_paise >= 0), -- Dena (Shop owes supplier)
    next_due_date_ist TEXT, -- Earliest unpaid 'YYYY-MM-DD'
    last_reminder_sent_at_ms INTEGER,
    interaction_count INTEGER NOT NULL DEFAULT 0 CHECK (interaction_count >= 0),
    last_activity_at_ms INTEGER NOT NULL,
    is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
    created_at_ms INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL
);

CREATE INDEX idx_parties_shop_active ON parties(shop_id, is_archived, last_activity_at_ms DESC);
CREATE INDEX idx_parties_shop_phonetic ON parties(shop_id, phonetic_primary);
CREATE INDEX idx_parties_shop_due ON parties(shop_id, next_due_date_ist)
    WHERE receivable_paise > 0 AND is_archived = 0;

-- ============================================================================
-- 5. TRANSACTIONS (Bills, Purchases, Udhaar Entries & Settlements)
-- ============================================================================
CREATE TABLE transactions (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    idempotency_key TEXT NOT NULL,
    tx_type TEXT NOT NULL CHECK (
        tx_type IN (
            'SALE_BILL',
            'UDHAAR_GIVEN',
            'UDHAAR_RECEIVED',
            'SUPPLIER_PURCHASE',
            'SUPPLIER_PAID',
            'JOB_CARD_INVOICE'
        )
    ),
    invoice_number TEXT, -- e.g. 'BK-2026-0042' for SALE_BILL / JOB_CARD_INVOICE
    party_id TEXT REFERENCES parties(id) ON DELETE RESTRICT,
    party_snapshot_name TEXT, -- Denormalized for fast feed display & walk-in names
    source_channel TEXT NOT NULL CHECK (
        source_channel IN ('VOICE', 'SNAP_TO_KHATA', 'PHOTO_PLUS_BOLO', 'JOB_CARD', 'MANUAL_UI')
    ),
    voice_turn_id TEXT,
    job_card_id TEXT,
    stock_staging_id TEXT,
    business_date_ist TEXT NOT NULL, -- 'YYYY-MM-DD' in IST
    is_gst_invoice INTEGER NOT NULL DEFAULT 0 CHECK (is_gst_invoice IN (0, 1)),
    supply_type TEXT NOT NULL DEFAULT 'INTRA_STATE' CHECK (
        supply_type IN ('INTRA_STATE', 'INTER_STATE')
    ),
    subtotal_paise INTEGER NOT NULL CHECK (subtotal_paise >= 0),
    discount_paise INTEGER NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
    cgst_paise INTEGER NOT NULL DEFAULT 0 CHECK (cgst_paise >= 0),
    sgst_paise INTEGER NOT NULL DEFAULT 0 CHECK (sgst_paise >= 0),
    igst_paise INTEGER NOT NULL DEFAULT 0 CHECK (igst_paise >= 0),
    total_amount_paise INTEGER NOT NULL CHECK (total_amount_paise > 0),
    cash_paid_paise INTEGER NOT NULL DEFAULT 0 CHECK (cash_paid_paise >= 0),
    upi_paid_paise INTEGER NOT NULL DEFAULT 0 CHECK (upi_paid_paise >= 0),
    advance_adjusted_paise INTEGER NOT NULL DEFAULT 0 CHECK (advance_adjusted_paise >= 0),
    udhaar_balance_paise INTEGER NOT NULL DEFAULT 0 CHECK (udhaar_balance_paise >= 0),
    due_date_ist TEXT, -- Optional 'YYYY-MM-DD' reminder date
    handwritten_total_paise INTEGER, -- Populated for Snap-to-Khata audit trail
    math_mismatch_paise INTEGER NOT NULL DEFAULT 0, -- computed - handwritten
    math_resolution_choice TEXT CHECK (
        math_resolution_choice IS NULL OR
        math_resolution_choice IN ('EXACT_MATCH', 'USED_COMPUTED', 'USED_HANDWRITTEN', 'MANUAL_OVERRIDE')
    ),
    proof_photo_r2_key TEXT, -- e.g. 'shops/{shopId}/bills/{txId}.webp'
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'COMMITTED' CHECK (
        status IN ('COMMITTED', 'UNDONE', 'VOIDED')
    ),
    undo_expires_at_ms INTEGER NOT NULL,
    undone_at_ms INTEGER,
    created_at_ms INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL,
    CHECK (
        cash_paid_paise + upi_paid_paise + advance_adjusted_paise + udhaar_balance_paise = total_amount_paise
    ),
    UNIQUE (shop_id, idempotency_key)
);

CREATE INDEX idx_tx_shop_date ON transactions(shop_id, business_date_ist DESC, created_at_ms DESC)
    WHERE status = 'COMMITTED';
CREATE INDEX idx_tx_shop_party ON transactions(shop_id, party_id, created_at_ms DESC)
    WHERE party_id IS NOT NULL AND status = 'COMMITTED';
CREATE INDEX idx_tx_shop_due ON transactions(shop_id, due_date_ist)
    WHERE udhaar_balance_paise > 0 AND status = 'COMMITTED';

-- ============================================================================
-- 6. TRANSACTION_PAYMENTS (Clean Normalized Split Payment Legs: Cash+UPI+Udhaar)
-- ============================================================================
CREATE TABLE transaction_payments (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    payment_mode TEXT NOT NULL CHECK (
        payment_mode IN ('CASH', 'UPI', 'UDHAAR', 'ADVANCE_ADJUSTED')
    ),
    direction TEXT NOT NULL CHECK (direction IN ('INFLOW', 'OUTFLOW', 'CREDIT_EXTENDED', 'PAYABLE_OWED')),
    amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
    upi_reference_note TEXT,
    due_date_ist TEXT,
    business_date_ist TEXT NOT NULL,
    created_at_ms INTEGER NOT NULL
);

CREATE INDEX idx_tx_payments_tx ON transaction_payments(transaction_id);
CREATE INDEX idx_tx_payments_galla ON transaction_payments(shop_id, business_date_ist, payment_mode);

-- ============================================================================
-- 7. TRANSACTION_ITEMS (Itemized Bill / Parchi Lines + Optional GST Split)
-- ============================================================================
CREATE TABLE transaction_items (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    line_index INTEGER NOT NULL CHECK (line_index >= 0),
    inventory_item_id TEXT REFERENCES inventory_items(id) ON DELETE SET NULL,
    item_name TEXT NOT NULL,
    qty_milli INTEGER NOT NULL CHECK (qty_milli > 0), -- 1000 = 1.000
    unit_label TEXT NOT NULL DEFAULT 'pcs', -- 'pcs', 'kg', 'ltr', 'mtr', 'box', 'pair', 'service'
    unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 0),
    gst_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (gst_rate_bps IN (0, 500, 1200, 1800, 2800)),
    taxable_amount_paise INTEGER NOT NULL CHECK (taxable_amount_paise >= 0),
    cgst_paise INTEGER NOT NULL DEFAULT 0 CHECK (cgst_paise >= 0),
    sgst_paise INTEGER NOT NULL DEFAULT 0 CHECK (sgst_paise >= 0),
    igst_paise INTEGER NOT NULL DEFAULT 0 CHECK (igst_paise >= 0),
    line_total_paise INTEGER NOT NULL CHECK (line_total_paise >= 0),
    created_at_ms INTEGER NOT NULL
);

CREATE INDEX idx_tx_items_tx ON transaction_items(transaction_id, line_index);

-- ============================================================================
-- 8. JOB_CARDS (4-Stage Voice Service Lifecycle for Mechanics, Tailors, Repair)
-- ============================================================================
CREATE TABLE job_cards (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    idempotency_key TEXT NOT NULL,
    job_code TEXT NOT NULL, -- e.g. 'JC-104'
    party_id TEXT NOT NULL REFERENCES parties(id) ON DELETE RESTRICT,
    customer_snapshot_name TEXT NOT NULL,
    subject_description TEXT NOT NULL, -- e.g. 'Activa KA-01', '2 Silk Blouses', 'Vivo V29'
    work_instructions TEXT NOT NULL, -- e.g. 'Clutch wire + full service'
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK (
        status IN ('OPEN', 'IN_PROGRESS', 'READY', 'DELIVERED', 'CANCELLED')
    ),
    promised_at_ms INTEGER, -- Optional promised pickup timestamp
    promised_date_ist TEXT, -- 'YYYY-MM-DD' for Due Today filter
    promised_label TEXT, -- Spoken phrase e.g. 'Shaam 6 baje' / 'Friday 5 PM'
    initial_estimate_paise INTEGER NOT NULL DEFAULT 0 CHECK (initial_estimate_paise >= 0),
    parts_labor_running_paise INTEGER NOT NULL DEFAULT 0 CHECK (parts_labor_running_paise >= 0),
    effective_total_paise INTEGER NOT NULL DEFAULT 0 CHECK (effective_total_paise >= 0),
    advance_paid_paise INTEGER NOT NULL DEFAULT 0 CHECK (advance_paid_paise >= 0),
    advance_payment_mode TEXT CHECK (
        advance_payment_mode IS NULL OR advance_payment_mode IN ('CASH', 'UPI')
    ),
    advance_business_date_ist TEXT,
    balance_due_paise INTEGER NOT NULL DEFAULT 0 CHECK (balance_due_paise >= 0),
    intake_photo_r2_key TEXT, -- e.g. 'shops/{shopId}/jobs/{jobId}/intake.webp'
    ready_marked_at_ms INTEGER,
    ready_whatsapp_clicked_at_ms INTEGER,
    delivered_at_ms INTEGER,
    settled_transaction_id TEXT REFERENCES transactions(id) ON DELETE SET NULL,
    undo_expires_at_ms INTEGER NOT NULL,
    created_at_ms INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL,
    UNIQUE (shop_id, idempotency_key),
    UNIQUE (shop_id, job_code)
);

CREATE INDEX idx_jobs_shop_status ON job_cards(shop_id, status, promised_at_ms ASC);
CREATE INDEX idx_jobs_shop_promised ON job_cards(shop_id, promised_date_ist)
    WHERE status IN ('OPEN', 'IN_PROGRESS', 'READY');
CREATE INDEX idx_jobs_shop_party ON job_cards(shop_id, party_id);

-- ============================================================================
-- 9. JOB_CARD_ITEMS (Intake Base Estimate + Mid-Job Spare Parts & Labor)
-- ============================================================================
CREATE TABLE job_card_items (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    job_card_id TEXT NOT NULL REFERENCES job_cards(id) ON DELETE CASCADE,
    item_kind TEXT NOT NULL CHECK (item_kind IN ('BASE_ESTIMATE', 'SPARE_PART', 'LABOR_CHARGE')),
    inventory_item_id TEXT REFERENCES inventory_items(id) ON DELETE SET NULL,
    description TEXT NOT NULL,
    qty_milli INTEGER NOT NULL DEFAULT 1000 CHECK (qty_milli > 0),
    unit_label TEXT NOT NULL DEFAULT 'pcs',
    unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 0),
    line_total_paise INTEGER NOT NULL CHECK (line_total_paise >= 0),
    voice_turn_id TEXT,
    is_removed INTEGER NOT NULL DEFAULT 0 CHECK (is_removed IN (0, 1)),
    created_at_ms INTEGER NOT NULL
);

CREATE INDEX idx_job_items_card ON job_card_items(job_card_id, is_removed, created_at_ms ASC);

-- ============================================================================
-- 10. INVENTORY_ITEMS (Progressive Auto-Catalog + Walk-and-Talk Stock)
-- ============================================================================
CREATE TABLE inventory_items (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    canonical_name TEXT NOT NULL, -- e.g. 'Maggi 14 Wali' / 'Castrol Activ 1L'
    normalized_key TEXT NOT NULL, -- Lowercase stripped dedup key
    phonetic_code TEXT NOT NULL,
    aliases_json TEXT NOT NULL DEFAULT '[]', -- Spoken variants merged here
    unit_label TEXT NOT NULL DEFAULT 'pcs',
    selling_price_paise INTEGER NOT NULL DEFAULT 0 CHECK (selling_price_paise >= 0),
    last_purchase_price_paise INTEGER NOT NULL DEFAULT 0 CHECK (last_purchase_price_paise >= 0),
    mrp_paise INTEGER CHECK (mrp_paise IS NULL OR mrp_paise >= 0),
    gst_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (gst_rate_bps IN (0, 500, 1200, 1800, 2800)),
    track_quantity INTEGER NOT NULL DEFAULT 0 CHECK (track_quantity IN (0, 1)), -- Flips to 1 once shelf count/stock-in logged
    current_qty_milli INTEGER NOT NULL DEFAULT 0, -- Can go negative if sold before stock-in logged
    low_stock_threshold_milli INTEGER NOT NULL DEFAULT 3000, -- Default 3 units
    shelf_photo_r2_key TEXT,
    usage_frequency INTEGER NOT NULL DEFAULT 1 CHECK (usage_frequency >= 0),
    merged_into_item_id TEXT REFERENCES inventory_items(id) ON DELETE SET NULL,
    is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
    created_at_ms INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL
);

CREATE INDEX idx_inv_shop_active ON inventory_items(shop_id, is_archived, usage_frequency DESC);
CREATE INDEX idx_inv_shop_phonetic ON inventory_items(shop_id, phonetic_code) WHERE is_archived = 0;
CREATE INDEX idx_inv_shop_low ON inventory_items(shop_id, track_quantity, current_qty_milli)
    WHERE track_quantity = 1 AND is_archived = 0;

-- ============================================================================
-- 11. INVENTORY_MOVEMENTS (Immutable Stock Ledger for Sales, Jobs, Audits)
-- ============================================================================
CREATE TABLE inventory_movements (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    inventory_item_id TEXT NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
    movement_type TEXT NOT NULL CHECK (
        movement_type IN (
            'SALE_DEDUCTION',
            'JOB_PART_DEDUCTION',
            'VERIFIED_STOCK_IN',
            'WALK_TALK_SET_COUNT',
            'UNDO_RESTORE',
            'MERGE_TRANSFER',
            'MANUAL_ADJUSTMENT'
        )
    ),
    delta_qty_milli INTEGER NOT NULL,
    qty_after_milli INTEGER NOT NULL,
    unit_cost_or_price_paise INTEGER,
    reference_type TEXT CHECK (
        reference_type IS NULL OR
        reference_type IN ('TRANSACTION', 'JOB_CARD', 'STOCK_STAGING', 'VOICE_TURN', 'MANUAL')
    ),
    reference_id TEXT,
    business_date_ist TEXT NOT NULL,
    created_at_ms INTEGER NOT NULL
);

CREATE INDEX idx_inv_mov_item ON inventory_movements(inventory_item_id, created_at_ms DESC);
CREATE INDEX idx_inv_mov_shop_date ON inventory_movements(shop_id, business_date_ist DESC);

-- ============================================================================
-- 12. STOCK_IN_STAGING (Mandatory Owner Verification Gate for Supplier Bills)
-- ============================================================================
CREATE TABLE stock_in_staging (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    idempotency_key TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING_VERIFY' CHECK (
        status IN ('PENDING_VERIFY', 'APPROVED', 'DISCARDED')
    ),
    supplier_party_id TEXT REFERENCES parties(id) ON DELETE SET NULL,
    supplier_name_raw TEXT,
    supplier_invoice_no TEXT,
    bill_date_ist TEXT NOT NULL,
    bill_photo_r2_key TEXT NOT NULL,
    voice_context_transcript TEXT,
    extracted_lines_json TEXT NOT NULL, -- JSON array of StockStagingLine
    computed_subtotal_paise INTEGER NOT NULL CHECK (computed_subtotal_paise >= 0),
    extracted_tax_paise INTEGER NOT NULL DEFAULT 0 CHECK (extracted_tax_paise >= 0),
    computed_total_paise INTEGER NOT NULL CHECK (computed_total_paise >= 0),
    printed_or_written_total_paise INTEGER,
    math_mismatch_paise INTEGER NOT NULL DEFAULT 0,
    suggested_payment_mode TEXT NOT NULL DEFAULT 'UDHAAR' CHECK (
        suggested_payment_mode IN ('CASH', 'UPI', 'UDHAAR')
    ),
    approved_transaction_id TEXT REFERENCES transactions(id) ON DELETE SET NULL,
    approved_at_ms INTEGER,
    created_at_ms INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL,
    UNIQUE (shop_id, idempotency_key)
);

CREATE INDEX idx_staging_shop_pending ON stock_in_staging(shop_id, status, created_at_ms DESC);

-- ============================================================================
-- 13. EXPENSES (3-Second Spoken Shop Expenses — Chai, Tempo Bhada, Bijli, Rent)
-- ============================================================================
CREATE TABLE expenses (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    idempotency_key TEXT NOT NULL,
    category TEXT NOT NULL CHECK (
        category IN ('TEA_SNACKS', 'TRANSPORT_FREIGHT', 'UTILITIES_RENT', 'STAFF_WAGES', 'SUPPLIES_MISC')
    ),
    description TEXT NOT NULL,
    amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
    payment_mode TEXT NOT NULL DEFAULT 'CASH' CHECK (payment_mode IN ('CASH', 'UPI')),
    business_date_ist TEXT NOT NULL,
    voice_turn_id TEXT,
    status TEXT NOT NULL DEFAULT 'COMMITTED' CHECK (status IN ('COMMITTED', 'UNDONE')),
    undo_expires_at_ms INTEGER NOT NULL,
    created_at_ms INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL,
    UNIQUE (shop_id, idempotency_key)
);

CREATE INDEX idx_expenses_shop_date ON expenses(shop_id, business_date_ist DESC)
    WHERE status = 'COMMITTED';

-- ============================================================================
-- 14. GALLA_RECONCILIATIONS (Evening Physical Cash Drawer Check)
-- ============================================================================
CREATE TABLE galla_reconciliations (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    business_date_ist TEXT NOT NULL, -- One primary galla record per IST day (upserted on re-check)
    opening_cash_paise INTEGER NOT NULL DEFAULT 0 CHECK (opening_cash_paise >= 0),
    cash_sales_in_paise INTEGER NOT NULL DEFAULT 0 CHECK (cash_sales_in_paise >= 0),
    cash_udhaar_collected_paise INTEGER NOT NULL DEFAULT 0 CHECK (cash_udhaar_collected_paise >= 0),
    cash_job_advances_in_paise INTEGER NOT NULL DEFAULT 0 CHECK (cash_job_advances_in_paise >= 0),
    cash_expenses_out_paise INTEGER NOT NULL DEFAULT 0 CHECK (cash_expenses_out_paise >= 0),
    cash_supplier_paid_out_paise INTEGER NOT NULL DEFAULT 0 CHECK (cash_supplier_paid_out_paise >= 0),
    expected_closing_cash_paise INTEGER NOT NULL,
    actual_counted_cash_paise INTEGER, -- Populated when owner speaks evening count
    variance_paise INTEGER, -- actual_counted - expected_closing (negative = cash short)
    reconciliation_status TEXT NOT NULL DEFAULT 'OPEN' CHECK (
        reconciliation_status IN ('OPEN', 'MATCHED', 'MISMATCH_SHORT', 'MISMATCH_EXCESS')
    ),
    closing_note TEXT,
    reconciled_at_ms INTEGER,
    created_at_ms INTEGER NOT NULL,
    updated_at_ms INTEGER NOT NULL,
    UNIQUE (shop_id, business_date_ist)
);

CREATE INDEX idx_galla_shop_date ON galla_reconciliations(shop_id, business_date_ist DESC);

-- ============================================================================
-- 15. VOICE_TURNS (AI Telemetry, Clarification Context & Zero-Audio Metadata)
-- ============================================================================
CREATE TABLE voice_turns (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    idempotency_key TEXT NOT NULL,
    turn_modality TEXT NOT NULL CHECK (
        turn_modality IN ('VOICE_ONLY', 'PHOTO_PLUS_BOLO', 'CLARIFICATION_CHIP_REPLY')
    ),
    audio_duration_ms INTEGER,
    audio_snr_db REAL,
    primary_model TEXT NOT NULL, -- e.g. 'gemini-3-flash'
    escalated_asr_provider TEXT, -- NULL or 'sarvam-saaras-v3' / 'gcp-chirp-2'
    tts_provider_used TEXT NOT NULL, -- 'gcp-chirp3-hd' | 'sarvam-bulbul-v2' | 'gemini-tts' | 'client-webspeech'
    detected_locale TEXT NOT NULL,
    transcript_redacted TEXT NOT NULL,
    detected_intent TEXT NOT NULL,
    overall_confidence REAL NOT NULL CHECK (overall_confidence >= 0.0 AND overall_confidence <= 1.0),
    gate_outcome TEXT NOT NULL CHECK (
        gate_outcome IN ('COMMITTED', 'STAGED_FOR_VERIFY', 'CLARIFICATION_ASKED', 'NOISE_RETRY', 'QUERY_ANSWERED')
    ),
    pending_draft_json TEXT, -- Holds structured partial draft awaiting 2-chip clarification reply
    spoken_reply_text TEXT NOT NULL,
    result_entity_type TEXT,
    result_entity_id TEXT,
    latency_total_ms INTEGER NOT NULL,
    latency_ai_ms INTEGER NOT NULL,
    latency_tts_ms INTEGER NOT NULL,
    estimated_cost_micro_inr INTEGER NOT NULL DEFAULT 0, -- 1 INR = 1,000,000 micro-INR
    created_at_ms INTEGER NOT NULL,
    UNIQUE (shop_id, idempotency_key)
);

CREATE INDEX idx_voice_turns_shop_recent ON voice_turns(shop_id, created_at_ms DESC);

-- ============================================================================
-- 16. AUDIT_LOGS (Immutable Append-Only Financial & Privacy Trail)
-- ============================================================================
CREATE TABLE audit_logs (
    id TEXT PRIMARY KEY CHECK (length(id) = 26),
    shop_id TEXT NOT NULL, -- Retained without FK cascade ONLY for anonymized erasure tombstone hash
    actor_session_id TEXT,
    action_type TEXT NOT NULL CHECK (
        action_type IN (
            'SHOP_ONBOARDED',
            'GUEST_PROMOTED',
            'TX_COMMITTED',
            'TX_PATCHED',
            'TX_UNDONE',
            'JOB_STAGE_CHANGED',
            'STOCK_IN_APPROVED',
            'SKU_MERGED',
            'GALLA_RECONCILED',
            'DPDP_DATA_EXPORTED',
            'DPDP_ACCOUNT_ERASED'
        )
    ),
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    before_snapshot_json TEXT,
    after_snapshot_json TEXT,
    created_at_ms INTEGER NOT NULL
);

CREATE INDEX idx_audit_shop_time ON audit_logs(shop_id, created_at_ms DESC);

-- ============================================================================
-- 17. USAGE_QUOTAS (Fair Monthly Free-Tier Metering & Rate Guard)
-- ============================================================================
CREATE TABLE usage_quotas (
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    year_month TEXT NOT NULL CHECK (length(year_month) = 7), -- '2026-12'
    tier_code TEXT NOT NULL DEFAULT 'FREE_V1' CHECK (tier_code IN ('GUEST_TRIAL', 'FREE_V1')),
    voice_turns_used INTEGER NOT NULL DEFAULT 0 CHECK (voice_turns_used >= 0),
    voice_turns_limit INTEGER NOT NULL DEFAULT 200 CHECK (voice_turns_limit > 0),
    snap_scans_used INTEGER NOT NULL DEFAULT 0 CHECK (snap_scans_used >= 0),
    snap_scans_limit INTEGER NOT NULL DEFAULT 50 CHECK (snap_scans_limit > 0),
    tts_chars_used INTEGER NOT NULL DEFAULT 0 CHECK (tts_chars_used >= 0),
    updated_at_ms INTEGER NOT NULL,
    PRIMARY KEY (shop_id, year_month)
);
