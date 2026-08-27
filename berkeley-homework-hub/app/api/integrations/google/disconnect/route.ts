import { getChatGPTUser } from '../../../../chatgpt-auth';
import { disconnectGoogleCalendar } from '../../../../../lib/google-calendar';

export const dynamic = 'force-dynamic';

export async function DELETE() {
  const user = await getChatGPTUser();
  if (!user) return Response.json({ error: 'Sign in first.' }, { status: 401 });
  await disconnectGoogleCalendar(user.userId);
  return Response.json({ connected: false });
}
