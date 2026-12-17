// Test-only entry point. Do not use the development launcher or load .env files.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const fixture = process.env.PANCHABINDU_SANDBOX_FIXTURE;
assert.ok(fixture && process.send, 'Start this app through the sandbox test or isolated preview launcher');
const preview = process.env.PANCHABINDU_ISOLATED_PREVIEW === '1';
assert.equal(process.cwd(), fixture);
assert.equal(fs.lstatSync(path.join(fixture, '.data')).isSymbolicLink(), false);

// Fail on access to ANY other .data directory, even metadata probes. Thus a
// missing real .data and a populated real .data have identical test behavior.
function guard(target) {
  if (target instanceof URL) target = fileURLToPath(target);
  if (typeof target !== 'string' && !Buffer.isBuffer(target)) return;
  const resolved = path.resolve(String(target));
  if (resolved.split(path.sep).includes('.data') &&
      !resolved.startsWith(`${fixture}${path.sep}`)) {
    throw new Error('Sandbox tests cannot access non-fixture account data');
  }
}
for (const method of [
  'access', 'appendFile', 'chmod', 'chown', 'copyFile', 'cp', 'lstat', 'mkdir',
  'open', 'opendir', 'readFile', 'readdir', 'readlink', 'realpath', 'rename',
  'rm', 'rmdir', 'stat', 'truncate', 'unlink', 'utimes', 'writeFile',
]) {
  for (const name of [method, `${method}Sync`]) {
    if (typeof fs[name] !== 'function') continue;
    const original = fs[name];
    fs[name] = function (target, ...args) {
      guard(target);
      if (['copyFile', 'cp', 'rename'].includes(method)) guard(args[0]);
      return original.call(this, target, ...args);
    };
    // Vite uses realpathSync.native; preserve and guard this Node API too.
    if (original.native) {
      fs[name].native = function (target, ...args) {
        guard(target);
        return original.native.call(this, target, ...args);
      };
    }
  }
  if (typeof fs.promises[method] === 'function') {
    const original = fs.promises[method];
    fs.promises[method] = async function (target, ...args) {
      guard(target);
      if (['copyFile', 'cp', 'rename'].includes(method)) guard(args[0]);
      return original.call(this, target, ...args);
    };
  }
}
for (const method of ['existsSync', 'createReadStream', 'createWriteStream', 'watch']) {
  const original = fs[method];
  fs[method] = function (target, ...args) {
    guard(target);
    return original.call(this, target, ...args);
  };
}

// The real API runs, but it cannot reach SMS, database, courier or other services.
const denyNetwork = () => { throw new Error('Outbound network is forbidden in sandbox fixtures'); };
globalThis.fetch = async () => denyNetwork();
http.request = http.get = https.request = https.get = denyNetwork;
net.connect = net.createConnection = tls.connect = denyNetwork;
net.Socket.prototype.connect = denyNetwork;
syncBuiltinESMExports();

const root = fileURLToPath(new URL('../../', import.meta.url));
const web = path.join(root, 'artifacts/panchabindu');
const require = createRequire(path.join(web, 'package.json'));
const { createServer } = await import(pathToFileURL(require.resolve('vite')).href);
// Windows paths (F:\...) are invalid ESM URL schemes; always import via file:// URL.
const { default: app } = await import(pathToFileURL(path.join(root, 'artifacts/api-server/src/app.ts')).href);
const server = http.createServer(app);
const built = process.env.PANCHABINDU_TEST_BUILT === '1';
const previewViteCacheDir = path.join(os.tmpdir(), 'panchabindu-preview-vite-cache');
if (preview && !built) {
  fs.mkdirSync(previewViteCacheDir, { recursive: true, mode: 0o700 });
}
const vite = built ? null : await createServer({
  configFile: path.join(web, 'vite.config.ts'),
  envFile: false,
  cacheDir: preview ? previewViteCacheDir : path.join(fixture, 'vite-cache'),
  server: { middlewareMode: true, hmr: { server }, watch: null },
});
if (built) app.get('/_vercel/speed-insights/script.js', (_req, res) => res.type('js').send(''));
const DYNAMIC_METADATA_PATHS = new Set(['/manifest.webmanifest', '/sitemap.xml', '/robots.txt']);
app.use(async (req, res, next) => {
  if (
    req.method !== 'GET' ||
    req.path === '/api' ||
    req.path.startsWith('/api/') ||
    req.path.startsWith('/@') ||
    DYNAMIC_METADATA_PATHS.has(req.path) ||
    path.extname(req.path) ||
    !String(req.headers.accept || '').includes('text/html')
  ) {
    return next();
  }
  try {
    const builtIndex = path.join(web, 'dist/public/index.html');
    const template = await fs.promises.readFile(built ? (fs.existsSync(builtIndex) ? builtIndex : path.join(root, 'artifacts/api-server/dist/index.html')) : path.join(web, 'index.html'), 'utf8');
    const source = preview
      ? template.replace(
          '<div id="root">',
          '<div role="status" style="position:sticky;top:0;z-index:99999;text-align:center;padding:8px 12px;background:#fff3c4;color:#382a00;font:600 13px/1.4 system-ui,sans-serif">ডেমো প্রিভিউ — নমুনা তথ্য; কোনো অর্ডার বা পেমেন্ট বাস্তব নয়। / Demo preview — sample data; no real orders or payments.</div><div id="root">',
        )
      : template;
    const transformed = vite ? await vite.transformIndexHtml(req.originalUrl, source) : source;
    const html = app.locals?.renderBrandedHtml
      ? await app.locals.renderBrandedHtml(transformed, req.path)
      : transformed;
    res.status(200).setHeader('Cache-Control', 'no-store, max-age=0').type('html').send(html);
  } catch (error) { next(error); }
});
if (vite) app.use(vite.middlewares);
else {
  const { default: express } = await import(pathToFileURL(createRequire(path.join(root, 'artifacts/api-server/package.json')).resolve('express')).href);
  app.use(express.static(path.join(web, 'dist/public')));
}
await new Promise((resolve, reject) => {
  server.once('error', reject);
  const host = preview && process.env.PANCHABINDU_PREVIEW_HOST === '0.0.0.0' ? '0.0.0.0' : '127.0.0.1';
  server.listen(preview ? Number(process.env.PANCHABINDU_PREVIEW_PORT) : 0, host, resolve);
});
if (!preview) process.env.APP_URL = `http://127.0.0.1:${server.address().port}`;
process.send({ type: 'ready', port: server.address().port, address: server.address().address });

async function shutdown() {
  server.closeAllConnections();
  await Promise.all([vite?.close(), new Promise((resolve) => server.close(resolve))]);
  process.exit(0);
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
process.once('disconnect', shutdown);
