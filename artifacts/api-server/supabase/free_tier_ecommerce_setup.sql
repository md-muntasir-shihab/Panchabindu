-- ============================================================================
-- FREE-TIER SECURE E-COMMERCE STACK SETUP (Supabase PostgreSQL + RLS + Storage)
-- Tables: admin_users, products, orders (with customer_note & payment_trx_id)
-- Security: Strict Row Level Security (RLS)
--   1. Public visitors (anon) can ONLY read active products (SELECT)
--      and submit new orders (INSERT).
--   2. ONLY authenticated admins in `admin_users` can read (SELECT),
--      update (UPDATE), or delete (DELETE) customer orders or manage products.
-- Storage: `product-images` bucket configured for lightweight WebP images.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. ADMIN USERS TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_users (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE CHECK (email = lower(email)),
  role TEXT NOT NULL DEFAULT 'super_admin' CHECK (role IN ('super_admin', 'manager')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Helper function: verifies if the current signed-in Supabase user is an active admin
CREATE OR REPLACE FUNCTION public.fn_is_active_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users au
    WHERE au.id = auth.uid()
      AND au.is_active = TRUE
  );
$$;

-- Helper function: verifies if the current signed-in Supabase user is an active super_admin
CREATE OR REPLACE FUNCTION public.fn_is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users au
    WHERE au.id = auth.uid()
      AND au.is_active = TRUE
      AND au.role = 'super_admin'
  );
$$;

REVOKE ALL ON FUNCTION public.fn_is_active_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_is_super_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_is_active_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_is_super_admin() TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. PRODUCTS TABLE (Supports WebP Image URLs from Supabase Storage)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title_bn TEXT NOT NULL,
  title_en TEXT NOT NULL DEFAULT '',
  slug TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL DEFAULT 'general',
  description_bn TEXT NOT NULL DEFAULT '',
  price_bdt NUMERIC(12, 2) NOT NULL CHECK (price_bdt >= 0),
  sale_price_poisha BIGINT GENERATED ALWAYS AS (ROUND(price_bdt * 100)::BIGINT) STORED,
  stock_qty INTEGER NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  image_url TEXT NOT NULL DEFAULT '',
  gallery_urls TEXT[] NOT NULL DEFAULT '{}',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_products_active_created
  ON public.products (is_active, created_at DESC);

-- ----------------------------------------------------------------------------
-- 3. ORDERS TABLE (Includes Default Fields + customer_note + payment_trx_id)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_no TEXT NOT NULL UNIQUE DEFAULT ('ORD-' || to_char(NOW(), 'YYMMDD') || '-' || upper(substr(md5(gen_random_uuid()::text), 1, 6))),
  customer_name TEXT NOT NULL CHECK (char_length(btrim(customer_name)) >= 2),
  customer_phone TEXT NOT NULL CHECK (customer_phone ~ '^(\+?8801|01)[3-9][0-9]{8}$'),
  district TEXT NOT NULL CHECK (char_length(btrim(district)) >= 2),
  address TEXT NOT NULL CHECK (char_length(btrim(address)) >= 5),
  ordered_items JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(ordered_items) = 'array'),
  total_price NUMERIC(12, 2) NOT NULL CHECK (total_price >= 0),
  delivery_charge NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (delivery_charge >= 0),
  payment_method TEXT NOT NULL DEFAULT 'cod' CHECK (payment_method IN ('cod', 'bkash', 'bkash_manual', 'nagad')),
  payment_trx_id TEXT,
  customer_note TEXT NOT NULL DEFAULT '',
  order_status TEXT NOT NULL DEFAULT 'pending_confirmation' CHECK (
    order_status IN (
      'pending_confirmation',
      'confirmed',
      'packed',
      'shipped',
      'out_for_delivery',
      'delivered',
      'cancelled',
      'returned'
    )
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Ensure columns exist if upgrading an existing `orders` table
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS payment_trx_id TEXT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS customer_note TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_orders_created_at
  ON public.orders (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status
  ON public.orders (order_status);
CREATE INDEX IF NOT EXISTS idx_orders_phone
  ON public.orders (customer_phone);

-- ----------------------------------------------------------------------------
-- 4. STRICT ROW LEVEL SECURITY (RLS) POLICIES
-- ----------------------------------------------------------------------------
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

-- 4A. admin_users Policies: Only signed-in active admins can read their record
DROP POLICY IF EXISTS pol_admin_users_self_read ON public.admin_users;
CREATE POLICY pol_admin_users_self_read
  ON public.admin_users
  FOR SELECT
  TO authenticated
  USING (id = auth.uid() AND is_active = TRUE);

-- Only super_admin may create, update, promote, or delete records in admin_users
DROP POLICY IF EXISTS pol_admin_users_super_manage ON public.admin_users;
CREATE POLICY pol_admin_users_super_manage
  ON public.admin_users
  FOR ALL
  TO authenticated
  USING (public.fn_is_super_admin())
  WITH CHECK (public.fn_is_super_admin());

-- 4B. products Policies:
-- Public visitors can ONLY read active products
DROP POLICY IF EXISTS pol_products_public_read ON public.products;
CREATE POLICY pol_products_public_read
  ON public.products
  FOR SELECT
  TO anon, authenticated
  USING (is_active = TRUE OR public.fn_is_active_admin());

-- Only authenticated admins can insert, update, or delete products
DROP POLICY IF EXISTS pol_products_admin_write ON public.products;
CREATE POLICY pol_products_admin_write
  ON public.products
  FOR ALL
  TO authenticated
  USING (public.fn_is_active_admin())
  WITH CHECK (public.fn_is_active_admin());

-- 4C. orders Policies:
-- Public visitors can ONLY insert new orders starting in pending_confirmation (cannot read, update, or delete any order)
DROP POLICY IF EXISTS pol_orders_public_insert ON public.orders;
CREATE POLICY pol_orders_public_insert
  ON public.orders
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    char_length(btrim(customer_name)) >= 2
    AND customer_phone ~ '^(\+?8801|01)[3-9][0-9]{8}$'
    AND total_price >= 0
    AND delivery_charge >= 0
    AND order_status = 'pending_confirmation'
  );

-- ONLY authenticated admins can SELECT (read) customer orders
DROP POLICY IF EXISTS pol_orders_admin_read ON public.orders;
CREATE POLICY pol_orders_admin_read
  ON public.orders
  FOR SELECT
  TO authenticated
  USING (public.fn_is_active_admin());

-- ONLY authenticated admins can UPDATE customer orders
DROP POLICY IF EXISTS pol_orders_admin_update ON public.orders;
CREATE POLICY pol_orders_admin_update
  ON public.orders
  FOR UPDATE
  TO authenticated
  USING (public.fn_is_active_admin())
  WITH CHECK (public.fn_is_active_admin());

-- ONLY authenticated admins can DELETE customer orders
DROP POLICY IF EXISTS pol_orders_admin_delete ON public.orders;
CREATE POLICY pol_orders_admin_delete
  ON public.orders
  FOR DELETE
  TO authenticated
  USING (public.fn_is_active_admin());

-- ----------------------------------------------------------------------------
-- 5. SUPABASE STORAGE BUCKET FOR OPTIMIZED WEBP PRODUCT IMAGES
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'product-images',
      'product-images',
      TRUE,
      2097152, -- 2 MB max per compressed image so 1 GB free storage holds 5,000+ WebP photos
      ARRAY['image/webp', 'image/jpeg', 'image/png']
    )
    ON CONFLICT (id) DO UPDATE
      SET public = EXCLUDED.public,
          file_size_limit = EXCLUDED.file_size_limit,
          allowed_mime_types = EXCLUDED.allowed_mime_types;
  END IF;

  IF to_regclass('storage.objects') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS pol_product_images_public_read ON storage.objects';
    EXECUTE 'CREATE POLICY pol_product_images_public_read ON storage.objects FOR SELECT TO anon, authenticated USING (bucket_id = ''product-images'')';

    EXECUTE 'DROP POLICY IF EXISTS pol_product_images_admin_upload ON storage.objects';
    EXECUTE 'CREATE POLICY pol_product_images_admin_upload ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = ''product-images'' AND public.fn_is_active_admin())';

    EXECUTE 'DROP POLICY IF EXISTS pol_product_images_admin_update ON storage.objects';
    EXECUTE 'CREATE POLICY pol_product_images_admin_update ON storage.objects FOR UPDATE TO authenticated USING (bucket_id = ''product-images'' AND public.fn_is_active_admin()) WITH CHECK (bucket_id = ''product-images'' AND public.fn_is_active_admin())';

    EXECUTE 'DROP POLICY IF EXISTS pol_product_images_admin_delete ON storage.objects';
    EXECUTE 'CREATE POLICY pol_product_images_admin_delete ON storage.objects FOR DELETE TO authenticated USING (bucket_id = ''product-images'' AND public.fn_is_active_admin())';
  END IF;
END;
$$;

COMMIT;

-- ============================================================================
-- ROLLBACK SCRIPT (Only run manually if you ever want to undo this migration)
-- ============================================================================
-- BEGIN;
-- DROP POLICY IF EXISTS pol_orders_admin_delete ON public.orders;
-- DROP POLICY IF EXISTS pol_orders_admin_update ON public.orders;
-- DROP POLICY IF EXISTS pol_orders_admin_read ON public.orders;
-- DROP POLICY IF EXISTS pol_orders_public_insert ON public.orders;
-- DROP POLICY IF EXISTS pol_products_admin_write ON public.products;
-- DROP POLICY IF EXISTS pol_products_public_read ON public.products;
-- DROP POLICY IF EXISTS pol_admin_users_super_manage ON public.admin_users;
-- DROP POLICY IF EXISTS pol_admin_users_self_read ON public.admin_users;
-- COMMIT;
