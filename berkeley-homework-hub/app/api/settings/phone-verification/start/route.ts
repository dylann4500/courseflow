import { getChatGPTUser } from '../../../../chatgpt-auth';
import { database } from '../../../../../lib/database';
import { loadUserProfile } from '../../../../../lib/profile-server';
import { createPhoneVerificationService, readSmallJson } from '../../../../../lib/phone-verification';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return Response.json({ error: 'Sign in to verify a phone number.' }, { status: 401 });
  if (request.headers.get('origin') !== new URL(request.url).origin) {
    return Response.json({ error: 'Open Courseflow directly to verify your number.' }, { status: 403 });
  }
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return Response.json({ error: 'Send a valid phone number.' }, { status: 400 });
  }
  try {
    const input = await readSmallJson(request);
    await loadUserProfile(user);
    const result = await createPhoneVerificationService(database()).start(user.userId, input.phoneNumber, input.reminderTime);
    return Response.json(result, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : 'Could not send a verification code.' }, { status: 400 });
  }
}
