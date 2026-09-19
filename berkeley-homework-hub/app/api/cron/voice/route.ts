import { validCronAuthorization } from '../../../../lib/sync-state';
import { database } from '../../../../lib/database';
import { createOnboardingStore } from '../../../../lib/onboarding-store';
import { createVoiceReminderService } from '../../../../lib/voice-reminders';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

export async function GET(request: Request) {
  if (!validCronAuthorization(request.headers.get('authorization'), process.env.CRON_SECRET)) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const db = database();
    await createOnboardingStore(db).ensure();
    const calls = await createVoiceReminderService(db).send();
    return Response.json({ calls }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Voice reminder cron failed.', error);
    return Response.json({ error: 'Voice reminder run failed.' }, { status: 503 });
  }
}
