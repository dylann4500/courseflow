import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { createPhoneVerificationService, isCallablePhoneNumber, normalizePhoneNumber } from '../lib/phone-verification.ts';

const pg = new PGlite();
class Query {
  constructor(sql) { let i = 0; this.sql = sql.replace(/\?/g, () => `$${++i}`).replace(/\bAS\s+([a-z][a-z0-9]*[A-Z][a-zA-Z0-9]*)\b/g, 'AS "$1"'); this.params = []; }
  bind(...params) { this.params = params; return this; }
  async rows(conn = pg) { return (await conn.query(this.sql, this.params)).rows; }
  async first() { return (await this.rows())[0] ?? null; }
  async run() { await this.rows(); return { success: true }; }
}
const db = {
  prepare: sql => new Query(sql),
  transaction: queries => pg.transaction(async tx => { const results = []; for (const query of queries) results.push(await query.rows(tx)); return results; }),
};
const telnyx = (onVerify = () => Response.json({ data: {} })) => {
  const calls = { sms: 0, verify: 0 };
  const request = async (url, init = {}) => {
    if ((init.method ?? 'GET') === 'GET') return Response.json({ errors: [{ detail: 'Not found' }] }, { status: 404 });
    if (url.endsWith('/actions/verify')) { calls.verify++; return onVerify(); }
    calls.sms++;
    return Response.json({ data: {} });
  };
  return { calls, request };
};
const originalKey = process.env.TELNYX_API_KEY;

before(async () => {
  process.env.TELNYX_API_KEY = 'KEY_phone_verification_test';
  await pg.exec(`CREATE TABLE user_profiles (
    user_id TEXT PRIMARY KEY,phone_number_e164 TEXT,phone_verified_at TIMESTAMPTZ,
    voice_reminder_time TEXT NOT NULL DEFAULT '20:30',voice_reminder_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
});
beforeEach(async () => {
  await pg.exec(`TRUNCATE user_profiles; DROP TABLE IF EXISTS phone_verification_requests,phone_verification_sends;
    INSERT INTO user_profiles (user_id) VALUES ('u1')`);
});
after(async () => {
  if (originalKey === undefined) delete process.env.TELNYX_API_KEY; else process.env.TELNYX_API_KEY = originalKey;
  await pg.close();
});

test('normalizes common phone formatting and rejects local-only numbers', () => {
  assert.equal(normalizePhoneNumber('+1 (510) 555-0101'), '+15105550101');
  assert.throws(() => normalizePhoneNumber('5105550101'), /country code/);
});

test('only US and Canadian numbers outside toll-fraud and premium ranges can be verified', () => {
  assert.equal(normalizePhoneNumber('+1 416 555 0101'), '+14165550101');
  assert.equal(isCallablePhoneNumber('+18085550101'), true);
  // International, Jamaica, Dominican Republic, Puerto Rico, premium 900, toll-free, non-geographic 5XX.
  for (const number of ['+447911123456', '+18765550101', '+18095550101', '+17875550101', '+19005550101', '+18885550101', '+15005550101']) {
    assert.throws(() => normalizePhoneNumber(number), /US and Canadian/, number);
  }
});

test('parallel resend requests from one account send a single SMS', async () => {
  const { calls, request } = telnyx();
  const service = createPhoneVerificationService(db, request);
  const now = new Date('2026-09-19T06:00:00Z');
  await service.start('u1', '+15105550101', '20:30', now);
  const later = new Date(now.getTime() + 61_000);
  const results = await Promise.allSettled(Array.from({ length: 8 }, () => service.start('u1', '+15105550101', '20:30', later)));
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(calls.sms, 2);
});

test('one number cannot be texted repeatedly through several accounts', async () => {
  const { calls, request } = telnyx();
  const service = createPhoneVerificationService(db, request);
  const now = new Date('2026-09-19T06:00:00Z');
  for (const userId of ['u1', 'u2', 'u3']) await service.start(userId, '+15105550199', '20:30', now);
  await assert.rejects(() => service.start('u4', '+15105550199', '20:30', now), /several verification codes today/);
  await service.start('u4', '+15105550198', '20:30', now);
  assert.equal(calls.sms, 4);
});

test('parallel wrong-code guesses cannot exceed the attempt limit', async () => {
  const { calls, request } = telnyx(() => Response.json({ errors: [{ detail: 'Invalid verification code' }] }, { status: 400 }));
  const service = createPhoneVerificationService(db, request);
  const now = new Date('2026-09-19T06:00:00Z');
  await service.start('u1', '+15105550101', '20:30', now);
  await Promise.allSettled(Array.from({ length: 20 }, (_, index) => service.confirm('u1', '+15105550101', String(10000 + index), now)));
  assert.equal(calls.verify, 5);
});

test('sends one SMS code, verifies it, and atomically enables nightly calls', async () => {
  const calls = [];
  const request = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : null });
    if ((init.method ?? 'GET') === 'GET') return Response.json({ errors: [{ detail: 'Not found' }] }, { status: 404 });
    return Response.json({ data: {} }, { status: 200 });
  };
  const service = createPhoneVerificationService(db, request);
  const now = new Date('2026-09-19T06:00:00Z');
  assert.deepEqual(await service.start('u1', '+1 (510) 555-0101', '20:30', now), {
    phoneNumber: '+15105550101', reminderTime: '20:30', verified: false,
  });
  await assert.rejects(() => service.start('u1', '+15105550101', '20:30', new Date(now.getTime() + 30_000)), /Wait one minute/);
  assert.deepEqual(await service.confirm('u1', '+15105550101', '12345', new Date(now.getTime() + 60_000)), {
    phoneNumber: '+15105550101', reminderTime: '20:30', verified: true, enabled: true,
  });
  const profile = (await pg.query("SELECT phone_number_e164,phone_verified_at,voice_reminder_enabled FROM user_profiles WHERE user_id='u1'")).rows[0];
  assert.equal(profile.phone_number_e164, '+15105550101');
  assert.ok(profile.phone_verified_at);
  assert.equal(profile.voice_reminder_enabled, true);
  assert.deepEqual(calls.map(call => call.method), ['GET', 'POST', 'POST']);
});

test('a number already verified by the same user can be re-enabled without another SMS', async () => {
  await pg.exec("UPDATE user_profiles SET phone_number_e164='+15105550101',phone_verified_at='2026-09-18T00:00:00Z' WHERE user_id='u1'");
  const request = async () => { throw new Error('Telnyx should not be called'); };
  const result = await createPhoneVerificationService(db, request).start('u1', '+15105550101', '21:00', new Date('2026-09-19T06:00:00Z'));
  assert.equal(result.verified, true);
  const profile = (await pg.query("SELECT voice_reminder_enabled,voice_reminder_time FROM user_profiles WHERE user_id='u1'")).rows[0];
  assert.equal(profile.voice_reminder_enabled, true);
  assert.equal(profile.voice_reminder_time, '21:00');
});

test('does not let a new user claim a number that is only verified globally at Telnyx', async () => {
  const request = async () => Response.json({ data: { phone_number: '+15105550101' } });
  await assert.rejects(() => createPhoneVerificationService(db, request).start(
    'u1', '+15105550101', '20:30', new Date('2026-09-19T06:00:00Z'),
  ), /originally verified/);
  const profile = (await pg.query("SELECT voice_reminder_enabled FROM user_profiles WHERE user_id='u1'")).rows[0];
  assert.equal(profile.voice_reminder_enabled, false);
});
