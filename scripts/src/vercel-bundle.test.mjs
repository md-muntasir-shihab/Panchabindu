import assert from 'node:assert/strict';
import { globSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// Guards the Vercel functions-storage budget: each api/*.mjs entry ships the
// files matched by vercel.json -> functions.*.includeFiles, one copy per function.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('vercel.json uses a single string includeFiles glob', async () => {
  const config = JSON.parse(await readFile(path.join(repoRoot, 'vercel.json'), 'utf8'));
  const functions = Object.values(config.functions ?? {});
  assert.ok(functions.length > 0, 'vercel.json declares functions');
  for (const fn of functions) {
    assert.equal(
      typeof fn.includeFiles,
      'string',
      'Vercel rejects an array here (schema: includeFiles should be string)',
    );
    assert.doesNotMatch(String(fn.includeFiles), /dist\/\*\.map/, 'sourcemaps must not ship');
  }
});

test('includeFiles glob matches the shell and runtime assets', async () => {
  const config = JSON.parse(await readFile(path.join(repoRoot, 'vercel.json'), 'utf8'));
  const temp = await mkdtemp(path.join(os.tmpdir(), 'panchabindu-vercel-glob-'));
  const files = [
    'artifacts/api-server/dist/app.mjs',
    'artifacts/api-server/dist/pino-worker.mjs',
    'artifacts/api-server/dist/harfbuzz.wasm',
    'artifacts/api-server/dist/assets/fonts/NotoSansBengali-Regular.ttf',
    'artifacts/api-server/dist/index.html',
  ];
  try {
    for (const file of files) {
      await mkdir(path.dirname(path.join(temp, file)), { recursive: true });
      await writeFile(path.join(temp, file), 'fixture');
    }
    for (const fn of Object.values(config.functions)) {
      assert.deepEqual(globSync(fn.includeFiles, { cwd: temp }).map(file => file.split(path.sep).join('/')).sort(), [...files].sort());
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test('public page rewrite points to an actual serverless function', async () => {
  const config = JSON.parse(await readFile(path.join(repoRoot, 'vercel.json'), 'utf8'));
  const route = config.rewrites.find(({ destination }) => destination === '/api/html?__pb_html_path=/$1');
  assert.equal(route?.destination, '/api/html?__pb_html_path=/$1');
  const matcher = new RegExp(`^${route.source}$`);
  for (const page of ['/', '/admin', '/products/example']) assert.ok(matcher.test(page), page);
  for (const asset of ['/sw.js', '/favicon-192x192.png', '/assets/app.js', '/api/admin/notifications']) assert.equal(matcher.test(asset), false, asset);
  assert.ok(await readFile(path.join(repoRoot, 'api/html.mjs'), 'utf8'));
});

test('every api entry imports the shared app bundle', async () => {
  const entries = (await readdir(path.join(repoRoot, 'api'), { recursive: true }))
    .filter((file) => file.endsWith('.mjs'));
  assert.ok(entries.length > 0, 'api entries exist');
  for (const entry of entries) {
    const source = await readFile(path.join(repoRoot, 'api', entry), 'utf8');
    assert.match(source, /dist\/app\.mjs|dist\/pino/, `${entry} imports the shared bundle`);
    assert.doesNotMatch(source, /dist\/(index|vercel)\.mjs/, `${entry} must not import a duplicate bundle`);
  }
});

test('the api build has no duplicate vercel entry and skips the CLI index on Vercel', async () => {
  const build = await readFile(path.join(repoRoot, 'artifacts/api-server/build.mjs'), 'utf8');
  assert.doesNotMatch(build, /vercel:\s*path\.resolve/, 'the vercel re-export entry is gone');
  assert.match(build, /process\.env\.VERCEL/, 'Vercel mode is detected');
  assert.match(build, /minify/, 'the Vercel bundle is minified');
});
