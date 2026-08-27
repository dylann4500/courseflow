import test from 'node:test';
import assert from 'node:assert/strict';
import { COURSE_CATALOG, searchCourses, matchCatalogSource, normalizeCourseCode, catalogBySourceType, courseSyncLabel } from '../lib/course-catalog.ts';

test('every requested course is represented, without pretending all feeds are available', () => {
  for (const code of ['CS 70', 'MBN 10', 'MELC R1B', 'CS 61B', 'CS 61C', 'MATH 51', 'MATH 52', 'MATH 53', 'MATH 55', 'MATH 56']) {
    assert.ok(COURSE_CATALOG.some(course => course.code === code), code);
  }
  assert.equal(new Set(COURSE_CATALOG.map(course => course.id)).size, COURSE_CATALOG.length);
  assert.equal(new Set(COURSE_CATALOG.map(course => course.sourceType)).size, COURSE_CATALOG.length);
  for (const course of COURSE_CATALOG) {
    assert.equal(course.term, 'Fall 2026');
    assert.equal(new URL(course.sourceUrl).protocol, 'https:');
    assert.ok(course.evidenceUrl && course.section && course.note);
  }
});

test('search is case/space insensitive and ranks exact course codes', () => {
  assert.equal(searchCourses('cs61b')[0].code, 'CS 61B');
  assert.equal(searchCourses('CS 61B')[0].code, 'CS 61B');
  assert.equal(searchCourses('compsci61c')[0].code, 'CS 61C');
  assert.equal(searchCourses('  math   51 ')[0].code, 'MATH 51');
});

test('search finds course titles, instructors, legacy names, and section combinations', () => {
  assert.equal(searchCourses('paulin')[0].code, 'MATH 51');
  assert.equal(searchCourses('math1a')[0].code, 'MATH 51');
  assert.equal(searchCourses('nutrition')[0].code, 'MBN 10');
  assert.equal(searchCourses('NUSCTX 10')[0].code, 'MBN 10');
  assert.equal(searchCourses('MATH 53 Sethian')[0].id, 'math53_001');
  assert.equal(searchCourses('MATH 52 002')[0].id, 'math52_002');
  assert.equal(searchCourses('MELC Webberman')[0].id, 'melcr1b_002');
});

test('subject filtering and no-results are deterministic', () => {
  assert.ok(searchCourses('', 'MATH').every(course => course.subject === 'MATH'));
  assert.equal(searchCourses('nutrition', 'CS').length, 0);
  assert.equal(searchCourses('no matching class').length, 0);
  assert.equal(searchCourses('').length, COURSE_CATALOG.length);
});

test('different lecture sources remain distinct, especially Math 53', () => {
  const courses = searchCourses('MATH 53');
  assert.equal(courses.length, 2);
  assert.equal(courses[0].availability, 'public');
  assert.equal(courses[1].availability, 'reference');
  assert.notEqual(courses[0].sourceType, courses[1].sourceType);
});

test('unconfirmed and private offerings are never described as working feeds', () => {
  assert.equal(searchCourses('MATH 56')[0].availability, 'unconfirmed');
  assert.equal(searchCourses('CS 70')[0].availability, 'pending');
  assert.equal(searchCourses('CS61C')[0].availability, 'pending');
  assert.ok(searchCourses('MATH 52').every(course => course.availability === 'reference'));
  assert.match(courseSyncLabel('reference'), /no homework sync/);
  assert.match(courseSyncLabel('needs_attention'), /stale/);
});

test('source matching requires the right course AND exact host and semester path', () => {
  assert.equal(matchCatalogSource('CS61B', 'https://fa26.datastructur.es/').id, 'cs61b');
  assert.equal(matchCatalogSource('CS61A', 'https://evilcs61a.org/fa26/'), undefined);
  assert.equal(matchCatalogSource('CS61A', 'https://cs61a.org/fa25/'), undefined);
  assert.equal(matchCatalogSource('MATH 53', 'https://cs61a.org/fa26/'), undefined);
  assert.equal(matchCatalogSource('MATH 51', 'https://math.berkeley.edu/~apaulin/51%20%28Fall%202026%29.html').id, 'math51');
  assert.equal(normalizeCourseCode('COMPSCI 61B'), normalizeCourseCode('CS61B'));
  assert.equal(catalogBySourceType('math53_002_reference').instructor, 'Edward Frenkel');
});
