import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { chooseCallSlot, createVoiceReminderService, openingAssignmentSummary, pacificDateKey } from '../lib/voice-reminders.ts';

const pg = new PGlite();
class Query {
  constructor(sql) { let i = 0; this.sql = sql.replace(/\?/g, () => `$${++i}`).replace(/\bAS\s+([a-z][a-z0-9]*[A-Z][a-zA-Z0-9]*)\b/g, 'AS "$1"'); this.params = []; }
  bind(...params) { this.params = params; return this; }
  async rows() { return (await pg.query(this.sql, this.params)).rows; }
  async first() { return (await this.rows())[0] ?? null; }
  async all() { return { results: await this.rows() }; }
  async run() { await this.rows(); return { success: true }; }
}
const db = { prepare: sql => new Query(sql) };
const keys = ['TELNYX_API_KEY', 'TELNYX_ASSISTANT_ID', 'TELNYX_FROM_NUMBER'];
const original = Object.fromEntries(keys.map(key => [key, process.env[key]]));

before(async () => {
  await pg.exec(`CREATE TABLE user_profiles (user_id TEXT PRIMARY KEY,name TEXT NOT NULL,voice_reminder_enabled BOOLEAN NOT NULL DEFAULT FALSE,phone_number_e164 TEXT,voice_reminder_time TEXT NOT NULL DEFAULT '20:30',phone_verified_at TIMESTAMPTZ);
    CREATE TABLE courses (id TEXT PRIMARY KEY,user_id TEXT NOT NULL,code TEXT NOT NULL);
    CREATE TABLE assignments (id TEXT PRIMARY KEY,user_id TEXT NOT NULL,course_id TEXT NOT NULL,title TEXT NOT NULL,due_at TEXT NOT NULL,status TEXT NOT NULL,due_date_only BOOLEAN NOT NULL DEFAULT FALSE,due_note TEXT NOT NULL DEFAULT '',source_url TEXT);`);
});
beforeEach(async () => {
  await pg.exec('TRUNCATE user_profiles,courses,assignments; DROP TABLE IF EXISTS voice_call_deliveries');
  process.env.TELNYX_API_KEY = 'KEY_courseflow_test';
  process.env.TELNYX_ASSISTANT_ID = 'assistant-courseflow-test';
  process.env.TELNYX_FROM_NUMBER = '+15105550100';
});
after(async () => {
  for (const key of keys) { if (original[key] === undefined) delete process.env[key]; else process.env[key] = original[key]; }
  await pg.close();
});

test('Pacific call slots remain correct through daylight saving changes and avoid busy time', () => {
  const summer = chooseCallSlot(new Date('2026-09-19T03:00:00Z'), '20:30', []);
  assert.equal(summer?.toISOString(), '2026-09-19T03:30:00.000Z');
  const winter = chooseCallSlot(new Date('2026-12-19T04:00:00Z'), '20:30', []);
  assert.equal(winter?.toISOString(), '2026-12-19T04:30:00.000Z');
  const alternative = chooseCallSlot(new Date('2026-09-19T03:00:00Z'), '20:30', [
    { start: new Date('2026-09-19T03:20:00Z'), end: new Date('2026-09-19T03:45:00Z') },
  ]);
  assert.equal(alternative?.toISOString(), '2026-09-19T03:45:00.000Z');
  assert.equal(pacificDateKey(new Date('2026-09-19T02:00:00Z')), '2026-09-18');
});

test('nightly service schedules an opted-in user once with assignment context', async () => {
  await pg.exec(`INSERT INTO user_profiles VALUES ('u1','Alice',TRUE,'+15105550101','20:30','2026-09-18T00:00:00Z');
    INSERT INTO courses VALUES ('c1','u1','CS 61A');
    INSERT INTO assignments VALUES ('a1','u1','c1','Secret Project','2026-09-20T06:59:00Z','open',FALSE,'','https://example.com/private');`);
  const requests = [];
  const request = async (url, init) => {
    requests.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return Response.json({ scheduled_event_id: 'event-courseflow-test' }, { status: 201 });
  };
  const service = createVoiceReminderService(db, request, async () => []);
  const now = new Date('2026-09-18T19:00:00Z');
  assert.deepEqual(await service.send(now), { configured: true, sent: 1, failed: 0, skipped: 0 });
  assert.deepEqual(await service.send(now), { configured: true, sent: 0, failed: 0, skipped: 1 });
  assert.equal(requests.length, 1);
  assert.match(requests[0].url, /\/ai\/assistants\/assistant-courseflow-test\/scheduled_events$/);
  assert.equal(requests[0].body.telnyx_end_user_target, '+15105550101');
  assert.equal(requests[0].body.telnyx_agent_target, '+15105550100');
  assert.equal(requests[0].body.scheduled_at_fixed_datetime, '2026-09-19T03:30:00.000Z');
  assert.match(requests[0].body.dynamic_variables.assignments_json, /Secret Project/);
  assert.match(requests[0].body.dynamic_variables.opening_summary, /CS 61A Secret Project, due Saturday, Sep 19 at 11:59 PM/);
  assert.doesNotMatch(requests[0].body.dynamic_variables.assignments_json, /example\.com/);
  assert.match(requests[0].headers['idempotency-key'], /^courseflow-[a-f0-9]{32}$/);
});

test('numbers outside US and Canadian calling ranges are never dialed', async () => {
  await pg.exec(`INSERT INTO user_profiles VALUES ('u1','Alice',TRUE,'+18765550101','20:30','2026-09-18T00:00:00Z');
    INSERT INTO courses VALUES ('c1','u1','CS 61A');
    INSERT INTO assignments VALUES ('a1','u1','c1','Project 1','2026-09-20T06:59:00Z','open',FALSE,'',NULL);`);
  const request = async () => { throw new Error('Telnyx should not be called'); };
  const service = createVoiceReminderService(db, request, async () => []);
  assert.deepEqual(await service.send(new Date('2026-09-18T19:00:00Z')), { configured: true, sent: 0, failed: 0, skipped: 1 });
});

test('opening summary immediately names the nearest assignments and limits the spoken list', () => {
  const assignments = Array.from({ length: 4 }, (_, index) => ({
    userId: 'u1', courseCode: `CLASS ${index + 1}`, title: `Assignment ${index + 1}`,
    dueAt: `2026-09-${22 + index}T06:59:00Z`, dueDateOnly: false, dueNote: '', sourceUrl: null,
  }));
  const summary = openingAssignmentSummary(assignments, '2026-09-21');
  assert.match(summary, /CLASS 1 Assignment 1, due tonight at 11:59 PM/);
  assert.match(summary, /plus 1 more$/);
  assert.doesNotMatch(summary, /Assignment 4/);
});

test('nightly service stays inert when the free provider is not configured', async () => {
  delete process.env.TELNYX_API_KEY;
  const service = createVoiceReminderService(db, fetch, async () => []);
  assert.deepEqual(await service.send(new Date('2026-09-18T19:00:00Z')), { configured: false, sent: 0, failed: 0, skipped: 0 });
});
