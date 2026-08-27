import { getChatGPTUser } from '../../../chatgpt-auth';
import { getOrCreateCalendarFeed } from '../../../../lib/courseflow';
import { siteUrl } from '../../../../lib/site-url';

export const dynamic = 'force-dynamic';

export async function POST() {
  const user = await getChatGPTUser();
  if (!user) return Response.json({ error: 'Sign in to connect Google Calendar.' }, { status: 401 });
  return Response.json(await getOrCreateCalendarFeed(user.userId, siteUrl()));
}
