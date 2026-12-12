import test from 'node:test';
import assert from 'node:assert/strict';
import { GET } from '../../../app/api/admin/analytics/route';
import { appendAnalyticsEvents } from '../analytics/analytics-repository';
import { readAdminStore } from './phase4a-service';
import { ADMIN_SESSION_COOKIE_NAME, createAdminSession } from '../security/crypto-session';

test('analytics route counts recent heartbeat sessions and distinct returning visitors', async () => {
  const now = Date.now();
  assert.equal(appendAnalyticsEvents([
    { ts: now - 1000, euid: 'a1', type: 'session_start', vid: 'new', sid: 's1', new_visitor: true },
    { ts: now - 2000, euid: 'a2', type: 'session_start', vid: 'new', sid: 's2' },
    { ts: now - 3000, euid: 'a3', type: 'session_start', vid: 'returning', sid: 's3' },
    { ts: now - 1000, euid: 'a4', type: 'heartbeat', vid: 'new', sid: 's1' },
    { ts: now - 10 * 60_000, euid: 'a5', type: 'heartbeat', vid: 'returning', sid: 's3' },
    { ts: now + 60_000, euid: 'a6', type: 'heartbeat', vid: 'future', sid: 'future' },
    { ts: now - 1000, euid: 'a7', type: 'session_start', sid: 'unknown', new_visitor: true },
  ]), true);
  assert.equal((await GET(new Request('http://localhost/api/admin/analytics') as never)).status, 403);
  const admin = readAdminStore().users.find((user) => user.roleSlug === 'super_admin')!;
  const { token } = createAdminSession({ userId: admin.userId, username: admin.username, roleSlug: 'super_admin' });
  const res = await GET(new Request('http://localhost/api/admin/analytics?days=7', {
    headers: { cookie: `${ADMIN_SESSION_COOKIE_NAME}=${token}` },
  }) as never);
  assert.equal(res.status, 200);
  const result = await res.json();
  assert.equal(result.uniqueVisitors, 2);
  assert.equal(result.sessions, 4);
  assert.equal(result.newVisitors, 1);
  assert.equal(result.returningVisitors, 1);
  assert.equal(result.liveNow, 1);
});