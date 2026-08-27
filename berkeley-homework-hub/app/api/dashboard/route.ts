import { NextResponse } from 'next/server';
import { getChatGPTUser } from '../../chatgpt-auth';
import { loadDashboard } from '../../../lib/courseflow';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await getChatGPTUser();
  if (!user) return NextResponse.json({ error: 'Sign in to load your dashboard.' }, { status: 401 });
  return NextResponse.json(await loadDashboard(user.userId), { headers: { 'Cache-Control': 'private, no-store' } });
}
