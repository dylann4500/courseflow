import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { createEmailReminderService, reminderEmail } from '../lib/email-reminders.ts';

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
const originalEnv = { key: process.env.RESEND_API_KEY, from: process.env.REMINDER_FROM_EMAIL, url: process.env.APP_URL };

before(async () => {
  await pg.exec(`CREATE TABLE user_profiles (user_id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT,daily_reminder_enabled BOOLEAN NOT NULL DEFAULT TRUE);
    CREATE TABLE courses (id TEXT PRIMARY KEY,user_id TEXT NOT NULL,code TEXT NOT NULL);
    CREATE TABLE assignments (id TEXT PRIMARY KEY,user_id TEXT NOT NULL,course_id TEXT NOT NULL,title TEXT NOT NULL,due_at TEXT NOT NULL,status TEXT NOT NULL,due_date_only BOOLEAN NOT NULL DEFAULT FALSE,due_note TEXT NOT NULL DEFAULT '',source_url TEXT);`);
});
beforeEach(async () => {
  await pg.exec('TRUNCATE user_profiles,courses,assignments; DROP TABLE IF EXISTS email_reminder_deliveries');
  process.env.RESEND_API_KEY = 'test-key'; process.env.REMINDER_FROM_EMAIL = 'Courseflow <test@example.com>'; process.env.APP_URL = 'https://courseflow.example';
});
after(async () => {
  if (originalEnv.key === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = originalEnv.key;
  if (originalEnv.from === undefined) delete process.env.REMINDER_FROM_EMAIL; else process.env.REMINDER_FROM_EMAIL = originalEnv.from;
  if (originalEnv.url === undefined) delete process.env.APP_URL; else process.env.APP_URL = originalEnv.url;
  await pg.close();
});

test('email copy escapes assignment data and links to reminder settings', () => {
  const message = reminderEmail('A & B', [{ userId: 'u', title: '<Final>', courseCode: 'CS 61A', dueAt: '2026-09-15T19:00:00-07:00', dueDateOnly: false, dueNote: '', sourceUrl: 'https://example.com/?a=1&b=2' }], 'https://courseflow.example/settings');
  assert.equal(message.subject, '1 assignment due in the next 7 days');
  assert.match(message.html, /A &amp; B/); assert.match(message.html, /&lt;Final&gt;/);
  assert.match(message.text, /Manage daily emails: https:\/\/courseflow\.example\/settings/);
});

test('only plain HTTPS assignment links are emailed', () => {
  const row = { userId: 'u', title: 'Lab 1', courseCode: 'CS 61A', dueAt: '2026-09-15T19:00:00-07:00', dueDateOnly: false, dueNote: '' };
  const message = reminderEmail('Alex', [{ ...row, sourceUrl: 'javascript:alert(1)' }, { ...row, title: 'Lab 2', sourceUrl: 'http://example.com/lab2' }], 'https://courseflow.example/settings');
  assert.doesNotMatch(message.html, /javascript:|http:\/\/example/);
  assert.doesNotMatch(message.text, /javascript:|http:\/\/example/);
  assert.doesNotMatch(message.html, /Open assignment/);
});

test('daily service uses each enabled sign-in email and sends at most once per Pacific date', async () => {
  await pg.exec(`INSERT INTO user_profiles VALUES ('u1','Alice','alice@example.com',TRUE),('u2','Bob','bob@example.com',FALSE);
    INSERT INTO courses VALUES ('c1','u1','CS 61A'),('c2','u2','MATH 54');
    INSERT INTO assignments VALUES
      ('a1','u1','c1','Project','2026-09-17T23:59:00-07:00','open',FALSE,'','https://example.com/a1'),
      ('a2','u1','c1','Later','2026-09-30T23:59:00-07:00','open',FALSE,'',NULL),
      ('a3','u2','c2','Homework','2026-09-16T23:59:00-07:00','open',FALSE,'',NULL);`);
  const requests = [];
  const request = async (url, init) => { requests.push({ url, body: JSON.parse(init.body) }); return Response.json({ id: 'email-1' }); };
  const service = createEmailReminderService(db, request);
  const now = new Date('2026-09-14T15:00:00Z');
  assert.deepEqual(await service.send(now), { configured: true, sent: 1, failed: 0, skipped: 0 });
  assert.deepEqual(await service.send(now), { configured: true, sent: 0, failed: 0, skipped: 1 });
  assert.equal(requests.length, 1); assert.deepEqual(requests[0].body.to, ['alice@example.com']);
  assert.match(requests[0].body.text, /Project/); assert.doesNotMatch(requests[0].body.text, /Later|Homework/);
});

test('missing email configuration is a safe no-op', async () => {
  delete process.env.RESEND_API_KEY;
  assert.deepEqual(await createEmailReminderService(db).send(new Date()), { configured: false, sent: 0, failed: 0, skipped: 0 });
});
