import { loadDashboard } from './courseflow';
import { database } from './database';
import { siteUrl } from './site-url';
import { syncGoogleDeadlineEvents, type ExistingGoogleEvent } from './google-calendar-events';
import { createGoogleOAuth } from './google-oauth';
import type { OAuthIntent } from './auth-flow';
import { googleIdentityCredentials, missingGoogleConfiguration } from './google-config';
import { GoogleCalendarReconnectError, refreshGoogleAccessToken } from './google-calendar-auth';
import { googleEventBusyPeriods, type BusyGoogleEvent } from './google-calendar-busy';

type GoogleConfig = { clientId: string; clientSecret: string; encryptionKey: string; siteUrl: string };
type GoogleEvent = ExistingGoogleEvent;
export type GoogleOAuthUser = { userId: string; displayName: string; email: string; fullName: string | null };

function config(): GoogleConfig | null {
  const identity = googleIdentityCredentials();
  const encryptionKey = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
  return identity && encryptionKey?.trim()
    ? { ...identity, encryptionKey, siteUrl: siteUrl() }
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

export async function googleCalendarStatus(userId: string) {
  await ensureGoogleSchema();
  const row = await database().prepare('SELECT google_email AS googleEmail,last_synced_at AS lastSyncedAt FROM google_calendar_connections WHERE user_id = ?').bind(userId).first<{ googleEmail: string | null; lastSyncedAt: string | null }>();
  return { configured: Boolean(config()), connected: Boolean(row), googleEmail: row?.googleEmail ?? null, lastSyncedAt: row?.lastSyncedAt ?? null };
}

function oauthService() {
  const identity = googleIdentityCredentials();
  if (!identity) return null;
  return createGoogleOAuth(database(), { ...identity, siteUrl: siteUrl() }, async (userId, email, refreshToken) => {
    const settings = config();
    if (!settings) throw new Error('Calendar token storage is not configured.');
    await ensureGoogleSchema();
    const db = database();
    if (!refreshToken) {
      const existing = await db.prepare('SELECT google_email AS email FROM google_calendar_connections WHERE user_id=?').bind(userId).first<{ email: string }>();
      if (existing?.email?.toLowerCase() === email.toLowerCase()) return;
      throw new Error('Google did not grant offline Calendar access. Please reconnect.');
    }
    const encrypted = await encryptToken(refreshToken, settings.encryptionKey);
    const now = new Date().toISOString();
    await db.prepare(`INSERT INTO google_calendar_connections (user_id,encrypted_refresh_token,google_email,created_at,updated_at)
      VALUES (?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET encrypted_refresh_token=excluded.encrypted_refresh_token,
      google_email=excluded.google_email,updated_at=excluded.updated_at`).bind(userId, encrypted, email, now, now).run();
  });
}

export async function beginGoogleOAuth(userId?: string, intent: OAuthIntent = userId ? 'calendar' : 'signin', returnTo = '/') {
  if (missingGoogleConfiguration(intent).length) return null;
  return oauthService()?.start(intent, userId, returnTo) ?? null;
}

export async function completeGoogleOAuth(state: string, code: string, currentUserId?: string) {
  const service = oauthService();
  if (!service) throw new Error('Google is not configured.');
  return service.complete(state, code, currentUserId);
}

export async function cancelGoogleOAuth(state: string, currentUserId?: string) {
  const service = oauthService();
  if (!service) throw new Error('Google is not configured.');
  return service.cancel(state, currentUserId);
}

async function accessToken(userId: string) {
  const settings = config();
  if (!settings) throw new Error('Google Calendar is not configured.');
  const db = database();
  const row = await db.prepare('SELECT encrypted_refresh_token AS encryptedRefreshToken FROM google_calendar_connections WHERE user_id = ?').bind(userId).first<{ encryptedRefreshToken: string }>();
  if (!row) throw new Error('Google Calendar is not connected.');
  const removeStaleCredential = () => db.prepare('DELETE FROM google_calendar_connections WHERE user_id = ? AND encrypted_refresh_token = ?')
    .bind(userId, row.encryptedRefreshToken).run().then(() => undefined);
  let refreshToken: string;
  try { refreshToken = await decryptToken(row.encryptedRefreshToken, settings.encryptionKey); }
  catch {
    await removeStaleCredential();
    throw new GoogleCalendarReconnectError();
  }
  return refreshGoogleAccessToken(settings, refreshToken, removeStaleCredential);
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

export async function googleCalendarBusyPeriods(userId: string, start: Date, end: Date) {
  await ensureGoogleSchema();
  const row = await database().prepare('SELECT 1 AS present FROM google_calendar_connections WHERE user_id=?').bind(userId).first<{ present: number }>();
  if (!row) return [];
  const token = await accessToken(userId);
  const query = new URLSearchParams({
    timeMin: start.toISOString(), timeMax: end.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '2500',
  });
  const response = await googleRequest(`/calendars/primary/events?${query}`, token);
  const page = await response.json() as { items?: BusyGoogleEvent[] };
  return (page.items ?? []).flatMap(event => googleEventBusyPeriods(event, start, end));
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
