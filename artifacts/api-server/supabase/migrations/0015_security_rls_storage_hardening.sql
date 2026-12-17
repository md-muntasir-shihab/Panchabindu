-- ============================================================================
-- 0015_security_rls_storage_hardening.sql
-- Hardens Supabase Storage bucket visibility/MIME/size limits, sets
-- security_invoker = true on relational views, pins search_path & revokes
-- PUBLIC execute on RLS helpers, and syncs the runtime role allowlist.
-- ============================================================================
BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Explicit private bucket declarations + MIME & 5 MB size caps
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES
      ('product-staging', 'product-staging', FALSE, 5242880, ARRAY['image/webp']),
      ('private-ops-evidence', 'private-ops-evidence', FALSE, 5242880, ARRAY['image/webp', 'image/jpeg', 'image/png', 'application/pdf']),
      ('vendor-private-documents', 'vendor-private-documents', FALSE, 5242880, ARRAY['image/webp', 'image/jpeg', 'image/png', 'application/pdf']),
      ('public-catalog-media', 'public-catalog-media', TRUE, 5242880, ARRAY['image/webp', 'image/jpeg', 'image/png'])
    ON CONFLICT (id) DO UPDATE
      SET public = EXCLUDED.public,
          file_size_limit = EXCLUDED.file_size_limit,
          allowed_mime_types = EXCLUDED.allowed_mime_types;
  END IF;

  IF to_regclass('storage.objects') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS erp_private_media_read_guard ON storage.objects';
    EXECUTE 'CREATE POLICY erp_private_media_read_guard ON storage.objects AS RESTRICTIVE FOR SELECT TO anon, authenticated USING (bucket_id NOT IN (''product-staging'', ''private-ops-evidence'', ''vendor-private-documents''))';

    EXECUTE 'DROP POLICY IF EXISTS erp_managed_media_insert_guard ON storage.objects';
    EXECUTE 'CREATE POLICY erp_managed_media_insert_guard ON storage.objects AS RESTRICTIVE FOR INSERT TO anon, authenticated WITH CHECK (bucket_id NOT IN (''product-staging'', ''public-catalog-media'', ''private-ops-evidence'', ''vendor-private-documents''))';

    EXECUTE 'DROP POLICY IF EXISTS erp_managed_media_update_guard ON storage.objects';
    EXECUTE 'CREATE POLICY erp_managed_media_update_guard ON storage.objects AS RESTRICTIVE FOR UPDATE TO anon, authenticated USING (bucket_id NOT IN (''product-staging'', ''public-catalog-media'', ''private-ops-evidence'', ''vendor-private-documents'')) WITH CHECK (bucket_id NOT IN (''product-staging'', ''public-catalog-media'', ''private-ops-evidence'', ''vendor-private-documents''))';

    EXECUTE 'DROP POLICY IF EXISTS erp_managed_media_delete_guard ON storage.objects';
    EXECUTE 'CREATE POLICY erp_managed_media_delete_guard ON storage.objects AS RESTRICTIVE FOR DELETE TO anon, authenticated USING (bucket_id NOT IN (''product-staging'', ''public-catalog-media'', ''private-ops-evidence'', ''vendor-private-documents''))';
  END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Enforce caller RLS on relational views (prevent view-owner RLS bypass)
-- ----------------------------------------------------------------------------
ALTER VIEW IF EXISTS public.v_storefront_products SET (security_invoker = true);
ALTER VIEW IF EXISTS public.v_vendor_masked_orders SET (security_invoker = true);

-- ----------------------------------------------------------------------------
-- 3. Pin search_path & least-privilege grants on RLS helper functions
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_current_vendor_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT up.vendor_id
  FROM public.users_profile up
  JOIN public.roles r ON r.id = up.role_id
  WHERE up.id = auth.uid()
    AND up.is_active = TRUE
    AND up.must_change_password = FALSE
    AND (
      NOT COALESCE(up.require_2fa_override, r.require_2fa)
      OR (up.totp_enrolled = TRUE AND auth.jwt() ->> 'aal' = 'aal2')
    );
$$;

REVOKE ALL ON FUNCTION public.fn_current_role_slug() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fn_current_vendor_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_current_role_slug() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.fn_current_vendor_id() TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 4. Sync Postgres runtime validator approved staff role allowlist
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.erp_validate_single_runtime_document(doc_name TEXT, doc JSONB)
RETURNS void LANGUAGE plpgsql SET search_path = public, pg_temp
AS $$
DECLARE
  product JSONB;
  variant JSONB;
  journal JSONB;
  journal_line JSONB;
  debit_sum NUMERIC;
  credit_sum NUMERIC;
  req_arrays TEXT[];
  req_objects TEXT[];
  property TEXT;
BEGIN
  IF jsonb_typeof(doc) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'INVALID_RUNTIME_DOCUMENT';
  END IF;

  CASE doc_name
    WHEN 'erp-store.json' THEN
      req_arrays := ARRAY['products','categories','reviews','orders','orderLines'];
      req_objects := ARRAY['siteSettings','idempotencyKeys'];
    WHEN 'erp-admin-store.json' THEN
      req_arrays := ARRAY['users','roles','auditLogs'];
      req_objects := ARRAY['orderMeta','blacklistedPhones'];
    WHEN 'erp-security-sessions.json' THEN
      req_arrays := ARRAY['customerPrincipals','adminSessions','customerSessions'];
      req_objects := ARRAY['customerOtpChallenges'];
    WHEN 'erp-phase3-store.json' THEN
      req_arrays := ARRAY['warehouses','stockMovements','stockReservations','transitionHistory','returnInspections'];
      req_objects := ARRAY['fulfillmentGroupsByOrder','orthogonalOrderStates'];
    WHEN 'erp-phase4b-store.json' THEN
      req_arrays := ARRAY['pickupBatches','courierRemittanceLedger','courierClaims','vendors','vendorLedger','payoutRequests','returnResolutions'];
      req_objects := ARRAY['printConfig','districtRateOverrides'];
    WHEN 'erp-phase4c-store.json' THEN
      req_arrays := ARRAY['expenses','messageTemplates','messageLogs','automationRules','automationLogs','sheetsSyncHistory','scheduledJobs'];
      req_objects := ARRAY['encryptedCredentialsVault'];
    WHEN 'erp-phase4-gl-store.json' THEN
      req_arrays := ARRAY['periods','journals','disputeHolds','reconciliations'];
      req_objects := ARRAY[]::TEXT[];
    WHEN 'erp-phase5-courier-notif-store.json' THEN
      req_arrays := ARRAY['shipmentBookings','webhookEvents','inAppNotifications','notificationLogs'];
      req_objects := ARRAY[]::TEXT[];
    WHEN 'erp-phase6-store.json' THEN
      req_arrays := ARRAY['abandonedCarts','webhookEvents','backupSnapshots'];
      req_objects := ARRAY['reviewModerationStatus'];
    WHEN 'erp-phase7-store.json' THEN
      req_arrays := ARRAY['consignmentLots','priceProposals','flashCampaigns','maturityBatches'];
      req_objects := ARRAY[]::TEXT[];
    ELSE
      RAISE EXCEPTION 'UNKNOWN_RUNTIME_DOCUMENT';
  END CASE;

  FOREACH property IN ARRAY req_arrays LOOP
    IF jsonb_typeof(doc -> property) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'INVALID_RUNTIME_SHAPE'; END IF;
  END LOOP;
  FOREACH property IN ARRAY req_objects LOOP
    IF jsonb_typeof(doc -> property) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'INVALID_RUNTIME_SHAPE'; END IF;
  END LOOP;
  IF doc_name = 'erp-phase4c-store.json' AND jsonb_typeof(doc -> 'automationKillSwitchActive') IS DISTINCT FROM 'boolean' THEN
    RAISE EXCEPTION 'INVALID_RUNTIME_SHAPE';
  END IF;

  PERFORM public.erp_validate_runtime_values(doc);

  IF doc_name = 'erp-admin-store.json' THEN
    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(doc -> 'users') u
      WHERE u ->> 'roleSlug' NOT IN (
          'super_admin',
          'admin',
          'customer_support',
          'order_manager',
          'finance_manager',
          'vendor',
          'marketing_manager',
          'packaging_manager'
        )
         OR coalesce(u ->> 'passwordHash', '') NOT LIKE 'scrypt$%'
         OR coalesce(u ->> 'totpSecretEncrypted', '') NOT LIKE 'enc:v1:%'
         OR u ? 'passwordPlainDemo' OR u ? 'totpSecretDemo'
    ) THEN RAISE EXCEPTION 'INVALID_RUNTIME_IDENTITY'; END IF;
  ELSIF doc_name = 'erp-store.json' THEN
    FOR product IN SELECT value FROM jsonb_array_elements(doc -> 'products') LOOP
      FOR variant IN SELECT value FROM jsonb_array_elements(product -> 'variants') LOOP
        IF NOT variant ?& ARRAY['supplierCostPoisha','supplierProfitPoisha','supplierPayablePoisha','platformMarginPoisha','salePricePoisha','stockOnHand','stockReserved','stockAvailable'] THEN
          RAISE EXCEPTION 'INVALID_RUNTIME_PRICE_OR_STOCK';
        END IF;
        IF EXISTS (SELECT 1 FROM unnest(ARRAY['supplierCostPoisha','supplierProfitPoisha','supplierPayablePoisha','platformMarginPoisha','salePricePoisha','stockOnHand','stockReserved','stockAvailable']) required(key)
                   WHERE jsonb_typeof(variant -> required.key) IS DISTINCT FROM 'number') THEN
          RAISE EXCEPTION 'INVALID_RUNTIME_PRICE_OR_STOCK';
        END IF;
        IF (variant ->> 'supplierCostPoisha')::numeric < 0
           OR (variant ->> 'supplierProfitPoisha')::numeric < 0
           OR (variant ->> 'platformMarginPoisha')::numeric < 0
           OR (variant ->> 'supplierCostPoisha')::numeric + (variant ->> 'supplierProfitPoisha')::numeric
              <> (variant ->> 'supplierPayablePoisha')::numeric
           OR (variant ->> 'supplierPayablePoisha')::numeric + (variant ->> 'platformMarginPoisha')::numeric
              <> (variant ->> 'salePricePoisha')::numeric
           OR (variant ->> 'stockOnHand')::numeric < 0 OR (variant ->> 'stockReserved')::numeric < 0
           OR (variant ->> 'stockAvailable')::numeric < 0
           OR (variant ->> 'stockReserved')::numeric > (variant ->> 'stockOnHand')::numeric
           OR (variant ->> 'stockAvailable')::numeric <> (variant ->> 'stockOnHand')::numeric - (variant ->> 'stockReserved')::numeric THEN
          RAISE EXCEPTION 'INVALID_RUNTIME_PRICE_OR_STOCK';
        END IF;
      END LOOP;
    END LOOP;
  ELSIF doc_name = 'erp-phase4-gl-store.json' THEN
    IF (SELECT count(*) <> count(DISTINCT value ->> 'journalNo') FROM jsonb_array_elements(doc -> 'journals')) THEN
      RAISE EXCEPTION 'DUPLICATE_JOURNAL';
    END IF;
    FOR journal IN SELECT value FROM jsonb_array_elements(doc -> 'journals') LOOP
      IF jsonb_typeof(journal -> 'totalDebitPoisha') IS DISTINCT FROM 'number'
         OR jsonb_typeof(journal -> 'totalCreditPoisha') IS DISTINCT FROM 'number'
         OR jsonb_typeof(journal -> 'lines') IS DISTINCT FROM 'array'
         OR coalesce(journal ->> 'status', '') NOT IN ('PENDING_APPROVAL','POSTED','REVERSED','REJECTED') THEN
        RAISE EXCEPTION 'INVALID_JOURNAL';
      END IF;
      debit_sum := 0;
      credit_sum := 0;
      FOR journal_line IN SELECT value FROM jsonb_array_elements(journal -> 'lines') LOOP
        IF jsonb_typeof(journal_line -> 'debitPoisha') IS DISTINCT FROM 'number'
           OR jsonb_typeof(journal_line -> 'creditPoisha') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'INVALID_JOURNAL_LINE'; END IF;
        IF (journal_line ->> 'debitPoisha')::numeric < 0 OR (journal_line ->> 'creditPoisha')::numeric < 0
           OR ((journal_line ->> 'debitPoisha')::numeric > 0) = ((journal_line ->> 'creditPoisha')::numeric > 0) THEN
          RAISE EXCEPTION 'INVALID_JOURNAL_LINE';
        END IF;
        debit_sum := debit_sum + (journal_line ->> 'debitPoisha')::numeric;
        credit_sum := credit_sum + (journal_line ->> 'creditPoisha')::numeric;
      END LOOP;
      IF debit_sum <> credit_sum OR debit_sum <= 0 OR debit_sum <> (journal ->> 'totalDebitPoisha')::numeric
         OR credit_sum <> (journal ->> 'totalCreditPoisha')::numeric THEN
        RAISE EXCEPTION 'UNBALANCED_JOURNAL';
      END IF;
    END LOOP;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.erp_validate_single_runtime_document(TEXT, JSONB) FROM PUBLIC, anon, authenticated;

COMMIT;

-- ============================================================================
-- ROLLBACK SCRIPT (Manual only)
-- ============================================================================
-- BEGIN;
-- ALTER VIEW IF EXISTS public.v_storefront_products SET (security_invoker = false);
-- ALTER VIEW IF EXISTS public.v_vendor_masked_orders SET (security_invoker = false);
-- COMMIT;
