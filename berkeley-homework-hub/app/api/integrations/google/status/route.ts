import { getChatGPTUser } from '../../../../chatgpt-auth';
import { googleCalendarStatus } from '../../../../../lib/google-calendar';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await getChatGPTUser();
  if (!user) return Response.json({ configured: false, connected: false }, { status: 401 });
  return Response.json(await googleCalendarStatus(user.userId));
}
