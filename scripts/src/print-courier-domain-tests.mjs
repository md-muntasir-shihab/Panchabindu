import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(import.meta.url);
const files = [
  'admin/print-courier-security.test.ts', 'admin/print-courier-settlement.test.ts',
  'admin/phase4b.test.ts', 'admin/manual-courier-vendor.test.ts',
  'admin/courier-fee-basis.test.ts', 'courier/bulk-csv-exporter.test.ts',
];
let failures = 0;
for (const file of files) {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'panchabindu-print-courier-unit-'));
  try {
    fs.mkdirSync(path.join(fixture, '.data'));
    const result = spawnSync(process.execPath, [
      '--import', new URL('./unit-test-boundary.mjs', import.meta.url).href,
      '--import', pathToFileURL(require.resolve('tsx/esm')).href,
      '--test', path.join(root, 'artifacts/api-server/imported/src/lib', file),
    ], {
      cwd: fixture, stdio: 'inherit', timeout: 120_000,
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, NODE_ENV: 'test',
        PANCHABINDU_PERSISTENCE: 'json', PANCHABINDU_UNIT_FIXTURE: fixture,
        CREDENTIALS_ENCRYPTION_KEY: 'isolated-print-courier-fixture-key-2026',
        TSX_TSCONFIG_PATH: path.join(root, 'artifacts/api-server/tsconfig.json') },
    });
    if (result.status !== 0) failures++;
    console.log(`${file}: ${result.status === 0 ? 'PASS' : 'FAIL'}`);
  } finally { fs.rmSync(fixture, { recursive: true, force: true }); }
}
console.log(`Print/Courier domain: ${files.length - failures}/${files.length} files passed`);
process.exitCode = failures ? 1 : 0;