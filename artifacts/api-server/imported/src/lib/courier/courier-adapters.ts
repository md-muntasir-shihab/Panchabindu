import type {
  CanonicalCourierStatus,
  CourierEnvironment,
  CourierHubAdapterType,
  CourierProviderSettingsDTO,
} from '../../types/domain';
import {
  sanitizeProviderError,
  timingSafeEqualStrings,
  verifyHmacSignature,
} from './courier-crypto';
import { normalizeCourierStatus } from './courier-status-normalizer';

if ('window' in globalThis) {
  throw new Error('SECURITY_VIOLATION: courier-adapters.ts is server-only.');
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface AdapterCallContext {
  slug: string;
  name: string;
  adapterType: CourierHubAdapterType;
  environment: CourierEnvironment;
  credentials: Record<string, string>;
  tokens?: Record<string, string>;
  settings: CourierProviderSettingsDTO;
  trackingUrlTemplate?: string | null;
  fetchFn?: FetchLike;
  timeoutMs?: number;
  onTokensUpdated?: (nextTokens: Record<string, string>) => void;
}

export interface BookParcelInput {
  orderNo: string;
  recipientName: string;
  recipientPhone: string;
  recipientAddress: string;
  recipientCity: string;
  recipientZone: string;
  recipientArea: string;
  districtName: string;
  upazilaName: string;
  codAmountTaka: number;
  weightGrams: number;
  itemQuantity: number;
  itemDescription: string;
  specialInstruction?: string;
  isPaidPrepaid?: boolean;
  storeId?: string;
  deliveryAreaId?: number;
}

export interface BookParcelOutput {
  success: boolean;
  manualMode?: boolean;
  consignmentId?: string;
  trackingCode?: string;
  trackingUrl?: string;
  canonicalStatus?: CanonicalCourierStatus;
  rawResponse?: Record<string, unknown>;
  error?: string;
  errorBn?: string;
  httpStatus?: number;
}

export interface SyncStatusInput {
  orderNo: string;
  consignmentId?: string | null;
  trackingCode?: string | null;
}

export interface SyncStatusOutput {
  success: boolean;
  manualMode?: boolean;
  rawStatus?: string;
  canonicalStatus?: CanonicalCourierStatus | null;
  trackingMessage?: string;
  collectedCodTaka?: number;
  rawResponse?: Record<string, unknown>;
  error?: string;
  httpStatus?: number;
}

export interface WebhookParseContext {
  slug: string;
  adapterType: CourierHubAdapterType;
  rawBody: string;
  parsedBody: Record<string, unknown>;
  headers: Record<string, string>;
  queryParams?: Record<string, string>;
  webhookSecret: string | null;
}

export interface ParsedCourierWebhookResult {
  verified: boolean;
  isHandshake?: boolean;
  httpStatus: number;
  responseHeaders?: Record<string, string>;
  responseBody?: Record<string, unknown>;
  verificationStatus:
    | 'verified'
    | 'handshake'
    | 'rejected_signature'
    | 'missing_secret'
    | 'invalid_payload';
  verificationError?: string;
  eventId?: string;
  orderNo?: string | null;
  consignmentId?: string | null;
  trackingCode?: string | null;
  rawStatus?: string | null;
  canonicalStatus?: CanonicalCourierStatus | null;
  collectedCodTaka?: number | null;
  deliveryChargeTaka?: number | null;
  trackingMessage?: string | null;
}

export interface TestConnectionOutput {
  success: boolean;
  messageEn: string;
  messageBn: string;
  stores?: Array<{ id: string; name: string; address?: string }>;
  locationsCount?: number;
  balanceTaka?: number;
  httpStatus?: number;
}

export interface MultiCourierAdapter {
  adapterType: CourierHubAdapterType;
  bookParcel(ctx: AdapterCallContext, req: BookParcelInput): Promise<BookParcelOutput>;
  syncStatus(ctx: AdapterCallContext, req: SyncStatusInput): Promise<SyncStatusOutput>;
  parseWebhook(ctx: WebhookParseContext): ParsedCourierWebhookResult;
  testConnection(ctx: AdapterCallContext): Promise<TestConnectionOutput>;
}

const DEFAULT_TIMEOUT_MS = 15_000;

function getHeader(headers: Record<string, string>, name: string): string {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) return v.trim();
  }
  return '';
}

function asString(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function asObject(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function normalizePhone11(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('880') && digits.length === 13) return `0${digits.slice(3)}`;
  if (digits.startsWith('1') && digits.length === 10) return `0${digits}`;
  return digits;
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  ctx: AdapterCallContext
): Promise<{ ok: boolean; status: number; data: Record<string, unknown>; rawText: string }> {
  const fetchFn = ctx.fetchFn ?? globalThis.fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), ctx.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    const res = await fetchFn(url, { ...init, signal: controller.signal });
    const rawText = await res.text();
    let parsed: Record<string, unknown> = {};
    if (rawText) {
      try {
        const json: unknown = JSON.parse(rawText);
        parsed = Array.isArray(json) ? { items: json } : asObject(json);
      } catch {
        parsed = { rawText: rawText.slice(0, 400) };
      }
    }
    return { ok: res.ok, status: res.status, data: parsed, rawText };
  } finally {
    clearTimeout(timeout);
  }
}

function verifyBearerOrHmacWebhook(
  ctx: WebhookParseContext,
  extraSecretHeaders: string[] = []
): { ok: boolean; status: 'verified' | 'missing_secret' | 'rejected_signature'; error?: string } {
  const secret = (ctx.webhookSecret ?? '').trim();
  if (!secret) {
    return { ok: false, status: 'missing_secret', error: 'Webhook secret is not configured for this courier.' };
  }

  // 1. Authorization: Bearer <secret>
  const authHeader = getHeader(ctx.headers, 'authorization');
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (timingSafeEqualStrings(token, secret)) {
      return { ok: true, status: 'verified' };
    }
  }

  // 2. Provider-specific signature or secret headers (exact match OR HMAC-SHA256)
  for (const headerName of [...extraSecretHeaders, 'x-webhook-signature']) {
    const headerVal = getHeader(ctx.headers, headerName);
    if (!headerVal) continue;
    if (timingSafeEqualStrings(headerVal, secret) || verifyHmacSignature(secret, ctx.rawBody, headerVal)) {
      return { ok: true, status: 'verified' };
    }
  }

  // 3. Optional query secret token (used by some RedX/Paperfly setups)
  const queryToken = (ctx.queryParams?.token || ctx.queryParams?.secret || '').trim();
  if (queryToken && timingSafeEqualStrings(queryToken, secret)) {
    return { ok: true, status: 'verified' };
  }

  return { ok: false, status: 'rejected_signature', error: 'Invalid courier webhook signature or bearer token.' };
}

// ============================================================================
// 1. PATHAO ADAPTER (API V2.0 + HERMES, OAUTH AUTO-REFRESH + SINGLE 401 RETRY)
// ============================================================================

function getPathaoBaseUrl(env: CourierEnvironment): string {
  return env === 'production'
    ? 'https://api-hermes.pathao.com'
    : 'https://courier-api-sandbox.pathao.com';
}

async function issuePathaoAccessToken(
  ctx: AdapterCallContext,
  forceRefresh: boolean
): Promise<{ token: string; error?: string }> {
  const baseUrl = getPathaoBaseUrl(ctx.environment);
  const savedAccessToken = (ctx.tokens?.access_token || ctx.credentials.api_token || ctx.credentials.access_token || '').trim();
  const expiresAtMs = Number(ctx.tokens?.expires_at_ms || '0');
  const nowMs = Date.now();

  if (!forceRefresh && savedAccessToken && (!expiresAtMs || expiresAtMs - nowMs > 60_000)) {
    return { token: savedAccessToken };
  }

  const refreshToken = (ctx.tokens?.refresh_token || ctx.credentials.refresh_token || '').trim();
  const clientId = (ctx.credentials.client_id || '').trim();
  const clientSecret = (ctx.credentials.client_secret || '').trim();
  const username = (ctx.credentials.username || '').trim();
  const password = (ctx.credentials.password || '').trim();

  if (!clientId || !clientSecret) {
    if (savedAccessToken && !forceRefresh) return { token: savedAccessToken };
    return {
      token: '',
      error: 'Pathao credentials incomplete: provide API Token or Client ID + Client Secret with Refresh Token/Password.',
    };
  }

  const body: Record<string, string> = refreshToken
    ? {
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      }
    : {
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'password',
        username,
        password,
      };

  const res = await fetchJsonWithTimeout(
    `${baseUrl}/aladdin/api/v1/issue-token`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    },
    ctx
  );

  const nextAccess = asString(res.data.access_token);
  if (!res.ok || !nextAccess) {
    return {
      token: '',
      error: sanitizeProviderError(
        asString(res.data.message) || `Pathao token refresh failed (HTTP ${res.status})`,
        [clientSecret, password, refreshToken]
      ),
    };
  }

  const nextRefresh = asString(res.data.refresh_token) || refreshToken;
  const expiresInSec = asNumber(res.data.expires_in) ?? 3600;
  ctx.onTokensUpdated?.({
    access_token: nextAccess,
    ...(nextRefresh ? { refresh_token: nextRefresh } : {}),
    expires_at_ms: String(Date.now() + expiresInSec * 1000),
  });

  return { token: nextAccess };
}

async function pathaoAuthorizedFetch(
  ctx: AdapterCallContext,
  path: string,
  init: RequestInit
): Promise<{ ok: boolean; status: number; data: Record<string, unknown>; error?: string }> {
  const baseUrl = getPathaoBaseUrl(ctx.environment);
  const firstToken = await issuePathaoAccessToken(ctx, false);
  if (!firstToken.token) {
    return { ok: false, status: 401, data: {}, error: firstToken.error || 'Pathao token unavailable.' };
  }

  const runWithToken = (token: string) =>
    fetchJsonWithTimeout(
      `${baseUrl}${path}`,
      {
        ...init,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          ...(init.headers as Record<string, string> | undefined),
          Authorization: `Bearer ${token}`,
        },
      },
      ctx
    );

  let response = await runWithToken(firstToken.token);
  if (response.status === 401) {
    // Single automatic V2.0 token refresh + retry
    const refreshed = await issuePathaoAccessToken(ctx, true);
    if (refreshed.token) {
      response = await runWithToken(refreshed.token);
    }
  }
  return { ok: response.ok, status: response.status, data: response.data };
}

const pathaoAdapter: MultiCourierAdapter = {
  adapterType: 'pathao',

  async testConnection(ctx) {
    try {
      const storesRes = await pathaoAuthorizedFetch(ctx, '/aladdin/api/v1/stores', { method: 'GET' });
      if (!storesRes.ok) {
        return {
          success: false,
          httpStatus: storesRes.status,
          messageEn: sanitizeProviderError(
            storesRes.error || asString(storesRes.data.message) || `Pathao connection failed (HTTP ${storesRes.status})`,
            Object.values(ctx.credentials)
          ),
          messageBn: `Pathao কানেকশন ব্যর্থ (HTTP ${storesRes.status})। ক্রেডেনশিয়াল ও এনভায়রনমেন্ট যাচাই করুন।`,
        };
      }
      const dataNode = asObject(storesRes.data.data);
      const rawStores = Array.isArray(dataNode.data)
        ? dataNode.data
        : Array.isArray(storesRes.data.data)
        ? storesRes.data.data
        : [];
      const stores = rawStores
        .map((item) => {
          const obj = asObject(item);
          const id = asString(obj.store_id ?? obj.id);
          const name = asString(obj.store_name ?? obj.name);
          if (!id || !name) return null;
          return { id, name, address: asString(obj.store_address ?? obj.address) || undefined };
        })
        .filter((s): s is NonNullable<typeof s> => Boolean(s));

      let locationsCount = 0;
      const citiesRes = await pathaoAuthorizedFetch(ctx, '/aladdin/api/v1/city-list', { method: 'GET' }).catch(() => null);
      if (citiesRes?.ok) {
        const cityData = asObject(citiesRes.data.data);
        const list = Array.isArray(cityData.data) ? cityData.data : [];
        locationsCount = list.length;
      }

      return {
        success: true,
        httpStatus: storesRes.status,
        stores,
        locationsCount,
        messageEn: `Connected to Pathao (${ctx.environment}). Found ${stores.length} store(s) and ${locationsCount} cities.`,
        messageBn: `Pathao (${ctx.environment}) সংযোগ সফল। ${stores.length}টি স্টোর এবং ${locationsCount}টি শহর পাওয়া গেছে।`,
      };
    } catch (err) {
      const msg = sanitizeProviderError(err instanceof Error ? err.message : 'Network error', Object.values(ctx.credentials));
      return {
        success: false,
        messageEn: `Pathao test error: ${msg}`,
        messageBn: `Pathao টেস্ট ত্রুটি: ${msg}`,
      };
    }
  },

  async bookParcel(ctx, req) {
    try {
      const storeId = Number(req.storeId || ctx.credentials.store_id || ctx.settings.defaultStoreId || '0');
      if (!storeId) {
        return {
          success: false,
          error: 'Pathao Store ID is required. Run "Test Connection" or set Store ID in Courier Hub.',
          errorBn: 'Pathao Store ID সেট করা নেই। Courier Hub-এ Store ID দিন অথবা Test Connection চালান।',
        };
      }

      // Resolve city_id & zone_id dynamically via Pathao API when not explicitly cached
      let cityId = 1;
      let zoneId = 1;
      const citiesRes = await pathaoAuthorizedFetch(ctx, '/aladdin/api/v1/city-list', { method: 'GET' }).catch(() => null);
      if (citiesRes?.ok) {
        const citiesList = Array.isArray(asObject(citiesRes.data.data).data)
          ? (asObject(citiesRes.data.data).data as unknown[])
          : [];
        const needle = (req.recipientCity || req.districtName || 'Dhaka').toLowerCase();
        const matchedCity = citiesList.find((c) =>
          asString(asObject(c).city_name).toLowerCase().includes(needle)
        );
        if (matchedCity) {
          cityId = Number(asObject(matchedCity).city_id) || 1;
        }
        const zonesRes = await pathaoAuthorizedFetch(
          ctx,
          `/aladdin/api/v1/cities/${cityId}/zone-list`,
          { method: 'GET' }
        ).catch(() => null);
        if (zonesRes?.ok) {
          const zonesList = Array.isArray(asObject(zonesRes.data.data).data)
            ? (asObject(zonesRes.data.data).data as unknown[])
            : [];
          const zoneNeedle = (req.recipientZone || req.upazilaName || '').toLowerCase();
          const matchedZone =
            zonesList.find((z) => asString(asObject(z).zone_name).toLowerCase().includes(zoneNeedle)) ||
            zonesList[0];
          if (matchedZone) {
            zoneId = Number(asObject(matchedZone).zone_id) || 1;
          }
        }
      }

      const payload = {
        store_id: storeId,
        merchant_order_id: req.orderNo,
        recipient_name: req.recipientName,
        recipient_phone: normalizePhone11(req.recipientPhone),
        recipient_address: req.recipientAddress.slice(0, 220),
        recipient_city: cityId,
        recipient_zone: zoneId,
        delivery_type: ctx.settings.defaultDeliveryType ?? 48,
        item_type: ctx.settings.defaultItemType ?? 2,
        special_instruction: req.specialInstruction || '',
        item_quantity: Math.max(1, req.itemQuantity),
        item_weight: Number(Math.max(0.5, req.weightGrams / 1000).toFixed(2)),
        amount_to_collect: Math.max(0, Math.round(req.codAmountTaka)),
        item_description: req.itemDescription.slice(0, 200),
      };

      const res = await pathaoAuthorizedFetch(ctx, '/aladdin/api/v1/orders', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      const dataObj = asObject(res.data.data);
      const consignmentId = asString(dataObj.consignment_id ?? res.data.consignment_id);
      if (!res.ok || !consignmentId) {
        const errMsg = sanitizeProviderError(
          res.error || asString(res.data.message) || `Pathao booking failed (HTTP ${res.status})`,
          Object.values(ctx.credentials)
        );
        return {
          success: false,
          httpStatus: res.status,
          rawResponse: res.data,
          error: errMsg,
          errorBn: `Pathao বুকিং ব্যর্থ: ${errMsg}`,
        };
      }

      return {
        success: true,
        httpStatus: res.status,
        consignmentId,
        trackingCode: consignmentId,
        trackingUrl: `https://pathao.com/courier/tracking/?consignment_id=${encodeURIComponent(consignmentId)}`,
        canonicalStatus: 'booked',
        rawResponse: res.data,
      };
    } catch (err) {
      const msg = sanitizeProviderError(err instanceof Error ? err.message : 'Network error', Object.values(ctx.credentials));
      return { success: false, error: msg, errorBn: `Pathao বুকিং নেটওয়ার্ক ত্রুটি: ${msg}` };
    }
  },

  async syncStatus(ctx, req) {
    const cid = (req.consignmentId || req.trackingCode || '').trim();
    if (!cid) return { success: false, error: 'Missing Pathao consignment ID.' };
    try {
      const res = await pathaoAuthorizedFetch(
        ctx,
        `/aladdin/api/v1/orders/${encodeURIComponent(cid)}/info`,
        { method: 'GET' }
      );
      if (!res.ok) {
        return {
          success: false,
          httpStatus: res.status,
          error: sanitizeProviderError(asString(res.data.message) || `Pathao sync failed (HTTP ${res.status})`, Object.values(ctx.credentials)),
        };
      }
      const dataObj = asObject(res.data.data);
      const rawStatus = asString(dataObj.order_status_slug || dataObj.order_status || res.data.order_status);
      return {
        success: true,
        httpStatus: res.status,
        rawStatus,
        canonicalStatus: normalizeCourierStatus(rawStatus),
        collectedCodTaka: asNumber(dataObj.collected_amount) ?? undefined,
        rawResponse: res.data,
      };
    } catch (err) {
      return { success: false, error: sanitizeProviderError(err instanceof Error ? err.message : 'Sync failed', Object.values(ctx.credentials)) };
    }
  },

  parseWebhook(ctx) {
    const eventName = asString(ctx.parsedBody.event).toLowerCase();
    const secret = (ctx.webhookSecret ?? '').trim();

    // Pathao integration verification handshake: returns HTTP 202 + secret header
    if (eventName === 'webhook_integration') {
      if (!secret) {
        return {
          verified: false,
          isHandshake: true,
          httpStatus: 503,
          verificationStatus: 'missing_secret',
          verificationError: 'Pathao webhook secret is not configured.',
        };
      }
      const providedSig = getHeader(ctx.headers, 'x-pathao-signature');
      if (providedSig && !timingSafeEqualStrings(providedSig, secret) && !verifyHmacSignature(secret, ctx.rawBody, providedSig)) {
        return {
          verified: false,
          isHandshake: true,
          httpStatus: 401,
          verificationStatus: 'rejected_signature',
          verificationError: 'Invalid X-PATHAO-Signature during webhook integration check.',
        };
      }
      return {
        verified: true,
        isHandshake: true,
        httpStatus: 202,
        verificationStatus: 'handshake',
        responseHeaders: { 'X-Pathao-Merchant-Webhook-Integration-Secret': secret },
        responseBody: { success: true, event: 'webhook_integration', accepted: true },
      };
    }

    const auth = verifyBearerOrHmacWebhook(ctx, ['x-pathao-signature']);
    if (!auth.ok) {
      return {
        verified: false,
        httpStatus: auth.status === 'missing_secret' ? 503 : 401,
        verificationStatus: auth.status,
        verificationError: auth.error,
      };
    }

    const consignmentId = asString(ctx.parsedBody.consignment_id) || null;
    const orderNo = asString(ctx.parsedBody.merchant_order_id || ctx.parsedBody.orderNo) || null;
    const rawStatus = asString(ctx.parsedBody.order_status_slug || ctx.parsedBody.order_status || ctx.parsedBody.event || ctx.parsedBody.rawStatus);
    const canonicalStatus = normalizeCourierStatus(rawStatus);
    const eventId =
      asString(ctx.parsedBody.event_id || ctx.parsedBody.eventId) ||
      `pathao:${consignmentId || orderNo || 'unknown'}:${rawStatus}:${asString(ctx.parsedBody.updated_at)}`;

    return {
      verified: true,
      httpStatus: 200,
      verificationStatus: 'verified',
      eventId,
      orderNo,
      consignmentId,
      trackingCode: consignmentId,
      rawStatus: rawStatus || null,
      canonicalStatus,
      collectedCodTaka: asNumber(ctx.parsedBody.collected_amount),
      deliveryChargeTaka: asNumber(ctx.parsedBody.delivery_fee),
      trackingMessage: asString(ctx.parsedBody.reason || ctx.parsedBody.order_status) || null,
    };
  },
};

// ============================================================================
// 2. STEADFAST ADAPTER (portal.packzy.com/api/v1 — Api-Key & Secret-Key)
// ============================================================================

const STEADFAST_BASE_URL = 'https://portal.packzy.com/api/v1';

function getSteadfastHeaders(ctx: AdapterCallContext): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'Api-Key': (ctx.credentials.api_key || '').trim(),
    'Secret-Key': (ctx.credentials.secret_key || '').trim(),
  };
}

const steadfastAdapter: MultiCourierAdapter = {
  adapterType: 'steadfast',

  async testConnection(ctx) {
    const apiKey = (ctx.credentials.api_key || '').trim();
    const secretKey = (ctx.credentials.secret_key || '').trim();
    if (!apiKey || !secretKey) {
      return {
        success: false,
        messageEn: 'Steadfast requires both Api-Key and Secret-Key.',
        messageBn: 'Steadfast-এর জন্য Api-Key এবং Secret-Key দুটোই আবশ্যক।',
      };
    }
    try {
      const res = await fetchJsonWithTimeout(
        `${STEADFAST_BASE_URL}/get_balance`,
        { method: 'GET', headers: getSteadfastHeaders(ctx) },
        ctx
      );
      if (!res.ok || (res.data.status !== undefined && Number(res.data.status) >= 400)) {
        const msg = sanitizeProviderError(
          asString(res.data.message) || `Steadfast auth failed (HTTP ${res.status})`,
          [apiKey, secretKey]
        );
        return { success: false, httpStatus: res.status, messageEn: msg, messageBn: `Steadfast কানেকশন ব্যর্থ: ${msg}` };
      }
      const balance = asNumber(res.data.current_balance) ?? 0;
      return {
        success: true,
        httpStatus: res.status,
        balanceTaka: balance,
        messageEn: `Connected to Steadfast Packzy API. Current balance: ৳${balance}.`,
        messageBn: `Steadfast Packzy API সংযোগ সফল। বর্তমান ব্যালেন্স: ৳${balance}।`,
      };
    } catch (err) {
      const msg = sanitizeProviderError(err instanceof Error ? err.message : 'Network error', [apiKey, secretKey]);
      return { success: false, messageEn: msg, messageBn: `Steadfast নেটওয়ার্ক ত্রুটি: ${msg}` };
    }
  },

  async bookParcel(ctx, req) {
    const apiKey = (ctx.credentials.api_key || '').trim();
    const secretKey = (ctx.credentials.secret_key || '').trim();
    if (!apiKey || !secretKey) {
      return {
        success: false,
        error: 'Steadfast Api-Key and Secret-Key are not configured.',
        errorBn: 'Steadfast Api-Key এবং Secret-Key কনফিগার করা নেই।',
      };
    }
    try {
      const payload = {
        invoice: req.orderNo,
        recipient_name: req.recipientName.slice(0, 100),
        recipient_phone: normalizePhone11(req.recipientPhone),
        recipient_address: req.recipientAddress.slice(0, 250),
        cod_amount: Math.max(0, Math.round(req.codAmountTaka)),
        note: (req.specialInstruction || req.itemDescription || '').slice(0, 200),
      };
      const res = await fetchJsonWithTimeout(
        `${STEADFAST_BASE_URL}/create_order`,
        {
          method: 'POST',
          headers: getSteadfastHeaders(ctx),
          body: JSON.stringify(payload),
        },
        ctx
      );
      const consignment = asObject(res.data.consignment);
      const consignmentId = asString(consignment.consignment_id ?? res.data.consignment_id);
      const trackingCode = asString(consignment.tracking_code ?? res.data.tracking_code) || consignmentId;

      if (!res.ok || !consignmentId) {
        const errMsg = sanitizeProviderError(
          asString(res.data.message) || JSON.stringify(res.data.errors || `HTTP ${res.status}`),
          [apiKey, secretKey]
        );
        return {
          success: false,
          httpStatus: res.status,
          rawResponse: res.data,
          error: errMsg,
          errorBn: `Steadfast বুকিং ব্যর্থ: ${errMsg}`,
        };
      }

      return {
        success: true,
        httpStatus: res.status,
        consignmentId,
        trackingCode,
        trackingUrl: `https://steadfast.com.bd/t/${encodeURIComponent(trackingCode)}`,
        canonicalStatus: normalizeCourierStatus(asString(consignment.status)) ?? 'booked',
        rawResponse: res.data,
      };
    } catch (err) {
      const msg = sanitizeProviderError(err instanceof Error ? err.message : 'Network error', [apiKey, secretKey]);
      return { success: false, error: msg, errorBn: `Steadfast নেটওয়ার্ক ত্রুটি: ${msg}` };
    }
  },

  async syncStatus(ctx, req) {
    const cid = (req.consignmentId || '').trim();
    const code = (req.trackingCode || '').trim();
    const path = cid
      ? `/status_by_cid/${encodeURIComponent(cid)}`
      : code
      ? `/status_by_trackingcode/${encodeURIComponent(code)}`
      : `/status_by_invoice/${encodeURIComponent(req.orderNo)}`;

    try {
      const res = await fetchJsonWithTimeout(
        `${STEADFAST_BASE_URL}${path}`,
        { method: 'GET', headers: getSteadfastHeaders(ctx) },
        ctx
      );
      if (!res.ok) {
        return {
          success: false,
          httpStatus: res.status,
          error: sanitizeProviderError(asString(res.data.message) || `Steadfast sync failed (HTTP ${res.status})`, Object.values(ctx.credentials)),
        };
      }
      const rawStatus = asString(res.data.delivery_status || res.data.status);
      return {
        success: true,
        httpStatus: res.status,
        rawStatus,
        canonicalStatus: normalizeCourierStatus(rawStatus),
        rawResponse: res.data,
      };
    } catch (err) {
      return { success: false, error: sanitizeProviderError(err instanceof Error ? err.message : 'Sync error', Object.values(ctx.credentials)) };
    }
  },

  parseWebhook(ctx) {
    const auth = verifyBearerOrHmacWebhook(ctx);
    if (!auth.ok) {
      return {
        verified: false,
        httpStatus: auth.status === 'missing_secret' ? 503 : 401,
        verificationStatus: auth.status,
        verificationError: auth.error,
      };
    }

    const consignmentId = asString(ctx.parsedBody.consignment_id) || null;
    const orderNo = asString(ctx.parsedBody.invoice || ctx.parsedBody.orderNo) || null;
    const trackingCode = asString(ctx.parsedBody.tracking_code) || null;
    const rawStatus = asString(ctx.parsedBody.status || ctx.parsedBody.rawStatus);
    const canonicalStatus = normalizeCourierStatus(rawStatus);
    const eventId =
      asString(ctx.parsedBody.event_id || ctx.parsedBody.eventId) ||
      `steadfast:${consignmentId || orderNo || 'unknown'}:${rawStatus}:${asString(ctx.parsedBody.updated_at)}`;

    return {
      verified: true,
      httpStatus: 200,
      verificationStatus: 'verified',
      eventId,
      orderNo,
      consignmentId,
      trackingCode,
      rawStatus: rawStatus || null,
      canonicalStatus,
      collectedCodTaka: asNumber(ctx.parsedBody.cod_amount),
      deliveryChargeTaka: asNumber(ctx.parsedBody.delivery_charge),
      trackingMessage: asString(ctx.parsedBody.tracking_message) || null,
    };
  },
};

// ============================================================================
// 3. REDX ADAPTER (openapi.redx.com.bd/v1.0.0-beta — API-ACCESS-TOKEN: Bearer)
// ============================================================================

function getRedxBaseUrl(env: CourierEnvironment): string {
  return env === 'production'
    ? 'https://openapi.redx.com.bd/v1.0.0-beta'
    : 'https://sandbox.redx.com.bd/v1.0.0-beta';
}

function getRedxHeaders(ctx: AdapterCallContext): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'API-ACCESS-TOKEN': `Bearer ${(ctx.credentials.access_token || '').trim()}`,
  };
}

const redxAdapter: MultiCourierAdapter = {
  adapterType: 'redx',

  async testConnection(ctx) {
    const token = (ctx.credentials.access_token || '').trim();
    if (!token) {
      return {
        success: false,
        messageEn: 'RedX Access Token is required.',
        messageBn: 'RedX Access Token দেওয়া আবশ্যক।',
      };
    }
    try {
      const baseUrl = getRedxBaseUrl(ctx.environment);
      const storesRes = await fetchJsonWithTimeout(
        `${baseUrl}/pickup/stores`,
        { method: 'GET', headers: getRedxHeaders(ctx) },
        ctx
      );
      if (!storesRes.ok) {
        const msg = sanitizeProviderError(asString(storesRes.data.message) || `RedX auth failed (HTTP ${storesRes.status})`, [token]);
        return { success: false, httpStatus: storesRes.status, messageEn: msg, messageBn: `RedX কানেকশন ব্যর্থ: ${msg}` };
      }
      const rawStores = Array.isArray(storesRes.data.pickup_stores) ? storesRes.data.pickup_stores : [];
      const stores = rawStores
        .map((s) => {
          const o = asObject(s);
          const id = asString(o.id);
          const name = asString(o.name);
          return id && name ? { id, name, address: asString(o.address) || undefined } : null;
        })
        .filter((s): s is NonNullable<typeof s> => Boolean(s));

      const areasRes = await fetchJsonWithTimeout(`${baseUrl}/areas`, { method: 'GET', headers: getRedxHeaders(ctx) }, ctx).catch(() => null);
      const locationsCount = areasRes?.ok && Array.isArray(areasRes.data.areas) ? areasRes.data.areas.length : 0;

      return {
        success: true,
        httpStatus: storesRes.status,
        stores,
        locationsCount,
        messageEn: `Connected to RedX (${ctx.environment}). Found ${stores.length} pickup store(s) and ${locationsCount} delivery areas.`,
        messageBn: `RedX (${ctx.environment}) সংযোগ সফল। ${stores.length}টি পিকআপ স্টোর ও ${locationsCount}টি ডেলিভারি এরিয়া পাওয়া গেছে।`,
      };
    } catch (err) {
      const msg = sanitizeProviderError(err instanceof Error ? err.message : 'Network error', [token]);
      return { success: false, messageEn: msg, messageBn: `RedX নেটওয়ার্ক ত্রুটি: ${msg}` };
    }
  },

  async bookParcel(ctx, req) {
    const token = (ctx.credentials.access_token || '').trim();
    if (!token) {
      return { success: false, error: 'RedX Access Token is not configured.', errorBn: 'RedX Access Token কনফিগার করা নেই।' };
    }
    try {
      const baseUrl = getRedxBaseUrl(ctx.environment);
      let deliveryAreaId = req.deliveryAreaId || 1;
      let deliveryAreaName = req.recipientArea || req.upazilaName || req.districtName || 'Dhaka';
      const areasRes = await fetchJsonWithTimeout(
        `${baseUrl}/areas?district_name=${encodeURIComponent(req.districtName || 'Dhaka')}`,
        { method: 'GET', headers: getRedxHeaders(ctx) },
        ctx
      ).catch(() => null);
      if (areasRes?.ok && Array.isArray(areasRes.data.areas)) {
        const needle = (req.recipientArea || req.upazilaName || '').toLowerCase();
        const found =
          areasRes.data.areas.find((a) => asString(asObject(a).name).toLowerCase().includes(needle)) ||
          areasRes.data.areas[0];
        if (found) {
          deliveryAreaId = Number(asObject(found).id) || deliveryAreaId;
          deliveryAreaName = asString(asObject(found).name) || deliveryAreaName;
        }
      }

      const pickupStoreId = Number(req.storeId || ctx.credentials.store_id || ctx.settings.defaultStoreId || '0');
      const payload: Record<string, unknown> = {
        customer_name: req.recipientName,
        customer_phone: normalizePhone11(req.recipientPhone),
        delivery_area: deliveryAreaName,
        delivery_area_id: deliveryAreaId,
        customer_address: req.recipientAddress.slice(0, 240),
        merchant_invoice_id: req.orderNo,
        cash_collection_amount: Math.max(0, Math.round(req.codAmountTaka)),
        parcel_weight: Math.max(500, Math.round(req.weightGrams)),
        instruction: req.specialInstruction || '',
        value: Math.max(0, Math.round(req.codAmountTaka)),
        ...(pickupStoreId ? { pickup_store_id: pickupStoreId } : {}),
      };

      const res = await fetchJsonWithTimeout(
        `${baseUrl}/parcel`,
        { method: 'POST', headers: getRedxHeaders(ctx), body: JSON.stringify(payload) },
        ctx
      );
      const trackingId = asString(res.data.tracking_id ?? asObject(res.data.parcel).tracking_id);
      if (!res.ok || !trackingId) {
        const errMsg = sanitizeProviderError(asString(res.data.message) || `RedX booking failed (HTTP ${res.status})`, [token]);
        return { success: false, httpStatus: res.status, rawResponse: res.data, error: errMsg, errorBn: `RedX বুকিং ব্যর্থ: ${errMsg}` };
      }
      return {
        success: true,
        httpStatus: res.status,
        consignmentId: trackingId,
        trackingCode: trackingId,
        trackingUrl: `https://redx.com.bd/track?trackingId=${encodeURIComponent(trackingId)}`,
        canonicalStatus: 'booked',
        rawResponse: res.data,
      };
    } catch (err) {
      const msg = sanitizeProviderError(err instanceof Error ? err.message : 'Network error', [token]);
      return { success: false, error: msg, errorBn: `RedX নেটওয়ার্ক ত্রুটি: ${msg}` };
    }
  },

  async syncStatus(ctx, req) {
    const trackingId = (req.consignmentId || req.trackingCode || '').trim();
    if (!trackingId) return { success: false, error: 'Missing RedX tracking ID.' };
    try {
      const baseUrl = getRedxBaseUrl(ctx.environment);
      const res = await fetchJsonWithTimeout(
        `${baseUrl}/parcel/track/${encodeURIComponent(trackingId)}`,
        { method: 'GET', headers: getRedxHeaders(ctx) },
        ctx
      );
      if (!res.ok) {
        return {
          success: false,
          httpStatus: res.status,
          error: sanitizeProviderError(asString(res.data.message) || `RedX track failed (HTTP ${res.status})`, Object.values(ctx.credentials)),
        };
      }
      const trackingList = Array.isArray(res.data.tracking) ? res.data.tracking : [];
      const latest = trackingList.length > 0 ? asObject(trackingList[trackingList.length - 1]) : asObject(res.data.parcel);
      const rawStatus = asString(latest.status || res.data.status || latest.message_en);
      return {
        success: true,
        httpStatus: res.status,
        rawStatus,
        canonicalStatus: normalizeCourierStatus(rawStatus),
        trackingMessage: asString(latest.message_en || latest.message_bn) || undefined,
        rawResponse: res.data,
      };
    } catch (err) {
      return { success: false, error: sanitizeProviderError(err instanceof Error ? err.message : 'Sync failed', Object.values(ctx.credentials)) };
    }
  },

  parseWebhook(ctx) {
    const auth = verifyBearerOrHmacWebhook(ctx, ['x-redx-signature', 'x-redx-secret']);
    if (!auth.ok) {
      return {
        verified: false,
        httpStatus: auth.status === 'missing_secret' ? 503 : 401,
        verificationStatus: auth.status,
        verificationError: auth.error,
      };
    }
    const consignmentId = asString(ctx.parsedBody.tracking_number || ctx.parsedBody.tracking_id || ctx.parsedBody.consignment_id) || null;
    const orderNo = asString(ctx.parsedBody.invoice_number || ctx.parsedBody.merchant_invoice_id || ctx.parsedBody.orderNo) || null;
    const rawStatus = asString(ctx.parsedBody.status || ctx.parsedBody.rawStatus);
    return {
      verified: true,
      httpStatus: 200,
      verificationStatus: 'verified',
      eventId: asString(ctx.parsedBody.event_id) || `redx:${consignmentId || orderNo}:${rawStatus}:${asString(ctx.parsedBody.timestamp)}`,
      orderNo,
      consignmentId,
      trackingCode: consignmentId,
      rawStatus: rawStatus || null,
      canonicalStatus: normalizeCourierStatus(rawStatus),
      trackingMessage: asString(ctx.parsedBody.message_en || ctx.parsedBody.message_bn) || null,
    };
  },
};

// ============================================================================
// 4. CARRYBEE ADAPTER (developers.carrybee.com / sandbox.carrybee.com)
// ============================================================================

function getCarryBeeBaseUrl(env: CourierEnvironment): string {
  return env === 'production'
    ? 'https://developers.carrybee.com'
    : 'https://sandbox.carrybee.com';
}

function getCarryBeeHeaders(ctx: AdapterCallContext): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'Client-ID': (ctx.credentials.client_id || '').trim(),
    'Client-Secret': (ctx.credentials.client_secret || '').trim(),
    'Client-Context': (ctx.credentials.client_context || '').trim(),
  };
}

const carryBeeAdapter: MultiCourierAdapter = {
  adapterType: 'carrybee',

  async testConnection(ctx) {
    const { client_id, client_secret, client_context } = ctx.credentials;
    if (!client_id?.trim() || !client_secret?.trim() || !client_context?.trim()) {
      return {
        success: false,
        messageEn: 'CarryBee requires Client ID, Client Secret, and Client Context.',
        messageBn: 'CarryBee-এর জন্য Client ID, Client Secret এবং Client Context তিনটিই আবশ্যক।',
      };
    }
    try {
      const baseUrl = getCarryBeeBaseUrl(ctx.environment);
      const res = await fetchJsonWithTimeout(
        `${baseUrl}/api/v2/stores`,
        { method: 'GET', headers: getCarryBeeHeaders(ctx) },
        ctx
      );
      if (!res.ok) {
        const msg = sanitizeProviderError(asString(res.data.message) || `CarryBee auth failed (HTTP ${res.status})`, [client_secret]);
        return { success: false, httpStatus: res.status, messageEn: msg, messageBn: `CarryBee কানেকশন ব্যর্থ: ${msg}` };
      }
      const dataObj = asObject(res.data.data);
      const rawStores = Array.isArray(dataObj.stores) ? dataObj.stores : Array.isArray(res.data.data) ? res.data.data : [];
      const stores = rawStores
        .map((s) => {
          const o = asObject(s);
          const id = asString(o.id ?? o.store_id);
          const name = asString(o.name ?? o.store_name);
          return id && name ? { id, name, address: asString(o.address) || undefined } : null;
        })
        .filter((s): s is NonNullable<typeof s> => Boolean(s));

      return {
        success: true,
        httpStatus: res.status,
        stores,
        messageEn: `Connected to CarryBee (${ctx.environment}). Found ${stores.length} store(s).`,
        messageBn: `CarryBee (${ctx.environment}) সংযোগ সফল। ${stores.length}টি স্টোর পাওয়া গেছে।`,
      };
    } catch (err) {
      const msg = sanitizeProviderError(err instanceof Error ? err.message : 'Network error', [client_secret]);
      return { success: false, messageEn: msg, messageBn: `CarryBee নেটওয়ার্ক ত্রুটি: ${msg}` };
    }
  },

  async bookParcel(ctx, req) {
    const { client_id, client_secret, client_context } = ctx.credentials;
    if (!client_id?.trim() || !client_secret?.trim() || !client_context?.trim()) {
      return {
        success: false,
        error: 'CarryBee credentials (Client ID, Client Secret, Client Context) are missing.',
        errorBn: 'CarryBee ক্রেডেনশিয়াল (Client ID, Client Secret, Client Context) অসম্পূর্ণ।',
      };
    }
    try {
      const baseUrl = getCarryBeeBaseUrl(ctx.environment);
      const payload = {
        store_id: req.storeId || ctx.credentials.store_id || ctx.settings.defaultStoreId || undefined,
        merchant_order_id: req.orderNo,
        delivery_type: 1,
        product_type: 1,
        recipient_phone: normalizePhone11(req.recipientPhone),
        recipient_name: req.recipientName,
        recipient_address: req.recipientAddress.slice(0, 240),
        city_name: req.recipientCity || req.districtName,
        zone_name: req.recipientZone || req.upazilaName,
        area_name: req.recipientArea || req.upazilaName,
        special_instruction: req.specialInstruction || '',
        product_description: req.itemDescription.slice(0, 200),
        item_weight: Math.max(500, Math.round(req.weightGrams)),
        item_quantity: Math.max(1, req.itemQuantity),
        collectable_amount: Math.max(0, Math.round(req.codAmountTaka)),
      };
      const res = await fetchJsonWithTimeout(
        `${baseUrl}/api/v2/orders`,
        { method: 'POST', headers: getCarryBeeHeaders(ctx), body: JSON.stringify(payload) },
        ctx
      );
      const orderObj = asObject(asObject(res.data.data).order ?? res.data.data);
      const consignmentId = asString(orderObj.consignment_id ?? res.data.consignment_id);
      if (!res.ok || !consignmentId) {
        const errMsg = sanitizeProviderError(asString(res.data.message) || `CarryBee booking failed (HTTP ${res.status})`, [client_secret]);
        return { success: false, httpStatus: res.status, rawResponse: res.data, error: errMsg, errorBn: `CarryBee বুকিং ব্যর্থ: ${errMsg}` };
      }
      return {
        success: true,
        httpStatus: res.status,
        consignmentId,
        trackingCode: consignmentId,
        trackingUrl: `https://carrybee.com/track/${encodeURIComponent(consignmentId)}`,
        canonicalStatus: 'booked',
        rawResponse: res.data,
      };
    } catch (err) {
      const msg = sanitizeProviderError(err instanceof Error ? err.message : 'Network error', [client_secret]);
      return { success: false, error: msg, errorBn: `CarryBee নেটওয়ার্ক ত্রুটি: ${msg}` };
    }
  },

  async syncStatus(ctx, req) {
    const cid = (req.consignmentId || req.trackingCode || '').trim();
    if (!cid) return { success: false, error: 'Missing CarryBee consignment ID.' };
    try {
      const baseUrl = getCarryBeeBaseUrl(ctx.environment);
      const res = await fetchJsonWithTimeout(
        `${baseUrl}/api/v2/orders/${encodeURIComponent(cid)}/details`,
        { method: 'GET', headers: getCarryBeeHeaders(ctx) },
        ctx
      );
      if (!res.ok) {
        return {
          success: false,
          httpStatus: res.status,
          error: sanitizeProviderError(asString(res.data.message) || `CarryBee sync failed (HTTP ${res.status})`, Object.values(ctx.credentials)),
        };
      }
      const dataObj = asObject(res.data.data);
      const rawStatus = asString(dataObj.transfer_status || dataObj.order_status || res.data.status);
      return {
        success: true,
        httpStatus: res.status,
        rawStatus,
        canonicalStatus: normalizeCourierStatus(rawStatus),
        rawResponse: res.data,
      };
    } catch (err) {
      return { success: false, error: sanitizeProviderError(err instanceof Error ? err.message : 'Sync failed', Object.values(ctx.credentials)) };
    }
  },

  parseWebhook(ctx) {
    const secret = (ctx.webhookSecret ?? '').trim();
    const eventName = asString(ctx.parsedBody.event).toLowerCase();
    const isIntegrationHandshake =
      eventName === 'webhook.integration' ||
      eventName === 'webhook_integration' ||
      Boolean(getHeader(ctx.headers, 'x-cb-webhook-integration-header'));

    if (isIntegrationHandshake) {
      if (!secret) {
        return {
          verified: false,
          isHandshake: true,
          httpStatus: 503,
          verificationStatus: 'missing_secret',
          verificationError: 'CarryBee webhook secret is not configured.',
        };
      }
      const integrationHeader = getHeader(ctx.headers, 'x-cb-webhook-integration-header');
      return {
        verified: true,
        isHandshake: true,
        httpStatus: 202,
        verificationStatus: 'handshake',
        responseHeaders: { 'X-CB-Webhook-Integration-Header': integrationHeader || secret },
        responseBody: { success: true, verified: true },
      };
    }

    const auth = verifyBearerOrHmacWebhook(ctx, ['x-cb-signature', 'x-carrybee-signature']);
    if (!auth.ok) {
      return {
        verified: false,
        httpStatus: auth.status === 'missing_secret' ? 503 : 401,
        verificationStatus: auth.status,
        verificationError: auth.error,
      };
    }
    const consignmentId = asString(ctx.parsedBody.consignment_id) || null;
    const orderNo = asString(ctx.parsedBody.merchant_order_id || ctx.parsedBody.orderNo) || null;
    const rawStatus = asString(ctx.parsedBody.order_status || ctx.parsedBody.transfer_status || ctx.parsedBody.event || ctx.parsedBody.rawStatus);
    return {
      verified: true,
      httpStatus: 200,
      verificationStatus: 'verified',
      eventId: asString(ctx.parsedBody.event_id) || `carrybee:${consignmentId || orderNo}:${rawStatus}:${asString(ctx.parsedBody.updated_at)}`,
      orderNo,
      consignmentId,
      trackingCode: consignmentId,
      rawStatus: rawStatus || null,
      canonicalStatus: normalizeCourierStatus(rawStatus),
      collectedCodTaka: asNumber(ctx.parsedBody.collected_amount),
      deliveryChargeTaka: asNumber(ctx.parsedBody.delivery_fee),
      trackingMessage: asString(ctx.parsedBody.reason || rawStatus) || null,
    };
  },
};

// ============================================================================
// 5. PAPERFLY ADAPTER (paperflykey header + merchant username & password)
// ============================================================================

function getPaperflyBaseUrl(env: CourierEnvironment): string {
  return env === 'production'
    ? 'https://api.paperfly.com.bd'
    : 'https://sandbox.paperfly-bd.com';
}

function getPaperflyHeaders(ctx: AdapterCallContext): Record<string, string> {
  const user = (ctx.credentials.username || '').trim();
  const pass = (ctx.credentials.password || '').trim();
  const basic = Buffer.from(`${user}:${pass}`, 'utf8').toString('base64');
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    paperflykey: (ctx.credentials.paperfly_key || '').trim(),
    Authorization: `Basic ${basic}`,
  };
}

const paperflyAdapter: MultiCourierAdapter = {
  adapterType: 'paperfly',

  async testConnection(ctx) {
    const key = (ctx.credentials.paperfly_key || '').trim();
    const user = (ctx.credentials.username || '').trim();
    const pass = (ctx.credentials.password || '').trim();
    if (!key || !user || !pass) {
      return {
        success: false,
        messageEn: 'Paperfly requires paperflykey, merchant username, and password.',
        messageBn: 'Paperfly-এর জন্য paperflykey, মার্চেন্ট username ও password আবশ্যক।',
      };
    }
    try {
      const baseUrl = getPaperflyBaseUrl(ctx.environment);
      const res = await fetchJsonWithTimeout(
        `${baseUrl}/API-Order-Tracking`,
        {
          method: 'POST',
          headers: getPaperflyHeaders(ctx),
          body: JSON.stringify({ ReferenceNumber: 'CONNECTION_PROBE' }),
        },
        ctx
      );
      if (res.status === 401 || res.status === 403) {
        return {
          success: false,
          httpStatus: res.status,
          messageEn: `Paperfly authentication failed (HTTP ${res.status}).`,
          messageBn: `Paperfly অথেনটিকেশন ব্যর্থ (HTTP ${res.status})।`,
        };
      }
      return {
        success: res.ok || res.status === 404 || res.status === 400,
        httpStatus: res.status,
        messageEn: `Paperfly (${ctx.environment}) credentials accepted.`,
        messageBn: `Paperfly (${ctx.environment}) ক্রেডেনশিয়াল সফলভাবে যাচাই হয়েছে।`,
      };
    } catch (err) {
      const msg = sanitizeProviderError(err instanceof Error ? err.message : 'Network error', [key, pass]);
      return { success: false, messageEn: msg, messageBn: `Paperfly নেটওয়ার্ক ত্রুটি: ${msg}` };
    }
  },

  async bookParcel(ctx, req) {
    const key = (ctx.credentials.paperfly_key || '').trim();
    const user = (ctx.credentials.username || '').trim();
    const pass = (ctx.credentials.password || '').trim();
    if (!key || !user || !pass) {
      return { success: false, error: 'Paperfly credentials are missing.', errorBn: 'Paperfly ক্রেডেনশিয়াল কনফিগার করা নেই।' };
    }
    try {
      const baseUrl = getPaperflyBaseUrl(ctx.environment);
      const payload = {
        merOrderRef: req.orderNo,
        pickMerchantName: ctx.credentials.merchant_name || 'Merchant',
        pickMerchantAddress: ctx.credentials.pickup_address || 'Dhaka',
        pickMerchantThana: ctx.credentials.pickup_thana || 'Dhaka',
        pickMerchantDistrict: ctx.credentials.pickup_district || 'Dhaka',
        pickupMerchantPhone: ctx.credentials.pickup_phone || '01700000000',
        productSizeWeight: 'standard',
        productBrief: req.itemDescription.slice(0, 180),
        packagePrice: String(Math.max(0, Math.round(req.codAmountTaka))),
        deliveryOption: 'regular',
        custname: req.recipientName,
        custaddress: req.recipientAddress.slice(0, 220),
        customerThana: req.upazilaName || req.recipientZone || 'Dhaka',
        customerDistrict: req.districtName || req.recipientCity || 'Dhaka',
        custPhone: normalizePhone11(req.recipientPhone),
        max_weight: String(Math.max(0.5, Number((req.weightGrams / 1000).toFixed(2)))),
      };
      const res = await fetchJsonWithTimeout(
        `${baseUrl}/merchant/api/service/new_order.php`,
        { method: 'POST', headers: getPaperflyHeaders(ctx), body: JSON.stringify(payload) },
        ctx
      );
      const successObj = asObject(res.data.success);
      const trackingNumber = asString(successObj.tracking_number || res.data.tracking_number || res.data.order_id);
      if (!res.ok || !trackingNumber) {
        const errMsg = sanitizeProviderError(
          asString(asObject(res.data.error).message || res.data.message) || `Paperfly booking failed (HTTP ${res.status})`,
          [key, pass]
        );
        return { success: false, httpStatus: res.status, rawResponse: res.data, error: errMsg, errorBn: `Paperfly বুকিং ব্যর্থ: ${errMsg}` };
      }
      return {
        success: true,
        httpStatus: res.status,
        consignmentId: trackingNumber,
        trackingCode: trackingNumber,
        trackingUrl: `https://go.paperfly.com.bd/track/order/${encodeURIComponent(trackingNumber)}`,
        canonicalStatus: 'booked',
        rawResponse: res.data,
      };
    } catch (err) {
      const msg = sanitizeProviderError(err instanceof Error ? err.message : 'Network error', [key, pass]);
      return { success: false, error: msg, errorBn: `Paperfly নেটওয়ার্ক ত্রুটি: ${msg}` };
    }
  },

  async syncStatus(ctx, req) {
    const ref = (req.consignmentId || req.trackingCode || req.orderNo).trim();
    try {
      const baseUrl = getPaperflyBaseUrl(ctx.environment);
      const res = await fetchJsonWithTimeout(
        `${baseUrl}/API-Order-Tracking`,
        {
          method: 'POST',
          headers: getPaperflyHeaders(ctx),
          body: JSON.stringify({ ReferenceNumber: ref }),
        },
        ctx
      );
      if (!res.ok) {
        return {
          success: false,
          httpStatus: res.status,
          error: sanitizeProviderError(asString(res.data.message) || `Paperfly sync failed (HTTP ${res.status})`, Object.values(ctx.credentials)),
        };
      }
      const successObj = asObject(res.data.success);
      const trackingArr = Array.isArray(successObj.trackingStatus) ? successObj.trackingStatus : [];
      const latest = trackingArr.length > 0 ? asObject(trackingArr[0]) : successObj;
      const rawStatus = asString(latest.status || latest.Delivered || res.data.status);
      return {
        success: true,
        httpStatus: res.status,
        rawStatus,
        canonicalStatus: normalizeCourierStatus(rawStatus),
        rawResponse: res.data,
      };
    } catch (err) {
      return { success: false, error: sanitizeProviderError(err instanceof Error ? err.message : 'Sync failed', Object.values(ctx.credentials)) };
    }
  },

  parseWebhook(ctx) {
    const auth = verifyBearerOrHmacWebhook(ctx, ['x-paperfly-secret', 'paperfly-secret-key']);
    if (!auth.ok) {
      return {
        verified: false,
        httpStatus: auth.status === 'missing_secret' ? 503 : 401,
        verificationStatus: auth.status,
        verificationError: auth.error,
      };
    }
    const consignmentId = asString(ctx.parsedBody.tracking_number || ctx.parsedBody.consignment_id) || null;
    const orderNo = asString(ctx.parsedBody.merOrderRef || ctx.parsedBody.merchant_order_ref || ctx.parsedBody.orderNo) || null;
    const rawStatus = asString(ctx.parsedBody.status || ctx.parsedBody.order_status || ctx.parsedBody.rawStatus);
    return {
      verified: true,
      httpStatus: 200,
      verificationStatus: 'verified',
      eventId: asString(ctx.parsedBody.event_id) || `paperfly:${consignmentId || orderNo}:${rawStatus}:${asString(ctx.parsedBody.updated_at)}`,
      orderNo,
      consignmentId,
      trackingCode: consignmentId,
      rawStatus: rawStatus || null,
      canonicalStatus: normalizeCourierStatus(rawStatus),
      trackingMessage: asString(ctx.parsedBody.reason || ctx.parsedBody.note) || null,
    };
  },
};

// ============================================================================
// 6. ECOURIER ADAPTER (backoffice.ecourier.com.bd/api — API-KEY/API-SECRET/USER-ID)
// ============================================================================

function getEcourierBaseUrl(env: CourierEnvironment): string {
  return env === 'production'
    ? 'https://backoffice.ecourier.com.bd/api'
    : 'https://staging.ecourier.com.bd/api';
}

function getEcourierHeaders(ctx: AdapterCallContext): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'API-KEY': (ctx.credentials.api_key || '').trim(),
    'API-SECRET': (ctx.credentials.api_secret || '').trim(),
    'USER-ID': (ctx.credentials.user_id || '').trim(),
  };
}

const ecourierAdapter: MultiCourierAdapter = {
  adapterType: 'ecourier',

  async testConnection(ctx) {
    const apiKey = (ctx.credentials.api_key || '').trim();
    const apiSecret = (ctx.credentials.api_secret || '').trim();
    const userId = (ctx.credentials.user_id || '').trim();
    if (!apiKey || !apiSecret || !userId) {
      return {
        success: false,
        messageEn: 'eCourier requires API-KEY, API-SECRET, and USER-ID.',
        messageBn: 'eCourier-এর জন্য API-KEY, API-SECRET এবং USER-ID তিনটিই আবশ্যক।',
      };
    }
    try {
      const baseUrl = getEcourierBaseUrl(ctx.environment);
      const res = await fetchJsonWithTimeout(
        `${baseUrl}/city-list`,
        { method: 'POST', headers: getEcourierHeaders(ctx), body: JSON.stringify({}) },
        ctx
      );
      if (!res.ok || res.data.response_code === 401 || res.data.status === false) {
        const msg = sanitizeProviderError(asString(res.data.message) || `eCourier auth failed (HTTP ${res.status})`, [apiKey, apiSecret]);
        return { success: false, httpStatus: res.status, messageEn: msg, messageBn: `eCourier কানেকশন ব্যর্থ: ${msg}` };
      }
      const cities = Array.isArray(res.data.items) ? res.data.items : Array.isArray(res.data.data) ? res.data.data : [];
      return {
        success: true,
        httpStatus: res.status,
        locationsCount: cities.length,
        messageEn: `Connected to eCourier (${ctx.environment}). Loaded ${cities.length} cities.`,
        messageBn: `eCourier (${ctx.environment}) সংযোগ সফল। ${cities.length}টি শহর পাওয়া গেছে।`,
      };
    } catch (err) {
      const msg = sanitizeProviderError(err instanceof Error ? err.message : 'Network error', [apiKey, apiSecret]);
      return { success: false, messageEn: msg, messageBn: `eCourier নেটওয়ার্ক ত্রুটি: ${msg}` };
    }
  },

  async bookParcel(ctx, req) {
    const apiKey = (ctx.credentials.api_key || '').trim();
    const apiSecret = (ctx.credentials.api_secret || '').trim();
    const userId = (ctx.credentials.user_id || '').trim();
    if (!apiKey || !apiSecret || !userId) {
      return { success: false, error: 'eCourier credentials are missing.', errorBn: 'eCourier ক্রেডেনশিয়াল কনফিগার করা নেই।' };
    }
    try {
      const baseUrl = getEcourierBaseUrl(ctx.environment);
      const payload = {
        recipient_name: req.recipientName,
        recipient_mobile: normalizePhone11(req.recipientPhone),
        recipient_city: req.recipientCity || req.districtName || 'Dhaka',
        recipient_thana: req.upazilaName || req.recipientZone || 'Dhaka',
        recipient_area: req.recipientArea || req.upazilaName || 'Dhaka',
        recipient_address: req.recipientAddress.slice(0, 240),
        package_code: ctx.credentials.package_code || ctx.settings.defaultPackageCode || '#2416',
        product_price: Math.max(0, Math.round(req.codAmountTaka)),
        payment_method: req.isPaidPrepaid || req.codAmountTaka <= 0 ? 'MPAY' : 'COD',
        product_id: req.orderNo,
        comments: (req.specialInstruction || req.itemDescription || '').slice(0, 180),
        number_of_item: String(Math.max(1, req.itemQuantity)),
      };
      const res = await fetchJsonWithTimeout(
        `${baseUrl}/order-place`,
        { method: 'POST', headers: getEcourierHeaders(ctx), body: JSON.stringify(payload) },
        ctx
      );
      const ecrId = asString(res.data.ID || res.data.id || res.data.tracking_id);
      if (!res.ok || !ecrId || res.data.success === false) {
        const errMsg = sanitizeProviderError(
          asString(res.data.message || res.data.errors) || `eCourier booking failed (HTTP ${res.status})`,
          [apiKey, apiSecret]
        );
        return { success: false, httpStatus: res.status, rawResponse: res.data, error: errMsg, errorBn: `eCourier বুকিং ব্যর্থ: ${errMsg}` };
      }
      return {
        success: true,
        httpStatus: res.status,
        consignmentId: ecrId,
        trackingCode: ecrId,
        trackingUrl: `https://ecourier.com.bd/tracking/?tracking_no=${encodeURIComponent(ecrId)}`,
        canonicalStatus: 'booked',
        rawResponse: res.data,
      };
    } catch (err) {
      const msg = sanitizeProviderError(err instanceof Error ? err.message : 'Network error', [apiKey, apiSecret]);
      return { success: false, error: msg, errorBn: `eCourier নেটওয়ার্ক ত্রুটি: ${msg}` };
    }
  },

  async syncStatus(ctx, req) {
    const ecr = (req.consignmentId || req.trackingCode || '').trim();
    if (!ecr) return { success: false, error: 'Missing eCourier tracking ID.' };
    try {
      const baseUrl = getEcourierBaseUrl(ctx.environment);
      const res = await fetchJsonWithTimeout(
        `${baseUrl}/track`,
        { method: 'POST', headers: getEcourierHeaders(ctx), body: JSON.stringify({ ecr }) },
        ctx
      );
      if (!res.ok) {
        return {
          success: false,
          httpStatus: res.status,
          error: sanitizeProviderError(asString(res.data.message) || `eCourier sync failed (HTTP ${res.status})`, Object.values(ctx.credentials)),
        };
      }
      const queryData = asObject(res.data.query_data);
      const statusList = Array.isArray(queryData.status) ? queryData.status : [];
      const latest = statusList.length > 0 ? asObject(statusList[0]) : queryData;
      const rawStatus = asString(latest.status || queryData.current_status || res.data.status);
      return {
        success: true,
        httpStatus: res.status,
        rawStatus,
        canonicalStatus: normalizeCourierStatus(rawStatus),
        trackingMessage: asString(latest.comment || latest.status) || undefined,
        rawResponse: res.data,
      };
    } catch (err) {
      return { success: false, error: sanitizeProviderError(err instanceof Error ? err.message : 'Sync failed', Object.values(ctx.credentials)) };
    }
  },

  parseWebhook(ctx) {
    const auth = verifyBearerOrHmacWebhook(ctx, ['x-ecourier-secret', 'x-ecourier-signature']);
    if (!auth.ok) {
      return {
        verified: false,
        httpStatus: auth.status === 'missing_secret' ? 503 : 401,
        verificationStatus: auth.status,
        verificationError: auth.error,
      };
    }
    const consignmentId = asString(ctx.parsedBody.ecr || ctx.parsedBody.ID || ctx.parsedBody.consignment_id) || null;
    const orderNo = asString(ctx.parsedBody.product_id || ctx.parsedBody.orderNo) || null;
    const rawStatus = asString(ctx.parsedBody.status || ctx.parsedBody.current_status || ctx.parsedBody.rawStatus);
    return {
      verified: true,
      httpStatus: 200,
      verificationStatus: 'verified',
      eventId: asString(ctx.parsedBody.event_id) || `ecourier:${consignmentId || orderNo}:${rawStatus}:${asString(ctx.parsedBody.updated_at)}`,
      orderNo,
      consignmentId,
      trackingCode: consignmentId,
      rawStatus: rawStatus || null,
      canonicalStatus: normalizeCourierStatus(rawStatus),
      trackingMessage: asString(ctx.parsedBody.comment || rawStatus) || null,
    };
  },
};

// ============================================================================
// 7. MANUAL / BRANCH ADAPTER (Sundarban, SA Paribahan, BD Post, Custom Local)
// ============================================================================

const manualBranchAdapter: MultiCourierAdapter = {
  adapterType: 'manual',

  async testConnection(ctx) {
    if (ctx.trackingUrlTemplate) {
      const sample = ctx.trackingUrlTemplate
        .replace(/\{tracking_code\}/g, 'TEST123')
        .replace(/\{tracking\}/g, 'TEST123')
        .replace(/\{consignment_id\}/g, 'TEST123');
      try {
        const parsed = new URL(sample);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          return {
            success: false,
            messageEn: 'Tracking URL template must use https:// or http://.',
            messageBn: 'ট্র্যাকিং URL টেমপ্লেট অবশ্যই https:// বা http:// হতে হবে।',
          };
        }
      } catch {
        return {
          success: false,
          messageEn: 'Invalid tracking URL template format.',
          messageBn: 'ট্র্যাকিং URL টেমপ্লেটের ফরম্যাট সঠিক নয়।',
        };
      }
    }
    return {
      success: true,
      messageEn: `${ctx.name} is configured as a Manual / Branch courier (no outbound API required).`,
      messageBn: `${ctx.name} ম্যানুয়াল/ব্রাঞ্চ কুরিয়ার হিসেবে প্রস্তুত (কোনো API কল লাগবে না)।`,
    };
  },

  async bookParcel(_ctx, _req) {
    return {
      success: true,
      manualMode: true,
      canonicalStatus: 'booked',
    };
  },

  async syncStatus() {
    return {
      success: true,
      manualMode: true,
    };
  },

  parseWebhook() {
    return {
      verified: false,
      httpStatus: 400,
      verificationStatus: 'invalid_payload',
      verificationError: 'Manual/branch couriers do not accept automated external webhooks.',
    };
  },
};

const ADAPTER_REGISTRY: Record<CourierHubAdapterType, MultiCourierAdapter> = {
  pathao: pathaoAdapter,
  steadfast: steadfastAdapter,
  redx: redxAdapter,
  carrybee: carryBeeAdapter,
  paperfly: paperflyAdapter,
  ecourier: ecourierAdapter,
  manual: manualBranchAdapter,
};

export function getMultiCourierAdapter(adapterType: CourierHubAdapterType): MultiCourierAdapter {
  return ADAPTER_REGISTRY[adapterType] ?? manualBranchAdapter;
}
