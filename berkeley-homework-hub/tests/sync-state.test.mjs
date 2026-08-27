import test, { before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { createSyncState, validCronAuthorization } from '../lib/sync-state.ts';
import { findSyncChanges, snapshotOf } from '../lib/sync-changes.ts';
import { reconcilePublicAssignments } from '../lib/public-assignments.ts';

const pg = new PGlite();
class Query {
  constructor(sql) { let index = 0; this.sql = sql.replace(/\?/g, () => `$${++index}`).replace(/\bAS\s+([a-z][a-z0-9]*[A-Z][a-zA-Z0-9]*)\b/g, 'AS "$1"'); this.params = []; }
  bind(...params) { this.params = params; return this; }
  async rows(conn = pg) { return (await conn.query(this.sql, this.params)).rows; }
  async first() { return (await this.rows())[0] ?? null; }
  async all() { return { results: await this.rows() }; }
  async run() { await this.rows(); return { success: true }; }
}
const db = { prepare: sql => new Query(sql), batch: async queries => { const result = []; for (const q of queries) result.push(await q.rows()); return result; }, transaction: queries => pg.transaction(async tx => { const result = []; for (const q of queries) result.push(await q.rows(tx)); return result; }) };
const state = createSyncState(db);
const data = () => ({ courses: [{ id: 'course-a', code: 'CS 70', sourceType: 'cs70_fa26', syncStatus: 'pending' }], assignments: [{ id: 'a', courseId: 'course-a', title: 'Homework 1', dueAt: '2026-09-02T23:59:00-07:00', status: 'open' }], updates: 0, lastSyncedAt: null });
before(async () => {
  await pg.exec(`CREATE TABLE courses (id TEXT PRIMARY KEY,user_id TEXT NOT NULL,source_type TEXT,source_url TEXT);
    CREATE TABLE assignments (id TEXT PRIMARY KEY,user_id TEXT NOT NULL,course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      title TEXT NOT NULL,kind TEXT NOT NULL,due_at TEXT NOT NULL,status TEXT NOT NULL,source_url TEXT,updated_at TEXT NOT NULL,due_date_only BOOLEAN NOT NULL,due_note TEXT NOT NULL);`);
  await state.ensure();
});
beforeEach(async () => { await pg.exec('TRUNCATE courses,assignments,sync_jobs,sync_notifications,sync_observations CASCADE'); });
after(async () => { await pg.close(); });

test('cron auth fails closed for missing, short, malformed and wrong credentials', () => {
  const secret = 'a'.repeat(64);
  assert.equal(validCronAuthorization(`Bearer ${secret}`, secret), true);
  for (const [header, value] of [[null, secret], [`Bearer ${secret}`, undefined], ['Bearer short', 'short'], [`Bearer ${'b'.repeat(64)}`, secret], [secret, secret]]) assert.equal(validCronAuthorization(header, value), false);
});

test('automatic checks throttle across tabs; manual checks can refresh again', async () => {
  await state.initialize('alice', data()); await state.enqueue('alice', true);
  const lease = await state.claim('alice'); assert.ok(lease);
  assert.equal(await state.claim('alice'), null);
  await state.finish(lease, data(), 'not_connected');
  await state.enqueue('alice', true); assert.equal(await state.claim('alice'), null);
  await state.enqueue('alice', false); assert.ok(await state.claim('alice'));
});

test('scheduled dispatch includes every persisted account, excludes previews, and avoids duplicate fresh runs', async () => {
  await pg.query("INSERT INTO courses (id,user_id) VALUES ('a','alice'),('b','bob'),('c','alice')");
  await state.enqueueAll(); assert.equal(await state.pendingCount(), 2);
  const first = await state.claim(); const second = await state.claim();
  assert.notEqual(first.userId, second.userId); assert.equal(await state.claim(), null);
  await state.finish(first, data(), 'not_connected'); await state.finish(second, data(), 'not_connected');
  await state.enqueueAll(); assert.equal(await state.pendingCount(), 0);
});

test('an expired lease is reclaimable and its old worker cannot finish the newer job', async () => {
  await state.initialize('alice', data()); await state.enqueue('alice'); const stale = await state.claim('alice');
  await pg.query("UPDATE sync_jobs SET lease_until=NOW()-INTERVAL '1 second'");
  const current = await state.claim('alice'); assert.notEqual(stale.token, current.token);
  await assert.rejects(state.finish(stale, data(), 'synced'), /expired/);
  assert.equal((await state.view('alice')).syncInfo.running, true);
  await state.finish(current, data(), 'synced'); assert.equal(await state.pendingCount(), 0);
});

test('failed jobs retain their queue entry with a retry delay and safe message', async () => {
  await state.enqueue('alice'); const lease = await state.claim('alice'); await state.fail(lease);
  assert.equal(await state.pendingCount(), 1); assert.equal(await state.claim('alice'), null);
  assert.match((await state.view('alice')).syncInfo.lastError, /interrupted/);
  await pg.query("UPDATE sync_jobs SET retry_at=NOW()-INTERVAL '1 second'"); assert.ok(await state.claim('alice'));
});

test('deadline changes and pending-to-published alerts persist until explicitly read by their owner', async () => {
  await state.initialize('alice', data()); await state.enqueue('alice');
  const next = data(); next.assignments[0].dueAt = '2026-09-04T23:59:00-07:00'; next.courses[0].syncStatus = 'verified';
  await state.finish(await state.claim('alice'), next, 'synced');
  const view = await state.view('alice'); assert.equal(view.updates, 2);
  assert.match(view.notifications.find(n => n.kind === 'deadline_changed').message, /Sep 2, 2026.*→.*Sep 4, 2026/);
  await state.dismiss('bob', view.notifications.map(n => n.id)); assert.equal((await state.view('alice')).updates, 2);
  await state.dismiss('alice', view.notifications.map(n => n.id)); assert.equal((await state.view('alice')).updates, 0);
  await state.enqueue('alice'); await state.finish(await state.claim('alice'), next, 'synced'); assert.equal((await state.view('alice')).updates, 0);
});

test('committed changes from an interrupted run are still detected on retry', async () => {
  await state.initialize('alice', data()); await state.enqueue('alice'); const first = await state.claim('alice'); await state.fail(first);
  const next = data(); next.assignments[0].dueAt = '2026-09-05T23:59:00-07:00';
  await state.enqueue('alice'); await state.finish(await state.claim('alice'), next, 'synced');
  assert.equal((await state.view('alice')).updates, 1);
});

test('snapshot, alerts and job completion roll back together on write failure', async () => {
  await state.initialize('alice', data()); await state.enqueue('alice'); const lease = await state.claim('alice');
  const next = data(); next.assignments[0].dueAt = '2026-09-05T23:59:00-07:00';
  const broken = createSyncState({ ...db, transaction: queries => pg.transaction(async tx => { for (const q of queries.slice(0, 3)) await q.rows(tx); throw new Error('injected failure'); }) });
  await assert.rejects(broken.finish(lease, next, 'synced'), /injected/);
  assert.equal((await state.view('alice')).updates, 0); assert.equal(await state.pendingCount(), 1);
  await state.finish(lease, next, 'synced'); assert.equal((await state.view('alice')).updates, 1);
});

test('semantic diff ignores completion marks and equivalent timezone formats', () => {
  const before = snapshotOf(data()); const next = data(); next.assignments[0].status = 'complete'; next.assignments[0].dueAt = '2026-09-03T06:59:00Z';
  assert.deepEqual(findSyncChanges(before, snapshotOf(next)), []);
});

test('source switches get one clear notice, not a misleading mass deletion alert', () => {
  const before = snapshotOf(data()); const next = data(); next.courses[0].sourceType = 'bcourses'; next.assignments = [];
  assert.deepEqual(findSyncChanges(before, snapshotOf(next)).map(n => n.kind), ['source_changed']);
});

test('new work, removals, renamed work and Google failure are detected without repeated unchanged alerts', () => {
  const before = snapshotOf(data()); const next = data(); next.assignments = [{ ...next.assignments[0], id: 'new', title: 'New work' }];
  const notices = findSyncChanges(before, snapshotOf(next, 'failed'));
  assert.deepEqual(notices.map(n => n.kind), ['assignments_added', 'assignments_removed', 'calendar_error']);
  assert.deepEqual(findSyncChanges(snapshotOf(next, 'failed'), snapshotOf(next, 'failed')), []);
  next.assignments[0].id = 'a'; assert.equal(findSyncChanges(before, snapshotOf(next))[0].kind, 'assignment_changed');
});

test('a stale public scraper cannot overwrite a bCourses takeover or resurrect removed courses', async () => {
  await pg.query("INSERT INTO courses VALUES ('a','alice','bcourses','https://bcourses.berkeley.edu/courses/42')");
  const item = { title: 'Old website homework', kind: 'Homework', dueAt: '2026-09-03T23:59:00-07:00', sourceUrl: 'https://course.test/' };
  await reconcilePublicAssignments(db, 'alice', 'a', [item], { sourceType: 'public', sourceUrl: item.sourceUrl });
  assert.equal((await pg.query('SELECT * FROM assignments')).rows.length, 0);
  await pg.query("DELETE FROM courses WHERE id='a'");
  await reconcilePublicAssignments(db, 'alice', 'a', [item], { sourceType: 'public', sourceUrl: item.sourceUrl });
  assert.equal((await pg.query('SELECT * FROM assignments')).rows.length, 0);
});

test('public sync preserves completion, legacy IDs, and rejects empty data without deleting work', async () => {
  await pg.query("INSERT INTO courses VALUES ('a','alice','public','https://course.test/')");
  const item = { title: 'Homework 1', kind: 'Homework', dueAt: '2026-09-03T23:59:00-07:00', sourceUrl: 'https://course.test/' };
  await reconcilePublicAssignments(db, 'alice', 'a', [item]);
  const row = (await pg.query('SELECT * FROM assignments')).rows[0];
  await pg.query("UPDATE assignments SET status='complete'");
  await reconcilePublicAssignments(db, 'alice', 'a', [{ ...item, dueAt: '2026-09-05T23:59:00-07:00' }]);
  const updated = (await pg.query('SELECT * FROM assignments')).rows[0]; assert.equal(updated.status, 'complete'); assert.equal(updated.id, row.id);
  await assert.rejects(reconcilePublicAssignments(db, 'alice', 'a', [])); assert.equal((await pg.query('SELECT * FROM assignments')).rows.length, 1);
});
