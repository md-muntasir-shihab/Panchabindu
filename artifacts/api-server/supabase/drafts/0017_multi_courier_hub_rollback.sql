-- ============================================================================
-- 0017_multi_courier_hub_rollback.sql
-- Safe rollback for 0017_multi_courier_hub.sql.
-- Note: PostgreSQL does not support dropping enum values safely without type
-- rebuild, so additive enum values ('partial_delivered', 'carrybee', 'paperfly',
-- 'ecourier') are left intact while tables and added order columns are removed.
-- ============================================================================
BEGIN;

DROP INDEX IF EXISTS public.idx_orders_courier_booking_status;
DROP INDEX IF EXISTS public.idx_orders_courier_slug;

ALTER TABLE public.orders
  DROP COLUMN IF EXISTS courier_raw_response,
  DROP COLUMN IF EXISTS courier_booking_error,
  DROP COLUMN IF EXISTS courier_last_synced_at,
  DROP COLUMN IF EXISTS courier_booked_at,
  DROP COLUMN IF EXISTS courier_status,
  DROP COLUMN IF EXISTS courier_booking_status,
  DROP COLUMN IF EXISTS courier_slug;

DROP TABLE IF EXISTS public.courier_webhook_logs;
DROP TABLE IF EXISTS public.courier_providers;

COMMIT;
