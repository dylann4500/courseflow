import { getChatGPTUser } from '../../chatgpt-auth';
import { createSyncState } from '../../../lib/sync-state';
import { database } from '../../../lib/database';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return Response.json({ error: 'Sign in first.' }, { status: 401 });
  if (request.headers.get('origin') !== new URL(request.url).origin) return Response.json({ error: 'Invalid origin.' }, { status: 403 });
  try {
    const text = await request.text();
    if (text.length > 8192) throw new Error();
    const { ids } = JSON.parse(text);
    const state = createSyncState(database());
    await state.dismiss(user.userId, ids);
    return Response.json(await state.view(user.userId), { headers: { 'Cache-Control': 'private, no-store' } });
  } catch { return Response.json({ error: 'Could not dismiss those updates.' }, { status: 400 }); }
}
