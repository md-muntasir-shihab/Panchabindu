-- Persist each PDF snapshot independently of the bounded runtime cache.
-- Backfill the snapshots still present in the runtime document; already-truncated
-- legacy history cannot be reconstructed. Apply before deploying the new API.
BEGIN;

CREATE TABLE public.erp_print_snapshot_archive (
  snapshot_id TEXT PRIMARY KEY CHECK (length(snapshot_id) BETWEEN 1 AND 128),
  order_no TEXT NOT NULL CHECK (length(order_no) BETWEEN 1 AND 64),
  version INTEGER NOT NULL CHECK (version > 0),
  created_at TIMESTAMPTZ NOT NULL,
  record JSONB NOT NULL CHECK (jsonb_typeof(record) = 'object')
);
CREATE INDEX erp_print_snapshot_archive_order_idx
  ON public.erp_print_snapshot_archive (order_no, version DESC, created_at DESC);
ALTER TABLE public.erp_print_snapshot_archive ENABLE ROW LEVEL SECURITY;
-- Explicit deny even if a permissive policy is added later; service-only access
-- goes through security-definer functions, not direct client table privileges.
CREATE POLICY erp_print_archive_deny_direct ON public.erp_print_snapshot_archive
  AS RESTRICTIVE FOR ALL TO PUBLIC USING (FALSE) WITH CHECK (FALSE);
REVOKE ALL ON public.erp_print_snapshot_archive FROM PUBLIC, anon, authenticated, service_role;

-- The archive is append-only even for the service role. Inserts are only made by
-- the security-definer runtime trigger in the same transaction as audit records.
CREATE FUNCTION public.erp_print_archive_immutable()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'PRINT_ARCHIVE_IMMUTABLE';
END;
$$;
CREATE TRIGGER erp_print_archive_no_update_delete
  BEFORE UPDATE OR DELETE ON public.erp_print_snapshot_archive
  FOR EACH ROW EXECUTE FUNCTION public.erp_print_archive_immutable();

CREATE FUNCTION public.erp_archive_print_rows(items JSONB, enforce_new_version BOOLEAN DEFAULT FALSE)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE entry JSONB; existing JSONB;
BEGIN
  IF jsonb_typeof(items) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'INVALID_PRINT_SNAPSHOTS'; END IF;
  FOR entry IN SELECT value FROM jsonb_array_elements(items) LOOP
    IF coalesce(entry->>'snapshotId', '') = '' OR coalesce(entry->>'orderNo', '') = ''
       OR coalesce(entry->>'version', '') !~ '^[1-9][0-9]*$'
       OR coalesce(entry->>'createdAt', '') = '' THEN
      RAISE EXCEPTION 'INVALID_PRINT_SNAPSHOT';
    END IF;
    SELECT record INTO existing FROM public.erp_print_snapshot_archive WHERE snapshot_id = entry->>'snapshotId';
    IF FOUND THEN
      IF existing IS DISTINCT FROM entry THEN RAISE EXCEPTION 'PRINT_ARCHIVE_IMMUTABLE'; END IF;
    ELSE
      IF enforce_new_version AND EXISTS (
        SELECT 1 FROM public.erp_print_snapshot_archive
        WHERE order_no = entry->>'orderNo' AND version = (entry->>'version')::integer
      ) THEN RAISE EXCEPTION 'PRINT_VERSION_CONFLICT'; END IF;
      INSERT INTO public.erp_print_snapshot_archive(snapshot_id, order_no, version, created_at, record)
      VALUES (entry->>'snapshotId', entry->>'orderNo', (entry->>'version')::integer, (entry->>'createdAt')::timestamptz, entry);
    END IF;
  END LOOP;
END;
$$;

-- Prevent a concurrent runtime commit from slipping between backfill and trigger creation.
LOCK TABLE public.erp_runtime_state IN SHARE ROW EXCLUSIVE MODE;
-- Existing retained rows are copied without changing the runtime state.
SELECT public.erp_archive_print_rows(coalesce(documents->'erp-phase4b-store.json'->'printSnapshots', '[]'::jsonb))
FROM public.erp_runtime_state WHERE id = TRUE;

CREATE FUNCTION public.erp_archive_runtime_print_snapshots()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.documents->'erp-phase4b-store.json'->'printSnapshots'
     IS DISTINCT FROM OLD.documents->'erp-phase4b-store.json'->'printSnapshots' THEN
    PERFORM public.erp_archive_print_rows(coalesce(NEW.documents->'erp-phase4b-store.json'->'printSnapshots', '[]'::jsonb), TRUE);
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER erp_runtime_archive_print_snapshots
  BEFORE UPDATE OF documents ON public.erp_runtime_state
  FOR EACH ROW EXECUTE FUNCTION public.erp_archive_runtime_print_snapshots();

-- A dedicated entry point makes the new application fail closed when this
-- migration is absent; the archive trigger and original validated commit run
-- in the same database transaction.
CREATE FUNCTION public.erp_commit_print_runtime_state(expected_revision BIGINT, changes JSONB)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT (changes ? 'erp-phase4b-store.json') THEN RAISE EXCEPTION 'INVALID_PRINT_COMMIT'; END IF;
  RETURN public.erp_commit_runtime_state(expected_revision, changes);
END;
$$;

-- Explicit service-only read with bounded, stable pagination; no PII is sent to
-- unauthenticated or customer clients. The API must enforce its own role checks.
CREATE FUNCTION public.erp_list_print_snapshot_archive(p_order_no TEXT, p_before TIMESTAMPTZ DEFAULT NULL, p_before_id TEXT DEFAULT NULL, p_limit INTEGER DEFAULT 50)
RETURNS SETOF JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT record FROM public.erp_print_snapshot_archive
  WHERE order_no = p_order_no AND (p_before IS NULL OR (created_at, snapshot_id) < (p_before, coalesce(p_before_id, '')))
  ORDER BY created_at DESC, snapshot_id DESC LIMIT least(greatest(p_limit, 1), 100);
$$;

REVOKE ALL ON FUNCTION public.erp_archive_print_rows(JSONB, BOOLEAN) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.erp_archive_runtime_print_snapshots() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.erp_print_archive_immutable() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.erp_commit_print_runtime_state(BIGINT, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.erp_list_print_snapshot_archive(TEXT, TIMESTAMPTZ, TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.erp_commit_print_runtime_state(BIGINT, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION public.erp_list_print_snapshot_archive(TEXT, TIMESTAMPTZ, TEXT, INTEGER) TO service_role;
COMMIT;
