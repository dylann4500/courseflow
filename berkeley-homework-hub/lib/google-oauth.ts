import type { database } from './database';
import { CALENDAR_SCOPE, safeReturnPath, type OAuthIntent } from './auth-flow.ts';

type DB = ReturnType<typeof database>;
type Settings = { clientId: string; clientSecret: string; siteUrl: string };
export type GoogleIdentity = { userId: string; displayName: string; email: string; fullName: string | null };
type Pending = { userId: string; intent: OAuthIntent; returnTo: string };
const schemas = new WeakMap<DB, Promise<void>>();

// Separate identity permission from Calendar permission. Injectable boundaries
// let tests exercise real Postgres state consumption without contacting Google.
export function createGoogleOAuth(db: DB, settings: Settings, saveCalendar: (userId: string, email: string, refreshToken?: string) => Promise<void>, request = fetch) {
  async function ensure() {
    if (!schemas.has(db)) schemas.set(db, db.prepare(`CREATE TABLE IF NOT EXISTS courseflow_oauth_requests (
      state TEXT PRIMARY KEY,user_id TEXT NOT NULL,intent TEXT NOT NULL,return_to TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL
    )`).run().then(() => undefined).catch(error => { schemas.delete(db); throw error; }));
    await schemas.get(db);
  }
  const callback = `${settings.siteUrl.replace(/\/$/, '')}/api/integrations/google/callback`;
  async function start(intent: OAuthIntent, userId?: string, returnTo = '/') {
    if (intent === 'calendar' && !userId) throw new Error('Sign in before connecting Calendar.');
    await ensure();
    const state = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '');
    await db.prepare('DELETE FROM courseflow_oauth_requests WHERE expires_at < NOW()').run();
    await db.prepare("INSERT INTO courseflow_oauth_requests (state,user_id,intent,return_to,expires_at) VALUES (?,?,?,?,NOW()+INTERVAL '10 minutes')")
      .bind(state, userId ?? '', intent, safeReturnPath(returnTo)).run();
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.searchParams.set('client_id', settings.clientId);
    url.searchParams.set('redirect_uri', callback);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', `openid email profile${intent === 'calendar' ? ` ${CALENDAR_SCOPE}` : ''}`);
    // Let Google reuse its own signed-in session for identity. Calendar consent
    // is only explicitly requested when the student connects that integration.
    if (intent === 'calendar') url.searchParams.set('prompt', 'consent');
    if (intent === 'calendar') { url.searchParams.set('access_type', 'offline'); url.searchParams.set('include_granted_scopes', 'true'); }
    url.searchParams.set('state', state);
    return { authorizationUrl: url.toString(), state };
  }
  async function consume(state: string, currentUserId?: string) {
    await ensure();
    const pending = await db.prepare(`DELETE FROM courseflow_oauth_requests WHERE state=? AND expires_at>NOW()
      AND (intent='signin' OR user_id=?) RETURNING user_id AS userId,intent,return_to AS returnTo`)
      .bind(state, currentUserId ?? '').first<Pending>();
    if (!pending) throw new Error('Google authorization expired or does not belong to this session.');
    return pending;
  }
  async function complete(state: string, code: string, currentUserId?: string) {
    const pending = await consume(state, currentUserId);
    const response = await request('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: settings.clientId, client_secret: settings.clientSecret, redirect_uri: callback, grant_type: 'authorization_code' }),
      signal: AbortSignal.timeout(15_000),
    });
    const tokens = await response.json() as { access_token?: string; refresh_token?: string; scope?: string };
    if (!response.ok || !tokens.access_token) throw new Error('Google sign-in could not be completed.');
    const profileResponse = await request('https://openidconnect.googleapis.com/v1/userinfo', { headers: { authorization: `Bearer ${tokens.access_token}` }, signal: AbortSignal.timeout(15_000) });
    if (!profileResponse.ok) throw new Error('Google profile could not be loaded.');
    const profile = await profileResponse.json() as { sub?: string; email?: string; email_verified?: boolean; name?: string };
    if (!profile.sub || !profile.email || profile.email_verified !== true) throw new Error('A verified Google identity is required.');
    const identity: GoogleIdentity = { userId: `google:${profile.sub}`, displayName: profile.name || profile.email, fullName: profile.name || null, email: profile.email };
    if (pending.intent === 'calendar') {
      if (!tokens.scope?.split(' ').includes(CALENDAR_SCOPE)) throw new Error('Google Calendar permission was not granted.');
      await saveCalendar(pending.userId, profile.email, tokens.refresh_token);
    }
    // Calendar connection never changes the Courseflow login identity—even when
    // a student deliberately connects a different Google Calendar account.
    return { intent: pending.intent, returnTo: pending.returnTo, identity };
  }
  return { start, complete, cancel: consume };
}
