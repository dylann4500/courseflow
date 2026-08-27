import { calendarFeedByToken, dashboardToIcs } from '../../../../../lib/courseflow';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  if (!/^[a-f0-9]{64}$/i.test(token)) return new Response('Calendar not found.', { status: 404 });
  const dashboard = await calendarFeedByToken(token);
  if (!dashboard) return new Response('Calendar not found.', { status: 404 });
  return new Response(dashboardToIcs(dashboard), {
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'content-disposition': 'inline; filename="courseflow.ics"',
      'cache-control': 'no-store',
    },
  });
}
