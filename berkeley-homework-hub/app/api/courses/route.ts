import { NextResponse } from 'next/server';
import { getChatGPTUser } from '../../chatgpt-auth';
import { addCourse, removeCourse } from '../../../lib/courseflow';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return NextResponse.json({ error: 'Sign in to add a class.' }, { status: 401 });
  try {
    const body = await request.json() as { code?: string; name?: string; sourceUrl?: string };
    if (!body.code || !body.name || !body.sourceUrl) throw new Error('Add a course code, name, and source page.');
    return NextResponse.json(await addCourse(user.userId, { code: body.code, name: body.name, sourceUrl: body.sourceUrl }));
  } catch (error) {
    const message = error instanceof Error && error.message.includes('UNIQUE') ? 'That class is already connected.' : error instanceof Error ? error.message : 'Could not add that class.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return NextResponse.json({ error: 'Sign in to remove a class.' }, { status: 401 });
  try {
    const body = await request.json() as { id?: string };
    if (!body.id) throw new Error('Choose a class to remove.');
    return NextResponse.json(await removeCourse(user.userId, body.id));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not remove that class.' }, { status: 400 });
  }
}
