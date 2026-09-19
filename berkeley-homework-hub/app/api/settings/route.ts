import { getChatGPTUser } from '../../chatgpt-auth';
import { database } from '../../../lib/database';
import { loadUserProfile } from '../../../lib/profile-server';
import { createOnboardingStore } from '../../../lib/onboarding-store';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return Response.json({ error: 'Sign in to update settings.' }, { status: 401 });
  if (request.headers.get('origin') !== new URL(request.url).origin) return Response.json({ error: 'Open Courseflow directly to update settings.' }, { status: 403 });
  if (!request.headers.get('content-type')?.startsWith('application/json') || !request.body) return Response.json({ error: 'Send valid settings.' }, { status: 400 });
  const reader = request.body.getReader();
  try {
    const chunks: Uint8Array[] = []; let size = 0;
    for (;;) { const chunk = await reader.read(); if (chunk.done) break; size += chunk.value.byteLength; if (size > 4096) throw new Error('Settings are too large.'); chunks.push(chunk.value); }
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { name?: unknown; dailyReminderEnabled?: unknown; voiceReminder?: unknown };
    await loadUserProfile(user);
    const store = createOnboardingStore(database());
    const profile = Object.hasOwn(input, 'voiceReminder')
      ? await store.updateVoiceReminder(user.userId, input.voiceReminder)
      : Object.hasOwn(input, 'dailyReminderEnabled')
        ? await store.updateDailyReminder(user.userId, input.dailyReminderEnabled)
        : await store.updateName(user.userId, input.name);
    return Response.json({
      name: profile.name, dailyReminderEnabled: profile.dailyReminderEnabled,
      voiceReminderEnabled: profile.voiceReminderEnabled, phoneNumber: profile.phoneNumber,
      voiceReminderTime: profile.voiceReminderTime, phoneVerified: profile.phoneVerified,
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : 'Could not save settings.' }, { status: 400 });
  } finally { await reader.cancel(); }
}
