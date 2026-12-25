-- ============================================================================
-- 0017_multi_courier_hub.sql
-- Admin-Driven Multi-Courier Hub:
--   - public.courier_providers (API + Manual/Branch courier registry with
--     AES-256-GCM encrypted credentials & webhook secrets, RLS service_role only)
--   - public.courier_webhook_logs (sanitized incoming webhook audit & trace log)
--   - orders booking/sync/status columns + partial_delivered enum value
-- ============================================================================

-- Additive enum updates (idempotent, outside explicit transaction block for PG compatibility)
ALTER TYPE public.order_status ADD VALUE IF NOT EXISTS 'partial_delivered';
ALTER TYPE public.courier_provider ADD VALUE IF NOT EXISTS 'carrybee';
ALTER TYPE public.courier_provider ADD VALUE IF NOT EXISTS 'paperfly';
ALTER TYPE public.courier_provider ADD VALUE IF NOT EXISTS 'ecourier';

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Database-Driven Courier Provider Registry (Encrypted Credentials Vault)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.courier_providers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9_-]{1,48}$'),
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 80),
  name_bn TEXT NOT NULL CHECK (char_length(trim(name_bn)) BETWEEN 1 AND 80),
  mode TEXT NOT NULL CHECK (mode IN ('api', 'manual')),
  adapter_type TEXT NOT NULL CHECK (
    adapter_type IN ('pathao', 'steadfast', 'redx', 'carrybee', 'paperfly', 'ecourier', 'manual')
  ),
  environment TEXT NOT NULL DEFAULT 'sandbox' CHECK (environment IN ('sandbox', 'production')),
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  -- AES-256-GCM encrypted JSON blob (`enc:v1:...`), never exposed to client
  encrypted_credentials TEXT,
  -- Non-secret masked preview per field (e.g. {"api_key":"••••8a9f"})
  credentials_masked_preview JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- AES-256-GCM encrypted OAuth/session token cache (e.g. Pathao V2.0 access/refresh tokens)
  encrypted_tokens TEXT,
  -- AES-256-GCM encrypted webhook secret (`enc:v1:...`), never exposed to client
  webhook_secret_encrypted TEXT,
  webhook_secret_masked TEXT,
  default_cod_fee_percent NUMERIC(5,2) NOT NULL DEFAULT 1.00 CHECK (default_cod_fee_percent >= 0 AND default_cod_fee_percent <= 100),
  default_delivery_charge_poisha BIGINT NOT NULL DEFAULT 6000 CHECK (default_delivery_charge_poisha >= 0),
  tracking_url_template TEXT,
  csv_export_format TEXT NOT NULL DEFAULT 'generic',
  settings JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(settings) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enforce at most one system default courier at any time
CREATE UNIQUE INDEX IF NOT EXISTS idx_courier_providers_single_default
  ON public.courier_providers (is_default)
  WHERE is_default = TRUE;

CREATE INDEX IF NOT EXISTS idx_courier_providers_active_mode
  ON public.courier_providers (is_active, mode);

CREATE TRIGGER trg_courier_providers_updated_at
  BEFORE UPDATE ON public.courier_providers
  FOR EACH ROW EXECUTE FUNCTION public.fn_set_updated_at();

ALTER TABLE public.courier_providers ENABLE ROW LEVEL SECURITY;
CREATE POLICY courier_providers_service_only
  ON public.courier_providers
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);
REVOKE ALL ON public.courier_providers FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.courier_providers TO service_role;

-- ----------------------------------------------------------------------------
-- 2. Incoming Courier Webhook Audit & Diagnostics Log
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.courier_webhook_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_slug TEXT NOT NULL,
  event_id TEXT,
  request_headers JSONB NOT NULL DEFAULT '{}'::jsonb,
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  verification_status TEXT NOT NULL CHECK (
    verification_status IN ('verified', 'handshake', 'rejected_signature', 'missing_secret', 'provider_inactive', 'invalid_payload')
  ),
  verification_error TEXT,
  matched_order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  matched_order_no TEXT,
  consignment_id TEXT,
  raw_status TEXT,
  normalized_status TEXT CHECK (
    normalized_status IS NULL OR normalized_status IN (
      'booked', 'picked_up', 'in_transit', 'out_for_delivery',
      'delivered', 'partial_delivered', 'returned', 'cancelled'
    )
  ),
  processing_status TEXT NOT NULL CHECK (
    processing_status IN (
      'processed', 'handshake_ack', 'duplicate_replay',
      'order_not_found', 'consignment_mismatch', 'terminal_ignored', 'rejected', 'failed'
    )
  ),
  error_message TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_courier_webhook_logs_provider_received
  ON public.courier_webhook_logs (provider_slug, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_courier_webhook_logs_consignment
  ON public.courier_webhook_logs (consignment_id)
  WHERE consignment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_courier_webhook_logs_order_no
  ON public.courier_webhook_logs (matched_order_no)
  WHERE matched_order_no IS NOT NULL;

ALTER TABLE public.courier_webhook_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY courier_webhook_logs_service_only
  ON public.courier_webhook_logs
  TO service_role
  USING (TRUE)
  WITH CHECK (TRUE);
REVOKE ALL ON public.courier_webhook_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.courier_webhook_logs TO service_role;

-- ----------------------------------------------------------------------------
-- 3. Order Booking, Sync & Normalized Courier Status Columns
-- ----------------------------------------------------------------------------
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS courier_slug TEXT,
  ADD COLUMN IF NOT EXISTS courier_booking_status TEXT NOT NULL DEFAULT 'not_booked'
    CHECK (courier_booking_status IN ('not_booked', 'booked', 'manual', 'failed')),
  ADD COLUMN IF NOT EXISTS courier_status TEXT
    CHECK (
      courier_status IS NULL OR courier_status IN (
        'booked', 'picked_up', 'in_transit', 'out_for_delivery',
        'delivered', 'partial_delivered', 'returned', 'cancelled'
      )
    ),
  ADD COLUMN IF NOT EXISTS courier_booked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS courier_last_synced_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS courier_booking_error TEXT,
  ADD COLUMN IF NOT EXISTS courier_raw_response JSONB;

CREATE INDEX IF NOT EXISTS idx_orders_courier_slug
  ON public.orders (courier_slug)
  WHERE courier_slug IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_courier_booking_status
  ON public.orders (courier_booking_status);

-- ----------------------------------------------------------------------------
-- 4. Seed Default Built-in API & Manual/Branch Courier Providers (Idempotent)
-- ----------------------------------------------------------------------------
INSERT INTO public.courier_providers (
  slug, name, name_bn, mode, adapter_type, environment,
  is_active, is_default, is_system,
  default_cod_fee_percent, default_delivery_charge_poisha,
  tracking_url_template, csv_export_format, settings
)
VALUES
  (
    'steadfast', 'Steadfast Courier', 'স্টেডফাস্ট কুরিয়ার', 'api', 'steadfast', 'sandbox',
    TRUE, TRUE, TRUE,
    1.00, 7000,
    'https://steadfast.com.bd/t/{tracking_code}', 'steadfast',
    '{"auto_book_on_out_for_delivery": true}'::jsonb
  ),
  (
    'pathao', 'Pathao Courier', 'পাঠাও কুরিয়ার', 'api', 'pathao', 'sandbox',
    TRUE, FALSE, TRUE,
    1.00, 7000,
    'https://pathao.com/courier/tracking/?consignment_id={tracking_code}', 'pathao',
    '{"auto_book_on_out_for_delivery": true, "default_item_type": 2, "default_delivery_type": 48}'::jsonb
  ),
  (
    'redx', 'RedX Courier', 'রেডএক্স কুরিয়ার', 'api', 'redx', 'sandbox',
    FALSE, FALSE, TRUE,
    1.00, 7000,
    'https://redx.com.bd/track?trackingId={tracking_code}', 'redx',
    '{"auto_book_on_out_for_delivery": true}'::jsonb
  ),
  (
    'carrybee', 'CarryBee Courier', 'ক্যারিবি কুরিয়ার', 'api', 'carrybee', 'sandbox',
    FALSE, FALSE, TRUE,
    1.00, 7000,
    'https://carrybee.com/track/{tracking_code}', 'generic',
    '{"auto_book_on_out_for_delivery": true}'::jsonb
  ),
  (
    'paperfly', 'Paperfly', 'পেপারফ্লাই কুরিয়ার', 'api', 'paperfly', 'sandbox',
    FALSE, FALSE, TRUE,
    1.00, 7000,
    'https://go.paperfly.com.bd/track/order/{tracking_code}', 'generic',
    '{"auto_book_on_out_for_delivery": true}'::jsonb
  ),
  (
    'ecourier', 'eCourier', 'ই-কুরিয়ার', 'api', 'ecourier', 'sandbox',
    FALSE, FALSE, TRUE,
    1.00, 7000,
    'https://ecourier.com.bd/tracking/?tracking_no={tracking_code}', 'generic',
    '{"auto_book_on_out_for_delivery": true, "default_package_code": "#2416"}'::jsonb
  ),
  (
    'bd_post', 'Bangladesh Post Office', 'বাংলাদেশ ডাক বিভাগ', 'manual', 'manual', 'production',
    TRUE, FALSE, TRUE,
    0.00, 5000,
    'https://bdpost.gov.bd/tracking/{tracking_code}', 'bd_post',
    '{"auto_book_on_out_for_delivery": false}'::jsonb
  ),
  (
    'sundarban', 'Sundarban Courier Service', 'সুন্দরবন কুরিয়ার সার্ভিস', 'manual', 'manual', 'production',
    TRUE, FALSE, TRUE,
    0.00, 10000,
    'https://tracking.sundarbancourierltd.com/?cn={tracking_code}', 'generic',
    '{"auto_book_on_out_for_delivery": false}'::jsonb
  ),
  (
    'sa_paribahan', 'SA Paribahan', 'এস এ পরিবহন', 'manual', 'manual', 'production',
    TRUE, FALSE, TRUE,
    0.00, 12000,
    NULL, 'generic',
    '{"auto_book_on_out_for_delivery": false}'::jsonb
  )
ON CONFLICT (slug) DO NOTHING;

COMMIT;
