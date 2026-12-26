// Server-only Third-Party HTTP SMS Provider adapter (e.g., BulkSMSBD, GreenWeb, or any HTTPS SMS API).
// Enforces HTTPS and blocks private/loopback/metadata IP targets (including IPv4-mapped IPv6 and DNS rebinding) outside test mode.
// Secrets are decrypted only on the server and never returned or logged.

import { isIP } from 'node:net';
import { isPublicAddress, resolvePublicAddress } from '../pdf/safe-media';
import {
  isAndroidSmsGateMobilePath,
  isAndroidSmsGateUrl,
  normalizeBdPhoneToE164,
} from './android-sms-gateway';

const REQUEST_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 64 * 1024;

export type HttpSmsMethod = 'POST_JSON' | 'POST_FORM' | 'GET_QUERY';
export type HttpSmsAuthMode = 'bearer' | 'header_x_api_key' | 'body_param' | 'query_param';

export interface HttpSmsProviderConfig {
  providerName: string;
  endpointUrl: string;
  httpMethod: HttpSmsMethod;
  authMode: HttpSmsAuthMode;
  senderId: string;
  apiKeyParam: string;
  toParam: string;
  messageParam: string;
  senderParam: string;
}

export interface HttpSmsSendInput {
  config: HttpSmsProviderConfig;
  apiKey: string | null;
  phone: string;
  text: string;
  idempotencyKey?: string;
}

export interface HttpSmsSendResult {
  ok: boolean;
  messageId?: string;
  httpStatus?: number;
  errorEn?: string;
  providerSnippet?: string;
}

export const DEFAULT_HTTP_SMS_PROVIDER_CONFIG: HttpSmsProviderConfig = {
  providerName: 'Third-Party SMS Provider',
  endpointUrl: '',
  httpMethod: 'POST_JSON',
  authMode: 'bearer',
  senderId: '',
  apiKeyParam: 'api_key',
  toParam: 'to',
  messageParam: 'message',
  senderParam: 'senderid',
};

function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === 'metadata.goog'
  ) {
    return true;
  }
  if (isIP(host)) {
    return !isPublicAddress(host);
  }
  return false;
}

export function validateHttpSmsEndpointUrl(rawUrl: string): { ok: true; url: URL } | { ok: false; errorEn: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { ok: false, errorEn: 'SMS provider endpoint URL is not configured.' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, errorEn: 'SMS provider endpoint URL is invalid.' };
  }
  const isTest = process.env.NODE_ENV === 'test';
  const isLocalTestHost = isTest && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
  if (parsed.protocol !== 'https:' && !(isLocalTestHost && parsed.protocol === 'http:')) {
    return { ok: false, errorEn: 'SMS provider endpoint must use HTTPS.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, errorEn: 'Do not embed credentials directly in the SMS endpoint URL.' };
  }
  if (isAndroidSmsGateUrl(parsed.toString()) || isAndroidSmsGateMobilePath(parsed.toString())) {
    return {
      ok: false,
      errorEn:
        'api.sms-gate.app belongs in Phone SMS Gateway (Basic Auth), not Third-Party HTTP SMS Provider. Do not use /mobile/v1.',
    };
  }
  if (!isLocalTestHost && isBlockedHostname(parsed.hostname)) {
    return { ok: false, errorEn: 'SMS provider endpoint cannot target private or loopback network addresses.' };
  }
  return { ok: true, url: parsed };
}

async function readBoundedText(response: Response): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      total += next.value.byteLength;
      if (total > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        break;
      }
      chunks.push(next.value);
    }
  } catch {
    return '';
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseProviderPayload(rawText: string): {
  failedByBody: boolean;
  messageId?: string;
  errorDetail?: string;
  snippet?: string;
} {
  const trimmed = rawText.trim();
  const snippet = trimmed.slice(0, 160) || undefined;
  if (!trimmed) return { failedByBody: false };

  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const codeNum =
        typeof parsed.response_code === 'number'
          ? parsed.response_code
          : typeof parsed.response_code === 'string' && /^\d+$/.test(parsed.response_code)
          ? Number(parsed.response_code)
          : null;
      const explicitFalse = parsed.success === false || parsed.ok === false || parsed.status === 'error' || parsed.status === 'failed';
      const bulkSmsError = codeNum !== null && codeNum !== 202 && codeNum !== 200 && codeNum !== 1000 && codeNum >= 400;
      const messageIdCandidate =
        parsed.message_id ?? parsed.messageId ?? parsed.id ?? parsed.sms_id ?? parsed.request_id ?? (parsed.data as Record<string, unknown> | undefined)?.id;
      const errorCandidate =
        parsed.error_message ?? parsed.error ?? parsed.message ?? parsed.error_description;

      if (explicitFalse || bulkSmsError) {
        return {
          failedByBody: true,
          errorDetail: typeof errorCandidate === 'string' ? errorCandidate.slice(0, 160) : `Provider error code ${codeNum ?? 'unknown'}`,
          snippet,
        };
      }
      return {
        failedByBody: false,
        messageId: typeof messageIdCandidate === 'string' || typeof messageIdCandidate === 'number' ? String(messageIdCandidate).slice(0, 100) : undefined,
        snippet,
      };
    }
  } catch {
    // Non-JSON plain text response (some BD SMS APIs return "OK: 12345" or "Error: Invalid API Key").
    if (/^(error|err|fail|invalid)/i.test(trimmed)) {
      return { failedByBody: true, errorDetail: trimmed.slice(0, 160), snippet };
    }
  }

  return { failedByBody: false, snippet };
}

export async function sendHttpProviderSms(
  input: HttpSmsSendInput,
  transport: typeof fetch = fetch,
  resolveAddress?: typeof resolvePublicAddress
): Promise<HttpSmsSendResult> {
  const urlCheck = validateHttpSmsEndpointUrl(input.config.endpointUrl);
  if (!urlCheck.ok) return { ok: false, errorEn: urlCheck.errorEn };

  const isLocalTestHost =
    process.env.NODE_ENV === 'test' &&
    (urlCheck.url.hostname === '127.0.0.1' || urlCheck.url.hostname === 'localhost');
  const cleanHost = urlCheck.url.hostname.replace(/^\[|\]$/g, '');
  const shouldResolveDns = !isLocalTestHost && !isIP(cleanHost) && (transport === fetch || Boolean(resolveAddress));
  if (shouldResolveDns) {
    const resolver = resolveAddress ?? resolvePublicAddress;
    const resolved = await resolver(cleanHost);
    if (!resolved) {
      return {
        ok: false,
        errorEn: 'SMS provider endpoint resolved to a private, loopback, or unreachable address.',
      };
    }
  }

  const phone = normalizeBdPhoneToE164(input.phone);
  const text = input.text.trim();
  if (!phone) return { ok: false, errorEn: 'Invalid BD recipient phone number (01XXXXXXXXX or +8801XXXXXXXXX required).' };
  if (!text || text.length > 1200) return { ok: false, errorEn: 'SMS text must be between 1 and 1200 characters.' };

  const apiKey = input.apiKey?.trim() ?? '';
  const cfg = {
    ...DEFAULT_HTTP_SMS_PROVIDER_CONFIG,
    ...input.config,
    apiKeyParam: (input.config.apiKeyParam || 'api_key').trim(),
    toParam: (input.config.toParam || 'to').trim(),
    messageParam: (input.config.messageParam || 'message').trim(),
    senderParam: (input.config.senderParam || 'senderid').trim(),
  };

  const targetUrl = new URL(urlCheck.url.toString());
  const headers: Record<string, string> = {
    Accept: 'application/json, text/plain;q=0.9',
    ...(input.idempotencyKey ? { 'Idempotency-Key': input.idempotencyKey } : {}),
  };

  const effectiveAuthMode: HttpSmsAuthMode =
    cfg.httpMethod === 'GET_QUERY' && cfg.authMode === 'body_param' ? 'query_param' : cfg.authMode;

  if (apiKey) {
    if (effectiveAuthMode === 'bearer') headers.Authorization = `Bearer ${apiKey}`;
    else if (effectiveAuthMode === 'header_x_api_key') headers['x-api-key'] = apiKey;
    else if (effectiveAuthMode === 'query_param') targetUrl.searchParams.set(cfg.apiKeyParam, apiKey);
  }

  const fields: Record<string, string> = {
    [cfg.toParam]: phone,
    [cfg.messageParam]: text,
  };
  if (cfg.senderId.trim()) fields[cfg.senderParam] = cfg.senderId.trim();
  if (apiKey && effectiveAuthMode === 'body_param') fields[cfg.apiKeyParam] = apiKey;

  let method: 'GET' | 'POST' = 'POST';
  let body: string | undefined;

  if (cfg.httpMethod === 'GET_QUERY') {
    method = 'GET';
    for (const [k, v] of Object.entries(fields)) targetUrl.searchParams.set(k, v);
  } else if (cfg.httpMethod === 'POST_FORM') {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(fields).toString();
  } else {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(fields);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await transport(targetUrl.toString(), {
      method,
      headers,
      ...(body !== undefined ? { body } : {}),
      redirect: 'error',
      signal: controller.signal,
    });
    const rawText = await readBoundedText(response);
    const parsed = parseProviderPayload(rawText);

    if (!response.ok) {
      return {
        ok: false,
        httpStatus: response.status,
        errorEn: `${cfg.providerName} returned HTTP ${response.status}${parsed.errorDetail ? `: ${parsed.errorDetail}` : '.'}`,
        providerSnippet: parsed.snippet,
      };
    }

    if (parsed.failedByBody) {
      return {
        ok: false,
        httpStatus: response.status,
        errorEn: `${cfg.providerName} rejected SMS: ${parsed.errorDetail ?? 'Provider reported error.'}`,
        providerSnippet: parsed.snippet,
      };
    }

    return {
      ok: true,
      httpStatus: response.status,
      messageId: parsed.messageId ?? `http-sms-${Date.now()}`,
      providerSnippet: parsed.snippet,
    };
  } catch {
    return {
      ok: false,
      errorEn: controller.signal.aborted
        ? `${cfg.providerName} request timed out after ${REQUEST_TIMEOUT_MS / 1000} seconds.`
        : `Could not reach ${cfg.providerName} endpoint.`,
    };
  } finally {
    clearTimeout(timer);
  }
}
