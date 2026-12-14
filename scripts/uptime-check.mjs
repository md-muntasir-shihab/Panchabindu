import { createHash } from 'node:crypto';

/**
 * Production uptime probe (run by .github/workflows/uptime.yml).
 *
 * It replaces the need for a separate Upptime repository: the same GitHub Actions runner that
 * would ping the site also opens and closes an issue, so the owner is told when the shop is down
 * instead of a customer discovering it.
 *
 * Configuration (repository variable, not a secret):
 *   UPTIME_BASE_URL      e.g. https://panchabindu.vercel.app  (default below)
 *   UPTIME_EXTRA_HOSTS   comma-separated hostnames probed informationally, e.g. panchabindu.com
 *
 * Exit code 0 = healthy, 1 = unhealthy. A 401/403 is reported as "protected" and does not page,
 * because Vercel deployment protection answers that way for preview URLs. A 429 is reported as
 * "challenge" and also does not page: Vercel's Security Checkpoint rate-limits automated traffic,
 * and counting that as "down" produced false outage issues.
 *
 * A hostname that does not resolve at all (ENOTFOUND / EAI_AGAIN / ECONNREFUSED) is NEVER fatal:
 * it means the domain is not attached to this deployment (or has lapsed and is now registered by
 * someone else), not that the app is broken. Only the configured BASE_URL's real HTTP failure
 * pages the owner; every extra host is informational, exactly like the Supabase keep-alive ping.
 *
 * In addition to the gating checks it pings /api/health, which performs a real Supabase read.
 * That keeps the Supabase free-tier project from auto-pausing after 7 idle days, so no external
 * cron service is needed. This keep-alive probe is informational only: a slow or unhappy database
 * is reported in the summary but never fails the run or opens a tracking issue.
 */

// Only panchabindu.vercel.app is attached to the project today; panchabindu.com is not, so the
// default must stay on the working alias or every probe (including the Supabase keep-alive) misses.
const BASE_URL = (process.env.UPTIME_BASE_URL || 'https://panchabindu.vercel.app').replace(/\/+$/, '');
const TIMEOUT_MS = 12_000;

// Hostnames that must NEVER page: a custom domain that has lapsed (and may now belong to a
// different registrant) or was never attached to this project. Probed for information only.
// `panchabindu.com` is a real example: it is not attached to the Vercel project, so probing it
// produced thirteen days of false "production is down" issues.
const EXTRA_HOSTS = (process.env.UPTIME_EXTRA_HOSTS || 'panchabindu.com')
  .split(',')
  .map((host) => host.trim())
  .filter((host) => host.length > 0 && !BASE_URL.includes(host));

const CHECKS = [
  { name: 'home', path: '/', expect: 'html' },
  { name: 'health', path: '/api/healthz', expect: 'json' },
  { name: 'diagnostics', path: '/api/diagnostics', expect: 'json' },
];

// Anti-pause keep-alive for the Supabase free tier. Never gates the run.
const KEEP_ALIVE = { name: 'keep-alive', path: '/api/health', expect: 'json' };

// Error pages are multi-line HTML; the GitHub issue body and the step summary both expect one
// clean line, so tags are stripped and whitespace collapsed.
function snippet(body) {
  const text = body
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.slice(0, 140) || 'empty response body';
}

// `fetch` throws a bare "TypeError: fetch failed"; the useful part (ENOTFOUND, ECONNREFUSED,
// certificate errors) lives on `cause`, possibly nested. Flatten the chain so the reason survives.
function describeError(error) {
  const parts = [];
  let current = error;
  for (let depth = 0; current && depth < 4; depth += 1) {
    if (current instanceof Error) {
      const code = typeof current.code === 'string' ? `${current.code} ` : '';
      parts.push(`${code}${current.message}`.trim());
      current = current.cause;
    } else {
      parts.push(String(current));
      break;
    }
  }
  return [...new Set(parts.filter(Boolean))].join(' <- ') || 'unknown error';
}

async function probe(check) {
  const url = check.url ?? `${BASE_URL}${check.path}`;
  const started = Date.now();
  try {
    const response = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { 'user-agent': 'panchabindu-uptime/1.0', 'cache-control': 'no-cache' },
    });
    const elapsed = Date.now() - started;
    const body = await response.text();
    const digest = createHash('sha256').update(body).digest('hex').slice(0, 12);

    if (response.status === 401 || response.status === 403) {
      return { ...check, url, status: response.status, elapsed, state: 'protected', digest };
    }
    // 429 is rate limiting or a bot challenge, not a production outage. Vercel's Security
    // Checkpoint answers 429 to the Actions runner, so this must never open a tracking issue.
    if (response.status === 429) {
      return { ...check, url, status: response.status, elapsed, state: 'challenge', digest, note: 'rate limited or challenged' };
    }
    if (!response.ok) {
      return { ...check, url, status: response.status, elapsed, state: 'down', digest, note: snippet(body) };
    }
    let json;
    if (check.expect === 'json') {
      try {
        json = JSON.parse(body);
      } catch {
        return { ...check, url, status: response.status, elapsed, state: 'down', digest, note: 'response was not JSON' };
      }
    }
    return { ...check, url, status: response.status, elapsed, state: 'up', digest, json };
  } catch (error) {
    const note = describeError(error);
    // DNS-level failure: the hostname does not point at us. Never a production outage.
    const unreachable = /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ERR_TLS_CERT_ALTNAME_INVALID|EAI_NONAME|getaddrinfo/i.test(note);
    return {
      ...check,
      url,
      status: 0,
      elapsed: Date.now() - started,
      state: unreachable ? 'unreachable' : 'down',
      note,
    };
  }
}

function keepAliveDetail(result) {
  const database = result.json?.database;
  if (!database) return result.note;
  const mode = typeof database.mode === 'string' ? database.mode : 'unknown';
  const active = database.active === true ? 'active' : 'inactive';
  const readMs = Number.isFinite(database.readMs) ? `, ${database.readMs}ms` : '';
  return `${mode}, ${active}${readMs}`;
}

const [results, keepAlive, extra] = await Promise.all([
  Promise.all(CHECKS.map(probe)),
  probe(KEEP_ALIVE),
  Promise.all(
    EXTRA_HOSTS.map((host) =>
      probe({ name: `extra:${host}`, path: '/', expect: 'html', url: `https://${host}/` }),
    ),
  ),
]);
const keepAliveNote = keepAliveDetail(keepAlive);
const keepAliveFailed = keepAlive.state !== 'up';

for (const result of results) {
  const badge = result.state === 'up' ? '✅' : result.state === 'protected' ? '🔒' : result.state === 'challenge' ? '🛡️' : '❌';
  console.log(`${badge} ${result.name.padEnd(12)} ${String(result.status).padStart(3)} ${String(result.elapsed).padStart(6)}ms  ${result.url}${result.note ? `  (${result.note})` : ''}`);
}

const keepAliveBadge = keepAliveFailed ? '⚠️' : '🔁';
console.log(
  `${keepAliveBadge} ${keepAlive.name.padEnd(12)} ${String(keepAlive.status).padStart(3)} ${String(keepAlive.elapsed).padStart(6)}ms  ${keepAlive.url}${keepAliveNote ? `  (${keepAliveNote})` : ''}`,
);
if (keepAliveFailed) {
  console.warn('Keep-alive probe did not succeed; this is reported only and does not fail the run.');
}
for (const result of extra) {
  const badge = result.state === 'up' ? '✅' : result.state === 'protected' ? '🔒' : result.state === 'challenge' ? '🛡️' : '⚠️';
  console.log(
    `${badge} ${result.name.padEnd(28)} ${String(result.status).padStart(3)} ${String(result.elapsed).padStart(6)}ms  ${result.url}` +
      `  (${result.state === 'unreachable' ? 'host not attached to this deployment' : result.state}${result.note ? `, ${result.note}` : ''})`,
  );
}
if (extra.some((result) => result.state === 'unreachable' || result.state === 'down')) {
  console.warn(
    'An extra hostname did not answer. This is reported only and never fails the run: a custom domain that is ' +
      'not attached to the deployment (or has lapsed) is not a production outage. Serve the shop on BASE_URL.',
  );
}

const down = results.filter((result) => result.state === 'down');
const lines = [
  `### Uptime check — ${new Date().toISOString()}`,
  '',
  `Base URL: \`${BASE_URL}\``,
  '',
  '| Check | Status | Latency | Result |',
  '| --- | --- | --- | --- |',
  ...results.map((result) => `| ${result.name} | ${result.status || '—'} | ${result.elapsed} ms | ${result.state}${result.note ? ` (${result.note})` : ''} |`),
  `| ${keepAlive.name} (Supabase ping, informational) | ${keepAlive.status || '—'} | ${keepAlive.elapsed} ms | ${keepAliveFailed ? 'warn' : keepAlive.state}${keepAliveNote ? ` (${keepAliveNote})` : ''} |`,
  ...extra.map(
    (result) =>
      `| ${result.name} (informational) | ${result.status || '—'} | ${result.elapsed} ms | ${result.state}${result.note ? ` (${result.note})` : ''} |`,
  ),
];

const summaryPath = process.env.GITHUB_STEP_SUMMARY;
if (summaryPath) {
  const { appendFile } = await import('node:fs/promises');
  await appendFile(summaryPath, `${lines.join('\n')}\n`);
}

const readable = [...results, keepAlive]
  .map((result) => `${result.name}=${result.state}${result.status ? `(${result.status})` : ''}`)
  .join(', ');

// Machine-readable output for the workflow steps that open/close the tracking issue.
if (process.env.GITHUB_OUTPUT) {
  const { appendFile } = await import('node:fs/promises');
  const failing = down.map((result) => `${result.name} → ${result.status || 'no response'}${result.note ? ` (${result.note})` : ''}`).join('\n');
  await appendFile(process.env.GITHUB_OUTPUT, `healthy=${down.length === 0}\nbase_url=${BASE_URL}\nreport=${readable}\nfailing<<EOF\n${failing}\nEOF\n`);
}

if (down.length > 0) {
  console.error(`\nUnhealthy: ${down.map((result) => result.name).join(', ')}`);
  process.exit(1);
}
console.log('\nAll checks healthy.');
