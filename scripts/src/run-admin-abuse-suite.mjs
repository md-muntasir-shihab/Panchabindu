// Runs the strict-auth admin abuse suite (`tests:admin:abuse`).
//
// The suite chdirs into a throwaway fixture before importing the API app, so a cwd-relative
// tsconfig stops resolving once the process has moved, and a plain `node --test` run cannot resolve
// the app's directory import or the `@/` path alias. Passing an absolute tsconfig to the tsx CLI
// keeps that resolution stable on every OS.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../../', import.meta.url));

const result = spawnSync(
  process.execPath,
  [
    require.resolve('tsx/cli'),
    '--tsconfig',
    path.join(root, 'artifacts/api-server/tsconfig.json'),
    '--test',
    path.join(root, 'scripts/src/admin-auth-csrf-abuse.test.mjs'),
  ],
  { stdio: 'inherit', env: process.env },
);

process.exit(result.status ?? 1);
