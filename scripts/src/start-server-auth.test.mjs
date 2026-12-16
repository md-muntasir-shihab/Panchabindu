import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const serverEntry = path.join(root, 'server.ts');

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

test('root start server ignores auth bypass and rejects anonymous admin access', { timeout: 60_000 }, async () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'panchabindu-start-auth-'));
  const port = await getFreePort();
  const child = spawn(process.execPath, [serverEntry], {
    cwd: root,
    env: {
      PATH: process.env.PATH || '',
      ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
      HOME: fixture,
      TEMP: fixture,
      TMP: fixture,
      TMPDIR: fixture,
      NODE_ENV: 'development',
      PORT: String(port),
      PANCHABINDU_BYPASS_AUTH: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });

  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`Root server startup timed out. stdout=${stdout} stderr=${stderr}`)),
        30_000,
      );
      const inspect = () => {
        if (!stdout.includes(`Server listening on http://0.0.0.0:${port}`) && !stdout.includes(`Server listening on http://127.0.0.1:${port}`)) return;
        clearTimeout(timer);
        child.off('exit', onExit);
        resolve();
      };
      const onExit = (code, signal) => {
        clearTimeout(timer);
        reject(new Error(`Root server exited before ready (${code ?? signal}). stdout=${stdout} stderr=${stderr}`));
      };
      child.stdout.on('data', inspect);
      child.once('exit', onExit);
      inspect();
    });

    assert.match(
      stderr,
      /PANCHABINDU_BYPASS_AUTH ignored: the root start server always requires authentication/,
    );
    const base = `http://127.0.0.1:${port}`;
    const workspace = await fetch(`${base}/api/admin/workspace`);
    assert.equal(workspace.status, 401);
    const authState = await fetch(`${base}/api/admin/auth`);
    assert.equal(authState.status, 200);
    assert.equal((await authState.json()).authenticated, false);
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill('SIGTERM');
      const force = setTimeout(() => child.kill('SIGKILL'), 5_000);
      try { await exited; } finally { clearTimeout(force); }
    }
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});

test('root start server boots on 0.0.0.0 in Cloud Run production env without Supabase while enforcing strict auth', { timeout: 60_000 }, async () => {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'panchabindu-start-cloudrun-'));
  const port = await getFreePort();
  const child = spawn(process.execPath, [serverEntry], {
    cwd: root,
    env: {
      PATH: process.env.PATH || '',
      ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
      HOME: fixture,
      TEMP: fixture,
      TMP: fixture,
      TMPDIR: fixture,
      NODE_ENV: 'production',
      PANCHABINDU_PERSISTENCE: 'postgres',
      K_SERVICE: 'panchabindu-test',
      PORT: String(port),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });

  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`Cloud Run server startup timed out. stdout=${stdout} stderr=${stderr}`)),
        30_000,
      );
      const inspect = () => {
        if (!stdout.includes(`Server listening on http://0.0.0.0:${port}`)) return;
        clearTimeout(timer);
        child.off('exit', onExit);
        resolve();
      };
      const onExit = (code, signal) => {
        clearTimeout(timer);
        reject(new Error(`Cloud Run server exited before ready (${code ?? signal}). stdout=${stdout} stderr=${stderr}`));
      };
      child.stdout.on('data', inspect);
      child.once('exit', onExit);
      inspect();
    });

    assert.match(stderr, /ephemeral tmpdir JSON fallback/);
    const base = `http://127.0.0.1:${port}`;
    const health = await fetch(`${base}/api/healthz`);
    assert.equal(health.status, 200);
    const workspace = await fetch(`${base}/api/admin/workspace`);
    assert.equal(workspace.status, 401);
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill('SIGTERM');
      const force = setTimeout(() => child.kill('SIGKILL'), 5_000);
      try { await exited; } finally { clearTimeout(force); }
    }
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});