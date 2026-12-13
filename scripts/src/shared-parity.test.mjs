import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { cryptoRandomBase36, cryptoRandomInt } from '../../artifacts/api-server/imported/src/lib/security/secure-id';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const apiImportedSrc = path.join(repoRoot, 'artifacts/api-server/imported/src');
const webSrc = path.join(repoRoot, 'artifacts/panchabindu/src');

const IDENTICAL_SHARED_FILES = [
  'lib/money.ts',
  'lib/security/password-policy.ts',
  'lib/security/secure-id.ts',
  'lib/security/workspace-policy.ts',
  'lib/storefront/storefront-config.ts',
  'lib/storefront/brand-identity.ts',
  'lib/storefront/phase6-catalog-facets.ts',
  'lib/storefront/sales-unit.ts',
  'lib/courier/bulk-csv-exporter.ts',
  'lib/geo/bd-address-directory.ts',
  'lib/geo/bd-courier-geo.ts',
  'lib/geo/bd-geocode.ts',
  'lib/i18n/dictionaries.ts',
  'lib/i18n/ui-messages.ts',
  'lib/i18n/ui-text.ts',
  'lib/admin/admin-fetch.ts',
  'lib/admin/vendor-onboarding-questions.ts',
  'lib/admin/storefront-settings-service.ts',
  'lib/media/csv.ts',
  'lib/media/product-image.ts',
  'lib/media/product-image-precheck.ts',
  'types/database.types.ts',
  'types/domain.ts',
  'types/permissions.ts',
];

async function collectSourceFiles(dir) {
  const out = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.next') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await collectSourceFiles(full)));
    } else if (/\.(ts|tsx|js|mjs)$/.test(entry.name) && !/\.test\.(ts|tsx|js|mjs)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

test('canonical shared client/server files remain byte-for-byte identical', async () => {
  for (const rel of IDENTICAL_SHARED_FILES) {
    const [apiContent, webContent] = await Promise.all([
      fs.readFile(path.join(apiImportedSrc, rel), 'utf8'),
      fs.readFile(path.join(webSrc, rel), 'utf8'),
    ]);
    assert.equal(webContent, apiContent, `Shared module drifted out of sync: ${rel}`);
  }
});

test('client and server SQL migration manifests list the same migrations', async () => {
  const manifestPath = 'lib/admin/phase5-service.ts';
  const readIds = async (root) => {
    const source = await fs.readFile(path.join(root, manifestPath), 'utf8');
    return [...source.matchAll(/migrationId: '(\d{4})'/g)].map((match) => match[1]);
  };
  const [apiIds, webIds] = await Promise.all([readIds(apiImportedSrc), readIds(webSrc)]);
  assert.ok(apiIds.length > 0, 'server migration manifest must not be empty');
  assert.deepEqual(webIds, apiIds, `Migration manifest drifted: web ${webIds.join(',')} vs api ${apiIds.join(',')}`);

  // The manifest must also cover every real SQL migration, not just match itself.
  const migrationsDir = path.join(repoRoot, 'artifacts/api-server/supabase/migrations');
  const sqlIds = (await fs.readdir(migrationsDir))
    .filter((file) => /^\d{4}_.+\.sql$/.test(file))
    .map((file) => file.slice(0, 4))
    .sort();
  assert.deepEqual(apiIds, sqlIds, `Manifest is missing or misnaming migrations: files ${sqlIds.join(',')}`);
});

test('non-test artifact source files avoid Math.random()', async () => {
  const files = await collectSourceFiles(path.join(repoRoot, 'artifacts'));
  const offenders = [];
  for (const file of files) {
    const text = await fs.readFile(file, 'utf8');
    if (text.includes('Math.random(')) {
      offenders.push(path.relative(repoRoot, file));
    }
  }
  assert.deepEqual(offenders, [], `Found Math.random() in non-test sources: ${offenders.join(', ')}`);
});

test('cryptoRandomBase36 and cryptoRandomInt obey bounds and format', () => {
  for (let i = 0; i < 50; i++) {
    const s = cryptoRandomBase36(6);
    assert.match(s, /^[0-9a-z]{6}$/);
    const n = cryptoRandomInt(100, 999);
    assert.ok(Number.isInteger(n) && n >= 100 && n <= 999);
  }
  assert.equal(cryptoRandomInt(42, 42), 42);
  assert.throws(() => cryptoRandomBase36(0), RangeError);
  assert.throws(() => cryptoRandomInt(10, 5), RangeError);
});

test('Express app and vercel.json enforce baseline CSP and HSTS security headers', async () => {
  const [appSource, vercelRaw] = await Promise.all([
    fs.readFile(path.join(repoRoot, 'artifacts/api-server/src/app.ts'), 'utf8'),
    fs.readFile(path.join(repoRoot, 'vercel.json'), 'utf8'),
  ]);
  assert.match(appSource, /Content-Security-Policy/);
  assert.match(appSource, /Strict-Transport-Security/);
  assert.match(appSource, /X-Content-Type-Options/);

  const vercelConfig = JSON.parse(vercelRaw);
  const rootHeaderRule = (vercelConfig.headers ?? []).find((h) => h.source === '/(.*)');
  assert.ok(rootHeaderRule, 'vercel.json must define /(.*) headers rule');
  const keys = new Set((rootHeaderRule.headers ?? []).map((h) => h.key));
  for (const required of [
    'X-Content-Type-Options',
    'Referrer-Policy',
    'Permissions-Policy',
    'Strict-Transport-Security',
    'Content-Security-Policy',
  ]) {
    assert.ok(keys.has(required), `vercel.json missing security header ${required}`);
  }
});
