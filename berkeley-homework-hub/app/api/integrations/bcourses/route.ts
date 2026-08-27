import { getChatGPTUser } from '../../../chatgpt-auth';
import { ensureSchema, loadDashboard } from '../../../../lib/courseflow';
import { database } from '../../../../lib/database';
import { createBcoursesService } from '../../../../lib/bcourses-store';
import { BcoursesError } from '../../../../lib/bcourses-feed';
import { checkBcoursesOrigin, readBcoursesRequest } from '../../../../lib/bcourses-request';
import { syncConnectedGoogleCalendar } from '../../../../lib/google-calendar';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const response = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' } });
const failure = (error: unknown) => response({ error: error instanceof BcoursesError ? error.message : 'bCourses could not be updated. Please try again. No private feed details were exposed.' }, error instanceof BcoursesError ? 400 : 503);
const service = () => createBcoursesService(database(), process.env.GOOGLE_TOKEN_ENCRYPTION_KEY ?? '');

async function afterChange(userId: string, result?: { imported: number; removedCourses: number } | null) {
  const data = await loadDashboard(userId);
  const googleSync = await syncConnectedGoogleCalendar(userId);
  return response({ data, state: await service().status(userId), googleSync, result });
}

export async function GET() {
  const user = await getChatGPTUser();
  if (!user) return response({ error: 'Sign in to connect your private bCourses calendar.' }, 401);
  try { await ensureSchema(); return response(await service().status(user.userId)); }
  catch (error) { return failure(error); }
}

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return response({ error: 'Sign in to connect your private bCourses calendar.' }, 401);
  try {
    checkBcoursesOrigin(request);
    const body = await readBcoursesRequest(request);
    await ensureSchema();
    if (body.action === 'preview') return response(await service().preview(user.userId, body.feedUrl));
    const result = body.action === 'save'
      ? await service().save(user.userId, body.courseKeys!, body.feedUrl, body.replaceCourseKeys)
      : await service().sync(user.userId);
    return await afterChange(user.userId, result);
  } catch (error) { return failure(error); }
}

export async function DELETE(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return response({ error: 'Sign in first.' }, 401);
  try {
    checkBcoursesOrigin(request);
    await ensureSchema();
    await service().disconnect(user.userId);
    return await afterChange(user.userId);
  } catch (error) { return failure(error); }
}
