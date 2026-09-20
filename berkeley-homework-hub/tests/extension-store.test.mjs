import test, { before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { createExtensionService, validateExtensionImport } from '../lib/extension-store.ts';

const pg = new PGlite();
class Query {
  constructor(sql) { let index = 0; this.sql = sql.replace(/\?/g, () => `$${++index}`).replace(/\bAS\s+([a-z][a-z0-9]*[A-Z][a-zA-Z0-9]*)\b/g, 'AS "$1"'); this.params = []; }
  bind(...params) { this.params = params; return this; }
  async rows(conn = pg) { return (await conn.query(this.sql, this.params)).rows; }
  async first() { return (await this.rows())[0] ?? null; }
  async all() { return { results: await this.rows() }; }
  async run() { await this.rows(); return { success: true }; }
}
const db = {
  prepare: sql => new Query(sql),
  batch: async queries => { const results = []; for (const query of queries) results.push(await query.rows()); return results; },
  transaction: queries => pg.transaction(async tx => { const results = []; for (const query of queries) results.push(await query.rows(tx)); return results; }),
};
const service = createExtensionService(db);
const payload = () => ({
  provider: 'gradescope',
  course: { externalId: '12345', code: 'CS 70', name: 'Discrete Mathematics and Probability Theory', term: 'Fall 2026', sourceUrl: 'https://www.gradescope.com/courses/12345' },
  assignments: [
    { externalId: '701', title: 'Homework 1', kind: 'Homework', dueAt: '2026-09-03T23:59:00-07:00', sourceUrl: 'https://www.gradescope.com/courses/12345/assignments/701' },
    { externalId: '702', title: 'Homework 2', kind: 'Homework', dueAt: '2026-09-10T23:59:00-07:00', sourceUrl: 'https://www.gradescope.com/courses/12345/assignments/702' },
  ],
});

before(async () => {
  await pg.exec(`CREATE TABLE courses (
    id TEXT PRIMARY KEY,user_id TEXT NOT NULL,code TEXT NOT NULL,name TEXT NOT NULL,source_type TEXT NOT NULL,source_url TEXT NOT NULL,
    instructor TEXT NOT NULL,platform TEXT NOT NULL,term TEXT NOT NULL,accent TEXT NOT NULL,sync_status TEXT NOT NULL,last_synced_at TEXT,created_at TEXT NOT NULL,
    UNIQUE(user_id,code)
  ); CREATE TABLE assignments (
    id TEXT PRIMARY KEY,user_id TEXT NOT NULL,course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,title TEXT NOT NULL,kind TEXT NOT NULL,
    due_at TEXT NOT NULL,status TEXT NOT NULL,source_url TEXT,updated_at TEXT NOT NULL,due_date_only BOOLEAN NOT NULL DEFAULT FALSE,due_note TEXT NOT NULL DEFAULT ''
  );`);
  await service.status('setup');
});
beforeEach(async () => { await pg.exec('TRUNCATE assignments,courses,extension_assignments,extension_courses,extension_tokens CASCADE'); });
after(async () => pg.close());

test('connection keys are stored as hashes, authenticate one user, and can be revoked', async () => {
  const created = await service.createToken('alice', 'Personal Chrome');
  assert.match(created.token, /^cfext_/);
  const saved = (await pg.query('SELECT * FROM extension_tokens')).rows[0];
  assert.equal(JSON.stringify(saved).includes(created.token), false);
  assert.equal(await service.authenticate(created.token), 'alice');
  assert.ok((await service.status('alice')).tokens[0].lastUsedAt);
  await service.revoke('alice', created.id);
  await assert.rejects(service.authenticate(created.token), /revoked/);
});

test('a Gradescope import replaces a pending source and reconciles changed deadlines without duplicates', async () => {
  await pg.query(`INSERT INTO courses VALUES ('course-70','alice','CS 70','Discrete Math','cs70_fa26','https://www.eecs70.org/','Hug','Gradescope + Ed','Fall 2026','purple','pending',NULL,'now')`);
  await pg.query(`INSERT INTO assignments VALUES ('legacy','alice','course-70','Guessed homework','Homework','2026-09-01T00:00:00Z','complete','https://www.eecs70.org/','now',FALSE,'')`);
  assert.equal((await service.importCourse('alice', payload())).imported, 2);
  const course = (await pg.query("SELECT * FROM courses WHERE user_id='alice'")).rows[0];
  assert.equal(course.id, 'course-70'); assert.equal(course.source_type, 'browser_extension');
  assert.equal((await pg.query("SELECT * FROM assignments WHERE user_id='alice'")).rows.length, 2);
  const changed = payload(); changed.assignments[0].dueAt = '2026-09-05T23:59:00-07:00'; changed.assignments.pop();
  const original = (await pg.query("SELECT id FROM assignments WHERE title='Homework 1'")).rows[0].id;
  await pg.query('UPDATE assignments SET status=$1 WHERE id=$2', ['complete', original]);
  await service.importCourse('alice', changed);
  const rows = (await pg.query("SELECT * FROM assignments WHERE user_id='alice'")).rows;
  assert.equal(rows.length, 1); assert.equal(rows[0].id, original); assert.equal(rows[0].status, 'complete');
  assert.equal(new Date(rows[0].due_at).toISOString(), '2026-09-06T06:59:00.000Z');
});

test('students are isolated and bCourses is never silently replaced', async () => {
  await service.importCourse('alice', payload()); await service.importCourse('bob', payload());
  const alice = (await pg.query("SELECT id FROM assignments WHERE user_id='alice'")).rows.map(row => row.id);
  const bob = (await pg.query("SELECT id FROM assignments WHERE user_id='bob'")).rows.map(row => row.id);
  assert.ok(bob.every(id => !alice.includes(id)));
  await pg.query("UPDATE courses SET source_type='bcourses' WHERE user_id='alice'");
  await assert.rejects(service.importCourse('alice', payload()), /uses bCourses/);
  assert.equal((await pg.query("SELECT COUNT(*)::int AS count FROM assignments WHERE user_id='alice'")).rows[0].count, 2);
});

test('Gradescope cannot disable a reliable public course-site sync', async () => {
  await pg.query(`INSERT INTO courses VALUES ('course-61a','alice','CS 61A','SICP','cs61a','https://cs61a.org/fa26/','DeNero','Pensieve + OK','Fall 2026','blue','verified',NULL,'now')`);
  const input = payload();
  input.course.code = 'COMPSCI 61A';
  input.course.name = 'SICP';
  await assert.rejects(service.importCourse('alice', input), /automatic public course-site sync/);
  const course = (await pg.query("SELECT source_type FROM courses WHERE id='course-61a'")).rows[0];
  assert.equal(course.source_type, 'cs61a');
  assert.equal((await pg.query('SELECT COUNT(*)::int AS count FROM assignments')).rows[0].count, 0);
});

test('imports cannot grow an account past the class limit', async () => {
  for (let index = 0; index < 20; index++) {
    await pg.query(`INSERT INTO courses VALUES ($1,'alice',$2,'Course','custom','https://example.edu/','','','Fall 2026','blue','ready',NULL,'now')`, [`course-${index}`, `TEST ${index}`]);
  }
  await assert.rejects(service.importCourse('alice', payload()), /up to 20 classes/);
  assert.equal((await pg.query("SELECT COUNT(*)::int AS count FROM courses WHERE user_id='alice'")).rows[0].count, 20);
});

test('validation rejects other providers, deceptive hosts, duplicates, and dates outside Fall 2026', () => {
  for (const change of [
    value => { value.provider = 'ed'; },
    value => { value.course.sourceUrl = 'https://www.gradescope.com.evil.test/courses/12345'; },
    value => { value.assignments[1].externalId = value.assignments[0].externalId; },
    value => { value.assignments[0].dueAt = '2027-09-01T00:00:00Z'; },
  ]) {
    const value = payload(); change(value); assert.throws(() => validateExtensionImport(value));
  }
});
