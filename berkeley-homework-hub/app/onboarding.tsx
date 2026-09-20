'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import type { OnboardingProfile } from '../lib/onboarding-store';
import type { CourseRequestInput, CourseRequestResult, DashboardData } from '../lib/types';
import type { CatalogCourse } from '../lib/course-catalog';
import { installSetupDemo } from '../lib/setup-demo';
import CoursePicker from './course-picker';
import BcoursesConnection from './bcourses-connection';
import PhoneCheckIn, { type VoiceReminder } from './phone-check-in';

type Props = {
  profile: OnboardingProfile; email: string; initialData: DashboardData; initialStep: number;
  calendar: { connected: boolean; configured: boolean; googleEmail: string | null };
  authError: string; justConnected: boolean;
  // Signed-out preview: the real screens run against an in-browser API. Nothing is saved or sent.
  demo?: boolean;
};
const steps = [
  { label: 'Your classes', heading: 'Bring your classes together.' },
  { label: 'Google Calendar', heading: 'Put deadlines on your calendar.', optional: true },
  { label: 'Morning email', heading: 'Start each day knowing what’s due.' },
  { label: 'Nightly calls', heading: 'Want a quick call on busy nights?', optional: true },
];
const CALENDAR_AUTHORIZATION = '/api/integrations/google/start?intent=calendar&return_to=%2F%3Fsetup%3D1%26step%3D1';

export default function Onboarding({ profile, email, initialData, initialStep, calendar: initialCalendar, authError, justConnected, demo = false }: Props) {
  const router = useRouter();
  const [step, setStep] = useState(Math.min(Math.max(initialStep, 0), steps.length - 1));
  const [data, setData] = useState(initialData);
  const [calendar, setCalendar] = useState(initialCalendar);
  const [emailReminders, setEmailReminders] = useState(profile.dailyReminderEnabled);
  const [voice, setVoice] = useState<VoiceReminder>({ enabled: profile.voiceReminderEnabled, phoneNumber: profile.phoneNumber, reminderTime: profile.voiceReminderTime, verified: profile.phoneVerified });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(authError);
  const [message, setMessage] = useState('');
  const [modal, setModal] = useState<'catalog' | 'bcourses' | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const saving = useRef(false);
  useEffect(() => { heading.current?.focus(); }, [step]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setModal(null); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => demo ? installSetupDemo({ name: profile.name, email }) : undefined, [demo, profile.name, email]);
  useEffect(() => {
    if (!justConnected) return;
    const controller = new AbortController();
    void fetch('/api/integrations/google/sync', { method: 'POST', signal: controller.signal }).then(response => {
      if (!controller.signal.aborted) setMessage(response.ok ? 'Google Calendar is connected and your current assignments have been synced.' : 'Calendar connected, but its first sync did not finish. Retry in Sync & integrations.');
    }).catch(() => { if (!controller.signal.aborted) setMessage('Calendar connected. You can retry its first sync in Sync & integrations.'); });
    return () => controller.abort();
  }, [justConnected]);

  const move = async (next: number, complete = false, before?: () => Promise<void>) => {
    if (saving.current) return;
    saving.current = true; setBusy(true); setError('');
    try {
      await before?.();
      const response = await fetch('/api/onboarding', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: profile.name, step: next, complete }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not save setup.');
      if (complete && demo) router.push('/?demo=1');
      else if (complete) { router.replace('/'); router.refresh(); }
      else { setStep(next); setMessage(''); }
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Could not reach Courseflow. Please try again.'); }
    finally { saving.current = false; setBusy(false); }
  };
  const saveEmailChoice = async () => {
    const response = await fetch('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ dailyReminderEnabled: emailReminders }) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not save your email choice.');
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
  const connectDemoCalendar = () => {
    setCalendar({ connected: true, configured: true, googleEmail: email });
    setMessage('Demo: Google Calendar connected. Your deadlines would now appear as all-day events.');
  };

  const back = (to: number) => <button className="setup-back" disabled={busy} onClick={() => void move(to)}>← Back</button>;
  return <main className="onboarding-shell">
    <header className="welcome-nav"><Link className="brand" href="/"><span className="brand-mark">C</span>Courseflow</Link>{demo ? <Link className="welcome-login" href="/">Exit demo <strong>→</strong></Link> : <a className="welcome-login" href="/api/auth/signout">Not you? <strong>Sign out →</strong></a>}</header>
    {demo && <p className="setup-demo-banner" role="note"><strong>Demo</strong>Click through setup as a new student would. Nothing is saved, texted, or called.</p>}
    <div className="onboarding-layout">
      <aside className="onboarding-sidebar"><h2>A calmer way<br/>to keep up.</h2><p>Hi {profile.name}! Four quick steps. You can change any of them later in Settings.</p><ol aria-label="Setup progress">{steps.map((item, index) => <li key={item.label} aria-current={step === index ? 'step' : undefined}><span>{index < step ? '✓' : index + 1}</span><strong>{item.label}</strong>{item.optional ? <small>Optional</small> : null}</li>)}</ol><small className="onboarding-account">{demo ? <>Demo account<br/><strong>Nothing you enter leaves this browser.</strong></> : <>Signed in as<br/><strong>{email}</strong><br/>Your progress is saved to your account.</>}</small></aside>
      <section className="onboarding-card" aria-labelledby="setup-heading" aria-busy={busy}>
        <p className="section-kicker">STEP {step + 1} OF {steps.length} · {steps[step].label.toUpperCase()}</p>
        <h1 id="setup-heading" ref={heading} tabIndex={-1}>{steps[step].heading}</h1>
        {error && <p className="onboarding-error" role="alert">{error}</p>}
        {message && <p className="onboarding-message" role="status">{message}</p>}
        {step === 0 && <><div className="onboarding-sources"><button disabled={busy} onClick={() => setModal('bcourses')}><span className="setup-icon">bC</span><strong>Link bCourses <small>RECOMMENDED</small></strong><p>Paste your personal bCourses calendar feed, then choose your classes. No CalNet password needed.</p><b>Connect bCourses →</b></button><button disabled={busy} onClick={() => setModal('catalog')}><span className="setup-icon gold">⌕</span><strong>Find a class</strong><p>Search Fall 2026 classes by course, professor, or subject. Not listed? Request it and Courseflow checks public course sites.</p><b>Search classes →</b></button></div>
          {!!data.courses.length && <div className="setup-class-list"><h2>{data.courses.length} {data.courses.length === 1 ? 'class' : 'classes'} added</h2>{data.courses.map(course => <div key={course.id}><span><strong>{course.code}</strong><small>{course.sourceType === 'bcourses' ? 'Your bCourses feed' : course.platform} · {data.assignments.filter(a => a.courseId === course.id).length} deadline(s)</small></span><button disabled={busy} aria-label={`Remove ${course.code}`} onClick={() => { if (window.confirm(`Remove ${course.code} and its imported assignments?`)) void remove(course.id); }}>×</button></div>)}</div>}
          <p className="onboarding-note">Use Gradescope? That’s optional. After setup, the Courseflow browser extension can import Gradescope deadlines—find it in Sync &amp; integrations.</p><div className="onboarding-actions"><span>{data.courses.length ? 'You can add more anytime.' : 'You can add classes anytime.'}</span><button className="primary-button" disabled={busy} onClick={() => void move(1)}>{busy ? 'Saving…' : data.courses.length ? 'Continue →' : 'Skip for now →'}</button></div></>}
        {step === 1 && <><p className="onboarding-lede">See due dates next to everything else you have going on. This is optional—Courseflow works on its own too.</p><div className={`setup-calendar ${calendar.connected ? 'connected' : ''}`}><span className="setup-icon">▦</span><div><h2>{calendar.connected ? 'Google Calendar connected' : 'Connect Google Calendar'}</h2>{calendar.connected && <p>{calendar.googleEmail}</p>}</div>{calendar.connected && <span aria-label="Connected">✓</span>}</div><ul className="setup-benefits"><li>Courseflow keeps these events up to date on its own—when a deadline moves, your calendar follows.</li><li>Exact due times stay in each event’s description.</li><li>If you turn on nightly calls, Courseflow avoids calling during your busy events.</li></ul>
          {!calendar.connected && (demo ? <button type="button" className="welcome-cta" onClick={connectDemoCalendar}>Connect Google Calendar →</button> : calendar.configured ? <a className="welcome-cta" href={CALENDAR_AUTHORIZATION}>Connect Google Calendar →</a> : <p className="onboarding-note">Calendar setup isn’t available on this deployment yet. You can skip it and connect later from Settings.</p>)}<p className="setup-privacy">Google will ask for permission to view and edit calendar events. Courseflow only adds, updates, and removes its own assignment events. You can disconnect anytime in Settings.</p><div className="onboarding-actions">{back(0)}<button className="primary-button" disabled={busy} onClick={() => void move(2)}>{calendar.connected ? 'Continue →' : 'Skip for now →'}</button></div></>}
        {step === 2 && <><p className="onboarding-lede">Each morning, Courseflow can email you the open assignments due in the next seven days—one short digest, skipped on days with nothing due.</p><label className={`setup-toggle ${emailReminders ? 'on' : ''}`}><input type="checkbox" checked={emailReminders} onChange={event => setEmailReminders(event.target.checked)} /><span><strong>Email me each morning</strong><small>Sent to {email}</small></span></label><ul className="setup-benefits"><li>Only open work is included. Check something off and it drops out.</li><li>Every email links to Settings, where you can turn it off.</li></ul><div className="onboarding-actions">{back(1)}<button className="primary-button" disabled={busy} onClick={() => void move(3, false, saveEmailChoice)}>{busy ? 'Saving…' : 'Continue →'}</button></div></>}
        {step === 3 && <><p className="onboarding-lede">On evenings when you have work due this week, Courseflow’s AI assistant can call near your preferred time for a short check-in on what to do next.{calendar.connected ? ' It skips times you’re busy on Google Calendar.' : ''}</p><div className="settings-card setup-panel"><PhoneCheckIn initial={voice} onChange={setVoice} /></div><div className="onboarding-actions">{back(2)}<button className="primary-button" disabled={busy} onClick={() => void move(3, true)}>{busy ? 'Saving…' : voice.enabled && voice.verified ? 'Finish setup →' : 'Skip calls & finish →'}</button></div></>}
      </section>
    </div>
    {modal && <div className="modal-layer" onMouseDown={event => { if (event.target === event.currentTarget) setModal(null); }}>{modal === 'catalog' ? <CoursePicker courses={data.courses} onClose={() => setModal(null)} onAdd={addPreset} onRequest={requestClass} onBcourses={() => setModal('bcourses')} /> : <BcoursesConnection courses={data.courses} signedIn signInPath="/" onClose={() => setModal(null)} onUpdate={(latest, notice) => { setData(latest); setMessage(notice); }} />}</div>}
  </main>;
}
