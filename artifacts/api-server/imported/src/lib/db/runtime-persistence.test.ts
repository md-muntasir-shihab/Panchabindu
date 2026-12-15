import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { withRuntimePersistence, onRuntimeRollback } from './runtime-persistence';
import { readLocalJsonStore, writeLocalJsonStore } from './local-json-store';
import { getPersistenceRuntimeMode } from '../supabase/admin';

test('request transactions commit complete documents and roll back failures', async () => {
  const original = process.cwd();
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'panchabindu-transactions-'));
  process.chdir(fixture);
  try {
    const file = path.join(fixture, '.data/erp-store.json');
    const audit = path.join(fixture, '.data/erp-admin-store.json');
    await withRuntimePersistence(() => { writeLocalJsonStore(file, { rows: [1] }); writeLocalJsonStore(audit, { rows: [1] }); });
    let cleaned = false;
    await assert.rejects(withRuntimePersistence(() => {
      writeLocalJsonStore(file, { rows: [2] }); writeLocalJsonStore(audit, { rows: [2] });
      onRuntimeRollback(async () => { cleaned = true; });
      throw new Error('synthetic failure');
    }), /synthetic failure/);
    assert.equal(cleaned, true);
    assert.deepEqual(readLocalJsonStore(file, { arrays: ['rows'] }), { rows: [1] });
    assert.deepEqual(readLocalJsonStore(audit, { arrays: ['rows'] }), { rows: [1] });
    await withRuntimePersistence(() => { writeLocalJsonStore(file, { rows: [3] }); return Response.json({ success: false }); });
    assert.deepEqual(readLocalJsonStore(file, { arrays: ['rows'] }), { rows: [1] });
    assert.equal(fs.existsSync(path.join(fixture, '.data/transaction-recovery.json')), false);
  } finally { process.chdir(original); fs.rmSync(fixture, { recursive: true, force: true }); }
});

test('simultaneous local requests cannot lose stock updates', async () => {
  const original = process.cwd();
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'panchabindu-concurrency-'));
  process.chdir(fixture);
  try {
    const file = path.join(fixture, '.data/erp-store.json');
    writeLocalJsonStore(file, { available: 1, orders: [] });
    const attempts = await Promise.all(Array.from({ length: 12 }, () => withRuntimePersistence(async () => {
      const state = readLocalJsonStore<{ available: number; orders: number[] }>(file, { arrays: ['orders'] })!;
      await new Promise(resolve => setTimeout(resolve, 1));
      if (!state.available) return false;
      state.available--;
      state.orders.push(1);
      writeLocalJsonStore(file, state);
      return true;
    })));
    assert.equal(attempts.filter(Boolean).length, 1);
    assert.deepEqual(readLocalJsonStore(file, { arrays: ['orders'] }), { available: 0, orders: [1] });
  } finally { process.chdir(original); fs.rmSync(fixture, { recursive: true, force: true }); }
});

test('Vercel and legacy demo flags cannot unlock production JSON persistence', () => {
  const keys = ['NODE_ENV', 'VERCEL', 'VERCEL_ENV', 'ALLOW_DEMO_JSON_PERSISTENCE'];
  const prior = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  try {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    process.env.ALLOW_DEMO_JSON_PERSISTENCE = 'true';
    for (const flag of ['VERCEL', 'VERCEL_ENV']) {
      process.env[flag] = '1';
      assert.equal(getPersistenceRuntimeMode(), 'blocked_production_json');
      delete process.env[flag];
    }
    assert.equal(getPersistenceRuntimeMode(), 'blocked_production_json');
  } finally {
    for (const key of keys) if (prior[key] === undefined) delete process.env[key]; else process.env[key] = prior[key];
  }
});

test('production defaults to Postgres when mode is unset, without enabling JSON fallback', async () => {
  const { usesPostgresPersistence } = await import('./runtime-persistence');
  const keys = ['NODE_ENV', 'PANCHABINDU_PERSISTENCE', 'SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'];
  const prior = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  try {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    delete process.env.PANCHABINDU_PERSISTENCE;
    delete process.env.SUPABASE_URL; delete process.env.NEXT_PUBLIC_SUPABASE_URL; delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    assert.equal(usesPostgresPersistence(), true);
    await assert.rejects(withRuntimePersistence(() => {}), /DATABASE_NOT_CONFIGURED/);
    process.env.PANCHABINDU_PERSISTENCE = 'json';
    assert.equal(usesPostgresPersistence(), false);
    await assert.rejects(withRuntimePersistence(() => {}), /PRODUCTION_DATABASE_REQUIRED/);
  } finally {
    for (const key of keys) if (prior[key] === undefined) delete process.env[key]; else process.env[key] = prior[key];
  }
});

test('rate-limit counters persist across 4xx rejections while business writes roll back', async () => {
  const { checkRateLimit, resetRateLimitsForTest } = await import('../security/crypto-session');
  const original = process.cwd();
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'panchabindu-ratelimit-4xx-'));
  process.chdir(fixture);
  resetRateLimitsForTest();
  try {
    const storeFile = path.join(fixture, '.data/erp-store.json');
    const sessionFile = path.join(fixture, '.data/erp-security-sessions.json');
    await withRuntimePersistence(() => {
      writeLocalJsonStore(storeFile, { rows: [1] });
    });

    const response = await withRuntimePersistence(() => {
      const rl = checkRateLimit('checkout:test-4xx-key', 2, 60_000, 1_000_000);
      assert.equal(rl.allowed, true);
      // Business mutation before a 400 rejection must still roll back.
      writeLocalJsonStore(storeFile, { rows: [999] });
      return Response.json({ success: false, errorBn: 'অবৈধ তথ্য' }, { status: 400 });
    });
    assert.equal(response.status, 400);
    assert.deepEqual(readLocalJsonStore(storeFile, { arrays: ['rows'] }), { rows: [1] });
    assert.equal(fs.existsSync(sessionFile), true, 'erp-security-sessions.json should persist rateLimits on 4xx');
    const persisted = JSON.parse(fs.readFileSync(sessionFile, 'utf8')) as {
      rateLimits?: Record<string, { timestamps: number[] }>;
    };
    const entries = Object.values(persisted.rateLimits ?? {});
    assert.equal(entries.length, 1);
    assert.deepEqual(entries[0]?.timestamps, [1_000_000]);
  } finally {
    resetRateLimitsForTest();
    process.chdir(original);
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});

test('getClientIpFromRequest auto-trusts Vercel headers and requires explicit opt-in elsewhere', async () => {
  const { getClientIpFromRequest } = await import('../security/crypto-session');
  const keys = ['PANCHABINDU_TRUST_PROXY_HEADERS', 'VERCEL', 'VERCEL_ENV'];
  const prior = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  try {
    for (const key of keys) delete process.env[key];
    const spoofed = new Request('http://localhost/api/orders', {
      headers: {
        'x-forwarded-for': '203.0.113.9, 10.0.0.1',
        'x-vercel-forwarded-for': '198.51.100.42',
        'x-real-ip': '192.0.2.5',
      },
    });
    assert.equal(getClientIpFromRequest(spoofed), 'untrusted-proxy');

    process.env.PANCHABINDU_TRUST_PROXY_HEADERS = '1';
    assert.equal(getClientIpFromRequest(spoofed), '203.0.113.9');

    delete process.env.PANCHABINDU_TRUST_PROXY_HEADERS;
    process.env.VERCEL = '1';
    assert.equal(getClientIpFromRequest(spoofed), '198.51.100.42');

    process.env.PANCHABINDU_TRUST_PROXY_HEADERS = '0';
    assert.equal(getClientIpFromRequest(spoofed), 'untrusted-proxy');
  } finally {
    for (const key of keys) {
      if (prior[key] === undefined) delete process.env[key];
      else process.env[key] = prior[key];
    }
  }
});

test('Postgres mode retries pure write conflicts up to 2 times and distinguishes read errors from uninitialized state', async () => {
  const keys = ['PANCHABINDU_PERSISTENCE', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'];
  const prior = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  const originalFetch = globalThis.fetch;
  try {
    process.env.PANCHABINDU_PERSISTENCE = 'postgres';
    process.env.SUPABASE_URL = 'https://unit-test.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'unit-test-service-key';

    // 1. Read RPC failure throws DATABASE_READ_FAILED (not DATABASE_INITIALIZATION_REQUIRED).
    globalThis.fetch = (async () => Response.json({ message: 'upstream 503' }, { status: 503 })) as typeof fetch;
    await assert.rejects(withRuntimePersistence(() => 'ok'), /DATABASE_READ_FAILED/);

    // 2. Write conflict retries automatically when no external rollback hooks were registered.
    let commitCalls = 0;
    let opCalls = 0;
    globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/rpc/erp_read_runtime_state')) {
        return Response.json({
          revision: String(1 + commitCalls),
          documents: { 'erp-store.json': { count: commitCalls } },
        });
      }
      if (url.endsWith('/rpc/erp_commit_runtime_state')) {
        commitCalls++;
        if (commitCalls === 1) return Response.json({ message: 'DATABASE_WRITE_CONFLICT' }, { status: 409 });
        return Response.json(String(commitCalls + 1));
      }
      return Response.json({});
    }) as typeof fetch;

    const result = await withRuntimePersistence(() => {
      opCalls++;
      writeLocalJsonStore('.data/erp-store.json', { count: opCalls });
      return `attempt-${opCalls}`;
    });
    assert.equal(result, 'attempt-2');
    assert.equal(commitCalls, 2);
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of keys) {
      if (prior[key] === undefined) delete process.env[key];
      else process.env[key] = prior[key];
    }
  }
});
