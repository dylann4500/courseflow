import { validCronAuthorization } from '../../../../lib/sync-state';
import { drainBackgroundSync } from '../../../../lib/background-sync';
import { database } from '../../../../lib/database';
import { createOnboardingStore } from '../../../../lib/onboarding-store';
import { createEmailReminderService } from '../../../../lib/email-reminders';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

export async function GET(request: Request) {
  if (!validCronAuthorization(request.headers.get('authorization'), process.env.CRON_SECRET)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const sync = await drainBackgroundSync();
    const db = database();
    await createOnboardingStore(db).ensure();
    const reminders = await createEmailReminderService(db).send();
    return Response.json({ ...sync, reminders }, { headers: { 'Cache-Control': 'no-store' } });
  }
  catch { return Response.json({ error: 'Background sync interrupted; unfinished work remains queued.' }, { status: 503 }); }
}
