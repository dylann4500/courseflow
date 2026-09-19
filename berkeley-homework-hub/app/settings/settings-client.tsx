'use client';

import Link from 'next/link';
import { useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { readTheme, saveTheme, serverTheme, subscribeTheme, type ThemePreference } from '../theme-preference';

type Props = {
  name: string; email: string; dailyReminderEnabled: boolean;
  voiceReminder?: { enabled: boolean; phoneNumber: string; reminderTime: string; verified: boolean };
  calendar: { configured: boolean; connected: boolean; googleEmail: string | null; lastSyncedAt: string | null };
};
const GOOGLE_CALENDAR_RECONNECT_CODE = 'google_calendar_reconnect_required';

export default function SettingsClient({ name: initialName, email, dailyReminderEnabled: initialDailyReminderEnabled, voiceReminder: initialVoiceReminder = { enabled: false, phoneNumber: '', reminderTime: '20:30', verified: false }, calendar: initialCalendar }: Props) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const theme = useSyncExternalStore(subscribeTheme, readTheme, serverTheme);
  const [calendar, setCalendar] = useState(initialCalendar);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [calendarNeedsReconnect, setCalendarNeedsReconnect] = useState(false);
  const [dailyReminderEnabled, setDailyReminderEnabled] = useState(initialDailyReminderEnabled);
  const [voiceReminder, setVoiceReminder] = useState(initialVoiceReminder);
  const [verifiedPhone, setVerifiedPhone] = useState(initialVoiceReminder.verified ? initialVoiceReminder.phoneNumber.replace(/[\s().-]/g, '') : '');
  const [verificationSent, setVerificationSent] = useState(false);
  const [verificationCode, setVerificationCode] = useState('');
  const normalizedVoicePhone = voiceReminder.phoneNumber.replace(/[\s().-]/g, '');
  const phoneVerified = !!verifiedPhone && normalizedVoicePhone === verifiedPhone;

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

  const chooseTheme = (value: ThemePreference) => saveTheme(value);

  const toggleDailyReminder = async () => {
    const next = !dailyReminderEnabled; setBusy('reminder'); setMessage(''); setError('');
    try {
      const response = await fetch('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ dailyReminderEnabled: next }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not update email reminders.');
      setDailyReminderEnabled(result.dailyReminderEnabled); setMessage(result.dailyReminderEnabled ? 'Daily assignment emails are on.' : 'Daily assignment emails are off.');
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Could not update email reminders.'); }
    finally { setBusy(''); }
  };

  const saveVoiceReminder = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy('voice'); setMessage(''); setError('');
    try {
      const response = await fetch('/api/settings', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ voiceReminder }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not update call reminders.');
      setVoiceReminder({ enabled: result.voiceReminderEnabled, phoneNumber: result.phoneNumber, reminderTime: result.voiceReminderTime, verified: result.phoneVerified });
      setVerifiedPhone(result.phoneVerified ? result.phoneNumber : '');
      setMessage(result.voiceReminderEnabled ? 'Nightly homework calls are on.' : 'Nightly homework calls are off.');
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Could not update call reminders.'); }
    finally { setBusy(''); }
  };

  const sendPhoneVerification = async () => {
    setBusy('phone-start'); setMessage(''); setError('');
    try {
      const response = await fetch('/api/settings/phone-verification/start', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ phoneNumber: voiceReminder.phoneNumber, reminderTime: voiceReminder.reminderTime }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not send a verification code.');
      if (result.verified) {
        setVoiceReminder(current => ({ ...current, phoneNumber: result.phoneNumber, reminderTime: result.reminderTime, enabled: true, verified: true }));
        setVerifiedPhone(result.phoneNumber); setVerificationSent(false);
        setMessage('Your number is verified and nightly homework calls are on.');
      } else {
        setVerificationSent(true); setVerificationCode('');
        setMessage('Verification code sent. Enter the code from the Telnyx text message.');
      }
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Could not send a verification code.'); }
    finally { setBusy(''); }
  };

  const confirmPhoneVerification = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy('phone-confirm'); setMessage(''); setError('');
    try {
      const response = await fetch('/api/settings/phone-verification/confirm', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ phoneNumber: voiceReminder.phoneNumber, code: verificationCode }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not verify this phone number.');
      setVoiceReminder(current => ({ ...current, phoneNumber: result.phoneNumber, reminderTime: result.reminderTime, enabled: true, verified: true }));
      setVerifiedPhone(result.phoneNumber); setVerificationSent(false); setVerificationCode('');
      setMessage('Phone verified. Nightly homework calls are on.');
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Could not verify this phone number.'); }
    finally { setBusy(''); }
  };

  const syncCalendar = async () => {
    setBusy('calendar'); setMessage(''); setError('');
    try {
      const response = await fetch('/api/integrations/google/sync', { method: 'POST' });
      const result = await response.json();
      if (result.code === GOOGLE_CALENDAR_RECONNECT_CODE) {
        setCalendar(current => ({ ...current, connected: false, googleEmail: null, lastSyncedAt: null }));
        setCalendarNeedsReconnect(true);
      }
      if (!response.ok) throw new Error(result.error || 'Google Calendar sync failed.');
      setCalendar(result); setCalendarNeedsReconnect(false); setMessage('Google Calendar synced.');
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Google Calendar sync failed.'); }
    finally { setBusy(''); }
  };

  const disconnectCalendar = async () => {
    if (!window.confirm('Disconnect Google Calendar and stop future Courseflow updates?')) return;
    setBusy('disconnect'); setMessage(''); setError('');
    try {
      const response = await fetch('/api/integrations/google/disconnect', { method: 'DELETE' });
      if (!response.ok) throw new Error('Could not disconnect Google Calendar.');
      setCalendar({ ...calendar, connected: false, googleEmail: null, lastSyncedAt: null }); setCalendarNeedsReconnect(false); setMessage('Google Calendar disconnected.');
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Could not disconnect Google Calendar.'); }
    finally { setBusy(''); }
  };

  return <main className="settings-shell">
    <header className="settings-header"><div><Link className="brand" href="/"><span className="brand-mark">C</span>Courseflow</Link><p className="section-kicker">WORKSPACE SETTINGS</p><h1>Make Courseflow yours.</h1><p>Manage your profile, appearance, and connected services in one place.</p></div><Link className="settings-back" href="/">← Back to dashboard</Link></header>
    {(message || error) && <p className={error ? 'settings-alert error' : 'settings-alert'} role={error ? 'alert' : 'status'}>{error || message}</p>}
    <div className="settings-grid">
      <section className="settings-card"><p className="section-kicker">YOUR PROFILE</p><h2>How should we greet you?</h2><p className="settings-copy">This name appears in your Courseflow dashboard. It is separate from your Google account name.</p><form onSubmit={saveName}><label>Display name<input value={name} onChange={event => setName(event.target.value)} maxLength={60} required autoComplete="name" /></label><button className="settings-primary" disabled={busy === 'name' || !name.trim()}>{busy === 'name' ? 'Saving…' : 'Save name'}</button></form><div className="settings-readonly"><span>Signed in account</span><strong>{email}</strong></div></section>
      <section className="settings-card"><p className="section-kicker">APPEARANCE</p><h2>Choose your look.</h2><p className="settings-copy">Your preference is saved on this device. System follows your computer’s light or dark mode.</p><div className="theme-options" role="radiogroup" aria-label="Color theme">{(['light', 'dark', 'system'] as ThemePreference[]).map(option => <button key={option} type="button" className={theme === option ? 'theme-option selected' : 'theme-option'} onClick={() => chooseTheme(option)} role="radio" aria-checked={theme === option}><span aria-hidden="true">{option === 'light' ? '☼' : option === 'dark' ? '☾' : '◐'}</span><strong>{option[0].toUpperCase() + option.slice(1)}</strong><small>{option === 'system' ? 'Use device setting' : `${option} mode`}</small></button>)}</div></section>
      <section className="settings-card"><p className="section-kicker">EMAIL REMINDERS</p><h2>Your daily assignment digest.</h2><p className="settings-copy">Courseflow emails open assignments due in the next seven days to your signed-in account each morning, Pacific Time.</p><div className="settings-readonly"><span>Delivery address</span><strong>{email}</strong></div><div className="settings-actions"><button className={dailyReminderEnabled ? 'settings-danger' : 'settings-primary'} onClick={() => void toggleDailyReminder()} disabled={!!busy}>{busy === 'reminder' ? 'Saving…' : dailyReminderEnabled ? 'Turn off daily emails' : 'Turn on daily emails'}</button></div></section>
      <section className="settings-card"><p className="section-kicker">VOICE CHECK-IN</p><h2>Get a nightly homework call.</h2><p className="settings-copy">Courseflow calls near your preferred time in Pacific Time and avoids busy events on your connected Google Calendar. Calls only go out when you have open work due in the next seven days.</p><form onSubmit={phoneVerified ? saveVoiceReminder : confirmPhoneVerification}><label>Mobile number with country code<input type="tel" value={voiceReminder.phoneNumber} onChange={event => { setVoiceReminder(current => ({ ...current, phoneNumber: event.target.value, enabled: false, verified: false })); setVerificationSent(false); setVerificationCode(''); }} placeholder="+15105551234" autoComplete="tel" /></label><label>Preferred call time<select value={voiceReminder.reminderTime} onChange={event => setVoiceReminder(current => ({ ...current, reminderTime: event.target.value }))}><option value="20:00">8:00 PM</option><option value="20:30">8:30 PM</option><option value="21:00">9:00 PM</option></select></label>{phoneVerified ? <><p className="settings-verification verified" role="status">✓ Phone number verified</p><label className="settings-check"><input type="checkbox" checked={voiceReminder.enabled} onChange={event => setVoiceReminder(current => ({ ...current, enabled: event.target.checked }))} /><span>Call me nightly when assignments are coming up</span></label><button className="settings-primary" disabled={!!busy}>{busy === 'voice' ? 'Saving…' : 'Save call settings'}</button></> : verificationSent ? <><label>Verification code<input inputMode="numeric" autoComplete="one-time-code" value={verificationCode} onChange={event => setVerificationCode(event.target.value.replace(/\D/g, '').slice(0, 8))} placeholder="Enter code" required /></label><p className="settings-verification">We texted this number through Telnyx. The code expires in 15 minutes.</p><button className="settings-primary" disabled={!!busy || verificationCode.length < 4}>{busy === 'phone-confirm' ? 'Verifying…' : 'Verify & turn on calls'}</button><button className="settings-secondary" type="button" disabled={!!busy} onClick={() => void sendPhoneVerification()}>Send a new code</button></> : <><p className="settings-verification">One quick SMS verification is required before Courseflow can call this number.</p><button className="settings-primary" type="button" disabled={!!busy || !voiceReminder.phoneNumber.trim()} onClick={() => void sendPhoneVerification()}>{busy === 'phone-start' ? 'Sending code…' : 'Send verification code'}</button></>}</form><p className="settings-footnote">Standard carrier rates may apply. You can turn calls off here at any time.</p></section>
      <section className="settings-card"><p className="section-kicker">CONNECTED SERVICES</p><h2>Your calendar.</h2><p className="settings-copy">Courseflow manages its own assignment events and, when calls are enabled, checks whether you are busy near your preferred call time.</p><div className={`settings-service ${calendar.connected ? 'connected' : ''}`}><span className="settings-service-icon">▦</span><div><strong>{calendar.connected ? 'Google Calendar connected' : calendarNeedsReconnect ? 'Google Calendar needs reconnection' : 'Google Calendar not connected'}</strong><small>{calendar.connected ? `${calendar.googleEmail ?? 'Google account'}${calendar.lastSyncedAt ? ` · Last synced ${new Date(calendar.lastSyncedAt).toLocaleString('en-US', { timeZone: 'America/Los_Angeles' })} PT` : ''}` : calendarNeedsReconnect ? 'Google expired or revoked the saved access. Approve Calendar access again to resume syncing.' : 'Add assignment deadlines to your own calendar.'}</small></div></div><div className="settings-actions">{calendar.connected ? <><button className="settings-secondary" onClick={() => void syncCalendar()} disabled={!!busy}>{busy === 'calendar' ? 'Syncing…' : 'Sync now'}</button><button className="settings-danger" onClick={() => void disconnectCalendar()} disabled={!!busy}>{busy === 'disconnect' ? 'Disconnecting…' : 'Disconnect'}</button></> : calendar.configured ? <a className="settings-primary link-button" href="/api/integrations/google/start?intent=calendar&return_to=%2Fsettings">{calendarNeedsReconnect ? 'Reconnect Google Calendar →' : 'Connect Google Calendar →'}</a> : <span className="settings-muted">Calendar connection is not configured on this deployment.</span>}</div></section>
      <section className="settings-card"><p className="section-kicker">COURSES & DATA</p><h2>Keep your sources current.</h2><p className="settings-copy">Manage your bCourses feed and sync connections from the dashboard. Add or remove public courses in Your classes.</p><div className="settings-link-list"><Link href="/?panel=sync">Manage classes and bCourses <span>→</span></Link><Link href="/?setup=1&step=3">Replay the setup tour <span>→</span></Link><Link href="/#courses" className="settings-dashboard-link">View your classes <span>→</span></Link></div></section>
      <section className="settings-card settings-privacy"><p className="section-kicker">PRIVACY & ACCOUNT</p><h2>You’re in control.</h2><p className="settings-copy">Your assignments and connections belong to your account. bCourses feed links are encrypted, and Google access can be revoked here or from your Google Account.</p><div className="settings-legal-links"><Link href="/privacy">Privacy Policy</Link><Link href="/terms">Terms of Service</Link></div><a className="settings-signout" href="/api/auth/signout">Sign out of Courseflow →</a></section>
    </div>
  </main>;
}
