import { NextResponse } from 'next/server';
import { getChatGPTUser } from '../../chatgpt-auth';
import { addCourse, removeCourse } from '../../../lib/courseflow';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return NextResponse.json({ error: 'Sign in to add a class.' }, { status: 401 });
  if (request.headers.get('origin') !== new URL(request.url).origin) return NextResponse.json({ error: 'Open Courseflow directly to add a class.' }, { status: 403 });
  try {
    const body = await request.json() as { catalogId?: string; code?: string; name?: string; sourceUrl?: string };
    if (!body || typeof body !== 'object' || Object.values(body).some((value) => typeof value !== 'string')) throw new Error('Invalid class details.');
    return NextResponse.json(await addCourse(user.userId, body));
  } catch (error) {
    const message = error instanceof Error && error.message.includes('UNIQUE') ? 'That class is already connected.' : error instanceof Error ? error.message : 'Could not add that class.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return NextResponse.json({ error: 'Sign in to remove a class.' }, { status: 401 });
  if (request.headers.get('origin') !== new URL(request.url).origin) return NextResponse.json({ error: 'Open Courseflow directly to remove a class.' }, { status: 403 });
  try {
    const body = await request.json() as { id?: string };
    if (!body.id) throw new Error('Choose a class to remove.');
    return NextResponse.json(await removeCourse(user.userId, body.id));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not remove that class.' }, { status: 400 });
  }
}
