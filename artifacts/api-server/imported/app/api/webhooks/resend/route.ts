import { z } from 'zod';
import type { ApiRequest } from '@/src/lib/http';
import { withRuntimePersistence } from '@/src/lib/db/runtime-persistence';
import { readPhase4CStore, writePhase4CStore } from '@/src/lib/admin/phase4c-service';
import { verifyOwnerWebhook, recordOwnerWebhook } from '@/src/lib/notifications/owner-notification-worker';

const schema = z.object({ type: z.string(), created_at: z.string(), data: z.object({ email_id: z.string().max(100) }) });
const response = (status: number) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
export async function POST(req: ApiRequest) {
  const secret = process.env.RESEND_WEBHOOK_SECRET?.trim();
  if (!secret) return response(503);
  const raw = Buffer.from(await req.arrayBuffer());
  if (raw.length > 64 * 1024) return response(413);
  if (!verifyOwnerWebhook(raw, req.headers, secret)) return response(401);
  let event;
  try { event = schema.safeParse(JSON.parse(raw.toString('utf8'))); } catch { return response(400); }
  if (!event.success) return response(204);
  const { data, type, created_at } = event.data;
  try {
    return await withRuntimePersistence(() => {
      const doc = readPhase4CStore();
      if (!doc.ownerNotifications) return response(204);
      const result = recordOwnerWebhook(doc.ownerNotifications, data.email_id, type, Date.parse(created_at), req.headers.get('svix-id')!);
      if (result === 'applied') writePhase4CStore(doc);
      if (result === 'unknown' && doc.ownerNotifications.deliveries.some(d => d.channel === 'email' && (d.status === 'sending' || (d.status === 'queued' && d.attempts > 0)))) return response(503);
      return response(204);
    });
  } catch { return response(503); }
}