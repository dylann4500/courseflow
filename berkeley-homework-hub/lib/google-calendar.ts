import { loadDashboard } from './courseflow';
import { database } from './database';
import { siteUrl } from './site-url';
import { syncGoogleDeadlineEvents, type ExistingGoogleEvent } from './google-calendar-events';

type GoogleConfig = { clientId: string; clientSecret: string; encryptionKey: string; siteUrl: string };
type TokenResponse = { access_token?: string; refresh_token?: string; error?: string; error_description?: string };
type GoogleEvent = ExistingGoogleEvent;
export type GoogleOAuthUser = { userId: string; displayName: string; email: string; fullName: string | null };

function config(): GoogleConfig | null {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const encryptionKey = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
  return clientId && clientSecret && encryptionKey
    ? { clientId, clientSecret, encryptionKey, siteUrl: siteUrl() }
    : null;
}

async function ensureGoogleSchema() {
  const db = database();
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS google_calendar_connections (
      user_id TEXT PRIMARY KEY NOT NULL, encrypted_refresh_token TEXT NOT NULL,
      google_email TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, last_synced_at TEXT
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS google_oauth_states (
      state TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL, expires_at TEXT NOT NULL, created_at TEXT NOT NULL
    )`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_google_oauth_states_user ON google_oauth_states(user_id)'),
  ]);
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value: string) {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

async function encryptionCryptoKey(secret: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function encryptToken(value: string, secret: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await encryptionCryptoKey(secret), new TextEncoder().encode(value));
  return `${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(encrypted))}`;
}

async function decryptToken(value: string, secret: string) {
  const [iv, encrypted] = value.split('.');
  if (!iv || !encrypted) throw new Error('Invalid stored Google credential.');
  const clear = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: base64ToBytes(iv) }, await encryptionCryptoKey(secret), base64ToBytes(encrypted));
  return new TextDecoder().decode(clear);
}

function callbackUrl(settings: GoogleConfig) {
  return `${settings.siteUrl.replace(/\/$/, '')}/api/integrations/google/callback`;
}

export async function googleCalendarStatus(userId: string) {
  await ensureGoogleSchema();
  const row = await database().prepare('SELECT google_email AS googleEmail,last_synced_at AS lastSyncedAt FROM google_calendar_connections WHERE user_id = ?').bind(userId).first<{ googleEmail: string | null; lastSyncedAt: string | null }>();
  return { configured: Boolean(config()), connected: Boolean(row), googleEmail: row?.googleEmail ?? null, lastSyncedAt: row?.lastSyncedAt ?? null };
}

export async function beginGoogleOAuth(userId?: string) {
  const settings = config();
  if (!settings) return null;
  await ensureGoogleSchema();
  const state = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '');
  const stateUserId = userId ?? `pending:${crypto.randomUUID()}`;
  const now = new Date();
  await database().batch([
    database().prepare('DELETE FROM google_oauth_states WHERE expires_at < ? OR user_id = ?').bind(now.toISOString(), stateUserId),
    database().prepare('INSERT INTO google_oauth_states (state,user_id,expires_at,created_at) VALUES (?,?,?,?)').bind(state, stateUserId, new Date(now.getTime() + 10 * 60_000).toISOString(), now.toISOString()),
  ]);
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', settings.clientId);
  url.searchParams.set('redirect_uri', callbackUrl(settings));
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid email https://www.googleapis.com/auth/calendar.events');
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('state', state);
  return url.toString();
}

export async function completeGoogleOAuth(state: string, code: string) {
  const settings = config();
  if (!settings) throw new Error('Google Calendar is not configured.');
  await ensureGoogleSchema();
  const db = database();
  const stored = await db.prepare('SELECT user_id AS userId,expires_at AS expiresAt FROM google_oauth_states WHERE state = ?').bind(state).first<{ userId: string; expiresAt: string }>();
  await db.prepare('DELETE FROM google_oauth_states WHERE state = ?').bind(state).run();
  if (!stored || new Date(stored.expiresAt).getTime() < Date.now()) throw new Error('Google authorization expired.');
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: settings.clientId, client_secret: settings.clientSecret, redirect_uri: callbackUrl(settings), grant_type: 'authorization_code' }),
  });
  const tokens = await response.json() as TokenResponse;
  if (!response.ok || !tokens.access_token || !tokens.refresh_token) throw new Error(tokens.error_description ?? 'Google did not return offline access.');
  const profileResponse = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', { headers: { authorization: `Bearer ${tokens.access_token}` } });
  if (!profileResponse.ok) throw new Error('Google profile could not be loaded.');
  const profile = await profileResponse.json() as { id?: string; email?: string; name?: string };
  if (!profile.id || !profile.email) throw new Error('Google did not return an account identity.');
  const userId = stored.userId.startsWith('pending:') ? `google:${profile.id}` : stored.userId;
  const encrypted = await encryptToken(tokens.refresh_token, settings.encryptionKey);
  const now = new Date().toISOString();
  await db.prepare(`INSERT INTO google_calendar_connections (user_id,encrypted_refresh_token,google_email,created_at,updated_at)
    VALUES (?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET encrypted_refresh_token=excluded.encrypted_refresh_token,
    google_email=excluded.google_email,updated_at=excluded.updated_at`).bind(userId, encrypted, profile.email, now, now).run();
  await syncGoogleCalendar(userId, tokens.access_token);
  return {
    userId,
    displayName: profile.name ?? profile.email,
    email: profile.email,
    fullName: profile.name ?? null,
  } satisfies GoogleOAuthUser;
}

async function accessToken(userId: string) {
  const settings = config();
  if (!settings) throw new Error('Google Calendar is not configured.');
  const row = await database().prepare('SELECT encrypted_refresh_token AS encryptedRefreshToken FROM google_calendar_connections WHERE user_id = ?').bind(userId).first<{ encryptedRefreshToken: string }>();
  if (!row) throw new Error('Google Calendar is not connected.');
  const refreshToken = await decryptToken(row.encryptedRefreshToken, settings.encryptionKey);
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: settings.clientId, client_secret: settings.clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token' }),
    signal: AbortSignal.timeout(15_000),
  });
  const token = await response.json() as TokenResponse;
  if (!response.ok || !token.access_token) throw new Error(token.error_description ?? 'Google access could not be refreshed.');
  return token.access_token;
}

async function googleRequest(path: string, token: string, init?: RequestInit) {
  const response = await fetch(`https://www.googleapis.com/calendar/v3${path}`, {
    ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(init?.headers ?? {}) },
    signal: AbortSignal.timeout(15_000),
  });
  // Concurrent syncs use the same deterministic event ID. Recover an insert race
  // by replacing that one managed event, never by creating another ID.
  if (response.status === 409 && init?.method === 'POST' && typeof init.body === 'string') {
    const event = JSON.parse(init.body) as { id?: string };
    if (event.id && /^cf[a-f0-9]{64}$/.test(event.id)) return googleRequest(`/calendars/primary/events/${event.id}`, token, { ...init, method: 'PUT' });
  }
  if (init?.method === 'DELETE' && [404, 410].includes(response.status)) return response;
  if (!response.ok) throw new Error(`Google Calendar returned ${response.status}.`);
  return response;
}

export async function syncGoogleCalendar(userId: string, suppliedAccessToken?: string) {
  await ensureGoogleSchema();
  const token = suppliedAccessToken ?? await accessToken(userId);
  const data = await loadDashboard(userId);
  const existing: GoogleEvent[] = [];
  let nextPageToken: string | undefined;
  do {
    const path = '/calendars/primary/events?privateExtendedProperty=courseflow%3D1&maxResults=2500&singleEvents=true&showDeleted=false';
    const list = await googleRequest(path + (nextPageToken ? `&pageToken=${encodeURIComponent(nextPageToken)}` : ''), token);
    const page = await list.json() as { items?: GoogleEvent[]; nextPageToken?: string };
    existing.push(...page.items ?? []);
    nextPageToken = page.nextPageToken;
  } while (nextPageToken);
  await syncGoogleDeadlineEvents(data.assignments, existing, (path, init) => googleRequest(path, token, init));
  await database().prepare('UPDATE google_calendar_connections SET last_synced_at = ?,updated_at = ? WHERE user_id = ?').bind(new Date().toISOString(), new Date().toISOString(), userId).run();
  return googleCalendarStatus(userId);
}

export async function syncConnectedGoogleCalendar(userId: string): Promise<'synced' | 'not_connected' | 'failed'> {
  try {
    if (!(await googleCalendarStatus(userId)).connected) return 'not_connected';
    await syncGoogleCalendar(userId);
    return 'synced';
  } catch { return 'failed'; }
}

export async function disconnectGoogleCalendar(userId: string) {
  await ensureGoogleSchema();
  const settings = config();
  const row = await database().prepare('SELECT encrypted_refresh_token AS encryptedRefreshToken FROM google_calendar_connections WHERE user_id = ?').bind(userId).first<{ encryptedRefreshToken: string }>();
  if (row && settings) {
    try {
      const token = await decryptToken(row.encryptedRefreshToken, settings.encryptionKey);
      await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }) });
    } catch { /* Local deletion still disconnects the account. */ }
  }
  await database().prepare('DELETE FROM google_calendar_connections WHERE user_id = ?').bind(userId).run();
}
