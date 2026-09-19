'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { AssignmentRecord, CourseRecord, CourseRequestInput, CourseRequestResult, DashboardData } from '../lib/types';
import { COURSE_CATALOG, catalogBySourceType, courseSyncLabel, type CatalogCourse } from '../lib/course-catalog';
import CoursePicker from './course-picker';
import BcoursesConnection from './bcourses-connection';
import ExtensionConnection from './extension-connection';
import SyncUpdates from './sync-updates';
import AssignmentCalendar from './assignment-calendar';
import UiIcon from './ui-icon';
import Link from 'next/link';
import { isPastDeadline } from '../lib/dashboard-calendar';

type Props = {
  initialData: DashboardData;
  displayName: string;
  email: string;
  signedIn: boolean;
  signInPath: string;
  currentTime: string;
  initialPanel?: 'sync' | 'extension' | null;
  showReminderAnnouncement?: boolean;
};

const BERKELEY_TIME_ZONE = 'America/Los_Angeles';
const GOOGLE_CALENDAR_RECONNECT_CODE = 'google_calendar_reconnect_required';

function zonedParts(value: string | Date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: BERKELEY_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(value));
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour') };
}

function initials(name: string) {
  return name.split(/\s+/).map((word) => word[0]).join('').slice(0, 2).toUpperCase();
}

function dueLabel(value: string, currentTime: string) {
  const due = new Date(value);
  const dueParts = zonedParts(due);
  const todayParts = zonedParts(currentTime);
  const dueDay = Date.UTC(dueParts.year, dueParts.month - 1, dueParts.day);
  const todayDay = Date.UTC(todayParts.year, todayParts.month - 1, todayParts.day);
  const diff = Math.round((dueDay - todayDay) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  return due.toLocaleDateString('en-US', { timeZone: BERKELEY_TIME_ZONE, weekday: 'short', month: 'short', day: 'numeric' });
}

function dueTime(value: string) {
  return new Date(value).toLocaleTimeString('en-US', { timeZone: BERKELEY_TIME_ZONE, hour: 'numeric', minute: '2-digit' });
}

function relativeSync(value: string | null, currentTime: string) {
  if (!value) return 'Ready to sync';
  const minutes = Math.floor((new Date(currentTime).getTime() - new Date(value).getTime()) / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes === 1) return '1 minute ago';
  if (minutes < 60) return `${minutes} minutes ago`;
  return new Date(value).toLocaleTimeString('en-US', { timeZone: BERKELEY_TIME_ZONE, hour: 'numeric', minute: '2-digit' });
}

function buildPreviewCalendar(data: DashboardData) {
  const escape = (value: string) => value.replace(/[\\;,]/g, (match) => `\\${match}`);
  const format = (value: string) => new Date(value).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const events = data.assignments.filter((item) => item.status !== 'complete').map((item) => [
    'BEGIN:VEVENT', `UID:${item.id}@courseflow`, `DTSTAMP:${format(new Date().toISOString())}`,
    `DTSTART:${format(item.dueAt)}`, `SUMMARY:${escape(`${item.courseCode} · ${item.title}`)}`, 'END:VEVENT',
  ].join('\r\n')).join('\r\n');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Courseflow//EN', events, 'END:VCALENDAR'].join('\r\n');
}

export default function Dashboard({ initialData, displayName, email, signedIn, signInPath, currentTime, initialPanel = null, showReminderAnnouncement = false }: Props) {
  const [data, setData] = useState(initialData);
  const [query, setQuery] = useState('');
  const [courseFilter, setCourseFilter] = useState('all');
  const [showCompleted, setShowCompleted] = useState(false);
  const [showPast, setShowPast] = useState(false);
  const [referenceTime, setReferenceTime] = useState(currentTime);
  const [modal, setModal] = useState<'add' | 'sync' | 'bcourses' | 'extension' | null>(initialPanel);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [connectingCalendar, setConnectingCalendar] = useState(false);
  const [googleConnected, setGoogleConnected] = useState(false);
  const [googleConfigured, setGoogleConfigured] = useState(true);
  const [googleEmail, setGoogleEmail] = useState<string | null>(null);
  const [googleNeedsReconnect, setGoogleNeedsReconnect] = useState(false);
  const [toast, setToast] = useState('');
  const [reminderAnnouncementVisible, setReminderAnnouncementVisible] = useState(showReminderAnnouncement);
  const searchRef = useRef<HTMLInputElement>(null);
  const syncRequest = useRef(false);
  const firstName = displayName.split(/[\s@]/)[0] || 'Bear';

  const dismissReminderAnnouncement = async () => {
    setReminderAnnouncementVisible(false);
    try {
      const response = await fetch('/api/settings/reminder-announcement', { method: 'POST' });
      if (!response.ok) throw new Error('Dismissal was not saved');
    } catch {
      setReminderAnnouncementVisible(true);
      setToast('Could not dismiss the reminders update. Please try again.');
    }
  };

  const syncNow = useCallback(async (quiet = false, automatic = false) => {
    if (!signedIn || syncRequest.current) return;
    syncRequest.current = true;
    setSyncing(true);
    try {
      const response = await fetch(`/api/sync${automatic ? '?automatic=1' : ''}`, { method: 'POST' });
      if (!response.ok) throw new Error('Sync paused');
      const updated: DashboardData & { googleSync?: string } = await response.json();
      setData(updated);
      const limited = updated.courses.filter((course) => course.syncStatus !== 'verified').length;
      if (!quiet) setToast(updated.googleSync === 'not_run' ? updated.syncInfo?.running ? 'Your sources are already being checked. Results will appear automatically.' : 'Your next source check is queued.' : updated.googleSync === 'failed' ? 'Classes checked, but Google Calendar did not finish. Retry Sync Google Calendar.' : limited ? `Sources checked. ${limited} class(es) have partial, pending, or unavailable feeds; review Your classes.` : 'Course sources synced successfully.');
    } catch {
      if (!quiet) setToast('One source needs attention. Your saved assignments are still here.');
    } finally {
      syncRequest.current = false;
      setSyncing(false);
    }
  }, [signedIn]);

  useEffect(() => {
    const timer = window.setInterval(() => setReferenceTime(new Date().toISOString()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === 'Escape') setModal(null);
    };
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    let polling = false;
    const poll = async () => {
      if (document.visibilityState !== 'visible' || polling || syncRequest.current) return;
      polling = true;
      try {
        const response = await fetch('/api/dashboard', { cache: 'no-store', signal: controller.signal });
        if (response.ok && !syncRequest.current && !controller.signal.aborted) setData(await response.json());
      } catch { /* Keep the most recent dashboard during a temporary network failure. */ }
      finally { polling = false; }
    };
    const check = () => { if (document.visibilityState === 'visible') void syncNow(true, true); };
    const visible = () => { void poll(); check(); };
    const initial = window.setTimeout(check, 900);
    const periodic = window.setInterval(check, 15 * 60_000);
    const refresh = window.setInterval(() => void poll(), 60_000);
    document.addEventListener('visibilitychange', visible);
    return () => { controller.abort(); window.clearTimeout(initial); window.clearInterval(periodic); window.clearInterval(refresh); document.removeEventListener('visibilitychange', visible); };
  }, [signedIn, syncNow]);

  useEffect(() => {
    if (!signedIn) return;
    void fetch('/api/integrations/google/status').then(async (response) => {
      if (!response.ok) return;
      const status = await response.json();
      setGoogleConfigured(status.configured);
      setGoogleConnected(status.connected);
      setGoogleEmail(status.googleEmail);
      if (status.connected) setGoogleNeedsReconnect(false);
    }).catch(() => { /* A temporary status failure must not break the dashboard. */ });
    const result = new URLSearchParams(window.location.search).get('google');
    if (result) {
      window.setTimeout(() => setToast(result === 'signed_in' ? 'Welcome back to Courseflow.' : result === 'connected' ? 'Google Calendar connected. Syncing your assignments…' : result === 'setup_required' ? 'Google OAuth still needs app credentials.' : result === 'denied' ? 'Google Calendar access was not granted.' : 'Google Calendar connection failed. Please try again.'), 0);
      if (result === 'connected') void fetch('/api/integrations/google/sync', { method: 'POST' }).then(response => setToast(response.ok ? 'Google Calendar synced.' : 'Calendar connected, but sync did not finish. Retry in integrations.')).catch(() => setToast('Calendar connected. Retry its first sync in integrations.'));
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [signedIn]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const currentAssignments = data.assignments.filter((item) => !isPastDeadline(item.dueAt, referenceTime));
  const openAssignments = currentAssignments.filter((item) => item.status !== 'complete');
  const filteredAssignments = data.assignments.filter((item) => {
    const matchesQuery = `${item.title} ${item.courseCode} ${item.kind}`.toLowerCase().includes(query.toLowerCase());
    const matchesCourse = courseFilter === 'all' || item.courseId === courseFilter;
    const matchesStatus = showCompleted || item.status !== 'complete';
    const matchesDate = showPast || !isPastDeadline(item.dueAt, referenceTime);
    return matchesQuery && matchesCourse && matchesStatus && matchesDate;
  });
  const hasLimitedSources = data.courses.some((course) => (courseFilter === 'all' || courseFilter === course.id) && course.syncStatus !== 'verified');
  const hasHiddenPastAssignments = !showPast && data.assignments.some((item) => {
    const matchesQuery = `${item.title} ${item.courseCode} ${item.kind}`.toLowerCase().includes(query.toLowerCase());
    const matchesCourse = courseFilter === 'all' || item.courseId === courseFilter;
    const matchesStatus = showCompleted || item.status !== 'complete';
    return matchesQuery && matchesCourse && matchesStatus && isPastDeadline(item.dueAt, referenceTime);
  });
  const referenceNow = new Date(referenceTime).getTime();
  const dueThisWeek = openAssignments.filter((item) => new Date(item.dueAt).getTime() < referenceNow + 7 * 86_400_000).length;
  const dueSoon = openAssignments.filter((item) => new Date(item.dueAt).getTime() < referenceNow + 24 * 60 * 60_000).length;

  const toggleAssignment = async (assignment: AssignmentRecord) => {
    const status = assignment.status === 'complete' ? 'open' : 'complete';
    setData((current) => ({ ...current, assignments: current.assignments.map((item) => item.id === assignment.id ? { ...item, status } : item) }));
    if (!signedIn) {
      setToast('Preview updated. Sign in to save progress across devices.');
      return;
    }
    const response = await fetch('/api/assignments', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: assignment.id, status }) });
    if (response.ok) {
      setData(await response.json());
      if (googleConnected) void fetch('/api/integrations/google/sync', { method: 'POST' });
    }
    else setToast('That change could not be saved.');
  };

  const requestClass = async (input: CourseRequestInput): Promise<CourseRequestResult> => {
    if (!signedIn) {
      setModal(null);
      setToast('Sign in to connect and securely save a class.');
      return { status: 'not_found', message: 'Sign in to request and save a class.', evidenceUrls: [] };
    }
    try {
      const response = await fetch('/api/course-requests', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
      });
      const result = await response.json() as CourseRequestResult & { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Could not search for that class.');
      if (result.data) { setData(result.data); setCourseFilter('all'); setModal(null); setToast(result.message); }
      return result;
    } catch (issue) {
      const message = issue instanceof Error ? issue.message : 'Could not reach Courseflow. Please try again.';
      setToast(message);
      return { status: 'not_found', message, evidenceUrls: [] };
    }
  };

  const exportCalendar = () => {
    if (signedIn) { window.location.href = '/api/calendar'; return; }
    const blob = new Blob([buildPreviewCalendar(data)], { type: 'text/calendar' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url; anchor.download = 'courseflow-preview.ics'; anchor.click(); URL.revokeObjectURL(url);
    setToast('Calendar file exported.');
  };

  const connectGoogleCalendar = () => {
    if (!signedIn) { setToast('Sign in before connecting Google Calendar.'); return; }
    if (!googleConfigured) { setToast('Google OAuth needs its app credentials before it can connect.'); return; }
    setConnectingCalendar(true);
    window.location.href = '/api/integrations/google/start?intent=calendar&return_to=%2F%3Fpanel%3Dsync';
  };

  const syncGoogle = async () => {
    try {
      const response = await fetch('/api/integrations/google/sync', { method: 'POST' });
      const result = await response.json();
      if (result.code === GOOGLE_CALENDAR_RECONNECT_CODE) {
        setGoogleConnected(false); setGoogleEmail(null); setGoogleNeedsReconnect(true);
      }
      setToast(response.ok ? 'Google Calendar synced.' : result.error ?? 'Google Calendar sync failed.');
    } catch { setToast('Could not reach Google Calendar. Please try again.'); }
  };

  const disconnectGoogle = async () => {
    const response = await fetch('/api/integrations/google/disconnect', { method: 'DELETE' });
    if (response.ok) { setGoogleConnected(false); setGoogleEmail(null); setGoogleNeedsReconnect(false); setToast('Google Calendar disconnected and access revoked.'); }
    else setToast('Could not disconnect Google Calendar.');
  };

  const addKnownClass = async (preset: CatalogCourse) => {
    if (!signedIn) { setModal(null); setToast('Sign in to connect and securely save a class.'); return; }
    try {
      const response = await fetch('/api/courses', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ catalogId: preset.id }) });
      const result = await response.json();
      if (response.ok) {
        setData(result); setModal(null);
        setToast(preset.availability === 'reference' ? `${preset.code} reference saved. Homework sync is not available for this section.` : preset.availability === 'pending' ? `${preset.code} added. Waiting for published homework deadlines.` : `${preset.code} added. Checking its public homework source.`);
        if (preset.availability !== 'reference') void syncNow(true);
      } else setToast(result.error ?? 'Could not connect that class.');
    } catch { setToast('Could not reach Courseflow. Please try adding the class again.'); }
  };

  const removeClass = async (course: CourseRecord) => {
    if (!signedIn) { setToast('Sign in to manage connected classes.'); return; }
    if (!window.confirm(`Remove ${course.code} and all of its assignments from Courseflow?`)) return;
    const response = await fetch('/api/courses', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: course.id }) });
    const result = await response.json();
    if (!response.ok) { setToast(result.error ?? 'Could not remove that class.'); return; }
    setData(result);
    if (courseFilter === course.id) setCourseFilter('all');
    if (googleConnected) void fetch('/api/integrations/google/sync', { method: 'POST' });
    setToast(`${course.code} and its assignments were removed.`);
  };

  return (
    <main className="app-shell">
      {mobileOpen && <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}
      <aside className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`}>
        <div className="brand"><span className="brand-mark">C</span><span>Courseflow</span></div>
        <nav aria-label="Main navigation" onClick={() => setMobileOpen(false)}>
          <a className="nav-item active" href="#dashboard" aria-label="Dashboard"><UiIcon name="home"/>Dashboard</a>
          <ul className="dashboard-subnav" aria-label="Dashboard sections">
            <li><a className="nav-item" href="#assignments" aria-label="Assignments"><UiIcon name="assignments"/>Assignments<span className="nav-count">{openAssignments.length}</span></a></li>
            <li><a className="nav-item" href="#calendar" aria-label="Calendar"><UiIcon name="calendar"/>Calendar</a></li>
            <li><a className="nav-item" href="#courses" aria-label="Courses"><UiIcon name="courses"/>Courses</a></li>
          </ul>
        </nav>
        <div className="sidebar-spacer" />
        <nav aria-label="Account navigation">
          <button className="nav-item nav-button" aria-label="Sync & integrations" onClick={() => setModal('sync')}><UiIcon name="sync"/>Sync & integrations</button>
          <Link className="nav-item" href={signedIn ? '/settings' : '/'} aria-label={signedIn ? 'Settings' : 'Back to welcome'}><UiIcon name="settings"/>{signedIn ? 'Settings' : 'Back to welcome'}</Link>
          {signedIn && <a className="nav-item" href="/api/auth/signout" aria-label="Sign out"><UiIcon name="signout"/>Sign out</a>}
        </nav>
        {signedIn ? (
          <Link className="profile-chip" href="/settings" aria-label="Open settings">
            <div className="avatar">{initials(displayName)}</div><div><strong>{displayName}</strong><span>{email}</span></div><span className="profile-more">•••</span>
          </Link>
        ) : (
          <a className="profile-chip" href={signInPath}><div className="avatar">?</div><div><strong>Sign in</strong><span>Save your classes</span></div><span className="profile-more">→</span></a>
        )}
      </aside>

      <section className="workspace" id="dashboard">
        <header className="topbar">
          <button className="mobile-menu" aria-label="Open navigation" onClick={() => setMobileOpen(true)}>☰</button>
          <label className="search"><span>⌕</span><input ref={searchRef} value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search assignments" placeholder="Search assignments..."/><kbd>⌘ K</kbd></label>
          <div className="top-actions"><button className="icon-button" aria-label="Sync course pages" onClick={() => void syncNow()}>{syncing ? <span className="spinner"/> : '↻'}<span className="unread"/></button><button className="primary-button" onClick={() => setModal('add')}><span>＋</span>Add class</button></div>
        </header>

        <div className="content">
          <div className="eyebrow"><span className={`live-dot ${data.courses.some((course) => course.syncStatus !== 'verified') ? 'warn' : ''}`}/>{syncing ? 'CHECKING FALL 2026 SOURCES' : 'FALL 2026 COURSEWORK'}</div>
          <h1>Good {zonedParts(referenceTime).hour < 12 ? 'morning' : zonedParts(referenceTime).hour < 18 ? 'afternoon' : 'evening'}, {firstName}.</h1>
          <p className="lede">Here’s what’s happening with your coursework.</p>

          <aside className="term-banner">
            <span className="term-check">✓</span>
            <div><strong>Find your Fall 2026 class</strong><small>{new Set(COURSE_CATALOG.map((course) => course.code)).size} courses reviewed · search by course, instructor, or subject</small></div>
            <a href="#courses">Review sources <span>→</span></a>
          </aside>

          {reminderAnnouncementVisible && <aside className="reminder-announcement" aria-labelledby="reminder-announcement-title">
            <span className="reminder-announcement-icon" aria-hidden="true">☎</span>
            <div><span className="reminder-announcement-new">NEW</span><strong id="reminder-announcement-title">Morning emails. Nightly homework calls.</strong><p>Courseflow can email your daily plan and call in the evening with assignments due soon. Verify your number once, then choose the reminders that work for you.</p></div>
            <div className="reminder-announcement-actions"><Link href="/settings">Set up reminders <span>→</span></Link><button type="button" onClick={() => void dismissReminderAnnouncement()}>Not now</button></div>
          </aside>}

          {!signedIn && <aside className="signin-banner"><div><strong>Your preview is ready.</strong><span>Sign in once to keep classes, completion status, and sync history across devices.</span></div><a href={signInPath}>Sign in securely <span>→</span></a></aside>}
          {signedIn && <SyncUpdates data={data} onRead={(notifications, updates) => setData(current => ({ ...current, notifications, updates }))} />}
          {signedIn && !data.courses.length && <aside className="signin-banner"><div><strong>Your workspace is ready for your classes.</strong><span>Import your bCourses feed or choose a public course source to see deadlines here.</span></div><button className="primary-button" onClick={() => setModal('add')}>Add your first class →</button></aside>}

          <div className="stat-grid">
            <article className="stat-card"><span className="stat-icon blue">✓</span><div><span>Due this week</span><strong>{dueThisWeek} assignment{dueThisWeek === 1 ? '' : 's'}</strong></div><small>{dueSoon || 'No'} due in the next 24h</small></article>
            <article className="stat-card"><span className="stat-icon gold">↯</span><div><span>Course updates</span><strong>{data.updates} unread updates</strong></div><small>Saved until you mark them read</small></article>
            <article className="stat-card"><span className="stat-icon green">↻</span><div><span>Last synced</span><strong>{syncing ? 'Syncing…' : relativeSync(data.lastSyncedAt, referenceTime)}</strong></div><small>{data.courses.length} sources connected</small></article>
          </div>

          <AssignmentCalendar assignments={showPast ? data.assignments : currentAssignments} currentTime={referenceTime} showPast={showPast} onTogglePast={() => setShowPast(value => !value)} onExport={exportCalendar}/>

          <section className="assignments-section" id="assignments">
            <div className="section-heading assignments-heading"><div><span className="section-kicker">{showPast ? 'ALL DEADLINES' : 'UP NEXT'}</span><h2>{showPast ? 'All assignments' : 'Upcoming assignments'}</h2></div><div className="filters"><select aria-label="Filter by course" value={courseFilter} onChange={(event) => setCourseFilter(event.target.value)}><option value="all">All courses</option>{data.courses.map((course) => <option key={course.id} value={course.id}>{course.code}</option>)}</select><button data-mobile-label="↶" aria-pressed={showPast} className={showPast ? 'filter-active' : ''} onClick={() => setShowPast(!showPast)}>{showPast ? 'Hide past' : 'Show past'}</button><button data-mobile-label="✓" aria-pressed={showCompleted} className={showCompleted ? 'filter-active' : ''} onClick={() => setShowCompleted(!showCompleted)}>{showCompleted ? 'Hide completed' : 'Show completed'}</button></div></div>
            <div className="assignment-list">
              {filteredAssignments.length ? filteredAssignments.map((assignment) => (
                <article className={`assignment ${assignment.status === 'complete' ? 'complete' : ''}`} key={assignment.id}>
                  <button className={`check ${assignment.status === 'complete' ? 'checked' : ''}`} aria-label={`${assignment.status === 'complete' ? 'Reopen' : 'Complete'} ${assignment.title}`} onClick={() => void toggleAssignment(assignment)}>{assignment.status === 'complete' ? '✓' : ''}</button>
                  <span className={`course-badge ${assignment.accent}`}>{assignment.courseCode.replace(/[^0-9A-Z]/g, '').slice(-3)}</span>
                  <div className="assignment-copy"><span>{assignment.courseCode} · FALL 2026</span><h3>{assignment.title}</h3><p>{assignment.kind} · {data.courses.find((course) => course.id === assignment.courseId)?.platform ?? 'Official course page'}</p>{assignment.dueNote && <p className="deadline-note">{assignment.dueNote}</p>}</div>
                  <div className={`due ${dueLabel(assignment.dueAt, referenceTime) === 'Today' ? 'urgent' : ''}`}><span>{dueLabel(assignment.dueAt, referenceTime)}</span><strong>{assignment.dueDateOnly ? 'See deadline note' : dueTime(assignment.dueAt)}</strong></div>
                  {assignment.sourceUrl ? <a className="more" href={assignment.sourceUrl} target="_blank" rel="noreferrer" aria-label={`Open ${assignment.title} source`}>↗</a> : null}
                </article>
              )) : <div className="empty-state"><span>{hasLimitedSources ? '◇' : '✓'}</span><strong>{!data.courses.length ? 'No classes connected yet.' : hasHiddenPastAssignments ? 'No current assignments.' : hasLimitedSources ? 'No matching imported assignments.' : 'You’re all caught up.'}</strong><p>{!data.courses.length ? 'Add a class to start bringing your assignments together.' : hasHiddenPastAssignments ? 'Past deadlines are hidden. Choose “Show past” to see them again.' : hasLimitedSources ? 'Some class feeds are partial or unavailable. Check Your classes and the official sources.' : 'Try another course or clear your search.'}</p></div>}
            </div>
          </section>

          <section className="sources-section" id="courses">
            <div className="section-heading"><div><span className="section-kicker">CONNECTED SOURCES</span><h2>Your classes</h2></div><button onClick={() => setModal('add')}>Add another <span>→</span></button></div>
            <div className="source-grid">
              {data.courses.map((course) => {
                const catalog = catalogBySourceType(course.sourceType);
                return <article className="source-card" key={course.id}><span className={`course-badge ${course.accent}`}>{course.code.replace(/[^0-9A-Z]/g, '').slice(-3)}</span><div><strong>{course.code}<em className={course.syncStatus !== 'verified' ? 'source-limited' : ''}>{course.syncStatus === 'verified' ? 'SYNCED' : course.syncStatus === 'partial' ? 'PARTIAL' : course.syncStatus === 'reference' ? 'LINK ONLY' : course.syncStatus === 'pending' ? 'PENDING' : 'CHECK SOURCE'}</em></strong><span>{course.instructor} · {course.term}{catalog ? ` · ${catalog.section}` : ''}</span><small><i className={course.syncStatus !== 'verified' ? 'status-warn' : ''}/> {courseSyncLabel(course.syncStatus)}{course.lastSyncedAt ? ` · ${relativeSync(course.lastSyncedAt, referenceTime)}` : ''}<b>{course.platform}</b></small>{catalog && <p className="source-note">{catalog.note}</p>}</div><div className="source-actions"><a href={course.sourceUrl} target="_blank" rel="noreferrer" aria-label={`Open source page for ${course.code}`}>↗</a><button onClick={() => void removeClass(course)} aria-label={`Remove ${course.code}`}>×</button></div></article>;
              })}
            </div>
          </section>
        </div>
      </section>

      {modal && <div className="modal-layer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setModal(null); }}>
        {modal === 'add' ? <CoursePicker courses={data.courses} onClose={() => setModal(null)} onAdd={addKnownClass} onRequest={requestClass} onBcourses={() => setModal('bcourses')} onGradescope={() => setModal('extension')} /> : modal === 'bcourses' ? <BcoursesConnection courses={data.courses} signedIn={signedIn} signInPath={signInPath} onClose={() => setModal(null)} onUpdate={(updated, message) => { setData(updated); setCourseFilter('all'); setToast(message); }} /> : modal === 'extension' ? <ExtensionConnection signedIn={signedIn} signInPath={signInPath} onClose={() => setModal(null)} /> :
        <section className="modal sync-modal" role="dialog" aria-modal="true" aria-labelledby="sync-title"><button className="modal-close" onClick={() => setModal(null)} aria-label="Close">×</button><span className="modal-icon">↻</span><p className="section-kicker">SYNC & INTEGRATIONS</p><h2 id="sync-title">Everything stays current.</h2><p className="modal-lede">Authorize Courseflow once to add, update, and remove assignment events on your primary Google Calendar.</p><div className="integration-list"><button onClick={() => setModal('bcourses')}><span className="integration-logo blue">bC</span><div><strong>Connect / manage bCourses</strong><small>Import private assignment deadlines from your calendar feed</small></div><span>→</span></button><button onClick={() => setModal('extension')}><span className="integration-logo purple">G</span><div><strong>Connect Gradescope extension</strong><small>Import deadlines visible in your signed-in course pages</small></div><span>→</span></button><button onClick={() => void syncNow()}><span className="integration-logo blue">↻</span><div><strong>{syncing ? 'Syncing course pages…' : 'Sync all classes now'}</strong><small>{data.courses.length} connected sources</small></div><span>→</span></button><button onClick={() => googleConnected ? void syncGoogle() : connectGoogleCalendar()} disabled={connectingCalendar}><span className="integration-logo multi">17</span><div><strong>{connectingCalendar ? 'Opening Google…' : googleConnected ? 'Sync Google Calendar' : googleNeedsReconnect ? 'Reconnect Google Calendar' : 'Connect Google Calendar'}</strong><small>{googleConnected ? `${googleEmail ?? 'Google account'} · OAuth connected` : googleNeedsReconnect ? 'Google access expired—approve Calendar again' : googleConfigured ? 'Sign in with Google and allow calendar events' : 'OAuth app setup required'}</small></div><span>{googleConnected ? '↻' : '→'}</span></button>{googleConnected ? <button onClick={() => void disconnectGoogle()}><span className="integration-logo red">×</span><div><strong>Disconnect Google Calendar</strong><small>Revoke access and stop future updates</small></div><span>→</span></button> : null}<button onClick={exportCalendar}><span className="integration-logo blue">↓</span><div><strong>Download calendar file</strong><small>One-time Apple / iCalendar export</small></div><span>↓</span></button></div></section>}
      </div>}
      {toast && <div className="toast" role="status"><span>✓</span>{toast}</div>}
    </main>
  );
}
