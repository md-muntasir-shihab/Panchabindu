/** Server-only transport for capcom6/sms-gateway Cloud API. Not wired to live sending.
 *
 * A caller MUST durably record an immutable id and payload before calling enqueue,
 * and reconcile ambiguous outcomes by ID. Never retry with a new ID. Gateway
 * acceptance means queued, not delivered. This transport does not encrypt message
 * content end-to-end; sending via the shared relay exposes it to that relay.
 */
const CLOUD_MESSAGES_URL = 'https://api.sms-gate.app/3rdparty/v1/messages';
const MAX_RESPONSE_BYTES = 64 * 1024;
const ID = /^[A-Za-z0-9_-]{1,36}$/;
const PHONE = /^\+8801[3-9]\d{8}$/;
const STATES = ['Pending', 'Cancelling', 'Cancelled', 'Processed', 'Sent', 'Delivered', 'Failed'] as const;
export type GatewayState = typeof STATES[number];
export type GatewayResult =
  | { kind: 'accepted'; id: string; state: GatewayState }
  | { kind: 'rejected'; reason: 'invalid_input' | 'unauthorized' | 'invalid_request' }
  | { kind: 'unknown'; reason: 'network' | 'conflict' | 'gateway' | 'invalid_response' };
export interface GatewayCredentials { username: string; password: string }
export interface GatewayMessage {
  id: string;
  phone: string;
  text: string;
  simNumber?: number;
}

type Transport = typeof fetch;
function authorization(credentials: GatewayCredentials): string | null {
  if (!credentials.username || !credentials.password || credentials.username.includes(':') || /[\r\n]/.test(credentials.username + credentials.password)) return null;
  return `Basic ${Buffer.from(`${credentials.username}:${credentials.password}`, 'utf8').toString('base64')}`;
}

async function readState(response: Response, id: string): Promise<GatewayResult> {
  try {
    if (!response.body) return { kind: 'unknown', reason: 'invalid_response' };
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const result = await reader.read();
      if (result.done) break;
      size += result.value.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        return { kind: 'unknown', reason: 'invalid_response' };
      }
      chunks.push(result.value);
    }
    const data: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { kind: 'unknown', reason: 'invalid_response' };
    const obj = data as Record<string, unknown>;
    if (obj.id !== id || !STATES.includes(obj.state as GatewayState)) return { kind: 'unknown', reason: 'invalid_response' };
    return { kind: 'accepted', id, state: obj.state as GatewayState };
  } catch {
    return { kind: 'unknown', reason: 'invalid_response' };
  }
}

function classifyFailure(status: number): GatewayResult {
  if (status === 401 || status === 403) return { kind: 'rejected', reason: 'unauthorized' };
  if (status === 400 || status === 422) return { kind: 'rejected', reason: 'invalid_request' };
  if (status === 409) return { kind: 'unknown', reason: 'conflict' };
  return { kind: 'unknown', reason: 'gateway' };
}

/** One attempt only. A timeout, 409, malformed response or 5xx is indeterminate. */
export async function enqueueGatewaySms(credentials: GatewayCredentials, message: GatewayMessage, transport: Transport = fetch): Promise<GatewayResult> {
  const auth = authorization(credentials);
  if (!auth || !ID.test(message.id) || !PHONE.test(message.phone) || !message.text.trim() || message.text.length > 1200 || (message.simNumber !== undefined && (!Number.isInteger(message.simNumber) || message.simNumber < 1 || message.simNumber > 3))) {
    return { kind: 'rejected', reason: 'invalid_input' };
  }
  try {
    const response = await transport(CLOUD_MESSAGES_URL, {
      method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ id: message.id, phoneNumbers: [message.phone], textMessage: { text: message.text }, withDeliveryReport: true, ...(message.simNumber ? { simNumber: message.simNumber } : {}) }),
      redirect: 'error', signal: AbortSignal.timeout(10_000),
    });
    return response.status === 202 ? readState(response, message.id) : classifyFailure(response.status);
  } catch {
    return { kind: 'unknown', reason: 'network' };
  }
}

/** Lookup by the same persisted ID, never via an untrusted Location header. */
export async function getGatewaySmsState(credentials: GatewayCredentials, id: string, transport: Transport = fetch): Promise<GatewayResult> {
  const auth = authorization(credentials);
  if (!auth || !ID.test(id)) return { kind: 'rejected', reason: 'invalid_input' };
  try {
    const response = await transport(`${CLOUD_MESSAGES_URL}/${encodeURIComponent(id)}`, {
      method: 'GET', headers: { Authorization: auth, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(10_000),
    });
    return response.status === 200 ? readState(response, id) : classifyFailure(response.status);
  } catch {
    return { kind: 'unknown', reason: 'network' };
  }
}
