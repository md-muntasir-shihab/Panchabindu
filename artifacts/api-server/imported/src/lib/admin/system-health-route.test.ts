import test from 'node:test';
import assert from 'node:assert/strict';
import { GET, type SystemHealthResponse } from '../../../app/api/admin/system-health/route';
import { ADMIN_SESSION_COOKIE_NAME, createAdminSession } from '../security/crypto-session';
import { readAdminStore } from './phase4a-service';

test('health separates configuration from probes and never sends a provider test message or push', async () => {
  assert.ok(process.env.PANCHABINDU_UNIT_FIXTURE);
  const url = 'http://localhost/api/admin/system-health';
  assert.equal((await GET(new Request(url) as never)).status, 403);
  const admin = readAdminStore().users.find(u => u.roleSlug === 'super_admin')!;
  const { token } = createAdminSession({ userId: admin.userId, username: admin.username, roleSlug: admin.roleSlug });
  const check = async () => {
    const res = await GET(new Request(url, { headers: { cookie: `${ADMIN_SESSION_COOKIE_NAME}=${token}` } }) as never);
    assert.equal(res.status, 200);
    return await res.json() as SystemHealthResponse;
  };
  const before = await check();
  assert.equal(before.checks.find(c => c.key === 'google_sheets_sync')?.status, 'not_configured');
  // The runner discards this process and its entire environment after this file.
  Object.assign(process.env, { GOOGLE_SHEETS_APPS_SCRIPT_URL: 'https://fixture.invalid/sheets', STEADFAST_API_KEY: 'fixture-courier', RESEND_API_KEY: 'fixture-mail', CRON_SECRET: 'fixture-cron' });
  assert.equal((await check()).checks.find(c => c.key === 'google_sheets_sync')?.status, 'warning');
  process.env.GOOGLE_SHEETS_SHARED_SECRET = 'fixture-shared';
  const after = await check();
  assert.deepEqual(after.checks.filter(c => c.status === 'healthy').map(c => c.key), ['vercel_runtime']);
  assert.deepEqual(after.checks.filter(c => c.status === 'unverified').map(c => c.key).sort(),
    ['courier_apis', 'cron_security', 'google_sheets_sync', 'messaging_gateways']);
  assert.equal(after.summary.unverified, 4);
  assert.equal(Object.values(after.summary).reduce((a, b) => a + b, 0), after.checks.length);
  assert.doesNotMatch(JSON.stringify(after), /fixture-(mail|courier|shared|cron)/);
});