import { getChatGPTUser } from '../../../../chatgpt-auth';
import { disconnectGoogleCalendar } from '../../../../../lib/google-calendar';

export const dynamic = 'force-dynamic';

export async function DELETE(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return Response.json({ error: 'Sign in first.' }, { status: 401 });
  if (request.headers.get('origin') !== new URL(request.url).origin) return Response.json({ error: 'Open Courseflow directly to disconnect Google Calendar.' }, { status: 403 });
  await disconnectGoogleCalendar(user.userId);
  return Response.json({ connected: false });
}
