import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { buildGoogleDeadlineEvent, syncGoogleDeadlineEvents } from '../lib/google-calendar-events.ts';
import { googleEventBusyPeriods } from '../lib/google-calendar-busy.ts';

const assignment = Object.freeze({
  id: 'seed-google-student-cs61a-homework-1-functions',
  courseCode: 'CS 61A',
  title: 'Homework 1: Functions',
  kind: 'Homework',
  dueAt: '2026-09-03T23:59:00-07:00',
  sourceUrl: 'https://cs61a.org/fa26/',
  status: 'open',
});

test('voice availability ignores Courseflow events but blocks unrelated opaque events', () => {
  const windowStart = new Date('2026-09-19T03:00:00Z');
  const windowEnd = new Date('2026-09-19T04:15:00Z');
  const courseflow = {
    start: { date: '2026-09-18' }, end: { date: '2026-09-19' },
    extendedProperties: { private: { courseflow: '1' } },
  };
  assert.deepEqual(googleEventBusyPeriods(courseflow, windowStart, windowEnd), []);
  assert.deepEqual(googleEventBusyPeriods({ start: { date: '2026-09-18' }, end: { date: '2026-09-19' } }, windowStart, windowEnd), [
    { start: windowStart, end: windowEnd },
  ]);
  assert.deepEqual(googleEventBusyPeriods({
    start: { dateTime: '2026-09-19T03:20:00Z' }, end: { dateTime: '2026-09-19T03:50:00Z' },
  }, windowStart, windowEnd), [{ start: new Date('2026-09-19T03:20:00Z'), end: new Date('2026-09-19T03:50:00Z') }]);
  assert.deepEqual(googleEventBusyPeriods({
    transparency: 'transparent', start: { dateTime: '2026-09-19T03:20:00Z' }, end: { dateTime: '2026-09-19T03:50:00Z' },
  }, windowStart, windowEnd), []);
});

test('11:59 PM deadlines become one all-day entry without changing the stored deadline', async () => {
  const before = { ...assignment };
  const event = await buildGoogleDeadlineEvent(assignment);
  assert.deepEqual(event.start, { date: '2026-09-03' });
  assert.deepEqual(event.end, { date: '2026-09-04' });
  assert.equal(event.summary, 'Due: CS 61A · Homework 1: Functions');
  assert.match(event.description, /September 3, 2026 at 11:59 PM Pacific/);
  assert.ok(event.description.includes(assignment.dueAt));
  assert.ok(event.description.includes(assignment.sourceUrl));
  assert.equal(event.transparency, 'transparent');
  assert.deepEqual(event.reminders, { useDefault: true });
  assert.deepEqual(assignment, before);
});

test('UTC timestamps use the Berkeley date, not the UTC day', async () => {
  const event = await buildGoogleDeadlineEvent({ ...assignment, dueAt: '2026-09-04T06:59:00Z' });
  assert.deepEqual(event.start, { date: '2026-09-03' });
  assert.deepEqual(event.end, { date: '2026-09-04' });
  assert.match(event.description, /11:59 PM Pacific/);
});

test('earlier deadlines retain their time in the title as well as the description', async () => {
  const event = await buildGoogleDeadlineEvent({ ...assignment, dueAt: '2026-09-04T00:00:00Z' });
  assert.equal(event.summary, 'Due 5:00 PM PT: CS 61A · Homework 1: Functions');
  assert.deepEqual(event.start, { date: '2026-09-03' });
  assert.match(event.description, /September 3, 2026 at 5:00 PM Pacific/);
});

for (const [label, dueAt, start, end] of [
  ['winter offset', '2026-12-05T07:59:00Z', '2026-12-04', '2026-12-05'],
  ['spring DST transition', '2026-03-08T23:59:00-07:00', '2026-03-08', '2026-03-09'],
  ['fall DST transition', '2026-11-01T23:59:00-08:00', '2026-11-01', '2026-11-02'],
  ['month boundary', '2026-09-30T23:59:00-07:00', '2026-09-30', '2026-10-01'],
  ['year boundary', '2026-12-31T23:59:00-08:00', '2026-12-31', '2027-01-01'],
  ['leap day', '2028-02-29T23:59:00-08:00', '2028-02-29', '2028-03-01'],
]) {
  test(`${label}: the exclusive end is the next calendar day`, async () => {
    const event = await buildGoogleDeadlineEvent({ ...assignment, dueAt });
    assert.deepEqual(event.start, { date: start });
    assert.deepEqual(event.end, { date: end });
  });
}

test('midnight is shown explicitly on its actual due date', async () => {
  const event = await buildGoogleDeadlineEvent({ ...assignment, dueAt: '2026-09-04T00:00:00-07:00' });
  assert.deepEqual(event.start, { date: '2026-09-04' });
  assert.match(event.summary, /^Due 12:00 AM PT:/);
});

test('events preserve the legacy ID even when the deadline changes', async () => {
  const legacyId = `cf${createHash('sha256').update(assignment.id).digest('hex')}`;
  const event = await buildGoogleDeadlineEvent(assignment);
  const rescheduled = await buildGoogleDeadlineEvent({ ...assignment, dueAt: '2026-09-10T23:59:00-07:00' });
  assert.equal(event.id, legacyId);
  assert.equal(rescheduled.id, legacyId);
  assert.deepEqual(event.extendedProperties.private, { courseflow: '1', assignmentId: assignment.id });
});

test('sync replaces a legacy timed event in place and remains duplicate-free on repeat', async () => {
  const legacyId = `cf${createHash('sha256').update(assignment.id).digest('hex')}`;
  const calendar = new Map([[legacyId, {
    id: legacyId,
    start: { dateTime: assignment.dueAt },
    end: { dateTime: '2026-09-04T00:29:00-07:00' },
  }]]);
  const methods = [];
  const write = async (path, { method, body }) => {
    methods.push(method);
    assert.equal(method, 'PUT');
    assert.equal(path, `/calendars/primary/events/${legacyId}`);
    const event = JSON.parse(body);
    calendar.set(event.id, event);
  };
  await syncGoogleDeadlineEvents([assignment], [...calendar.values()], write);
  await syncGoogleDeadlineEvents([assignment], [...calendar.values()], write);
  assert.deepEqual(methods, ['PUT']);
  assert.equal(calendar.size, 1);
  assert.deepEqual(calendar.get(legacyId).start, { date: '2026-09-03' });
  assert.deepEqual(calendar.get(legacyId).end, { date: '2026-09-04' });
  assert.equal('dateTime' in calendar.get(legacyId).start, false);
  assert.equal('dateTime' in calendar.get(legacyId).end, false);
});

test('new assignments are inserted as all-day events', async () => {
  const requests = [];
  await syncGoogleDeadlineEvents([assignment], [], async (path, init) => requests.push({ path, ...init }));
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].path, '/calendars/primary/events');
  assert.deepEqual(JSON.parse(requests[0].body).start, { date: '2026-09-03' });
});

test('unchanged checks do not rewrite Google events; changed deadlines update the same ID', async () => {
  const event = await buildGoogleDeadlineEvent(assignment);
  const requests = [];
  const write = async (path, init) => requests.push({ path, ...init });
  await syncGoogleDeadlineEvents([assignment], [{ ...event, etag: 'google-metadata', reminders: { useDefault: false } }], write);
  assert.equal(requests.length, 0);
  await syncGoogleDeadlineEvents([{ ...assignment, dueAt: '2026-09-10T23:59:00-07:00' }], [event], write);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, 'PUT');
  assert.equal(JSON.parse(requests[0].body).id, event.id);
  assert.equal(JSON.parse(requests[0].body).start.date, '2026-09-10');
});

test('completed assignments are excluded and their managed events are removed', async () => {
  const event = await buildGoogleDeadlineEvent(assignment);
  const requests = [];
  await syncGoogleDeadlineEvents([{ ...assignment, status: 'complete' }], [event], async (path, init) => requests.push({ path, ...init }));
  assert.deepEqual(requests, [{ path: `/calendars/primary/events/${event.id}`, method: 'DELETE' }]);
});

test('invalid deadlines and calendar write failures reject instead of reporting success', async () => {
  await assert.rejects(buildGoogleDeadlineEvent({ ...assignment, dueAt: 'invalid' }), /invalid deadline/);
  await assert.rejects(syncGoogleDeadlineEvents([assignment], [], async () => {
    throw new Error('Google Calendar returned 403.');
  }), /403/);
});

test('large imports limit concurrent Google writes and finish creates before pruning', async () => {
  let active = 0;
  let peak = 0;
  let created = 0;
  const assignments = Array.from({ length: 13 }, (_, index) => ({ ...assignment, id: `large-${index}` }));
  await syncGoogleDeadlineEvents(assignments, [{ id: 'obsolete' }], async (_path, { method }) => {
    if (method === 'DELETE') { assert.equal(active, 0); assert.equal(created, 13); return; }
    active++; peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, 1));
    active--; created++;
  });
  assert.ok(peak > 1 && peak <= 5);
});

test('a failed batch never prunes existing Google events', async () => {
  let deletions = 0;
  await assert.rejects(syncGoogleDeadlineEvents([assignment], [{ id: 'saved-event' }], async (_path, { method }) => {
    if (method === 'DELETE') deletions++;
    else throw new Error('temporary failure');
  }));
  assert.equal(deletions, 0);
});
