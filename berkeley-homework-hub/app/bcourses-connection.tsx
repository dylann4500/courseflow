'use client';

import { useEffect, useRef, useState } from 'react';
import type { BcoursesState } from '../lib/bcourses-store';
import type { CourseRecord, DashboardData } from '../lib/types';
import { normalizeCourseCode } from '../lib/course-catalog';
import { prefersBcourses } from '../lib/source-priority';

type Preview = Pick<BcoursesState, 'courses' | 'skipped' | 'ignoredEvents' | 'truncated'>;

export default function BcoursesConnection({ courses, signedIn, signInPath, onClose, onUpdate }: {
  courses: CourseRecord[]; signedIn: boolean; signInPath: string; onClose: () => void;
  onUpdate: (data: DashboardData, message: string) => void;
}) {
  const [state, setState] = useState<BcoursesState | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [feedUrl, setFeedUrl] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [replaceKeys, setReplaceKeys] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(signedIn ? 'loading' : null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [showLink, setShowLink] = useState(false);
  const dialog = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const nodes = Array.from(dialog.current?.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input:not(:disabled),summary') ?? []).filter(node => node.getClientRects().length);
      if (event.shiftKey && document.activeElement === nodes[0]) { event.preventDefault(); nodes.at(-1)?.focus(); }
      if (!event.shiftKey && document.activeElement === nodes.at(-1)) { event.preventDefault(); nodes[0]?.focus(); }
    };
    document.addEventListener('keydown', trap);
    const abort = new AbortController();
    if (signedIn) void fetch('/api/integrations/bcourses', { signal: abort.signal }).then(async response => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setState(result); setSelected(result.courses.filter((course: BcoursesState['courses'][number]) => course.selected).map((course: BcoursesState['courses'][number]) => course.key));
    }).catch(error => { if (!abort.signal.aborted) setError(error.message || 'Could not load your connection.'); }).finally(() => { if (!abort.signal.aborted) setBusy(null); });
    return () => { abort.abort(); document.removeEventListener('keydown', trap); previous?.focus(); };
  }, [signedIn]);

  const source = preview ?? state;
  const available = source?.courses ?? [];
  const conflicts = (code: string) => courses.find(course => course.sourceType !== 'bcourses' && normalizeCourseCode(course.code) === normalizeCourseCode(code));
  const removed = state?.courses.filter(course => course.selected && !selected.includes(course.key)).length ?? 0;
  const selectedCount = available.filter(course => selected.includes(course.key)).reduce((sum, course) => sum + course.assignmentCount, 0);
  const run = async (action: 'preview' | 'save' | 'sync' | 'disconnect') => {
    if (busy) return;
    if (action === 'disconnect' && !window.confirm('Disconnect bCourses and remove its imported classes and assignments? Courseflow will also remove those events on the next successful Google sync. Nothing in bCourses will be changed.')) return;
    if (action === 'save' && removed && !window.confirm(`Remove ${removed} deselected bCourses class(es) and their assignments from Courseflow and the next successful Google Calendar sync?`)) return;
    setBusy(action); setError(''); setMessage('');
    try {
      const response = await fetch('/api/integrations/bcourses', {
        method: action === 'disconnect' ? 'DELETE' : 'POST', headers: { 'content-type': 'application/json' },
        ...(action === 'disconnect' ? {} : { body: JSON.stringify({ action, ...(action !== 'sync' && feedUrl.trim() ? { feedUrl: feedUrl.trim() } : {}), ...(action === 'save' ? { courseKeys: selected, replaceCourseKeys: replaceKeys.filter(key => selected.includes(key)) } : {}) }) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Could not update bCourses. Try again.');
      if (action === 'preview') {
        setPreview(result);
        setReplaceKeys([]);
        // Already-chosen, unverified presets default to the more specific student feed.
        // Entirely new courses and verified-source switches still require a choice.
        setSelected(result.courses.filter((course: BcoursesState['courses'][number]) => course.selected || (result.courses.filter((candidate: BcoursesState['courses'][number]) => normalizeCourseCode(candidate.code) === normalizeCourseCode(course.code)).length === 1 && conflicts(course.code) && prefersBcourses(conflicts(course.code)!, course.name))).map((course: BcoursesState['courses'][number]) => course.key));
        setMessage(result.courses.length ? 'Feed checked. Choose the courses you want below.' : 'This feed has no supported assignment deadlines right now. You can still save the connection and check again later.');
      } else {
        setState(result.state); setPreview(null); setFeedUrl(''); setShowLink(false); setReplaceKeys([]);
        setSelected(result.state.courses.filter((course: BcoursesState['courses'][number]) => course.selected).map((course: BcoursesState['courses'][number]) => course.key));
        const text = action === 'disconnect' ? 'bCourses disconnected and its imported classes removed.' : `${result.result?.imported ?? 0} assignment deadline(s) checked.${result.result?.replacedCourses ? ` bCourses replaced ${result.result.replacedCourses} previous source(s).` : ''}`;
        const calendar = result.googleSync === 'synced' ? ' Google Calendar is updated.' : result.googleSync === 'failed' ? ' Saved in Courseflow, but Google Calendar did not finish. Retry Sync Google Calendar in integrations.' : ' Connect Google Calendar in integrations to send these deadlines there too.';
        setMessage(text + calendar); onUpdate(result.data, text + calendar);
      }
    } catch (error) { setError(error instanceof Error ? error.message : 'Could not reach Courseflow. Your saved assignments are still available.'); }
    finally { setBusy(null); }
  };
  return <section ref={dialog} className="modal bcourses-modal" role="dialog" aria-modal="true" aria-labelledby="bcourses-title">
    <button ref={closeButton} className="modal-close" onClick={onClose} aria-label="Close bCourses integration">×</button>
    <p className="section-kicker">YOUR PRIVATE ASSIGNMENT FEED</p><h2 id="bcourses-title">Bring bCourses along.</h2>
    <p className="modal-lede">Readings, essays, quizzes, and labs—together with your other classes. No CalNet password or API token required.</p>
    {!signedIn ? <div className="bcourses-notice"><p>Sign in to securely save your personal feed and assignments.</p><a href={signInPath}>Sign in to Courseflow →</a></div> : <>
      {busy === 'loading' && <p role="status">Loading your connection…</p>}
      {state?.connected && <div className="bcourses-connected"><strong>Connected · bCourses calendar feed</strong><span>{state.lastSyncedAt ? `Last checked ${new Date(state.lastSyncedAt).toLocaleString('en-US', { timeZone: 'America/Los_Angeles' })} PT` : 'Not synced yet'}</span><button className="bcourses-secondary" disabled={!!busy} onClick={() => void run('sync')}>{busy === 'sync' ? 'Syncing…' : 'Sync bCourses now'}</button></div>}
      {(error || state?.lastError) && <div className="bcourses-error" role="alert">{error || state?.lastError}</div>}
      {message && <p className="bcourses-message" role="status">{message}</p>}
      {state && !state.configured && <p className="bcourses-error">The site owner must configure feed encryption before connecting. Existing assignments remain available.</p>}
      <details className="bcourses-instructions" open={!state?.connected}><summary>Where do I find my feed link?</summary><ol><li>Open <a href="https://bcourses.berkeley.edu/calendar" target="_blank" rel="noreferrer">bCourses Calendar ↗</a> and sign in there.</li><li>Click <strong>Calendar Feed</strong> in the sidebar.</li><li>Copy the personal feed URL (ending in <strong>.ics</strong>) and paste it below. Don’t download a file.</li></ol></details>
      <form onSubmit={event => { event.preventDefault(); void run('preview'); }}>
        <label>{state?.connected ? 'Replace feed link (optional)' : 'Your private bCourses feed link'}<input type={showLink ? 'text' : 'password'} value={feedUrl} onChange={event => { setFeedUrl(event.target.value); setPreview(null); setMessage(''); }} autoComplete="off" spellCheck={false} maxLength={512} placeholder="https://bcourses.berkeley.edu/feeds/calendars/user_….ics" disabled={!!busy || !state?.configured} /></label>
        <div className="bcourses-form-actions"><button type="button" className="bcourses-link-button" onClick={() => setShowLink(!showLink)}>{showLink ? 'Hide link' : 'Show link'}</button><button className="bcourses-secondary" disabled={!!busy || !state?.configured || (!feedUrl.trim() && !state?.connected)}>{busy === 'preview' ? 'Checking feed…' : state?.connected && !feedUrl.trim() ? 'Refresh available courses' : 'Preview courses →'}</button></div>
      </form>
      {source && (state?.connected || preview) && <div className="bcourses-course-picker">
        <h3>Choose courses to import</h3><p>Check the full course label and semester. Only courses with dated assignments in the feed can be discovered.</p>
        <fieldset disabled={!!busy}><legend className="sr-only">bCourses courses</legend>{available.map(course => {
          const conflict = conflicts(course.code);
          const sameCodeSelected = !selected.includes(course.key) && available.some(other => other.key !== course.key && selected.includes(other.key) && normalizeCourseCode(other.code) === normalizeCourseCode(course.code));
          const automatic = conflict && prefersBcourses(conflict, course.name);
          const canReplace = automatic || replaceKeys.includes(course.key);
          return <div className="bcourses-choice" key={course.key}><label className="bcourses-course"><input type="checkbox" checked={selected.includes(course.key)} disabled={(!!conflict && !canReplace) || sameCodeSelected} onChange={event => setSelected(keys => event.target.checked ? [...keys, course.key] : keys.filter(key => key !== course.key))}/><span><strong>{course.code}</strong><span>{course.name}</span><small>{course.assignmentCount} deadline(s) in latest feed{course.assignmentCount === 0 ? ' · Saved assignments are retained' : ''}</small>{conflict && <small className="bcourses-conflict">{automatic ? 'bCourses takes priority over this unverified preset. Saving replaces its old source and assignments.' : canReplace ? 'You chose bCourses as the replacement. Saving removes the old source’s assignments.' : 'Your verified or custom external source is kept by default.'}</small>}{sameCodeSelected && <small className="bcourses-conflict">Choose only one section of this class.</small>}</span></label>{conflict && !automatic && !canReplace && <button type="button" className="bcourses-secondary" disabled={sameCodeSelected} onClick={() => { if (window.confirm(`Replace the existing source for ${course.code} with this bCourses section? Check its semester and section first. Only bCourses assignments will remain for this class.`)) { setReplaceKeys(keys => [...keys, course.key]); setSelected(keys => [...new Set([...keys, course.key])]); } }}>Use bCourses instead</button>}</div>;
        })}</fieldset>
        {!available.length && <p>No dated assignments found. Check that your instructor has published assignments with due dates in bCourses.</p>}
        {!!source.skipped && <p className="bcourses-notice">{source.skipped} assignment item(s) could not be safely read. Check bCourses for those deadlines; saved records are retained.</p>}
        {source.truncated && <p className="bcourses-notice">This feed may have reached Canvas’s 1,000-item limit. Not every assignment may be included.</p>}
        {!!source.ignoredEvents && <p>{source.ignoredEvents} non-assignment calendar item(s) excluded. Meetings and personal events are not imported as homework.</p>}
        <button className="modal-primary" disabled={!!busy || !state?.configured || (!!feedUrl.trim() && !preview)} onClick={() => void run('save')}>{busy === 'save' ? 'Saving and syncing…' : selected.length ? `Save ${selected.length} course(s) · ${selectedCount} deadlines` : 'Save connection without importing courses'}</button>
        {!!removed && <p className="bcourses-conflict">Saving removes {removed} deselected class(es) and their imported assignments. bCourses itself will not be changed.</p>}
      </div>}
      <div className="secure-note"><span>◇</span><p><strong>Private to your account.</strong> Your feed link is encrypted on the server and never shown in shared course sources. Anyone with the original link can read the feed—don’t share it. Completion checkmarks in Courseflow do not submit work or change bCourses.</p></div>
      <p className="bcourses-footnote">Only published, dated assignments included by Canvas can be imported. PDFs, announcements, personal To Do items, grades, and submission status aren’t included. Canvas exports up to 1,000 items, 30 days back and 366 days ahead. Refresh available courses after new enrollments. Sources are checked while Courseflow is open and by the daily background schedule once the site owner enables it. Deadline changes appear in your dashboard updates.</p>
      <p className="bcourses-footnote">Already subscribed to the same feed directly in Google Calendar? Hide or unsubscribe from that copy to avoid seeing duplicates alongside Courseflow’s all-day deadlines.</p>
      {state?.connected && <button className="bcourses-disconnect" disabled={!!busy} onClick={() => void run('disconnect')}>{busy === 'disconnect' ? 'Disconnecting…' : 'Disconnect and remove bCourses imports'}</button>}
    </>}
  </section>;
}
