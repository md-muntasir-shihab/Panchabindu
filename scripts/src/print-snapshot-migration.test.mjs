import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

// Exercise the real migration and triggers against an isolated Postgres-compatible database.
// The minimal runtime commit stub models the locked revision update; the full runtime schema
// and production Supabase installation are separately validated at deployment.
test('snapshot archive backfills, appends atomically, paginates and rejects tampering', async () => {
  const db = new PGlite();
  try {
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
      CREATE TABLE public.erp_runtime_state (id boolean PRIMARY KEY, revision bigint NOT NULL, documents jsonb NOT NULL);
      INSERT INTO public.erp_runtime_state VALUES (true, 1, '{"erp-phase4b-store.json":{"printSnapshots":[{"snapshotId":"snap-0000000000000001","orderNo":"ORD-1","version":1,"createdAt":"2026-12-09T10:00:00Z"}]}}');
      CREATE FUNCTION public.erp_commit_runtime_state(expected_revision bigint, changes jsonb) RETURNS text LANGUAGE plpgsql AS $$
      BEGIN
        UPDATE public.erp_runtime_state SET documents = documents || changes, revision = revision + 1 WHERE id = true AND revision = expected_revision;
        IF NOT FOUND THEN RAISE EXCEPTION 'DATABASE_WRITE_CONFLICT'; END IF;
        RETURN (expected_revision + 1)::text;
      END; $$;`);
    await db.exec(await fs.readFile(new URL('../../artifacts/api-server/supabase/migrations/0012_print_snapshot_archive.sql', import.meta.url), 'utf8'));
    assert.equal((await db.query('SELECT snapshot_id FROM public.erp_print_snapshot_archive')).rows.length, 1);
    const rows = Array.from({ length: 52 }, (_, index) => ({ snapshotId: `snap-${(index + 2).toString(16).padStart(16, '0')}`, orderNo: 'ORD-1', version: index + 2, createdAt: '2026-12-09T10:01:00Z' }));
    await db.query('SELECT public.erp_commit_print_runtime_state($1,$2::jsonb)', [1, JSON.stringify({ 'erp-phase4b-store.json': { printSnapshots: rows } })]);
    assert.equal((await db.query('SELECT snapshot_id FROM public.erp_print_snapshot_archive')).rows.length, 53);
    const first = await db.query('SELECT public.erp_list_print_snapshot_archive($1, NULL, NULL, 50) AS item', ['ORD-1']);
    assert.equal(first.rows.length, 50);
    const cursor = first.rows.at(-1).item;
    const second = await db.query('SELECT public.erp_list_print_snapshot_archive($1, $2::timestamptz, $3, 50) AS item', ['ORD-1', cursor.createdAt, cursor.snapshotId]);
    assert.equal(second.rows.length, 3);
    assert.equal(new Set([...first.rows, ...second.rows].map((row) => row.item.snapshotId)).size, 53);
    await assert.rejects(db.query('UPDATE public.erp_print_snapshot_archive SET record = record'), /PRINT_ARCHIVE_IMMUTABLE/);
    await assert.rejects(db.query('DELETE FROM public.erp_print_snapshot_archive'), /PRINT_ARCHIVE_IMMUTABLE/);
    await assert.rejects(db.query('SELECT public.erp_commit_print_runtime_state($1,$2::jsonb)', [2, JSON.stringify({ 'erp-phase4b-store.json': { printSnapshots: [{ ...rows[0], version: 999 }] } })]), /PRINT_ARCHIVE_IMMUTABLE/);
    await assert.rejects(db.query('SELECT public.erp_commit_print_runtime_state($1,$2::jsonb)', [2, JSON.stringify({ 'erp-phase4b-store.json': { printSnapshots: [{ ...rows[0], snapshotId: 'snap-9999999999999999' }] } })]), /PRINT_VERSION_CONFLICT/);
    assert.equal(Number((await db.query('SELECT revision FROM public.erp_runtime_state')).rows[0].revision), 2);
    await assert.rejects(db.query('SELECT public.erp_commit_print_runtime_state($1,$2::jsonb)', [1, JSON.stringify({ 'erp-phase4b-store.json': { printSnapshots: rows } })]), /DATABASE_WRITE_CONFLICT/);
    await db.exec('SET ROLE authenticated');
    await assert.rejects(db.query('SELECT * FROM public.erp_print_snapshot_archive'), /permission denied/);
    await assert.rejects(db.query("SELECT public.erp_list_print_snapshot_archive('ORD-1', NULL, NULL, 1)"), /permission denied/);
  } finally { await db.close(); }
});
