// Shared plumbing for the admin HTTP-contract suites (npm run test:admin:*).
//
// Every suite gets its own disposable sandbox server — the same launcher and
// allow-listed environment as the browser audits — so nothing here can reach the
// repository's .data directory or real credentials. Authentication is exercised for
// real (bypass stays off): the super-admin login below is the same request the admin
// panel sends, and every write carries Origin + CSRF exactly like adminFetch().
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fork } from 'node:child_process';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import net from 'node:net';

export const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const ADMIN_USERNAME = 'preview_admin';
export const ADMIN_PASSWORD = 'AdminAudit#2026!Secret99';
/** Password the first-login gate rotates to (the same value the browser audits use). */
export const ROTATED_ADMIN_PASSWORD = 'AdminAuditRotated#2026!99';

const require = createRequire(import.meta.url);

export function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address();
      const port = typeof addr === 'object' && addr ? addr.port : 3355;
      s.close(() => resolve(String(port)));
    });
    s.on('error', reject);
  });
}

/**
 * Boots the sandbox fixture app on a free port with authentication enabled.
 * Resolves with { baseUrl, fixture, stop } once the server reports ready.
 */
export async function startDisposableServer({ label = 'admin-suite', vendorPassword, cronSecret, built = false } = {}) {
  const port = await getFreePort();
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), `panchabindu-${label}-`));
  fs.mkdirSync(path.join(fixture, '.data'), { mode: 0o700 });
  const secret = () => randomBytes(32).toString('hex');
  const child = fork(path.join(REPO_ROOT, 'scripts/src/sandbox-fixture-app.mjs'), [], {
    cwd: fixture,
    execArgv: ['--import', pathToFileURL(require.resolve('tsx/esm')).href],
    env: {
      PATH: process.env.PATH || '',
      HOME: fixture,
      TMPDIR: fixture,
      NODE_ENV: 'development',
      LOG_LEVEL: 'silent',
      PORT: port,
      BASE_PATH: '/',
      TSX_TSCONFIG_PATH: path.join(REPO_ROOT, 'artifacts/api-server/tsconfig.json'),
      PANCHABINDU_SANDBOX_FIXTURE: fixture,
      PANCHABINDU_ISOLATED_PREVIEW: '1',
      PANCHABINDU_TEST_BUILT: built ? '1' : '0',
      PANCHABINDU_PREVIEW_PORT: port,
      PANCHABINDU_PERSISTENCE: 'json',
      PANCHABINDU_ENABLE_SANDBOX_AUTH: '1',
      PANCHABINDU_SANDBOX_DISABLE_2FA: '1',
      PANCHABINDU_BYPASS_AUTH: '0',
      PANCHABINDU_SANDBOX_ADMIN_USERNAME: ADMIN_USERNAME,
      PANCHABINDU_SANDBOX_ADMIN_PASSWORD: ADMIN_PASSWORD,
      PANCHABINDU_SANDBOX_VENDOR_PASSWORD: vendorPassword ?? secret(),
      ...(cronSecret ? { CRON_SECRET: cronSecret } : {}),
      CREDENTIALS_ENCRYPTION_KEY: secret(),
      SESSION_SECRET: secret(),
    },
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });

  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Disposable server startup timeout')), 60_000);
    child.on('message', (msg) => {
      if (msg?.type === 'ready') {
        clearTimeout(timer);
        resolve(msg.port);
      }
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Disposable server exited prematurely (${code})`));
    });
  });

  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    const exited = child.exitCode !== null || child.signalCode !== null
      ? Promise.resolve()
      : new Promise((resolve) => child.once('exit', resolve));
    try {
      child.kill('SIGTERM');
    } catch {
      // already gone
    }
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5000))]);
    // Windows can hold Vite's cache briefly even after the child exits.
    fs.rmSync(fixture, { recursive: true, force: true, maxRetries: 12, retryDelay: 200 });
  };

  try {
    const startedPort = await ready;
    return { baseUrl: `http://127.0.0.1:${startedPort}`, fixture, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}

/** Cookie jar header ("a=1; b=2") from a response, independent of Node version. */
export function cookieHeaderFrom(res) {
  const raw =
    typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : [res.headers.get('set-cookie') || ''];
  return raw
    .map((cookie) => cookie.split(';')[0].trim())
    .filter(Boolean)
    .join('; ');
}

// One login per (server, username) per process: the sandbox's first-login gate rotates
// the password, and repeated logins trip the failed-login lockout — so cache both.
const sessionCache = new Map();
const activePasswords = new Map();

/**
 * Real admin login. Resolves with { username, password, cookie, csrfToken }; when the
 * first-login gate is active the password is rotated (and reported back) first.
 * Calling it again for the same server + user returns the cached session.
 */
export async function loginAdmin(baseUrl, credentials = {}) {
  const username = credentials.username ?? ADMIN_USERNAME;
  const cacheKey = `${baseUrl}|${username}`;
  if (!credentials.password && sessionCache.has(cacheKey)) return sessionCache.get(cacheKey);
  const password = credentials.password ?? activePasswords.get(cacheKey) ?? ADMIN_PASSWORD;
  const res = await fetch(`${baseUrl}/api/admin/auth`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: baseUrl },
    body: JSON.stringify({ action: 'login', username, password }),
  });
  const data = await res.json().catch(() => ({}));
  assert.equal(
    res.status,
    200,
    `login as "${username}" failed: ${res.status} ${data.errorBn ?? data.message ?? ''}`
  );
  let cookie = cookieHeaderFrom(res);
  let csrfToken = data.csrfToken || '';
  let activePassword = password;

  if (data.requiresFirstLoginGate) {
    const rotated = credentials.rotatedPassword ?? ROTATED_ADMIN_PASSWORD;
    const res2 = await fetch(`${baseUrl}/api/admin/auth`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        Cookie: cookie,
        'x-csrf-token': csrfToken,
      },
      body: JSON.stringify({
        action: 'complete_first_login',
        userId: data.user?.userId || 'usr-super-admin',
        currentPassword: password,
        newPassword: rotated,
        totpCode: '000000',
      }),
    });
    assert.equal(res2.status, 200, 'complete_first_login after the first-login gate failed');
    const d2 = await res2.json().catch(() => ({}));
    cookie = cookieHeaderFrom(res2) || cookie;
    csrfToken = d2.csrfToken || csrfToken;
    activePassword = rotated;
    activePasswords.set(cacheKey, rotated);
  }
  assert.ok(cookie, 'login must set a session cookie');
  const session = { username, password: activePassword, cookie, csrfToken };
  sessionCache.set(cacheKey, session);
  return session;
}

/**
 * Authenticated JSON request that mirrors adminFetch(): Origin + CSRF header on
 * writes, JSON body, and a parsed result. `options.csrf: false` deliberately omits
 * the token (negative tests); `options.headers` adds or overrides headers.
 */
export async function adminRequest(baseUrl, session, method, pathname, body, options = {}) {
  const headers = {
    Origin: options.origin ?? baseUrl,
    ...(session?.cookie ? { Cookie: session.cookie } : {}),
    ...options.headers,
  };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.csrf !== false && session?.csrfToken) headers['x-csrf-token'] = session.csrfToken;
  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // non-JSON body (e.g. CSV export) — caller inspects `text`
  }
  return { status: res.status, headers: res.headers, text, json };
}

/** GET /api/admin/workspace for a session, asserting it is an authorized snapshot. */
export async function readWorkspace(baseUrl, session) {
  const res = await adminRequest(baseUrl, session, 'GET', '/api/admin/workspace');
  assert.equal(res.status, 200, `GET /api/admin/workspace -> ${res.status}`);
  assert.equal(res.json.authorized, true);
  return res.json;
}

/**
 * Owns the server for one test file: starts a disposable one in test.before (unless
 * TEST_BASE_URL already points at a running server) and stops it in test.after.
 * Call once at the top level of the test file: `const server = useServer()`.
 */
export function useServer(options = {}) {
  const state = { handle: null, baseUrl: (process.env.TEST_BASE_URL || '').replace(/\/$/, '') };
  test.before(async () => {
    if (state.baseUrl) return;
    state.handle = await startDisposableServer(options);
    state.baseUrl = state.handle.baseUrl;
  });
  test.after(async () => {
    await state.handle?.stop();
  });
  return state;
}

/**
 * Creates a staff (non-super-admin) account through the workspace API and logs in as
 * it, so role gates can be exercised over real sessions. Returns the login session.
 */
export async function createStaffSession(baseUrl, adminSession, { roleSlug = 'marketing_manager' } = {}) {
  const username = `audit_staff_${Date.now().toString(36)}`;
  const password = 'AuditStaff#2026!Pass';
  const created = await adminRequest(
    baseUrl,
    adminSession,
    'POST',
    '/api/admin/workspace',
    {
      operation: 'create_user',
      username,
      email: `${username}@example.com`,
      displayNameBn: 'Audit Staff',
      roleSlug,
      initialPassword: password,
      mustChangePassword: false,
      require2fa: false,
    }
  );
  assert.equal(created.status, 201, `create_user -> ${created.status} ${created.text.slice(0, 200)}`);
  assert.equal(created.json.success, true, created.text.slice(0, 200));
  return loginAdmin(baseUrl, { username, password });
}

