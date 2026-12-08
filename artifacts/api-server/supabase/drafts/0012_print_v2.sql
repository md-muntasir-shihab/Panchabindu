-- ============================================================================
-- 0012_print_v2.sql
-- Two-page order document (Page 1 customer invoice + courier label,
-- Page 2 internal warehouse/supplier/financial report).
--
-- Additive only: every new column has a default, nothing existing is rewritten,
-- and old orders keep working with zero backfill.
-- ============================================================================

-- Custom courier is a first-class provider in the PDF/admin config (requirement 5).
ALTER TYPE courier_provider ADD VALUE IF NOT EXISTS 'custom';

BEGIN;

-- 1. Customer contact extras printed on Page 1 -------------------------------
ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS alternate_phone TEXT,
  ADD COLUMN IF NOT EXISTS mobile_carrier TEXT;

-- 2. Discount split + additional charge (Page 1 payment summary) ------------
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS product_discount_poisha BIGINT NOT NULL DEFAULT 0
    CHECK (product_discount_poisha >= 0),
  ADD COLUMN IF NOT EXISTS coupon_discount_poisha BIGINT NOT NULL DEFAULT 0
    CHECK (coupon_discount_poisha >= 0),
  ADD COLUMN IF NOT EXISTS additional_charge_poisha BIGINT NOT NULL DEFAULT 0
    CHECK (additional_charge_poisha >= 0);

-- Existing rows: the stored total discount is the truthful value; keep it on the
-- product side so no historical order changes its total.
UPDATE orders
SET product_discount_poisha = discount_poisha
WHERE product_discount_poisha = 0
  AND coupon_discount_poisha = 0
  AND discount_poisha > 0;

-- 3. Packaging workflow (Page 1 checklist, Page 2 QC) -----------------------
CREATE TYPE packaging_status AS ENUM (
  'pending',
  'processing',
  'packed',
  'ready_for_dispatch',
  'shipped'
);

CREATE TABLE order_packaging (
  order_id UUID PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  status packaging_status NOT NULL DEFAULT 'pending',
  product_collected BOOLEAN NOT NULL DEFAULT FALSE,
  quantity_verified BOOLEAN NOT NULL DEFAULT FALSE,
  variant_verified BOOLEAN NOT NULL DEFAULT FALSE,
  quality_checked BOOLEAN NOT NULL DEFAULT FALSE,
  accessories_included BOOLEAN NOT NULL DEFAULT FALSE,
  customer_notes_checked BOOLEAN NOT NULL DEFAULT FALSE,
  invoice_included BOOLEAN NOT NULL DEFAULT FALSE,
  packaging_completed BOOLEAN NOT NULL DEFAULT FALSE,
  final_inspection BOOLEAN NOT NULL DEFAULT FALSE,
  packing_officer_id UUID REFERENCES users_profile(id) ON DELETE SET NULL,
  qc_reviewer_id UUID REFERENCES users_profile(id) ON DELETE SET NULL,
  financial_reviewer_id UUID REFERENCES users_profile(id) ON DELETE SET NULL,
  note_bn TEXT NOT NULL DEFAULT '',
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_order_packaging_status ON order_packaging(status);

CREATE TRIGGER trg_order_packaging_updated_at
  BEFORE UPDATE ON order_packaging
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- 4. Courier configuration (Page 1 label, Page 2 settlement, admin panel) --
CREATE TABLE courier_configs (
  provider courier_provider PRIMARY KEY,
  display_name_bn TEXT NOT NULL,
  display_name_en TEXT NOT NULL,
  logo_url TEXT,
  tracking_url_template TEXT,
  required_fields TEXT[] NOT NULL DEFAULT '{}',
  optional_fields TEXT[] NOT NULL DEFAULT '{}',
  label_settings_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  api_credentials_ref UUID REFERENCES encrypted_credentials(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by UUID REFERENCES users_profile(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_courier_configs_updated_at
  BEFORE UPDATE ON courier_configs
  FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at();

-- 5. Immutable print snapshots + richer print history ----------------------
CREATE TABLE print_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version >= 1),
  copy_type TEXT NOT NULL CHECK (copy_type IN ('full', 'customer', 'reprint')),
  file_name TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  snapshot_json JSONB NOT NULL,
  created_by UUID REFERENCES users_profile(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (order_id, version)
);

CREATE INDEX idx_print_snapshots_order ON print_snapshots(order_id, version DESC);

ALTER TABLE print_logs
  ADD COLUMN IF NOT EXISTS copy_type TEXT,
  ADD COLUMN IF NOT EXISTS file_name TEXT,
  ADD COLUMN IF NOT EXISTS snapshot_id UUID REFERENCES print_snapshots(id) ON DELETE SET NULL;

-- 6. Row level security (mirrors the existing print_logs policy) ------------
ALTER TABLE order_packaging ENABLE ROW LEVEL SECURITY;
ALTER TABLE courier_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE print_snapshots ENABLE ROW LEVEL SECURITY;

CREATE POLICY pol_order_packaging_staff ON order_packaging
  FOR ALL USING (fn_current_role_slug() IN ('super_admin', 'packaging_manager'))
  WITH CHECK (fn_current_role_slug() IN ('super_admin', 'packaging_manager'));

CREATE POLICY pol_courier_configs_super_admin ON courier_configs
  FOR ALL USING (fn_current_role_slug() = 'super_admin')
  WITH CHECK (fn_current_role_slug() = 'super_admin');

CREATE POLICY pol_print_snapshots_super_admin_read ON print_snapshots
  FOR SELECT USING (fn_current_role_slug() = 'super_admin');
CREATE POLICY pol_print_snapshots_super_admin_insert ON print_snapshots
  FOR INSERT WITH CHECK (fn_current_role_slug() = 'super_admin');

COMMIT;
