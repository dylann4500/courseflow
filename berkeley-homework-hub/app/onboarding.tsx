'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import type { OnboardingProfile } from '../lib/onboarding-store';
import type { CourseRequestInput, CourseRequestResult, DashboardData } from '../lib/types';
import type { CatalogCourse } from '../lib/course-catalog';
import CoursePicker from './course-picker';
import BcoursesConnection from './bcourses-connection';

type Props = {
  profile: OnboardingProfile; email: string; initialData: DashboardData; initialStep: number;
  calendar: { connected: boolean; configured: boolean; googleEmail: string | null };
  authError: string; justConnected: boolean;
};
const steps = ['About you', 'Your classes', 'Your calendar', 'A quick tour'];
const tour = [
  { label: 'DEADLINES, WITHOUT THE HUNT', title: 'Your next deadline is right here.', copy: 'Search or filter the assignment list by class. Open the source link to see the original homework page. Checkmarks are your personal to-do list—not proof of submission.', icon: '✓', sample: 'Course → Assignment → Due date', tip: 'Dates and times are shown in Berkeley’s Pacific time zone.' },
  { label: 'A LITTLE HEADS-UP', title: 'Changed deadlines won’t get buried.', copy: 'The updates panel above your assignments shows what changed, including old and new deadlines. Notices stay until you mark them as read. A failed check keeps your saved work.', icon: '↻', sample: 'Deadline changed: Friday → Monday', tip: 'Automatic checks are periodic, not instant. Always follow your instructor’s official deadline.' },
  { label: 'SET UP ONCE. ADJUST ANYTIME.', title: 'You’re always in control.', copy: 'Use Add class for another course, or Sync & integrations to manage your bCourses feed and Google Calendar. You can remove classes in Your classes and reopen this setup from the sidebar.', icon: '＋', sample: 'Add class · Manage integrations · Remove a class', tip: 'Calendar deadlines are all-day markers. Exact submission times stay in the event description.' },
];

export default function Onboarding({ profile, email, initialData, initialStep, calendar, authError, justConnected }: Props) {
  const router = useRouter();
  const [step, setStep] = useState(initialStep);
  const [name, setName] = useState(profile.name);
  const [data, setData] = useState(initialData);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(authError);
  const [message, setMessage] = useState('');
  const [modal, setModal] = useState<'catalog' | 'bcourses' | null>(null);
  const [tourIndex, setTourIndex] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const saving = useRef(false);
  useEffect(() => { heading.current?.focus(); }, [step, tourIndex]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setModal(null); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (!justConnected) return;
    const controller = new AbortController();
    void fetch('/api/integrations/google/sync', { method: 'POST', signal: controller.signal }).then(response => {
      if (!controller.signal.aborted) setMessage(response.ok ? 'Google Calendar is connected and your current assignments have been synced.' : 'Calendar connected, but its first sync did not finish. Retry in Sync & integrations.');
    }).catch(() => { if (!controller.signal.aborted) setMessage('Calendar connected. You can retry its first sync in Sync & integrations.'); });
    return () => controller.abort();
  }, [justConnected]);

  const move = async (next: number, complete = false) => {
    if (saving.current) return;
    saving.current = true; setBusy(true); setError('');
    try {
      const response = await fetch('/api/onboarding', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, step: next, complete }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not save setup.');
      if (complete) { router.replace('/'); router.refresh(); }
      else { setStep(next); setMessage(''); }
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Could not reach Courseflow. Please try again.'); }
    finally { saving.current = false; setBusy(false); }
  };
  const addClass = async (input: { catalogId?: string; code?: string; name?: string; sourceUrl?: string }) => {
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/courses', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not add that class.');
      setData(result); setModal(null); setMessage('Class added. Checking its assignment source…');
      try {
        const sync = await fetch('/api/sync', { method: 'POST' });
        if (!sync.ok) throw new Error();
        const latest: DashboardData = await sync.json(); setData(latest);
        setMessage('Class saved. Published deadlines appear below; pending and reference sources may not have assignments yet.');
      } catch { setMessage('Class saved. The first check did not finish; your next automatic check will try again.'); }
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Could not reach Courseflow.'); setModal(null); }
    finally { setBusy(false); }
  };
  const addPreset = (course: CatalogCourse) => addClass({ catalogId: course.id });
  const requestClass = async (input: CourseRequestInput): Promise<CourseRequestResult> => {
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/course-requests', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
      const result = await response.json() as CourseRequestResult & { error?: string };
      if (!response.ok) throw new Error(result.error || 'Could not search for that class.');
      if (result.data) { setData(result.data); setModal(null); setMessage(result.message); }
      return result;
    } catch (issue) {
      const message = issue instanceof Error ? issue.message : 'Could not reach Courseflow.';
      setError(message);
      return { status: 'not_found', message, evidenceUrls: [] };
    } finally { setBusy(false); }
  };
  const remove = async (id: string) => {
    setBusy(true); setError('');
    try {
      const response = await fetch('/api/courses', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error);
      setData(result); setMessage('Class removed.');
      if (calendar.connected) void fetch('/api/integrations/google/sync', { method: 'POST' }).catch(() => {});
    } catch { setError('Could not remove that class. Try again.'); }
    finally { setBusy(false); }
  };

  return <main className="onboarding-shell">
    <header className="welcome-nav"><Link className="brand" href="/"><span className="brand-mark">C</span>Courseflow</Link><a className="welcome-login" href="/api/auth/signout">Not you? <strong>Sign out →</strong></a></header>
    <div className="onboarding-layout">
      <aside className="onboarding-sidebar"><span className="welcome-pill">YOUR SEMESTER STARTS HERE</span><h2>A calmer way<br/>to keep up.</h2><p>A few small steps to make Courseflow yours. Connections are optional, and you can change them later.</p><ol aria-label="Setup progress">{steps.map((label, index) => <li key={label} aria-current={step === index ? 'step' : undefined}><span>{index < step ? '✓' : index + 1}</span><strong>{label}</strong>{index === 1 || index === 2 ? <small>Optional</small> : null}</li>)}</ol><small className="onboarding-account">Signed in as<br/><strong>{email}</strong><br/>Your progress is saved to your account.</small></aside>
      <section className="onboarding-card" aria-labelledby="setup-heading" aria-busy={busy}>
        <p className="section-kicker">STEP {step + 1} OF 4 · {steps[step].toUpperCase()}</p>
        <h1 id="setup-heading" ref={heading} tabIndex={-1}>{step === 0 ? 'What should we call you?' : step === 1 ? 'Bring your classes together.' : step === 2 ? 'Make room on your calendar.' : tour[tourIndex].title}</h1>
        {error && <p className="onboarding-error" role="alert">{error}</p>}
        {message && <p className="onboarding-message" role="status">{message}</p>}
        {step === 0 && <form onSubmit={event => { event.preventDefault(); void move(1); }}><p className="onboarding-lede">A first name, full name, or nickname is great. This is just how Courseflow greets you.</p><label className="onboarding-name">Your name<input name="name" value={name} onChange={event => setName(event.target.value)} maxLength={60} required autoComplete="given-name" placeholder="e.g. Dylan" /></label><div className="onboarding-note">You’re signed in with Google. No extra password, Berkeley email, or CalNet login is required here.</div><div className="onboarding-actions"><span>You can edit this later.</span><button className="primary-button" disabled={busy || !name.trim()} type="submit">{busy ? 'Saving…' : 'Continue →'}</button></div></form>}
        {step === 1 && <><p className="onboarding-lede">Start with bCourses for your enrolled sections. Add public sources for classes that publish homework on their own websites.</p><div className="onboarding-sources"><button disabled={busy} onClick={() => setModal('bcourses')}><span className="setup-icon">bC</span><strong>Import from bCourses <small>RECOMMENDED</small></strong><p>Paste your personal calendar feed and choose which classes to import. No CalNet password needed.</p><b>Connect / manage feed →</b></button><button disabled={busy} onClick={() => setModal('catalog')}><span className="setup-icon gold">▱</span><strong>Browse public classes</strong><p>Search the Fall 2026 catalog by course, professor, or subject. Check that your lecture section matches.</p><b>Find a class →</b></button></div>
          {!!data.courses.length && <div className="setup-class-list"><h2>{data.courses.length} class(es) in your workspace</h2>{data.courses.map(course => <div key={course.id}><span><strong>{course.code}</strong><small>{course.sourceType === 'bcourses' ? 'Your bCourses feed' : course.platform} · {data.assignments.filter(a => a.courseId === course.id).length} deadline(s)</small></span><button disabled={busy} aria-label={`Remove ${course.code}`} onClick={() => { if (window.confirm(`Remove ${course.code} and its imported assignments?`)) void remove(course.id); }}>×</button></div>)}</div>}
          <p className="onboarding-note">bCourses takes priority over matching unverified presets. Verified external sources stay unless you choose to replace them. Only published, dated work can be imported.</p><div className="onboarding-actions"><button className="setup-back" disabled={busy} onClick={() => void move(0)}>← Back</button><button className="primary-button" disabled={busy} onClick={() => void move(2)}>{busy ? 'Checking sources…' : data.courses.length ? 'Continue →' : 'I’ll add classes later →'}</button></div></>}
        {step === 2 && <><p className="onboarding-lede">See your assignments alongside everything else you have planned. Or keep using Courseflow on its own—it’s your choice.</p><div className={`setup-calendar ${calendar.connected ? 'connected' : ''}`}><span className="setup-icon">▦</span><div><h2>{calendar.connected ? 'Google Calendar connected' : 'Connect Google Calendar'}</h2><p>{calendar.connected ? calendar.googleEmail : 'Your Google sign-in does not grant Calendar access. You’ll approve that separately on Google’s page.'}</p></div>{calendar.connected && <span aria-label="Connected">✓</span>}</div><ul className="setup-benefits"><li>Due dates appear as all-day markers, not 30-minute meetings.</li><li>The exact deadline stays in the description when the source provides a time.</li><li>Courseflow adds, updates, and removes its assignment events on the connected account’s primary calendar.</li></ul>
          {!calendar.connected && (calendar.configured ? <a className="welcome-cta" href="/api/integrations/google/start?intent=calendar&return_to=%2F%3Fsetup%3D1%26step%3D2">Connect Google Calendar →</a> : <p className="onboarding-note">Calendar setup isn’t available on this deployment yet. You can skip it and connect later from Sync & integrations.</p>)}<p className="setup-privacy">Google will ask for permission to view and edit calendar events. Courseflow manages its own assignment events; it does not modify your unrelated events. You can disconnect later.</p><div className="onboarding-actions"><button className="setup-back" disabled={busy} onClick={() => void move(1)}>← Back</button><button className="primary-button" disabled={busy} onClick={() => void move(3)}>{calendar.connected ? 'Continue →' : 'Skip for now →'}</button></div></>}
        {step === 3 && <><p className="onboarding-lede">{tour[tourIndex].copy}</p><div className="setup-tour-example" aria-label="Illustrative example"><span>{tour[tourIndex].icon}</span><small>{tour[tourIndex].label}</small><strong>{tour[tourIndex].sample}</strong><p>{tour[tourIndex].tip}</p></div><div className="setup-tour-pages" aria-label="Tour pages">{tour.map((item, index) => <button key={item.title} aria-label={`Tour tip ${index + 1}`} aria-pressed={tourIndex === index} onClick={() => setTourIndex(index)} />)}</div><div className="setup-summary"><strong>Your starting point</strong><span>{data.courses.length} classes · {data.assignments.length} imported deadlines · {calendar.connected ? 'Google Calendar connected' : 'Calendar not connected'}</span>{!data.courses.length && <small>Your dashboard will start empty. Use Add class whenever you’re ready.</small>}</div><div className="onboarding-actions"><button className="setup-back" disabled={busy} onClick={() => tourIndex ? setTourIndex(tourIndex - 1) : void move(2)}>← Back</button>{tourIndex < tour.length - 1 ? <><button className="setup-back" disabled={busy} onClick={() => void move(3, true)}>Skip tour</button><button className="primary-button" onClick={() => setTourIndex(tourIndex + 1)}>Next tip →</button></> : <button className="primary-button" disabled={busy} onClick={() => void move(3, true)}>{busy ? 'Saving…' : 'Open my dashboard →'}</button>}</div></>}
      </section>
    </div>
    {modal && <div className="modal-layer" onMouseDown={event => { if (event.target === event.currentTarget) setModal(null); }}>{modal === 'catalog' ? <CoursePicker courses={data.courses} onClose={() => setModal(null)} onAdd={addPreset} onRequest={requestClass} onBcourses={() => setModal('bcourses')} /> : <BcoursesConnection courses={data.courses} signedIn signInPath="/" onClose={() => setModal(null)} onUpdate={(latest, notice) => { setData(latest); setMessage(notice); }} />}</div>}
  </main>;
}
