import { completeGoogleOAuth } from '../../../../../lib/google-calendar';
import { createSessionValue, SESSION_COOKIE, SESSION_COOKIE_OPTIONS } from '../../../../chatgpt-auth';
import { siteUrl } from '../../../../../lib/site-url';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = siteUrl();
  if (url.searchParams.get('error')) return Response.redirect(`${origin}/?google=denied`, 303);
  const state = url.searchParams.get('state');
  const code = url.searchParams.get('code');
  if (!state || !code) return Response.redirect(`${origin}/?google=invalid`, 303);
  try {
    const user = await completeGoogleOAuth(state, code);
    const response = NextResponse.redirect(`${origin}/?google=connected`, 303);
    response.cookies.set(SESSION_COOKIE, await createSessionValue(user), SESSION_COOKIE_OPTIONS);
    return response;
  } catch (error) {
    console.error('Google Calendar OAuth callback failed', error instanceof Error ? error.message : 'Unknown error');
    return Response.redirect(`${origin}/?google=failed`, 303);
  }
}
