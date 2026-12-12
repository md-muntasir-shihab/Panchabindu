import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { resolveAuthBypassPolicy } from './auth-bypass-policy.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const launcher = path.join(root, 'scripts/src/preview.mjs');

function getLaunchOptions() {
  const candidates = [
    process.env.CHROMIUM_PATH,
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
    '/repl/tools/bin/chromium',
  ].filter(Boolean);
  const executablePath = candidates.find((p) => fs.existsSync(p));
  return executablePath
    ? { executablePath, headless: true, args: ['--no-sandbox'] }
    : { headless: true, args: ['--no-sandbox'] };
}

test('preview refuses production mode', () => {
  const result = spawnSync(process.execPath, [launcher], { env: { ...process.env, NODE_ENV: 'production' }, encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /cannot run as a production/);
});

test('auth bypass policy is strict by default and limited to isolated non-shared previews', () => {
  assert.deepEqual(
    resolveAuthBypassPolicy({ requestedValue: undefined, port: '3100', allowExplicitOptIn: true }),
    { value: '0', blockedReason: null },
  );
  assert.deepEqual(
    resolveAuthBypassPolicy({ requestedValue: 'true', port: '3100', allowExplicitOptIn: true }),
    { value: '0', blockedReason: null },
  );
  assert.deepEqual(
    resolveAuthBypassPolicy({ requestedValue: '1', port: '3100', allowExplicitOptIn: true }),
    { value: '1', blockedReason: null },
  );
  assert.deepEqual(
    resolveAuthBypassPolicy({ requestedValue: '1', port: '3000', allowExplicitOptIn: true }),
    { value: '0', blockedReason: 'shared-preview-port' },
  );
  assert.deepEqual(
    resolveAuthBypassPolicy({ requestedValue: '1', port: '3100', allowExplicitOptIn: false }),
    { value: '0', blockedReason: 'launcher-does-not-allow-bypass' },
  );
});

test('explicit bypass opt-in works only inside the disposable preview fixture', { timeout: 90_000 }, async () => {
  const child = spawn(process.execPath, [launcher], {
    cwd: root,
    env: {
      ...process.env,
      PORT: '0',
      NODE_ENV: 'development',
      PANCHABINDU_BYPASS_AUTH: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  try {
    const port = await new Promise((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error(`Bypass preview startup timed out: ${stderr}`)),
        60_000,
      );
      child.once('exit', (code, signal) => {
        clearTimeout(timeout);
        reject(new Error(`Bypass preview exited (${code ?? signal}): ${stderr}`));
      });
      child.stdout.on('data', () => {
        const match = output.match(/ready on port (\d+)/);
        if (!match) return;
        clearTimeout(timeout);
        resolve(Number(match[1]));
      });
    });
    const base = `http://127.0.0.1:${port}`;
    const workspace = await fetch(`${base}/api/admin/workspace`);
    assert.equal(workspace.status, 200);
    const authState = await fetch(`${base}/api/admin/auth`);
    assert.equal(authState.status, 200);
    const body = await authState.json();
    assert.equal(body.authenticated, true);
    assert.equal(body.isBypassSession, true);
  } finally {
    if (child.exitCode === null) {
      const exited = once(child, 'exit');
      child.kill('SIGTERM');
      await exited;
    }
  }
});

test('preview serves a marked isolated app and same-origin API', { timeout: 120_000 }, async () => {
  const child = spawn(process.execPath, [launcher], {
    cwd: root,
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, PORT: '0', NODE_ENV: 'development', PANCHABINDU_BYPASS_AUTH: '1', PANCHABINDU_PERSISTENCE: 'postgres', SUPABASE_SERVICE_ROLE_KEY: 'fixture-should-not-be-used' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '', stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  let browser;
  try {
    const port = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error(`Preview startup timed out: ${stderr}`)), 60_000);
      child.once('exit', () => { clearTimeout(timeout); reject(new Error(`Preview exited: ${stderr}`)); });
      child.stdout.on('data', chunk => {
        output += chunk;
        const match = output.match(/ready on port (\d+)/);
        if (match) { clearTimeout(timeout); resolve(Number(match[1])); }
      });
    });
    const base = `http://127.0.0.1:${port}`;
    assert.match(output, /ready on port \d+ \(127\.0\.0\.1\)/);
    assert.match(stderr, /Ignoring auth bypass/);
    assert.equal((await fetch(`${base}/api/admin/workspace`)).status, 401);
    const html = await fetch(`${base}/checkout`, { headers: { accept: 'text/html', host: 'preview.example.test' } });
    assert.equal(html.status, 200);
    assert.match(await html.text(), /Demo preview — sample data/);
    const module = await fetch(`${base}/@vite/client`, { headers: { accept: '*/*', host: 'preview.example.test' } });
    assert.match(module.headers.get('content-type'), /javascript/);
    const response = await fetch(`${base}/api/page-data?pagePath=%2F`, { headers: { host: 'preview.example.test' } });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.success, true);
    assert.ok(body.data.props.products.length > 0);
    assert.doesNotMatch(JSON.stringify(body), /fixture-should-not-be-used/);
    const adminWorkspace = await fetch(`${base}/api/admin/workspace`, { headers: { host: 'preview.example.test' } });
    assert.equal(adminWorkspace.status, 401);
    const authState = await fetch(`${base}/api/admin/auth`, { headers: { host: 'preview.example.test' } });
    assert.equal(authState.status, 200);
    assert.equal((await authState.json()).authenticated, false);
    browser = await chromium.launch(getLaunchOptions());
    const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
    await page.goto(base, { waitUntil: 'commit' });
    await page.locator('.storefront-shell').waitFor({ timeout: 100_000 });
    await page.getByText(/ডেমো প্রিভিউ/).waitFor();
    await page.getByRole('button', { name: /কার্টে যোগ( করুন)?|Add to Cart/ }).first().waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    if (child.exitCode === null) { const exited = once(child, 'exit'); child.kill('SIGTERM'); await exited; }
  }
});
