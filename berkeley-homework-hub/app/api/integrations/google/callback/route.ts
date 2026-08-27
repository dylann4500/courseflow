import { completeGoogleOAuth, cancelGoogleOAuth } from '../../../../../lib/google-calendar';
import { createSessionValue, getChatGPTUser, SESSION_COOKIE, SESSION_COOKIE_OPTIONS } from '../../../../chatgpt-auth';
import { cookies } from 'next/headers';
import { matchesOAuthState, oauthReturnPath, OAUTH_COOKIE } from '../../../../../lib/auth-flow';
import { loadUserProfile } from '../../../../../lib/profile-server';
import { siteUrl } from '../../../../../lib/site-url';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = siteUrl();
  const state = url.searchParams.get('state');
  const code = url.searchParams.get('code');
  const cookie = (await cookies()).get(OAUTH_COOKIE)?.value;
  const finish = (path: string, clearState = true) => {
    const response = NextResponse.redirect(new URL(path, origin), 303);
    if (clearState) response.cookies.set(OAUTH_COOKIE, '', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 0 });
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  };
  if (!matchesOAuthState(state, cookie)) return finish('/?google=invalid', false);
  const currentUser = await getChatGPTUser();
  try {
    if (url.searchParams.get('error')) {
      const cancelled = await cancelGoogleOAuth(state!, currentUser?.userId);
      return finish(oauthReturnPath(cancelled.returnTo, 'denied'));
    }
    if (!code) return finish('/?google=invalid');
    const result = await completeGoogleOAuth(state!, code, currentUser?.userId);
    if (result.intent === 'calendar') return finish(oauthReturnPath(result.returnTo, 'connected'));
    await loadUserProfile(result.identity);
    const response = finish(oauthReturnPath(result.returnTo, 'signed_in'));
    response.cookies.set(SESSION_COOKIE, await createSessionValue(result.identity), SESSION_COOKIE_OPTIONS);
    return response;
  } catch {
    return finish('/?google=failed');
  }
}
