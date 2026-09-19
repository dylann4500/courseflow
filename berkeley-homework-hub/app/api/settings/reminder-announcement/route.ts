import { getChatGPTUser } from '../../../chatgpt-auth';
import { database } from '../../../../lib/database';
import { loadUserProfile } from '../../../../lib/profile-server';
import { createOnboardingStore } from '../../../../lib/onboarding-store';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return Response.json({ error: 'Sign in to dismiss this update.' }, { status: 401 });
  if (request.headers.get('origin') !== new URL(request.url).origin) {
    return Response.json({ error: 'Open Courseflow directly to dismiss this update.' }, { status: 403 });
  }
  try {
    await loadUserProfile(user);
    const result = await createOnboardingStore(database()).dismissReminderAnnouncement(user.userId);
    return Response.json(result, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : 'Could not dismiss this update.' }, { status: 400 });
  }
}
