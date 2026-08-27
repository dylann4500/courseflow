import { NextResponse } from 'next/server';
import { getChatGPTUser } from '../../chatgpt-auth';
import { syncUserCourses } from '../../../lib/courseflow';

export const dynamic = 'force-dynamic';

export async function POST() {
  const user = await getChatGPTUser();
  if (!user) return NextResponse.json({ error: 'Sign in to sync course pages.' }, { status: 401 });
  return NextResponse.json(await syncUserCourses(user.userId));
}
