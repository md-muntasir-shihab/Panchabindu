import { timingSafeEqual } from 'node:crypto';
import type { ApiRequest } from '@/src/lib/http';
import { runOwnerWorker } from '@/src/lib/notifications/owner-notification-worker';

const headers = { 'Cache-Control': 'private, no-store' };
export async function GET(req: ApiRequest) {
  const secret = process.env.CRON_SECRET?.trim() ?? '';
  const want = Buffer.from(`Bearer ${secret}`), got = Buffer.from(req.headers.get('authorization') ?? '');
  if (secret.length < 24 || got.length !== want.length || !timingSafeEqual(got, want)) return Response.json({ success: false }, { status: 401, headers });
  try {
    let processed = 0;
    while (processed < 4 && await runOwnerWorker()) processed++;
    return Response.json({ success: true, processed }, { headers });
  } catch { return Response.json({ success: false, code: 'NOTIFICATION_WORKER_UNAVAILABLE' }, { status: 503, headers }); }
}