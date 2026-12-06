import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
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
