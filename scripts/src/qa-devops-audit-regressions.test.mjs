import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => fs.readFile(path.join(root, rel), 'utf8');

test('REG-023: production runtime seed contains no demo orders, ledgers, expenses or corrupt abandoned carts', async () => {
  const seed = JSON.parse(await read('scripts/database/runtime-state-seed.json'));
  assert.deepEqual(seed['erp-store.json'].orders, []);
  assert.deepEqual(seed['erp-store.json'].orderLines, []);
  assert.deepEqual(seed['erp-store.json'].manualBkashSubmissions, []);
  assert.deepEqual(seed['erp-phase4b-store.json'].vendorLedger, []);
  assert.deepEqual(seed['erp-phase4b-store.json'].courierRemittanceLedger, []);
  assert.deepEqual(seed['erp-phase4c-store.json'].expenses, []);
  assert.deepEqual(seed['erp-phase6-store.json'].abandonedCarts, []);
  assert.deepEqual(seed['erp-phase7-store.json'].ledgerReversals, []);
  assert.deepEqual(seed['erp-phase7-store.json'].customerRefunds, []);
  // Structural defaults remain intact.
  assert.ok(Array.isArray(seed['erp-admin-store.json'].roles) && seed['erp-admin-store.json'].roles.length > 0);
  assert.ok(seed['erp-store.json'].siteSettings && typeof seed['erp-store.json'].siteSettings === 'object');
});

test('REG-023: initialize-production-runtime.mjs accepts SUPABASE_URL as well as NEXT_PUBLIC_SUPABASE_URL', async () => {
  const src = await read('scripts/database/initialize-production-runtime.mjs');
  assert.match(src, /process\.env\.SUPABASE_URL\s*\|\|\s*process\.env\.NEXT_PUBLIC_SUPABASE_URL/);
});

test('REG-024: backup.yml fails non-zero on scheduled default-branch runs when backup secrets are missing', async () => {
  const yml = await read('.github/workflows/backup.yml');
  assert.match(yml, /github\.event_name.*schedule/);
  assert.match(yml, /exit 1/);
});

test('REG-022: generate-bd-geo.mjs preserves is_metropolitan_thana and emits SQL NULL for empty urls', async () => {
  const src = await read('scripts/src/generate-bd-geo.mjs');
  assert.match(src, /INSERT INTO upazilas \(id, district_id, name_en, name_bn, url, is_metropolitan_thana, is_active\)/);
  assert.match(src, /is_metropolitan_thana = EXCLUDED\.is_metropolitan_thana/);
  assert.doesNotMatch(src, /row\.url \|\| 'null'/);
});

test('REG-055: ci.yml and package.json use pnpm --filter instead of npm --workspace= and declare packageManager', async () => {
  const ci = await read('.github/workflows/ci.yml');
  assert.doesNotMatch(ci, /pnpm run .*--workspace=/);
  assert.match(ci, /pnpm --filter @workspace\/api-server run build/);
  assert.match(ci, /pnpm --filter @workspace\/panchabindu run build/);

  const pkg = JSON.parse(await read('package.json'));
  assert.match(String(pkg.packageManager || ''), /^pnpm@\d+\.\d+\.\d+$/);
  assert.doesNotMatch(pkg.scripts.build, /--workspace=/);
  assert.doesNotMatch(pkg.scripts.typecheck, /--workspace=/);
  assert.doesNotMatch(pkg.scripts['build:vercel'], /--workspace=/);
});

test('REG-058: .gitleaks.toml anchors allowlist regexes and does not blanket-exempt runtime-state-seed.json', async () => {
  const toml = await read('.gitleaks.toml');
  assert.doesNotMatch(toml, /runtime-state-seed/);
  const regexBlock = toml.split('regexes = [')[1]?.split('\n]')[0] ?? '';
  const patterns = [...regexBlock.matchAll(/'''([^']+)'''/g)].map((m) => m[1]);
  assert.ok(patterns.length > 0, 'allowlist regexes must exist');
  for (const pat of patterns) {
    assert.ok(pat.startsWith('^') && pat.endsWith('$'), `unanchored allowlist regex: ${pat}`);
  }
});

test('REG-059: lighthouserc.json is valid and sandbox-smoke.mjs does not unconditionally force /repl/tools/bin/chromium', async () => {
  const lhci = JSON.parse(await read('lighthouserc.json'));
  assert.ok(Array.isArray(lhci?.ci?.collect?.url) && lhci.ci.collect.url.length > 0);
  const sandbox = await read('scripts/src/sandbox-smoke.mjs');
  assert.doesNotMatch(sandbox, /executablePath:\s*process\.env\.CHROMIUM_PATH\s*\|\|\s*'\/repl\/tools\/bin\/chromium'/);
});

test('CI build order builds storefront and prepares Vercel SSR + static shells before vercel-handler.test.mjs', async () => {
  const ci = await read('.github/workflows/ci.yml');
  const storefrontIdx = ci.indexOf('pnpm --filter @workspace/panchabindu run build');
  const stageIdx = ci.indexOf('scripts/src/stage-dist.mjs');
  const ssrIdx = ci.indexOf('scripts/src/prepare-vercel-ssr.mjs');
  const handlerTestIdx = ci.indexOf('scripts/src/vercel-handler.test.mjs');
  assert.ok(storefrontIdx !== -1 && stageIdx !== -1 && ssrIdx !== -1 && handlerTestIdx !== -1);
  assert.ok(storefrontIdx < handlerTestIdx, 'storefront must build before vercel-handler.test.mjs');
  assert.ok(stageIdx < handlerTestIdx, 'stage-dist.mjs must run before vercel-handler.test.mjs');
  assert.ok(ssrIdx < handlerTestIdx, 'prepare-vercel-ssr.mjs must run before vercel-handler.test.mjs');
});
