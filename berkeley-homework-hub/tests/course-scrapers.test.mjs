import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCoursePage, parseCS61A, parseCS61BFall2026, parseMath51Fall2026, parseMath53Fall2026, parseExplicitTableDeadlines, SourcePendingError, scrapeCoursePage } from '../lib/scrapers.ts';
import { icsDateFields } from '../lib/ics-dates.ts';
import { buildGoogleDeadlineEvent } from '../lib/google-calendar-events.ts';

const math51Url = 'https://math.berkeley.edu/~apaulin/51%20(Fall%202026).html';
const math53Url = 'https://math.berkeley.edu/~sethian/math53_2026/homeworks.html';
const math53Policy = 'Homeworks are due in your section on Monday of the listed week.';

test('CS61A parses projects with one or multiple checkpoints', () => {
  const html = `<div class="syllabus-item"><strong class="label label-project">Project 1</strong><a href="/fa26/projects/hog/">The Game of Hog (due Thu 9/17; checkpoint Thu 9/10)</a></div>
    <div class="syllabus-item"><strong class="label label-project">Project 3</strong>Ants (due Fri 10/23; checkpoint 1 Fri 10/16; checkpoint 2 Wed 10/21)</div>`;
  const items = parseCS61A(html, 'https://cs61a.org/fa26/');
  assert.deepEqual(items.map(item => [item.title, item.dueAt]), [
    ['Project 1: The Game of Hog', '2026-09-17T23:59:00-07:00'],
    ['Project 1 Checkpoint: The Game of Hog', '2026-09-10T23:59:00-07:00'],
    ['Project 3: Ants', '2026-10-23T23:59:00-07:00'],
    ['Project 3 Checkpoint 1: Ants', '2026-10-16T23:59:00-07:00'],
    ['Project 3 Checkpoint 2: Ants', '2026-10-21T23:59:00-07:00'],
  ]);
  assert.equal(items[1].sourceUrl, 'https://cs61a.org/fa26/projects/hog/');
});

test('Data C88C reuses the CS61A syllabus parser through its catalog source type', () => {
  const html = `<h1>Data C88C Fall 2026</h1>
    <div class="syllabus-item"><strong class="label label-homework">Homework 3</strong><a href="/fa26/hw/hw03/">Higher-Order Functions (due Tue 9/22)</a></div>
    <div class="syllabus-item"><strong class="label label-lab">Lab 4</strong>Recursion (due Fri 9/25)</div>`;
  const items = parseCoursePage('c88c_fa26', html, 'https://c88c.org/fa26/');
  assert.deepEqual(items.map(item => [item.kind, item.title, item.dueAt]), [
    ['Homework', 'Homework 3: Higher-Order Functions', '2026-09-22T23:59:00-07:00'],
    ['Lab', 'Lab 4: Recursion', '2026-09-25T23:59:00-07:00'],
  ]);
  assert.equal(items[0].sourceUrl, 'https://c88c.org/fa26/hw/hw03/');
  // The shared semester guard still applies to this source type.
  assert.throws(() => parseCoursePage('c88c_fa26', '<div class="syllabus-item"><strong class="label label-lab">Lab 1</strong>Spring stuff (due Fri 9/25)</div>', 'https://c88c.org/fa26/'), SourcePendingError);
});

test('Math 51 parses deadline headings, not lecture rows or section-specific quizzes', () => {
  const html = `<h1>Math 51 Fall 2026</h1><p>These will be due each Wednesday at 11.59pm on Gradescope.</p>
    <table><tr><td>Week 1 (8/24 - 8/28)</td><td>Homework 1</td></tr></table>
    <button class="accordion"><b>Assignments</b> - Homework 1 (9/2) and Quiz 1 (LEC001 9/4)</button><div>Homework 1</div>
    <button class="accordion"><b>Assignments</b> - Homework 2 (9/9), Project 1 (9/11), Quiz 1 (LEC002 9/7-9/11)</button>`;
  const items = parseCoursePage('math51_paulin_fa26', html, math51Url);
  assert.deepEqual(items.map(item => item.title), ['Homework 1', 'Homework 2', 'Project 1']);
  assert.equal(items[0].dueAt, '2026-09-02T23:59:00-07:00');
  assert.equal(items[0].dueDateOnly, false);
  assert.equal(items[2].dueDateOnly, true);
});

test('Math 51 does not invent times if the policy disappears', () => {
  const [item] = parseMath51Fall2026('<button>Assignments - Homework 1 (9/2)</button>', math51Url);
  assert.equal(item.dueDateOnly, true);
});

test('Math 51 withholds contradictory midterm-week homework', () => {
  const items = parseMath51Fall2026(`<button>Assignments - Homework 5 (10/2, Note this is the Friday after Midterm 1)</button>
    <p>Note that the homework is due the day before the midterm exam</p>
    <button>Assignments - Homework 6 (10/7)</button>`, math51Url);
  assert.deepEqual(items.map(item => item.title), ['Homework 6']);
});

test('Math 51 ignores invalid and outside-semester dates', () => {
  assert.deepEqual(parseMath51Fall2026('<button>Assignments - Homework 1 (19/2), Homework 2 (11/31), Homework 3 (2/3)</button>', math51Url), []);
});

test('Math 53 imports only visible homework and preserves section-time semantics', () => {
  const items = parseMath53Fall2026(`${math53Policy}<h2><b>Homework from Week One: Due Week of August 31st</h2></b>
    <!-- <h2>Homework from Week Two: Due Week of Sept 8th</h2> old semester never closed`, math53Url);
  assert.equal(items.length, 1);
  assert.equal(items[0].dueAt, '2026-08-31T23:59:00-07:00');
  assert.equal(items[0].dueDateOnly, true);
  assert.match(items[0].dueNote, /Monday discussion section, not at the end/);
});

test('Math 53 rejects non-Monday stale dates and changed policies', () => {
  assert.deepEqual(parseMath53Fall2026(`${math53Policy}<h2>Week Two: Due Week of Sept 8th</h2>`, math53Url), []);
  assert.throws(() => parseMath53Fall2026('<p>Due Friday</p>', math53Url), SourcePendingError);
});

test('CS61B excludes unfinalized rows, secret links, and undated labs', () => {
  const html = `<h1>CS 61B Fall 2026</h1><table>
    <tr><td><a href="/homeworks/hw01"><p>Tools</p><br>HW1: Setup</a><br />(due Fri Aug 28)</td><td>Lab 1</td></tr>
    <tr class="starting-row unfinalized-row"><td><a href="/homeworks/hw02">HW2: Intro</a><br />(due Tue Sep 01)</td></tr>
    <tr><td><a class="secret-link" href="/projects/proj0">Project 0</a> (due Tue Sep 08)</td></tr>
    <!-- <a href="/homeworks/old">HW0</a> (due Fri Aug 21) -->
    </table>`;
  const items = parseCS61BFall2026(html, 'https://fa26.datastructur.es/');
  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'Tools HW1: Setup');
  assert.equal(items[0].dueDateOnly, true);
});

test('draft warnings block CS70 and CS61C and old semester pages cannot sync', () => {
  for (const type of ['cs70_fa26', 'cs61c_fa26']) {
    assert.throws(() => parseCoursePage(type, '<h1>Fall 2026</h1><p>This website is under construction.</p>', 'https://cs61c.org/fa26/'), SourcePendingError);
    assert.throws(() => parseCoursePage(type, '<h1>Spring 2026</h1>', 'https://cs61c.org/fa26/'), SourcePendingError);
  }
  assert.throws(() => parseCoursePage('math51_paulin_fa26', '<h1>Fall 2025</h1><button>Assignments - Homework 1 (9/2)</button>', math51Url), SourcePendingError);
});

test('CS70 lecture date plus homework number is not a deadline', () => {
  const html = '<h1>CS70 Fall 2026</h1><table><tr><td>Thu 8/27</td><td><a href="/hw/hw0.pdf">HW 0</a></td></tr></table>';
  assert.deepEqual(parseCoursePage('cs70_fa26', html, 'https://www.eecs70.org/'), []);
});

test('explicit parser keeps project A/B separate and decodes HTML date entities', () => {
  const html = '<td><a href="/fa26/proj2">Project 2: Classify</a> A: Due 9&#x2F;24 B: Due 10&#x2F;08</td>';
  const items = parseExplicitTableDeadlines(html, 'https://cs61c.org/fa26/');
  assert.equal(items.length, 2);
  assert.match(items[0].title, /Part A/);
  assert.match(items[1].title, /Part B/);
  assert.ok(items.every(item => item.dueDateOnly));
});

test('explicit parser preserves an earlier stated deadline, not a grace period', () => {
  const [item] = parseExplicitTableDeadlines('<td><a href="/hw/0">HW 0</a> Due 9/2 at 4:00pm (grace until 6:00pm)</td>', 'https://www.eecs70.org/');
  assert.equal(item.dueAt, '2026-09-02T16:00:00-07:00');
  assert.equal(item.dueDateOnly, false);
});

test('explicit parser ignores disabled, invalid, and wrong-year items', () => {
  assert.deepEqual(parseExplicitTableDeadlines(`<td><a class="disabled-link" href="/lab/0">Lab 0</a> Due 9/1</td>
    <td><a href="/hw/0">HW 0</a> Due 19/1</td><td><a href="/hw/1">HW 1</a> Due 9/1/2025</td>`, 'https://cs61c.org/fa26/'), []);
});

test('Pacific offset follows DST, including Nov 1 and Nov 2, 2026', () => {
  const items = parseMath51Fall2026('<button>Assignments - Project 1 (10/31), Project 2 (11/1), Project 3 (11/2)</button>', math51Url);
  assert.match(items[0].dueAt, /-07:00$/);
  assert.match(items[1].dueAt, /-08:00$/);
  assert.match(items[2].dueAt, /-08:00$/);
});

test('date-only deadlines export to Google and ICS without a made-up exact time', async () => {
  const [item] = parseMath53Fall2026(`${math53Policy}<h2>Homework from Week One: Due Week of August 31st</h2>`, math53Url);
  const google = await buildGoogleDeadlineEvent({ ...item, id: 'test-math53', status: 'open', courseCode: 'MATH 53' });
  assert.equal(google.start.date, '2026-08-31');
  assert.equal(google.end.date, '2026-09-01');
  assert.doesNotMatch(google.description, /11:59|Exact deadline:/);
  assert.match(google.description, /Monday discussion section/);
  assert.deepEqual(icsDateFields(item), ['DTSTART;VALUE=DATE:20260831', 'DTEND;VALUE=DATE:20260901']);
});

const publicResolver = async () => [{ address: '93.184.216.34' }];

test('HTTP failures throw instead of reporting a successful empty sync', async () => {
  const unavailable = async () => new Response('Unavailable', { status: 503 });
  await assert.rejects(() => scrapeCoursePage('cs70_fa26', 'https://www.eecs70.org/', unavailable, publicResolver), /503/);
});

test('course sync refuses redirects to plain-HTTP or internal addresses', async () => {
  const toMetadata = async () => new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data/' } });
  await assert.rejects(() => scrapeCoursePage('custom', 'https://course.example.edu/', toMetadata, publicResolver), /HTTPS/);
});
