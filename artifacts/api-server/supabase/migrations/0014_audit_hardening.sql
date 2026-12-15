-- ============================================================================
-- 0014_audit_hardening.sql
-- Hardens runtime persistence commit performance & invariants (REG-020, REG-021),
-- normalizes geo metro thana flags & null URLs (REG-022), tightens latent
-- relational RLS policies & 2FA override handling (REG-025), and pins
-- fn_set_updated_at() search_path (REG-026).
-- ============================================================================
BEGIN;

-- ----------------------------------------------------------------------------
-- 1. REG-026: Pin search_path & revoke PUBLIC execute on fn_set_updated_at()
-- ----------------------------------------------------------------------------
ALTER FUNCTION public.fn_set_updated_at() SET search_path = public, pg_temp;
REVOKE ALL ON FUNCTION public.fn_set_updated_at() FROM PUBLIC;

-- ----------------------------------------------------------------------------
-- 2. REG-022: Normalize metropolitan thana flags & literal 'null' URLs
-- ----------------------------------------------------------------------------
UPDATE public.upazilas
SET is_metropolitan_thana = TRUE
WHERE id >= 5000 AND NOT is_metropolitan_thana;

UPDATE public.upazilas
SET url = NULL
WHERE url = 'null';

-- ----------------------------------------------------------------------------
-- 3. REG-020 & REG-021: Optimize runtime commit validation & add missing guards
--    - Skip recursing into high-volume analyticsEvents (no money/stock fields)
--    - Enforce stockAvailable = stockOnHand - stockReserved on variants
--    - Validate only changed documents in erp_commit_runtime_state
--    - Replace O(N^2) @> loops with O(N) EXCEPT ALL set checks
--    - Add append-only immutability check on courierRemittanceLedger
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.erp_validate_runtime_values(value JSONB, field_name TEXT DEFAULT '')
RETURNS void LANGUAGE plpgsql SET search_path = public, pg_temp
AS $$
DECLARE pair RECORD; child JSONB;
BEGIN
  IF field_name = 'analyticsEvents' AND jsonb_typeof(value) = 'array' THEN
    RETURN;
  END IF;
  IF jsonb_typeof(value) = 'object' THEN
    FOR pair IN SELECT * FROM jsonb_each(value) LOOP
      PERFORM public.erp_validate_runtime_values(pair.value, pair.key);
    END LOOP;
  ELSIF jsonb_typeof(value) = 'array' THEN
    FOR child IN SELECT * FROM jsonb_array_elements(value) LOOP
      PERFORM public.erp_validate_runtime_values(child);
    END LOOP;
  ELSIF value <> 'null'::jsonb AND field_name ~* '(poisha|quantity|reservedQty|stockOnHand|stockReserved|stockAvailable|stockInTransit|stockDamaged)$' THEN
    IF jsonb_typeof(value) <> 'number' THEN RAISE EXCEPTION 'INVALID_INTEGER_VALUE'; END IF;
    IF (value #>> '{}')::numeric <> trunc((value #>> '{}')::numeric) OR abs((value #>> '{}')::numeric) > 9007199254740991 THEN
      RAISE EXCEPTION 'INVALID_INTEGER_VALUE';
    END IF;
  END IF;
END;
$$;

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
      WHERE u ->> 'roleSlug' NOT IN ('super_admin','vendor','marketing_manager','packaging_manager')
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

CREATE OR REPLACE FUNCTION public.erp_validate_runtime_documents(documents JSONB)
RETURNS void LANGUAGE plpgsql SET search_path = public, pg_temp
AS $$
DECLARE required_name TEXT;
BEGIN
  IF jsonb_typeof(documents) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'INVALID_RUNTIME_DOCUMENT';
  END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(documents)) <> 10 THEN
    RAISE EXCEPTION 'UNKNOWN_RUNTIME_DOCUMENT';
  END IF;
  FOREACH required_name IN ARRAY ARRAY[
    'erp-store.json', 'erp-admin-store.json', 'erp-security-sessions.json',
    'erp-phase3-store.json', 'erp-phase4b-store.json', 'erp-phase4c-store.json',
    'erp-phase4-gl-store.json', 'erp-phase5-courier-notif-store.json',
    'erp-phase6-store.json', 'erp-phase7-store.json'
  ] LOOP
    PERFORM public.erp_validate_single_runtime_document(required_name, documents -> required_name);
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.erp_commit_runtime_state(expected_revision BIGINT, changes JSONB)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  current_state public.erp_runtime_state;
  next_documents JSONB;
  changed_key TEXT;
  old_journal JSONB;
  next_journal JSONB;
BEGIN
  SELECT * INTO current_state FROM public.erp_runtime_state WHERE id = TRUE FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'DATABASE_INITIALIZATION_REQUIRED'; END IF;
  IF current_state.revision <> expected_revision THEN RAISE EXCEPTION 'DATABASE_WRITE_CONFLICT'; END IF;
  IF jsonb_typeof(changes) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'INVALID_RUNTIME_DOCUMENT'; END IF;

  -- Validate only changed documents (every key must be one of the 10 allowed runtime documents).
  FOR changed_key IN SELECT jsonb_object_keys(changes) LOOP
    PERFORM public.erp_validate_single_runtime_document(changed_key, changes -> changed_key);
  END LOOP;

  next_documents := current_state.documents || changes;

  -- Check GL journal immutability only when the GL document changed.
  IF changes ? 'erp-phase4-gl-store.json' THEN
    FOR old_journal IN SELECT value FROM jsonb_array_elements(current_state.documents -> 'erp-phase4-gl-store.json' -> 'journals') LOOP
      IF old_journal ->> 'status' IN ('POSTED', 'REVERSED') THEN
        SELECT value INTO next_journal FROM jsonb_array_elements(next_documents -> 'erp-phase4-gl-store.json' -> 'journals')
          WHERE value ->> 'journalNo' = old_journal ->> 'journalNo';
        IF next_journal IS NULL OR (next_journal - 'status' - 'reversedByJournalNo') <> (old_journal - 'status' - 'reversedByJournalNo')
           OR (next_journal ->> 'status' <> old_journal ->> 'status' AND
               NOT (old_journal ->> 'status' = 'POSTED' AND next_journal ->> 'status' = 'REVERSED'
                    AND EXISTS (SELECT 1 FROM jsonb_array_elements(next_documents -> 'erp-phase4-gl-store.json' -> 'journals') r
                      WHERE r ->> 'journalNo' = next_journal ->> 'reversedByJournalNo'
                        AND r ->> 'reversesJournalNo' = old_journal ->> 'journalNo' AND r ->> 'status' = 'POSTED'))) THEN
          RAISE EXCEPTION 'POSTED_JOURNAL_IMMUTABLE';
        END IF;
      END IF;
    END LOOP;
  END IF;

  -- O(N) hash-based EXCEPT ALL immutability checks, scoped strictly to changed documents.
  IF changes ? 'erp-admin-store.json' THEN
    IF EXISTS (
      SELECT elem FROM jsonb_array_elements(current_state.documents -> 'erp-admin-store.json' -> 'auditLogs') AS elem
      EXCEPT ALL
      SELECT elem FROM jsonb_array_elements(next_documents -> 'erp-admin-store.json' -> 'auditLogs') AS elem
    ) THEN
      RAISE EXCEPTION 'AUDIT_IMMUTABLE';
    END IF;
  END IF;

  IF changes ? 'erp-phase3-store.json' THEN
    IF EXISTS (
      SELECT elem FROM jsonb_array_elements(current_state.documents -> 'erp-phase3-store.json' -> 'stockMovements') AS elem
      EXCEPT ALL
      SELECT elem FROM jsonb_array_elements(next_documents -> 'erp-phase3-store.json' -> 'stockMovements') AS elem
    ) THEN
      RAISE EXCEPTION 'STOCK_MOVEMENT_IMMUTABLE';
    END IF;
  END IF;

  IF changes ? 'erp-phase4b-store.json' THEN
    IF EXISTS (
      SELECT elem FROM jsonb_array_elements(current_state.documents -> 'erp-phase4b-store.json' -> 'vendorLedger') AS elem
      EXCEPT ALL
      SELECT elem FROM jsonb_array_elements(next_documents -> 'erp-phase4b-store.json' -> 'vendorLedger') AS elem
    ) THEN
      RAISE EXCEPTION 'VENDOR_LEDGER_IMMUTABLE';
    END IF;

    IF EXISTS (
      SELECT elem FROM jsonb_array_elements(current_state.documents -> 'erp-phase4b-store.json' -> 'courierRemittanceLedger') AS elem
      EXCEPT ALL
      SELECT elem FROM jsonb_array_elements(next_documents -> 'erp-phase4b-store.json' -> 'courierRemittanceLedger') AS elem
    ) THEN
      RAISE EXCEPTION 'COURIER_REMITTANCE_IMMUTABLE';
    END IF;
  END IF;

  UPDATE public.erp_runtime_state SET documents = next_documents, revision = revision + 1, updated_at = now() WHERE id = TRUE;
  RETURN (current_state.revision + 1)::text;
END;
$$;

REVOKE ALL ON FUNCTION public.erp_validate_single_runtime_document(TEXT, JSONB) FROM PUBLIC, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. REG-025: Harden latent relational RLS policies & 2FA override handling
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_current_role_slug()
RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
AS $$
  SELECT r.slug FROM public.users_profile up JOIN public.roles r ON r.id = up.role_id
  WHERE up.id = auth.uid() AND up.is_active AND NOT up.must_change_password
    AND (NOT COALESCE(up.require_2fa_override, r.require_2fa) OR (up.totp_enrolled AND auth.jwt() ->> 'aal' = 'aal2'));
$$;

-- Vendor payout request INSERT must start in 'requested' with no review/paid fields set.
DROP POLICY IF EXISTS pol_vendor_own_payouts_insert ON public.payout_requests;
CREATE POLICY pol_vendor_own_payouts_insert ON public.payout_requests
  FOR INSERT WITH CHECK (
    vendor_id = public.fn_current_vendor_id()
    AND status = 'requested'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
    AND paid_at IS NULL
    AND payment_trx_id IS NULL
  );

-- Vendor consignment dispatch lot INSERT must start in 'pending_qc' with no QC/review fields set.
DROP POLICY IF EXISTS pol_consignment_lots_vendor_insert ON public.consignment_dispatch_lots;
CREATE POLICY pol_consignment_lots_vendor_insert ON public.consignment_dispatch_lots
  FOR INSERT WITH CHECK (
    public.fn_current_role_slug() IN ('super_admin', 'packaging_manager')
    OR (
      vendor_id = public.fn_current_vendor_id()
      AND status = 'pending_qc'
      AND qc_accepted_qty IS NULL
      AND qc_rejected_qty IS NULL
      AND reviewed_by IS NULL
      AND reviewed_at IS NULL
    )
  );

-- Vendor price proposal INSERT must start in 'pending_review' with no review fields set.
DROP POLICY IF EXISTS pol_vendor_price_proposals_vendor_insert ON public.vendor_price_proposals;
CREATE POLICY pol_vendor_price_proposals_vendor_insert ON public.vendor_price_proposals
  FOR INSERT WITH CHECK (
    public.fn_current_role_slug() = 'super_admin'
    OR (
      vendor_id = public.fn_current_vendor_id()
      AND status = 'pending_review'
      AND reviewed_by IS NULL
      AND reviewed_at IS NULL
    )
  );

-- Restrict marketing_manager away from approving/deleting manual bKash submissions.
DROP POLICY IF EXISTS pol_manual_payment_submissions_staff_all ON public.manual_payment_submissions;
CREATE POLICY pol_manual_payment_submissions_super_admin_all ON public.manual_payment_submissions
  FOR ALL USING (public.fn_current_role_slug() = 'super_admin')
  WITH CHECK (public.fn_current_role_slug() = 'super_admin');
CREATE POLICY pol_manual_payment_submissions_marketing_insert ON public.manual_payment_submissions
  FOR INSERT WITH CHECK (
    public.fn_current_role_slug() = 'marketing_manager'
    AND status = 'pending_verification'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
  );

-- Restrict marketing_manager away from approving/deleting customer refunds.
DROP POLICY IF EXISTS pol_customer_refunds_staff ON public.customer_refund_executions;
CREATE POLICY pol_customer_refunds_super_admin_all ON public.customer_refund_executions
  FOR ALL USING (public.fn_current_role_slug() = 'super_admin')
  WITH CHECK (public.fn_current_role_slug() = 'super_admin');
CREATE POLICY pol_customer_refunds_marketing_read ON public.customer_refund_executions
  FOR SELECT USING (public.fn_current_role_slug() = 'marketing_manager');
CREATE POLICY pol_customer_refunds_marketing_insert ON public.customer_refund_executions
  FOR INSERT WITH CHECK (
    public.fn_current_role_slug() = 'marketing_manager'
    AND status = 'pending_approval'
    AND approved_by_username IS NULL
    AND resolved_at IS NULL
  );

-- Restrict marketing_manager away from deleting customer records.
DROP POLICY IF EXISTS pol_customers_staff_write ON public.customers;
CREATE POLICY pol_customers_super_admin_all ON public.customers
  FOR ALL USING (public.fn_current_role_slug() = 'super_admin')
  WITH CHECK (public.fn_current_role_slug() = 'super_admin');
CREATE POLICY pol_customers_marketing_insert ON public.customers
  FOR INSERT WITH CHECK (public.fn_current_role_slug() = 'marketing_manager');
CREATE POLICY pol_customers_marketing_update ON public.customers
  FOR UPDATE USING (public.fn_current_role_slug() = 'marketing_manager')
  WITH CHECK (public.fn_current_role_slug() = 'marketing_manager');

-- Hide images belonging to soft-deleted products.
DROP POLICY IF EXISTS pol_product_images_public_read ON public.product_images;
CREATE POLICY pol_product_images_public_read ON public.product_images FOR SELECT
  USING (
    approval_status = 'approved'
    AND EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_id AND p.status = 'active' AND p.deleted_at IS NULL
    )
  );

COMMIT;
