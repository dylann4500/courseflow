import { NextResponse } from 'next/server';
import { getChatGPTUser } from '../../chatgpt-auth';
import { database } from '../../../lib/database';
import { acceptDiscoveredCourse, ensureSchema } from '../../../lib/courseflow';
import { discoverCourseSource, type CourseDiscoveryInput } from '../../../lib/course-discovery';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;
const MAX_REQUESTS_PER_HOUR = 10;

function clean(value: unknown, length: number) {
  return typeof value === 'string' ? value.trim().slice(0, length) : '';
}

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return NextResponse.json({ error: 'Sign in to request a class.' }, { status: 401 });
  if (request.headers.get('origin') !== new URL(request.url).origin) return NextResponse.json({ error: 'Open Courseflow directly to request a class.' }, { status: 403 });
  try {
    const raw = await request.text();
    if (raw.length > 8_192) throw new Error('The class request is too large.');
    const body = JSON.parse(raw) as Record<string, unknown>;
    const input: CourseDiscoveryInput = {
      code: clean(body.code, 24).toUpperCase(), name: clean(body.name, 100), instructor: clean(body.instructor, 100),
      section: clean(body.section, 60), website: clean(body.website, 500),
    };
    if (!input.code) throw new Error('Enter a course code.');
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    await ensureSchema();
    // Each search fans out to a search engine and several course pages; cap it per account.
    const saved = await database().prepare(`INSERT INTO course_requests
      (id,user_id,code,name,instructor,section,website,status,message,evidence_urls,created_at,updated_at)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM course_requests WHERE user_id = ? AND created_at > ?) < ?
      RETURNING id`).bind(id, user.userId, input.code, input.name, input.instructor, input.section,
      input.website || null, 'searching', 'Searching public course sources.', '[]', now, now,
      user.userId, new Date(Date.now() - 60 * 60 * 1000).toISOString(), MAX_REQUESTS_PER_HOUR).first();
    if (!saved) return NextResponse.json({ error: 'You have searched for several classes in the last hour. Try again later.' }, { status: 429 });

    let result;
    try { result = await discoverCourseSource(input); }
    catch (error) {
      result = { status: 'not_found' as const, message: error instanceof Error ? error.message : 'The public-source search could not finish.', evidenceUrls: [] };
    }
    let data;
    if (result.status === 'found' && result.sourceUrl && result.assignments?.length) {
      data = await acceptDiscoveredCourse(user.userId, input, { sourceUrl: result.sourceUrl, platform: result.platform, assignments: result.assignments });
    }
    await database().prepare(`UPDATE course_requests SET status = ?, source_url = ?, platform = ?, message = ?, evidence_urls = ?, updated_at = ?
      WHERE id = ? AND user_id = ?`).bind(result.status, result.sourceUrl ?? null, result.platform ?? null, result.message,
      JSON.stringify(result.evidenceUrls), new Date().toISOString(), id, user.userId).run();
    return NextResponse.json({ ...result, assignments: undefined, data });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not request that class.' }, { status: 400 });
  }
}
