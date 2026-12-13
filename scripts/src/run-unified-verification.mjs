// Runs independent verification jobs with separate, unambiguous exit-code records.
import { spawn } from 'node:child_process';
import { createWriteStream, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const jobs = {
  dashboard_browser: ['--test', 'scripts/src/admin-dashboard-audit-browser.test.mjs'],
  executive_browser: ['--test', 'scripts/src/admin-executive-browser.test.mjs'],
  notification_browser: ['--test', 'scripts/src/owner-notifications-browser.test.mjs'],
  executive_api: ['--test', 'scripts/src/admin-executive-api.test.mjs'],
  notifications: ['node_modules/tsx/dist/cli.mjs', '--tsconfig', 'artifacts/api-server/tsconfig.json', '--test', 'artifacts/api-server/imported/src/lib/notifications/owner-notifications.test.ts', 'artifacts/api-server/imported/src/lib/notifications/admin-email.test.ts', 'artifacts/api-server/imported/src/lib/db/runtime-persistence.test.ts'],
  routes: ['--test', 'scripts/src/vercel-bundle.test.mjs', 'scripts/src/vercel-gateway.test.mjs', 'scripts/src/vercel-page-data.test.mjs', 'scripts/src/vercel-handler.test.mjs'],
};
const requested = process.argv.slice(2);
const statuses = {};
await Promise.all((requested.length ? requested : Object.keys(jobs)).map(async name => {
  if (!Object.hasOwn(jobs, name)) throw new Error(`Unknown verification job: ${name}`);
  const log = createWriteStream(path.join(root, `${name}.verification.log`));
  const child = spawn(process.execPath, jobs[name], { cwd: root, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.pipe(log); child.stderr.pipe(log);
  statuses[name] = await new Promise(resolve => { child.on('error', error => { log.write(String(error)); resolve(1); }); child.on('exit', code => resolve(code ?? 1)); });
  log.end();
  writeFileSync(path.join(root, 'unified-verification.log'), JSON.stringify(statuses, null, 2));
  console.log(`${name}: ${statuses[name] === 0 ? 'PASS' : 'FAIL'}`);
}));
if (Object.values(statuses).some(code => code !== 0)) process.exitCode = 1;