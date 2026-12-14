import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = path.join(repoRoot, 'scripts/uptime-check.mjs');

// Routes are switchable so each test can simulate a different production state.
function createSite() {
  const state = { healthz: 200, keepAlive: 200 };
  const server = http.createServer((req, res) => {
    const json = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (req.url === '/') {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<!doctype html><title>Panchabindu</title><p>shop</p>');
      return;
    }
    if (req.url === '/api/healthz') {
      if (state.healthz !== 200) return json(state.healthz, { error: 'down' });
      return json(200, { status: 'ok' });
    }
    if (req.url === '/api/diagnostics') return json(200, { status: 'ok' });
    if (req.url === '/api/health') {
      if (state.keepAlive !== 200) return json(state.keepAlive, { error: 'database unavailable' });
      return json(200, {
        status: 'ok',
        keepAlive: true,
        database: { mode: 'postgres', configured: true, active: true, readMs: 12 },
      });
    }
    res.writeHead(404);
    res.end('not found');
  });
  return { state, server };
}

async function withSite(fn) {
  const { state, server } = createSite();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn({ state, base });
  } finally {
    server.close();
    await once(server, 'close');
  }
}

function probeEnv(base) {
  const env = { ...process.env, UPTIME_BASE_URL: base };
  delete env.GITHUB_STEP_SUMMARY;
  delete env.GITHUB_OUTPUT;
  return env;
}

test('pings the Supabase keep-alive endpoint and stays green', async () => {
  await withSite(async ({ base }) => {
    const { stdout } = await run(process.execPath, [SCRIPT], { env: probeEnv(base) });
    assert.match(stdout, /keep-alive/);
    assert.match(stdout, /postgres, active, 12ms/);
    assert.match(stdout, /All checks healthy/);
  });
});

test('a failing keep-alive ping is reported but never fails the run', async () => {
  await withSite(async ({ state, base }) => {
    state.keepAlive = 503;
    const { stdout } = await run(process.execPath, [SCRIPT], { env: probeEnv(base) });
    assert.match(stdout, /keep-alive/);
    assert.match(stdout, /All checks healthy/);
    assert.doesNotMatch(stdout, /Unhealthy:/);
  });
});

test('a failing gating check still fails the run', async () => {
  await withSite(async ({ state, base }) => {
    state.healthz = 500;
    await assert.rejects(
      () => run(process.execPath, [SCRIPT], { env: probeEnv(base) }),
      (error) => {
        assert.equal(error.code, 1);
        assert.match(String(error.stderr), /Unhealthy: health/);
        return true;
      },
    );
  });
});

test('an extra hostname that does not resolve never fails the run or pages', async () => {
  await withSite(async ({ base }) => {
    // "nonexistent.invalid" is reserved by RFC 2606 and can never resolve, so this reproduces the
    // lapsed-custom-domain case that produced days of false "production is down" issues.
    const env = { ...probeEnv(base), UPTIME_EXTRA_HOSTS: 'nonexistent.invalid' };
    const { stdout } = await run(process.execPath, [SCRIPT], { env });
    assert.match(stdout, /extra:nonexistent\.invalid/);
    assert.match(stdout, /host not attached to this deployment/);
    assert.match(stdout, /All checks healthy\./);
    // The run stays green: no exit code 1, no "Unhealthy:" line.
    assert.doesNotMatch(stdout, /Unhealthy:/);
  });
});

// Vercel's Security Checkpoint answers 429 to automated traffic. That is not an outage, so it must
// not open a tracking issue every 15 minutes.
test('a 429 rate limit or bot challenge does not fail the run', async () => {
  await withSite(async ({ state, base }) => {
    state.healthz = 429;
    const { stdout } = await run(process.execPath, [SCRIPT], { env: probeEnv(base) });
    assert.match(stdout, /health.*challenge/s);
    assert.match(stdout, /All checks healthy/);
    assert.doesNotMatch(stdout, /Unhealthy:/);
  });
});

test('a genuine failure of the configured base URL still fails the run', async () => {
  await withSite(async ({ state, base }) => {
    state.healthz = 503;
    await assert.rejects(
      () => run(process.execPath, [SCRIPT], { env: { ...probeEnv(base), UPTIME_EXTRA_HOSTS: '' } }),
      (error) => {
        assert.equal(error.code, 1);
        assert.match(String(error.stderr), /Unhealthy: health/);
        return true;
      },
    );
  });
});
