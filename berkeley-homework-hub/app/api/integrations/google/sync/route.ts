import { getChatGPTUser } from '../../../../chatgpt-auth';
import { syncGoogleCalendar } from '../../../../../lib/google-calendar';
import { GoogleCalendarReconnectError } from '../../../../../lib/google-calendar-auth';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return Response.json({ error: 'Sign in first.' }, { status: 401 });
  if (request.headers.get('origin') !== new URL(request.url).origin) return Response.json({ error: 'Open Courseflow directly to sync Google Calendar.' }, { status: 403 });
  try { return Response.json(await syncGoogleCalendar(user.userId)); }
  catch (error) {
    if (error instanceof GoogleCalendarReconnectError) return Response.json({ error: error.message, code: error.code }, { status: 409 });
    return Response.json({ error: error instanceof Error ? error.message : 'Google Calendar sync failed.' }, { status: 502 });
  }
}
