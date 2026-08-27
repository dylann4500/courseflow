import { timingSafeEqual } from 'node:crypto';

export type OAuthIntent = 'signin' | 'calendar';
export const OAUTH_COOKIE = 'courseflow_oauth_state';
export const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';

export function safeReturnPath(value: string) {
  if (!value.startsWith('/') || value.startsWith('//') || /[\u0000-\u001f\\]/.test(value)) return '/';
  try { const url = new URL(value, 'https://app.local'); return url.origin === 'https://app.local' ? `${url.pathname}${url.search}${url.hash}` : '/'; }
  catch { return '/'; }
}
export function oauthReturnPath(returnTo: string, result: string) {
  const url = new URL(safeReturnPath(returnTo), 'https://app.local');
  url.searchParams.set('google', result);
  return `${url.pathname}${url.search}${url.hash}`;
}
export function matchesOAuthState(state: string | null, cookie: string | undefined) {
  if (!state || !cookie || !/^[a-f0-9]{64}$/.test(state) || !/^[a-f0-9]{64}$/.test(cookie)) return false;
  return timingSafeEqual(Buffer.from(state), Buffer.from(cookie));
}
export function googleAuthMessage(result?: string) {
  if (!result || result === 'connected' || result === 'signed_in') return '';
  if (result === 'denied') return 'Google permission was not granted. You can try again or skip calendar setup for now.';
  if (result === 'setup_required') return 'Google sign-in is not configured on this deployment yet. Please contact the site owner.';
  if (result === 'invalid') return 'That sign-in attempt expired or started in another browser. Please start again in this window.';
  return 'Google could not finish connecting. Your saved classes are safe. Please try again.';
}
