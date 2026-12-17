import { Router, type Request, type Response, type RequestHandler } from 'express';
import { createHash } from 'node:crypto';
import { probeRuntimePersistence, usesPostgresPersistence, withRuntimePersistence } from '../../imported/src/lib/db/runtime-persistence';
import { getActorSecurityContext } from '../../imported/src/lib/admin/phase4a-service';
import {
  checkRateLimit,
  extractAdminSessionTokenFromRequest,
  getClientIpFromRequest,
  verifyAdminSessionToken,
  verifyOriginAndCsrf,
} from '../../imported/src/lib/security/crypto-session';
import { canAccessAdminWorkspace } from '../../imported/src/types/permissions';
import { isObservabilityEnabled } from '../lib/observability';

/**
 * Super-admin authenticated deployment diagnostics.
 *
 * GET  /api/diagnostics            -> runtime + database reachability (no writes, no secrets)
 * POST /api/diagnostics            -> how many bytes of the request body actually arrived (CSRF + 1 MiB cap)
 */
const diagnostics = Router();

function toHeaderOnlyRequest(req: Request): globalThis.Request {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    } else if (value !== undefined) {
      headers.set(key, value);
    }
  }
  const host = req.get('host') || 'localhost';
  return new globalThis.Request(`${req.protocol}://${host}${req.originalUrl}`, {
    method: req.method,
    headers,
  });
}

async function authorizeSuperAdmin(
  req: Request,
  res: Response,
  options: { requireCsrf: boolean; rateBucket: string; maxPerMinute: number },
): Promise<boolean> {
  res.setHeader('cache-control', 'no-store');
  const webReq = toHeaderOnlyRequest(req);
  const ip = getClientIpFromRequest(webReq);
  const rate = checkRateLimit(`${options.rateBucket}:${ip}`, options.maxPerMinute, 60_000);
  if (!rate.allowed) {
    res.setHeader('retry-after', String(rate.retryAfterSeconds));
    res.status(429).json({ ok: false, error: 'RATE_LIMITED' });
    return false;
  }

  const token = extractAdminSessionTokenFromRequest(webReq);
  if (!token) {
    res.status(401).json({ ok: false, error: 'UNAUTHORIZED' });
    return false;
  }

  let verified: { status: 200; csrfOk: boolean } | { status: 401 | 403 };
  try {
    verified = await withRuntimePersistence(async () => {
      const session = verifyAdminSessionToken(token);
      if (!session || session.purpose === 'enrollment') {
        return { status: 401 as const };
      }
      const actor = getActorSecurityContext(session.userId);
      if (
        !actor ||
        actor.roleSlug !== 'super_admin' ||
        session.roleSlug !== 'super_admin' ||
        !canAccessAdminWorkspace(actor)
      ) {
        return { status: 403 as const };
      }
      const csrfOk = options.requireCsrf ? verifyOriginAndCsrf(webReq, session).ok : true;
      return { status: 200 as const, csrfOk };
    });
  } catch {
    res.status(401).json({ ok: false, error: 'UNAUTHORIZED' });
    return false;
  }

  if (verified.status === 401) {
    res.status(401).json({ ok: false, error: 'UNAUTHORIZED' });
    return false;
  }
  if (verified.status !== 200 || !verified.csrfOk) {
    res.status(403).json({ ok: false, error: 'FORBIDDEN' });
    return false;
  }
  return true;
}

const readOnly: RequestHandler = async (req, res) => {
  const allowed = await authorizeSuperAdmin(req, res, {
    requireCsrf: false,
    rateBucket: 'diagnostics:get',
    maxPerMinute: 30,
  });
  if (!allowed) return;

  const started = performance.now();
  const persistence = await probeRuntimePersistence();
  res.setHeader('cache-control', 'no-store');
  res.status(200).json({
    ok: persistence.error === null,
    generatedAt: new Date().toISOString(),
    runtime: {
      node: process.version,
      nodeEnv: process.env.NODE_ENV ?? null,
      vercelEnv: process.env.VERCEL_ENV ?? null,
      region: process.env.VERCEL_REGION ?? null,
      commit: process.env.VERCEL_GIT_COMMIT_SHA ?? null,
      coldStart: Math.round(process.uptime() * 1000) < 5_000,
      uptimeMs: Math.round(process.uptime() * 1000),
    },
    configuration: {
      persistenceMode: usesPostgresPersistence() ? 'postgres' : 'json',
      appUrlConfigured: Boolean(process.env.APP_URL?.trim()),
      corsOriginsConfigured: Boolean(process.env.CORS_ALLOWED_ORIGINS?.trim()),
      sandboxAuthEnabled: /^(1|true|yes)$/i.test(
        (process.env.PANCHABINDU_ENABLE_SANDBOX_AUTH ?? process.env.PANCHAGARH_ENABLE_SANDBOX_AUTH ?? '').trim(),
      ),
    },
    database:
      process.env.NODE_ENV === 'production'
        ? {
            ok: persistence.error === null,
            configured: persistence.configured,
            error: persistence.error ? 'DATABASE_UNREACHABLE' : null,
          }
        : persistence,
    observability: {
      sentryConfigured: Boolean(process.env.SENTRY_DSN?.trim()),
      sentryActive: isObservabilityEnabled(),
      tracesSampleRate: process.env.SENTRY_TRACES_SAMPLE_RATE ?? '0.1',
    },
    requestBodyContract: 'buffered-with-15s-watchdog',
    elapsedMs: Math.round(performance.now() - started),
  });
};

const MAX_DIAGNOSTIC_BODY_BYTES = 1024 * 1024; // 1 MiB cap to prevent unbounded memory buffering

const sendPayloadTooLarge = (req: Parameters<RequestHandler>[0], res: Parameters<RequestHandler>[1]) => {
  res.setHeader('cache-control', 'no-store');
  res.setHeader('connection', 'close');
  req.resume();
  if (!res.headersSent) {
    res.status(413).json({ ok: false, error: 'PAYLOAD_TOO_LARGE', maxBytes: MAX_DIAGNOSTIC_BODY_BYTES });
  }
};

const bodyProbe: RequestHandler = async (req, res) => {
  req.pause();
  const allowed = await authorizeSuperAdmin(req, res, {
    requireCsrf: true,
    rateBucket: 'diagnostics:post',
    maxPerMinute: 15,
  });
  if (!allowed) {
    req.resume();
    return;
  }

  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > MAX_DIAGNOSTIC_BODY_BYTES) {
    sendPayloadTooLarge(req, res);
    return;
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  let abortedForSize = false;

  req.on('data', (chunk: Buffer) => {
    if (abortedForSize) return;
    totalBytes += chunk.length;
    if (totalBytes > MAX_DIAGNOSTIC_BODY_BYTES) {
      abortedForSize = true;
      chunks.length = 0;
      sendPayloadTooLarge(req, res);
      return;
    }
    chunks.push(chunk);
  });
  req.on('end', () => {
    if (abortedForSize || res.headersSent) return;
    const body = Buffer.concat(chunks);
    res.setHeader('cache-control', 'no-store');
    res.status(200).json({
      ok: declared > 0 ? body.length === declared : body.length > 0,
      receivedBytes: body.length,
      declaredBytes: Number.isFinite(declared) ? declared : null,
      contentType: req.headers['content-type'] ?? null,
      sha256: createHash('sha256').update(body).digest('hex'),
      hints: body.length === 0 && declared > 0
        ? 'The platform delivered the headers but no body bytes. POST /api/orders, login and registration cannot work until this is fixed.'
        : 'The request body reached the function.',
    });
  });
  req.on('error', () => {
    if (!abortedForSize && !res.headersSent) res.status(400).json({ ok: false, error: 'BODY_STREAM_ERROR' });
  });
  req.resume();
};

diagnostics.get('/', readOnly);
diagnostics.post('/', bodyProbe);

export default diagnostics;
