import test from 'node:test';
import assert from 'node:assert/strict';
import { BcoursesError, parseBcoursesFeed, fetchBcoursesFeed, validateBcoursesFeedUrl, bcoursesCourseCode, bcoursesAssignmentId, MAX_FEED_BYTES } from '../lib/bcourses-feed.ts';
import { encryptFeedUrl, decryptFeedUrl } from '../lib/bcourses-crypto.ts';
import { checkBcoursesOrigin, readBcoursesRequest } from '../lib/bcourses-request.ts';
import { buildGoogleDeadlineEvent } from '../lib/google-calendar-events.ts';

const url = 'https://bcourses.berkeley.edu/feeds/calendars/user_abcdefghijklmnopqrstuvwxyz123456.ics';
const calendar = (...events) => ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events, 'END:VCALENDAR'].join('\r\n');
const event = (fields = '') => ['BEGIN:VEVENT', 'UID:event-assignment-100', 'SUMMARY:Essay 1 [MELC R1B LEC 001 Fa26]', 'URL:https://bcourses.berkeley.edu/calendar?include_contexts=course_42&month=09&year=2026#assignment_100', fields, 'END:VEVENT'].join('\r\n');

test('accepts only personal Berkeley HTTPS feeds, including webcal normalization', () => {
  assert.equal(validateBcoursesFeedUrl(` ${url} `), url);
  assert.equal(validateBcoursesFeedUrl(url.replace('https:', 'webcal:')), url);
  for (const input of [url.replace('https:', 'http:'), url.replace('bcourses.berkeley.edu', 'localhost'), url.replace('bcourses.berkeley.edu', 'bcourses.berkeley.edu.evil.test'), url.replace('bcourses.berkeley.edu', 'user@bcourses.berkeley.edu'), url + '?token=123', url + '#frag', url.replace('.edu/', '.edu:123/'), 'https://bcourses.berkeley.edu/courses/42', 'https://bcourses.berkeley.edu/feeds/calendars/course_abcdefghijklmnopqrstuvwxyz.ics', 'https://127.0.0.1/']) {
    assert.throws(() => validateBcoursesFeedUrl(input), BcoursesError);
  }
});

test('actual Canvas URL context and UID format produce private course-specific assignments', async () => {
  const parsed = parseBcoursesFeed(calendar(event('DTSTART;TZID=UTC:20260904T065900\r\nDTEND;TZID=UTC:20260904T065900')));
  assert.equal(parsed.skipped, 0);
  assert.equal(parsed.courses[0].code, 'MELC R1B');
  assert.equal(parsed.assignments[0].dueAt, '2026-09-04T06:59:00.000Z');
  assert.equal(parsed.assignments[0].sourceUrl, 'https://bcourses.berkeley.edu/courses/42/assignments/100');
  assert.equal(parsed.assignments[0].title, 'Essay 1');
  const google = await buildGoogleDeadlineEvent({ ...parsed.assignments[0], id: bcoursesAssignmentId('a', '42', 'event-assignment-100'), courseCode: 'MELC R1B', status: 'open' });
  assert.deepEqual(google.start, { date: '2026-09-03' });
  assert.deepEqual(google.end, { date: '2026-09-04' });
});

test('folded lines and escaped commas/newlines are parsed without leaking HTML descriptions', () => {
  const parsed = parseBcoursesFeed(calendar(event('DTSTART:20260904T065900Z\r\nDESCRIPTION:<script>private content</script>').replace('Essay 1', 'Essay\\, 1: an extended\r\n  title')));
  assert.equal(parsed.assignments[0].title, 'Essay, 1: an extended title');
  assert.equal(JSON.stringify(parsed).includes('private content'), false);
});

test('date-only deadlines preserve the intended Berkeley day through DST and leap day', async () => {
  for (const date of ['20261101', '20280229']) {
    const parsed = parseBcoursesFeed(calendar(event(`DTSTART;VALUE=DATE:${date}`)));
    assert.equal(parsed.assignments[0].dueDateOnly, true);
    const google = await buildGoogleDeadlineEvent({ ...parsed.assignments[0], id: 'x', courseCode: 'MELC R1B', status: 'open' });
    assert.equal(google.start.date, `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}`);
    assert.doesNotMatch(google.description, /Exact deadline:/);
  }
});

test('explicit IANA timezones convert without the host machine timezone', () => {
  const parsed = parseBcoursesFeed(calendar(event('DTSTART;TZID=America/Los_Angeles:20261102T235900')));
  assert.equal(parsed.assignments[0].dueAt, '2026-11-03T07:59:00.000Z');
});

test('malformed, undated, floating, recurring, and nonexistent-local-time assignments are reported skipped', () => {
  for (const value of ['DTSTART:20261131T235900Z', '', 'DTSTART:20260904T235900', 'DTSTART;TZID=America/Los_Angeles:20260308T023000', 'DTSTART:20260904T065900Z\r\nRRULE:FREQ=DAILY', 'DTSTART;TZID=NoSuchZone:20260904T235900']) {
    const parsed = parseBcoursesFeed(calendar(event(value)));
    assert.equal(parsed.assignments.length, 0, value);
    assert.equal(parsed.skipped, 1, value);
  }
});

test('non-assignment events and non-course contexts do not become homework', () => {
  const normal = event('DTSTART:20260904T065900Z');
  const parsed = parseBcoursesFeed(calendar(normal.replace('event-assignment-100', 'event-calendar-event-100'), normal.replace('course_42', 'user_42')));
  assert.equal(parsed.ignoredEvents, 1);
  assert.equal(parsed.skipped, 1);
  assert.equal(parsed.assignments.length, 0);
});

test('overrides and discussion reply deadlines have separate stable identities', () => {
  const base = event('DTSTART:20260904T065900Z');
  const parsed = parseBcoursesFeed(calendar(base, base.replace('event-assignment-100', 'event-assignment-override-101'), base.replace('event-assignment-100', 'event-sub-assignment-102')));
  assert.equal(parsed.assignments.length, 3);
  assert.equal(new Set(parsed.assignments.map(a => bcoursesAssignmentId('a', a.courseKey, a.uid))).size, 3);
  assert.notEqual(bcoursesAssignmentId('a', '42', 'x'), bcoursesAssignmentId('b', '42', 'x'));
});

test('cancellations can be processed without DTSTART and unsafe event links are rejected', () => {
  assert.deepEqual(parseBcoursesFeed(calendar(event('STATUS:CANCELLED'))).cancelled, [{ uid: 'event-assignment-100', courseKey: '42' }]);
  const parsed = parseBcoursesFeed(calendar(event('DTSTART:20260904T065900Z').replace('https://bcourses.berkeley.edu/calendar', 'javascript:alert(1)//calendar')));
  assert.equal(parsed.skipped, 1);
});

test('duplicate UIDs with conflicting deadlines are skipped, not guessed', () => {
  const parsed = parseBcoursesFeed(calendar(event('DTSTART:20260904T065900Z'), event('DTSTART:20260905T065900Z')));
  assert.equal(parsed.assignments.length, 0);
  assert.equal(parsed.skipped, 1);
});

test('course codes support Berkeley term prefixes and section suffixes', () => {
  assert.equal(bcoursesCourseCode('2026 Fall MELC R1B 002 LEC 002', '1'), 'MELC R1B');
  assert.equal(bcoursesCourseCode('MATH 52 LEC 002 Fa26', '1'), 'MATH 52');
  assert.equal(bcoursesCourseCode('AFRICAM R1A', '1'), 'AFRICAM R1A');
  assert.equal(bcoursesCourseCode('Unknown humanities seminar', '42'), 'BC 42');
});

test('invalid, oversized, and incomplete calendars are not treated as empty success', () => {
  for (const text of ['', '<html>Please log in</html>', calendar().replace('END:VCALENDAR', ''), 'x'.repeat(MAX_FEED_BYTES + 1)]) assert.throws(() => parseBcoursesFeed(text), BcoursesError);
  assert.deepEqual(parseBcoursesFeed(calendar()).assignments, []);
});

test('the 1000-item boundary is marked potentially incomplete', () => {
  const parsed = parseBcoursesFeed(calendar(...Array.from({ length: 1000 }, (_, i) => event('DTSTART:20260904T065900Z').replace('event-assignment-100', `event-assignment-${i}`))));
  assert.equal(parsed.truncated, true);
});

test('fetch does not follow redirects or send cookies and errors never echo the private URL', async () => {
  const parsed = await fetchBcoursesFeed(url, async (input, init) => {
    assert.equal(input, url); assert.equal(init.redirect, 'manual'); assert.equal(init.cache, 'no-store'); assert.equal(init.credentials, 'omit');
    assert.equal(init.headers.authorization, undefined);
    return new Response(calendar(event('DTSTART:20260904T065900Z')), { headers: { 'content-type': 'text/calendar' } });
  });
  assert.equal(parsed.assignments.length, 1);
  for (const response of [new Response('', { status: 302, headers: { location: 'http://localhost/private' } }), new Response('', { status: 403 }), new Response('<html>login</html>', { headers: { 'content-type': 'text/html' } }), new Response('x', { headers: { 'content-length': String(MAX_FEED_BYTES + 1) } })]) {
    await assert.rejects(fetchBcoursesFeed(url, async () => response), error => error instanceof BcoursesError && !error.message.includes(url));
  }
  await assert.rejects(fetchBcoursesFeed(url, async () => { throw new Error(url); }), error => !error.message.includes(url));
});

test('streaming size limits reject bodies even without content-length', async () => {
  await assert.rejects(fetchBcoursesFeed(url, async () => new Response('x'.repeat(MAX_FEED_BYTES + 1))), BcoursesError);
});

test('feed encryption is randomized, authenticated, and tied to its user', () => {
  const secret = 'a'.repeat(64);
  const first = encryptFeedUrl(url, 'alice', secret);
  assert.notEqual(first, encryptFeedUrl(url, 'alice', secret));
  assert.equal(first.includes(url), false);
  assert.equal(decryptFeedUrl(first, 'alice', secret), url);
  assert.throws(() => decryptFeedUrl(first, 'bob', secret));
  assert.throws(() => decryptFeedUrl(first, 'alice', 'b'.repeat(64)));
  assert.throws(() => decryptFeedUrl(first.slice(0, -5), 'alice', secret));
  assert.throws(() => encryptFeedUrl(url, 'alice', 'short'));
});

test('connection mutations reject cross-origin and non-JSON/oversized requests', async () => {
  assert.throws(() => checkBcoursesOrigin(new Request('https://courseflow.test/api', { headers: { origin: 'https://evil.test' } })), BcoursesError);
  assert.doesNotThrow(() => checkBcoursesOrigin(new Request('https://courseflow.test/api', { headers: { origin: 'https://courseflow.test' } })));
  const request = body => new Request('https://courseflow.test/api', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  assert.equal((await readBcoursesRequest(request(JSON.stringify({ action: 'preview', feedUrl: url })))).feedUrl, url);
  for (const value of ['[]', 'null', '{', '{"actionaction":"no"}', 'x'.repeat(9000)]) await assert.rejects(readBcoursesRequest(request(value)), BcoursesError);
});
