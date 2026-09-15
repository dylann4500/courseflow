import test from 'node:test';
import assert from 'node:assert/strict';
import { discoverCourseSource, safePublicUrl } from '../lib/course-discovery.ts';

const publicResolver = async () => [{ address: '93.184.216.34' }];
const html = value => new Response(value, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });

test('a suggested website is verified against course, term, and explicit deadlines', async () => {
  const result = await discoverCourseSource({ code: 'TEST 101', instructor: 'Ada Lovelace', website: 'https://courses.example.edu/test101/' },
    async () => html('<h1>TEST 101 — Fall 2026 — Ada Lovelace — UC Berkeley</h1><p>Homework 1 due 9/20</p>'), publicResolver);
  assert.equal(result.status, 'found');
  assert.equal(result.assignments.length, 1);
  assert.equal(result.sourceUrl, 'https://courses.example.edu/test101/');
});

test('a course page can direct the student to a private platform without inventing deadlines', async () => {
  const result = await discoverCourseSource({ code: 'TEST 102', website: 'https://courses.example.edu/test102/' },
    async () => html('<h1>TEST 102 Fall 2026 UC Berkeley</h1><p>All homework is posted on Gradescope.</p>'), publicResolver);
  assert.equal(result.status, 'gradescope');
  assert.equal(result.assignments, undefined);
});

test('known catalog sources reuse their specialized assignment verifier', async () => {
  const result = await discoverCourseSource({ code: 'MATH 54' }, async () => html(`<h1>MATH 54 Fall 2026 UC Berkeley</h1>
    <section class="assignment"><h2>Homework 1</h2><p>Due: Tuesday, September 8, 2026, 11:59 pm</p></section>`), publicResolver);
  assert.equal(result.status, 'found');
  assert.equal(result.assignments[0].title, 'Homework 1');
});

test('wrong-semester or wrong-course pages are not accepted', async () => {
  const result = await discoverCourseSource({ code: 'TEST 103', website: 'https://courses.example.edu/old/' },
    async () => html('<h1>TEST 999 Fall 2025 UC Berkeley</h1><p>Homework 1 due 9/20</p>'), publicResolver);
  assert.equal(result.status, 'not_found');
});

test('private and credential-bearing source URLs are blocked', async () => {
  await assert.rejects(safePublicUrl('https://127.0.0.1/course'), /public/);
  await assert.rejects(safePublicUrl('https://user:secret@example.com/course', publicResolver), /public/);
});
