import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { createBcoursesService } from '../lib/bcourses-store.ts';
import { BcoursesError, bcoursesAssignmentId } from '../lib/bcourses-feed.ts';
import { buildGoogleDeadlineEvent, syncGoogleDeadlineEvents } from '../lib/google-calendar-events.ts';
import { COURSE_CATALOG } from '../lib/course-catalog.ts';
import { prefersBcourses } from '../lib/source-priority.ts';

const pg = new PGlite();
const url = 'https://bcourses.berkeley.edu/feeds/calendars/user_abcdefghijklmnopqrstuvwxyz123456.ics';
const secret = 'test-key-not-a-real-production-secret-123456789';
// Same parameter conversion as the Neon adapter; all actual SQL runs in Postgres.
class Query {
  constructor(sql) { let i = 0; this.sql = sql.replace(/\?/g, () => `$${++i}`).replace(/\bAS\s+([a-z][a-z0-9]*[A-Z][a-zA-Z0-9]*)\b/g, 'AS "$1"'); this.params = []; }
  bind(...params) { this.params = params; return this; }
  async rows(conn = pg) { return (await conn.query(this.sql, this.params)).rows; }
  async all() { return { results: await this.rows() }; }
  async first() { return (await this.rows())[0] ?? null; }
  async run() { await this.rows(); return { success: true }; }
}
const db = { prepare: sql => new Query(sql), transaction: queries => pg.transaction(async tx => {
  const results = []; for (const query of queries) results.push(await query.rows(tx)); return results;
}) };
let feed;
let failed;
const service = createBcoursesService(db, secret, async () => {
  if (failed) throw new BcoursesError('Feed unavailable.');
  return structuredClone(feed);
});
const future = days => new Date(Date.now() + days * 86400000).toISOString();
const makeFeed = () => ({ courses: [
  { key: '42', code: 'MELC R1B', name: 'MELC R1B LEC 001 Fa26', sourceUrl: 'https://bcourses.berkeley.edu/courses/42', assignmentCount: 2 },
  { key: '43', code: 'HISTORY 7A', name: 'HISTORY 7A Fall 2026', sourceUrl: 'https://bcourses.berkeley.edu/courses/43', assignmentCount: 1 },
], assignments: [
  { uid: 'event-assignment-1', courseKey: '42', title: 'Essay 1', kind: 'Assignment', dueAt: future(2), dueDateOnly: false, sourceUrl: 'https://bcourses.berkeley.edu/courses/42/assignments/1' },
  { uid: 'event-assignment-2', courseKey: '42', title: 'Essay 2', kind: 'Assignment', dueAt: future(3), dueDateOnly: false, sourceUrl: 'https://bcourses.berkeley.edu/courses/42/assignments/2' },
  { uid: 'event-assignment-3', courseKey: '43', title: 'Reading 1', kind: 'Assignment', dueAt: future(4), dueDateOnly: false, sourceUrl: 'https://bcourses.berkeley.edu/courses/43/assignments/3' },
], cancelled: [], skipped: 0, ignoredEvents: 0, truncated: false });
const records = async user => (await pg.query('SELECT * FROM assignments WHERE user_id = $1 ORDER BY title', [user])).rows;

before(async () => {
  await pg.exec(`CREATE TABLE courses (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL,
    source_type TEXT NOT NULL, source_url TEXT NOT NULL, instructor TEXT NOT NULL,
    platform TEXT NOT NULL, term TEXT NOT NULL, accent TEXT NOT NULL, sync_status TEXT NOT NULL,
    last_synced_at TEXT, created_at TEXT NOT NULL, UNIQUE(user_id,code)
  ); CREATE TABLE assignments (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    title TEXT NOT NULL, kind TEXT NOT NULL, due_at TEXT NOT NULL, status TEXT NOT NULL,
    source_url TEXT, updated_at TEXT NOT NULL, due_date_only BOOLEAN NOT NULL DEFAULT FALSE, due_note TEXT NOT NULL DEFAULT ''
  );`);
  await service.status('init');
});
beforeEach(async () => { await pg.exec('TRUNCATE assignments,courses,bcourses_connections CASCADE'); feed = makeFeed(); failed = false; });
after(async () => { await pg.close(); });

test('preview is read-only; saving imports only opted-in courses and never exposes the feed secret', async () => {
  const preview = await service.preview('alice', url);
  assert.equal(preview.courses.length, 2);
  assert.equal((await pg.query('SELECT * FROM bcourses_connections')).rows.length, 0);
  const result = await service.save('alice', ['42'], url);
  assert.equal(result.imported, 2);
  assert.equal((await records('alice')).length, 2);
  const state = await service.status('alice');
  assert.equal(state.courses.find(c => c.key === '42').selected, true);
  assert.equal(state.courses.find(c => c.key === '43').selected, false);
  assert.equal(JSON.stringify(state).includes(url), false);
  const raw = (await pg.query('SELECT * FROM bcourses_connections')).rows[0];
  assert.equal(JSON.stringify(raw).includes(url), false);
  assert.equal(raw.snapshot.includes('Essay 1'), false);
});

test('two students have isolated imports and independent completion state', async () => {
  await service.save('alice', ['42'], url); await service.save('bob', ['42'], url);
  const aliceIds = new Set((await records('alice')).map(row => row.id));
  assert.ok((await records('bob')).every(row => !aliceIds.has(row.id)));
  await service.disconnect('alice');
  assert.equal((await records('alice')).length, 0);
  assert.equal((await records('bob')).length, 2);
  assert.equal((await service.status('bob')).connected, true);
});

test('repeat sync updates title and deadline in place and preserves completion marks', async () => {
  await service.save('alice', ['42'], url);
  const id = bcoursesAssignmentId('alice', '42', 'event-assignment-1');
  await pg.query("UPDATE assignments SET status='complete' WHERE id=$1", [id]);
  feed.assignments[0].title = 'Revised Essay'; feed.assignments[0].dueAt = future(10);
  await service.sync('alice'); await service.sync('alice');
  const rows = await records('alice'); assert.equal(rows.length, 2);
  const updated = rows.find(row => row.id === id);
  assert.equal(updated.title, 'Revised Essay'); assert.equal(updated.status, 'complete');
  assert.equal(updated.due_at, feed.assignments[0].dueAt);
});

test('failed reads preserve assignments and expose an actionable status', async () => {
  await service.save('alice', ['42'], url); const before = await records('alice');
  failed = true; await assert.rejects(service.sync('alice'), /unavailable/);
  assert.deepEqual(await records('alice'), before);
  assert.match((await service.status('alice')).lastError, /unavailable/);
  failed = false; await service.sync('alice'); assert.equal((await service.status('alice')).lastError, null);
});

test('a newly published assignment with a reused title does not inherit completion', async () => {
  await service.save('alice', ['42'], url);
  await pg.query("UPDATE assignments SET status='complete' WHERE user_id='alice'");
  feed.assignments.push({ ...feed.assignments[0], uid: 'event-assignment-new', dueAt: future(12) });
  await service.sync('alice');
  const newId = bcoursesAssignmentId('alice', '42', 'event-assignment-new');
  assert.equal((await records('alice')).find(row => row.id === newId).status, 'open');
});

test('empty feed or missing course retains saved work and keeps selection manageable', async () => {
  await service.save('alice', ['42'], url);
  feed.assignments = []; feed.courses = [];
  await service.sync('alice'); assert.equal((await records('alice')).length, 2);
  const state = await service.status('alice');
  assert.equal(state.courses[0].key, '42'); assert.equal(state.courses[0].selected, true);
  await service.save('alice', [], undefined); assert.equal((await records('alice')).length, 0);
});

test('complete feeds reconcile removed future work but never erase history outside the feed window', async () => {
  await service.save('alice', ['42'], url);
  const old = bcoursesAssignmentId('alice', '42', 'event-assignment-2');
  await pg.query('UPDATE assignments SET due_at=$1 WHERE id=$2', [new Date(Date.now() - 40 * 86400000).toISOString(), old]);
  feed.assignments = feed.assignments.filter(a => a.uid !== 'event-assignment-2');
  await service.sync('alice'); assert.equal((await records('alice')).length, 2);
  await pg.query('UPDATE assignments SET due_at=$1 WHERE id=$2', [future(4), old]);
  await service.sync('alice'); assert.equal((await records('alice')).length, 1);
});

test('truncation and malformed entries suppress inferred deletions, explicit cancellations still apply', async () => {
  await service.save('alice', ['42'], url);
  feed.assignments = feed.assignments.filter(a => a.uid !== 'event-assignment-2'); feed.truncated = true;
  await service.sync('alice'); assert.equal((await records('alice')).length, 2);
  feed.truncated = false; feed.skipped = 1;
  await service.sync('alice'); assert.equal((await records('alice')).length, 2);
  feed.cancelled = [{ uid: 'event-assignment-2', courseKey: '42' }];
  await service.sync('alice'); assert.equal((await records('alice')).length, 1);
});

test('course selection changes remove only imported courses; re-sync does not re-add them', async () => {
  await service.save('alice', ['42', '43'], url);
  await service.save('alice', ['43']); await service.sync('alice');
  assert.equal((await records('alice')).length, 1);
  assert.equal((await records('alice'))[0].title, 'Reading 1');
});

test('invalid selections and duplicate public sources are rejected without partial writes', async () => {
  await service.save('alice', ['42'], url);
  await assert.rejects(service.save('alice', ['999']), /no longer/);
  await assert.rejects(service.save('alice', ['42', '42']), /valid courses/);
  await pg.query("UPDATE courses SET source_type='custom' WHERE user_id='alice'");
  await assert.rejects(service.save('alice', ['42']), /already connected/);
  assert.equal((await records('alice')).length, 2);
});

test('an injected persistence failure rolls back connection and assignment changes together', async () => {
  await service.save('alice', ['42'], url); const before = await records('alice');
  const badDb = { ...db, transaction: queries => pg.transaction(async tx => {
    for (const query of queries.slice(0, 3)) await query.rows(tx);
    throw new Error('simulated write failure');
  }) };
  const broken = createBcoursesService(badDb, secret, async () => makeFeed());
  await assert.rejects(broken.save('alice', ['43']), /simulated/);
  assert.deepEqual(await records('alice'), before);
  assert.equal((await service.status('alice')).courses.find(c => c.key === '42').selected, true);
});

test('a Fall 2026 bCourses import replaces an unverified preset in place without duplicate assignments', async () => {
  await service.save('alice', ['42'], url);
  const preset = COURSE_CATALOG.find(course => course.sourceType === 'melcr1b_001_reference');
  const courseId = (await pg.query("SELECT id FROM courses WHERE user_id='alice'")).rows[0].id;
  await pg.query("UPDATE courses SET source_type=$1,source_url=$2,sync_status='reference' WHERE id=$3", [preset.sourceType, preset.sourceUrl, courseId]);
  await pg.query("UPDATE assignments SET id='legacy-'||id,status='complete' WHERE user_id='alice'");
  const result = await service.save('alice', ['42']);
  assert.equal(result.replacedCourses, 1);
  const courses = (await pg.query("SELECT * FROM courses WHERE user_id='alice'")).rows;
  assert.equal(courses.length, 1); assert.equal(courses[0].id, courseId);
  assert.equal(courses[0].source_type, 'bcourses');
  const rows = await records('alice');
  assert.equal(rows.length, 2);
  assert.ok(rows.every(row => row.status === 'complete' && !row.id.startsWith('legacy-')));
  await service.sync('alice'); assert.equal((await records('alice')).length, 2);
});

test('a verified external STEM course requires explicit confirmation before bCourses replaces it', async () => {
  feed.courses[0].code = 'CS 61A'; feed.courses[0].name = 'CS 61A Fall 2026';
  await service.save('alice', ['42'], url);
  const preset = COURSE_CATALOG.find(course => course.sourceType === 'cs61a');
  await pg.query("UPDATE courses SET source_type=$1,source_url=$2,sync_status='verified' WHERE user_id='alice'", [preset.sourceType, preset.sourceUrl]);
  await assert.rejects(service.save('alice', ['42']), /Confirm the switch/);
  assert.equal((await pg.query("SELECT source_type FROM courses WHERE user_id='alice'")).rows[0].source_type, 'cs61a');
  assert.equal((await service.save('alice', ['42'], undefined, ['42'])).replacedCourses, 1);
  assert.equal((await pg.query("SELECT source_type FROM courses WHERE user_id='alice'")).rows[0].source_type, 'bcourses');
});

test('automatic priority requires a matching semester and never replaces verified/custom sources', () => {
  const reference = { sourceType: 'melcr1b_001_reference', syncStatus: 'reference' };
  for (const label of ['MELC R1B Fall 2026', 'MELC R1B Fa26', 'MELC R1B 2026-Fall']) assert.equal(prefersBcourses(reference, label), true);
  for (const label of ['MELC R1B Fall 2025', 'MELC R1B Spring 2026', 'MELC R1B']) assert.equal(prefersBcourses(reference, label), false);
  assert.equal(prefersBcourses({ ...reference, syncStatus: 'verified' }, 'Fall 2026'), false);
  assert.equal(prefersBcourses({ sourceType: 'cs61a', syncStatus: 'needs_attention' }, 'Fall 2026'), false);
  assert.equal(prefersBcourses({ sourceType: 'custom', syncStatus: 'pending' }, 'Fall 2026'), false);
});

test('an older-semester feed cannot silently replace a reference preset', async () => {
  await service.save('alice', ['42'], url);
  await pg.query("UPDATE courses SET source_type='melcr1b_001_reference',sync_status='reference' WHERE user_id='alice'");
  feed.courses[0].name = 'MELC R1B Fa25';
  await assert.rejects(service.save('alice', ['42']), /Confirm the switch/);
  assert.equal((await records('alice')).length, 2);
});

test('multiple sections of the same class cannot be saved or replace a preset twice', async () => {
  feed.courses[1].code = feed.courses[0].code;
  await assert.rejects(service.save('alice', ['42', '43'], url), /one section/);
  assert.equal((await records('alice')).length, 0);
  assert.equal((await service.status('alice')).connected, false);
});

test('a slow in-flight sync cannot resurrect a disconnected feed', async () => {
  await service.save('alice', ['42'], url);
  let release; let started;
  const entered = new Promise(resolve => { started = resolve; });
  const delayed = createBcoursesService(db, secret, () => { started(); return new Promise(resolve => { release = resolve; }); });
  const sync = delayed.sync('alice'); await entered;
  await service.disconnect('alice'); release(makeFeed());
  await assert.rejects(sync, /connection changed/);
  assert.equal((await service.status('alice')).connected, false);
  assert.equal((await records('alice')).length, 0);
});

test('Google projection creates all-day deadlines, updates without duplicates, then removes only managed imports', async () => {
  await service.save('alice', ['42'], url);
  const calendar = new Map();
  const write = async (path, { method, body }) => { if (method === 'DELETE') calendar.delete(path.split('/').at(-1)); else { const event = JSON.parse(body); calendar.set(event.id, event); } };
  const project = async () => (await records('alice')).map(row => ({ id: row.id, title: row.title, courseCode: 'MELC R1B', kind: row.kind, dueAt: row.due_at, dueDateOnly: row.due_date_only, sourceUrl: row.source_url, status: row.status }));
  await syncGoogleDeadlineEvents(await project(), [...calendar.values()], write); assert.equal(calendar.size, 2);
  assert.ok([...calendar.values()].every(event => event.start.date && !event.start.dateTime));
  const id = (await buildGoogleDeadlineEvent((await project())[0])).id;
  feed.assignments[0].dueAt = future(8); await service.sync('alice');
  await syncGoogleDeadlineEvents(await project(), [...calendar.values()], write); assert.equal(calendar.size, 2); assert.ok(calendar.has(id));
  await service.disconnect('alice'); await syncGoogleDeadlineEvents(await project(), [...calendar.values()], write); assert.equal(calendar.size, 0);
});
