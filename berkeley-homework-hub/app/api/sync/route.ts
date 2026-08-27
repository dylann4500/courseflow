import { NextResponse } from 'next/server';
import { getChatGPTUser } from '../../chatgpt-auth';
import { syncUserCourses } from '../../../lib/courseflow';
import { syncConnectedGoogleCalendar } from '../../../lib/google-calendar';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST() {
  const user = await getChatGPTUser();
  if (!user) return NextResponse.json({ error: 'Sign in to sync course pages.' }, { status: 401 });
  const data = await syncUserCourses(user.userId);
  const googleSync = await syncConnectedGoogleCalendar(user.userId);
  return NextResponse.json({ ...data, googleSync });
}
