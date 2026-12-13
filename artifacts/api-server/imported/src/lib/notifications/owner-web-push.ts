import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto';

export interface OwnerPushSubscription { endpoint: string; p256dh: string; auth: string; }
const fixedHosts = new Set(['fcm.googleapis.com', 'web.push.apple.com', 'updates.push.services.mozilla.com']);
const b64 = (value: unknown, size: number): Buffer | null => {
  if (typeof value !== 'string' || !/^[\w-]+$/.test(value)) return null;
  const decoded = Buffer.from(value, 'base64url');
  return decoded.length === size && decoded.toString('base64url') === value ? decoded : null;
};

/** Never perform HTTP requests to arbitrary URLs supplied by admins or browsers. */
export function parsePushSubscription(input: OwnerPushSubscription): OwnerPushSubscription | null {
  try {
    if (input.endpoint.length > 2048) return null;
    const url = new URL(input.endpoint);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash || url.pathname === '/') return null;
    if (!fixedHosts.has(url.hostname) && !/^(?:[a-z0-9-]+\.)?notify\.windows\.com$/.test(url.hostname) && !/^[a-z0-9-]+\.push\.apple\.com$/.test(url.hostname)) return null;
    const pub = b64(input.p256dh, 65);
    if (pub?.[0] !== 4 || !b64(input.auth, 16)) return null;
    const probe = createECDH('prime256v1'); probe.generateKeys(); probe.computeSecret(pub);
    return { ...input, endpoint: url.href };
  } catch { return null; }
}

export function ownerVapid() {
  const privateKey = b64(process.env.OWNER_PUSH_VAPID_PRIVATE_KEY?.trim(), 32);
  const expected = b64(process.env.OWNER_PUSH_VAPID_PUBLIC_KEY?.trim(), 65);
  const subject = process.env.OWNER_PUSH_VAPID_SUBJECT?.trim() ?? '';
  if (!privateKey || !expected || !/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/.test(subject)) return null;
  try {
    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(privateKey);
    if (!ecdh.getPublicKey().equals(expected)) return null;
    return { publicKey: expected.toString('base64url'), subject, key: createPrivateKey({ format: 'jwk', key: {
      kty: 'EC', crv: 'P-256', x: expected.subarray(1, 33).toString('base64url'), y: expected.subarray(33).toString('base64url'), d: privateKey.toString('base64url'),
    } }) };
  } catch { return null; }
}

/** RFC 8291: one final aes128gcm record (payload + delimiter + authentication tag). */
export function encryptPushMessage(subscription: OwnerPushSubscription, payload: Buffer): Buffer {
  if (payload.length > 3993) throw new Error('PUSH_PAYLOAD_TOO_LARGE');
  const ecdh = createECDH('prime256v1'); const pub = ecdh.generateKeys();
  const receiver = Buffer.from(subscription.p256dh, 'base64url'); const salt = randomBytes(16);
  const derive = (ikm: Buffer, s: Buffer, info: Buffer | string, n: number) => Buffer.from(hkdfSync('sha256', ikm, s, info, n));
  const ikm = derive(ecdh.computeSecret(receiver), Buffer.from(subscription.auth, 'base64url'), Buffer.concat([Buffer.from('WebPush: info\0'), receiver, pub]), 32);
  const key = derive(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), nonce = derive(ikm, salt, 'Content-Encoding: nonce\0', 12);
  const cipher = createCipheriv('aes-128-gcm', key, nonce);
  const header = Buffer.alloc(5); header.writeUInt32BE(4096); header[4] = pub.length;
  return Buffer.concat([salt, header, pub, cipher.update(Buffer.concat([payload, Buffer.of(2)])), cipher.final(), cipher.getAuthTag()]);
}

export async function deliverOwnerPush(input: OwnerPushSubscription, vapid: NonNullable<ReturnType<typeof ownerVapid>>, id: string) {
  const subscription = parsePushSubscription(input);
  if (!subscription) return { code: 'invalid_push_subscription', expired: true };
  const tokenPart = (record: object) => Buffer.from(JSON.stringify(record)).toString('base64url');
  const jwt = `${tokenPart({ typ: 'JWT', alg: 'ES256' })}.${tokenPart({ aud: new URL(subscription.endpoint).origin, exp: Math.floor(Date.now() / 1000) + 3600, sub: vapid.subject })}`;
  const signature = sign('sha256', Buffer.from(jwt), { key: vapid.key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  try {
    // No event particulars or account information on lock screens.
    const body = encryptPushMessage(subscription, Buffer.from(JSON.stringify({ id })));
    const response = await fetch(subscription.endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8_000),
      headers: { Authorization: `vapid t=${jwt}.${signature}, k=${vapid.publicKey}`, 'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream', TTL: '3600', Topic: id.replace(/-/g, '').slice(0, 32) }, body: new Uint8Array(body) });
    await response.body?.cancel().catch(() => undefined);
    return { status: response.status, expired: response.status === 404 || response.status === 410 };
  } catch { return { code: 'push_result_unknown' }; }
}