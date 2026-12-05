-- migrations/0002_store_analytics.sql
-- Incremental Schema for Store-Level Sales, Velocity, Margin, Reorder & Service Analytics
PRAGMA foreign_keys = ON;

-- 1. Extend transaction_items with point-in-time cost snapshot & item_kind
-- Protects historical profit accuracy when purchase rates change later, and separates Labor vs Parts.
ALTER TABLE transaction_items ADD COLUMN item_kind TEXT NOT NULL DEFAULT 'PRODUCT'
    CHECK (item_kind IN ('PRODUCT', 'SPARE_PART', 'LABOR_CHARGE'));
ALTER TABLE transaction_items ADD COLUMN unit_cost_snapshot_paise INTEGER NOT NULL DEFAULT 0
    CHECK (unit_cost_snapshot_paise >= 0);
ALTER TABLE transaction_items ADD COLUMN cost_known INTEGER NOT NULL DEFAULT 0
    CHECK (cost_known IN (0, 1));

-- 2. Extend inventory_items with last sale timestamp & preferred supplier link for 1-tap Reorder
ALTER TABLE inventory_items ADD COLUMN last_sold_at_ms INTEGER;
ALTER TABLE inventory_items ADD COLUMN last_sold_date_ist TEXT;
ALTER TABLE inventory_items ADD COLUMN preferred_supplier_party_id TEXT
    REFERENCES parties(id) ON DELETE SET NULL;

CREATE INDEX idx_inv_dead_stock ON inventory_items(shop_id, track_quantity, current_qty_milli, last_sold_at_ms)
    WHERE track_quantity = 1 AND is_archived = 0;

-- 3. DAILY_SHOP_METRICS (1 Row per Shop per IST Date — Fast Trend, Cash/Udhaar Split & Service KPIs)
CREATE TABLE daily_shop_metrics (
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    business_date_ist TEXT NOT NULL CHECK (length(business_date_ist) = 10), -- 'YYYY-MM-DD'
    sale_bills_count INTEGER NOT NULL DEFAULT 0 CHECK (sale_bills_count >= 0),
    gross_sales_paise INTEGER NOT NULL DEFAULT 0 CHECK (gross_sales_paise >= 0),
    net_tax_paise INTEGER NOT NULL DEFAULT 0 CHECK (net_tax_paise >= 0),
    cash_sales_paise INTEGER NOT NULL DEFAULT 0 CHECK (cash_sales_paise >= 0),
    upi_sales_paise INTEGER NOT NULL DEFAULT 0 CHECK (upi_sales_paise >= 0),
    udhaar_extended_paise INTEGER NOT NULL DEFAULT 0 CHECK (udhaar_extended_paise >= 0),
    udhaar_collected_paise INTEGER NOT NULL DEFAULT 0 CHECK (udhaar_collected_paise >= 0),
    expenses_total_paise INTEGER NOT NULL DEFAULT 0 CHECK (expenses_total_paise >= 0),
    purchases_total_paise INTEGER NOT NULL DEFAULT 0 CHECK (purchases_total_paise >= 0),
    -- Honest Margin Tracking (computed strictly on cost_known = 1 line items; LABOR_CHARGE has 0 cost, cost_known = 1)
    costed_revenue_paise INTEGER NOT NULL DEFAULT 0 CHECK (costed_revenue_paise >= 0),
    costed_cogs_paise INTEGER NOT NULL DEFAULT 0 CHECK (costed_cogs_paise >= 0),
    uncosted_revenue_paise INTEGER NOT NULL DEFAULT 0 CHECK (uncosted_revenue_paise >= 0),
    -- Service / Job Card Daily Counters
    jobs_opened_count INTEGER NOT NULL DEFAULT 0 CHECK (jobs_opened_count >= 0),
    jobs_delivered_count INTEGER NOT NULL DEFAULT 0 CHECK (jobs_delivered_count >= 0),
    jobs_delivered_on_time_count INTEGER NOT NULL DEFAULT 0 CHECK (jobs_delivered_on_time_count >= 0),
    service_labor_revenue_paise INTEGER NOT NULL DEFAULT 0 CHECK (service_labor_revenue_paise >= 0),
    service_parts_revenue_paise INTEGER NOT NULL DEFAULT 0 CHECK (service_parts_revenue_paise >= 0),
    -- Time-of-Day Rush Buckets (Bill Counts: Morning <12, Afternoon 12-17, Evening >=17 IST)
    bills_morning_count INTEGER NOT NULL DEFAULT 0 CHECK (bills_morning_count >= 0),
    bills_afternoon_count INTEGER NOT NULL DEFAULT 0 CHECK (bills_afternoon_count >= 0),
    bills_evening_count INTEGER NOT NULL DEFAULT 0 CHECK (bills_evening_count >= 0),
    updated_at_ms INTEGER NOT NULL,
    PRIMARY KEY (shop_id, business_date_ist)
);

-- 4. DAILY_ITEM_METRICS (1 Row per Shop + Item Key + IST Date — Fast Movers, Velocity & SKU Margin)
CREATE TABLE daily_item_metrics (
    shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    business_date_ist TEXT NOT NULL CHECK (length(business_date_ist) = 10),
    item_key TEXT NOT NULL, -- inventory_item_id if linked, else 'adhoc:' || normalized_item_name
    inventory_item_id TEXT REFERENCES inventory_items(id) ON DELETE SET NULL,
    display_name TEXT NOT NULL,
    item_kind TEXT NOT NULL DEFAULT 'PRODUCT' CHECK (item_kind IN ('PRODUCT', 'SPARE_PART', 'LABOR_CHARGE')),
    unit_label TEXT NOT NULL DEFAULT 'pcs',
    tx_occurrences INTEGER NOT NULL DEFAULT 0 CHECK (tx_occurrences >= 0),
    qty_sold_milli INTEGER NOT NULL DEFAULT 0 CHECK (qty_sold_milli >= 0),
    gross_revenue_paise INTEGER NOT NULL DEFAULT 0 CHECK (gross_revenue_paise >= 0),
    costed_revenue_paise INTEGER NOT NULL DEFAULT 0 CHECK (costed_revenue_paise >= 0),
    costed_cogs_paise INTEGER NOT NULL DEFAULT 0 CHECK (costed_cogs_paise >= 0),
    cost_known_lines INTEGER NOT NULL DEFAULT 0 CHECK (cost_known_lines >= 0),
    total_lines INTEGER NOT NULL DEFAULT 0 CHECK (total_lines >= 0),
    updated_at_ms INTEGER NOT NULL,
    PRIMARY KEY (shop_id, business_date_ist, item_key)
);

CREATE INDEX idx_daily_item_range ON daily_item_metrics(shop_id, business_date_ist DESC, qty_sold_milli DESC);
CREATE INDEX idx_daily_item_sku ON daily_item_metrics(shop_id, inventory_item_id, business_date_ist DESC)
    WHERE inventory_item_id IS NOT NULL;

-- 5. Covering Index for Aging Udhaar Buckets (0-7d, 8-30d, 30+d unpaid transactions)
CREATE INDEX idx_tx_udhaar_aging ON transactions(shop_id, business_date_ist ASC, party_id)
    WHERE udhaar_balance_paise > 0 AND status = 'COMMITTED';
