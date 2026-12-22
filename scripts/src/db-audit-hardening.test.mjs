import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MIGRATIONS_DIR = path.join(ROOT, 'artifacts/api-server/supabase/migrations');
const SEED_PATH = path.join(ROOT, 'artifacts/api-server/supabase/seed.sql');
const RUNTIME_SEED_PATH = path.join(ROOT, 'scripts/database/runtime-state-seed.json');

async function setupStubbedDb() {
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
    CREATE TABLE auth.users (id UUID PRIMARY KEY, email TEXT);
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID LANGUAGE sql STABLE AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    CREATE OR REPLACE FUNCTION auth.jwt() RETURNS JSONB LANGUAGE sql STABLE AS $$
      SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
    $$;

    CREATE SCHEMA storage;
    GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
    CREATE TABLE storage.buckets (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      public BOOLEAN NOT NULL DEFAULT FALSE,
      file_size_limit BIGINT,
      allowed_mime_types TEXT[]
    );
    CREATE TABLE storage.objects (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      bucket_id TEXT REFERENCES storage.buckets(id),
      name TEXT NOT NULL,
      owner UUID
    );
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO anon, authenticated, service_role;
  `);
  return db;
}

test('0001-0014 replay cleanly on fresh unseeded DB, seed.sql sets metro thana flags, and 0014 invariants + RLS hold', async () => {
  const db = await setupStubbedDb();
  try {
    // 1. REG-022: Fresh unseeded replay of ALL migrations 0001..0014 must succeed without FK failure.
    const files = (await fs.readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      let sql = await fs.readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
      if (file.startsWith('0001_')) {
        sql = sql.replace(/CREATE EXTENSION IF NOT EXISTS "[^"]+";/g, '');
      }
      await db.exec(sql);
    }

    // 2. REG-022: seed.sql sets is_metropolitan_thana=TRUE for all 108 metro thanas and zero literal 'null' URLs.
    await db.exec(await fs.readFile(SEED_PATH, 'utf8'));
    const geoStats = (await db.query(`
      SELECT count(*)::int AS total,
             count(*) FILTER (WHERE is_metropolitan_thana)::int AS metro_true,
             count(*) FILTER (WHERE NOT is_metropolitan_thana)::int AS official_false,
             count(*) FILTER (WHERE url = 'null')::int AS literal_null_url
      FROM public.upazilas
    `)).rows[0];
    assert.deepEqual(geoStats, { total: 607, metro_true: 108, official_false: 499, literal_null_url: 0 });

    // 3. REG-026: Every custom public function pins search_path = public, pg_temp.
    const unpinned = (await db.query(`
      SELECT p.proname
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND (p.proname LIKE 'fn_%' OR p.proname LIKE 'erp_%')
        AND (p.proconfig IS NULL OR NOT ('search_path=public, pg_temp' = ANY(p.proconfig)))
    `)).rows;
    assert.deepEqual(unpinned, []);

    // 4. REG-020 & REG-021: Runtime state validation, immutability, and O(N) commit performance.
    const runtimeSeed = JSON.parse(await fs.readFile(RUNTIME_SEED_PATH, 'utf8'));
    // Ensure self-contained fixture rows exist even after REG-023 scrubs demo data from runtime-state-seed.json.
    if (!runtimeSeed['erp-store.json'].products.length) {
      runtimeSeed['erp-store.json'].products.push({
        productId: '00000000-0000-4000-8000-000000000199',
        vendorId: '00000000-0000-4000-8000-000000000999',
        categoryId: 'cat-test',
        slug: 'pglite-test-product',
        nameBn: 'টেস্ট',
        nameEn: 'Test',
        variants: [{
          variantId: '00000000-0000-4000-8000-000000000299',
          publicSku: 'TEST-SKU-1',
          supplierCostPoisha: 10000,
          supplierProfitPoisha: 2000,
          supplierPayablePoisha: 12000,
          platformMarginPoisha: 3000,
          salePricePoisha: 15000,
          stockOnHand: 5,
          stockReserved: 1,
          stockAvailable: 4,
        }],
      });
    }
    if (!runtimeSeed['erp-phase4b-store.json'].courierRemittanceLedger.length) {
      runtimeSeed['erp-phase4b-store.json'].courierRemittanceLedger.push({
        id: 'rem-test-1',
        orderNo: 'ORD-TEST-1',
        remittedAmountPoisha: 10000,
        createdAt: '2026-12-15T00:00:00.000Z',
      });
    }
    if (!runtimeSeed['erp-phase4b-store.json'].vendorLedger.length) {
      runtimeSeed['erp-phase4b-store.json'].vendorLedger.push({
        id: 'vled-test-1',
        vendorId: '00000000-0000-4000-8000-000000000999',
        amountPoisha: 12000,
        createdAt: '2026-12-15T00:00:00.000Z',
      });
    }
    if (!runtimeSeed['erp-admin-store.json'].auditLogs.length) {
      runtimeSeed['erp-admin-store.json'].auditLogs.push({
        id: 'aud-test-1',
        actorUserId: 'usr-super-admin',
        actorUsername: 'admin',
        actorRole: 'super_admin',
        actionCode: 'TEST_INIT',
        targetType: 'system',
        targetId: 'test',
        summaryBn: 'test',
        metadata: {},
        createdAt: '2026-12-15T00:00:00.000Z',
      });
    }
    await db.query('SELECT public.erp_initialize_runtime_state($1::jsonb)', [JSON.stringify(runtimeSeed)]);

    // 4a. stockAvailable != stockOnHand - stockReserved must be rejected.
    const s1 = (await db.query('SELECT public.erp_read_runtime_state() AS st')).rows[0].st;
    const badStock = structuredClone(s1.documents['erp-store.json']);
    badStock.products[0].variants[0].stockOnHand = 5;
    badStock.products[0].variants[0].stockReserved = 1;
    badStock.products[0].variants[0].stockAvailable = 99;
    await assert.rejects(
      db.query('SELECT public.erp_commit_runtime_state($1::bigint, $2::jsonb)', [
        s1.revision,
        JSON.stringify({ 'erp-store.json': badStock }),
      ]),
      /INVALID_RUNTIME_PRICE_OR_STOCK/
    );

    // 4b. courierRemittanceLedger deletion must be rejected.
    const badRemittance = structuredClone(s1.documents['erp-phase4b-store.json']);
    badRemittance.courierRemittanceLedger = [];
    await assert.rejects(
      db.query('SELECT public.erp_commit_runtime_state($1::bigint, $2::jsonb)', [
        s1.revision,
        JSON.stringify({ 'erp-phase4b-store.json': badRemittance }),
      ]),
      /COURIER_REMITTANCE_IMMUTABLE/
    );

    // 4c. auditLogs and vendorLedger deletion still rejected via O(N) EXCEPT ALL.
    const badAudit = structuredClone(s1.documents['erp-admin-store.json']);
    badAudit.auditLogs = [];
    await assert.rejects(
      db.query('SELECT public.erp_commit_runtime_state($1::bigint, $2::jsonb)', [
        s1.revision,
        JSON.stringify({ 'erp-admin-store.json': badAudit }),
      ]),
      /AUDIT_IMMUTABLE/
    );

    const badVendorLedger = structuredClone(s1.documents['erp-phase4b-store.json']);
    badVendorLedger.vendorLedger = [];
    await assert.rejects(
      db.query('SELECT public.erp_commit_runtime_state($1::bigint, $2::jsonb)', [
        s1.revision,
        JSON.stringify({ 'erp-phase4b-store.json': badVendorLedger }),
      ]),
      /VENDOR_LEDGER_IMMUTABLE/
    );

    // 4d. O(N) commit performance: populate 800 auditLogs + 1,600 analyticsEvents, then time an unrelated commit.
    const bigAdmin = structuredClone(s1.documents['erp-admin-store.json']);
    while (bigAdmin.auditLogs.length < 800) {
      bigAdmin.auditLogs.push({
        id: `aud-perf-${bigAdmin.auditLogs.length}`,
        actorUserId: 'usr-super-admin',
        actorUsername: 'admin',
        actorRole: 'super_admin',
        actionCode: 'PERF_CHECK',
        targetType: 'system',
        targetId: 'perf',
        summaryBn: 'perf',
        metadata: {},
        createdAt: '2026-12-15T00:00:00.000Z',
      });
    }
    const bigPhase6 = structuredClone(s1.documents['erp-phase6-store.json']);
    bigPhase6.analyticsEvents = Array.from({ length: 1600 }, (_, i) => ({
      euid: `ev-${i}`, ts: 1765700000000 + i, kind: 'pv', path: '/', sid: 's1',
    }));
    await db.query('SELECT public.erp_commit_runtime_state($1::bigint, $2::jsonb)', [
      s1.revision,
      JSON.stringify({ 'erp-admin-store.json': bigAdmin, 'erp-phase6-store.json': bigPhase6 }),
    ]);

    const s2 = (await db.query('SELECT public.erp_read_runtime_state() AS st')).rows[0].st;
    const started = performance.now();
    await db.query('SELECT public.erp_commit_runtime_state($1::bigint, $2::jsonb)', [
      s2.revision,
      JSON.stringify({ 'erp-security-sessions.json': s2.documents['erp-security-sessions.json'] }),
    ]);
    const elapsedMs = performance.now() - started;
    assert.ok(elapsedMs < 250, `Expected unrelated commit < 250ms, got ${Math.round(elapsedMs)}ms`);

    // 5. REG-025: Hardened relational RLS policies & require_2fa_override.
    const uidVendor = '22222222-2222-4222-8222-222222222222';
    const uidMkt = '33333333-3333-4333-8333-333333333333';
    const vndA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    await db.exec(`
      INSERT INTO auth.users (id, email) VALUES
        ('${uidVendor}', 'v@test.local'),
        ('${uidMkt}', 'm@test.local');
      INSERT INTO public.vendors (id, code, business_name, owner_name, phone, status)
        VALUES ('${vndA}', 'VND-RLS-A', 'Vendor A', 'Owner A', '01700099901', 'active');
      INSERT INTO public.users_profile (id, username, internal_email, display_name, role_id, vendor_id, must_change_password, totp_enrolled, require_2fa_override, is_active) VALUES
        ('${uidVendor}', 'v_rls', 'v@test.local', 'Vendor A', (SELECT id FROM public.roles WHERE slug='vendor'), '${vndA}', false, false, false, true),
        ('${uidMkt}', 'm_rls', 'm@test.local', 'Marketing', (SELECT id FROM public.roles WHERE slug='marketing_manager'), NULL, false, true, NULL, true);
      GRANT SELECT, INSERT, UPDATE, DELETE ON public.payout_requests, public.customers TO authenticated;
    `);

    // 5a. Vendor with require_2fa_override=false at aal1 resolves role='vendor' and cannot forge status='paid'
    await db.exec(`
      SET ROLE authenticated;
      SELECT set_config('request.jwt.claim.sub', '${uidVendor}', false);
      SELECT set_config('request.jwt.claims', '{"aal":"aal1"}', false);
    `);
    const resolvedRole = (await db.query('SELECT public.fn_current_role_slug() AS r')).rows[0].r;
    assert.equal(resolvedRole, 'vendor');
    await assert.rejects(
      db.query(`INSERT INTO public.payout_requests (request_no, vendor_id, requested_amount_poisha, status, payment_trx_id, paid_at)
                VALUES ('PAY-FORGE-1', '${vndA}', 50000, 'paid', 'FAKE', NOW())`),
      /row-level security/i
    );
    await db.query(`INSERT INTO public.payout_requests (request_no, vendor_id, requested_amount_poisha, status)
                    VALUES ('PAY-VALID-1', '${vndA}', 50000, 'requested')`);
    await db.exec('RESET ROLE;');

    // 5b. marketing_manager cannot DELETE customers
    await db.exec(`
      INSERT INTO public.customers (id, phone, name) VALUES ('ffffffff-ffff-4fff-8fff-fffffffffff9', '01799990001', 'Cust X');
      SET ROLE authenticated;
      SELECT set_config('request.jwt.claim.sub', '${uidMkt}', false);
      SELECT set_config('request.jwt.claims', '{"aal":"aal2"}', false);
    `);
    const delRes = await db.query(`DELETE FROM public.customers WHERE phone = '01799990001' RETURNING id`);
    assert.equal(delRes.rows.length, 0);
    await db.exec('RESET ROLE;');

    // 6. 0016: Zero SECURITY DEFINER views remain in public schema, and direct anon/authenticated
    //    SELECT on public.v_public_site_settings is revoked while service_role retains access.
    const securityDefinerViews = (await db.query(`
      SELECT c.relname
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relkind = 'v'
        AND (c.reloptions IS NULL OR NOT ('security_invoker=true' = ANY(c.reloptions)))
    `)).rows;
    assert.deepEqual(securityDefinerViews, []);

    const viewPrivs = (await db.query(`
      SELECT
        has_table_privilege('anon', 'public.v_public_site_settings', 'SELECT') AS anon_can_select,
        has_table_privilege('authenticated', 'public.v_public_site_settings', 'SELECT') AS auth_can_select,
        has_table_privilege('service_role', 'public.v_public_site_settings', 'SELECT') AS service_can_select
    `)).rows[0];
    assert.deepEqual(viewPrivs, {
      anon_can_select: false,
      auth_can_select: false,
      service_can_select: true,
    });

    await db.exec('SET ROLE service_role;');
    const settingsRows = (await db.query('SELECT id FROM public.v_public_site_settings')).rows;
    assert.equal(settingsRows.length, 1);
    assert.equal(settingsRows[0].id, 1);
    await db.exec('RESET ROLE;');
  } finally {
    await db.close();
  }
});
