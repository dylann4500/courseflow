'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

type ThemePreference = 'light' | 'dark' | 'system';
type Props = { name: string; email: string; calendar: { configured: boolean; connected: boolean; googleEmail: string | null; lastSyncedAt: string | null } };

const themeKey = 'courseflow-theme';

function setTheme(preference: ThemePreference) {
  const dark = preference === 'dark' || (preference === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

export default function SettingsClient({ name: initialName, email, calendar: initialCalendar }: Props) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [theme, setThemePreference] = useState<ThemePreference>(() => {
    if (typeof window === 'undefined') return 'system';
    const saved = localStorage.getItem(themeKey) as ThemePreference | null;
    return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system';
  });
  const [calendar, setCalendar] = useState(initialCalendar);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => { setTheme(theme); }, [theme]);

  const saveName = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy('name'); setMessage(''); setError('');
    try {
      const response = await fetch('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not save your name.');
      setName(result.name); setMessage('Your display name was saved.'); router.refresh();
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Could not save your name.'); }
    finally { setBusy(''); }
  };

  const chooseTheme = (value: ThemePreference) => { setThemePreference(value); localStorage.setItem(themeKey, value); setTheme(value); };

  const syncCalendar = async () => {
    setBusy('calendar'); setMessage(''); setError('');
    try {
      const response = await fetch('/api/integrations/google/sync', { method: 'POST' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Google Calendar sync failed.');
      setCalendar(result); setMessage('Google Calendar synced.');
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Google Calendar sync failed.'); }
    finally { setBusy(''); }
  };

  const disconnectCalendar = async () => {
    if (!window.confirm('Disconnect Google Calendar and stop future Courseflow updates?')) return;
    setBusy('disconnect'); setMessage(''); setError('');
    try {
      const response = await fetch('/api/integrations/google/disconnect', { method: 'DELETE' });
      if (!response.ok) throw new Error('Could not disconnect Google Calendar.');
      setCalendar({ ...calendar, connected: false, googleEmail: null, lastSyncedAt: null }); setMessage('Google Calendar disconnected.');
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Could not disconnect Google Calendar.'); }
    finally { setBusy(''); }
  };

  return <main className="settings-shell">
    <header className="settings-header"><div><Link className="brand" href="/"><span className="brand-mark">C</span>Courseflow</Link><p className="section-kicker">WORKSPACE SETTINGS</p><h1>Make Courseflow yours.</h1><p>Manage your profile, appearance, and connected services in one place.</p></div><Link className="settings-back" href="/">← Back to dashboard</Link></header>
    {(message || error) && <p className={error ? 'settings-alert error' : 'settings-alert'} role={error ? 'alert' : 'status'}>{error || message}</p>}
    <div className="settings-grid">
      <section className="settings-card"><p className="section-kicker">YOUR PROFILE</p><h2>How should we greet you?</h2><p className="settings-copy">This name appears in your Courseflow dashboard. It is separate from your Google account name.</p><form onSubmit={saveName}><label>Display name<input value={name} onChange={event => setName(event.target.value)} maxLength={60} required autoComplete="name" /></label><button className="settings-primary" disabled={busy === 'name' || !name.trim()}>{busy === 'name' ? 'Saving…' : 'Save name'}</button></form><div className="settings-readonly"><span>Signed in account</span><strong>{email}</strong></div></section>
      <section className="settings-card"><p className="section-kicker">APPEARANCE</p><h2>Choose your look.</h2><p className="settings-copy">Your preference is saved on this device. System follows your computer’s light or dark mode.</p><div className="theme-options" role="radiogroup" aria-label="Color theme">{(['light', 'dark', 'system'] as ThemePreference[]).map(option => <button key={option} type="button" className={theme === option ? 'theme-option selected' : 'theme-option'} onClick={() => chooseTheme(option)} role="radio" aria-checked={theme === option}><span aria-hidden="true">{option === 'light' ? '☼' : option === 'dark' ? '☾' : '◐'}</span><strong>{option[0].toUpperCase() + option.slice(1)}</strong><small>{option === 'system' ? 'Use device setting' : `${option} mode`}</small></button>)}</div></section>
      <section className="settings-card"><p className="section-kicker">CONNECTED SERVICES</p><h2>Your calendar.</h2><p className="settings-copy">Courseflow manages only its own assignment events on your primary Google Calendar.</p><div className={`settings-service ${calendar.connected ? 'connected' : ''}`}><span className="settings-service-icon">▦</span><div><strong>{calendar.connected ? 'Google Calendar connected' : 'Google Calendar not connected'}</strong><small>{calendar.connected ? `${calendar.googleEmail ?? 'Google account'}${calendar.lastSyncedAt ? ` · Last synced ${new Date(calendar.lastSyncedAt).toLocaleString('en-US', { timeZone: 'America/Los_Angeles' })} PT` : ''}` : 'Add assignment deadlines to your own calendar.'}</small></div></div><div className="settings-actions">{calendar.connected ? <><button className="settings-secondary" onClick={() => void syncCalendar()} disabled={!!busy}>{busy === 'calendar' ? 'Syncing…' : 'Sync now'}</button><button className="settings-danger" onClick={() => void disconnectCalendar()} disabled={!!busy}>{busy === 'disconnect' ? 'Disconnecting…' : 'Disconnect'}</button></> : calendar.configured ? <a className="settings-primary link-button" href="/api/integrations/google/start?intent=calendar&return_to=%2Fsettings">Connect Google Calendar →</a> : <span className="settings-muted">Calendar connection is not configured on this deployment.</span>}</div></section>
      <section className="settings-card"><p className="section-kicker">COURSES & DATA</p><h2>Keep your sources current.</h2><p className="settings-copy">Add or remove public course sources, import your private bCourses feed, and replay the setup tour whenever you need to.</p><div className="settings-link-list"><Link href="/?setup=1&step=1">Manage classes and bCourses <span>→</span></Link><Link href="/?setup=1&step=3">Replay the setup tour <span>→</span></Link><Link href="/" className="settings-dashboard-link">Return to dashboard <span>→</span></Link></div></section>
      <section className="settings-card settings-privacy"><p className="section-kicker">PRIVACY & ACCOUNT</p><h2>You’re in control.</h2><p className="settings-copy">Your assignments and connections belong to your account. bCourses feed links are encrypted, and Google access can be revoked here or from your Google Account.</p><a className="settings-signout" href="/api/auth/signout">Sign out of Courseflow →</a></section>
    </div>
  </main>;
}
