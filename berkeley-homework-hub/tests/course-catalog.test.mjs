import test from 'node:test';
import assert from 'node:assert/strict';
import { COURSE_CATALOG, HOMEWORK_FEED_AVAILABILITY, searchCourses, matchCatalogSource, normalizeCourseCode, catalogBySourceType, courseSyncLabel } from '../lib/course-catalog.ts';

const listed = COURSE_CATALOG.filter(course => HOMEWORK_FEED_AVAILABILITY.includes(course.availability));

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
  assert.equal(searchCourses('MATH 53 Sethian')[0].id, 'math53_001');
  assert.equal(searchCourses('cs 88')[0].code, 'DATA C88C');
  assert.equal(searchCourses('computational structures')[0].id, 'datac88c');
});

test('subject filtering and no-results are deterministic', () => {
  assert.ok(searchCourses('', 'MATH').every(course => course.subject === 'MATH'));
  assert.equal(searchCourses('data 8', 'CS').length, 0);
  assert.equal(searchCourses('no matching class').length, 0);
  assert.equal(searchCourses('').length, listed.length);
});

// Everything else belongs in a student's own bCourses feed.
test('only classes with dated homework feeds are offered in the picker', () => {
  assert.ok(listed.length && listed.length < COURSE_CATALOG.length);
  assert.ok(searchCourses('').every(course => ['public', 'partial'].includes(course.availability)));
  for (const query of ['CS 70', 'MATH 52', 'MATH 55', 'MATH 56', 'nutrition', 'MELC Webberman']) {
    assert.equal(searchCourses(query).length, 0, query);
  }
  // Math 53 keeps only the section that publishes a homework schedule.
  const math53 = searchCourses('MATH 53');
  assert.equal(math53.length, 1);
  assert.equal(math53[0].id, 'math53_001');
  // Hidden offerings stay in the catalog so saved courses still resolve their source.
  assert.equal(catalogBySourceType('cs70_fa26').availability, 'pending');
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
