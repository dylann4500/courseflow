import { getChatGPTUser } from '../../chatgpt-auth';
import { dashboardToIcs, loadDashboard } from '../../../lib/courseflow';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await getChatGPTUser();
  if (!user) return new Response('Sign in to export your calendar.', { status: 401 });
  const calendar = dashboardToIcs(await loadDashboard(user.userId));
  return new Response(calendar, {
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'content-disposition': 'attachment; filename="courseflow.ics"',
    },
  });
}
