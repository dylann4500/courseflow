'use client';

import { useEffect, useRef, useState } from 'react';
import { AVAILABILITY_LABELS, CATALOG_CHECKED_ON, CATALOG_SUBJECTS, normalizeCourseCode, searchCourses, type CatalogCourse } from '../lib/course-catalog';
import type { CourseRecord, CourseRequestInput, CourseRequestResult } from '../lib/types';

export default function CoursePicker({ courses, onClose, onAdd, onRequest, onBcourses, onGradescope }: {
  courses: CourseRecord[];
  onClose: () => void;
  onAdd: (course: CatalogCourse) => Promise<void>;
  onRequest: (input: CourseRequestInput) => Promise<CourseRequestResult>;
  onBcourses: () => void;
  onGradescope?: () => void;
}) {
  const [query, setQuery] = useState('');
  const [subject, setSubject] = useState('All');
  const [feedsOnly, setFeedsOnly] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [requestResult, setRequestResult] = useState<CourseRequestResult | null>(null);
  const dialog = useRef<HTMLElement>(null);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    search.current?.focus();
    const trapFocus = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const elements = Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), summary, [tabindex="0"]') ?? [])
        .filter((element) => element.getClientRects().length);
      const first = elements[0];
      const last = elements.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', trapFocus);
    return () => { document.removeEventListener('keydown', trapFocus); previous?.focus(); };
  }, []);
  const matches = searchCourses(query, subject).filter((course) => !feedsOnly || ['public', 'partial'].includes(course.availability));
  const add = async (course: CatalogCourse) => {
    if (pending) return;
    setPending(course.id);
    try { await onAdd(course); } finally { setPending(null); }
  };
  return <section ref={dialog} className="modal course-picker" role="dialog" aria-modal="true" aria-labelledby="add-title" aria-describedby="catalog-help">
    <button className="modal-close" onClick={onClose} aria-label="Close class picker">×</button>
    <p className="section-kicker">FALL 2026 CATALOG</p>
    <h2 id="add-title">Find your class.</h2>
    <p className="modal-lede" id="catalog-help">Match your instructor and lecture section. A verified offering does not always have a public homework feed.</p>
    <button className="bcourses-entry" onClick={onBcourses}><strong>Import from bCourses <span>→</span></strong><small>Connect your personal calendar feed for essays, readings, quizzes, and more.</small></button>
    <label className="catalog-search">Search classes
      <input ref={search} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="CS61B, calculus, Paulin, nutrition…" autoComplete="off" />
    </label>
    <div className="catalog-filters" role="group" aria-label="Filter classes by subject">
      {CATALOG_SUBJECTS.map((item) => <button key={item} aria-pressed={subject === item} onClick={() => setSubject(item)}>{item}</button>)}
    </div>
    <div className="catalog-options">
      <label><input type="checkbox" checked={feedsOnly} onChange={(event) => setFeedsOnly(event.target.checked)} /> Public homework feeds only</label>
      <span aria-live="polite">{matches.length} {matches.length === 1 ? 'match' : 'matches'}</span>
    </div>
    <div className="catalog-results" aria-label="Matching classes">
      {matches.map((course) => {
        const connected = courses.find((existing) => normalizeCourseCode(existing.code) === normalizeCourseCode(course.code));
        const sameSection = connected?.sourceType === course.sourceType;
        return <article className="catalog-course" key={course.id}>
          <div className="catalog-course-heading"><span className={`course-badge ${course.accent}`}>{course.subject}</span><div><h3>{course.code} <small>{course.section}</small></h3><p>{course.name}</p></div></div>
          <p className="catalog-instructor">{course.instructor}</p>
          <span className={`catalog-status ${course.availability}`}>{AVAILABILITY_LABELS[course.availability]}</span>
          <p className="catalog-note">{course.note}</p>
          <small className="catalog-platform">{course.platform}</small>
          {connected && !sameSection && <p className="catalog-note">Another section is already added. Remove it in Your classes before switching.</p>}
          <div className="catalog-course-actions">
            <div><a href={course.evidenceUrl} target="_blank" rel="noreferrer">Verify offering ↗</a>{course.syllabusUrl && <a href={course.syllabusUrl} target="_blank" rel="noreferrer">Syllabus ↗</a>}<a href={course.sourceUrl} target="_blank" rel="noreferrer">{course.availability === 'reference' || course.availability === 'unconfirmed' ? 'Reference' : 'Source'} ↗</a></div>
            <button disabled={!!pending || !!connected || course.availability === 'unconfirmed'} onClick={() => void add(course)} aria-label={`${connected ? 'Already added' : 'Add'} ${course.code}, ${course.section}, ${course.instructor}`}>
              {pending === course.id ? 'Adding…' : connected ? sameSection ? 'Added ✓' : 'Class added' : course.availability === 'unconfirmed' ? 'Unavailable' : course.availability === 'reference' ? 'Save link' : course.availability === 'pending' ? 'Track source' : 'Add class ＋'}
            </button>
          </div>
        </article>;
      })}
      {!matches.length && <div className="catalog-empty"><strong>No matching classes</strong><p>Try a course number, instructor, or another subject.</p><button onClick={() => { setQuery(''); setSubject('All'); setFeedsOnly(false); }}>Clear filters</button></div>}
    </div>
    <p className="catalog-checked">Sources reviewed {CATALOG_CHECKED_ON}. Dates are rechecked when you sync; unavailable feeds never generate placeholder assignments.</p>
    <details className="catalog-custom" open={!matches.length}><summary>Can’t find it? Request this class</summary>
      <form onSubmit={async (event) => {
        event.preventDefault(); if (pending) return; setPending('request'); setRequestResult(null);
        const form = new FormData(event.currentTarget);
        try { setRequestResult(await onRequest({ code: String(form.get('code')), name: String(form.get('name')), instructor: String(form.get('instructor')), section: String(form.get('section')), website: String(form.get('website')) })); }
        finally { setPending(null); }
      }}>
        <p className="catalog-note">First refresh bCourses to see whether the class is already in your personal feed. If it is not, Courseflow will search public Fall 2026 course, instructor, homework, and schedule pages.</p>
        <button className="bcourses-secondary" type="button" onClick={onBcourses}>Check / sync bCourses first →</button>
        <div className="form-row"><label>Course code<input name="code" required defaultValue={query.toUpperCase()} placeholder="e.g. MATH 54" /></label><label>Course name <small>optional</small><input name="name" placeholder="Linear Algebra" /></label></div>
        <div className="form-row"><label>Instructor <small>recommended</small><input name="instructor" placeholder="Ko Woon Ohm" /></label><label>Lecture / section <small>optional</small><input name="section" placeholder="LEC 001" /></label></div>
        <label>Know the course website? <small>optional — Courseflow will verify it</small><input name="website" type="url" placeholder="https://…" /></label>
        <div className="secure-note"><span>◇</span><p><strong>Public pages only.</strong> Courseflow verifies the semester, course identity, and explicit deadlines. It never signs into CalNet, bCourses, or Gradescope on your behalf.</p></div>
        {requestResult && <div className={`course-request-result ${requestResult.status}`} role="status"><strong>{requestResult.status === 'found' ? 'Source found' : requestResult.status === 'not_found' ? 'Request saved' : `${requestResult.status === 'bcourses' ? 'bCourses' : 'Gradescope'} needed`}</strong><p>{requestResult.message}</p>{requestResult.sourceUrl && <a href={requestResult.sourceUrl} target="_blank" rel="noreferrer">Open verified source ↗</a>}{requestResult.status === 'bcourses' && <button type="button" onClick={onBcourses}>Connect bCourses →</button>}{requestResult.status === 'gradescope' && onGradescope && <button type="button" onClick={onGradescope}>Connect Gradescope →</button>}</div>}
        <button className="modal-primary" disabled={!!pending} type="submit">{pending === 'request' ? 'Searching and verifying…' : 'Find my class source →'}</button>
      </form>
    </details>
  </section>;
}
