import { validCronAuthorization } from '../../../../lib/sync-state';
import { drainBackgroundSync } from '../../../../lib/background-sync';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

export async function GET(request: Request) {
  if (!validCronAuthorization(request.headers.get('authorization'), process.env.CRON_SECRET)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  try { return Response.json(await drainBackgroundSync(), { headers: { 'Cache-Control': 'no-store' } }); }
  catch { return Response.json({ error: 'Background sync interrupted; unfinished work remains queued.' }, { status: 503 }); }
}
