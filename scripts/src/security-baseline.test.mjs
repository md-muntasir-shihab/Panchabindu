import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (file) => readFile(new URL(file, root), 'utf8');

test('Vercel prevents foreign framing without blocking same-origin print frames', async () => {
  const config = JSON.parse(await read('vercel.json'));
  const headers = Object.fromEntries(config.headers.find(x => x.source === '/(.*)').headers.map(x => [x.key, x.value]));
  assert.equal(headers['X-Frame-Options'], 'SAMEORIGIN');
  assert.match(headers['Content-Security-Policy'], /(?:^|; )frame-ancestors 'self'(?:;|$)/);
  assert.match(headers['Content-Security-Policy'], /https:\/\/connect.facebook.net/);
  assert.match(headers['Content-Security-Policy'], /https:\/\/\*\.supabase.co/);
  assert.equal(config.rewrites.find(x => x.source === '/api/:group/:path*').destination, '/api/__gateway?__pb_group=:group&__pb_path=:path*');
});

test('API production framing policy agrees with the edge policy', async () => {
  const app = await read('artifacts/api-server/src/app.ts');
  assert.match(app, /process\.env\.NODE_ENV === "production" \? \["frame-ancestors 'self'"\]/);
  assert.match(app, /if \(process\.env\.NODE_ENV === "production"\) \{\s*res\.setHeader\("X-Frame-Options", "SAMEORIGIN"\)/);
});

test('database hardening only changes future object defaults', async () => {
  const sql = await read('artifacts/api-server/supabase/migrations/0013_future_public_objects_least_privilege.sql');
  assert.equal((sql.match(/ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public/g) || []).length, 2);
  assert.match(sql, /ON TABLES FROM PUBLIC, anon, authenticated/);
  assert.match(sql, /ON SEQUENCES FROM PUBLIC, anon, authenticated/);
  assert.doesNotMatch(sql, /DROP |DELETE FROM |TRUNCATE |ALTER TABLE |ON ALL TABLES/i);
});
