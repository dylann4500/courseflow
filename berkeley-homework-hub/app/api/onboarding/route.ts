import { getChatGPTUser } from '../../chatgpt-auth';
import { database } from '../../../lib/database';
import { loadUserProfile } from '../../../lib/profile-server';
import { createOnboardingStore } from '../../../lib/onboarding-store';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return Response.json({ error: 'Sign in to save your setup.' }, { status: 401 });
  if (request.headers.get('origin') !== new URL(request.url).origin) return Response.json({ error: 'Open Courseflow directly to save setup.' }, { status: 403 });
  if (!request.headers.get('content-type')?.startsWith('application/json') || !request.body) return Response.json({ error: 'Send valid setup details.' }, { status: 400 });
  const reader = request.body.getReader();
  try {
    const chunks: Uint8Array[] = []; let size = 0;
    for (;;) { const chunk = await reader.read(); if (chunk.done) break; size += chunk.value.byteLength; if (size > 4096) throw new Error('Setup details are too large.'); chunks.push(chunk.value); }
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    await loadUserProfile(user);
    const profile = await createOnboardingStore(database()).save(user.userId, input);
    return Response.json(profile, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch { return Response.json({ error: 'Could not save setup. Use a name of 1–60 characters and try again.' }, { status: 400 }); }
  finally { await reader.cancel(); }
}
