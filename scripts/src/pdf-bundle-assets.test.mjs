// Deploy-proof for the server-side PDF engine: the production bundle
// (artifacts/api-server/dist/app.mjs) must be able to find its two binary
// runtime assets — the Noto Sans Bengali font and the HarfBuzz wasm module —
// because the bundled emscripten glue loads the wasm via a top-level await at
// import time. If an asset goes missing, importing the bundle throws and every
// API route goes down, so this test builds the bundle (when needed) and proves
// the import succeeds in a sandboxed working directory.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomBytes } from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const distDir = path.join(root, 'artifacts', 'api-server', 'dist');
const distApp = path.join(distDir, 'app.mjs');
const distWasm = path.join(distDir, 'harfbuzz.wasm');
const distFont = path.join(distDir, 'assets', 'fonts', 'NotoSansBengali-Regular.ttf');

function ensureBuilt() {
  if (existsSync(distApp) && existsSync(distWasm) && existsSync(distFont)) return;
  const result = spawnSync('node', [path.join(root, 'artifacts', 'api-server', 'build.mjs')], {
    cwd: root,
    stdio: 'inherit',
    env: process.env,
  });
  assert.equal(result.status, 0, 'the api-server build must succeed before the bundle import test');
}

test('the production bundle carries its PDF runtime assets and imports cleanly', async () => {
  ensureBuilt();
  for (const [file, hint] of [
    [distApp, 'dist/app.mjs (run the api-server build)'],
    [distWasm, 'dist/harfbuzz.wasm (the HarfBuzz wasm module must sit next to the bundle)'],
    [distFont, 'dist/assets/fonts/NotoSansBengali-Regular.ttf (the Bangla font)'],
  ]) {
    assert.ok(existsSync(file), `missing ${hint}`);
  }
  const wasmSize = await import('node:fs/promises').then((m) => m.stat(distWasm)).then((s) => s.size);
  const fontSize = await import('node:fs/promises').then((m) => m.stat(distFont)).then((s) => s.size);
  assert.ok(wasmSize > 100_000, 'harfbuzz.wasm looks truncated');
  assert.ok(fontSize > 50_000, 'the Bangla font looks truncated');

  // Import from a sandboxed cwd with a disposable .data directory so the bundle
  // cannot read the repository fixtures; the top-level HarfBuzz initialisation
  // inside the bundle is what this import actually proves.
  const fixture = mkdtempSync(path.join(os.tmpdir(), 'panchabindu-pdf-bundle-'));
  mkdirSync(path.join(fixture, '.data'), { mode: 0o700 });
  const previousCwd = process.cwd();
  const previousEnv = process.env.CREDENTIALS_ENCRYPTION_KEY;
  process.chdir(fixture);
  try {
    process.env.NODE_ENV = 'test';
    process.env.PANCHABINDU_PERSISTENCE = 'json';
    process.env.CREDENTIALS_ENCRYPTION_KEY = randomBytes(32).toString('hex');
    const moduleUrl = pathToFileURL(distApp).href;
    const started = Date.now();
    const appModule = await import(moduleUrl);
    assert.ok(appModule.default, 'the bundle must export the express app');
    assert.ok(Date.now() - started < 30_000, 'the bundle import (incl. HarfBuzz wasm init) must stay fast');
  } finally {
    process.chdir(previousCwd);
    if (previousEnv === undefined) delete process.env.CREDENTIALS_ENCRYPTION_KEY;
    else process.env.CREDENTIALS_ENCRYPTION_KEY = previousEnv;
  }
});
