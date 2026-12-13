import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { backendRoute } from '@/src/lib/db/backend-route';
import { readPhase4CStore, writePhase4CStore } from '@/src/lib/admin/phase4c-service';
import { enqueueOwnerSignal } from '@/src/lib/notifications/owner-notification-state';
import type { ApiRequest } from '@/src/lib/http';

const input = z.object({ source: z.enum(['backup_failed', 'production_unhealthy']), runId: z.string().regex(/^\d{1,24}$/) }).strict();
export async function POST(req: ApiRequest) {
  const expected = process.env.OWNER_INCIDENT_SECRET?.trim() ?? '';
  const want = Buffer.from(`Bearer ${expected}`), got = Buffer.from(req.headers.get('authorization') ?? '');
  if (expected.length < 24 || got.length !== want.length || !timingSafeEqual(got, want)) return new Response(null, { status: 401 });
  return record(req);
}
const record = backendRoute(async (req: ApiRequest) => {
  const result = input.safeParse(await req.json().catch(() => null));
  if (!result.success) return new Response(null, { status: 400 });
  const doc = readPhase4CStore(), store = doc.ownerNotifications;
  const { source, runId } = result.data;
  if (store && enqueueOwnerSignal(store, { event: 'system_failure', key: `${source}:${runId}`, detail: source === 'backup_failed' ? 'Encrypted database backup workflow failed.' : 'Production uptime probe recorded an outage.' })) writePhase4CStore(doc);
  return new Response(null, { status: 204 });
});