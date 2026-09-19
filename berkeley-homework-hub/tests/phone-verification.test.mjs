import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { createPhoneVerificationService, normalizePhoneNumber } from '../lib/phone-verification.ts';

const pg = new PGlite();
class Query {
  constructor(sql) { let i = 0; this.sql = sql.replace(/\?/g, () => `$${++i}`).replace(/\bAS\s+([a-z][a-z0-9]*[A-Z][a-zA-Z0-9]*)\b/g, 'AS "$1"'); this.params = []; }
  bind(...params) { this.params = params; return this; }
  async rows() { return (await pg.query(this.sql, this.params)).rows; }
  async first() { return (await this.rows())[0] ?? null; }
  async run() { await this.rows(); return { success: true }; }
}
const db = { prepare: sql => new Query(sql) };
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
  await pg.exec(`TRUNCATE user_profiles; DROP TABLE IF EXISTS phone_verification_requests;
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
