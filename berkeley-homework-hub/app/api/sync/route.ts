import { NextResponse } from 'next/server';
import { getChatGPTUser } from '../../chatgpt-auth';
import { syncAccount } from '../../../lib/background-sync';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function POST(request: Request) {
  const user = await getChatGPTUser();
  if (!user) return NextResponse.json({ error: 'Sign in to sync course pages.' }, { status: 401 });
  if (request.headers.get('origin') !== new URL(request.url).origin) return NextResponse.json({ error: 'Open Courseflow directly to sync.' }, { status: 403 });
  try { return NextResponse.json(await syncAccount(user.userId, new URL(request.url).searchParams.get('automatic') === '1'), { headers: { 'Cache-Control': 'private, no-store' } }); }
  catch { return NextResponse.json({ error: 'Sync interrupted. Saved assignments remain available and another check is queued.' }, { status: 503 }); }
}
