import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { createOnboardingStore, validateOnboardingUpdate } from '../lib/onboarding-store.ts';
import { createGoogleOAuth } from '../lib/google-oauth.ts';
import { CALENDAR_SCOPE, matchesOAuthState, safeReturnPath, oauthReturnPath } from '../lib/auth-flow.ts';

const pg = new PGlite();
class Query {
  constructor(sql) { let i = 0; this.sql = sql.replace(/\?/g, () => `$${++i}`).replace(/\bAS\s+([a-z][a-z0-9]*[A-Z][a-zA-Z0-9]*)\b/g, 'AS "$1"'); this.params = []; }
  bind(...params) { this.params = params; return this; }
  async rows() { return (await pg.query(this.sql, this.params)).rows; }
  async first() { return (await this.rows())[0] ?? null; }
  async run() { await this.rows(); return { success: true }; }
}
const db = { prepare: sql => new Query(sql) };
const store = createOnboardingStore(db);
const identity = { userId: 'google:alice', fullName: 'Alice', email: 'alice@example.com' };
let writes, calls, tokens, googleProfile, tokenStatus;
const settings = { clientId: 'test-client', clientSecret: 'not-a-real-secret', siteUrl: 'https://courseflow.example' };
const oauth = createGoogleOAuth(db, settings, async (...args) => { writes.push(args); }, async (url, init) => {
  calls.push({ url, init });
  if (url.endsWith('/token')) return Response.json(tokens, { status: tokenStatus });
  assert.equal(url, 'https://openidconnect.googleapis.com/v1/userinfo');
  return Response.json(googleProfile);
});
before(async () => { await store.getOrCreate(identity); await oauth.start('signin'); });
beforeEach(async () => {
  await pg.exec('TRUNCATE user_profiles,courseflow_oauth_requests');
  writes = []; calls = []; tokenStatus = 200;
  tokens = { access_token: 'fake-access', refresh_token: 'fake-refresh', scope: `openid email profile ${CALENDAR_SCOPE}` };
  googleProfile = { sub: 'alice', email: identity.email, email_verified: true, name: 'Alice Google' };
});
after(async () => { await pg.close(); });

test('new users start at their name; progress and preferred name survive a new login', async () => {
  const profile = await store.getOrCreate(identity);
  assert.equal(profile.name, 'Alice'); assert.equal(profile.step, 0); assert.equal(profile.completedAt, null);
  await store.save(identity.userId, { name: '  Ally  ', step: 2, complete: false });
  const returning = await store.getOrCreate({ ...identity, fullName: 'Different Google name' });
  assert.equal(returning.name, 'Ally'); assert.equal(returning.step, 2); assert.equal(returning.completedAt, null);
});

test('existing users bypass mandatory setup and completion remains stable on replay', async () => {
  const legacy = await store.getOrCreate(identity, true);
  assert.ok(legacy.completedAt); assert.equal(legacy.step, 3);
  await store.save(identity.userId, { name: 'Ally', step: 1, complete: false });
  assert.deepEqual((await store.get(identity.userId)).completedAt, legacy.completedAt);
});

test('setup can finish without integrations and does not change another account', async () => {
  await store.getOrCreate(identity); await store.getOrCreate({ ...identity, userId: 'google:bob' });
  assert.equal((await store.save(identity.userId, { name: 'Ally', step: 2, complete: false })).completedAt, null);
  assert.equal((await store.get(identity.userId)).reminderAnnouncementDismissed, false);
  const done = await store.save(identity.userId, { name: 'Ally', step: 3, complete: true });
  assert.ok(done.completedAt);
  // Setup already offered email and calls, so the dashboard's reminders notice is retired.
  assert.equal((await store.get(identity.userId)).reminderAnnouncementDismissed, true);
  assert.equal((await store.get('google:bob')).completedAt, null);
  assert.equal((await store.get('google:bob')).reminderAnnouncementDismissed, false);
  await assert.rejects(store.save('not-registered', { name: 'Bad', step: 3, complete: true }), /Sign in/);
});

test('the reminders update is dismissible per account', async () => {
  await store.getOrCreate(identity); await store.getOrCreate({ ...identity, userId: 'google:bob' });
  assert.equal((await store.get(identity.userId)).reminderAnnouncementDismissed, false);
  const result = await store.dismissReminderAnnouncement(identity.userId);
  assert.equal(result.reminderAnnouncementDismissed, true);
  assert.equal((await store.get(identity.userId)).reminderAnnouncementDismissed, true);
  assert.equal((await store.get('google:bob')).reminderAnnouncementDismissed, false);
});

test('setup input validation rejects empty, oversized, malformed, and invalid step values', () => {
  for (const value of [null, [], {}, { name: '', step: 0, complete: false }, { name: 'a'.repeat(61), step: 1, complete: false }, { name: 'A\nB', step: 0, complete: false }, { name: 'A', step: 4, complete: false }, { name: 'A', step: 1.5, complete: false }, { name: 'A', step: 0, complete: 'yes' }]) assert.throws(() => validateOnboardingUpdate(value));
  assert.deepEqual(validateOnboardingUpdate({ name: '  李  ', step: 1, complete: false }), { name: '李', step: 1, complete: false });
});

test('sign-in asks only for identity, while Calendar separately asks for offline event access', async () => {
  const login = new URL((await oauth.start('signin')).authorizationUrl);
  assert.equal(login.searchParams.get('scope'), 'openid email profile');
  assert.equal(login.searchParams.has('access_type'), false);
  assert.equal(login.searchParams.has('prompt'), false);
  const connect = new URL((await oauth.start('calendar', identity.userId)).authorizationUrl);
  assert.ok(connect.searchParams.get('scope').includes(CALENDAR_SCOPE));
  assert.equal(connect.searchParams.get('access_type'), 'offline');
  assert.equal(connect.searchParams.get('redirect_uri'), 'https://courseflow.example/api/integrations/google/callback');
  await assert.rejects(oauth.start('calendar'), /Sign in/);
});

test('identity sign-in succeeds without a refresh token and never creates calendar access', async () => {
  tokens = { access_token: 'identity-only', scope: 'openid email profile' };
  const { state } = await oauth.start('signin', undefined, '/?setup=1');
  const result = await oauth.complete(state, 'code');
  assert.equal(result.identity.userId, identity.userId);
  assert.equal(result.intent, 'signin'); assert.equal(result.returnTo, '/?setup=1');
  assert.equal(writes.length, 0);
  assert.equal(calls.length, 2);
  await assert.rejects(oauth.complete(state, 'code'), /expired/);
  assert.equal(calls.length, 2);
});

test('Calendar consent is tied to the current Courseflow session, not the connected Google identity', async () => {
  googleProfile = { ...googleProfile, sub: 'other-google-account', email: 'calendar@example.com' };
  const { state } = await oauth.start('calendar', identity.userId, '/?setup=1&step=2');
  await assert.rejects(oauth.complete(state, 'code', 'google:bob'), /session/);
  await assert.rejects(oauth.complete(state, 'code'), /session/);
  assert.equal(calls.length, 0);
  const result = await oauth.complete(state, 'code', identity.userId);
  assert.equal(result.intent, 'calendar');
  assert.deepEqual(writes, [[identity.userId, 'calendar@example.com', 'fake-refresh']]);
  assert.equal(result.returnTo, '/?setup=1&step=2');
});

test('denied Calendar scope does not store a credential or claim a successful connection', async () => {
  tokens.scope = 'openid email profile';
  const { state } = await oauth.start('calendar', identity.userId);
  await assert.rejects(oauth.complete(state, 'code', identity.userId), /permission/);
  assert.equal(writes.length, 0);
});

test('expired, cancelled and already-used OAuth states never exchange an authorization code', async () => {
  const first = await oauth.start('signin');
  await pg.query("UPDATE courseflow_oauth_requests SET expires_at=NOW()-INTERVAL '1 second' WHERE state=$1", [first.state]);
  await assert.rejects(oauth.complete(first.state, 'code'), /expired/);
  const next = await oauth.start('signin'); await oauth.cancel(next.state);
  await assert.rejects(oauth.complete(next.state, 'code'), /expired/);
  assert.equal(calls.length, 0);
});

test('unverified identities and upstream failures never become accounts or calendar connections', async () => {
  googleProfile.email_verified = false;
  await assert.rejects(oauth.complete((await oauth.start('signin')).state, 'code'), /verified/);
  tokenStatus = 400;
  await assert.rejects(oauth.complete((await oauth.start('signin')).state, 'code'), /could not/);
  assert.equal(writes.length, 0);
});

test('browser state binding rejects missing and mismatched cookies', () => {
  const state = 'a'.repeat(64);
  assert.equal(matchesOAuthState(state, state), true);
  for (const pair of [[null, state], [state, undefined], [state, 'b'.repeat(64)], ['invalid', 'invalid']]) assert.equal(matchesOAuthState(...pair), false);
});

test('return paths cannot escape the site, and OAuth results preserve the setup step', () => {
  for (const path of ['https://evil.example', '//evil.example', '/\\evil.example', '/\n/evil.example', 'javascript:alert(1)']) assert.equal(safeReturnPath(path), '/');
  assert.equal(safeReturnPath('/?setup=1&step=2'), '/?setup=1&step=2');
  assert.equal(oauthReturnPath('/?setup=1&step=2', 'connected'), '/?setup=1&step=2&google=connected');
});
