/** Server-only transport for capcom6/android-sms-gateway (Cloud & Private HTTPS servers).
 *
 * A caller MUST durably record an immutable id and payload before calling enqueue,
 * and reconcile ambiguous outcomes by ID. Never retry with a new ID. Gateway
 * acceptance means queued, not delivered. This transport does not encrypt message
 * content end-to-end; sending via the shared relay exposes it to that relay.
 */
import { isIP } from 'node:net';
import { isPublicAddress, resolvePublicAddress } from '../pdf/safe-media';

export const CLOUD_SERVER_ORIGIN = 'https://api.sms-gate.app';
export const CLOUD_MESSAGES_URL = `${CLOUD_SERVER_ORIGIN}/3rdparty/v1/messages`;
export const CLOUD_DEVICES_URL = `${CLOUD_SERVER_ORIGIN}/3rdparty/v1/devices`;

const MAX_RESPONSE_BYTES = 64 * 1024;
const ID = /^[A-Za-z0-9_-]{1,36}$/;
const DEVICE_ID = /^[A-Za-z0-9_.:-]{1,128}$/;
const PHONE_E164_BD = /^\+8801[3-9]\d{8}$/;
const STATES = ['Pending', 'Processing', 'Cancelling', 'Cancelled', 'Processed', 'Sent', 'Delivered', 'Failed'] as const;
const BENGALI_DIGITS: Record<string, string> = {
  '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
  '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
};

export type GatewayServerMode = 'cloud' | 'private';
export type GatewayState = typeof STATES[number];
export type GatewayResult =
  | { kind: 'accepted'; id: string; state: GatewayState }
  | {
      kind: 'rejected';
      reason: 'invalid_input' | 'invalid_server_url' | 'mobile_endpoint_not_supported' | 'unauthorized' | 'invalid_request';
      httpStatus?: number;
      detail?: string;
    }
  | {
      kind: 'unknown';
      reason: 'network' | 'conflict' | 'gateway' | 'invalid_response';
      httpStatus?: number;
      detail?: string;
    };

export interface GatewayDevice {
  id: string;
  name?: string;
  lastSeen?: string;
}

export type GatewayDevicesResult =
  | { kind: 'ok'; devices: GatewayDevice[]; endpointUrl: string }
  | {
      kind: 'rejected';
      reason: 'invalid_input' | 'invalid_server_url' | 'mobile_endpoint_not_supported' | 'unauthorized';
      httpStatus?: number;
      detail?: string;
    }
  | {
      kind: 'unknown';
      reason: 'network' | 'gateway' | 'invalid_response';
      httpStatus?: number;
      detail?: string;
    };

export interface GatewayCredentials {
  username: string;
  password: string;
  serverMode?: GatewayServerMode;
  serverUrl?: string;
  deviceId?: string;
  defaultSimNumber?: number;
}

export interface GatewayMessage {
  id: string;
  phone: string;
  text: string;
  simNumber?: number;
  deviceId?: string;
}

export type GatewayEndpointResolution =
  | {
      ok: true;
      mode: GatewayServerMode;
      baseUrl: string;
      messagesUrl: string;
      devicesUrl: string;
      hostname: string;
      isLocalTestHost: boolean;
    }
  | {
      ok: false;
      reason: 'invalid_server_url' | 'mobile_endpoint_not_supported';
      errorEn: string;
      errorBn: string;
    };

type Transport = typeof fetch;

/** Normalizes Bangladesh mobile numbers (01..., 8801..., +8801..., Bengali digits, spaces/hyphens) to +8801XXXXXXXXX. */
export function normalizeBdPhoneToE164(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const ascii = raw.replace(/[০-৯]/g, (ch) => BENGALI_DIGITS[ch] ?? ch).trim();
  if (!ascii) return null;
  const stripped = ascii.replace(/[\s\-()]/g, '');
  if (/^\+?[\d]+$/.test(stripped) === false) return null;
  const digits = stripped.replace(/\D/g, '');
  let local: string;
  if (digits.length === 11 && digits.startsWith('01')) {
    local = digits.slice(1);
  } else if (digits.length === 13 && digits.startsWith('8801')) {
    local = digits.slice(3);
  } else {
    return null;
  }
  const e164 = `+880${local}`;
  return PHONE_E164_BD.test(e164) ? e164 : null;
}

/** Detects capcom6/android-sms-gateway Cloud host (api.sms-gate.app). */
export function isAndroidSmsGateUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
    return host === 'api.sms-gate.app' || host.endsWith('.sms-gate.app');
  } catch {
    return /sms-gate\.app/i.test(rawUrl);
  }
}

/** Detects the device-registration path (/mobile/v1) which is NOT the message-sending API. */
export function isAndroidSmsGateMobilePath(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return /\/mobile\/v1(?:\/|$)/i.test(parsed.pathname);
  } catch {
    return /\/mobile\/v1(?:\/|$)/i.test(rawUrl);
  }
}

function isBlockedPrivateHostname(hostname: string): boolean {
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

/** Validates and normalizes Cloud or Private HTTPS server URLs to /3rdparty/v1/{messages,devices}. */
export function resolveGatewayEndpoints(
  config?: Pick<GatewayCredentials, 'serverMode' | 'serverUrl'>
): GatewayEndpointResolution {
  const mode: GatewayServerMode =
    config?.serverMode === 'private' || (config?.serverUrl?.trim() && config.serverMode !== 'cloud')
      ? 'private'
      : 'cloud';

  if (mode === 'cloud' && !config?.serverUrl?.trim()) {
    return {
      ok: true,
      mode: 'cloud',
      baseUrl: `${CLOUD_SERVER_ORIGIN}/3rdparty/v1`,
      messagesUrl: CLOUD_MESSAGES_URL,
      devicesUrl: CLOUD_DEVICES_URL,
      hostname: 'api.sms-gate.app',
      isLocalTestHost: false,
    };
  }

  const raw = (config?.serverUrl ?? '').trim();
  if (!raw) {
    return {
      ok: false,
      reason: 'invalid_server_url',
      errorEn: 'Private SMS Gateway server URL is required (HTTPS).',
      errorBn: 'Private SMS Gateway সার্ভারের HTTPS URL দিন।',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return {
      ok: false,
      reason: 'invalid_server_url',
      errorEn: 'SMS Gateway server URL is invalid.',
      errorBn: 'SMS Gateway সার্ভার URL সঠিক নয়।',
    };
  }

  if (isAndroidSmsGateMobilePath(parsed.toString())) {
    return {
      ok: false,
      reason: 'mobile_endpoint_not_supported',
      errorEn:
        'Use the server root or /3rdparty/v1/messages endpoint — /mobile/v1 is for the Android app registration API, not sending SMS.',
      errorBn:
        '/mobile/v1 হলো শুধু Android অ্যাপের রেজিস্ট্রেশন URL। SMS পাঠানোর জন্য শুধু সার্ভার ডোমেইন বা /3rdparty/v1/messages দিন।',
    };
  }

  const isTest = process.env.NODE_ENV === 'test';
  const cleanHost = parsed.hostname.replace(/^\[|\]$/g, '');
  const isLocalTestHost = isTest && (cleanHost === '127.0.0.1' || cleanHost === 'localhost');

  if (parsed.protocol !== 'https:' && !(isLocalTestHost && parsed.protocol === 'http:')) {
    return {
      ok: false,
      reason: 'invalid_server_url',
      errorEn: 'SMS Gateway private server URL must use HTTPS (local Wi-Fi HTTP IPs cannot be reached from a cloud server).',
      errorBn: 'Private SMS Gateway URL অবশ্যই HTTPS হতে হবে (লোকাল Wi-Fi IP-তে ক্লাউড সার্ভার সরাসরি পৌঁছাতে পারে না)।',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      reason: 'invalid_server_url',
      errorEn: 'Do not embed username or password in the server URL.',
      errorBn: 'সার্ভার URL-এর ভেতরে username বা password দেবেন না।',
    };
  }

  if (!isLocalTestHost && isBlockedPrivateHostname(cleanHost)) {
    return {
      ok: false,
      reason: 'invalid_server_url',
      errorEn: 'SMS Gateway server URL cannot target private, local Wi-Fi, loopback, or metadata addresses.',
      errorBn: 'লোকাল Wi-Fi IP বা প্রাইভেট নেটওয়ার্ক অ্যাড্রেস সার্ভার থেকে অ্যাক্সেস করা যায় না। পাবলিক HTTPS ডোমেইন ব্যবহার করুন।',
    };
  }

  // Strip trailing slashes and any /3rdparty/v1(/messages|/message|/devices)? suffix so users can paste base URL, /api, or full endpoint.
  let pathname = parsed.pathname.replace(/\/+$/, '');
  pathname = pathname.replace(/\/3rdparty\/v1(?:\/messages|\/message|\/devices)?$/i, '');
  pathname = pathname.replace(/\/+$/, '');
  const apiBase = `${parsed.origin}${pathname}/3rdparty/v1`;

  return {
    ok: true,
    mode: isAndroidSmsGateUrl(parsed.origin) && !pathname ? 'cloud' : 'private',
    baseUrl: apiBase,
    messagesUrl: `${apiBase}/messages`,
    devicesUrl: `${apiBase}/devices`,
    hostname: cleanHost,
    isLocalTestHost,
  };
}

function authorization(credentials: GatewayCredentials): string | null {
  if (!credentials.username || !credentials.password || credentials.username.includes(':') || /[\r\n]/.test(credentials.username + credentials.password)) return null;
  return `Basic ${Buffer.from(`${credentials.username}:${credentials.password}`, 'utf8').toString('base64')}`;
}

async function readBoundedText(response: Response): Promise<string | null> {
  try {
    if (!response.body) return null;
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const result = await reader.read();
      if (result.done) break;
      size += result.value.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(result.value);
    }
    return Buffer.concat(chunks).toString('utf8');
  } catch {
    return null;
  }
}

async function readBoundedJson(response: Response): Promise<unknown | null> {
  const raw = await readBoundedText(response);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function sanitizeGatewayDetail(raw: string): string | undefined {
  const withoutControl = Array.from(raw, (ch) => {
    const code = ch.charCodeAt(0);
    return code < 32 || code === 127 ? ' ' : ch;
  }).join('');
  const cleaned = withoutControl.replace(/\s+/g, ' ').trim();
  if (!cleaned || /^</.test(cleaned)) return undefined;
  return cleaned.slice(0, 160);
}

async function readErrorDetail(response: Response): Promise<string | undefined> {
  const raw = await readBoundedText(response);
  if (!raw) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>;
      for (const key of ['message', 'error', 'detail', 'title']) {
        if (typeof obj[key] === 'string') {
          const s = sanitizeGatewayDetail(obj[key]);
          if (s) return s;
        }
      }
      if (Array.isArray(obj.errors) && obj.errors.length > 0) {
        const first = obj.errors[0];
        if (typeof first === 'string') {
          const s = sanitizeGatewayDetail(first);
          if (s) return s;
        } else if (first && typeof first === 'object' && !Array.isArray(first)) {
          const msg = (first as Record<string, unknown>).message;
          if (typeof msg === 'string') {
            const s = sanitizeGatewayDetail(msg);
            if (s) return s;
          }
        }
      }
    }
  } catch {
    // Plain-text error response handled below.
  }
  return sanitizeGatewayDetail(raw);
}

async function readState(response: Response, id: string): Promise<GatewayResult> {
  const data = await readBoundedJson(response);
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { kind: 'unknown', reason: 'invalid_response' };
  const obj = data as Record<string, unknown>;
  if (obj.id !== id || !STATES.includes(obj.state as GatewayState)) return { kind: 'unknown', reason: 'invalid_response' };
  return { kind: 'accepted', id, state: obj.state as GatewayState };
}

async function classifyFailure(response: Response): Promise<GatewayResult> {
  const httpStatus = response.status;
  const detail = await readErrorDetail(response);
  if (httpStatus === 401 || httpStatus === 403) {
    return { kind: 'rejected', reason: 'unauthorized', httpStatus, ...(detail ? { detail } : {}) };
  }
  if (httpStatus === 400 || httpStatus === 404 || httpStatus === 422) {
    return { kind: 'rejected', reason: 'invalid_request', httpStatus, ...(detail ? { detail } : {}) };
  }
  if (httpStatus === 409) {
    return { kind: 'unknown', reason: 'conflict', httpStatus, ...(detail ? { detail } : {}) };
  }
  return { kind: 'unknown', reason: 'gateway', httpStatus, ...(detail ? { detail } : {}) };
}

async function ensurePublicTarget(
  endpoint: Extract<GatewayEndpointResolution, { ok: true }>,
  transport: Transport,
  resolveAddress?: typeof resolvePublicAddress
): Promise<boolean> {
  if (endpoint.mode === 'cloud' || endpoint.isLocalTestHost || isIP(endpoint.hostname)) return true;
  if (transport !== fetch && !resolveAddress) return true;
  const resolver = resolveAddress ?? resolvePublicAddress;
  const resolved = await resolver(endpoint.hostname);
  return Boolean(resolved);
}

/** One attempt only. A timeout, 409, malformed response or 5xx is indeterminate. */
export async function enqueueGatewaySms(
  credentials: GatewayCredentials,
  message: GatewayMessage,
  transport: Transport = fetch,
  resolveAddress?: typeof resolvePublicAddress
): Promise<GatewayResult> {
  const auth = authorization(credentials);
  const normalizedPhone = normalizeBdPhoneToE164(message.phone);
  const simNumber = message.simNumber ?? credentials.defaultSimNumber;
  const deviceId = (message.deviceId ?? credentials.deviceId ?? '').trim();

  if (
    !auth ||
    !ID.test(message.id) ||
    !normalizedPhone ||
    !message.text.trim() ||
    message.text.length > 1200 ||
    (simNumber !== undefined && (!Number.isInteger(simNumber) || simNumber < 1 || simNumber > 3)) ||
    (deviceId && !DEVICE_ID.test(deviceId))
  ) {
    return { kind: 'rejected', reason: 'invalid_input' };
  }

  const endpoint = resolveGatewayEndpoints(credentials);
  if (!endpoint.ok) return { kind: 'rejected', reason: endpoint.reason };
  if (!(await ensurePublicTarget(endpoint, transport, resolveAddress))) {
    return { kind: 'rejected', reason: 'invalid_server_url' };
  }

  try {
    const response = await transport(endpoint.messagesUrl, {
      method: 'POST',
      headers: { Authorization: auth, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        id: message.id,
        phoneNumbers: [normalizedPhone],
        textMessage: { text: message.text },
        withDeliveryReport: true,
        ...(simNumber ? { simNumber } : {}),
        ...(deviceId ? { deviceId } : {}),
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    return response.status >= 200 && response.status < 300
      ? readState(response, message.id)
      : await classifyFailure(response);
  } catch {
    return { kind: 'unknown', reason: 'network' };
  }
}

/** Lookup by the same persisted ID, never via an untrusted Location header. */
export async function getGatewaySmsState(
  credentials: GatewayCredentials,
  id: string,
  transport: Transport = fetch,
  resolveAddress?: typeof resolvePublicAddress
): Promise<GatewayResult> {
  const auth = authorization(credentials);
  if (!auth || !ID.test(id)) return { kind: 'rejected', reason: 'invalid_input' };
  const endpoint = resolveGatewayEndpoints(credentials);
  if (!endpoint.ok) return { kind: 'rejected', reason: endpoint.reason };
  if (!(await ensurePublicTarget(endpoint, transport, resolveAddress))) {
    return { kind: 'rejected', reason: 'invalid_server_url' };
  }
  try {
    const response = await transport(`${endpoint.messagesUrl}/${encodeURIComponent(id)}`, {
      method: 'GET',
      headers: { Authorization: auth, Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    return response.status === 200 ? readState(response, id) : await classifyFailure(response);
  } catch {
    return { kind: 'unknown', reason: 'network' };
  }
}

/** Read-only connection test against GET /3rdparty/v1/devices (never sends an SMS). */
export async function listGatewayDevices(
  credentials: GatewayCredentials,
  transport: Transport = fetch,
  resolveAddress?: typeof resolvePublicAddress
): Promise<GatewayDevicesResult> {
  const auth = authorization(credentials);
  if (!auth) return { kind: 'rejected', reason: 'invalid_input' };
  const endpoint = resolveGatewayEndpoints(credentials);
  if (!endpoint.ok) return { kind: 'rejected', reason: endpoint.reason };
  if (!(await ensurePublicTarget(endpoint, transport, resolveAddress))) {
    return { kind: 'rejected', reason: 'invalid_server_url' };
  }
  try {
    const response = await transport(endpoint.devicesUrl, {
      method: 'GET',
      headers: { Authorization: auth, Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 401 || response.status === 403) {
      const detail = await readErrorDetail(response);
      return { kind: 'rejected', reason: 'unauthorized', httpStatus: response.status, ...(detail ? { detail } : {}) };
    }
    if (response.status !== 200) {
      const detail = await readErrorDetail(response);
      return { kind: 'unknown', reason: 'gateway', httpStatus: response.status, ...(detail ? { detail } : {}) };
    }
    const data = await readBoundedJson(response);
    if (!Array.isArray(data)) return { kind: 'unknown', reason: 'invalid_response' };
    const devices: GatewayDevice[] = [];
    for (const item of data.slice(0, 20)) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const obj = item as Record<string, unknown>;
      const rawId = typeof obj.id === 'string' ? obj.id.trim() : '';
      if (!rawId || !DEVICE_ID.test(rawId)) continue;
      const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim().slice(0, 80) : undefined;
      const lastSeen =
        typeof obj.lastSeen === 'string' && obj.lastSeen.trim()
          ? obj.lastSeen.trim().slice(0, 64)
          : typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
          ? obj.updatedAt.trim().slice(0, 64)
          : undefined;
      devices.push({ id: rawId, ...(name ? { name } : {}), ...(lastSeen ? { lastSeen } : {}) });
    }
    return { kind: 'ok', devices, endpointUrl: endpoint.devicesUrl };
  } catch {
    return { kind: 'unknown', reason: 'network' };
  }
}
