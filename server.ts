import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveAuthBypassPolicy } from './scripts/src/auth-bypass-policy.mjs';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const rootDistDir = path.join(rootDir, 'dist');
const fallbackWebDistDir = path.join(rootDir, 'artifacts', 'panchabindu', 'dist', 'public');
const staticDir = fs.existsSync(path.join(rootDistDir, 'index.html'))
  ? rootDistDir
  : fallbackWebDistDir;
const indexHtmlPath = path.join(staticDir, 'index.html');
const apiBundlePath = path.join(rootDir, 'artifacts', 'api-server', 'dist', 'app.mjs');

if (!fs.existsSync(apiBundlePath)) {
  console.error(`API bundle not found at ${apiBundlePath}. Run "npm run build" first.`);
  process.exit(1);
}

if (!fs.existsSync(indexHtmlPath)) {
  console.error(`Frontend build not found at ${indexHtmlPath}. Run "npm run build" first.`);
  process.exit(1);
}

const rawPort = process.env.PORT || '3000';
const port = Number(rawPort);
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  console.error(`Invalid PORT value: "${rawPort}"`);
  process.exit(1);
}

// The root start server is externally reachable and is not the network-blocked,
// disposable audit fixture. It must remain strict-auth even if a caller carries
// a legacy bypass flag in the environment.
const authBypassPolicy = resolveAuthBypassPolicy({
  requestedValue: process.env.PANCHABINDU_BYPASS_AUTH,
  port: rawPort,
  allowExplicitOptIn: false,
});
if (authBypassPolicy.blockedReason) {
  console.error('PANCHABINDU_BYPASS_AUTH ignored: the root start server always requires authentication.');
}
process.env.PANCHABINDU_BYPASS_AUTH = authBypassPolicy.value;

const supabaseUrl = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
const supabaseKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const hasSupabase =
  Boolean(supabaseUrl && supabaseKey) &&
  !supabaseUrl.includes('your-project-ref') &&
  !supabaseKey.includes('your-supabase');

const isVercel = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);

if (!hasSupabase) {
  if (isVercel && process.env.PANCHABINDU_PERSISTENCE === 'postgres') {
    throw new Error('Production requires configured persistence; refusing the local demo fallback.');
  }
  if (process.env.NODE_ENV === 'production' || process.env.PANCHABINDU_PERSISTENCE === 'postgres') {
    console.warn(
      '[server] SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY not configured; starting with ephemeral tmpdir JSON fallback and strict authentication.',
    );
  }
  const runtimeDir = path.join(os.tmpdir(), 'panchabindu-runtime');
  fs.mkdirSync(path.join(runtimeDir, '.data'), { recursive: true, mode: 0o700 });
  process.chdir(runtimeDir);
  process.env.NODE_ENV = 'development';
  process.env.LOG_LEVEL = process.env.LOG_LEVEL || 'warn';
  process.env.PANCHABINDU_PERSISTENCE = 'json';
  process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH = process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH || '1';
  process.env.PANCHABINDU_SANDBOX_DISABLE_2FA = process.env.PANCHABINDU_SANDBOX_DISABLE_2FA || '1';
  // Keep the fallback strict-auth and bootable without publishing a reusable
  // credential. These random values are process-local and never logged.
  process.env.PANCHABINDU_SANDBOX_ADMIN_PASSWORD =
    process.env.PANCHABINDU_SANDBOX_ADMIN_PASSWORD || randomBytes(32).toString('hex');
  process.env.PANCHABINDU_SANDBOX_VENDOR_PASSWORD =
    process.env.PANCHABINDU_SANDBOX_VENDOR_PASSWORD || randomBytes(32).toString('hex');
  process.env.CREDENTIALS_ENCRYPTION_KEY =
    process.env.CREDENTIALS_ENCRYPTION_KEY || randomBytes(32).toString('hex');
  process.env.SESSION_SECRET =
    process.env.SESSION_SECRET || randomBytes(32).toString('hex');
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

function sendStaticFile(
  res: http.ServerResponse,
  filePath: string,
  method: string,
  cacheControl: string,
): void {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
  } catch {
    // The file vanished between the existence check and stat: answer instead of throwing.
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    'Cache-Control': cacheControl,
  });
  if (method === 'HEAD') {
    res.end();
    return;
  }
  const stream = fs.createReadStream(filePath);
  // An unhandled 'error' on a read stream would crash the whole process
  // (e.g. the file is removed after stat but before it is opened).
  stream.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal Server Error');
    } else {
      // Headers already went out with a Content-Length, so the only correct end is to drop the connection.
      res.destroy();
    }
  });
  stream.pipe(res);
}

const { default: app } = (await import(pathToFileURL(apiBundlePath).href)) as {
  default: {
    locals?: {
      renderBrandedHtml?: (templateHtml: string, pathname: string) => Promise<string>;
    };
    use: (
      handler: (
        req: http.IncomingMessage & { path?: string },
        res: http.ServerResponse,
        next: () => void,
      ) => void,
    ) => void;
    listen: (port: number, host: string, cb: () => void) => http.Server;
  };
};

const resolvedStaticRoot = path.resolve(staticDir);
const indexTemplateHtml = fs.readFileSync(indexHtmlPath, 'utf8');
const SERVER_MANAGED_PATHS = new Set(['/manifest.webmanifest', '/sitemap.xml', '/robots.txt', '/index.html']);

app.use(async (req, res, next) => {
  const method = req.method || 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    next();
    return;
  }

  const rawPath = (req.path || (req.url || '/').split('?')[0] || '/');
  if (rawPath === '/api' || rawPath.startsWith('/api/') || SERVER_MANAGED_PATHS.has(rawPath)) {
    next();
    return;
  }

  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(rawPath);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  const relativePath = decodedPath.replace(/^\/+/, '');
  if (relativePath) {
    const candidate = path.resolve(resolvedStaticRoot, relativePath);
    if (
      candidate.startsWith(resolvedStaticRoot + path.sep) &&
      fs.existsSync(candidate) &&
      fs.statSync(candidate).isFile()
    ) {
      const cacheControl = relativePath.startsWith('assets/')
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=3600';
      sendStaticFile(res, candidate, method, cacheControl);
      return;
    }
  }

  try {
    const renderBranded = app.locals?.renderBrandedHtml;
    const html = renderBranded
      ? await renderBranded(indexTemplateHtml, decodedPath)
      : indexTemplateHtml;
    const payload = Buffer.from(html, 'utf8');
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': payload.byteLength,
      'Cache-Control': 'no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(method === 'HEAD' ? undefined : payload);
  } catch {
    sendStaticFile(res, indexHtmlPath, method, 'no-store, max-age=0');
  }
});

const host = process.env.HOST?.trim() || '0.0.0.0';
const server = app.listen(port, host, () => {
  console.log(`Server listening on http://${host}:${port}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
