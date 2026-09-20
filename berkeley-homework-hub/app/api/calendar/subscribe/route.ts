import { getChatGPTUser } from '../../../chatgpt-auth';
import { getOrCreateCalendarFeed } from '../../../../lib/courseflow';
import { siteUrl } from '../../../../lib/site-url';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return Response.json({ error: 'Sign in to connect Google Calendar.' }, { status: 401 });
  if (request.headers.get('origin') !== new URL(request.url).origin) return Response.json({ error: 'Open Courseflow directly to connect Google Calendar.' }, { status: 403 });
  return Response.json(await getOrCreateCalendarFeed(user.userId, siteUrl()));
}
