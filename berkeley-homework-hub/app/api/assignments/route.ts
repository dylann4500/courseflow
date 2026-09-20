import { NextResponse } from 'next/server';
import { getChatGPTUser } from '../../chatgpt-auth';
import { updateAssignmentStatus } from '../../../lib/courseflow';

export const dynamic = 'force-dynamic';

export async function PATCH(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return NextResponse.json({ error: 'Sign in to update assignments.' }, { status: 401 });
  if (request.headers.get('origin') !== new URL(request.url).origin) return NextResponse.json({ error: 'Open Courseflow directly to update assignments.' }, { status: 403 });
  try {
    const body = await request.json() as { id?: string; status?: string };
    if (!body.id || !body.status) throw new Error('Missing assignment update.');
    return NextResponse.json(await updateAssignmentStatus(user.userId, body.id, body.status));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not update the assignment.' }, { status: 400 });
  }
}
