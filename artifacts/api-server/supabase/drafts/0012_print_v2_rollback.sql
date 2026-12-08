-- ============================================================================
-- 0012_print_v2_rollback.sql
-- Reverts 0012_print_v2.sql. Data added by the feature (packaging rows, courier
-- configs, print snapshots) is dropped with its tables; order/customer columns are
-- dropped only after their values were copied into the JSON snapshot store.
-- ============================================================================

BEGIN;

DROP POLICY IF EXISTS pol_print_snapshots_super_admin_insert ON print_snapshots;
DROP POLICY IF EXISTS pol_print_snapshots_super_admin_read ON print_snapshots;
DROP POLICY IF EXISTS pol_courier_configs_super_admin ON courier_configs;
DROP POLICY IF EXISTS pol_order_packaging_staff ON order_packaging;

ALTER TABLE print_logs
  DROP COLUMN IF EXISTS snapshot_id,
  DROP COLUMN IF EXISTS file_name,
  DROP COLUMN IF EXISTS copy_type;

DROP TABLE IF EXISTS print_snapshots;
DROP TABLE IF EXISTS courier_configs;
DROP TABLE IF EXISTS order_packaging;
DROP TYPE IF EXISTS packaging_status;

ALTER TABLE orders
  DROP COLUMN IF EXISTS additional_charge_poisha,
  DROP COLUMN IF EXISTS coupon_discount_poisha,
  DROP COLUMN IF EXISTS product_discount_poisha;

ALTER TABLE customers
  DROP COLUMN IF EXISTS mobile_carrier,
  DROP COLUMN IF EXISTS alternate_phone;

-- Note: the `custom` value added to courier_provider is intentionally kept;
-- PostgreSQL cannot remove an enum value without rebuilding dependent columns.
