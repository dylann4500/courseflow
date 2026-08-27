import { getChatGPTUser } from '../../../../chatgpt-auth';
import { beginGoogleOAuth } from '../../../../../lib/google-calendar';
import { NextResponse } from 'next/server';
import { OAUTH_COOKIE, safeReturnPath } from '../../../../../lib/auth-flow';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const user = await getChatGPTUser();
  const url = new URL(request.url);
  const intent = url.searchParams.get('intent') === 'signin' || !user ? 'signin' : 'calendar';
  const returnTo = safeReturnPath(url.searchParams.get('return_to') ?? '/');
  // An existing Courseflow session already proves identity. The home page will
  // load its saved profile and connections without another Google round trip.
  if (user && intent === 'signin') {
    const response = NextResponse.redirect(new URL(returnTo, request.url), 303);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }
  try {
    const auth = await beginGoogleOAuth(user?.userId, intent, returnTo);
    if (!auth) return NextResponse.redirect(new URL('/?google=setup_required', request.url), 303);
    const response = NextResponse.redirect(auth.authorizationUrl, 303);
    response.cookies.set(OAUTH_COOKIE, auth.state, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 600 });
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  } catch { return NextResponse.redirect(new URL('/?google=failed', request.url), 303); }
}
